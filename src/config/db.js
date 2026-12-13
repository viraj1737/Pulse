/**
 * Database configuration, persistent JSON store, and relational memory engine.
 *
 * Uses MySQL 8+ when available and maintains an automatically persisted local
 * ledger snapshot (`data/pulse-ledger.json`) so balances, transactions,
 * budgets, and learned AI rules survive server restarts.
 */

const fs = require('fs');
const path = require('path');

let mysql = null;
try {
  mysql = require('mysql2/promise');
} catch (_) {
  // mysql2 is optional — local relational store is the resilient fallback.
}

const DATA_DIR = process.env.PULSE_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'pulse-ledger.json');

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'bankvault_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

let pool = null;
let isMySqlActive = false;

/** ISO date n days before today with optional hour (defaults to midday). */
function daysAgo(n, hour = 12) {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

const PRIMARY_ACCOUNT_NO = '501002948192';

function tx(id, ref, account_no, title, category, amount, payment_type, merchant, ageDays, hour = 13, location = '') {
  const date = daysAgo(ageDays, hour);
  return {
    tx_id: id,
    tx_ref: ref,
    account_no,
    title,
    category,
    amount,
    payment_type,
    merchant,
    location: location || 'India',
    date,
    created_at: date,
    balance_after: null
  };
}

function defaultStore() {
  return {
    users: [
      {
        user_id: 1,
        full_name: 'Viraj Kumar',
        email: 'viraj@pulse.app',
        phone: '+91 98200 41092',
        role: 'customer',
        created_at: daysAgo(90)
      }
    ],
    accounts: [
      {
        account_id: 1,
        user_id: 1,
        institution: 'HDFC Bank',
        account_no: PRIMARY_ACCOUNT_NO,
        account_type: 'savings',
        balance: 66580.0,
        currency: '₹',
        status: 'active',
        is_primary: true,
        created_at: daysAgo(90)
      },
      {
        account_id: 2,
        user_id: 1,
        institution: 'ICICI Bank',
        account_no: 'IC-00419287',
        account_type: 'current',
        balance: 12400.0,
        currency: '₹',
        status: 'active',
        is_primary: false,
        created_at: daysAgo(60)
      }
    ],
    budgets: {
      Food: 5000,
      Grocery: 4000,
      Travel: 4500,
      Shopping: 6000,
      Bills: 15000,
      Entertainment: 2000,
      Health: 3000
    },
    transactions: [
      tx(1, 'TX-2401', PRIMARY_ACCOUNT_NO, 'Monthly salary', 'Salary', 85000, 'Bank transfer', 'Acme Studio Payroll', 18, 10, 'Direct Deposit'),
      tx(2, 'TX-2402', PRIMARY_ACCOUNT_NO, 'Rent & utilities', 'Bills', -12000, 'UPI', 'Landlord · Rent', 15, 11, 'Home'),
      tx(3, 'TX-2403', PRIMARY_ACCOUNT_NO, 'Petrol', 'Travel', -2417, 'Card', 'HP Petrol Pump', 12, 18, 'Highway Fuel'),
      tx(4, 'TX-2404', PRIMARY_ACCOUNT_NO, 'Dinner', 'Food', -360, 'UPI', 'Zomato', 9, 21, 'Online Order'),
      tx(5, 'TX-2405', PRIMARY_ACCOUNT_NO, 'Coffee', 'Food', -385, 'Card', 'Starbucks', 7, 16, 'Cyber Hub'),
      tx(6, 'TX-2406', PRIMARY_ACCOUNT_NO, 'Subscription', 'Entertainment', -649, 'Card', 'Netflix', 6, 9, 'Auto-Pay'),
      tx(7, 'TX-2407', PRIMARY_ACCOUNT_NO, 'Cab ride', 'Travel', -290, 'UPI', 'Uber', 3, 19, 'City Commute'),
      tx(8, 'TX-2408', PRIMARY_ACCOUNT_NO, 'Marketplace', 'Shopping', -1899, 'Card', 'Amazon India', 2, 14, 'Online'),
      tx(9, 'TX-2409', PRIMARY_ACCOUNT_NO, 'Groceries', 'Grocery', -680, 'UPI', 'Blinkit', 1, 10, '10-min Delivery'),
      tx(10, 'TX-2410', PRIMARY_ACCOUNT_NO, 'Lunch', 'Food', -420, 'UPI', 'Swiggy', 0, 13, 'Online Order')
    ],
    audit_logs: [
      {
        log_id: 1,
        actor: 'System',
        action: 'INIT',
        details: 'PULSE relational engine ready with 2 linked institutions.',
        timestamp: new Date().toISOString()
      }
    ],
    learnings: [],
    aiMemory: {
      notes: [],
      habits: [],
      lastAnalyzedCount: 0
    }
  };
}

function loadPersistedStore() {
  const fresh = defaultStore();
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.transactions) && Array.isArray(parsed.accounts)) {
        return {
          ...fresh,
          ...parsed,
          budgets: { ...fresh.budgets, ...(parsed.budgets || {}) },
          aiMemory: { ...fresh.aiMemory, ...(parsed.aiMemory || {}) }
        };
      }
    }
  } catch (_) {
    // Fall back to fresh seeded store if snapshot is corrupt
  }
  return fresh;
}

const store = loadPersistedStore();

function persistStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
  } catch (_) {
    // Non-fatal in read-only environments
  }
}

async function initDatabase() {
  if (!mysql) {
    isMySqlActive = false;
    console.log('Relational memory engine ready (persistent JSON snapshot active).');
    return;
  }
  try {
    pool = mysql.createPool(dbConfig);
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    isMySqlActive = true;
    console.log('Connected to MySQL database.');
  } catch (_) {
    isMySqlActive = false;
    console.log('MySQL unavailable — using persistent relational memory engine.');
  }
}

function nextTxId() {
  return store.transactions.reduce((max, t) => Math.max(max, t.tx_id || 0), 0) + 1;
}

module.exports = {
  pool,
  isMySqlActive: () => isMySqlActive,
  store,
  persistStore,
  initDatabase,
  daysAgo,
  nextTxId,
  PRIMARY_ACCOUNT_NO
};
