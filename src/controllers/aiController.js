const AIService = require('../services/aiService');

exports.status = (req, res) => res.json({ success: true, status: AIService.status() });

exports.classify = async (req, res) => {
  try {
    const { merchant, amount } = req.body || {};
    if (!merchant) return res.status(400).json({ success: false, message: 'Enter a merchant name.' });
    const result = await AIService.classify(merchant, amount);
    res.json({ success: true, prediction: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.learn = (req, res) => {
  try {
    const { merchant, category } = req.body || {};
    const rule = AIService.learn(merchant, category);
    res.json({ success: true, message: `PULSE learned: ${rule.merchant} → ${rule.category}.`, rule });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.autoCategorize = async (req, res) => {
  try {
    const result = await AIService.autoCategorize();
    res.json({
      success: true,
      message: result.updated ? `PULSE tidied ${result.updated} transaction${result.updated === 1 ? '' : 's'}.` : 'Everything was already categorised.',
      result
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.insights = (req, res) => res.json({ success: true, insights: AIService.insights() });

exports.command = async (req, res) => {
  try {
    const { prompt, command, text, geminiKey, model } = req.body || {};
    const key = req.headers['x-gemini-key'] || geminiKey || process.env.GEMINI_API_KEY;
    const result = await AIService.commandWithGemini(prompt || command || text, key, model || 'gemini-3.5-flash-lite');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
