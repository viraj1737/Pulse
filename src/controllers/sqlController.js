/**
 * Live SQL studio.
 *
 * Executes a safe SELECT subset against the in-memory relational store:
 * projections, WHERE, aggregates, GROUP BY, ORDER BY and LIMIT.
 * Only reads are allowed, so the ledger can never be mutated from here.
 */

const { store } = require('../config/db');

const TABLES = {
  transactions: () => store.transactions,
  accounts: () => store.accounts,
  users: () => store.users,
  audit_logs: () => store.audit_logs
};

const AGGREGATE = /^(count|sum|avg|min|max)\s*\(\s*(\*|[\w.]+)\s*\)$/i;
const WHERE_CLAUSE = /\bwhere\s+([\w.]+)\s*(>=|<=|!=|<>|=|>|<|like)\s*('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?)/i;

function cleanValue(raw) {
  if (/^['"]/.test(raw)) return raw.slice(1, -1);
  const num = Number(raw);
  return Number.isFinite(num) ? num : raw;
}

function matches(row, clause) {
  if (!clause) return true;
  const left = row[clause.column];
  const right = clause.value;
  const numericLeft = Number(left);
  const numericRight = Number(right);
  const bothNumeric = Number.isFinite(numericLeft) && Number.isFinite(numericRight) && left !== null && left !== '';

  switch (clause.operator.toLowerCase()) {
    case '=': return bothNumeric ? numericLeft === numericRight : String(left).toLowerCase() === String(right).toLowerCase();
    case '!=':
    case '<>': return bothNumeric ? numericLeft !== numericRight : String(left).toLowerCase() !== String(right).toLowerCase();
    case '>': return bothNumeric && numericLeft > numericRight;
    case '<': return bothNumeric && numericLeft < numericRight;
    case '>=': return bothNumeric && numericLeft >= numericRight;
    case '<=': return bothNumeric && numericLeft <= numericRight;
    case 'like': return String(left).toLowerCase().includes(String(right).replace(/%/g, '').toLowerCase());
    default: return false;
  }
}

function aggregate(name, column, rows) {
  const values = rows
    .map(r => r[column])
    .filter(v => v !== null && v !== undefined && v !== '')
    .map(v => (Number.isFinite(Number(v)) ? Number(v) : v));

  switch (name.toLowerCase()) {
    case 'count': return values.length;
    case 'sum': return Math.round(values.reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
    case 'avg': return values.length ? Math.round((values.reduce((s, v) => s + (Number(v) || 0), 0) / values.length) * 100) / 100 : 0;
    case 'min': return values.length ? values.reduce((a, b) => (Number(a) <= Number(b) ? a : b)) : null;
    case 'max': return values.length ? values.reduce((a, b) => (Number(a) >= Number(b) ? a : b)) : null;
    default: return null;
  }
}

exports.executeQuery = (req, res) => {
  const started = process.hrtime.bigint();
  const raw = String(req.body && req.body.query ? req.body.query : '').trim().replace(/;+\s*$/, '');

  if (!raw) {
    return res.status(400).json({ success: false, message: 'Query cannot be empty.' });
  }
  if (!/^select\s/i.test(raw)) {
    return res.status(400).json({ success: false, message: 'Only SELECT queries are allowed in the live studio.' });
  }

  const head = raw.match(/^select\s+([\s\S]+?)\s+from\s+([\w]+)\b([\s\S]*)$/i);
  if (!head) {
    return res.status(400).json({ success: false, message: 'Expected SELECT … FROM <table>.' });
  }

  const projection = head[1].trim();
  const table = head[2].toLowerCase();
  const tail = head[3];

  if (!TABLES[table]) {
    return res.status(400).json({
      success: false,
      message: `Unknown table "${table}". Available: ${Object.keys(TABLES).join(', ')}.`
    });
  }

  let where = null;
  const whereMatch = tail.match(WHERE_CLAUSE);
  if (whereMatch) {
    where = { column: whereMatch[1], operator: whereMatch[2], value: cleanValue(whereMatch[3]) };
  } else if (/\bwhere\b/i.test(tail)) {
    return res.status(400).json({ success: false, message: 'Could not parse the WHERE clause. Try a simple comparison.' });
  }

  let rows = TABLES[table]().filter(row => matches(row, where));

  const columns = projection === '*'
    ? (rows.length ? Object.keys(rows[0]) : [])
    : projection.split(',').map(s => s.trim()).filter(Boolean);

  const groupMatch = tail.match(/\bgroup\s+by\s+([\w.]+)/i);
  const aggregates = columns.filter(c => AGGREGATE.test(c));
  let data;

  if (groupMatch && aggregates.length) {
    const groupColumn = groupMatch[1];
    const buckets = new Map();
    rows.forEach(row => {
      const key = String(row[groupColumn]);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(row);
    });
    data = [...buckets.entries()].map(([key, group]) => {
      const out = { [groupColumn]: key };
      aggregates.forEach(col => {
        const m = col.match(AGGREGATE);
        out[col.replace(/\s+/g, '')] = aggregate(m[1], m[2] === '*' ? groupColumn : m[2], group);
      });
      return out;
    });
  } else if (aggregates.length) {
    const row = {};
    aggregates.forEach(col => {
      const m = col.match(AGGREGATE);
      row[col.replace(/\s+/g, '')] = aggregate(m[1], m[2] === '*' ? (rows[0] ? Object.keys(rows[0])[0] : 'tx_id') : m[2], rows);
    });
    data = [row];
  } else {
    data = rows.map(row => {
      if (projection === '*') return { ...row };
      const out = {};
      columns.forEach(col => { out[col] = row[col] !== undefined ? row[col] : null; });
      return out;
    });
  }

  const orderMatch = tail.match(/\border\s+by\s+([a-z_][\w]*(?:\s*\(\s*[\w.]+\s*\))?)(?:\s+(asc|desc))?/i);
  if (orderMatch) {
    const key = orderMatch[1].replace(/\s+/g, '');
    const direction = (orderMatch[2] || 'asc').toLowerCase() === 'desc' ? -1 : 1;
    data.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (Number.isFinite(Number(av)) && Number.isFinite(Number(bv))) return (Number(av) - Number(bv)) * direction;
      return String(av).localeCompare(String(bv)) * direction;
    });
  }

  const limitMatch = tail.match(/\blimit\s+(\d+)/i);
  if (limitMatch) data = data.slice(0, Number(limitMatch[1]));

  const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
  const finalColumns = groupMatch && aggregates.length ? [...new Set([groupMatch[1], ...data.flatMap(r => Object.keys(r))])] : (data.length ? Object.keys(data[0]) : columns);

  res.json({
    success: true,
    query: raw,
    rowCount: data.length,
    columns: finalColumns,
    data,
    executionMs: Math.max(0.01, Math.round(elapsed * 100) / 100)
  });
};
