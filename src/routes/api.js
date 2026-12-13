const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const router = express.Router();

const accountController = require('../controllers/accountController');
const transactionController = require('../controllers/transactionController');
const bankConnectController = require('../controllers/bankConnectController');
const sqlController = require('../controllers/sqlController');
const aiController = require('../controllers/aiController');
const AnalyticsService = require('../services/analyticsService');
const BankingService = require('../services/bankingService');
const { store } = require('../config/db');

// Live OTA app version & MacBook LAN info for instant Android sync
router.get('/app-version', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const appPath = path.join(__dirname, '..', '..', 'public', 'app.html');
    const content = fs.readFileSync(appPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
    const stat = fs.statSync(appPath);
    res.json({ success: true, hash, size: stat.size, updatedAt: stat.mtime.toISOString() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/network-info', (req, res) => {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) addresses.push(net.address);
    }
  }
  res.json({ success: true, addresses, port: Number(process.env.PORT) || 4000 });
});

const localAssistant = require('../controllers/localAssistant');
router.get('/assistant/local', localAssistant.status);
router.post('/assistant/local', localAssistant.answer);

// Health & Financial Metrics / Profile
router.get('/health', (req, res) => res.json({ success: true, status: 'ok', uptime: process.uptime() }));
router.get('/metrics', accountController.getMetrics);
router.get('/accounts', accountController.getAccounts);
router.get('/user/profile', accountController.getProfile);
router.post('/user/setup-real-account', accountController.setupRealAccount);
router.post('/setup-real-account', accountController.setupRealAccount);

// Transactions Feed & Bulk Statement Import
router.get('/transactions', transactionController.getAll);
router.post('/transactions', transactionController.create);
router.delete('/transactions/:id', transactionController.remove);
router.post('/transactions/import-statement', transactionController.importStatement);
router.post('/ai/ingest-statement', (req, res) => {
  try {
    const { items, rawText } = req.body || {};
    const result = BankingService.importStatement(items || rawText);
    const analytics = AnalyticsService.computeDeep(store.transactions, store.budgets);
    res.json({
      success: true,
      message: `Imported ${result.importedCount} entries — AI sorted & updated analytics.`,
      result,
      analytics
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
router.patch('/transactions/:id/category', transactionController.updateCategory);

// Deep Analytics & Budgets
router.get('/analytics/deep', (req, res) => {
  res.json({ success: true, analytics: AnalyticsService.computeDeep(store.transactions, store.budgets), budgets: store.budgets || {} });
});
router.post('/budgets', (req, res) => {
  try {
    const { category, limit } = req.body || {};
    const budgets = BankingService.setBudget(category, limit);
    res.json({ success: true, budgets });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Backward Compatibility Aliases
router.get('/stats', accountController.getMetrics);
router.post('/withdraw', transactionController.create);

// Open Banking / Plaid Simulated Connection
router.post('/bank/link', bankConnectController.linkBank);

// Interactive SQL Terminal
router.post('/sql-query', sqlController.executeQuery);

// Adaptive AI manager
router.get('/ai/status', aiController.status);
router.get('/ai/insights', aiController.insights);
router.post('/ai/classify', aiController.classify);
router.post('/ai/learn', aiController.learn);
router.post('/ai/autocategorize', aiController.autoCategorize);
router.post('/ai/command', aiController.command);

module.exports = router;
