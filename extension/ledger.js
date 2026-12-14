(() => {
  "use strict";
  const KEY = "folio_money_v1";
  const cats = [
    "Food",
    "Home",
    "Transport",
    "Shopping",
    "Health",
    "Entertainment",
    "Salary",
    "Other",
  ];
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
    data = JSON.parse(localStorage.getItem(KEY)) || {
      transactions: [],
      budgets: [],
      goals: [],
    };
  } catch {
    data = { transactions: [], budgets: [], goals: [] };
  }
  let type = "expense";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const money = (n) =>
    "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const today = new Date();

  const thisMonth = (t) => t.date.slice(0, 7) === localDate().slice(0, 7);
  function save() {
    localStorage.setItem(KEY, JSON.stringify(data));
  }
  function toast(s) {
    const t = $("#toast");
    t.textContent = s;
    t.classList.add("show");
    setTimeout(() => t.classList.remove("show"), 2200);
  }
  function esc(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }
  function txRow(t) {
    const income = t.type === "income";
    return `<div class="feed-row" role="button" tabindex="0" data-record="${esc(t.id)}"><div class="feed-ico">${icons[t.category] || "•"}</div><div><div class="feed-name">${esc(t.name)}</div><div class="feed-meta">${esc(t.category)} · ${new Date(t.date + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</div></div><div class="feed-amt ${income ? "positive" : ""}">${income ? "+" : "−"}${money(t.amount)}</div></div>`;
  }
  function render() {
    const tx = data.transactions || [],
      mo = tx.filter(thisMonth),
      inc = mo
        .filter((t) => t.type === "income")
        .reduce((a, t) => a + t.amount, 0),
      out = mo
        .filter((t) => t.type === "expense")
        .reduce((a, t) => a + t.amount, 0),
      allIn = tx
        .filter((t) => t.type === "income")
        .reduce((a, t) => a + t.amount, 0),
      allOut = tx
        .filter((t) => t.type === "expense")
        .reduce((a, t) => a + t.amount, 0);
    $("#monthLabel").textContent = today.toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
    });
    $("#balance").textContent = money(allIn - allOut);
    $("#income").textContent = "+" + money(inc);
    $("#spent").textContent = "−" + money(out);
    const loans = new Map();
    for (const entry of tx) {
      const key = norm(party(entry));
      if (!loans.has(key)) loans.set(key, []);
      loans.get(key).push(entry);
    }
    let payable = 0,
      receivable = 0;
    for (const records of loans.values()) {
      const { due, owed } = totals(records);
      payable += Math.max(0, due) + Math.max(0, -owed);
      receivable += Math.max(0, owed) + Math.max(0, -due);
    }
    $("#left").textContent = money(payable);
    $("#saved").textContent = money(receivable);
    $("#txCount").textContent = mo.length;
    $("#insightTitle").textContent = tx.length
      ? "Explore your payments."
      : "What did I spend?";
    $("#insightText").textContent = tx.length
      ? `${tx.length} ${tx.length === 1 ? "transaction" : "transactions"} recorded. Keep adding entries to spot your patterns.`
      : "Ask about a person, this month or the last two years.";
    const recent = [...tx]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
    $("#recent").innerHTML = recent.length
      ? recent.map(txRow).join()
      : '<div class="empty"><b>Your ledger starts here.</b>Add a transaction when money moves.</div>';
    const q = ($("#search")?.value || "").toLowerCase(),
      f = $("#filterType")?.value || "all",
      sorted = [...tx]
        .sort((a, b) => b.date.localeCompare(a.date))
        .filter(
          (t) =>
            (f === "all" || t.type === f) &&
            (!q || (t.name + " " + t.category).toLowerCase().includes(q)),
        );
    $("#allTransactions").innerHTML = sorted.length
      ? `<div class="table-row header"><span>Transaction</span><span>Category</span><span>Date</span><span>Amount</span></div>` +
        sorted
          .map(
            (t) =>
              `<div class="table-row" role="button" tabindex="0" data-record="${esc(t.id)}"><div class="feed-row"><div class="feed-ico">${icons[t.category] || "•"}</div><div><div class="feed-name">${esc(t.name)}</div><div class="feed-meta">${esc(t.category)}</div></div></div><span>${esc(t.category)}</span><span>${new Date(t.date + "T12:00:00").toLocaleDateString("en-IN")}</span><span class="feed-amt ${t.type === "income" ? "positive" : ""}">${t.type === "income" ? "+" : "−"}${money(t.amount)}</span></div>`,
          )
          .join("")
      : '<div class="empty"><b>No transactions found.</b>Add your first transaction or change the search.</div>';
    renderBudgets(out);
    renderChart(tx);
    renderGoals();
    renderPeople();
  }
  function renderBudgets(out) {
    const budgets = data.budgets || [];
    const markup = budgets.length
      ? budgets
          .map((b) => {
            const spent = data.transactions
                .filter(
                  (t) =>
                    t.type === "expense" &&
                    (!t.kind || t.kind === "Purchase") &&
                    t.category === b.category &&
                    thisMonth(t),
                )
                .reduce((a, t) => a + t.amount, 0),
              pct = Math.min(100, b.limit ? (spent / b.limit) * 100 : 0);
            return `<div class="budget-row"><span class="budget-name">${icons[b.category] || "•"} &nbsp;${esc(b.category)}</span><span class="budget-amount">${money(spent)} / ${money(b.limit)}</span><div class="track"><div class="fill ${pct > 85 ? "warn" : ""}" style="width:${pct}%"></div></div></div>`;
          })
          .join("")
      : '<div class="empty"><b>No budgets yet.</b>Set a limit to keep spending on track.</div>';
    $("#budgetPreview").innerHTML = markup;
    $("#allBudgets").innerHTML = markup;
    $("#budgetMonth").textContent = today.toLocaleDateString("en-IN", {
      month: "long",
    });
  }
  function renderChart(tx) {
    const months = Array.from(
      { length: 6 },
      (_, i) => new Date(today.getFullYear(), today.getMonth() - 5 + i, 1),
    );
    const values = months.map((d) => {
      const m = tx.filter((t) => {
        const x = new Date(t.date + "T12:00:00");
        return (
          x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear()
        );
      });
      return {
        in: m
          .filter((t) => t.type === "income")
          .reduce((a, t) => a + t.amount, 0),
        out: m
          .filter((t) => t.type === "expense")
          .reduce((a, t) => a + t.amount, 0),
        label: d.toLocaleDateString("en", { month: "short" }),
      };
    });
    const max = Math.max(1, ...values.flatMap((v) => [v.in, v.out]));
    $("#chart").innerHTML = values
      .map(
        (v) =>
          `<div class="chart-col"><div class="bar-pair"><div class="bar in" style="height:${Math.max(3, (v.in / max) * 100)}%" title="Income ${money(v.in)}"></div><div class="bar out" style="height:${Math.max(3, (v.out / max) * 100)}%" title="Expenses ${money(v.out)}"></div></div><small>${v.label}</small></div>`,
      )
      .join("");
  }
  function renderGoals() {
    const goals = data.goals || [];
    $("#goalsList").innerHTML = goals.length
      ? goals
          .map(
            (g, i) =>
              `<section class="panel"><div class="panel-head"><h3>${esc(g.name)}</h3><span><button data-add-goal="${i}" style="border:0;background:none;color:var(--green);font-size:11px;font-weight:700">Add money</button> <button data-remove-goal="${i}" style="border:0;background:none;color:#9aa49d;font-size:11px">Remove</button></span></div><div class="stat-val">${money(g.saved)} <span class="sub">of ${money(g.target)}</span></div><div class="track" style="margin-top:14px"><div class="fill" style="width:${Math.min(100, g.target ? (g.saved / g.target) * 100 : 0)}%"></div></div><div class="feed-meta" style="margin-top:9px">${Math.round(g.target ? (g.saved / g.target) * 100 : 0)}% of your goal</div></section>`,
          )
          .join("")
      : '<div class="panel empty"><b>No goals yet.</b>Create a goal for something you’re saving toward.</div>';
  }
  function showView(name) {
    $$(".view").forEach((v) =>
      v.classList.toggle("active", v.id === "view-" + name),
    );
    $$("[data-view]").forEach((b) =>
      b.classList.toggle("active", b.dataset.view === name),
    );
    $("#crumb").textContent = {
      overview: "Overview",
      transactions: "Transactions",
      budgets: "Budgets",
      goals: "Savings goals",
      people: "People",
    }[name];
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $$("[data-view]").forEach((b) =>
    b.addEventListener("click", () => showView(b.dataset.view)),
  );
  $$("[data-go]").forEach((b) =>
    b.addEventListener("click", () => showView(b.dataset.go)),
  );
  $("#addBtn").onclick = () => {
    $("#date").value = localDate();
    $("#entryForm").reset();
    $("#date").value = localDate();
    type = "expense";
    editId = null;
    updateKinds();
    $("#modalTitle").textContent = "Add transaction";
    $("#hint").textContent = "";
    $$("[data-type]").forEach((b) =>
      b.classList.toggle("selected", b.dataset.type === "expense"),
    );
    $("#modalWrap").classList.add("open");
    setTimeout(() => $("#amount").focus(), 50);
  };
  $$("[data-type]").forEach(
    (b) =>
      (b.onclick = () => {
        type = b.dataset.type;
        updateKinds();
        $$("[data-type]").forEach((x) =>
          x.classList.toggle("selected", x === b),
        );
        $("#category").value = type === "income" ? "Salary" : "Food";
      }),
  );
  $$("[data-close]").forEach(
    (b) =>
      (b.onclick = () => b.closest(".modal-wrap").classList.remove("open")),
  );
  $$(".modal-wrap").forEach(
    (w) =>
      (w.onclick = (e) => {
        if (e.target === w) w.classList.remove("open");
      }),
  );
  $("#entryForm").onsubmit = (e) => {
    e.preventDefault();
    const amount = Number($("#amount").value);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (!$("#description").value.trim()) {
      toast("Enter a transaction name");
      return;
    }
    if (
      !["Purchase", "Receipt"].includes($("#kind").value) &&
      !$("#person").value.trim()
    ) {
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
    if (editId !== null)
      data.transactions[data.transactions.findIndex((t) => t.id === editId)] =
        entry;
    else data.transactions.push(entry);
    save();
    render();
    $("#modalWrap").classList.remove("open");
    toast("Transaction saved");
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
  $("#budgetBtn").onclick = () =>
    simple(
      "Set a monthly budget",
      `<div class="field"><label>Category</label><select id="simpleCategory">${cats
        .filter((c) => c !== "Salary")
        .map((c) => `<option>${c}</option>`)
        .join(
          "",
        )}</select></div><div class="field"><label>Monthly limit</label><input id="simpleAmount" type="number" min="1" placeholder="5000" required></div>`,
      () => {
        const category = $("#simpleCategory").value,
          limit = Number($("#simpleAmount").value),
          b = data.budgets.find((x) => x.category === category);
        if (b) b.limit = limit;
        else data.budgets.push({ category, limit });
        save();
        toast("Budget saved");
      },
    );
  $("#goalBtn").onclick = () =>
    simple(
      "Create a savings goal",
      `<div class="field"><label>What are you saving for?</label><input id="goalName" maxlength="50" placeholder="A rainy day fund" required></div><div class="field"><label>Target amount</label><input id="goalAmount" type="number" min="1" placeholder="50000" required></div><div class="field"><label>Already saved</label><input id="goalSaved" type="number" min="0" value="0"></div>`,
      () => {
        data.goals.push({
          name: $("#goalName").value.trim(),
          target: Number($("#goalAmount").value),
          saved: Number($("#goalSaved").value) || 0,
        });
        save();
        toast("Goal created");
      },
    );
  $("#goalsList").onclick = (e) => {
    const add = e.target.closest("[data-add-goal]");
    if (add) {
      const goal = data.goals[Number(add.dataset.addGoal)];
      simple(
        "Add money to " + goal.name,
        '<div class="field"><label for="contribution">Contribution in rupees</label><input id="contribution" type="number" min=".01" step=".01" required></div>',
        () => {
          goal.saved += Number($("#contribution").value);
          save();
          toast("Goal updated");
        },
      );
      return;
    }
    const b = e.target.closest("[data-remove-goal]");
    if (b) {
      data.goals.splice(Number(b.dataset.removeGoal), 1);
      save();
      render();
    }
  };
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
      "Import " + rows.length + " transactions?",
      `<p>From <b>${esc(filename || "statement")}</b> · Received <b class="income">+${money(inc)}</b> · Paid <b>−${money(out)}</b></p>` +
        `<div style="max-height:190px;overflow:auto;margin:10px 0 14px">${rows.slice(0, 6).map(txRow).join("")}</div>` +
        `<button class="button primary" id="confirmStmtImport">Import ${rows.length} entries</button>`,
    );
    $("#confirmStmtImport").onclick = () => {
      const res = commitImportedRows(rows);
      detail.close();
      save();
      render();
      toast(res.added ? `Imported ${res.added} transactions` : `All ${rows.length} entries already in ledger`);
    };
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
        const rows = parseStatementText(text);
        previewImportedStatement(filename, rows);
      } catch (err) {
        if (err && (err.name === "PasswordException" || /password/i.test(err.message || ""))) {
          sheet(
            "Password-protected PDF",
            `<p>Enter the password for <b>${esc(filename || "statement.pdf")}</b>${password ? ' (<span style="color:#c9502c">incorrect password, try again</span>)' : ""}.</p>` +
              `<form id="pdfPwdForm"><div class="field"><label for="pdfPwdVal">PDF Password</label><input id="pdfPwdVal" type="password" placeholder="DOB / Customer ID / PAN" required></div>` +
              `<button class="button primary" type="submit">Unlock &amp; import</button></form>`,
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
            "Restore this backup?",
            "<p>This will replace the current ledger with " +
              parsed.transactions.length +
              ' transactions from your file.</p><button class="button primary" id="restore">Replace ledger</button>',
          );
          $("#restore").onclick = () => {
            detail.close();
            data = parsed;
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
    const rows = parseStatementText(raw);
    previewImportedStatement(filename, rows);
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
  $("#importBtn").onclick = () => {
    if (window.PulseNative && typeof window.PulseNative.pickFile === "function") {
      window.PulseNative.pickFile("statement");
    } else {
      $("#importFile").click();
    }
  };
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
  const downloadBackup = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.download = "folio-finances.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  let editId = null;
  const kinds = {
    expense: ["Purchase", "Money lent", "Loan repaid"],
    income: ["Receipt", "Money borrowed", "Repayment received"],
  };
  const norm = (value) =>
    String(value || "")
      .trim()
      .toLocaleLowerCase();
  const party = (entry) => entry.person || entry.name;
  function localDate(date = new Date()) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }
  function validBackup(value) {
    const number = (n) => Number.isFinite(n) && n >= 0;
    const text = (s) => typeof s === "string";
    return (
      value &&
      Array.isArray(value.transactions) &&
      value.transactions.every(
        (t) =>
          t &&
          ["string", "number"].includes(typeof t.id) &&
          text(t.name) &&
          text(t.category) &&
          text(t.date) &&
          /^\d{4}-\d\d-\d\d$/.test(t.date) &&
          kinds[t.type]?.includes(t.kind || kinds[t.type][0]) &&
          number(t.amount) &&
          [t.person, t.reason].every((x) => x == null || text(x)),
      ) &&
      new Set(value.transactions.map((t) => String(t.id))).size ===
        value.transactions.length &&
      Array.isArray(value.budgets) &&
      value.budgets.every(
        (b) => b && cats.includes(b.category) && number(b.limit),
      ) &&
      Array.isArray(value.goals) &&
      value.goals.every(
        (g) => g && text(g.name) && number(g.target) && number(g.saved),
      )
    );
  }
  function updateKinds() {
    $("#hint").textContent = "";
    $("#kind").innerHTML = kinds[type]
      .map((label) => "<option>" + label + "</option>")
      .join("");
  }
  function people() {
    return [
      ...new Map(
        data.transactions.map((t) => [norm(party(t)), party(t)]),
      ).values(),
    ]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  }
  function historyFor(name) {
    return data.transactions
      .filter((t) => norm(party(t)) === norm(name))
      .sort((a, b) => b.date.localeCompare(a.date));
  }
  function totals(rows) {
    const sum = (pred) =>
      rows.reduce((n, t) => n + (pred(t) ? Math.round(t.amount * 100) : 0), 0) /
      100;
    return {
      paid: sum((t) => t.type === "expense"),
      received: sum((t) => t.type === "income"),
      due:
        sum((t) => t.kind === "Money borrowed") -
        sum((t) => t.kind === "Loan repaid"),
      owed:
        sum((t) => t.kind === "Money lent") -
        sum((t) => t.kind === "Repayment received"),
    };
  }
  function renderPeople() {
    const list = people();
    $("#names").innerHTML = list
      .map((n) => '<option value="' + esc(n) + '"></option>')
      .join("");
    $("#peopleList").innerHTML =
      list
        .map((name) => {
          const rows = historyFor(name),
            total = totals(rows);
          return (
            '<button class="personRow" data-party="' +
            esc(name) +
            '"><span><b>' +
            esc(name) +
            "</b><small>" +
            rows.length +
            " entries · " +
            esc(rows[0].date) +
            "</small></span><span>" +
            money(total.paid) +
            " paid ›</span></button>"
          );
        })
        .join("") ||
      '<p class="empty">Add a transaction with a person or business to start their ledger.</p>';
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
    const rows = historyFor(name),
      total = totals(rows);
    const box = (label, value) =>
      "<div>" + label + "<strong>" + money(value) + "</strong></div>";
    sheet(
      name,
      '<div class="pair">' +
        box("Total paid", total.paid) +
        box("Total received", total.received) +
        box("You owe", Math.max(0, total.due) + Math.max(0, -total.owed)) +
        box("Owed to you", Math.max(0, total.owed) + Math.max(0, -total.due)) +
        '</div><div class="field"><label for="jump">Find payments on a date</label><input id="jump" type="date"></div><div id="timeline"></div>',
    );
    function timeline() {
      const date = $("#jump").value;
      $("#timeline").innerHTML =
        rows
          .filter((t) => !date || t.date === date)
          .map(
            (t) =>
              txRow(t) +
              '<div class="feed-meta">' +
              esc(t.date) +
              " · " +
              esc(t.kind || t.category) +
              (t.reason ? " · " + esc(t.reason) : "") +
              "</div>",
          )
          .join("") || "<p>No payments on this date.</p>";
    }
    $("#jump").oninput = timeline;
    timeline();
  }
  function recordSheet(t) {
    const line = (label, value) =>
      '<div class="line"><span>' +
      label +
      "</span><b>" +
      esc(value) +
      "</b></div>";
    sheet(
      t.name,
      line(t.type === "income" ? "Received" : "Paid", money(t.amount)) +
        line("Date", t.date) +
        line("Purpose", t.kind || t.category) +
        line("Category", t.category) +
        line("Reason", t.reason || "No note yet") +
        '<div class="actions"><button class="button primary" data-party="' +
        esc(party(t)) +
        '">' +
        esc(party(t)) +
        ' · Full ledger</button><button class="button" id="edit">Edit payment</button></div>',
    );
    $("#edit").onclick = () => {
      detail.close();
      $("#addBtn").click();
      editId = t.id;
      $("#modalTitle").textContent = "Edit payment";
      document.querySelector('[data-type="' + t.type + '"]').click();
      for (const [id, value] of Object.entries({
        description: t.name,
        amount: t.amount,
        category: t.category,
        date: t.date,
        person: party(t),
        reason: t.reason || "",
        kind: t.kind || kinds[t.type][0],
      }))
        $("#" + id).value = value;
    };
  }
  document.addEventListener("click", (e) => {
    const row = e.target.closest("[data-record]"),
      person = e.target.closest("[data-party]");
    if (person) return personSheet(person.dataset.party);
    if (row) {
      const record = data.transactions.find(
        (t) => String(t.id) === row.dataset.record,
      );
      if (record) recordSheet(record);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape")
      $$(".modal-wrap.open").forEach((w) => w.classList.remove("open"));
    if (["Enter", " "].includes(e.key) && e.target.matches("[data-record]")) {
      e.preventDefault();
      e.target.click();
    }
  });
  $("#person").onchange = () => {
    const rows = historyFor($("#person").value).filter(
      (t) => t.type === type && t.id !== editId,
    );
    const patterns = new Map();
    for (const t of rows) {
      const k = JSON.stringify([
        t.category,
        t.reason || "",
        t.kind || kinds[type][0],
      ]);
      patterns.set(k, (patterns.get(k) || 0) + 1);
    }
    const best = [...patterns].sort((a, b) => b[1] - a[1])[0];
    $("#hint").replaceChildren();
    if (!best || best[1] < 2) return;
    const [category, reason, kind] = JSON.parse(best[0]),
      btn = document.createElement("button");
    btn.type = "button";
    btn.className = "button";
    btn.textContent =
      "Use previous pattern · " +
      [category, reason, kind].filter(Boolean).join(" / ") +
      " (" +
      best[1] +
      " entries)";
    btn.onclick = () => {
      $("#category").value = category;
      $("#kind").value = kind;
      $("#reason").value = reason;
      $("#hint").textContent = "Previous details applied. You can edit them.";
    };
    $("#hint").append(btn);
  };
  $("#exportBtn").onclick = () => {
    sheet(
      "Export your ledger",
      '<p class="sub">Choose what to save on this device.</p><button class="personRow" id="backup"><span><b>Full backup</b><small>JSON · Transactions, people, budgets and goals</small></span>↓</button><button class="personRow" id="csv"><span><b>Transaction spreadsheet</b><small>CSV · Dates, amounts, people and notes</small></span>↓</button>',
    );
    $("#backup").onclick = () => {
      downloadBackup();
      detail.close();
    };
    $("#csv").onclick = () => {
      const rows = [
        [
          "Date",
          "Name",
          "Person",
          "Type",
          "Category",
          "Purpose",
          "Reason",
          "Amount",
        ],
        ...data.transactions.map((t) => [
          t.date,
          t.name,
          party(t),
          t.type,
          t.category,
          t.kind,
          t.reason,
          t.amount,
        ]),
      ];
      const quote = (x) =>
        '"' +
        String(x ?? "")
          .replace(/^[=+@\-\t\r]/, (s) => "'" + s)
          .replaceAll('"', '""') +
        '"';
      const href = URL.createObjectURL(
        new Blob(
          ["\ufeff" + rows.map((r) => r.map(quote).join(",")).join("\r\n")],
          { type: "text/csv;charset=utf-8" },
        ),
      );
      const a = document.createElement("a");
      a.href = href;
      a.download = "pulse-ledger.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      detail.close();
    };
  };
  $("#askBtn").onclick = () => {
    sheet(
      "Ask PULSE",
      '<form id="queryForm"><div class="field"><label for="query">Ask about your ledger</label><input id="query" maxlength="1100" placeholder="Pichhle do saal mein kitna pay kiya?" required></div><div class="actions"><button class="button" type="button" id="twoYears">Last two years</button><button class="button primary">Show report</button></div></form><section id="answer" aria-live="polite"></section>',
    );
    const Voice = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (Voice) {
      const voice = document.createElement("button");
      voice.type = "button";
      voice.className = "button";
      voice.textContent = "Dictate · हिन्दी";
      $("#twoYears").after(voice);
      const recognition = new Voice();
      recognition.lang = "hi-IN";
      voice.onclick = () => {
        try {
          recognition.start();
          voice.textContent = "Listening…";
        } catch {}
      };
      recognition.onresult = (e) => {
        $("#query").value = e.results[0][0].transcript;
      };
      recognition.onend = () => {
        voice.textContent = "Dictate · हिन्दी";
      };
      recognition.onerror = () =>
        toast("Dictation unavailable. Type your question instead.");
      detail.addEventListener("close", () => recognition.abort(), {
        once: true,
      });
    }
    $("#twoYears").onclick = () => {
      $("#query").value = "Last two years";
      $("#queryForm").requestSubmit();
    };
    $("#queryForm").onsubmit = async (e) => {
      e.preventDefault();
      const question = $("#query").value,
        q = norm(question),
        end = new Date(),
        start = new Date(end);
      const two =
          /two years?|2 years?|do saal|do sal|2 sal|2 saal|दो साल|दो वर्ष|२ साल|2 साल/i.test(
            q,
          ),
        month = /this month|is mahine|इस महीने/i.test(q);
      const name = people()
        .sort((a, b) => b.length - a.length)
        .find((n) => q.includes(norm(n)));
      if (two) start.setFullYear(start.getFullYear() - 2);
      else if (month) start.setDate(1);
      const from = two || month ? localDate(start) : "",
        until = localDate(end);
      const rows = (name ? historyFor(name) : [...data.transactions])
        .filter((t) => (!from || t.date >= from) && t.date <= until)
        .sort((a, b) => b.date.localeCompare(a.date));
      const scope =
        (name || "All people") +
        " · " +
        (from ? from + " to " + until : "All recorded dates through " + until);
      const a = totals(rows);
      const summary =
        scope +
        "\n" +
        rows.length +
        " entries · Paid " +
        money(a.paid) +
        " · Received " +
        money(a.received);
      const answer = $("#answer");
      answer.textContent = "";
      const report = document.createElement("p");
      report.className = "report";
      report.textContent = summary;
      answer.append(report);
      const status = document.createElement("p");
      status.className = "sub";
      status.textContent = "Recorded payments only";
      answer.append(status);
      const breakdown = new Map();
      for (const t of rows.filter((t) => t.type === "expense"))
        breakdown.set(
          t.category,
          (breakdown.get(t.category) || 0) + Math.round(t.amount * 100),
        );
      for (const [category, cents] of [...breakdown].sort(
        (a, b) => b[1] - a[1],
      )) {
        const group = document.createElement("div");
        group.className = "budget-row";
        group.innerHTML =
          "<span>" +
          esc(category) +
          "</span><strong>" +
          money(cents / 100) +
          '</strong><div class="track"><div class="fill" style="width:' +
          Math.min(100, cents / Math.max(1, a.paid)) +
          '%"></div></div>';
        answer.append(group);
      }
      const evidence = document.createElement("details");
      evidence.innerHTML =
        "<summary>Matching transactions (" +
        rows.length +
        ")</summary>" +
        rows.map(txRow).join("");
      answer.append(evidence);
      const exportReport = document.createElement("button");
      exportReport.className = "button";
      exportReport.textContent = "Download this report";
      exportReport.onclick = () => {
        const url = URL.createObjectURL(
          new Blob(
            [JSON.stringify({ scope, summary, transactions: rows }, null, 2)],
            { type: "application/json" },
          ),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "pulse-report.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      answer.append(exportReport);
      if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
      try {
        const ready = await fetch("/api/assistant/local").then((r) => r.json());
        if (!ready.ready) return;
        status.textContent = "Reading your ledger…";
        const context =
          summary +
          "\nLoan movements in selected period: borrowed less repayments " +
          money(a.due) +
          ", lent less repayments received " +
          money(a.owed) +
          "\nMost recent matching entries (excerpt):\n" +
          rows
            .map((t) =>
              [
                t.date,
                party(t),
                t.type,
                t.amount,
                t.kind,
                t.category,
                t.reason,
              ].join(" | "),
            )
            .join("\n")
            .slice(0, 7000);
        const response = await fetch("/api/assistant/local", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, summary: context.slice(0, 7900) }),
        });
        if (!response.ok) throw Error();
        status.textContent = (await response.json()).answer;
      } catch {
        status.textContent = "Ledger report · On-device model unavailable";
      }
    };
  };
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
      const response = await fetch(source, {
        cache: "no-store",
        headers: hasNativeUpdater ? {Accept: "application/vnd.github.raw+json"} : {},
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Download failed");
      const html = await response.text();
      const version = html.match(/<meta name="pulse-build" content="([a-f0-9]{16})"/)?.[1];
      if (!version || !html.trimEnd().endsWith("</html>")) throw new Error("Incomplete bundle");
      if (version === document.querySelector('meta[name="pulse-build"]')?.content) {
        otaStatus.textContent = "Already up to date";
        return;
      }
      otaStatus.textContent = "Opening update…";
      if (hasNativeUpdater) {
        if (!window.PulseNative.applyOtaHtml(html)) throw new Error("Install failed");
      } else {
        location.replace(source.href);
      }
    } catch {
      otaStatus.textContent = "Update unavailable. Check your connection and retry.";
    } finally {
      clearTimeout(timeout);
      otaButton.disabled = false;
    }
  };
  render();
})();
