/**
 * Banking domain service — calculations, filters, statements and linking.
 * All mutations go through here so balances and ledger entries stay in sync.
 */

const { store, persistStore, daysAgo, nextTxId } = require('../config/db');
const AIService = require('./aiService');

const CATEGORIES = AIService.CATEGORIES;

class BankingService {
  /** Currency and primary account used by the UI. */
  static getPrimaryAccount() {
    return store.accounts.find(a => a.is_primary) || store.accounts[0] || { currency: '₹' };
  }

  /** Summary metrics derived from the live ledger. */
  static getMetrics() {
    let income = 0;
    let spent = 0;
    const byCategory = {};

    store.transactions.forEach(t => {
      const amount = Number(t.amount) || 0;
      if (amount > 0) {
        income += amount;
      } else {
        spent += Math.abs(amount);
        const cat = CATEGORIES.includes(t.category) ? t.category : 'Transfer';
        byCategory[cat] = (byCategory[cat] || 0) + Math.abs(amount);
      }
    });

    const totalLiquidity = store.accounts.reduce((sum, a) => sum + (Number(a.balance) || 0), 0);
    const netSavings = income - spent;

    const breakdown = Object.entries(byCategory)
      .map(([category, amount]) => ({
        category,
        amount: Math.round(amount * 100) / 100,
        percent: spent > 0 ? Math.round((amount / spent) * 100) : 0
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      income: Math.round(income * 100) / 100,
      spent: Math.round(spent * 100) / 100,
      totalLiquidity: Math.round(totalLiquidity * 100) / 100,
      netSavings: Math.round(netSavings * 100) / 100,
      savingsRate: income > 0 ? Math.max(0, Math.round((netSavings / income) * 100)) : 0,
      activeAccounts: store.accounts.filter(a => a.status === 'active').length,
      transactionCount: store.transactions.length,
      breakdown,
      currency: this.getPrimaryAccount().currency || '₹'
    };
  }

  static getUserProfile() {
    return {
      user: store.users[0] || { full_name: 'Viraj Kumar' },
      accounts: store.accounts
    };
  }

  /**
   * Configure the user's real bank account. Replaces mock ledger with an
   * opening-balance entry so every figure on screen matches the real input.
   */
  static setupRealAccount({ full_name, bank_name, account_no, initial_balance, currency } = {}) {
    const name = String(full_name || 'Viraj Kumar').trim();
    const bank = String(bank_name || 'Bank').trim();
    const cleanAccountNo = String(account_no || '').replace(/\s+/g, '') || 'XXXX-0000';
    const balance = Number(initial_balance);
    if (!Number.isFinite(balance) || balance < 0) {
      throw new Error('Opening balance must be a valid positive number.');
    }

    if (store.users.length) store.users[0].full_name = name;

    const realAccount = {
      account_id: 1,
      user_id: 1,
      institution: bank,
      account_no: cleanAccountNo,
      account_type: 'savings',
      balance,
      currency: currency || '₹',
      status: 'active',
      is_primary: true,
      created_at: daysAgo(0)
    };
    store.accounts[0] = realAccount;

    store.transactions = [
      {
        tx_id: 1,
        tx_ref: `TX-OPEN-${Math.floor(1000 + Math.random() * 9000)}`,
        account_no: cleanAccountNo,
        title: 'Opening balance',
        category: 'Salary',
        amount: balance,
        payment_type: 'Bank transfer',
        merchant: `${bank} · account sync`,
        date: daysAgo(0),
        created_at: daysAgo(0),
        balance_after: balance
      }
    ];

    return { user: store.users[0], account: realAccount, transactions: store.transactions };
  }

  /** Transactions with optional category and relative-range filtering. */
  static getTransactions(category, range) {
    let list = [...store.transactions];

    if (category && category !== 'All') {
      list = list.filter(t => (t.category || '').toLowerCase() === category.toLowerCase());
    }

    if (range && range !== 'All') {
      const days = { Daily: 0, Weekly: 7, Monthly: 30 }[range];
      if (days !== undefined) {
        const now = new Date();
        list = list.filter(t => {
          const d = new Date(t.date || t.created_at);
          if (Number.isNaN(d.getTime())) return false;
          if (days === 0) return d.toDateString() === now.toDateString();
          return (now - d) / 86400000 <= days;
        });
      }
    }

    return list.sort((a, b) => new Date(b.date || b.created_at) - new Date(a.date || a.created_at));
  }

  /** Record a signed transaction and update the affected account balance. */
  static addTransaction({ amount, category = 'Food', merchant, payment_type = 'UPI', account_no, location = '' } = {}) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Enter an amount greater than zero.');
    }

    const acc = store.accounts.find(a => a.account_no === account_no) || this.getPrimaryAccount();
    const merchantName = String(merchant || 'Manual entry').trim();
    const prediction = AIService.classifySync(merchantName, amt);
    const explicit = CATEGORIES.includes(category) && category !== 'Transfer';
    const cat = explicit ? category : prediction.category;
    const signed = cat === 'Salary' ? amt : -amt;
    acc.balance = Math.round((acc.balance + signed) * 100) / 100;

    const date = new Date().toISOString();
    const entry = {
      tx_id: nextTxId(),
      tx_ref: `TX-${Math.floor(1000 + Math.random() * 9000)}`,
      account_no: acc.account_no,
      title: cat === 'Salary' ? 'Income received' : cat,
      category: cat,
      amount: signed,
      payment_type: payment_type || 'UPI',
      merchant: merchantName,
      location: location || 'On-Device',
      date,
      created_at: date,
      balance_after: acc.balance,
      manual: explicit,
      aiSuggested: !explicit,
      aiConfidence: prediction.confidence,
      aiSource: prediction.source
    };

    store.transactions.unshift(entry);
    persistStore();
    return entry;
  }

