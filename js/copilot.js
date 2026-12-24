/* ClearLoop v0.8.2 — Self-Contained Floating "ClearLoop Copilot" Mini Chatbot Widget
 * 100% client-side, live state-aware, zero API errors.
 */
(function (global) {
  "use strict";

  const QUICK_CHIPS = [
    "How many payments are remaining?",
    "When is my next/last payment due?",
    "How does zero-cash netting work?",
    "What is my B2B CIBIL & NBFC eligibility?"
  ];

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
    if (!companies.length) return { id: "AIRTEL", name: "Bharti Airtel Ltd", shortName: "Airtel" };
    return (
      companies.find(function (c) { return c.id === ctx.activeClientId; }) ||
      companies.find(function (c) { return c.id === "AIRTEL"; }) ||
      companies[0]
    );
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

    // 1. Due Dates / Deadlines
    if (/\b(last|next|date|deadline|when|expire|due date)\b/.test(q) && !/how many/.test(q)) {
      const openAll = openRecv.concat(openPay).filter(function (i) { return Boolean(i.dueDate); });
      if (!openAll.length) {
        return "All bills for <strong>" + escapeHtml(company.shortName) + "</strong> are settled — you have no upcoming due dates right now.";
      }
      openAll.sort(function (a, b) { return String(a.dueDate).localeCompare(String(b.dueDate)); });
      const earliest = openAll[0];
      const latest = openAll[openAll.length - 1];
      const eRole = earliest.fromId === company.id ? "Payable" : "Receivable";
      const lRole = latest.fromId === company.id ? "Payable" : "Receivable";
      return (
        "For <strong>" + escapeHtml(company.shortName) + "</strong>:<br>" +
        "• <strong>Next due date:</strong> <code>" + escapeHtml(earliest.dueDate) + "</code> (" + eRole + " " + escapeHtml(earliest.invoiceNumber) + ", " + fmtInr(earliest.remainingAmount) + ")<br>" +
        "• <strong>Final due date:</strong> <code>" + escapeHtml(latest.dueDate) + "</code> (" + lRole + " " + escapeHtml(latest.invoiceNumber) + ", " + fmtInr(latest.remainingAmount) + ")<br>" +
        "Total open bills tracked: <strong>" + openAll.length + "</strong>."
      );
    }

    // 2. Remaining Payments / Dues / Pending
    if (/\b(remaining|payment|payments|dues|pending|owe|payable|receivable|how many|bill|bills)\b/.test(q)) {
      const recvSum = openRecv.reduce(function (s, i) { return s + Number(i.remainingAmount || 0); }, 0);
      const paySum = openPay.reduce(function (s, i) { return s + Number(i.remainingAmount || 0); }, 0);
      if (openRecv.length === 0 && openPay.length === 0) {
        return "<strong>" + escapeHtml(company.shortName) + "</strong> has <strong>0 remaining payments</strong> — all invoices are fully settled!";
      }
      const listItems = openRecv.slice(0, 2).map(function (i) {
        const cp = cMap[i.fromId] ? cMap[i.fromId].shortName : i.fromId;
        return "• Recv from " + escapeHtml(cp) + ": <strong>" + fmtInr(i.remainingAmount) + "</strong> (" + escapeHtml(i.invoiceNumber) + ")";
      }).concat(openPay.slice(0, 2).map(function (i) {
        const cp = cMap[i.toId] ? cMap[i.toId].shortName : i.toId;
        return "• Pay to " + escapeHtml(cp) + ": <strong>" + fmtInr(i.remainingAmount) + "</strong> (" + escapeHtml(i.invoiceNumber) + ")";
      }));
      const pendNote = pendingApproval.length
        ? "<br><em>(" + pendingApproval.length + " bill(s) awaiting Admin/AI approval)</em>"
        : "";
      return (
        "<strong>" + escapeHtml(company.shortName) + "</strong> has <strong>" + openRecv.length + "</strong> pending receivable(s) totaling <strong>" + fmtInr(recvSum) + "</strong> and <strong>" + openPay.length + "</strong> open payable(s) totaling <strong>" + fmtInr(paySum) + "</strong>:<br>" +
        listItems.join("<br>") + pendNote
      );
    }

    // 3. B2B CIBIL & NBFC Eligibility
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
            "• <strong>NBFC Status:</strong> " + (eligible ? "Pre-approved @ <strong>1.2% bridge rate</strong> (up to " + fmtInr(sc.creditLimit) + ")" : "Manual collateral review (<750 threshold)") + "<br>";
        }
      }
      return (
        scoreLine +
        "Partner NBFCs (AU SFB, Bajaj Finserv, Ujjivan, Lendingkart) fund open chains via <strong>Closed-Loop Escrow</strong>—disbursing directly to the chain's supplier so capital multiplies 3x–4x across B2B invoices."
      );
    }

    // 4. Netting / Loop / Cycle
    if (/\b(netting|loop|loops|cycle|cycles|zero|cash)\b/.test(q)) {
      return (
        "<strong>Zero-Cash Multilateral Netting:</strong> ClearLoop's DFS engine detects closed B2B debt loops (<code>A → B → C → A</code>) and cancels the bottleneck amount across every hop simultaneously using <strong>₹0 bank cash</strong>, charging only a <strong>0.3%</strong> netting fee with verified net-balance invariance."
      );
    }

    // 5. GST / GSTIN / Verify / Fraud
    if (/\b(gst|gstin|verify|verification|fraud|challan|luhn|audit)\b/.test(q)) {
      return (
        "<strong>GSTIN &amp; AI Fraud Verification:</strong> Every uploaded invoice runs through our offline 15-character Indian <strong>GSTIN Luhn mod-36 checksum</strong> validator (state code + PAN entity check) plus the <strong>Verification AI Agent</strong> delivery challan audit (≥85% confidence required to unlock clearing)."
      );
    }

    // 6. Insurance / Default / Late / Subrogation
    if (/\b(insurance|insured|default|late|subrogat|protect|guarantee|30th)\b/.test(q)) {
      return (
        "<strong>On-Time 30th Payout &amp; Subrogation:</strong> Backed by our <strong>1.5% Trade Credit Protection Pool</strong>, eligible open bills are settled on the 30th via Partner NBFCs. Our Subrogation Agent issues a legal <code>SUB-XXXX</code> contract with <strong>auto-intercept</strong> on future receivables (1.75%/mo late penalty)."
      );
    }

    // 7. Fallback
    return (
      "I'm your <strong>ClearLoop Client Assistant</strong> for <strong>" + escapeHtml(company.shortName) + "</strong>. Ask me about:<br>" +
      "1. <strong>Remaining payments</strong> &amp; pending dues<br>" +
      "2. <strong>Next / last due dates</strong> on open bills<br>" +
      "3. <strong>Zero-cash netting</strong> &amp; closed loops<br>" +
      "4. <strong>B2B CIBIL score &amp; NBFC bridge loans</strong>"
    );
  }

  function mountCopilot() {
    if (document.getElementById("cl-copilot-root")) return;

    const root = document.createElement("div");
    root.id = "cl-copilot-root";
    root.className = "cl-copilot-root";
    root.innerHTML =
      "<div id='cl-copilot-window' class='cl-copilot-window hidden' role='dialog' aria-label='ClearLoop Copilot'>" +
      "  <div class='cl-copilot-header'>" +
      "    <div class='cl-copilot-hdr-left'>" +
      "      <span class='cl-copilot-online-dot'></span>" +
      "      <div>" +
      "        <div class='cl-copilot-title'>ClearLoop Client Assistant • Online</div>" +
      "        <div id='cl-copilot-company' class='cl-copilot-sub'>Live state connected</div>" +
      "      </div>" +
      "    </div>" +
      "    <button id='cl-copilot-close' type='button' class='cl-copilot-close' aria-label='Close Copilot'>&times;</button>" +
      "  </div>" +
      "  <div id='cl-copilot-messages' class='cl-copilot-messages'></div>" +
      "  <div id='cl-copilot-chips' class='cl-copilot-chips'>" +
      QUICK_CHIPS.map(function (c) {
        return "<button type='button' class='cl-copilot-chip' data-q='" + escapeHtml(c) + "'>" + escapeHtml(c) + "</button>";
      }).join("") +
      "  </div>" +
      "  <form id='cl-copilot-form' class='cl-copilot-input-row'>" +
      "    <input id='cl-copilot-input' type='text' placeholder='Ask about dues, due dates, CIBIL...' autocomplete='off' />" +
      "    <button type='submit' class='cl-copilot-send'>Send</button>" +
      "  </form>" +
      "</div>" +
      "<button id='cl-copilot-fab' type='button' class='cl-copilot-fab' title='ClearLoop Copilot' aria-label='Open ClearLoop Copilot'>" +
      "  <span class='cl-copilot-tooltip'>ClearLoop Copilot</span>" +
      "  <svg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
      "    <path d='M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'/>" +
      "  </svg>" +
      "</button>";

    document.body.appendChild(root);

    const winEl = document.getElementById("cl-copilot-window");
    const fabEl = document.getElementById("cl-copilot-fab");
    const closeEl = document.getElementById("cl-copilot-close");
    const msgEl = document.getElementById("cl-copilot-messages");
    const formEl = document.getElementById("cl-copilot-form");
    const inputEl = document.getElementById("cl-copilot-input");
    const compEl = document.getElementById("cl-copilot-company");

    function syncCompanyLabel() {
      const c = getActiveCompany(getLiveContext());
      if (compEl) compEl.textContent = "Context: " + (c.name || c.shortName);
    }

    function appendMsg(role, htmlText) {
      const div = document.createElement("div");
      div.className = "cl-copilot-msg " + (role === "user" ? "msg-user" : "msg-bot");
      div.innerHTML = htmlText;
      msgEl.appendChild(div);
      msgEl.scrollTop = msgEl.scrollHeight;
      return div;
    }

    function handleAsk(text) {
      const clean = String(text || "").trim();
      if (!clean) return;
      syncCompanyLabel();
      appendMsg("user", escapeHtml(clean));
      const typing = appendMsg("bot", "<span class='cl-typing'>Checking live ledger...</span>");
      setTimeout(function () {
        typing.innerHTML = answerQuery(clean);
        msgEl.scrollTop = msgEl.scrollHeight;
      }, 420);
    }

    // Initial greeting
    syncCompanyLabel();
    appendMsg(
      "bot",
      "Hi! I'm <strong>ClearLoop Copilot</strong>. Tap a quick question below or ask about remaining payments, due dates, zero-cash netting, or B2B CIBIL eligibility."
    );

    fabEl.addEventListener("click", function () {
      syncCompanyLabel();
      winEl.classList.toggle("hidden");
      if (!winEl.classList.contains("hidden")) {
        inputEl.focus();
      }
    });

    closeEl.addEventListener("click", function () {
      winEl.classList.add("hidden");
    });

    document.getElementById("cl-copilot-chips").querySelectorAll(".cl-copilot-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        handleAsk(chip.dataset.q);
      });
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
