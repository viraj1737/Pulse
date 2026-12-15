(() => {
  "use strict";
  const KEY = "folio_money_v1";
  const THEME_KEY = "pulse_ui_theme_v1";
  const MASK_KEY = "pulse_mask_v1";
  const cats = ["Food", "Home", "Transport", "Shopping", "Health", "Entertainment", "Salary", "Other"];
  const icons = {
    Food: "◉",
    Home: "⌂",
    Transport: "↗",
    Shopping: "◇",
    Health: "✚",
    Entertainment: "♫",
    Salary: "↙",
    Other: "•",
  };

  let data;
  try {
    data = JSON.parse(localStorage.getItem(KEY)) || { transactions: [], budgets: [], goals: [] };
  } catch {
    data = { transactions: [], budgets: [], goals: [] };
  }
  if (!Array.isArray(data.transactions)) data.transactions = [];
  if (!Array.isArray(data.goals)) data.goals = [];

  let type = "expense";
  let editId = null;
  let activeCatFilter = "";
  let wealthTab = "goals";
  let masked = localStorage.getItem(MASK_KEY) === "1";
  const today = new Date();

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const money = (n) => "₹" + Math.round(Number(n || 0)).toLocaleString("en-IN");
  const norm = (value) => String(value || "").trim().toLocaleLowerCase();
  const party = (entry) => entry.person || entry.name;
  const thisMonth = (t) => String(t.date || "").slice(0, 7) === localDate().slice(0, 7);

  function localDate(date = new Date()) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  function applyTheme(t) {
    const clean = t === "light" ? "light" : "dark";
    if (clean === "light") document.documentElement.setAttribute("data-theme", "light");
    else document.documentElement.removeAttribute("data-theme");
    try { localStorage.setItem(THEME_KEY, clean); } catch {}
    const meta = $("#metaTheme");
    if (meta) meta.setAttribute("content", clean === "light" ? "#f4f6fa" : "#05070d");
    try { window.PulseNative?.setThemeLight?.(clean === "light"); } catch {}
  }
  applyTheme(localStorage.getItem(THEME_KEY) || "dark");
  $("#themeBtn").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
    applyTheme(cur === "light" ? "dark" : "light");
  };

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      toast("Storage nearly full — export a backup soon");
    }
  }

  let toastTimer = null;
  function toast(s) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = s;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function groupDateLabel(dStr) {
    const tKey = localDate(new Date());
    const yD = new Date();
    yD.setDate(yD.getDate() - 1);
    const yKey = localDate(yD);
    if (dStr === tKey) return "Today";
    if (dStr === yKey) return "Yesterday";
    const d = new Date(dStr + "T12:00:00");
    return Number.isNaN(d.getTime()) ? dStr : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }

  function txRow(t) {
    const income = t.type === "income";
    const d = new Date(t.date + "T12:00:00");
    const dFmt = Number.isNaN(d.getTime()) ? t.date : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return `<div class="feed-row" role="button" tabindex="0" data-record="${esc(t.id)}"><div class="feed-ico">${icons[t.category] || "•"}</div><div><div class="feed-name">${esc(t.name)}</div><div class="feed-meta">${esc(t.category)} · ${dFmt}</div></div><div class="feed-amt ${income ? "positive" : ""}">${income ? "+" : "−"}${money(t.amount)}</div></div>`;
  }

  function buildGroupedList(rows) {
    const groups = new Map();
    rows.forEach((t) => {
      const lbl = groupDateLabel(t.date);
      if (!groups.has(lbl)) groups.set(lbl, []);
      groups.get(lbl).push(t);
    });
    return [...groups.entries()]
      .map(([lbl, items]) => `<div class="group-label">${esc(lbl)}</div>${items.map(txRow).join("")}`)
      .join("");
  }

  /* ---------- Cash Flow & Anti-Budget Intelligence Engine ---------- */
  function detectRecurring(txs) {
    const byKey = new Map();
    const knownRe = /\b(netflix|spotify|prime|hotstar|youtube|icloud|apple|rent|wifi|broadband|jio|airtel|electricity|water|gas|society|gym|sip|emi|insurance|maintenance)\b/i;
    txs.filter((t) => t.type === "expense").forEach((t) => {
      const k = norm(t.name);
      if (!k) return;
      if (!byKey.has(k)) byKey.set(k, { name: t.name, category: t.category, rows: [], total: 0 });
      const b = byKey.get(k);
      b.rows.push(t);
      b.total += t.amount;
    });
    return [...byKey.values()]
      .filter((x) => {
        const distinctDays = new Set(x.rows.map((r) => r.date)).size;
        return distinctDays >= 2 || (knownRe.test(x.name) && x.rows.length >= 1);
      })
      .map((x) => ({
        name: x.name,
        category: x.category,
        count: x.rows.length,
        avg: Math.round(x.total / x.rows.length),
        total: x.total,
        latest: x.rows.map((r) => r.date).sort().pop(),
      }))
      .sort((a, b) => b.avg - a.avg);
  }

  function renderCashFlow(tx) {
    const mo = tx.filter(thisMonth);
    const prevD = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const prevKey = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, "0")}`;
    const prevMo = tx.filter((t) => String(t.date || "").startsWith(prevKey));

    const curIn = mo.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0);
    const curOut = mo.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);
    const prevOut = prevMo.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);

    const allIn = tx.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0);
    const allOut = tx.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);

    const useMo = mo.length > 0;
    const refIn = useMo ? curIn : allIn;
    const refOut = useMo ? curOut : allOut;

    const recurring = detectRecurring(tx);
    const fixedTotal = recurring.reduce((s, r) => s + r.avg, 0);
    const freeCash = Math.max(0, refIn - refOut);
    const rate = refIn > 0 ? Math.max(0, Math.round(((refIn - refOut) / refIn) * 100)) : 0;
    const daysElapsed = useMo ? Math.max(1, today.getDate()) : Math.max(1, new Set(tx.map((t) => t.date)).size);
    const dailyAvg = Math.round(refOut / daysElapsed);
    const drift = prevOut > 0 ? Math.round(((curOut - prevOut) / prevOut) * 100) : 0;

    $("#safeToSpend").textContent = money(freeCash);
    $("#flowSummaryLine").textContent = refIn > 0
      ? `${useMo ? "This month" : "Overall"} you retained ${money(freeCash)} after outflows.`
      : "Log or import income & expenses to unlock cash flow velocity.";
    $("#savingsBadge").textContent = `${rate}% retained`;
    $("#flowMonthBurn").textContent = money(refOut);
    $("#flowDailyAvg").textContent = `${money(dailyAvg)}/d`;
    $("#flowFixedTotal").textContent = money(fixedTotal);
    $("#flowMomDrift").textContent = prevOut > 0 ? `${drift >= 0 ? "+" : ""}${drift}%` : "—";

    const expScope = (useMo ? mo : tx).filter((t) => t.type === "expense");
    const catTotals = new Map();
    expScope.forEach((t) => catTotals.set(t.category, (catTotals.get(t.category) || 0) + t.amount));
    const catSorted = [...catTotals.entries()].sort((a, b) => b[1] - a[1]);
    $("#catTotalLabel").textContent = `${money(refOut)} total · tap to inspect`;
    $("#categoryVelocity").innerHTML = catSorted.length
      ? catSorted.map(([cat, amt]) => {
          const pct = refOut > 0 ? Math.round((amt / refOut) * 100) : 0;
          return `<button type="button" class="vel-row" data-cat-filter="${esc(cat)}"><span class="vel-name">${icons[cat] || "•"} &nbsp;${esc(cat)}</span><span class="vel-amt">${money(amt)} · ${pct}%</span><div class="track"><div class="fill ${pct > 45 ? "warn" : ""}" style="width:${pct}%"></div></div></button>`;
        }).join("")
      : '<div class="empty">No expenses recorded yet.</div>';

    $("#recurringCount").textContent = `${recurring.length} detected`;
    $("#recurringList").innerHTML = recurring.length
      ? recurring.slice(0, 6).map((r) => `<div class="feed-row" data-cat-filter="${esc(r.category)}"><div class="feed-ico">${icons[r.category] || "↻"}</div><div><div class="feed-name">${esc(r.name)}</div><div class="feed-meta">${r.count}x · Last ${esc(r.latest)}</div></div><div class="feed-amt">${money(r.avg)}/mo</div></div>`).join("")
      : '<div class="empty">Repeat bills and subscriptions appear here automatically.</div>';

    const wk = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const wkSum = [0, 0, 0, 0, 0, 0, 0];
    tx.filter((t) => t.type === "expense").forEach((t) => {
      const d = new Date(t.date + "T12:00:00");
      if (!Number.isNaN(d.getTime())) wkSum[(d.getDay() + 6) % 7] += t.amount;
    });
    const maxWk = Math.max(1, ...wkSum);
    const peakIdx = wkSum.indexOf(Math.max(...wkSum));
    $("#peakDayLabel").textContent = Math.max(...wkSum) > 0 ? `Peak: ${wk[peakIdx]} (${money(wkSum[peakIdx])})` : "By day of week";
    $("#rhythmBars").innerHTML = wk.map((lbl, i) => {
      const h = Math.max(6, Math.round((wkSum[i] / maxWk) * 86));
      return `<div class="rhythm-col"><div class="rhythm-fill ${i === peakIdx && wkSum[i] > 0 ? "peak" : ""}" style="height:${h}px" title="${lbl}: ${money(wkSum[i])}"></div><small>${lbl}</small></div>`;
    }).join("");

    const merchMap = new Map();
    tx.filter((t) => t.type === "expense").forEach((t) => {
      const k = norm(t.name);
      if (!merchMap.has(k)) merchMap.set(k, { name: t.name, cat: t.category, total: 0, count: 0 });
      const m = merchMap.get(k);
      m.total += t.amount;
      m.count += 1;
    });
    const topM = [...merchMap.values()].sort((a, b) => b.total - a.total).slice(0, 5);
    $("#topMerchants").innerHTML = topM.length
      ? topM.map((m) => `<div class="feed-row" data-party="${esc(m.name)}"><div class="feed-ico">${icons[m.cat] || "•"}</div><div><div class="feed-name">${esc(m.name)}</div><div class="feed-meta">${m.count} visits · ${esc(m.cat)}</div></div><div class="feed-amt">−${money(m.total)}</div></div>`).join("")
      : '<div class="empty">Top merchants will rank here as entries grow.</div>';

    return { catSorted };
  }

  function render() {
    const tx = data.transactions || [];
    const mo = tx.filter(thisMonth);
    const inc = mo.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0);
    const out = mo.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);
    const allIn = tx.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0);
    const allOut = tx.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);
    const netBal = allIn - allOut;

    $("#monthLabel").textContent = today.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    $("#balance").textContent = masked ? "••••••" : (netBal < 0 ? "−" : "") + money(Math.abs(netBal));
    $("#maskBtn").textContent = masked ? "Show" : "Hide";
    $("#income").textContent = "+" + money(mo.length ? inc : allIn);
    $("#spent").textContent = "−" + money(mo.length ? out : allOut);
    const daysLeft = Math.max(1, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate() + 1);
    $("#dailyBurn").textContent = money(Math.max(0, netBal) / daysLeft);

    const loans = new Map();
    for (const entry of tx) {
      const k = norm(party(entry));
      if (!loans.has(k)) loans.set(k, []);
      loans.get(k).push(entry);
    }
    let payable = 0, receivable = 0;
    for (const recs of loans.values()) {
      const { due, owed } = totals(recs);
      payable += Math.max(0, due) + Math.max(0, -owed);
      receivable += Math.max(0, owed) + Math.max(0, -due);
    }
    $("#left").textContent = money(payable);
    $("#saved").textContent = money(receivable);

    const netSettle = receivable - payable;
    $("#kpiNetPeople").textContent = (netSettle < 0 ? "−" : "+") + money(Math.abs(netSettle));
    $("#kpiPeopleSub").textContent = receivable || payable ? `In ${money(receivable)} · Out ${money(payable)}` : "All settled";

    const todayKey = localDate();
    const todaySpend = tx.filter((t) => t.type === "expense" && t.date === todayKey).reduce((s, t) => s + t.amount, 0);
    if (todaySpend > 0) {
      $("#kpiLatestLabel").textContent = "Today";
      $("#kpiLatestVal").textContent = money(todaySpend);
      $("#kpiLatestSub").textContent = "Spent today";
    } else {
      const latestExp = [...tx].filter((t) => t.type === "expense").sort((a, b) => b.date.localeCompare(a.date))[0];
      const lSum = latestExp ? tx.filter((t) => t.type === "expense" && t.date === latestExp.date).reduce((s, t) => s + t.amount, 0) : 0;
      $("#kpiLatestLabel").textContent = latestExp ? "Latest Day" : "Today";
      $("#kpiLatestVal").textContent = money(lSum);
      $("#kpiLatestSub").textContent = latestExp ? groupDateLabel(latestExp.date) : "No spend yet";
    }

    const { catSorted } = renderCashFlow(tx);
    if (catSorted.length) {
      const [topC, topAmt] = catSorted[0];
      $("#kpiTopCat").textContent = `${icons[topC] || "•"} ${topC}`;
      $("#kpiTopCatSub").textContent = money(topAmt);
    } else {
      $("#kpiTopCat").textContent = "—";
      $("#kpiTopCatSub").textContent = "Tap to explore";
    }

    $("#insightText").textContent = tx.length
      ? `${tx.length} ${tx.length === 1 ? "entry" : "entries"} analyzed · Tap to ask questions`
      : "Ask about spending, balances, or paste bank details";

    const recent = [...tx].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    $("#recent").innerHTML = recent.length
      ? recent.map(txRow).join("")
      : '<div class="empty"><b>Your ledger starts here.</b>Import a bank PDF/CSV or tap ＋ Log to begin.</div>';

    const q = ($("#search")?.value || "").toLowerCase();
    const f = $("#filterType")?.value || "all";
    const sorted = [...tx]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((t) => (f === "all" || t.type === f) && (!activeCatFilter || t.category === activeCatFilter) && (!q || (t.name + " " + t.category + " " + (t.reason || "")).toLowerCase().includes(q)));

    $("#txTotalSummary").textContent = `${sorted.length} of ${tx.length} entries` + (activeCatFilter ? ` · ${activeCatFilter}` : "");
    $("#clearCatFilter").hidden = !activeCatFilter;
    $("#allTransactions").innerHTML = sorted.length
      ? buildGroupedList(sorted)
      : '<div class="empty"><b>No matching entries.</b>Try clearing filters or logging a new payment.</div>';

    renderChart(tx);
    renderGoals();
    renderPeople();
  }

  function renderChart(tx) {
    const months = Array.from({ length: 6 }, (_, i) => new Date(today.getFullYear(), today.getMonth() - 5 + i, 1));
    const values = months.map((d) => {
      const m = tx.filter((t) => {
        const x = new Date(t.date + "T12:00:00");
        return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear();
      });
      return {
        in: m.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0),
        out: m.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0),
        label: d.toLocaleDateString("en", { month: "short" }),
      };
    });
    const max = Math.max(1, ...values.flatMap((v) => [v.in, v.out]));
    $("#chart").innerHTML = values
      .map((v) => `<div class="chart-col"><div class="bar-pair"><div class="bar in" style="height:${v.in ? Math.max(4, (v.in / max) * 100) : 2}%" title="In ${money(v.in)}"></div><div class="bar out" style="height:${v.out ? Math.max(4, (v.out / max) * 100) : 2}%" title="Out ${money(v.out)}"></div></div><small>${v.label}</small></div>`)
      .join("");
  }

  function renderGoals() {
    const goals = data.goals || [];
    $("#goalsList").innerHTML = goals.length
      ? goals.map((g, i) => {
          const pct = Math.round(g.target ? (g.saved / g.target) * 100 : 0);
          return `<section class="panel"><div class="panel-head"><h3>${esc(g.name)}</h3><span><button type="button" data-add-goal="${i}">+ Deposit</button> <button type="button" class="link-soft" data-remove-goal="${i}">Remove</button></span></div><div class="stat-val">${money(g.saved)} <span class="sub">of ${money(g.target)}</span></div><div class="track" style="margin-top:14px"><div class="fill good" style="width:${Math.min(100, pct)}%"></div></div><div class="feed-meta" style="margin-top:9px">${pct}% funded</div></section>`;
        }).join("")
      : '<div class="panel empty"><b>No savings goals yet.</b>Create a target for what you are building toward.</div>';
  }

  function showView(name) {
    const valid = ["overview", "flow", "transactions", "wealth"].includes(name) ? name : "overview";
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + valid));
    $$("[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === valid));
    $("#crumb").textContent = { overview: "Overview", flow: "Cash Flow", transactions: "Activity", wealth: "Wealth" }[valid];
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setWealthTab(tab) {
    wealthTab = tab === "people" ? "people" : "goals";
    $$("[data-wealth]").forEach((b) => {
      const act = b.dataset.wealth === wealthTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    $("#wealthGoalsPane").hidden = wealthTab !== "goals";
    $("#wealthPeoplePane").hidden = wealthTab !== "people";
    $("#goalBtn").hidden = wealthTab !== "goals";
  }

  $$("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.go)));
  $$("[data-wealth]").forEach((b) => b.addEventListener("click", () => setWealthTab(b.dataset.wealth)));
  $("#kpiPeopleCard").onclick = () => { setWealthTab("people"); showView("wealth"); };
  $("#maskBtn").onclick = () => {
    masked = !masked;
    try { localStorage.setItem(MASK_KEY, masked ? "1" : "0"); } catch {}
    render();
  };
  $("#clearCatFilter").onclick = () => { activeCatFilter = ""; render(); };

  document.addEventListener("click", (e) => {
    const catBtn = e.target.closest("[data-cat-filter]");
    if (catBtn) {
      activeCatFilter = catBtn.dataset.catFilter;
      render();
      showView("transactions");
      return;
    }
    const person = e.target.closest("[data-party]");
    if (person) return personSheet(person.dataset.party);
    const row = e.target.closest("[data-record]");
    if (row) {
      const rec = data.transactions.find((t) => String(t.id) === row.dataset.record);
      if (rec) recordSheet(rec);
    }
  });

  /* ---------- Entry Modal & CRUD ---------- */
  const kinds = {
    expense: ["Purchase", "Money lent", "Loan repaid"],
    income: ["Receipt", "Money borrowed", "Repayment received"],
  };
  function updateKinds() {
    $("#hint").textContent = "";
    $("#kind").innerHTML = kinds[type].map((label) => "<option>" + label + "</option>").join("");
  }
  $("#addBtn").onclick = () => {
    $("#entryForm").reset();
    $("#date").value = localDate();
    type = "expense";
    editId = null;
    updateKinds();
    $("#modalTitle").textContent = "Log payment";
    $$("[data-type]").forEach((b) => b.classList.toggle("selected", b.dataset.type === "expense"));
    $("#modalWrap").classList.add("open");
    setTimeout(() => $("#amount").focus(), 60);
  };
  $$("[data-type]").forEach((b) => (b.onclick = () => {
    type = b.dataset.type;
    updateKinds();
    $$("[data-type]").forEach((x) => x.classList.toggle("selected", x === b));
    $("#category").value = type === "income" ? "Salary" : "Food";
  }));
  $$("[data-close]").forEach((b) => (b.onclick = () => b.closest(".modal-wrap").classList.remove("open")));
  $$(".modal-wrap").forEach((w) => (w.onclick = (e) => { if (e.target === w) w.classList.remove("open"); }));

  $("#entryForm").onsubmit = (e) => {
    e.preventDefault();
    const amount = Number($("#amount").value);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (!$("#description").value.trim()) return toast("Enter a merchant or title");
    if (!["Purchase", "Receipt"].includes($("#kind").value) && !$("#person").value.trim()) {
      toast("Enter a person for this loan");
      $("#person").focus();
      return;
    }
    const entry = {
      id: editId ?? (crypto.randomUUID?.() || String(Date.now())),
      person: $("#person").value.trim(),
      reason: $("#reason").value.trim(),
      kind: $("#kind").value,
      type,
      amount,
      name: $("#description").value.trim(),
      category: $("#category").value,
      date: $("#date").value,
    };
    if (editId !== null) data.transactions[data.transactions.findIndex((t) => t.id === editId)] = entry;
    else data.transactions.push(entry);
    save();
    render();
    $("#modalWrap").classList.remove("open");
    toast("Entry saved");
  };
  $("#search").oninput = render;
  $("#filterType").onchange = render;

  function simple(title, fields, submit) {
    $("#simpleTitle").textContent = title;
    $("#simpleFields").innerHTML = fields;
    $("#simpleForm").onsubmit = (e) => {
      e.preventDefault();
      submit();
      $("#simpleModal").classList.remove("open");
      render();
    };
    $("#simpleModal").classList.add("open");
  }
  $("#goalBtn").onclick = () => simple(
    "Create savings goal",
    `<div class="field"><label>Goal name</label><input id="goalName" maxlength="50" placeholder="Emergency fund" required></div><div class="field"><label>Target amount</label><input id="goalAmount" type="number" min="1" placeholder="50000" required></div><div class="field"><label>Already saved</label><input id="goalSaved" type="number" min="0" value="0"></div>`,
    () => {
      data.goals.push({ name: $("#goalName").value.trim(), target: Number($("#goalAmount").value), saved: Number($("#goalSaved").value) || 0 });
      save();
      toast("Goal created");
    },
  );
  $("#goalsList").onclick = (e) => {
    const add = e.target.closest("[data-add-goal]");
    if (add) {
      const goal = data.goals[Number(add.dataset.addGoal)];
      simple("Deposit to " + goal.name, '<div class="field"><label for="contribution">Contribution (₹)</label><input id="contribution" type="number" min=".01" step=".01" required></div>', () => {
        goal.saved += Number($("#contribution").value);
        save();
        toast("Goal updated");
      });
      return;
    }
    const rem = e.target.closest("[data-remove-goal]");
    if (rem) {
      data.goals.splice(Number(rem.dataset.removeGoal), 1);
      save();
      render();
    }
  };

  /* ---------- Multi-Format Import (PDF / CSV / TXT / JSON) ---------- */
  const decodeBytes = (bytes) => {
    let enc = "utf-8";
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) enc = "utf-16le";
    else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) enc = "utf-16be";
    return new TextDecoder(enc).decode(bytes).replace(/^\uFEFF/, "");
  };
  let pdfJsMod = null;
  async function extractPdfText(bytes, password = "") {
    if (!pdfJsMod) {
      try {
        pdfJsMod = await import("./vendor/pdf.min.mjs");
        pdfJsMod.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.mjs";
      } catch {
        pdfJsMod = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.149/legacy/build/pdf.min.mjs");
        pdfJsMod.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.149/legacy/build/pdf.worker.min.mjs";
      }
    }
    const opts = { data: bytes.slice() };
    if (password) opts.password = password;
    const pdf = await pdfJsMod.getDocument(opts).promise;
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const rows = new Map();
      content.items.forEach((it) => {
        const s = (it.str || "").trim();
        if (!s) return;
        const y = Math.round((it.transform ? it.transform[5] : 0) / 3) * 3;
        const x = it.transform ? it.transform[4] : 0;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x, s, w: it.width || 0 });
      });
      [...rows.keys()].sort((a, b) => b - a).forEach((y) => {
        const cols = rows.get(y).sort((a, b) => a.x - b.x);
        let ln = "", prevEnd = -999;
        cols.forEach((c) => {
          if (prevEnd > -999) ln += c.x - prevEnd > 7 ? " | " : " ";
          ln += c.s;
          prevEnd = c.x + c.w;
        });
        if (ln.trim()) lines.push(ln.trim());
      });
    }
    return lines.join("\n");
  }
  function inferStmtCategory(text, isIncome) {
    const t = String(text || "").toLowerCase();
    if (isIncome && /\b(salary|payroll|stipend|dividend|bonus|wages)\b/.test(t)) return "Salary";
    if (/\b(swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|cafe|coffee|starbucks|chai|tea|pizza|burger|biryani|restaurant|canteen|bakery|food|dining)\b/.test(t)) return "Food";
    if (/\b(uber|ola|rapido|metro|irctc|indigo|air\s*india|petrol|diesel|fuel|hpcl|bpcl|ioc|fastag|toll|cab|bus|train|flight)\b/.test(t)) return "Transport";
    if (/\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance\s*digital|apple|mall|store)\b/.test(t)) return "Shopping";
    if (/\b(rent|electricity|water|broadband|wifi|jio|airtel|vi\b|bsnl|gas|maintenance|society|emi|bill)\b/.test(t)) return "Home";
    if (/\b(apollo|1mg|pharmeasy|practo|hospital|clinic|medical|pharmacy|medplus|health|lab)\b/.test(t)) return "Health";
    if (/\b(netflix|spotify|prime|hotstar|bookmyshow|pvr|inox|youtube|sony\s*liv|cinema|gaming)\b/.test(t)) return "Entertainment";
    return isIncome ? "Salary" : "Other";
  }
  function parseStmtDate(val) {
    const s = String(val || "").trim();
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i);
    if (dmy) {
      const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      return `${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
    const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const d = new Date(s.replace(/^(\d{1,2})[\s\-,]+([A-Za-z]{3})[\s\-,]+(\d{2,4}).*$/, (_, dd, m, yy) => `${dd} ${m} ${yy.length === 2 ? "20" + yy : yy}`));
    if (!Number.isNaN(d.getTime())) return localDate(d);
    const monDY = s.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{2,4})/);
    if (monDY) {
      const d2 = new Date(`${monDY[1]} ${monDY[2]} ${monDY[3].length === 2 ? "20" + monDY[3] : monDY[3]}`);
      if (!Number.isNaN(d2.getTime())) return localDate(d2);
    }
    return localDate();
  }
  function parseStatementText(rawText) {
    const clean = String(rawText || "").replace(/^\uFEFF/, "");
    const rawLines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const startsWithDate = (s) => /^(?:\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\s\-\/,]+[A-Za-z]{3}[\s\-\/,]+\d{2,4}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{2,4}|\d{4}-\d{2}-\d{2})\b/.test(s);
    const isTimeOnly = (s) => /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?$/i.test(String(s || "").trim());
    const hasAmtHint = (s) => /(?:rs\.?|inr|₹|\b\d[\d,]*\.\d{2}\b|\b(debit|credit|dr|cr)\b)/i.test(s);
    const hasBalCol = rawLines.slice(0, 60).some((l) => /\b(closing\s*bal|running\s*bal|balance)\b/i.test(l));
    let colDeb = -1, colCred = -1;
    for (const hl of rawLines.slice(0, 60)) {
      const cols = hl.split(/[|,\t;]/).map((s) => s.trim().toLowerCase());
      if (cols.length >= 3 && cols.some((c) => /\b(debit|withdrawal|dr)\b/.test(c)) && cols.some((c) => /\b(credit|deposit|cr)\b/.test(c))) {
        colDeb = cols.findIndex((c) => /\b(debit|withdrawal)\b|\bdr\b/.test(c));
        colCred = cols.findIndex((c) => /\b(credit|deposit)\b|\bcr\b/.test(c));
        break;
      }
    }
    const lines = [];
    for (const l of rawLines) {
      if (lines.length && startsWithDate(lines[lines.length - 1]) && !startsWithDate(l) && (!hasAmtHint(lines[lines.length - 1]) || (!/[|,\t]/.test(l) && !/\b\d[\d,]*\.\d{2}\b/.test(l) && l.length < 75))) {
        lines[lines.length - 1] += (/[|]/.test(lines[lines.length - 1]) || /[|]/.test(l) ? " | " : " ") + l;
      } else lines.push(l);
    }
    const parseNum = (s) => {
      const raw = String(s || "").trim();
      if (!raw || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(raw)) return NaN;
      if (/^\d{8,}$/.test(raw.replace(/\D/g, "")) && !/[.,]/.test(raw)) return NaN;
      const cl = raw.replace(/\/-$/, "").replace(/,/g, "").replace(/(?:rs\.?|inr|₹|\(\s*(?:cr|dr)\.?\s*\)|\bcr\.?\b|\bdr\.?\b|\s)/gi, "").replace(/^\((.+)\)$/, "-$1").replace(/\.+$/, "");
      if (!/^-?\d+(?:\.\d+)?$/.test(cl)) return NaN;
      const n = parseFloat(cl);
      return Number.isFinite(n) && Math.abs(n) <= 10000000 ? n : NaN;
    };
    const cleanName = (txt) => {
      let s = String(txt || "").replace(/\s+/g, " ").trim();
      const upi = s.match(/UPI\/(?:DR|CR)\/[^\/]+\/([^\/|]+)/i);
      if (upi) return upi[1].replace(/[@._-].*$/, "").trim() || "UPI Transfer";
      s = s.replace(/^(?:paid\s+to|received\s+from|sent\s+to|upi[-\/\s:]*(?:dr|cr)?[-\/\s:]*(?:\d+[-\/\s:]*)?|neft[-\/\s:]*|imps[-\/\s:]*|pos[-\/\s:]*)/i, "");
      s = s.replace(/\s+(?:on|via|ref|utr|txnid|transaction\s*id).*$/i, "").trim();
      return s.slice(0, 64) || "Statement entry";
    };
    const items = [];
    lines.forEach((line, idx) => {
      if (/^(date|tx|transaction\s*date|txn\s*date|merchant|description|narration|s\.?no|particulars|value\s*dt|statement\s*of|opening\s*balance)\b/i.test(line)) return;
      if (/\b(opening\s*balance|closing\s*balance|statement\s*summary|page\s*\d+\s*of\s*\d+|total\s*debits|total\s*credits)\b/i.test(line)) return;
      const parts = line.includes("|") ? line.split("|").map((s) => s.trim())
        : line.includes("\t") ? line.split("\t").map((s) => s.trim())
        : /;/.test(line) && line.split(";").length >= 3 ? line.split(";").map((s) => s.trim().replace(/^["']|["']$/g, ""))
        : /,/.test(line) && line.split(/,(?![\d,]*\.\d{2}\b|\d{3}\b)/).length >= 2 ? line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)(?!\d{2,3}(?:,|\.\d{2}|\b))/).map((s) => s.trim().replace(/^["']|["']$/g, ""))
        : /\s{3,}/.test(line) ? line.split(/\s{3,}/).map((s) => s.trim()) : [line];
      while (parts.length > 2 && parts[parts.length - 1] === "") parts.pop();
      let date = localDate(), name = "", amount = NaN, isIncome = false;
      if (parts.length >= 4) {
        date = parseStmtDate(parts[0]);
        let ni = 1;
        while (ni < parts.length - 2 && (startsWithDate(parts[ni]) || isTimeOnly(parts[ni]) || !parts[ni])) ni++;
        name = cleanName(parts[ni]);
        isIncome = /\b(credit|credited|received|salary|refund|cashback|\bcr\b)\b|UPI\/CR\//i.test(parts[ni]);
        if (colDeb >= 0 && colCred >= 0 && parts.length > Math.max(colDeb, colCred)) {
          const dv = parseNum(parts[colDeb]), cv = parseNum(parts[colCred]);
          if (Number.isFinite(cv) && cv > 0 && (!Number.isFinite(dv) || dv === 0)) { amount = cv; isIncome = true; }
          else if (Number.isFinite(dv) && dv > 0) { amount = dv; isIncome = false; }
        }
        if (!Number.isFinite(amount)) {
          const tail = parts.slice(ni + 1);
          const nums = tail.map((p) => ({ raw: p, val: parseNum(p) }));
          const valid = nums.filter((x) => Number.isFinite(x.val) && x.val !== 0);
          if (hasBalCol && valid.length >= 2 && nums.length >= 3 && Number.isFinite(nums[nums.length - 1].val)) {
            const w = nums[nums.length - 3].val, d = nums[nums.length - 2].val;
            if (Number.isFinite(d) && d > 0 && (!Number.isFinite(w) || w === 0)) { amount = d; isIncome = true; }
            else if (Number.isFinite(w) && w > 0) { amount = w; isIncome = false; }
            else amount = Math.abs(valid[valid.length - 2].val);
          } else if (hasBalCol && valid.length >= 2) {
            const chosen = valid[valid.length - 2];
            amount = Math.abs(chosen.val);
            if (/\bcr\b/i.test(chosen.raw)) isIncome = true;
          } else if (tail.length === 2) {
            const w = nums[0].val, d = nums[1].val;
            if (Number.isFinite(d) && d > 0 && /^(debit|dr|withdrawal)$/i.test(tail[0])) { amount = d; isIncome = false; }
            else if (Number.isFinite(d) && d > 0 && (!Number.isFinite(w) || w === 0)) { amount = d; isIncome = true; }
            else if (Number.isFinite(w) && w > 0) { amount = Math.abs(w); isIncome = false; }
          } else if (valid.length) {
            const chosen = valid.length >= 2 && Math.abs(valid[valid.length - 1].val) > Math.abs(valid[valid.length - 2].val) * 3 ? valid[valid.length - 2] : valid[valid.length - 1];
            amount = Math.abs(chosen.val);
            if (/\bcr\b/i.test(chosen.raw)) isIncome = true;
          }
          if (tail.some((p) => /^(debit|dr)$/i.test(String(p || "").trim()))) isIncome = false;
        }
      } else if (parts.length === 3) {
        const a = parseNum(parts[2]);
        if (Number.isFinite(a)) {
          date = parseStmtDate(parts[0]);
          name = cleanName(parts[1]);
          isIncome = a > 0 && (parts[2].startsWith("+") || /\b(cr|credit|salary|refund)\b/i.test(line));
          amount = Math.abs(a);
        }
      } else if (parts.length === 2) {
        name = cleanName(parts[0]);
        const a = parseNum(parts[1]);
        if (Number.isFinite(a)) { amount = Math.abs(a); isIncome = parts[1].startsWith("+") || /\b(cr|credit|salary)\b/i.test(line); }
      } else {
        const dtM = line.match(/^(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\s\-\/,]+[A-Za-z]{3}[\s\-\/,]+\d{2,4}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{2,4}|\d{4}-\d{2}-\d{2})\s+(.+)$/);
        if (dtM) {
          date = parseStmtDate(dtM[1]);
          const nums = [...dtM[2].matchAll(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\b(?:\s*(CR|DR))?/gi)]
            .filter((m) => !/^\d{8,}$/.test(m[1].replace(/,/g, "")) && (/\./.test(m[1]) || /(?:₹|rs\.?|inr)/i.test(m[0]) || /\b(CR|DR)\b/i.test(m[0])));
          if (nums.length) {
            const chosen = hasBalCol && nums.length >= 2 ? nums[nums.length - 2] : nums[0];
            amount = parseFloat(chosen[1].replace(/,/g, ""));
            name = cleanName(dtM[2].slice(0, chosen.index).replace(/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?\s*/i, ""));
            isIncome = (chosen[2] && /cr/i.test(chosen[2])) || /\b(credited|received|salary|refund|cashback)\b/i.test(dtM[2]);
          }
        }
        if (!Number.isFinite(amount)) {
          const m = line.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i) || line.match(/\b([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹|debited|credited)/i);
          if (m) {
            amount = parseFloat(m[1].replace(/,/g, ""));
            name = cleanName(line.replace(m[0], " "));
            isIncome = /\b(credited|received|salary|refund|cashback|\bcr\b)\b/i.test(line);
          }
        }
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return;
      const cat = inferStmtCategory(name, isIncome);
      const tType = isIncome || cat === "Salary" ? "income" : "expense";
      items.push({
        id: "imp-" + Date.now() + "-" + idx + "-" + Math.random().toString(36).slice(2, 6),
        name,
        category: cat,
        type: tType,
        kind: tType === "income" ? "Receipt" : "Purchase",
        amount: Math.round(amount * 100) / 100,
        date,
        person: name,
        reason: "Imported statement",
      });
    });
    return items;
  }

  function commitImportedRows(rows) {
    const existing = new Set((data.transactions || []).map((t) => `${norm(t.name)}|${Math.round(t.amount)}|${t.date}`));
    let added = 0;
    rows.forEach((r) => {
      const k = `${norm(r.name)}|${Math.round(r.amount)}|${r.date}`;
      if (existing.has(k)) return;
      existing.add(k);
      data.transactions.push(r);
      added++;
    });
    return { added, skipped: rows.length - added };
  }

  function previewImportedStatement(filename, rows) {
    if (!rows.length) {
      toast("No transactions found in " + (filename || "file"));
      return;
    }
    const inc = rows.filter((r) => r.type === "income").reduce((s, r) => s + r.amount, 0);
    const out = rows.filter((r) => r.type === "expense").reduce((s, r) => s + r.amount, 0);
    sheet(
      "Import " + rows.length + " entries?",
      `<p class="sub" style="margin-bottom:10px">From <b>${esc(filename || "statement")}</b> · <span class="positive">+${money(inc)}</span> · −${money(out)}</p>` +
        `<div style="max-height:210px;overflow:auto;margin-bottom:14px">${rows.slice(0, 6).map(txRow).join("")}</div>` +
        `<button type="button" class="button primary" id="confirmStmtImport" style="width:100%;padding:13px">Import ${rows.length} transactions</button>`,
    );
    $("#confirmStmtImport").onclick = () => {
      const res = commitImportedRows(rows);
      detail.close();
      save();
      render();
      showView("overview");
      toast(res.added ? `Imported ${res.added} transactions` : `All ${rows.length} entries already in ledger`);
    };
  }

  function validBackup(value) {
    const number = (n) => Number.isFinite(n) && n >= 0;
    const text = (s) => typeof s === "string";
    return (
      value &&
      Array.isArray(value.transactions) &&
      value.transactions.every((t) => t && ["string", "number"].includes(typeof t.id) && text(t.name) && text(t.category) && text(t.date) && /^\d{4}-\d\d-\d\d$/.test(t.date) && kinds[t.type]?.includes(t.kind || kinds[t.type][0]) && number(t.amount) && [t.person, t.reason].every((x) => x == null || text(x))) &&
      new Set(value.transactions.map((t) => String(t.id))).size === value.transactions.length &&
      (!value.goals || (Array.isArray(value.goals) && value.goals.every((g) => g && text(g.name) && number(g.target) && number(g.saved))))
    );
  }

  async function handleImportedBytes(filename, bytes, password = "") {
    const isPdf = /\.pdf$/i.test(filename || "") || (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
    if (isPdf) {
      toast("Reading PDF statement…");
      try {
        const text = await extractPdfText(bytes, password);
        if (!text.trim()) {
          toast("Scanned PDF has no selectable text — export CSV or digital PDF");
          return;
        }
        previewImportedStatement(filename, parseStatementText(text));
      } catch (err) {
        if (err && (err.name === "PasswordException" || /password/i.test(err.message || ""))) {
          sheet(
            "Password-protected PDF",
            `<p class="sub" style="margin-bottom:10px">Enter the password for <b>${esc(filename || "statement.pdf")}</b>${password ? ' (<span style="color:var(--coral)">incorrect password</span>)' : ""}.</p>` +
              `<form id="pdfPwdForm"><div class="field"><label for="pdfPwdVal">PDF Password</label><input id="pdfPwdVal" type="password" placeholder="DOB / Customer ID / PAN" required></div>` +
              `<button class="button primary" type="submit" style="width:100%;padding:13px">Unlock &amp; import</button></form>`,
          );
          $("#pdfPwdForm").onsubmit = (ev) => {
            ev.preventDefault();
            const pwd = $("#pdfPwdVal").value;
            if (pwd) handleImportedBytes(filename, bytes, pwd);
          };
          setTimeout(() => $("#pdfPwdVal")?.focus(), 80);
        } else {
          toast("Could not read PDF: " + (err?.message || "unsupported format"));
        }
      }
      return;
    }
    const raw = decodeBytes(bytes);
    if (raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        if (validBackup(parsed)) {
          sheet(
            "Restore backup?",
            `<p class="sub" style="margin-bottom:14px">Replace current ledger with ${parsed.transactions.length} transactions from backup?</p><button type="button" class="button primary" id="restore" style="width:100%;padding:13px">Replace ledger</button>`,
          );
          $("#restore").onclick = () => {
            detail.close();
            data = { transactions: parsed.transactions, goals: parsed.goals || [], budgets: parsed.budgets || [] };
            save();
            render();
            toast("Backup imported");
          };
          return;
        }
        const legacyRows = Array.isArray(parsed?.txs) ? parsed.txs : (Array.isArray(parsed) ? parsed : null);
        if (legacyRows) {
          const mapped = legacyRows.filter((t) => t && Number(t.amount) !== 0).map((t, idx) => {
            const n = Number(t.amount);
            const tType = n > 0 || t.category === "Salary" ? "income" : "expense";
            return {
              id: t.id || "imp-" + Date.now() + "-" + idx,
              name: String(t.merchant || t.name || "Entry").slice(0, 70),
              category: cats.includes(t.category) ? t.category : inferStmtCategory(t.merchant || t.name, tType === "income"),
              type: tType,
              kind: tType === "income" ? "Receipt" : "Purchase",
              amount: Math.round(Math.abs(n) * 100) / 100,
              date: parseStmtDate(t.date),
              person: String(t.merchant || t.name || "Entry").slice(0, 70),
              reason: String(t.location || t.reason || "Imported JSON"),
            };
          });
          previewImportedStatement(filename, mapped);
          return;
        }
      } catch {}
    }
    previewImportedStatement(filename, parseStatementText(raw));
  }

  window.__onNativeFilePicked = (_purpose, filename, b64) => {
    try {
      const bin = atob(b64 || "");
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      handleImportedBytes(filename || "statement", bytes);
    } catch {
      toast("Could not read selected file");
    }
  };
  const triggerImport = () => {
    if (window.PulseNative && typeof window.PulseNative.pickFile === "function") {
      window.PulseNative.pickFile("statement");
    } else {
      $("#importFile").click();
    }
  };
  $("#importBtn").onclick = triggerImport;
  $("#quickImportLink").onclick = triggerImport;
  $("#importFile").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      await handleImportedBytes(file.name, new Uint8Array(buf));
    } catch {
      toast("Could not read file");
    }
    e.target.value = "";
  };

  /* ---------- People, Sheets & Export ---------- */
  function people() {
    return [...new Map(data.transactions.map((t) => [norm(party(t)), party(t)])).values()].filter(Boolean).sort((a, b) => a.localeCompare(b));
  }
  function historyFor(name) {
    return data.transactions.filter((t) => norm(party(t)) === norm(name)).sort((a, b) => b.date.localeCompare(a.date));
  }
  function totals(rows) {
    const sum = (pred) => rows.reduce((n, t) => n + (pred(t) ? Math.round(t.amount * 100) : 0), 0) / 100;
    return {
      paid: sum((t) => t.type === "expense"),
      received: sum((t) => t.type === "income"),
      due: sum((t) => t.kind === "Money borrowed") - sum((t) => t.kind === "Loan repaid"),
      owed: sum((t) => t.kind === "Money lent") - sum((t) => t.kind === "Repayment received"),
    };
  }
  function renderPeople() {
    const list = people();
    $("#names").innerHTML = list.map((n) => '<option value="' + esc(n) + '"></option>').join("");
    $("#peopleList").innerHTML = list.length
      ? list.map((name) => {
          const rows = historyFor(name), t = totals(rows);
          return `<button type="button" class="personRow" data-party="${esc(name)}"><span><b>${esc(name)}</b><small>${rows.length} entries · ${esc(rows[0].date)}</small></span><span>${money(t.paid)} paid ›</span></button>`;
        }).join("")
      : '<p class="empty">Add a payment or import a statement to track payees and loans.</p>';
  }

  const detail = $("#detail");
  function sheet(title, body) {
    $("#detailTitle").textContent = title;
    $("#detailBody").innerHTML = body;
    if (!detail.open) detail.showModal();
    detail.scrollTop = 0;
  }
  $("#dismiss").onclick = () => detail.close();

  function personSheet(name) {
    const rows = historyFor(name), total = totals(rows);
    const box = (label, value) => "<div>" + label + "<strong>" + money(value) + "</strong></div>";
    sheet(
      name,
      '<div class="pair">' + box("Total paid", total.paid) + box("Total received", total.received) + box("You owe", Math.max(0, total.due) + Math.max(0, -total.owed)) + box("Owed to you", Math.max(0, total.owed) + Math.max(0, -total.due)) + '</div><div class="field"><label for="jump">Filter date</label><input id="jump" type="date"></div><div id="timeline"></div>',
    );
    function timeline() {
      const date = $("#jump").value;
      $("#timeline").innerHTML = rows.filter((t) => !date || t.date === date).map((t) => txRow(t) + `<div class="feed-meta" style="padding:0 4px 8px">${esc(t.date)} · ${esc(t.kind || t.category)}${t.reason ? " · " + esc(t.reason) : ""}</div>`).join("") || "<p class='sub'>No payments on this date.</p>";
    }
    $("#jump").oninput = timeline;
    timeline();
  }

  function recordSheet(t) {
    const line = (label, value) => '<div class="line"><span>' + label + "</span><b>" + esc(value) + "</b></div>";
    sheet(
      t.name,
      line(t.type === "income" ? "Received" : "Paid", money(t.amount)) +
        line("Date", t.date) +
        line("Purpose", t.kind || t.category) +
        line("Category", t.category) +
        line("Note", t.reason || "No note") +
        `<div class="actions"><button type="button" class="button primary" data-party="${esc(party(t))}">${esc(party(t))} ›</button><button type="button" class="button" id="editTxBtn">Edit</button><button type="button" class="button" id="delTxBtn" style="color:var(--coral)">Delete</button></div>`,
    );
    $("#editTxBtn").onclick = () => {
      detail.close();
      $("#addBtn").click();
      editId = t.id;
      $("#modalTitle").textContent = "Edit payment";
      document.querySelector('[data-type="' + t.type + '"]').click();
      for (const [id, value] of Object.entries({ description: t.name, amount: t.amount, category: t.category, date: t.date, person: party(t), reason: t.reason || "", kind: t.kind || kinds[t.type][0] })) {
        $("#" + id).value = value;
      }
    };
    $("#delTxBtn").onclick = () => {
      data.transactions = data.transactions.filter((x) => x.id !== t.id);
      detail.close();
      save();
      render();
      toast("Entry deleted");
    };
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $$(".modal-wrap.open").forEach((w) => w.classList.remove("open"));
    if (["Enter", " "].includes(e.key) && e.target.matches("[data-record]")) {
      e.preventDefault();
      e.target.click();
    }
  });

  $("#person").onchange = () => {
    const rows = historyFor($("#person").value).filter((t) => t.type === type && t.id !== editId);
    const patterns = new Map();
    for (const t of rows) {
      const k = JSON.stringify([t.category, t.reason || "", t.kind || kinds[type][0]]);
      patterns.set(k, (patterns.get(k) || 0) + 1);
    }
    const best = [...patterns].sort((a, b) => b[1] - a[1])[0];
    $("#hint").replaceChildren();
    if (!best || best[1] < 2) return;
    const [category, reason, kind] = JSON.parse(best[0]);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "button";
    btn.textContent = "Apply pattern · " + [category, reason, kind].filter(Boolean).join(" / ");
    btn.onclick = () => {
      $("#category").value = category;
      $("#kind").value = kind;
      $("#reason").value = reason;
      $("#hint").textContent = "Pattern applied.";
    };
    $("#hint").append(btn);
  };

  function saveExportFile(filename, content, mime) {
    if (window.PulseNative?.exportFile?.(filename, content, mime)) {
      toast("Opening Share / Save sheet");
      return;
    }
    const href = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  $("#exportBtn").onclick = () => {
    sheet(
      "Export ledger",
      '<p class="sub" style="margin-bottom:10px">Choose export format.</p><button type="button" class="personRow" id="backup"><span><b>Full JSON backup</b><small>Transactions and savings goals</small></span>↓</button><button type="button" class="personRow" id="csv"><span><b>CSV spreadsheet</b><small>Dates, amounts, categories and notes</small></span>↓</button>',
    );
    $("#backup").onclick = () => {
      saveExportFile("pulse-backup.json", JSON.stringify(data, null, 2), "application/json");
      detail.close();
    };
    $("#csv").onclick = () => {
      const rows = [["Date", "Name", "Person", "Type", "Category", "Purpose", "Reason", "Amount"], ...data.transactions.map((t) => [t.date, t.name, party(t), t.type, t.category, t.kind, t.reason, t.amount])];
      const quote = (x) => '"' + String(x ?? "").replace(/^[=+@\-\t\r]/, (s) => "'" + s).replaceAll('"', '""') + '"';
      saveExportFile("pulse-ledger.csv", "\ufeff" + rows.map((r) => r.map(quote).join(",")).join("\r\n"), "text/csv;charset=utf-8");
      detail.close();
    };
  };

  const assistant = createPulseAssistant({ sheet, data: () => data, people, totals, money, localDate, party, txRow, esc, save, cats });
  $("#askBtn").onclick = assistant;
  $("#toolsMenu").addEventListener("click", (e) => { if (e.target.closest("button")) $("#toolsMenu").open = false; });
  document.addEventListener("click", (e) => { if (!e.target.closest("#toolsMenu")) $("#toolsMenu").open = false; });

  if (location.protocol.startsWith("http") && "serviceWorker" in navigator && !window.Capacitor) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const otaButton = $("#pullOta");
  const otaStatus = $("#otaStatus");
  const hasNativeUpdater = typeof window.PulseNative?.applyOtaHtml === "function";
  otaButton.hidden = !hasNativeUpdater && !/^https?:$/.test(location.protocol);
  otaButton.onclick = async () => {
    otaButton.disabled = true;
    otaStatus.textContent = "Checking for updates…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const source = hasNativeUpdater
        ? new URL("https://api.github.com/repos/viraj1737/Pulse/contents/public/app.html?ref=main")
        : new URL("./app.html", location.href);
      source.searchParams.set("ota", String(Date.now()));
      const response = await fetch(source, { cache: "no-store", headers: hasNativeUpdater ? { Accept: "application/vnd.github.raw+json" } : {}, signal: controller.signal });
      if (!response.ok) throw new Error("Download failed");
      const html = await response.text();
      const version = html.match(/<meta name="pulse-build" content="([a-f0-9]{16})"/)?.[1];
      if (!version || !html.trimEnd().endsWith("</html>")) throw new Error("Incomplete bundle");
      if (version === document.querySelector('meta[name="pulse-build"]')?.content) {
        otaStatus.textContent = "Already up to date";
        return;
      }
      otaStatus.textContent = "Applying update…";
      if (hasNativeUpdater) {
        if (!window.PulseNative.applyOtaHtml(html)) throw new Error("Install failed");
      } else {
        location.replace(source.href);
      }
    } catch {
      otaStatus.textContent = "Update unavailable. Check your connection.";
    } finally {
      clearTimeout(timeout);
      otaButton.disabled = false;
    }
  };

  setWealthTab("goals");
  render();
})();
