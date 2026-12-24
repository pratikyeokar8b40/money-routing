/* Money Routing v0.8.3 — Client-Personalized Floating "Money Routing Copilot" Mini Chatbot Widget
 * 100% client-side, live state-aware, per-client customized, with realistic thinking delay.
 */
(function (global) {
  "use strict";

  function fmtInr(lakhs) {
    const v = Number(lakhs) || 0;
    if (Math.abs(v) >= 100) return "₹" + (v / 100).toFixed(2) + " Cr";
    return "₹" + v.toFixed(1) + " L";
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getLiveContext() {
    const cl = global.ClearLoop || {};
    if (typeof cl.getLiveContext === "function") {
      return cl.getLiveContext();
    }
    const seed = cl.SeedData ? cl.SeedData.getInitialState() : { companies: [], invoices: [], settlements: [], bridgeLoans: [] };
    return { state: seed, activeClientId: seed.companies[0] ? seed.companies[0].id : "" };
  }

  function getActiveCompany(ctx) {
    const companies = (ctx.state && ctx.state.companies) || [];
    if (!companies.length) return { id: "AIRTEL", name: "Bharti Airtel Ltd", shortName: "Airtel", gstin: "07AAACB2894G1Z1" };
    return (
      companies.find(function (c) { return c.id === ctx.activeClientId; }) ||
      companies.find(function (c) { return c.id === "AIRTEL"; }) ||
      companies[0]
    );
  }

  function buildQuickChips(company) {
    const tag = company && company.shortName ? company.shortName : "My";
    return [
      { label: tag + ": Remaining payments?", query: "How many payments are remaining?" },
      { label: tag + ": Next & last due date?", query: "When is my next/last payment due?" },
      { label: "Verification checkpoints", query: "What is my verification status and remaining checkpoints?" },
      { label: tag + ": B2B CIBIL & NBFC?", query: "What is my B2B CIBIL & NBFC eligibility?" }
    ];
  }

  function answerQuery(rawQuery) {
    const q = String(rawQuery || "").trim().toLowerCase();
    const ctx = getLiveContext();
    const state = ctx.state || { companies: [], invoices: [], settlements: [], bridgeLoans: [] };
    const company = getActiveCompany(ctx);
    const cMap = {};
    (state.companies || []).forEach(function (c) { cMap[c.id] = c; });

    const allInv = state.invoices || [];
    const openRecv = allInv.filter(function (i) {
      return i.toId === company.id && i.remainingAmount > 0.005 && i.status !== "REJECTED";
    });
    const openPay = allInv.filter(function (i) {
      return i.fromId === company.id && i.remainingAmount > 0.005 && i.status !== "REJECTED";
    });
    const pendingApproval = allInv.filter(function (i) {
      return (i.fromId === company.id || i.toId === company.id) && i.status === "PENDING_APPROVAL";
    });
    const settledCount = allInv.filter(function (i) {
      return (i.fromId === company.id || i.toId === company.id) && (i.status === "SETTLED" || i.status === "CLEARED_BY_NETTING" || i.status === "INSURED_PAID");
    }).length;

    // 1. Verification Status / Checkpoints
    if (/\b(checkpoint|checkpoints|verification status|verified|kyc|cleared yet|status)\b/.test(q) && !/\b(cibil|nbfc|loan)\b/.test(q)) {
      const cl = global.ClearLoop || {};
      if (typeof cl.getVerificationCheckpoints === "function") {
        const vp = cl.getVerificationCheckpoints(company.id);
        const remList = vp.checkpoints.filter(function (cp) { return !cp.cleared; });
        const remHtml = remList.length
          ? "<br><strong>Remaining:</strong><br>" + remList.map(function (cp) {
              return "• " + escapeHtml(cp.title) + " <em>(" + escapeHtml(cp.detail) + ")</em>";
            }).join("<br>")
          : "<br>All checkpoints are cleared — <strong>" + escapeHtml(company.shortName) + "</strong> is 100% clearing-ready!";
        return (
          "<strong>" + escapeHtml(company.shortName) + " Verification Status:</strong> <strong>" + vp.clearedCount + " cleared</strong>, <strong>" + vp.remainingCount + " remaining</strong> (" + vp.percent + "% complete)." +
          remHtml
        );
      }
    }

    // 2. Who am I / Profile / Company Info
    if (/\b(who am i|my company|my profile|logged in|my gstin|account|about me)\b/.test(q)) {
      return (
        "You're logged in as <strong>" + escapeHtml(company.name || company.shortName) + "</strong>:<br>" +
        "• <strong>GSTIN:</strong> <code>" + escapeHtml(company.gstin || "N/A") + "</code><br>" +
        "• <strong>Sector:</strong> " + escapeHtml(company.sector || "Enterprise B2B") + "<br>" +
        "• <strong>Active Ledger:</strong> " + openRecv.length + " open receivable(s), " + openPay.length + " open payable(s), " + settledCount + " settled bill(s)."
      );
    }

    // 3. Due Dates / Deadlines
    if (/\b(last|next|date|deadline|when|expire|due date)\b/.test(q) && !/how many/.test(q)) {
      const openAll = openRecv.concat(openPay).filter(function (i) { return Boolean(i.dueDate); });
      if (!openAll.length) {
        return "All bills for <strong>" + escapeHtml(company.shortName) + "</strong> are settled — you have no upcoming due dates right now.";
      }
      openAll.sort(function (a, b) { return String(a.dueDate).localeCompare(String(b.dueDate)); });
      const earliest = openAll[0];
      const latest = openAll[openAll.length - 1];
      const eRole = earliest.fromId === company.id ? "Payable to " + ((cMap[earliest.toId] && cMap[earliest.toId].shortName) || earliest.toId) : "Receivable from " + ((cMap[earliest.fromId] && cMap[earliest.fromId].shortName) || earliest.fromId);
      const lRole = latest.fromId === company.id ? "Payable to " + ((cMap[latest.toId] && cMap[latest.toId].shortName) || latest.toId) : "Receivable from " + ((cMap[latest.fromId] && cMap[latest.fromId].shortName) || latest.fromId);
      return (
        "<strong>" + escapeHtml(company.shortName) + " Due Date Schedule:</strong><br>" +
        "• <strong>Next due:</strong> <code>" + escapeHtml(earliest.dueDate) + "</code> — " + escapeHtml(eRole) + " (" + escapeHtml(earliest.invoiceNumber) + ", <strong>" + fmtInr(earliest.remainingAmount) + "</strong>)<br>" +
        "• <strong>Final due:</strong> <code>" + escapeHtml(latest.dueDate) + "</code> — " + escapeHtml(lRole) + " (" + escapeHtml(latest.invoiceNumber) + ", <strong>" + fmtInr(latest.remainingAmount) + "</strong>)<br>" +
        "Total open bills tracked for " + escapeHtml(company.shortName) + ": <strong>" + openAll.length + "</strong>."
      );
    }

    // 4. Remaining Payments / Dues / Pending / Who owes me
    if (/\b(remaining|payment|payments|dues|pending|owe|owes|payable|receivable|how many|bill|bills|invoice|invoices)\b/.test(q)) {
      const recvSum = openRecv.reduce(function (s, i) { return s + Number(i.remainingAmount || 0); }, 0);
      const paySum = openPay.reduce(function (s, i) { return s + Number(i.remainingAmount || 0); }, 0);
      if (openRecv.length === 0 && openPay.length === 0) {
        return "<strong>" + escapeHtml(company.shortName) + "</strong> has <strong>0 remaining payments</strong> — all invoices are fully settled!";
      }
      const listItems = openRecv.slice(0, 3).map(function (i) {
        const cp = cMap[i.fromId] ? cMap[i.fromId].shortName : i.fromId;
        return "• Recv from " + escapeHtml(cp) + ": <strong>" + fmtInr(i.remainingAmount) + "</strong> (" + escapeHtml(i.invoiceNumber) + ")";
      }).concat(openPay.slice(0, 3).map(function (i) {
        const cp = cMap[i.toId] ? cMap[i.toId].shortName : i.toId;
        return "• Pay to " + escapeHtml(cp) + ": <strong>" + fmtInr(i.remainingAmount) + "</strong> (" + escapeHtml(i.invoiceNumber) + ")";
      }));
      const netPos = recvSum - paySum;
      const netLabel = netPos >= 0 ? "Net Receivable +" + fmtInr(netPos) : "Net Payable " + fmtInr(Math.abs(netPos));
      const pendNote = pendingApproval.length
        ? "<br><em>(" + pendingApproval.length + " bill(s) awaiting Admin/AI approval)</em>"
        : "";
      return (
        "<strong>" + escapeHtml(company.shortName) + "</strong> has <strong>" + openRecv.length + "</strong> pending receivable(s) (<strong>" + fmtInr(recvSum) + "</strong>) and <strong>" + openPay.length + "</strong> open payable(s) (<strong>" + fmtInr(paySum) + "</strong>) · <em>" + netLabel + "</em>:<br>" +
        listItems.join("<br>") + pendNote
      );
    }

    // 5. B2B CIBIL & NBFC Eligibility
    if (/\b(cibil|score|eligib|credit|limit|nbfc|loan|bridge)\b/.test(q)) {
      const Engine = global.ClearLoop && global.ClearLoop.NettingEngine;
      let scoreLine = "";
      if (Engine && typeof Engine.computeB2BCreditScores === "function") {
        const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
        const sc = scores[company.id];
        if (sc) {
          const eligible = sc.score >= 750;
          scoreLine =
            "<strong>" + escapeHtml(company.shortName) + " B2B CIBIL:</strong> <strong>" + sc.score + "/900</strong> (Tier " + escapeHtml(sc.tier) + ")<br>" +
            "• <strong>NBFC Status:</strong> " + (eligible ? "Pre-approved @ <strong>1.2% bridge rate</strong> (up to <strong>" + fmtInr(sc.creditLimit) + "</strong>)" : "Manual collateral review (<750 threshold)") + "<br>";
        }
      }
      return (
        scoreLine +
        "Partner NBFCs (AU SFB, Bajaj Finserv, Ujjivan, Lendingkart) fund open chains for <strong>" + escapeHtml(company.shortName) + "</strong> via <strong>Closed-Loop Escrow</strong>—disbursing directly to the chain's supplier so capital multiplies 3x–4x across B2B invoices."
      );
    }

    // 6. Netting / Loop / Cycle
    if (/\b(netting|loop|loops|cycle|cycles|zero|cash)\b/.test(q)) {
      return (
        "<strong>Zero-Cash Multilateral Netting for " + escapeHtml(company.shortName) + ":</strong> Money Routing's DFS engine detects closed B2B debt loops (<code>A → B → C → A</code>) and cancels the bottleneck amount across every hop simultaneously using <strong>₹0 bank cash</strong>, charging only a <strong>0.3%</strong> netting fee with verified net-balance invariance."
      );
    }

    // 7. GST / GSTIN / Verify / Fraud
    if (/\b(gst|gstin|verify|verification|fraud|challan|luhn|audit)\b/.test(q)) {
      return (
        "<strong>GSTIN &amp; AI Verification (" + escapeHtml(company.shortName) + "):</strong> Your registered GSTIN <code>" + escapeHtml(company.gstin || "N/A") + "</code> and uploaded bills pass through our offline 15-character <strong>GSTIN Luhn mod-36 checksum</strong> validator plus AI delivery challan audit before unlocking on the graph."
      );
    }

    // 8. Insurance / Default / Late / Subrogation
    if (/\b(insurance|insured|default|late|subrogat|protect|guarantee|30th)\b/.test(q)) {
      return (
        "<strong>On-Time 30th Payout &amp; Subrogation:</strong> Backed by our <strong>1.5% Trade Credit Protection Pool</strong>, eligible open bills for <strong>" + escapeHtml(company.shortName) + "</strong> are settled on the 30th via Partner NBFCs with legal <code>SUB-XXXX</code> auto-intercept protection."
      );
    }

    // 9. Greeting
    if (/^(hi|hello|hey|namaste|good morning|good evening)\b/.test(q)) {
      return (
        "Hello from <strong>" + escapeHtml(company.shortName) + "'s Money Routing Copilot</strong>! You currently have <strong>" + openRecv.length + "</strong> open receivable(s) and <strong>" + openPay.length + "</strong> open payable(s). Tap a quick chip below or ask me about due dates, verification checkpoints, or B2B CIBIL."
      );
    }

    // 10. Fallback
    return (
      "I'm your personalized <strong>Money Routing Assistant</strong> for <strong>" + escapeHtml(company.name || company.shortName) + "</strong>. Ask me about:<br>" +
      "1. <strong>Remaining payments</strong> &amp; pending dues<br>" +
      "2. <strong>Next / last due dates</strong> on open bills<br>" +
      "3. <strong>Verification checkpoints</strong> cleared &amp; remaining<br>" +
      "4. <strong>B2B CIBIL score, NBFC loans &amp; zero-cash netting</strong>"
    );
  }

  function mountCopilot() {
    if (document.getElementById("cl-copilot-root")) return;

    const root = document.createElement("div");
    root.id = "cl-copilot-root";
    root.className = "cl-copilot-root";
    root.innerHTML =
      "<div id='cl-copilot-window' class='cl-copilot-window hidden' role='dialog' aria-label='Money Routing Copilot'>" +
      "  <div class='cl-copilot-header'>" +
      "    <div class='cl-copilot-hdr-left'>" +
      "      <span class='cl-copilot-online-dot'></span>" +
      "      <div>" +
      "        <div class='cl-copilot-title'>Money Routing Client Assistant • Online</div>" +
      "        <div id='cl-copilot-company' class='cl-copilot-sub'>Live client context</div>" +
      "      </div>" +
      "    </div>" +
      "    <button id='cl-copilot-close' type='button' class='cl-copilot-close' aria-label='Close Copilot'>&times;</button>" +
      "  </div>" +
      "  <div class='cl-copilot-client-bar'>" +
      "    <span class='cl-copilot-client-lbl'>Client:</span>" +
      "    <select id='cl-copilot-client-select' class='cl-copilot-client-select' aria-label='Switch active client context'></select>" +
      "  </div>" +
      "  <div id='cl-copilot-messages' class='cl-copilot-messages'></div>" +
      "  <div id='cl-copilot-chips' class='cl-copilot-chips'></div>" +
      "  <form id='cl-copilot-form' class='cl-copilot-input-row'>" +
      "    <input id='cl-copilot-input' type='text' placeholder='Ask about dues, due dates, checkpoints...' autocomplete='off' />" +
      "    <button id='cl-copilot-send' type='submit' class='cl-copilot-send'>Send</button>" +
      "  </form>" +
      "</div>" +
      "<button id='cl-copilot-fab' type='button' class='cl-copilot-fab' title='Money Routing Copilot' aria-label='Open Money Routing Copilot'>" +
      "  <span class='cl-copilot-tooltip'>Money Routing Copilot</span>" +
      "  <svg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
      "    <path d='M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'/>" +
      "  </svg>" +
      "</button>";

    document.body.appendChild(root);

    const winEl = document.getElementById("cl-copilot-window");
    const fabEl = document.getElementById("cl-copilot-fab");
    const closeEl = document.getElementById("cl-copilot-close");
    const msgEl = document.getElementById("cl-copilot-messages");
    const chipsEl = document.getElementById("cl-copilot-chips");
    const formEl = document.getElementById("cl-copilot-form");
    const inputEl = document.getElementById("cl-copilot-input");
    const sendBtn = document.getElementById("cl-copilot-send");
    const compEl = document.getElementById("cl-copilot-company");
    const clientSel = document.getElementById("cl-copilot-client-select");

    let lastClientId = "";
    let isReplying = false;

    function renderChips(company) {
      const chips = buildQuickChips(company);
      chipsEl.innerHTML = chips.map(function (c) {
        return "<button type='button' class='cl-copilot-chip' data-q='" + escapeHtml(c.query) + "'>" + escapeHtml(c.label) + "</button>";
      }).join("");
      chipsEl.querySelectorAll(".cl-copilot-chip").forEach(function (chip) {
        chip.addEventListener("click", function () {
          handleAsk(chip.dataset.q);
        });
      });
    }

    function syncClientUI(announceSwitch) {
      const ctx = getLiveContext();
      const companies = (ctx.state && ctx.state.companies) || [];
      const company = getActiveCompany(ctx);

      if (compEl) {
        compEl.textContent = "Logged in: " + (company.shortName || company.name) + (company.gstin ? " · " + company.gstin : "");
      }

      if (clientSel && companies.length) {
        const currentOpts = Array.from(clientSel.options).map(function (o) { return o.value; }).join(",");
        const nextOpts = companies.map(function (c) { return c.id; }).join(",");
        if (currentOpts !== nextOpts) {
          clientSel.innerHTML = companies.map(function (c) {
            return "<option value='" + escapeHtml(c.id) + "'>" + escapeHtml(c.name || c.shortName) + "</option>";
          }).join("");
        }
        clientSel.value = company.id;
      }

      renderChips(company);

      if (announceSwitch && lastClientId && lastClientId !== company.id) {
        const cl = global.ClearLoop || {};
        let vpSummary = "";
        if (typeof cl.getVerificationCheckpoints === "function") {
          const vp = cl.getVerificationCheckpoints(company.id);
          vpSummary = " Verification: <strong>" + vp.clearedCount + "/" + vp.totalCount + "</strong> checkpoints cleared.";
        }
        appendMsg(
          "bot",
          "<span class='cl-switch-pill'>Switched to " + escapeHtml(company.shortName) + "</span><br>" +
          "Now answering as <strong>" + escapeHtml(company.name || company.shortName) + "</strong>'s assistant." + vpSummary
        );
      }
      lastClientId = company.id;
    }

    function appendMsg(role, htmlText) {
      const div = document.createElement("div");
      div.className = "cl-copilot-msg " + (role === "user" ? "msg-user" : "msg-bot");
      div.innerHTML = htmlText;
      msgEl.appendChild(div);
      msgEl.scrollTop = msgEl.scrollHeight;
      return div;
    }

    function setBusy(busy) {
      isReplying = busy;
      if (inputEl) inputEl.disabled = busy;
      if (sendBtn) sendBtn.disabled = busy;
      chipsEl.querySelectorAll(".cl-copilot-chip").forEach(function (btn) {
        btn.disabled = busy;
      });
    }

    function handleAsk(text) {
      const clean = String(text || "").trim();
      if (!clean || isReplying) return;
      syncClientUI(false);
      const company = getActiveCompany(getLiveContext());
      appendMsg("user", escapeHtml(clean));
      setBusy(true);

      const typing = appendMsg(
        "bot",
        "<span class='cl-typing-wrap'><span class='cl-typing'>Analyzing " + escapeHtml(company.shortName) + "'s live ledger</span><span class='cl-typing-dots'><span>.</span><span>.</span><span>.</span></span></span>"
      );

      // Try live LLM Copilot (/api/ai/chat) first; fall back cleanly to local deterministic ledger engine if offline
      (async function () {
        let htmlReply = null;
        if (window.location.protocol !== "file:") {
          try {
            const liveCtx = getLiveContext();
            const activeComp = getActiveCompany(liveCtx);
            const resp = await fetch("/api/ai/chat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                question: clean,
                context: {
                  activeCompany: { id: activeComp.id, name: activeComp.name, gstin: activeComp.gstin, aiUnderwriting: activeComp.aiUnderwriting || null, aiCompanyIntel: activeComp.aiCompanyIntel || null },
                  totalInvoices: (liveCtx.state && liveCtx.state.invoices) ? liveCtx.state.invoices.length : 0,
                  pendingApprovals: (liveCtx.state && liveCtx.state.invoices) ? liveCtx.state.invoices.filter((i) => i.status === "PENDING_APPROVAL").length : 0,
                  companyInvoices: (liveCtx.state && liveCtx.state.invoices)
                    ? liveCtx.state.invoices
                        .filter((i) => i.fromId === activeComp.id || i.toId === activeComp.id)
                        .slice(0, 12)
                        .map((i) => ({ invoiceNumber: i.invoiceNumber, fromId: i.fromId, toId: i.toId, remainingAmount: i.remainingAmount, dueDate: i.dueDate, status: i.status, aiVerdict: i.aiVerdict || null }))
                    : []
                }
              })
            });
            if (resp.ok) {
              const data = await resp.json();
              if (data && data.reply && !data.fallbackToLocal) {
                htmlReply = escapeHtml(data.reply).replace(/\n/g, "<br/>") +
                  "<div style='margin-top:6px;font-size:0.72rem;opacity:0.72;'>⚡ " + escapeHtml(data.provider || "Live AI") + "</div>";
              }
            }
          } catch (_) {}
        }
        typing.innerHTML = htmlReply || answerQuery(clean);
        msgEl.scrollTop = msgEl.scrollHeight;
        setBusy(false);
        if (!winEl.classList.contains("hidden") && inputEl) {
          inputEl.focus();
        }
      })();
    }

    // Initial greeting tailored to the active logged-in client
    syncClientUI(false);
    const initCompany = getActiveCompany(getLiveContext());
    appendMsg(
      "bot",
      "Hi <strong>" + escapeHtml(initCompany.shortName) + "</strong>! I'm your personalized <strong>Money Routing Copilot</strong>. Ask about your remaining payments, due dates, verification checkpoints, or B2B CIBIL eligibility."
    );

    // Sync whenever Client Portal / Verification / Admin switches active client
    global.addEventListener("clearloop:client-changed", function () {
      syncClientUI(true);
    });

    if (clientSel) {
      clientSel.addEventListener("change", function (e) {
        const nextId = e.target.value;
        if (global.ClearLoop && typeof global.ClearLoop.setActiveClient === "function") {
          global.ClearLoop.setActiveClient(nextId);
        } else {
          syncClientUI(true);
        }
      });
    }

    fabEl.addEventListener("click", function () {
      syncClientUI(false);
      winEl.classList.toggle("hidden");
      if (!winEl.classList.contains("hidden")) {
        inputEl.focus();
      }
    });

    closeEl.addEventListener("click", function () {
      winEl.classList.add("hidden");
    });

    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
      const val = inputEl.value;
      inputEl.value = "";
      handleAsk(val);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountCopilot);
  } else {
    mountCopilot();
  }
})(window);