  /** Delete a transaction and reverse its effect on account balance. */
  static deleteTransaction(txId) {
    const id = Number(txId);
    const idx = store.transactions.findIndex(t => t.tx_id === id);
    if (idx === -1) throw new Error('Transaction not found.');
    const [removed] = store.transactions.splice(idx, 1);
    const acc = store.accounts.find(a => a.account_no === removed.account_no) || this.getPrimaryAccount();
    acc.balance = Math.round((acc.balance - (Number(removed.amount) || 0)) * 100) / 100;
    persistStore();
    return { removed, newBalance: acc.balance };
  }

  /** Set monthly budget cap for a category. */
  static setBudget(category, limit) {
    if (!CATEGORIES.includes(category)) throw new Error('Unknown category.');
    const val = Number(limit);
    if (!Number.isFinite(val) || val < 0) throw new Error('Invalid budget limit.');
    if (!store.budgets) store.budgets = {};
    store.budgets[category] = Math.round(val);
    persistStore();
    return store.budgets;
  }

  /** Auto-categorise a merchant name from statement text. */
  static categorizeMerchant(merchantName = '', amount = 0) {
    return AIService.classifySync(merchantName, amount).category;
  }

  /** Extract clean merchant name & payment mode from UPI/SMS/Bank narration. */
  static cleanNarration(raw) {
    const line = String(raw || '').trim();
    const upiMatch = line.match(/UPI\/(?:DR|CR)\/[^/]+\/([^/]+)/i);
    if (upiMatch) {
      return {
        merchant: upiMatch[1].replace(/[@._-].*$/, '').replace(/\s+/g, ' ').trim() || 'UPI Transfer',
        mode: 'UPI',
        isCredit: /UPI\/CR\//i.test(line)
      };
    }
    const smsToMatch = line.match(/\b(?:to|at|towards|paid to|sent to|merchant)\s+([A-Za-z0-9 &._'-]{2,32}?)(?:\s+(?:on|via|ref|utr|avl|bal|using|from|upi)\b|[.,;]|$)/i);
    const mode = /\bcard\b/i.test(line) ? 'Card' : /\b(neft|imps|rtgs|bank)\b/i.test(line) ? 'Bank transfer' : /\bcash\b/i.test(line) ? 'Cash' : 'UPI';
    const isCredit = /\b(credited|received|deposit|salary|refund|cashback|\bcr\b)\b/i.test(line);
    if (smsToMatch) {
      return { merchant: smsToMatch[1].trim(), mode, isCredit };
    }
    return {
      merchant: line.replace(/^(?:upi|neft|imps|pos|ach)[-\/\s:]*/i, '').replace(/\s+/g, ' ').trim() || 'Statement Entry',
      mode,
      isCredit
    };
  }

  /** Parse CSV / TSV / Bank SMS / UPI / narration exports into typed items. */
  static parseRawStatementText(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return [];

    return rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).flatMap(line => {
      if (/^(date|tx|transaction|timestamp|merchant|description|narration|s\.?no)\b/i.test(line)) return [];

      let parts = line.split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
      if (parts.length < 2) parts = line.split('\t').map(s => s.trim());
      if (parts.length < 2) parts = line.split('|').map(s => s.trim());

      let date = new Date().toISOString();
      let merchant = '';
      let category = '';
      let amount = NaN;
      let isCredit = false;
      let mode = 'UPI';

      if (parts.length >= 5) {
        // Real Bank CSV: Date, Narration, [Ref], Withdrawal/Debit, Deposit/Credit, [Balance]
        date = parts[0] || date;
        const cleaned = this.cleanNarration(parts[1]);
        merchant = cleaned.merchant;
        mode = cleaned.mode;
        const colA = parseFloat(String(parts[parts.length - 3] || '').replace(/[^0-9.-]/g, ''));
        const colB = parseFloat(String(parts[parts.length - 2] || '').replace(/[^0-9.-]/g, ''));
        const w = parseFloat(String(parts[2] || '').replace(/[^0-9.-]/g, ''));
        const d = parseFloat(String(parts[3] || '').replace(/[^0-9.-]/g, ''));
        if (Number.isFinite(d) && d > 0 && (!Number.isFinite(w) || w === 0)) { amount = d; isCredit = true; }
        else if (Number.isFinite(w) && w > 0) { amount = -Math.abs(w); }
        else if (Number.isFinite(colB) && colB > 0 && (!Number.isFinite(colA) || colA === 0)) { amount = colB; isCredit = true; }
        else if (Number.isFinite(colA) && colA > 0) { amount = -Math.abs(colA); }
      } else if (parts.length === 4) {
        const w = parseFloat(parts[2].replace(/[^0-9.-]/g, ''));
        const d = parseFloat(parts[3].replace(/[^0-9.-]/g, ''));
        if (Number.isFinite(d) && (!Number.isFinite(w) || parts[2] === '' || w === 0)) {
          date = parts[0];
          const cleaned = this.cleanNarration(parts[1]);
          merchant = cleaned.merchant; mode = cleaned.mode;
          amount = Math.abs(d); isCredit = true;
        } else {
          date = parts[0];
          const cleaned = this.cleanNarration(parts[1]);
          merchant = cleaned.merchant; mode = cleaned.mode;
          category = parts[2];
          amount = parseFloat(parts[3].replace(/[^0-9.-]/g, ''));
        }
      } else if (parts.length === 3) {
        const maybeAmount = parseFloat(parts[2].replace(/[^0-9.-]/g, ''));
        if (Number.isFinite(maybeAmount)) {
          date = parts[0];
          const cleaned = this.cleanNarration(parts[1]);
          merchant = cleaned.merchant; mode = cleaned.mode; isCredit = cleaned.isCredit;
          amount = maybeAmount;
        } else {
          const cleaned = this.cleanNarration(parts[0]);
          merchant = cleaned.merchant; mode = cleaned.mode; isCredit = cleaned.isCredit;
          category = parts[1];
          amount = parseFloat(parts[2].replace(/[^0-9.-]/g, ''));
        }
      } else if (parts.length === 2) {
        const cleaned = this.cleanNarration(parts[0]);
        merchant = cleaned.merchant; mode = cleaned.mode; isCredit = cleaned.isCredit;
        amount = parseFloat(parts[1].replace(/[^0-9.-]/g, ''));
      } else {
        // Freeform Bank SMS / UPI text line
        const amtMatch = line.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d+)?)/i) || line.match(/\b([\d,]+(?:\.\d+)?)\s*(?:rs\.?|inr|₹|debited|credited)/i);
        if (amtMatch) {
          amount = parseFloat(amtMatch[1].replace(/,/g, ''));
          const cleaned = this.cleanNarration(line.replace(amtMatch[0], ' '));
          merchant = cleaned.merchant; mode = cleaned.mode; isCredit = cleaned.isCredit;
        }
      }

      if (!Number.isFinite(amount) || amount === 0) return [];
      if (!category || !CATEGORIES.includes(category)) category = this.categorizeMerchant(merchant, amount);

      const lineCredit = isCredit || category === 'Salary' || /\+\s*[\d,]|\bcr\b|credited|refund|cashback|deposit/i.test(line);
      if (lineCredit) amount = Math.abs(amount);
      else amount = -Math.abs(amount);

      const parsedDate = new Date(date);
      const finalDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : new Date().toISOString();

      return [{ date: finalDate, merchant, category, amount, payment_type: mode, isCredit: lineCredit }];
    });
  }

  /** Bulk import statement items or raw text. */
  static importStatement(itemsOrRaw) {
    const items = typeof itemsOrRaw === 'string'
      ? this.parseRawStatementText(itemsOrRaw)
      : itemsOrRaw;

    if (!Array.isArray(items) || !items.length) {
      throw new Error('No valid transactions found in that statement.');
    }

    const acc = this.getPrimaryAccount();
    let imported = 0;

    items.forEach(item => {
      let amount = Number(item.amount);
      if (!Number.isFinite(amount)) return;

      const prediction = AIService.classifySync(item.merchant, amount);
      const category = CATEGORIES.includes(item.category) ? item.category : prediction.category;
      if (category !== 'Salary' && amount > 0 && !item.isCredit) amount = -Math.abs(amount);

      acc.balance = Math.round((acc.balance + amount) * 100) / 100;
      const date = item.date || daysAgo(0);
      store.transactions.unshift({
        tx_id: nextTxId(),
        tx_ref: `TX-IMP-${Math.floor(1000 + Math.random() * 9000)}`,
        account_no: acc.account_no,
        title: `${category} · statement`,
        category,
        amount,
        payment_type: item.payment_type || 'UPI',
        merchant: item.merchant || 'Statement entry',
        date,
        created_at: date,
        balance_after: acc.balance,
        manual: false,
        aiSuggested: true,
        aiConfidence: prediction.confidence,
        aiSource: prediction.source
      });
      imported++;
    });

    if (!imported) throw new Error('No valid amounts found in that statement.');
    persistStore();
    return { importedCount: imported, newBalance: acc.balance };
  }

  /** Simulate an open-banking link. */
  static linkBankAccount({ institution, account_type = 'checking', initial_balance = 5000 } = {}) {
    const bank = String(institution || 'Bank').trim();
    const amount = Number(initial_balance);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid opening balance.');

    const account = {
      account_id: store.accounts.length + 1,
      user_id: 1,
      institution: bank,
      account_no: `${bank.slice(0, 2).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}9182`,
      account_type,
      balance: amount,
      currency: this.getPrimaryAccount().currency || '₹',
      status: 'active',
      is_primary: false,
      created_at: daysAgo(0)
    };
    store.accounts.push(account);
    return account;
  }
}

module.exports = BankingService;
