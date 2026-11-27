const express = require('express');
const router = express.Router();

const accountController = require('../controllers/accountController');
const transactionController = require('../controllers/transactionController');
const bankConnectController = require('../controllers/bankConnectController');
const sqlController = require('../controllers/sqlController');
const aiController = require('../controllers/aiController');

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
router.post('/transactions/import-statement', transactionController.importStatement);
router.patch('/transactions/:id/category', transactionController.updateCategory);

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

module.exports = router;
