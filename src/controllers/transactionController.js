const BankingService = require('../services/bankingService');
const AIService = require('../services/aiService');
const { store } = require('../config/db');

exports.getAll = (req, res) => {
  const { category, range } = req.query;
  const transactions = BankingService.getTransactions(category, range);
  res.json({ success: true, transactions, count: transactions.length });
};

/** User correction: update one entry and teach the adaptive engine. */
exports.updateCategory = (req, res) => {
  try {
    const id = Number(req.params.id);
    const { category } = req.body || {};
    if (!AIService.CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Unknown category.' });
    }
    const tx = store.transactions.find(t => t.tx_id === id);
    if (!tx) return res.status(404).json({ success: false, message: 'Transaction not found.' });

    tx.category = category;
    tx.manual = true;
    tx.aiSuggested = false;
    tx.aiSource = 'corrected';
    AIService.learn(tx.merchant || tx.title, category);

    res.json({ success: true, message: `Saved as ${category}. PULSE learned this merchant.`, transaction: tx });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.create = (req, res) => {
  try {
    const { amount, category, merchant, payment_type, account_no } = req.body;
    const tx = BankingService.addTransaction({ amount, category, merchant, payment_type, account_no });
    res.json({ success: true, message: 'Transaction recorded.', transaction: tx });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.remove = (req, res) => {
  try {
    const result = BankingService.deleteTransaction(req.params.id);
    res.json({ success: true, message: 'Transaction deleted.', ...result });
  } catch (err) {
    res.status(404).json({ success: false, message: err.message });
  }
};

exports.importStatement = (req, res) => {
  try {
    const { items, rawText } = req.body;
    const result = BankingService.importStatement(items || rawText);
    res.json({
      success: true,
      message: `Successfully parsed and imported ${result.importedCount} transactions from statement.`,
      result
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
