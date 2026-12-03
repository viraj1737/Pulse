/**
 * PULSE Deep Analytics Engine
 *
 * Produces structured, 1-click drill-down intelligence across:
 * - Category budgets, totals, averages & shares
 * - Merchant lifetime dossiers (visits, total, average ticket, primary mode)
 * - Temporal patterns (time-of-day buckets, day-of-week, 14-day pulse, week-over-week)
 * - Payment channel breakdown (UPI, Card, Bank transfer, Cash)
 */

const { store } = require('../config/db');

function timeBucket(dateVal) {
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return 'Afternoon';
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'Morning';
  if (h >= 12 && h < 17) return 'Afternoon';
  if (h >= 17 && h < 22) return 'Evening';
  return 'Night';
}

function dayKey(dateVal) {
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

class AnalyticsService {
  static computeDeep(transactions = store.transactions, budgets = store.budgets || {}) {
    const txs = [...transactions].sort((a, b) => new Date(b.date || b.created_at) - new Date(a.date || a.created_at));
    const now = new Date();
    const todayKey = dayKey(now);
    const weekAgo = now.getTime() - 7 * 86400000;
    const twoWeeksAgo = now.getTime() - 14 * 86400000;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let inflow = 0;
    let outflow = 0;
    let todaySpend = 0;
    let weekSpend = 0;
    let prevWeekSpend = 0;
    let monthSpend = 0;

    const categories = {};
    const merchants = {};
    const modes = {};
    const timeOfDay = {
      Morning: { count: 0, amount: 0 },
      Afternoon: { count: 0, amount: 0 },
      Evening: { count: 0, amount: 0 },
      Night: { count: 0, amount: 0 }
    };
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => ({ day, amount: 0, count: 0 }));

    txs.forEach(t => {
      const amt = Number(t.amount) || 0;
      const d = new Date(t.date || t.created_at);
      const ts = d.getTime();
      const cat = t.category || 'Transfer';
      const merch = (t.merchant || t.title || 'Entry').trim();
      const mode = t.payment_type || t.mode || 'UPI';

      if (amt > 0) {
        inflow += amt;
        return;
      }

      const abs = Math.abs(amt);
      outflow += abs;

      if (dayKey(d) === todayKey) todaySpend += abs;
      if (ts >= monthStart) monthSpend += abs;
      if (ts >= weekAgo) weekSpend += abs;
      else if (ts >= twoWeeksAgo) prevWeekSpend += abs;

      // Category aggregation
      if (!categories[cat]) {
        categories[cat] = { category: cat, amount: 0, count: 0, budget: budgets[cat] || 0, topMerchants: {} };
      }
      categories[cat].amount += abs;
      categories[cat].count += 1;
      categories[cat].topMerchants[merch] = (categories[cat].topMerchants[merch] || 0) + abs;

      // Merchant aggregation
      const mKey = merch.toLowerCase();
      if (!merchants[mKey]) {
        merchants[mKey] = { merchant: merch, category: cat, total: 0, count: 0, lastDate: t.date || t.created_at, modes: {} };
      }
      merchants[mKey].total += abs;
      merchants[mKey].count += 1;
      merchants[mKey].modes[mode] = (merchants[mKey].modes[mode] || 0) + 1;

      // Payment mode aggregation
      if (!modes[mode]) modes[mode] = { mode, amount: 0, count: 0 };
      modes[mode].amount += abs;
      modes[mode].count += 1;

      // Time of day & weekday
      const bucket = timeBucket(d);
      timeOfDay[bucket].amount += abs;
      timeOfDay[bucket].count += 1;
      if (!Number.isNaN(ts)) {
        weekdays[d.getDay()].amount += abs;
        weekdays[d.getDay()].count += 1;
      }
    });

    const categoryList = Object.values(categories)
      .map(c => ({
        category: c.category,
        amount: Math.round(c.amount),
        count: c.count,
        avgTicket: Math.round(c.amount / Math.max(1, c.count)),
        sharePercent: outflow > 0 ? Math.round((c.amount / outflow) * 100) : 0,
        budget: c.budget,
        budgetUsedPercent: c.budget > 0 ? Math.round((c.amount / c.budget) * 100) : 0,
        topMerchants: Object.entries(c.topMerchants)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([name, total]) => ({ name, total: Math.round(total) }))
      }))
      .sort((a, b) => b.amount - a.amount);

    const merchantList = Object.values(merchants)
      .map(m => ({
        merchant: m.merchant,
        category: m.category,
        total: Math.round(m.total),
        count: m.count,
        avgTicket: Math.round(m.total / Math.max(1, m.count)),
        lastDate: m.lastDate,
        primaryMode: Object.entries(m.modes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'UPI'
      }))
      .sort((a, b) => b.total - a.total);

    const modeList = Object.values(modes)
      .map(m => ({
        ...m,
        amount: Math.round(m.amount),
        percent: outflow > 0 ? Math.round((m.amount / outflow) * 100) : 0
      }))
      .sort((a, b) => b.amount - a.amount);

    const weekDeltaPct = prevWeekSpend > 0
      ? Math.round(((weekSpend - prevWeekSpend) / prevWeekSpend) * 100)
      : 0;

    return {
      totals: {
        inflow: Math.round(inflow),
        outflow: Math.round(outflow),
        todaySpend: Math.round(todaySpend),
        weekSpend: Math.round(weekSpend),
        prevWeekSpend: Math.round(prevWeekSpend),
        weekDeltaPct,
        monthSpend: Math.round(monthSpend),
        savingsRate: inflow > 0 ? Math.max(0, Math.round(((inflow - outflow) / inflow) * 100)) : 0
      },
      categories: categoryList,
      merchants: merchantList,
      paymentModes: modeList,
      timeOfDay,
      weekdays
    };
  }
}

module.exports = AnalyticsService;
