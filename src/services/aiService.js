/**
 * PULSE Adaptive Intelligence
 *
 * A local, learning categorisation engine with an optional LLM backend.
 * It classifies merchants, learns from corrections, auto-tidies the ledger
 * and produces plain-language insights. No key is required for local mode.
 */

const { store, persistStore, nextTxId } = require('../config/db');
const AnalyticsService = require('./analyticsService');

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
      mode: process.env.GEMINI_API_KEY ? 'gemini-powered' : process.env.ANTHROPIC_API_KEY ? 'claude-assisted' : process.env.OPENAI_API_KEY ? 'llm-assisted' : 'local-learning',
      learnedRules: (store.learnings || []).length,
      memoryNotes: (store.aiMemory?.notes || []).length,
      habits: store.aiMemory?.habits || [],
      categories: CATEGORIES,
      icons: CATEGORY_ICONS,
      autoTidied: store.transactions.filter(t => t.aiSuggested).length
    };
  }

  /** Analyze all transactions and update persistent habit memory automatically. */
  static refreshHabitMemory() {
    if (!store.aiMemory) store.aiMemory = { notes: [], habits: [], lastAnalyzedCount: 0 };
    const deep = AnalyticsService.computeDeep(store.transactions, store.budgets);
    const habits = [];
    const peakDay = [...deep.weekdays].sort((a, b) => b.amount - a.amount)[0];
    if (peakDay && peakDay.amount > 0) habits.push(`Highest spend weekday: ${peakDay.day} (₹${peakDay.amount})`);
    const peakSlot = Object.entries(deep.timeOfDay).sort((a, b) => b[1].amount - a[1].amount)[0];
    if (peakSlot && peakSlot[1].amount > 0) habits.push(`Peak spending window: ${peakSlot[0]} (${peakSlot[1].count} txs)`);
    if (deep.paymentModes[0]) habits.push(`Primary channel: ${deep.paymentModes[0].mode} (${deep.paymentModes[0].percent}%)`);
    if (deep.merchants[0]) habits.push(`Top merchant: ${deep.merchants[0].merchant} (${deep.merchants[0].count} visits, ₹${deep.merchants[0].total})`);
    store.aiMemory.habits = habits;
    store.aiMemory.lastAnalyzedCount = store.transactions.length;
    persistStore();
    return store.aiMemory;
  }

  /** Call Google Gemini API with structured JSON response (Pro-first with smart fallback). */
  static async geminiGenerate(promptText, apiKey = process.env.GEMINI_API_KEY, model = 'gemini-3.5-pro') {
    if (!apiKey || typeof fetch !== 'function') return null;
    const candidates = [...new Set([model, 'gemini-3.5-pro', 'gemini-3.1-pro-preview', 'gemini-3-pro-preview', 'gemini-2.5-pro', 'gemini-3.5-flash-lite'])];
    for (const m of candidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
        const res = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': String(apiKey).trim() },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
          })
        });
        clearTimeout(timer);
        if (!res.ok) continue;
        const body = await res.json();
        const raw = body?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) return JSON.parse(match[0]);
      } catch (_) {}
    }
    return null;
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
    persistStore();
    return rule;
  }

  /** Optional LLM call — supports Gemini (GEMINI_API_KEY), Claude, or OpenAI. */
  static async llmClassify(merchant, amount, geminiKey = process.env.GEMINI_API_KEY) {
    if (typeof fetch !== 'function') return null;

    if (geminiKey) {
      const parsed = await this.geminiGenerate(
        `Classify bank transaction into exactly one of: ${CATEGORIES.join(', ')}. Merchant: "${merchant}". Amount: ${amount}. Reply JSON: {"category":"...","confidence":0.95,"reason":"short reason"}.`,
        geminiKey
      );
      if (parsed && CATEGORIES.includes(parsed.category)) {
        return { category: parsed.category, confidence: clamp(parsed.confidence || 0.94), source: 'gemini', reason: parsed.reason || 'Gemini classification' };
      }
    }

    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: 'claude-3-5-haiku-latest',
            max_tokens: 120,
            system: `Classify a bank transaction into exactly one of: ${CATEGORIES.join(', ')}. Reply only JSON: {"category":"...","confidence":0.9,"reason":"short reason"}.`,
            messages: [{ role: 'user', content: `Merchant: ${merchant}. Amount: ${amount}.` }]
          })
        });
        clearTimeout(timer);
        if (res.ok) {
          const body = await res.json();
          const txt = body.content?.[0]?.text || '';
          const match = txt.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (CATEGORIES.includes(parsed.category)) {
              return { category: parsed.category, confidence: clamp(parsed.confidence || 0.92), source: 'claude', reason: parsed.reason || 'Claude classification' };
            }
          }
        }
      } catch (_) {}
    }

    if (!process.env.OPENAI_API_KEY) return null;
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
    if (changed > 0) persistStore();
    return { updated: changed, total: store.transactions.length };
  }

  /** Gemini-powered command & full-ledger assistant with deterministic fallback. */
  static async commandWithGemini(rawInput, apiKey = process.env.GEMINI_API_KEY, model = 'gemini-3.5-pro') {
    const key = apiKey || process.env.GEMINI_API_KEY;
    this.refreshHabitMemory();
    if (!key) return this.command(rawInput);

    const deep = AnalyticsService.computeDeep(store.transactions, store.budgets);
    const bal = store.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);
    const recent = store.transactions.slice(0, 60).map(t => ({
      id: t.tx_id,
      date: t.date,
      day: new Date(t.date).toLocaleDateString('en-US', { weekday: 'short' }),
      time: new Date(t.date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
      merchant: t.merchant || t.title,
      category: t.category,
      amount: t.amount,
      mode: t.payment_type,
      location: t.location || 'India'
    }));

    const prompt = [
      'You are PULSE AI, an agentic personal finance assistant with full memory of the user ledger.',
      `Categories: ${CATEGORIES.join(', ')}.`,
      `Account Balance: ₹${bal}. Totals: ${JSON.stringify(deep.totals)}.`,
      `Budgets: ${JSON.stringify(store.budgets || {})}.`,
      `Learned Rules: ${JSON.stringify(store.learnings || [])}.`,
      `Habits & Memory: ${JSON.stringify(store.aiMemory || {})}.`,
      `Payment Channels: ${JSON.stringify(deep.paymentModes)}.`,
      `Time of Day: ${JSON.stringify(deep.timeOfDay)}.`,
      `Weekdays: ${JSON.stringify(deep.weekdays)}.`,
      `Recent Transactions: ${JSON.stringify(recent)}.`,
      `User input (English or Hinglish): """${rawInput}"""`,
      'Reply strictly in JSON: {"reply":"clear concise answer","actions":[{"type":"ADD_TX|SET_BUDGET|LEARN_RULE|SAVE_MEMORY|DELETE_LAST|AUTO_TIDY","merchant":"","amount":0,"isIncome":false,"category":"Food","mode":"UPI","location":"","dateOffsetDays":0,"limit":0,"note":""}],"card":{"title":"optional card title","rows":[{"label":"","value":""}]}}.',
      'Only include actions if the user asked to add/update/delete/remember something. Otherwise return actions:[].'
    ].join('\n');

    const res = await this.geminiGenerate(prompt, key, model);
    if (!res || !res.reply) return this.command(rawInput);

    let mutated = false;
    const actions = Array.isArray(res.actions) ? res.actions : [];
    for (const act of actions) {
      if (act.type === 'ADD_TX' && Number(act.amount) > 0) {
        const cat = CATEGORIES.includes(act.category) ? act.category : this.classifySync(act.merchant || 'Entry', act.amount).category;
        const isInc = Boolean(act.isIncome) || cat === 'Salary';
        const signed = isInc ? Math.abs(Number(act.amount)) : -Math.abs(Number(act.amount));
        const acc = store.accounts.find(a => a.is_primary) || store.accounts[0];
        if (acc) acc.balance = Math.round((acc.balance + signed) * 100) / 100;
        const d = new Date();
        if (Number(act.dateOffsetDays)) d.setDate(d.getDate() - Math.abs(Number(act.dateOffsetDays)));
        store.transactions.unshift({
          tx_id: nextTxId(),
          tx_ref: `TX-${Math.floor(1000 + Math.random() * 9000)}`,
          account_no: acc ? acc.account_no : '501002948192',
          title: cat === 'Salary' ? 'Income received' : cat,
          category: cat,
          amount: signed,
          payment_type: act.mode || 'UPI',
          merchant: act.merchant || 'AI Entry',
          location: act.location || 'India',
          date: d.toISOString(),
          created_at: d.toISOString(),
          balance_after: acc ? acc.balance : null,
          manual: true
        });
        mutated = true;
      } else if (act.type === 'SET_BUDGET' && CATEGORIES.includes(act.category)) {
        if (!store.budgets) store.budgets = {};
        store.budgets[act.category] = Math.max(0, Math.round(Number(act.limit) || 0));
        mutated = true;
      } else if (act.type === 'LEARN_RULE' && act.merchant && CATEGORIES.includes(act.category)) {
        this.learn(act.merchant, act.category);
        mutated = true;
      } else if (act.type === 'SAVE_MEMORY' && act.note) {
        if (!store.aiMemory) store.aiMemory = { notes: [], habits: [], lastAnalyzedCount: 0 };
        if (!store.aiMemory.notes.includes(act.note)) store.aiMemory.notes.unshift(act.note);
        store.aiMemory.notes = store.aiMemory.notes.slice(0, 30);
        mutated = true;
      } else if (act.type === 'DELETE_LAST' && store.transactions.length) {
        const [rem] = store.transactions.splice(0, 1);
        const acc = store.accounts.find(a => a.account_no === rem.account_no) || store.accounts[0];
        if (acc) acc.balance = Math.round((acc.balance - (Number(rem.amount) || 0)) * 100) / 100;
        mutated = true;
      } else if (act.type === 'AUTO_TIDY') {
        await this.autoCategorize();
        mutated = true;
      }
    }
    if (mutated) {
      this.refreshHabitMemory();
      persistStore();
    }

    return {
      action: 'GEMINI_AGENT',
      mutated,
      reply: res.reply,
      card: res.card && Array.isArray(res.card.rows) && res.card.rows.length ? res.card : null
    };
  }

  /**
   * Natural-language Command & Intelligence Engine.
   * Executes mutations (add tx, set budget, learn category, undo) or
   * answers deep analytical questions with structured cards.
   */
  static command(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) throw new Error('Say or type a command or question.');
    const lower = text.toLowerCase();
    const sym = (store.accounts[0] && store.accounts[0].currency) || '₹';
    const fmt = n => `${sym}${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN')}`;

    // 1. Set Budget intent
    const budgetMatch = lower.match(/(?:set|make|update|karo|rakh)\s+([a-z]+)\s+budget\s+(?:to|at|as)?\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)/i)
      || lower.match(/([a-z]+)\s+(?:ka\s+)?budget\s+(?:set\s+)?(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)/i);
    if (budgetMatch) {
      const cat = CATEGORIES.find(c => c.toLowerCase() === budgetMatch[1].toLowerCase());
      const limit = Math.round(Number(budgetMatch[2]));
      if (cat && limit >= 0) {
        if (!store.budgets) store.budgets = {};
        store.budgets[cat] = limit;
        persistStore();
        return {
          action: 'SET_BUDGET',
          mutated: true,
          reply: `Monthly budget for ${cat} set to ${fmt(limit)}.`,
          card: { title: `${cat} Budget Updated`, rows: [{ label: 'Monthly Limit', value: fmt(limit) }] }
        };
      }
    }

    // 2. Undo / Delete Last intent
    if (/^(undo|delete last|remove last|last delete|cancel last)/i.test(lower)) {
      if (!store.transactions.length) return { action: 'NONE', mutated: false, reply: 'Ledger is already empty.' };
      const [removed] = store.transactions.splice(0, 1);
      const acc = store.accounts.find(a => a.account_no === removed.account_no) || store.accounts[0];
      if (acc) acc.balance = Math.round((acc.balance - (Number(removed.amount) || 0)) * 100) / 100;
      persistStore();
      return {
        action: 'DELETE_TX',
        mutated: true,
        reply: `Removed "${removed.merchant || removed.title}" (${fmt(removed.amount)}) and updated balance.`,
        card: { title: 'Transaction Undone', rows: [{ label: removed.merchant || removed.title, value: fmt(removed.amount) }] }
      };
    }

    // 3. Auto-sort intent
    if (/(auto[- ]?sort|auto[- ]?categor|tidy|clean up)/i.test(lower)) {
      let changed = 0;
      store.transactions.forEach(tx => {
        if (tx.manual) return;
        const pred = this.classifySync(tx.merchant || tx.title || '', tx.amount);
        if (pred.category !== tx.category || !tx.aiSuggested) {
          tx.category = pred.category;
          tx.aiSuggested = true;
          tx.aiSource = pred.source;
          changed++;
        }
      });
      if (changed > 0) persistStore();
      return {
        action: 'AUTO_TIDY',
        mutated: changed > 0,
        reply: changed ? `Auto-sorted ${changed} transactions cleanly.` : 'Every transaction is already categorised properly.'
      };
    }

    // 4. Learn / Recategorize intent: "put starbucks in food" / "uber ko travel me daal do"
    const learnMatch = lower.match(/(?:put|move|set|mark|change)\s+(.+?)\s+(?:in|to|as|under)\s+([a-z]+)/i)
      || lower.match(/(.+?)\s+ko\s+([a-z]+)\s+(?:me|mein)/i);
    if (learnMatch) {
      const targetCat = CATEGORIES.find(c => c.toLowerCase() === learnMatch[2].toLowerCase());
      const merchQuery = learnMatch[1].trim();
      if (targetCat && merchQuery) {
        const rule = this.learn(merchQuery, targetCat);
        let updated = 0;
        store.transactions.forEach(tx => {
          if (normalize(tx.merchant || tx.title).includes(normalize(merchQuery))) {
            tx.category = targetCat;
            tx.manual = true;
            updated++;
          }
        });
        persistStore();
        return {
          action: 'LEARN_RULE',
          mutated: true,
          reply: `Learned! "${merchQuery}" is now ${targetCat}${updated ? ` (${updated} existing entries updated)` : ''}.`,
          rule
        };
      }
    }

    // 5. Add Transaction intent (English & Hinglish)
    const isAddVerb = /\b(add|spent|spend|paid|pay|bought|log|record|received|earned|got|kharch|diya|diye|mila|aaya)\b/i.test(lower);
    const amtMatch = text.match(/(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)/i);
    if (isAddVerb && amtMatch && !/\b(above|over|under|more than|less than|exceed)\b/i.test(lower)) {
      const amount = Number(amtMatch[1]);
      if (amount > 0) {
        const isIncome = /\b(salary|received|earned|got|income|credit|refund|bonus|mila|aaya)\b/i.test(lower);
        const modeMatch = lower.match(/\b(upi|card|cash|bank)\b/i);
        const payment_type = modeMatch
          ? (modeMatch[1].toLowerCase() === 'upi' ? 'UPI' : modeMatch[1].toLowerCase() === 'bank' ? 'Bank transfer' : modeMatch[1][0].toUpperCase() + modeMatch[1].slice(1))
          : 'UPI';

        let merchant = text
          .replace(amtMatch[0], ' ')
          .replace(/\b(add|spent|spend|paid|pay|bought|log|record|received|earned|got|kharch|kiya|kiye|diya|diye|mila|aaya|maine|mein|on|at|for|to|via|from|by|pe|par|se|rs|inr|₹|upi|card|cash|bank|yesterday|today|aaj|kal)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!merchant) merchant = isIncome ? 'Income Credit' : 'Quick Expense';

        const pred = this.classifySync(merchant, amount);
        const explicitCat = CATEGORIES.find(c => new RegExp(`\\b${c}\\b`, 'i').test(lower));
        const category = isIncome ? 'Salary' : (explicitCat || pred.category);
        const acc = store.accounts.find(a => a.is_primary) || store.accounts[0];
        const signed = category === 'Salary' || isIncome ? Math.abs(amount) : -Math.abs(amount);
        if (acc) acc.balance = Math.round((acc.balance + signed) * 100) / 100;

        const d = new Date();
        if (/\b(yesterday|kal)\b/i.test(lower)) d.setDate(d.getDate() - 1);
        const date = d.toISOString();

        const entry = {
          tx_id: nextTxId(),
          tx_ref: `TX-${Math.floor(1000 + Math.random() * 9000)}`,
          account_no: acc ? acc.account_no : '501002948192',
          title: category === 'Salary' ? 'Income received' : category,
          category,
          amount: signed,
          payment_type,
          merchant,
          location: 'Voice / AI Entry',
          date,
          created_at: date,
          balance_after: acc ? acc.balance : null,
          manual: Boolean(explicitCat),
          aiSuggested: !explicitCat,
          aiConfidence: pred.confidence,
          aiSource: pred.source
        };
        store.transactions.unshift(entry);
        persistStore();

        return {
          action: 'ADD_TX',
          mutated: true,
          reply: `Recorded ${fmt(amount)} for ${merchant} under ${category} (${payment_type}).`,
          transaction: entry,
          card: {
            title: `${CATEGORY_ICONS[category] || '💳'} ${merchant}`,
            rows: [
              { label: 'Amount', value: `${signed > 0 ? '+' : '−'}${fmt(amount)}` },
              { label: 'Category', value: category },
              { label: 'Mode', value: payment_type }
            ]
          }
        };
      }
    }

    // 6. Analytical Query Engine (read-only intelligence)
    const deep = AnalyticsService.computeDeep(store.transactions, store.budgets);
    const bal = store.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);

    // Query by specific category
    const matchedCat = CATEGORIES.find(c => lower.includes(c.toLowerCase()));
    if (matchedCat) {
      const info = deep.categories.find(c => c.category === matchedCat);
      if (!info) return { action: 'QUERY', mutated: false, reply: `You haven't recorded any ${matchedCat} transactions yet.` };
      return {
        action: 'QUERY_CATEGORY',
        mutated: false,
        reply: `${matchedCat} spend is ${fmt(info.amount)} across ${info.count} transactions (${info.sharePercent}% of total spend). Average ticket is ${fmt(info.avgTicket)}.`,
        card: {
          title: `${CATEGORY_ICONS[matchedCat] || ''} ${matchedCat} Breakdown`,
          rows: [
            { label: 'Total Spent', value: fmt(info.amount) },
            { label: 'Transactions', value: `${info.count} entries` },
            { label: 'Avg Ticket', value: fmt(info.avgTicket) },
            ...(info.budget > 0 ? [{ label: 'Budget Used', value: `${info.budgetUsedPercent}% of ${fmt(info.budget)}` }] : [])
          ]
        }
      };
    }

    // Query by payment mode
    const matchedMode = ['upi', 'card', 'bank', 'cash'].find(m => lower.includes(m));
    if (matchedMode) {
      const mInfo = deep.paymentModes.find(m => m.mode.toLowerCase().includes(matchedMode));
      if (!mInfo) return { action: 'QUERY', mutated: false, reply: `No ${matchedMode.toUpperCase()} expenses recorded yet.` };
      return {
        action: 'QUERY_MODE',
        mutated: false,
        reply: `You spent ${fmt(mInfo.amount)} via ${mInfo.mode} across ${mInfo.count} transactions (${mInfo.percent}% of total spend).`,
        card: {
          title: `${mInfo.mode} Channel`,
          rows: [
            { label: 'Total', value: fmt(mInfo.amount) },
            { label: 'Share', value: `${mInfo.percent}%` },
            { label: 'Transactions', value: `${mInfo.count}` }
          ]
        }
      };
    }

    // Query by merchant
    const matchedMerch = deep.merchants.find(m => lower.includes(m.merchant.toLowerCase()) || m.merchant.toLowerCase().split(/\s+/).some(w => w.length > 2 && lower.includes(w)));
    if (matchedMerch) {
      return {
        action: 'QUERY_MERCHANT',
        mutated: false,
        reply: `You paid ${matchedMerch.merchant} ${fmt(matchedMerch.total)} across ${matchedMerch.count} visit${matchedMerch.count === 1 ? '' : 's'} (avg ${fmt(matchedMerch.avgTicket)}, mostly ${matchedMerch.primaryMode}).`,
        card: {
          title: `${matchedMerch.merchant} Dossier`,
          rows: [
            { label: 'Lifetime Spend', value: fmt(matchedMerch.total) },
            { label: 'Visits', value: `${matchedMerch.count}` },
            { label: 'Avg Spend', value: fmt(matchedMerch.avgTicket) },
            { label: 'Primary Mode', value: matchedMerch.primaryMode }
          ]
        }
      };
    }

    // Time-of-day query
    if (/\b(morning|afternoon|evening|night|time|kab)\b/i.test(lower)) {
      const rows = Object.entries(deep.timeOfDay).map(([slot, v]) => ({ label: `${slot} (${v.count})`, value: fmt(v.amount) }));
      const peak = Object.entries(deep.timeOfDay).sort((a, b) => b[1].amount - a[1].amount)[0];
      return {
        action: 'QUERY_TIME',
        mutated: false,
        reply: `Your peak spending window is ${peak[0]} (${fmt(peak[1].amount)} across ${peak[1].count} transactions).`,
        card: { title: 'Time-of-Day Spend', rows }
      };
    }

    // Budget query
    if (/\b(budget|limit|over)\b/i.test(lower)) {
      const rows = deep.categories.filter(c => c.budget > 0).map(c => ({
        label: `${c.category} (${c.budgetUsedPercent}%)`,
        value: `${fmt(c.amount)} / ${fmt(c.budget)}`
      }));
      return {
        action: 'QUERY_BUDGET',
        mutated: false,
        reply: rows.length ? `Here is your live category budget status:` : 'No category budgets set yet. Say "set food budget 5000" to create one.',
        card: { title: 'Budget Health', rows }
      };
    }

    // Today / Week query
    if (/\b(today|aaj)\b/i.test(lower)) {
      return {
        action: 'QUERY_TODAY',
        mutated: false,
        reply: `Today you've spent ${fmt(deep.totals.todaySpend)}. Balance left is ${fmt(bal)}.`,
        card: { title: 'Today Snapshot', rows: [{ label: 'Spent Today', value: fmt(deep.totals.todaySpend) }, { label: 'Balance Left', value: fmt(bal) }] }
      };
    }

    if (/\b(week|hafta|compare)\b/i.test(lower)) {
      const dir = deep.totals.weekDeltaPct >= 0 ? 'up' : 'down';
      return {
        action: 'QUERY_WEEK',
        mutated: false,
        reply: `This week's spend is ${fmt(deep.totals.weekSpend)} vs ${fmt(deep.totals.prevWeekSpend)} last week (${dir} ${Math.abs(deep.totals.weekDeltaPct)}%).`,
        card: {
          title: 'Weekly Pace',
          rows: [
            { label: 'Last 7 Days', value: fmt(deep.totals.weekSpend) },
            { label: 'Previous 7 Days', value: fmt(deep.totals.prevWeekSpend) },
            { label: 'Change', value: `${deep.totals.weekDeltaPct >= 0 ? '+' : ''}${deep.totals.weekDeltaPct}%` }
          ]
        }
      };
    }

    // Default full executive summary
    const top = deep.categories[0];
    const topMerch = deep.merchants[0];
    return {
      action: 'SUMMARY',
      mutated: false,
      reply: `You have ${fmt(bal)} available (${deep.totals.savingsRate}% retained).${top ? ` Top category: ${top.category} (${fmt(top.amount)}).` : ''}${topMerch ? ` Top merchant: ${topMerch.merchant} (${fmt(topMerch.total)}).` : ''}`,
      card: {
        title: 'Executive Snapshot',
        rows: [
          { label: 'Available Balance', value: fmt(bal) },
          { label: 'Total Outflow', value: fmt(deep.totals.outflow) },
          { label: 'Savings Rate', value: `${deep.totals.savingsRate}%` },
          ...(top ? [{ label: 'Top Category', value: `${top.category} · ${fmt(top.amount)}` }] : []),
          ...(topMerch ? [{ label: 'Top Merchant', value: `${topMerch.merchant} · ${fmt(topMerch.total)}` }] : [])
        ]
      }
    };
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
