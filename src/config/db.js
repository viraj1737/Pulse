/**
 * Database configuration and relational memory store.
 *
 * Uses a MySQL 8+ connection pool when available and falls back to a
 * synchronous in-memory relational engine so the demo always works offline.
 */

let mysql = null;
try {
  mysql = require('mysql2/promise');
} catch (_) {
  // mysql2 is optional — the memory engine is the resilient fallback.
}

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

/** ISO date n days before today (midday, stable across timezones). */
function daysAgo(n) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

const PRIMARY_ACCOUNT_NO = '501002948192';

const store = {
  users: [
    {
      user_id: 1,
      full_name: 'Viraj Kumar',
      email: 'viraj@vault.app',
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
  transactions: [
    tx(1, 'TX-2401', PRIMARY_ACCOUNT_NO, 'Monthly salary', 'Salary', 85000, 'Bank transfer', 'Acme Studio Payroll', 18),
    tx(2, 'TX-2402', PRIMARY_ACCOUNT_NO, 'Rent & utilities', 'Transfer', -12000, 'UPI', 'Landlord · UPI', 25),
    tx(3, 'TX-2403', PRIMARY_ACCOUNT_NO, 'Petrol', 'Travel', -2417, 'Card', 'HP Petrol Pump', 22),
    tx(4, 'TX-2404', PRIMARY_ACCOUNT_NO, 'Dinner', 'Food', -360, 'UPI', 'Zomato', 14),
    tx(5, 'TX-2405', PRIMARY_ACCOUNT_NO, 'Coffee', 'Food', -385, 'Card', 'Starbucks', 9),
    tx(6, 'TX-2406', PRIMARY_ACCOUNT_NO, 'Subscription', 'Entertainment', -649, 'Card', 'Netflix', 6),
    tx(7, 'TX-2407', PRIMARY_ACCOUNT_NO, 'Cab ride', 'Travel', -290, 'UPI', 'Uber', 3),
    tx(8, 'TX-2408', PRIMARY_ACCOUNT_NO, 'Marketplace', 'Shopping', -1899, 'Card', 'Amazon India', 2),
    tx(9, 'TX-2409', PRIMARY_ACCOUNT_NO, 'Lunch', 'Food', -420, 'UPI', 'Swiggy', 0)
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
  learnings: []
};

function tx(id, ref, account_no, title, category, amount, payment_type, merchant, ageDays) {
  const date = daysAgo(ageDays);
  return {
    tx_id: id,
    tx_ref: ref,
    account_no,
    title,
    category,
    amount,
    payment_type,
    merchant,
    date,
    created_at: date,
    balance_after: null
  };
}

async function initDatabase() {
  if (!mysql) {
    isMySqlActive = false;
    console.log('Relational memory engine ready (offline resilient mode).');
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
    console.log('MySQL unavailable — using relational memory engine.');
  }
}

function nextTxId() {
  return store.transactions.reduce((max, t) => Math.max(max, t.tx_id || 0), 0) + 1;
}

module.exports = {
  pool,
  isMySqlActive: () => isMySqlActive,
  store,
  initDatabase,
  daysAgo,
  nextTxId,
  PRIMARY_ACCOUNT_NO
};
