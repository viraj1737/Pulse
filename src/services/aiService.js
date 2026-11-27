/**
 * PULSE Adaptive Intelligence
 *
 * A local, learning categorisation engine with an optional LLM backend.
 * It classifies merchants, learns from corrections, auto-tidies the ledger
 * and produces plain-language insights. No key is required for local mode.
 */

const { store } = require('../config/db');

const CATEGORIES = ['Food', 'Grocery', 'Salary', 'Travel', 'Shopping', 'Entertainment', 'Bills', 'Health', 'Transfer'];

const RULES = {
  Grocery: ['bigbasket', 'blinkit', 'zepto', 'instamart', 'dmart', 'grocer', 'supermarket', 'nature basket', 'reliance fresh', 'foodworld', 'spencers', 'vegetables', 'kirana'],
  Food: ['swiggy', 'zomato', 'starbucks', 'mcdonald', 'kfc', 'burger', 'pizza', 'domino', 'cafe', 'coffee', 'chai', 'restaurant', 'dining', 'bakery', 'dunkin', 'haldiram', 'subway', 'biryani', 'canteen'],
  Travel: ['uber', 'ola', 'rapido', 'metro', 'petrol', 'fuel', 'diesel', 'indian oil', 'bpcl', 'hpcl', 'shell', 'toll', 'fastag', 'irctc', 'flight', 'indigo', 'spicejet', 'vistara', 'redbus', 'cab'],
  Shopping: ['amazon', 'flipkart', 'myntra', 'ajio', 'zara', 'h&m', 'uniqlo', 'apple store', 'croma', 'reliance mall', 'mall', 'shopping', 'retail', 'nykaa', 'tata cliq'],
  Entertainment: ['netflix', 'spotify', 'prime video', 'hotstar', 'bookmyshow', 'pvr', 'inox', 'movie', 'cinema', 'youtube', 'gaming', 'steam', 'playstation', 'disney', 'concert'],
  Bills: ['electricity', 'water bill', 'gas bill', 'broadband', 'internet', 'mobile recharge', 'jio', 'airtel', 'chromium', 'insurance premium', 'rent'],
  Health: ['pharmacy', 'apollo', 'hospital', 'clinic', 'doctor', 'medical', 'diagnostic', 'gym', 'fitness', 'medicine'],
  Salary: ['salary', 'payroll', 'wage', 'dividend', 'interest credit', 'cashback', 'refund', 'credited', 'income', 'bonus']
};

const CATEGORY_ICONS = {
  Food: '☕', Grocery: '🧺', Salary: '💵', Travel: '✈️', Shopping: '🛍️',
  Entertainment: '🎟️', Bills: '🧾', Health: '💊', Transfer: '⇄'
};

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function clamp(n) { return Math.max(0, Math.min(1, Number(n.toFixed(2)))); }

class AIService {
  static status() {
    return {
      engine: 'PULSE Adaptive Intelligence',
      mode: process.env.OPENAI_API_KEY ? 'llm-assisted' : 'local-learning',
      learnedRules: (store.learnings || []).length,
      categories: CATEGORIES,
      icons: CATEGORY_ICONS,
      autoTidied: store.transactions.filter(t => t.aiSuggested).length
    };
  }

  /** Remember a user correction so the same merchant is classified its way next time. */
  static learn(merchant, category) {
    const key = normalize(merchant);
    if (!key || !CATEGORIES.includes(category)) throw new Error('Valid merchant and category are required.');
    if (!store.learnings) store.learnings = [];

    let rule = store.learnings.find(r => r.key === key);
    if (rule) {
      rule.category = category;
      rule.count += 1;
      rule.lastSeen = new Date().toISOString();
    } else {
      rule = { key, merchant: String(merchant).trim(), category, count: 1, lastSeen: new Date().toISOString() };
      store.learnings.push(rule);
    }
    return rule;
  }

  /** Optional LLM call — used only when OPENAI_API_KEY is configured. */
  static async llmClassify(merchant, amount) {
    if (!process.env.OPENAI_API_KEY || typeof fetch !== 'function') return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [{
            role: 'system',
            content: `Classify a bank transaction into exactly one of: ${CATEGORIES.join(', ')}. Reply JSON: {"category":"...","confidence":0-1,"reason":"short reason"}.`
          }, {
            role: 'user',
            content: `Merchant: ${merchant}. Amount: ${amount}.`
          }]
        })
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const body = await res.json();
      const parsed = JSON.parse(body.choices[0].message.content);
      if (!CATEGORIES.includes(parsed.category)) return null;
      return {
        category: parsed.category,
        confidence: clamp(parsed.confidence || 0.9),
        source: 'llm',
        reason: parsed.reason || 'Language model classification'
      };
    } catch (_) {
      return null;
    }
  }

  /** Classify a merchant. Learned rules win, then keywords, then amount heuristics. */
  static async classify(merchant, amount = 0, { allowLLM = true } = {}) {
    if (allowLLM) {
      const llm = await this.llmClassify(merchant, amount);
      if (llm) return llm;
    }
    return this.classifySync(merchant, amount);
  }

  /** Synchronous local classifier used by the ledger on every write. */
  static classifySync(merchant, amount = 0) {
    const key = normalize(merchant);

    const learned = (store.learnings || []).find(r => r.key === key);
    if (learned) {
      return {
        category: learned.category,
        confidence: clamp(0.72 + learned.count * 0.05),
        source: 'learned',
        reason: `Learned from ${learned.count} correction${learned.count === 1 ? '' : 's'} you made`
      };
    }

    let best = null;
    for (const [category, words] of Object.entries(RULES)) {
      const matches = words.filter(word => key.includes(normalize(word)));
      if (matches.length && (!best || matches.length > best.matches)) {
        best = { category, matches };
      }
    }
    if (best) {
      return {
        category: best.category,
        confidence: clamp(0.58 + best.matches.length * 0.12),
        source: 'rules',
        reason: `Matched ${best.matches.join(', ')}`
      };
    }

    const amt = Math.abs(Number(amount) || 0);
    const fallback = amt > 0 && amt < 500 ? 'Food' : amt >= 500 && amt < 3000 ? 'Shopping' : 'Transfer';
    return {
      category: fallback,
      confidence: amt > 0 ? 0.45 : 0.3,
      source: 'heuristic',
      reason: 'Amount pattern — tell PULSE the right category and it will learn'
    };
  }

  /** Re-check entries that were never manually confirmed. */
  static async autoCategorize() {
    let changed = 0;
    for (const tx of store.transactions) {
      if (tx.manual) continue;
      if (tx.category && tx.category !== 'Transfer' && tx.aiSuggested) continue;

      const result = await this.classify(tx.merchant || tx.title || '', tx.amount, { allowLLM: false });
      if (result.category !== tx.category || !tx.aiSuggested) {
        tx.category = result.category;
        tx.aiConfidence = result.confidence;
        tx.aiSource = result.source;
        tx.aiSuggested = true;
        changed++;
      }
    }
    return { updated: changed, total: store.transactions.length };
  }

  /** Human-readable findings derived from the ledger. */
  static insights() {
    const txs = store.transactions;
    const spends = txs.filter(t => Number(t.amount) < 0);
    const byCategory = {};
    spends.forEach(t => {
      const c = t.category || 'Transfer';
      byCategory[c] = (byCategory[c] || 0) + Math.abs(Number(t.amount));
    });
    const total = spends.reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
    const top = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];
    const avg = spends.length ? total / spends.length : 0;
    const anomaly = spends.find(t => Math.abs(Number(t.amount)) > avg * 2 && avg > 0);

    const now = new Date();
    const day = now.getDate();
    const projected = day > 0 ? (total / day) * new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() : total;

    const notes = [];
    if (top) notes.push(`${top[0]} is your largest category at ${Math.round((top[1] / total) * 100)}% of spending.`);
    if (anomaly) notes.push(`${anomaly.merchant || anomaly.title} was unusually large — PULSE flagged it for review.`);
    notes.push(`At this pace, month-end spending is tracking toward ${Math.round(projected).toLocaleString('en-IN')}.`);
    if (!store.learnings.length) notes.push('Correct a category once and PULSE will remember that merchant next time.');

    return {
      notes,
      totalSpend: Math.round(total * 100) / 100,
      transactionCount: txs.length,
      averageTransaction: Math.round(avg * 100) / 100,
      topCategory: top ? { category: top[0], amount: Math.round(top[1] * 100) / 100 } : null,
      projectedMonthEnd: Math.round(projected * 100) / 100,
      anomalies: anomaly ? [anomaly.tx_ref || anomaly.tx_id] : [],
      autoTidied: txs.filter(t => t.aiSuggested).length,
      learnedRules: (store.learnings || []).length
    };
  }
}

module.exports = AIService;
module.exports.CATEGORIES = CATEGORIES;
module.exports.CATEGORY_ICONS = CATEGORY_ICONS;
