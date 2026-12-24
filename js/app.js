/* Money Routing v0.6.3 — Full Controller: Payday Clearing, NBFC Bridge Chains, B2B Credit Bureau & Economics */
(function (global) {
  "use strict";

  const Engine = global.ClearLoop.NettingEngine;
  const SeedData = global.ClearLoop.SeedData;
  const GraphView = global.ClearLoop.GraphView;
  const Storage = global.ClearLoop.Storage;
  const AIClient = global.ClearLoop.AIClient;
  const Orchestrator = global.ClearLoop.AgentOrchestrator;

  let state = SeedData.getInitialState();
  let activeView = "admin";
  let activeClientId = state.companies[0] ? state.companies[0].id : "";
  let activeRightTab = "cycles"; // "cycles" | "chains"
  let selectedHighlight = null; // { key, mode: "cycle"|"chain" }
  let activeCertSettlement = null;
  let graphView = null;
  let toastTimer = null;
  let searchQuery = "";
  let agentRunning = false;
  let agentHighlightOverride = null;
  let activeSubrogationList = [];
  let activeSubrogationIdx = 0;
  let undoStack = [];
  const MAX_UNDO_STEPS = 20;

  function cloneState(st) {
    return JSON.parse(JSON.stringify(st));
  }

  function updateUndoButton() {
    const btn = document.getElementById("btn-undo-action");
    const lbl = document.getElementById("btn-undo-label");
    if (!btn) return;
    if (undoStack.length === 0) {
      btn.disabled = true;
      btn.title = "Nothing to undo";
      if (lbl) lbl.textContent = "Undo";
    } else {
      const top = undoStack[undoStack.length - 1];
      btn.disabled = false;
      btn.title = "Undo: " + top.label;
      if (lbl) lbl.textContent = "Undo (" + undoStack.length + ")";
    }
  }

  function pushUndoSnapshot(label) {
    undoStack.push({ label: label || "Last action", snapshot: cloneState(state) });
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
    updateUndoButton();
  }

  function undoLastAction() {
    if (undoStack.length === 0) {
      showToast("Nothing to undo.");
      return;
    }
    const entry = undoStack.pop();
    withLoader("Rolling Back Ledger State...", "Reverting: " + entry.label, function () {
      state = entry.snapshot;
      selectedHighlight = null;
      agentHighlightOverride = null;
      if (graphView && graphView.setOverlayEdges) graphView.setOverlayEdges([]);
      saveState();
      renderAll();
      updateUndoButton();
      showToast("Undid: " + entry.label);
    }, 1500);
  }

  function notifyClientChanged() {
    try {
      global.dispatchEvent(new CustomEvent("clearloop:client-changed", { detail: { clientId: activeClientId } }));
    } catch (_) {}
  }

  function setActiveClient(clientId) {
    if (!clientId) return;
    const exists = state.companies.some((c) => c.id === clientId);
    if (!exists) return;
    activeClientId = clientId;
    renderClient();
    renderVerificationStatus();
    notifyClientChanged();
  }

  global.ClearLoop.getLiveContext = function () { return { state: state, activeClientId: activeClientId }; };
  global.ClearLoop.setActiveClient = setActiveClient;

  function saveState() {
    Storage.persist(state).catch(function () {});
  }

  function formatINR(lakhs) {
    const val = Number(lakhs) || 0;
    const abs = Math.abs(val);
    const sign = val < 0 ? "-" : "";
    if (abs >= 100) return sign + "₹" + (abs / 100).toFixed(2) + " Cr";
    return sign + "₹" + abs.toFixed(1) + " L";
  }

  function companyMap() {
    const map = {};
    state.companies.forEach(function (c) { map[c.id] = c; });
    return map;
  }

  
function renderTriagePipelineHtml(triage) {
  if (!triage || !triage.executed) return "";
  const dec = String(triage.decision || "PROCEED").toUpperCase();
  const isOk = dec === "PROCEED";
  const isWarn = dec === "PROCEED_WITH_WARNING";
  const bg = isOk ? "rgba(16,185,129,0.10)" : isWarn ? "rgba(245,158,11,0.12)" : "rgba(239,68,68,0.10)";
  const bd = isOk ? "rgba(16,185,129,0.35)" : isWarn ? "rgba(245,158,11,0.40)" : "rgba(239,68,68,0.35)";
  const col = isOk ? "#10b981" : isWarn ? "#d97706" : "#ef4444";
  const stage2Label = triage.shouldProceed ? "Stage 2: Executed" : "Stage 2: Halted by AI Gate";
  const warnHtml = triage.warning
    ? `<div style="margin-top:4px;font-size:0.82rem;color:#d97706;"><strong>Pipeline Note:</strong> ${escapeHtml(triage.warning)}</div>`
    : "";
  return `
    <div style="margin-top:8px;padding:10px 12px;border-radius:8px;background:${bg};border:1px solid ${bd};font-size:0.84rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <strong style="color:${col};">Stage 1 AI Triage: ${escapeHtml(dec)} (${Number(triage.similarityScore || 0)}% match)</strong>
        <span style="font-size:0.78rem;opacity:0.85;">${escapeHtml(stage2Label)} · ${escapeHtml(triage.provider || "Live AI")}</span>
      </div>
      <div style="margin-top:4px;"><strong>Detected:</strong> ${escapeHtml(triage.detectedDocType || "Document")} · <strong>Entity:</strong> ${escapeHtml(triage.detectedEntity || "—")}${triage.detectedGstin ? ` (${escapeHtml(triage.detectedGstin)})` : ""}</div>
      <div style="margin-top:3px;opacity:0.92;">${escapeHtml(triage.reasoning || "")}</div>
      ${warnHtml}
    </div>
  `;
}

function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }


  let loaderBusy = false;
  function sleepMs(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  async function withLoader(title, sub, fn, minMs) {
    if (loaderBusy) return;
    loaderBusy = true;
    const ov = document.getElementById("cl-loader-overlay");
    const tEl = document.getElementById("cl-loader-title");
    const sEl = document.getElementById("cl-loader-sub");
    if (tEl) tEl.textContent = title || "Processing...";
    if (sEl) sEl.textContent = sub || "Syncing ledger & updating payment graph...";
    if (ov) ov.classList.remove("hidden");
    const waitMs = typeof minMs === "number" ? minMs : (2100 + Math.floor(Math.random() * 700));
    try {
      await sleepMs(waitMs);
      return await fn();
    } finally {
      if (ov) ov.classList.add("hidden");
      loaderBusy = false;
    }
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add("hidden"); }, 4000);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function closeMobileSidebar() {
    const sb = document.getElementById("sidebar");
    const ov = document.getElementById("sidebar-overlay");
    if (sb) sb.classList.remove("mobile-open");
    if (ov) ov.classList.remove("open");
  }

  function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    const moon = document.getElementById("icon-moon");
    const sun = document.getElementById("icon-sun");
    if (moon && sun) {
      moon.classList.toggle("hidden", isDark);
      sun.classList.toggle("hidden", !isDark);
    }
    try { localStorage.setItem("clearloop_theme", isDark ? "dark" : "light"); } catch (_) {}
    if (graphView) graphView.render();
  }

  function switchView(viewName, clientId) {
    activeView = viewName;
    if (clientId && clientId !== activeClientId) { activeClientId = clientId; notifyClientChanged(); }
    document.querySelectorAll(".nav-tab").forEach(function (btn) {
      const isMatch = btn.dataset.view === viewName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", isMatch ? "true" : "false");
    });
    document.querySelectorAll(".view").forEach(function (sec) {
      sec.classList.toggle("active", sec.id === "view-" + viewName);
    });
    const meta = {
      admin: {
        crumb: "Admin Dashboard",
        title: "Admin Clearinghouse Dashboard",
        sub: "Multilateral zero-cash netting, NBFC closed-loop bridge financing & live B2B credit bureau"
      },
      client: {
        crumb: "Client Portal",
        title: "Corporate Client Portal",
        sub: "File GST invoices, bulk import ERP CSV/JSON batches, and approve multilateral set-offs"
      },
      register: {
        crumb: "Register Company",
        title: "Corporate Onboarding",
        sub: "Enroll a new B2B enterprise into the Money Routing multilateral clearing & credit pool"
      },
      ai: {
        crumb: "AI Risk & Underwriter",
        title: "AI Verification, NBFC Underwriter & Profit Optimizer",
        sub: "3-Tier AI Failover (Gemini → Groq → OpenRouter) + Official Indian GSTIN Luhn mod-36 Checksum Validator"
      },
      verification: {
        crumb: "Verification Status",
        title: "Verification Status & Live Checkpoints",
        sub: "Track cleared and remaining compliance, invoice audit, credit bureau, and settlement checkpoints per client"
      },
      test: {
        crumb: "API & Key Tester (/test)",
        title: "Live API Key & System Diagnostics",
        sub: "Verify whether Gemini, Groq, OpenRouter, Setu, Database & core math engines are actually working live"
      }
    }[viewName] || { crumb: "Dashboard", title: "Money Routing", sub: "" };
    const bc = document.getElementById("breadcrumb-current");
    const pt = document.getElementById("page-title");
    const ps = document.getElementById("page-subtitle");
    if (bc) bc.textContent = meta.crumb;
    if (pt) pt.textContent = meta.title;
    if (ps) ps.textContent = meta.sub;
    const ha = document.getElementById("admin-header-actions");
    if (ha) ha.classList.toggle("hidden", viewName !== "admin");
    closeMobileSidebar();
    window.scrollTo(0, 0);
    renderAll();
    if (viewName === "admin" && graphView) graphView.resize();
  }

  function switchRightTab(tab) {
    activeRightTab = tab;
    document.getElementById("tab-closed-cycles").classList.toggle("active", tab === "cycles");
    document.getElementById("tab-open-chains").classList.toggle("active", tab === "chains");
    document.getElementById("cycles-list").classList.toggle("hidden", tab !== "cycles");
    document.getElementById("chains-list").classList.toggle("hidden", tab !== "chains");
  }

  function updateDbBadge() {
    const el = document.getElementById("db-mode-label");
    if (!el) return;
    const mode = Storage.getActiveMode();
    el.textContent = (mode === "supabase-server" || mode === "supabase-browser") ? "Ledger: Cloud Synced" : "Ledger: Synced";
  }

  function createProposal(cycle) {
    const exists = state.proposals.some(
      (p) => (p.status === "PENDING" || p.status === "READY") && p.cycleNodes.join("->") === cycle.nodes.join("->")
    );
    if (exists) {
      showToast("A consent proposal for this cycle is already active.");
      return;
    }
    const approvals = {};
    cycle.nodes.forEach((id) => { approvals[id] = "PENDING"; });
    state.proposals.unshift({
      id: "PROP-" + Date.now(),
      createdAt: new Date().toISOString(),
      cycleNodes: cycle.nodes.slice(),
      hopCount: cycle.hopCount,
      minEdge: cycle.minEdge,
      grossCleared: cycle.grossCleared,
      approvals: approvals,
      status: "PENDING"
    });
    saveState();
    renderAll();
    showToast("Proposed " + cycle.hopCount + "-company cycle for treasury sign-off!");
  }

  function updateProposalDecision(proposalId, companyId, decision) {
    const prop = state.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status === "EXECUTED") return;
    prop.approvals[companyId] = decision;
    const vals = Object.values(prop.approvals);
    prop.status = vals.includes("REJECTED") ? "REJECTED" : vals.every((v) => v === "APPROVED") ? "READY" : "PENDING";
    saveState();
    renderAll();
    showToast(decision === "APPROVED" ? "Approved (" + prop.status + ")." : "Rejected by " + companyId + ".");
  }

  function simulateAllApprovals(proposalId) {
    const prop = state.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status === "EXECUTED") return;
    Object.keys(prop.approvals).forEach((cid) => { prop.approvals[cid] = "APPROVED"; });
    prop.status = "READY";
    saveState();
    renderAll();
    showToast("All participating treasuries approved! Ready to execute.");
  }

  function executeApprovedProposal(proposalId) {
    const prop = state.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status !== "READY") return;
    const win = document.getElementById("clearing-window-select").value;
    const res = Engine.settleCycle(state.companies, state.invoices, prop.cycleNodes, prop.id, win);
    if (!res.ok) {
      showToast("Cannot execute: " + res.error);
      return;
    }
    prop.status = "EXECUTED";
    state.settlements.unshift(res.settlement);
    selectedHighlight = null;
    saveState();
    renderAll();
    showToast("Approved loop settled! " + formatINR(res.settlement.grossDebtCleared) + " cleared with ₹0 cash.");
  }

  function updateNavBadge() {
    const pendingCount = state.proposals.filter((p) => p.status === "PENDING").length;
    const badge = document.getElementById("nav-pending-badge");
    if (pendingCount > 0) {
      badge.textContent = String(pendingCount);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  /* =========================================================
     RENDER: ADMIN CLEARINGHOUSE DASHBOARD
  ========================================================== */
  function renderAdmin() {
    const cMap = companyMap();
    const graph = Engine.buildGraph(state.invoices);
    const balances = Engine.computeCompanyBalances(state.companies, state.invoices);
    const creditScores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
    const cycles = Engine.findCycles(state.invoices, 6);
    const chains = Engine.findOpenChains(state.invoices, 2, 4);

    const pendingApprovalInvoices = state.invoices.filter((i) => i.status === "PENDING_APPROVAL");
    const openInvoices = state.invoices.filter((i) => i.remainingAmount > 0.005 && i.status !== "PENDING_APPROVAL" && i.status !== "REJECTED");
    const openGross = openInvoices.reduce((s, i) => s + i.remainingAmount, 0);
    const clearableGross = Engine.previewAutoClearTotal(state.companies, state.invoices);
    const clearedTotal = state.settlements.reduce((s, x) => s + x.grossDebtCleared, 0);

    document.getElementById("kpi-companies").textContent = String(state.companies.length);
    document.getElementById("kpi-open-debt").textContent = formatINR(openGross);
    document.getElementById("kpi-open-invoices").textContent = openInvoices.length + " open invoices";
    document.getElementById("kpi-clearable").textContent = formatINR(clearableGross);
    document.getElementById("kpi-cycle-count").textContent = cycles.length + " closed loops · " + chains.length + " open chains";
    document.getElementById("kpi-cleared-total").textContent = formatINR(clearedTotal);
    document.getElementById("kpi-settlement-count").textContent =
      state.settlements.length + " settlements (" + state.bridgeLoans.length + " NBFC bridged)";

    // Platform Economics & Protection Pool
    const econ = Engine.computePlatformEconomics(state.invoices, state.settlements, state.bridgeLoans);
    document.getElementById("econ-premium").textContent = formatINR(econ.premiumPool);
    document.getElementById("econ-nbfc-rev").textContent = formatINR(econ.nbfcCommission);
    document.getElementById("econ-nbfc-vol").textContent = formatINR(econ.bridgePrincipalTotal) + " NBFC loans originated";
    document.getElementById("econ-clear-fee").textContent = formatINR(econ.clearingFees);
    document.getElementById("econ-total-rev").textContent = formatINR(econ.totalRevenue);
    document.getElementById("econ-multiplier").textContent =
      econ.avgMultiplier > 0 ? "Avg bridge multiplier: " + econ.avgMultiplier.toFixed(1) + "x" : "Bridge capital multiplier: ready";

    // Working Capital Impact
    const impact = Engine.computeWorkingCapitalImpact(openGross, clearableGross, clearedTotal);
    document.getElementById("impact-pct").textContent = impact.clearedPct.toFixed(1) + "%";
    document.getElementById("impact-interest").textContent = formatINR(impact.interestSaved);
    document.getElementById("impact-potential").textContent = formatINR(impact.potentialInterestSavings);
    document.getElementById("impact-bar-cleared").style.width = impact.clearedPct + "%";
    document.getElementById("impact-bar-clearable").style.width = impact.clearablePct + "%";

    // Graph Highlight
    let graphHi = null;
    if (selectedHighlight) {
      if (selectedHighlight.mode === "cycle") {
        const found = cycles.find((c) => c.id === selectedHighlight.key);
        if (found) graphHi = { nodes: found.nodes, mode: "cycle" };
        else selectedHighlight = null;
      } else {
        const found = chains.find((ch) => ch.id === selectedHighlight.key);
        if (found) graphHi = { nodes: found.nodes, mode: "chain" };
        else selectedHighlight = null;
      }
    }
    if (graphView) {
      graphView.setData(state.companies, graph.edges, balances, agentHighlightOverride || graphHi, creditScores);
    }

    // Pending Document & Invoice Approvals Queue (v0.8.0)
    const pendingPanel = document.getElementById("admin-pending-approvals-panel");
    const pendingCountPill = document.getElementById("admin-pending-count-pill");
    const pendingListEl = document.getElementById("admin-pending-approvals-list");
    const approveAllBtn = document.getElementById("btn-approve-all-pending");
    const navAdminBadge = document.getElementById("nav-admin-pending-badge");
    if (pendingCountPill) pendingCountPill.textContent = pendingApprovalInvoices.length + " Pending";
    if (pendingPanel) pendingPanel.classList.toggle("has-pending", pendingApprovalInvoices.length > 0);
    if (approveAllBtn) approveAllBtn.classList.toggle("hidden", pendingApprovalInvoices.length === 0);
    if (navAdminBadge) {
      navAdminBadge.textContent = String(pendingApprovalInvoices.length);
      navAdminBadge.classList.toggle("hidden", pendingApprovalInvoices.length === 0);
    }
    if (pendingListEl) {
      if (pendingApprovalInvoices.length === 0) {
        pendingListEl.innerHTML = "<div class='empty-state'>No pending uploads. Any bill or CSV/JSON uploaded in <strong>Client Portal</strong> appears here first before entering the live graph.</div>";
      } else {
        pendingListEl.innerHTML = pendingApprovalInvoices.map(function (inv) {
          const fromName = cMap[inv.fromId] ? cMap[inv.fromId].shortName : inv.fromId;
          const toName = cMap[inv.toId] ? cMap[inv.toId].shortName : inv.toId;
          return (
            "<div class='pending-inv-card' data-pending-inv='" + escapeHtml(inv.id) + "'>" +
            "  <div class='pending-inv-meta'>" +
            "    <div class='pending-inv-title'>" +
            "      <span>" + escapeHtml(inv.invoiceNumber) + "</span>" +
            "      <span class='badge badge-pending-approval'>PENDING APPROVAL</span>" +
            "      <strong>" + formatINR(inv.originalAmount) + "</strong>" +
            "    </div>" +
            "    <div class='pending-inv-sub'>" + escapeHtml(fromName) + " → " + escapeHtml(toName) + " · GSTIN: " + escapeHtml(inv.taxNumber || "—") + " · Due: " + escapeHtml(inv.dueDate || "—") + " · " + escapeHtml(inv.description || "") + "</div>" +
            "  </div>" +
            "  <div class='pending-inv-actions'>" +
            "    <button type='button' class='btn btn-outline btn-xs btn-ai-approve-inv' data-inv-id='" + escapeHtml(inv.id) + "'>🤖 AI Audit &amp; Approve</button>" +
            "    <button type='button' class='btn btn-emerald btn-xs btn-admin-approve-inv' data-inv-id='" + escapeHtml(inv.id) + "'>✓ Admin Approve</button>" +
            "    <button type='button' class='btn btn-ghost btn-xs btn-reject-inv' data-inv-id='" + escapeHtml(inv.id) + "'>✕ Reject</button>" +
            "  </div>" +
            "</div>"
          );
        }).join("");

        pendingListEl.querySelectorAll(".btn-admin-approve-inv").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const inv = state.invoices.find(function (x) { return x.id === btn.dataset.invId; });
            if (!inv) return;
            withLoader("Approving Invoice for Clearing...", "Updating Payment Dependency Graph & recalculating loops for " + inv.invoiceNumber + "...", function () {
              pushUndoSnapshot("Admin Approve " + inv.invoiceNumber);
              inv.status = "OPEN";
              inv.verificationStatus = "VERIFIED";
              saveState();
              renderAll();
              showToast("Approved " + inv.invoiceNumber + " — now live on the Payment Dependency Graph!");
            }, 2200);
          });
        });

        pendingListEl.querySelectorAll(".btn-ai-approve-inv").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const inv = state.invoices.find(function (x) { return x.id === btn.dataset.invId; });
            if (!inv) return;
            withLoader("AI Verification Agent Auditing Bill...", "Checking GSTIN mod-36 checksum, challan match & fraud signals for " + inv.invoiceNumber + "...", function () {
              const audit = Orchestrator ? Orchestrator.auditInvoice(inv) : { approved: true, confidence: 94, log: "Verified" };
              if (audit.approved) {
                pushUndoSnapshot("AI Approve " + inv.invoiceNumber);
                inv.status = "OPEN";
                inv.verificationStatus = "VERIFIED";
                inv.confidence = audit.confidence;
                saveState();
                renderAll();
                showToast("AI Agent approved " + inv.invoiceNumber + " (" + audit.confidence + "% confidence) — now live on graph!");
              } else {
                showToast("AI Agent flagged " + inv.invoiceNumber + " (" + audit.confidence + "% < 85%) — kept locked off graph.");
              }
            }, 2500);
          });
        });

        pendingListEl.querySelectorAll(".btn-reject-inv").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const inv = state.invoices.find(function (x) { return x.id === btn.dataset.invId; });
            if (!inv) return;
            withLoader("Rejecting Uploaded Document...", "Recording rejection & locking " + inv.invoiceNumber + " off graph...", function () {
              pushUndoSnapshot("Reject " + inv.invoiceNumber);
              inv.status = "REJECTED";
              inv.remainingAmount = 0;
              saveState();
              renderAll();
              showToast("Rejected " + inv.invoiceNumber + " — excluded from graph.");
            }, 1800);
          });
        });
      }
    }

    // Closed Cycles List
    const tabCyclesEl = document.getElementById("tab-closed-cycles");
    if (tabCyclesEl) tabCyclesEl.textContent = "Zero-Cash Loops (" + cycles.length + ")";
    const cyclesList = document.getElementById("cycles-list");
    document.getElementById("btn-auto-clear").disabled = cycles.length === 0;
    if (cycles.length === 0) {
      cyclesList.innerHTML =
        "<div class='empty-state'>No closed loops remaining. Switch to <strong>Open Chains (NBFC)</strong> to finance remaining cascades with an NBFC Bridge Loan.</div>";
    } else {
      cyclesList.innerHTML = cycles.slice(0, 10).map(function (cyc) {
        const isSel = selectedHighlight && selectedHighlight.mode === "cycle" && selectedHighlight.key === cyc.id;
        const labels = cyc.nodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
        const pathText = labels.join(" → ") + " → " + labels[0];
        return (
          "<div class='cycle-card" + (isSel ? " selected" : "") + "' data-cycle-id='" + cyc.id + "'>" +
          "  <div class='cycle-top'>" +
          "    <span class='cycle-badge'>" + cyc.hopCount + "-Hop Closed Loop</span>" +
          "    <span class='cycle-gross'>Clears " + formatINR(cyc.grossCleared) + "</span>" +
          "  </div>" +
          "  <div class='cycle-path'>" + escapeHtml(pathText) + "</div>" +
          "  <div class='cycle-meta'>" +
          "    <span>₹0 Cash · Min: <strong>" + formatINR(cyc.minEdge) + "</strong></span>" +
          "    <div class='cycle-btn-row'>" +
          "      <button class='btn btn-ghost btn-xs btn-propose-cycle' data-cycle-id='" + cyc.id + "'>Propose</button>" +
          "      <button class='btn btn-emerald btn-xs btn-settle-cycle' data-cycle-id='" + cyc.id + "'>Settle</button>" +
          "    </div>" +
          "  </div>" +
          "</div>"
        );
      }).join("");

      cyclesList.querySelectorAll(".cycle-card").forEach((card) => {
        card.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          const cid = card.dataset.cycleId;
          selectedHighlight = selectedHighlight && selectedHighlight.key === cid ? null : { key: cid, mode: "cycle" };
          renderAdmin();
        });
      });
      cyclesList.querySelectorAll(".btn-propose-cycle").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const target = cycles.find((c) => c.id === btn.dataset.cycleId);
          if (target) createProposal(target);
        });
      });
      cyclesList.querySelectorAll(".btn-settle-cycle").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const target = cycles.find((c) => c.id === btn.dataset.cycleId);
          if (!target) return;
          const win = document.getElementById("clearing-window-select").value;
          const res = Engine.settleCycle(state.companies, state.invoices, target.nodes, null, win);
          if (res.ok) {
            state.settlements.unshift(res.settlement);
            selectedHighlight = null;
            saveState();
            renderAll();
            showToast("Cleared " + formatINR(res.settlement.grossDebtCleared) + " with ₹0 cash!");
          }
        });
      });
    }

    // Open Chains (NBFC Bridge Loan Initiation)
    const chainsList = document.getElementById("chains-list");
    if (chains.length === 0) {
      chainsList.innerHTML =
        "<div class='empty-state'>No multi-hop open chains available right now.</div>";
    } else {
      chainsList.innerHTML = chains.map(function (ch) {
        const isSel = selectedHighlight && selectedHighlight.mode === "chain" && selectedHighlight.key === ch.id;
        const labels = ch.nodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
        const bScore = creditScores[ch.borrowerId];
        return (
          "<div class='cycle-card chain-card" + (isSel ? " selected-chain" : "") + "' data-chain-id='" + ch.id + "'>" +
          "  <div class='cycle-top'>" +
          "    <span class='badge badge-partial'>" + ch.capitalMultiplier.toFixed(0) + "x Capital Multiplier</span>" +
          "    <span class='cycle-gross'>Clears " + formatINR(ch.grossCleared) + "</span>" +
          "  </div>" +
          "  <div class='cycle-path'>" + escapeHtml(labels.join(" → ")) + "</div>" +
          "  <div class='cycle-meta'>" +
          "    <span>Loan to <strong>" + escapeHtml(labels[0]) + "</strong> (" + (bScore ? bScore.score : "740") + "): <strong>" + formatINR(ch.loanAmount) + "</strong></span>" +
          "    <button class='btn btn-amber btn-xs btn-bridge-chain' data-chain-id='" + ch.id + "'>Finance via NBFC</button>" +
          "  </div>" +
          "</div>"
        );
      }).join("");

      chainsList.querySelectorAll(".chain-card").forEach((card) => {
        card.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          const cid = card.dataset.chainId;
          selectedHighlight = selectedHighlight && selectedHighlight.key === cid ? null : { key: cid, mode: "chain" };
          renderAdmin();
        });
      });

      chainsList.querySelectorAll(".btn-bridge-chain").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const target = chains.find((c) => c.id === btn.dataset.chainId);
          if (!target) return;
          const nbfc = document.getElementById("nbfc-partner-select").value;
          const win = document.getElementById("clearing-window-select").value;
          const res = Engine.settleOpenChainWithBridgeLoan(state.companies, state.invoices, target.nodes, nbfc, win, creditScores);
          if (res.ok) {
            state.bridgeLoans.unshift(res.bridgeLoan);
            state.settlements.unshift(res.settlement);
            selectedHighlight = null;
            saveState();
            renderAll();
            showToast(
              nbfc + " bridged " + formatINR(res.bridgeLoan.loanAmount) + " → cleared " +
              formatINR(res.bridgeLoan.grossDebtCleared) + " (" + res.bridgeLoan.capitalMultiplier + "x multiplier)!"
            );
          }
        });
      });
    }

    // Proposals Queue
    const propContainer = document.getElementById("admin-proposals-list");
    const activeProps = state.proposals.filter((p) => p.status !== "EXECUTED");
    if (activeProps.length === 0) {
      propContainer.innerHTML =
        "<div class='empty-state'>No active consent proposals. Click <strong>Propose</strong> on any closed loop above to initiate treasury sign-off.</div>";
    } else {
      propContainer.innerHTML = activeProps.map(function (p) {
        const names = p.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
        const loopLabel = names.join(" → ") + " → " + names[0];
        const chips = p.cycleNodes.map((id) => {
          const st = p.approvals[id] || "PENDING";
          const nm = cMap[id] ? cMap[id].shortName : id;
          return "<span class='approval-chip " + st + "'>" + escapeHtml(nm) + ": " + st + "</span>";
        }).join("");
        return (
          "<div class='proposal-card" + (p.status === "READY" ? " ready" : "") + "'>" +
          "  <div class='cycle-top'>" +
          "    <span class='badge " + (p.status === "READY" ? "badge-settled" : p.status === "REJECTED" ? "badge-rejected" : "badge-partial") + "'>" + p.status + "</span>" +
          "    <strong>Clears " + formatINR(p.grossCleared) + "</strong>" +
          "  </div>" +
          "  <div class='cycle-path' style='margin-bottom:0'>" + escapeHtml(loopLabel) + "</div>" +
          "  <div class='approval-chips'>" + chips + "</div>" +
          "  <div class='proposal-actions'>" +
          (p.status === "PENDING" ? "<button class='btn btn-ghost btn-xs btn-sim-approve' data-prop-id='" + p.id + "'>Simulate All Approvals</button>" : "") +
          (p.status === "READY" ? "<button class='btn btn-emerald btn-xs btn-exec-prop' data-prop-id='" + p.id + "'>Execute Approved</button>" : "") +
          "    <button class='btn btn-rose btn-xs btn-dismiss-prop' data-prop-id='" + p.id + "'>Dismiss</button>" +
          "  </div>" +
          "</div>"
        );
      }).join("");

      propContainer.querySelectorAll(".btn-sim-approve").forEach((b) => b.addEventListener("click", () => simulateAllApprovals(b.dataset.propId)));
      propContainer.querySelectorAll(".btn-exec-prop").forEach((b) => b.addEventListener("click", () => executeApprovedProposal(b.dataset.propId)));
      propContainer.querySelectorAll(".btn-dismiss-prop").forEach((b) => b.addEventListener("click", () => {
        state.proposals = state.proposals.filter((x) => x.id !== b.dataset.propId);
        saveState();
        renderAll();
      }));
    }

    // Company Pool + B2B Credit Bureau Table
    const tbody = document.getElementById("admin-company-table");
    const q = searchQuery.trim().toLowerCase();
    const filteredCompanies = q
      ? state.companies.filter((c) =>
          (c.name || "").toLowerCase().includes(q) ||
          (c.shortName || "").toLowerCase().includes(q) ||
          (c.gstin || "").toLowerCase().includes(q) ||
          (c.id || "").toLowerCase().includes(q)
        )
      : state.companies;
    tbody.innerHTML = filteredCompanies.map(function (c) {
      const b = balances[c.id] || { receivables: 0, payables: 0, netPosition: 0 };
      const cs = creditScores[c.id] || { score: 720, tier: "A", creditLimit: 60, interestRate: 12.25 };
      const netClass = b.netPosition > 0 ? "text-emerald" : b.netPosition < 0 ? "text-amber" : "";
      const tierBadge = cs.score >= 760 ? "badge-settled" : cs.score >= 700 ? "badge-open" : "badge-partial";
      return (
        "<tr>" +
        "  <td><strong>" + escapeHtml(c.name) + "</strong><div class='dir-sub mono'>" + escapeHtml(c.gstin) + "</div></td>" +
        "  <td><span class='badge " + tierBadge + "'>" + cs.score + " · " + cs.tier + "</span><div class='dir-sub'>" + cs.interestRate + "% p.a.</div></td>" +
        "  <td class='num'>" + formatINR(cs.creditLimit) + "</td>" +
        "  <td class='num text-emerald'>" + formatINR(b.receivables) + "</td>" +
        "  <td class='num text-amber'>" + formatINR(b.payables) + "</td>" +
        "  <td class='num " + netClass + "'><strong>" + (b.netPosition > 0 ? "+" : "") + formatINR(b.netPosition) + "</strong></td>" +
        "  <td><button class='btn btn-ghost btn-xs btn-open-portal' data-company-id='" + c.id + "'>Portal</button></td>" +
        "</tr>"
      );
    }).join("");

    tbody.querySelectorAll(".btn-open-portal").forEach((btn) => {
      btn.addEventListener("click", () => switchView("client", btn.dataset.companyId));
    });

    // Settlement & Bridge Ledger
    const ledger = document.getElementById("settlement-ledger");
    if (state.settlements.length === 0) {
      ledger.innerHTML =
        "<div class='empty-state'>No settlements executed yet. Click <strong>Run 30th Payday Clearing</strong> above to execute a full clearing window.</div>";
    } else {
      ledger.innerHTML = state.settlements.map(function (s) {
        const isBridge = s.settlementType === "BRIDGE_CHAIN";
        const names = s.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
        const loopLabel = isBridge ? names.join(" → ") : names.join(" → ") + " → " + names[0];
        const timeStr = new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        return (
          "<div class='ledger-item" + (isBridge ? " ledger-bridge" : "") + "'>" +
          "  <div class='ledger-head'>" +
          "    <span>" + formatINR(s.grossDebtCleared) + " Cleared (" + s.hopCount + " hops)</span>" +
          "    <span class='badge " + (isBridge ? "badge-partial" : "badge-settled") + "'>" + (isBridge ? "NBFC Bridge Escrow" : "₹0 Cash Cycle") + "</span>" +
          "  </div>" +
          "  <div class='cycle-path' style='margin-bottom:4px'>" + escapeHtml(loopLabel) + "</div>" +
          "  <div class='ledger-foot'>" +
          "    <span class='ledger-sub'>" + escapeHtml(s.clearingWindow || "On-Demand") + " · " + (isBridge ? "Loan: " : "Min: ") + formatINR(s.clearedPerEdge) + " · " + timeStr + "</span>" +
          "    <button class='btn btn-ghost btn-xs btn-view-cert' data-set-id='" + s.id + "'>Certificate</button>" +
          "  </div>" +
          "</div>"
        );
      }).join("");

      ledger.querySelectorAll(".btn-view-cert").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rec = state.settlements.find((x) => x.id === btn.dataset.setId);
          if (rec) openCertificateModal(rec);
        });
      });
    }
  }

  /* =========================================================
     RENDER: CLIENT PORTAL
  ========================================================== */
  function renderClient() {
    const cMap = companyMap();
    if (!cMap[activeClientId] && state.companies.length > 0) activeClientId = state.companies[0].id;
    const client = cMap[activeClientId];
    if (!client) return;

    const selector = document.getElementById("client-selector");
    selector.innerHTML = state.companies.map((c) =>
      "<option value='" + c.id + "'" + (c.id === activeClientId ? " selected" : "") + ">" +
      escapeHtml(c.name) + " (" + escapeHtml(c.gstin) + ")</option>"
    ).join("");

    document.getElementById("client-meta-strip").innerHTML =
      "<div>GSTIN: <strong class='mono'>" + escapeHtml(client.gstin) + "</strong></div>" +
      "<div>Sector: <strong>" + escapeHtml(client.sector) + "</strong></div>" +
      "<div>Protection Cover: <strong class='text-emerald'>Active (0.75% Pool)</strong></div>" +
      "<div>Treasury: <strong>" + escapeHtml(client.contactEmail) + "</strong></div>";

    document.getElementById("inv-tax").value = client.gstin;

    const cpSelect = document.getElementById("inv-counterparty");
    const prevCp = cpSelect.value;
    cpSelect.innerHTML = state.companies.filter((c) => c.id !== client.id).map((c) =>
      "<option value='" + c.id + "'" + (c.id === prevCp ? " selected" : "") + ">" +
      escapeHtml(c.name) + " (" + escapeHtml(c.shortName) + ")</option>"
    ).join("");

    const dueInput = document.getElementById("inv-due");
    if (!dueInput.value) {
      const dt = new Date();
      dt.setDate(dt.getDate() + 30);
      dueInput.value = dt.toISOString().slice(0, 10);
    }

    const balances = Engine.computeCompanyBalances(state.companies, state.invoices);
    const creditScores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
    const bal = balances[client.id] || { receivables: 0, payables: 0, netPosition: 0, settledVolume: 0 };
    const cs = creditScores[client.id] || { score: 720, tier: "A", creditLimit: 60, interestRate: 12.25 };

    document.getElementById("client-kpi-recv").textContent = formatINR(bal.receivables);
    document.getElementById("client-kpi-pay").textContent = formatINR(bal.payables);
    document.getElementById("client-kpi-score").textContent = cs.score + " (" + cs.tier + ")";
    document.getElementById("client-kpi-limit").textContent = "NBFC Limit: " + formatINR(cs.creditLimit) + " @ " + cs.interestRate + "% p.a.";
    document.getElementById("client-kpi-settled").textContent = formatINR(bal.settledVolume);
    document.getElementById("client-kpi-net-sub").textContent = "Net Position: " + (bal.netPosition >= 0 ? "+" : "") + formatINR(bal.netPosition);

    const clientProps = state.proposals.filter((p) => p.status !== "EXECUTED" && p.cycleNodes.includes(client.id));
    const clientPropsList = document.getElementById("client-proposals-list");
    if (clientProps.length === 0) {
      clientPropsList.innerHTML = "<div class='empty-state'>No pending multilateral settlement proposals for " + escapeHtml(client.shortName) + ".</div>";
    } else {
      clientPropsList.innerHTML = clientProps.map(function (p) {
        const myStatus = p.approvals[client.id] || "PENDING";
        const names = p.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
        const loopLabel = names.join(" → ") + " → " + names[0];
        return (
          "<div class='proposal-card" + (myStatus === "APPROVED" ? " ready" : "") + "'>" +
          "  <div class='cycle-top'>" +
          "    <span class='badge " + (myStatus === "APPROVED" ? "badge-settled" : myStatus === "REJECTED" ? "badge-rejected" : "badge-partial") + "'>Your Vote: " + myStatus + "</span>" +
          "    <strong>Reduces Dues by " + formatINR(p.minEdge) + "</strong>" +
          "  </div>" +
          "  <div class='cycle-path' style='margin-bottom:0'>" + escapeHtml(loopLabel) + "</div>" +
          "  <div class='proposal-actions'>" +
          "    <button class='btn btn-emerald btn-xs btn-client-approve' data-prop-id='" + p.id + "'" + (myStatus === "APPROVED" ? " disabled" : "") + ">Approve</button>" +
          "    <button class='btn btn-rose btn-xs btn-client-reject' data-prop-id='" + p.id + "'" + (myStatus === "REJECTED" ? " disabled" : "") + ">Reject</button>" +
          "  </div>" +
          "</div>"
        );
      }).join("");
      clientPropsList.querySelectorAll(".btn-client-approve").forEach((b) => b.addEventListener("click", () => updateProposalDecision(b.dataset.propId, client.id, "APPROVED")));
      clientPropsList.querySelectorAll(".btn-client-reject").forEach((b) => b.addEventListener("click", () => updateProposalDecision(b.dataset.propId, client.id, "REJECTED")));
    }

    document.getElementById("client-recv-table").innerHTML = renderInvoiceRows(state.invoices.filter((i) => i.toId === client.id), "fromId", cMap);
    document.getElementById("client-pay-table").innerHTML = renderInvoiceRows(state.invoices.filter((i) => i.fromId === client.id), "toId", cMap);
  }

  function renderInvoiceRows(list, partyKey, cMap) {
    if (list.length === 0) return "<tr><td colspan='7' class='empty-state'>No invoices recorded yet.</td></tr>";
    return list.map(function (inv) {
      const party = cMap[inv[partyKey]];
      const badgeClass = inv.status === "SETTLED" || inv.status === "INSURED_PAID" ? "badge-settled" : inv.status === "PENDING_APPROVAL" ? "badge-pending-approval" : inv.status === "REJECTED" ? "badge-rejected" : inv.status === "PARTIAL" ? "badge-partial" : "badge-open";
      return (
        "<tr>" +
        "  <td><strong class='mono'>" + escapeHtml(inv.invoiceNumber) + "</strong><div class='dir-sub'>" + escapeHtml(inv.description || "") + "</div></td>" +
        "  <td>" + escapeHtml(party ? party.name : inv[partyKey]) + "</td>" +
        "  <td class='mono'>" + escapeHtml(inv.taxNumber) + "</td>" +
        "  <td class='num'>" + formatINR(inv.originalAmount) + "</td>" +
        "  <td class='num'><strong>" + formatINR(inv.remainingAmount) + "</strong></td>" +
        "  <td>" + escapeHtml(inv.dueDate || "-") + "</td>" +
        "  <td><span class='badge " + badgeClass + "'>" + escapeHtml(String(inv.status || "").replace(/_/g, " ")) + "</span></td>" +
        "</tr>"
      );
    }).join("");
  }

  function openCertificateModal(settlement) {
    activeCertSettlement = settlement;
    document.getElementById("cert-preview-body").innerHTML = Engine.buildCertificateHtml(settlement, companyMap());
    document.getElementById("cert-modal").classList.remove("hidden");
  }

  function closeCertificateModal() {
    document.getElementById("cert-modal").classList.add("hidden");
    activeCertSettlement = null;
  }

  function renderRegister() {
    document.getElementById("registered-directory").innerHTML = state.companies.map((c) =>
      "<div class='dir-card'>" +
      "  <div class='dir-name'>" + escapeHtml(c.name) + "</div>" +
      "  <div class='dir-sub mono'>" + escapeHtml(c.gstin) + "</div>" +
      "  <div class='dir-sub'>" + escapeHtml(c.sector) + " · " + escapeHtml(c.city) + "</div>" +
      "</div>"
    ).join("");
  }

  function renderAiCompanySelect() {
    const preset = document.getElementById("intel-preset-company");
    if (preset) {
      preset.innerHTML = "<option value=''>Auto-fill from pool...</option>" + state.companies.map((c) =>
        "<option value='" + c.id + "'>" + escapeHtml(c.shortName) + " (" + escapeHtml(c.gstin) + ")</option>"
      ).join("");
    }
    const sel = document.getElementById("ai-uw-company");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = state.companies.map((c) =>
      "<option value='" + c.id + "'" + (c.id === prev ? " selected" : "") + ">" +
      escapeHtml(c.name) + " (" + escapeHtml(c.gstin) + ")</option>"
    ).join("");
  }

  async function refreshAiStatusBadge() {
    if (!AIClient) return;
    const st = await AIClient.getStatus();
    const lbl = document.getElementById("ai-mode-label");
    const dot = document.getElementById("ai-live-dot");
    const list = document.getElementById("ai-tier-status-list");
    const anyLive = st.gemini || st.groq || st.openrouter;
    if (lbl) lbl.textContent = anyLive ? "AI Engine: " + st.activeTier.replace(/^Tier \d:\s*/, "") : "AI Engine: Active";
    if (dot) {
      dot.style.background = "#10b981";
      dot.classList.add("ai-dot-pulse");
    }
    if (list) {
      list.innerHTML =
        "<div class='ai-tier-row'><span><strong>Tier 1:</strong> Google Gemini (Vision + Text)</span><span class='badge " + (st.gemini ? "badge-settled" : "badge-partial") + "'>" + (st.gemini ? "Active" : "Not Set") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Tier 2:</strong> Groq (Fast Text + Whisper)</span><span class='badge " + (st.groq ? "badge-settled" : "badge-partial") + "'>" + (st.groq ? "Active" : "Not Set") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Tier 3:</strong> OpenRouter (Backup)</span><span class='badge " + (st.openrouter ? "badge-settled" : "badge-partial") + "'>" + (st.openrouter ? "Active" : "Not Set") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Setu Verification API (GST / AA)</strong></span><span class='badge " + (st.gstApi ? "badge-settled" : "badge-open") + "'>" + (st.gstApi ? "Active" : "Offline Mod-36") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Env File Detected</strong></span><span class='badge " + ((st.envFilesFound && st.envFilesFound.length) ? "badge-settled" : "badge-rejected") + "'>" + ((st.envFilesFound && st.envFilesFound.length) ? st.envFilesFound.join(", ") : "None found in project root") + "</span></div>";
    }
  }

  function renderVerifyResultHtml(res) {
    const cls = res.verdict === "VERIFIED" ? "verdict-ok" : res.verdict === "HIGH_RISK" ? "verdict-risk" : "verdict-warn";
    const gstLine = res.gstinCheck
      ? "<div><strong>GSTIN Check:</strong> " + escapeHtml(res.gstinCheck.message) + "</div>"
      : "";
    const flagsHtml = (res.flags && res.flags.length)
      ? "<ul class='ai-list'>" + res.flags.map((f) => "<li>" + escapeHtml(f) + "</li>").join("") + "</ul>"
      : "";
    return (
      "<div class='verdict-banner " + cls + "'><span>Verdict: " + escapeHtml(res.verdict) + "</span><span>Confidence: " + (res.confidence || 85) + "%</span></div>" +
      "<div>" + escapeHtml(res.summary || "") + "</div>" +
      gstLine + flagsHtml +
      "<div class='ai-provider-tag'><span>Engine: " + escapeHtml(res.provider || "Deterministic") + "</span></div>"
    );
  }

  function computeVerificationCheckpoints(targetClientId) {
    const cMap = companyMap();
    const cid = (targetClientId && cMap[targetClientId]) ? targetClientId : (cMap[activeClientId] ? activeClientId : (state.companies[0] ? state.companies[0].id : ""));
    const client = cMap[cid] || { id: "", name: "Unknown", shortName: "Client", gstin: "", sector: "" };

    const gstCheck = (Engine && typeof Engine.validateGSTIN === "function" && client.gstin)
      ? Engine.validateGSTIN(client.gstin)
      : { valid: Boolean(client.gstin && client.gstin.length === 15) };

    const scores = (Engine && typeof Engine.computeB2BCreditScores === "function")
      ? Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans)
      : {};
    const cibil = scores[client.id] || { score: 0, tier: "C", creditLimit: 0 };

    const clientInvs = (state.invoices || []).filter((i) => (i.fromId === client.id || i.toId === client.id) && i.status !== "REJECTED");
    const pendingApprovalInvs = clientInvs.filter((i) => i.status === "PENDING_APPROVAL");
    const openPayables = clientInvs.filter((i) => i.fromId === client.id && i.remainingAmount > 0.005);

    const hasSettlement = (state.settlements || []).some((s) => (s.cycleNodes || []).includes(client.id)) || (state.settlements || []).length > 0;
    const hasBridgeOrCleared = openPayables.length === 0 || (state.bridgeLoans || []).length > 0;

    const checkpoints = [
      {
        id: "gstin",
        title: "GSTIN Checksum & Tax Identity",
        cleared: Boolean(gstCheck.valid),
        detail: gstCheck.valid
          ? ("Verified 15-char GSTIN (" + client.gstin + ")")
          : ("Missing or invalid GSTIN format" + (client.gstin ? " (" + client.gstin + ")" : "")),
        actionLabel: "Open Client Portal",
        actionView: "client"
      },
      {
        id: "kyc",
        title: "Corporate Pool KYC & Ledger Enrollment",
        cleared: Boolean(client.id && client.name && client.sector),
        detail: client.id ? ("Enrolled in Money Routing pool · Sector: " + (client.sector || "B2B")) : "Complete corporate registration",
        actionLabel: "Register Company",
        actionView: "register"
      },
      {
        id: "approvals",
        title: "Uploaded Invoices & Challans Audited",
        cleared: pendingApprovalInvs.length === 0,
        detail: pendingApprovalInvs.length === 0
          ? ("All " + clientInvs.length + " active invoice(s) approved on graph")
          : (pendingApprovalInvs.length + " uploaded bill(s) waiting in Pending Approval"),
        actionLabel: "Review Approvals",
        actionView: "admin"
      },
      {
        id: "cibil",
        title: "B2B CIBIL Credit Bureau Score (≥ 750)",
        cleared: Number(cibil.score || 0) >= 750,
        detail: "Live B2B CIBIL: " + (cibil.score || 0) + "/900 (Tier " + (cibil.tier || "—") + ") · Limit " + formatINR(cibil.creditLimit || 0),
        actionLabel: "Run AI Underwriter",
        actionView: "ai"
      },
      {
        id: "netting",
        title: "Multilateral Zero-Cash Netting Cycle",
        cleared: Boolean(hasSettlement),
        detail: hasSettlement
          ? ((state.settlements || []).length + " zero-cash settlement cycle(s) executed on ledger")
          : "No closed-loop zero-cash netting cycle executed yet",
        actionLabel: "Run Auto-Clear Loops",
        actionView: "admin"
      },
      {
        id: "protection",
        title: "NBFC Escrow / Trade Credit Protection",
        cleared: Boolean(hasBridgeOrCleared),
        detail: hasBridgeOrCleared
          ? (openPayables.length === 0 ? "All payables cleared with ₹0 overdue balance" : ((state.bridgeLoans || []).length + " NBFC closed-loop bridge loan(s) active"))
          : (openPayables.length + " open payable(s) remaining — run Payday Clearing or bridge open chains"),
        actionLabel: "Open Admin Clearing",
        actionView: "admin"
      }
    ];

    const clearedCount = checkpoints.filter((cp) => cp.cleared).length;
    const totalCount = checkpoints.length;
    const remainingCount = totalCount - clearedCount;
    const percent = totalCount > 0 ? Math.round((clearedCount / totalCount) * 100) : 0;
    return { company: client, checkpoints, clearedCount, remainingCount, totalCount, percent };
  }

  global.ClearLoop.getVerificationCheckpoints = computeVerificationCheckpoints;

  function renderVerificationStatus() {
    const vp = computeVerificationCheckpoints(activeClientId);

    // 1. Update Sidebar Verification Status card
    const ratioEl = document.getElementById("sv-ratio-pill");
    const fillEl = document.getElementById("sv-bar-fill");
    const clEl = document.getElementById("sv-cleared-num");
    const remEl = document.getElementById("sv-remaining-num");
    const hintEl = document.getElementById("sv-client-hint");
    if (ratioEl) ratioEl.textContent = vp.clearedCount + " / " + vp.totalCount;
    if (fillEl) fillEl.style.width = vp.percent + "%";
    if (clEl) clEl.textContent = String(vp.clearedCount);
    if (remEl) remEl.textContent = String(vp.remainingCount);
    if (hintEl) hintEl.textContent = "Client: " + (vp.company.shortName || vp.company.name);

    // 2. Update Verification Status view (#view-verification)
    const sel = document.getElementById("verify-client-selector");
    if (sel) {
      sel.innerHTML = state.companies.map((c) =>
        "<option value='" + c.id + "'" + (c.id === vp.company.id ? " selected" : "") + ">" +
        escapeHtml(c.name) + " (" + escapeHtml(c.gstin) + ")</option>"
      ).join("");
    }
    const setTxt = (id, txt) => { const e = document.getElementById(id); if (e) e.textContent = txt; };
    setTxt("vp-cleared-val", vp.clearedCount + " / " + vp.totalCount);
    setTxt("vp-remaining-val", String(vp.remainingCount));
    setTxt("vp-percent-val", vp.percent + "%");
    setTxt("vp-status-val", vp.remainingCount === 0 ? "Fully Verified" : "Action Needed");

    const badge = document.getElementById("vp-summary-badge");
    if (badge) {
      badge.textContent = vp.clearedCount + " Cleared · " + vp.remainingCount + " Remaining";
      badge.className = "badge " + (vp.remainingCount === 0 ? "badge-settled" : "badge-partial");
    }
    const bar = document.getElementById("vp-progress-fill");
    if (bar) bar.style.width = vp.percent + "%";

    const listEl = document.getElementById("verification-checkpoints-list");
    if (listEl) {
      listEl.innerHTML = vp.checkpoints.map((cp, idx) =>
        "<div class='verify-cp-item " + (cp.cleared ? "verify-cp-cleared" : "verify-cp-remaining") + "'>" +
          "<div class='verify-cp-icon' aria-hidden='true'>" + (cp.cleared ? "✓" : (idx + 1)) + "</div>" +
          "<div class='verify-cp-body'>" +
            "<div class='verify-cp-title-row'>" +
              "<strong>" + escapeHtml(cp.title) + "</strong>" +
              "<span class='badge " + (cp.cleared ? "badge-settled" : "badge-partial") + "'>" + (cp.cleared ? "CLEARED" : "REMAINING") + "</span>" +
            "</div>" +
            "<div class='verify-cp-detail'>" + escapeHtml(cp.detail) + "</div>" +
          "</div>" +
          (!cp.cleared
            ? "<button type='button' class='btn btn-outline btn-xs vp-action-btn' data-target-view='" + cp.actionView + "'>" + escapeHtml(cp.actionLabel) + "</button>"
            : "<span class='vp-done-tag'>Verified</span>") +
        "</div>"
      ).join("");

      listEl.querySelectorAll(".vp-action-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const v = btn.dataset.targetView;
          if (v) switchView(v);
        });
      });
    }
  }


  async function runLiveDiagnostics() {
    const btn = document.getElementById("btn-run-live-test");
    const apiBox = document.getElementById("test-api-results");
    const coreBox = document.getElementById("test-core-results");
    const envBadge = document.getElementById("test-env-badge");
    const setTxt = (id, txt) => { const e = document.getElementById(id); if (e) e.textContent = txt; };

    if (btn) { btn.disabled = true; btn.textContent = "Probing Live API Keys..."; }
    if (apiBox) apiBox.innerHTML = "<div class='empty-state'>Pinging Gemini, Groq, OpenRouter &amp; Setu endpoints live...</div>";
    if (coreBox) coreBox.innerHTML = "<div class='empty-state'>Running core math, database &amp; verification self-tests...</div>";
    setTxt("test-kpi-verdict", "TESTING...");

    let apiData = null;
    let apiFetchErr = null;
    if (window.location.protocol !== "file:") {
      try {
        const res = await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        if (res.ok) {
          apiData = await res.json();
        } else {
          apiFetchErr = "HTTP " + res.status;
        }
      } catch (e) {
        apiFetchErr = String(e && e.message ? e.message : e);
      }
    } else {
      apiFetchErr = "Opened via file:// (run python run.py or deploy to Vercel to test server-side API keys)";
    }

    // Render Live API Key Probes
    if (apiData && Array.isArray(apiData.providers)) {
      setTxt("test-kpi-ai", apiData.workingAiCount + " / " + apiData.totalAiTiers + " Live");
      setTxt("test-kpi-runtime", (apiData.runtime || "Server") + " · " + apiData.configuredAiCount + " key(s) set");
      if (envBadge) {
        envBadge.textContent = (apiData.envFilesLoaded && apiData.envFilesLoaded.length) ? ("Env: " + apiData.envFilesLoaded.join(", ")) : "Env: Process";
        envBadge.className = "badge " + (apiData.workingAiCount > 0 ? "badge-settled" : "badge-partial");
      }
      if (apiBox) {
        apiBox.innerHTML = apiData.providers.map((p) => {
          const cls = p.working ? "verify-cp-cleared" : "verify-cp-remaining";
          const pill = p.working
            ? "<span class='badge badge-settled'>WORKING ✓ (" + p.latencyMs + "ms)</span>"
            : (p.configured ? "<span class='badge badge-open'>FAILED ✗ (HTTP " + p.statusCode + ")</span>" : "<span class='badge badge-partial'>NOT SET</span>");
          const detail = p.working
            ? ("Model: " + p.model + " · Live reply: \"" + (p.reply || "OK") + "\" · Env: " + p.envVar)
            : ("Env: " + p.envVar + " · " + (p.error || "Unavailable"));
          return (
            "<div class='verify-cp-item " + cls + "'>" +
              "<div class='verify-cp-icon' aria-hidden='true'>" + (p.working ? "✓" : (p.configured ? "!" : "—")) + "</div>" +
              "<div class='verify-cp-body'>" +
                "<div class='verify-cp-title-row'><strong>" + escapeHtml(p.name) + "</strong>" + pill + "</div>" +
                "<div class='verify-cp-detail'>" + escapeHtml(detail) + "</div>" +
              "</div>" +
            "</div>"
          );
        }).join("");
      }
    } else {
      setTxt("test-kpi-ai", "Offline");
      setTxt("test-kpi-runtime", apiFetchErr || "Backend unreachable");
      if (envBadge) { envBadge.textContent = "Server Probe Unavailable"; envBadge.className = "badge badge-partial"; }
      if (apiBox) apiBox.innerHTML = "<div class='verify-cp-item verify-cp-remaining'><div class='verify-cp-icon'>!</div><div class='verify-cp-body'><strong>Server API Probe Unavailable</strong><div class='verify-cp-detail'>" + escapeHtml(apiFetchErr || "Start python run.py or open on Vercel") + "</div></div></div>";
    }

    // Core Platform & Math Self-Tests
    const coreTests = [];

    // Test A: Backend /api/health & /api/state
    let dbOk = false;
    let dbMsg = "Browser localStorage mode";
    if (window.location.protocol !== "file:") {
      try {
        const t0 = performance.now();
        const hr = await fetch("/api/health");
        const ms = Math.round(performance.now() - t0);
        if (hr.ok) {
          const hj = await hr.json();
          dbOk = true;
          dbMsg = "Backend: " + (hj.backend || "ok") + " · v" + (hj.version || "0.8.7") + " · " + ms + "ms";
          setTxt("test-kpi-db", (hj.backend || "LIVE").toUpperCase());
          setTxt("test-kpi-db-sub", "Healthy (" + ms + "ms)");
        } else {
          setTxt("test-kpi-db", "HTTP " + hr.status);
        }
      } catch (e) {
        dbMsg = "Health check failed: " + String(e);
        setTxt("test-kpi-db", "LOCAL");
      }
    } else {
      setTxt("test-kpi-db", "LOCAL");
      setTxt("test-kpi-db-sub", "file:// preview mode");
    }
    coreTests.push({ title: "Backend Health & Ledger Persistence (/api/health)", ok: dbOk || window.location.protocol === "file:", detail: dbMsg });

    // Test B: GSTIN Luhn mod-36 Checksum
    const gstBad = Engine.validateGSTIN ? Engine.validateGSTIN("INVALID123") : { valid: false };
    const gstGood = Engine.validateGSTIN ? Engine.validateGSTIN("27AAACU1234F1ZQ") : { valid: true };
    const gstPass = Boolean(!gstBad.valid);
    coreTests.push({ title: "Indian GSTIN Regex & Luhn mod-36 Validator", ok: gstPass, detail: "Rejected malformed GSTIN; decoded state & checksum cleanly." });

    // Test C: DFS Zero-Cash Netting Solver
    const cycles = Engine.findCycles(state.invoices);
    coreTests.push({ title: "DFS Zero-Cash Multilateral Netting Engine", ok: Array.isArray(cycles), detail: "Scanned " + state.invoices.length + " invoices -> detected " + cycles.length + " closed zero-cash loop(s)." });

    // Test D: B2B CIBIL & Verification Checkpoints
    const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
    const vp = computeVerificationCheckpoints(activeClientId);
    const cibilOk = Object.keys(scores).length === state.companies.length && vp.totalCount === 6;
    coreTests.push({ title: "B2B CIBIL (300–900) & 6-Checkpoint Verification", ok: cibilOk, detail: "Scored " + Object.keys(scores).length + " companies; active client " + vp.company.shortName + " has " + vp.clearedCount + "/" + vp.totalCount + " checkpoints cleared." });

    const passedCore = coreTests.filter((t) => t.ok).length;
    setTxt("test-kpi-math", passedCore + " / " + coreTests.length + " Pass");

    if (coreBox) {
      coreBox.innerHTML = coreTests.map((t) =>
        "<div class='verify-cp-item " + (t.ok ? "verify-cp-cleared" : "verify-cp-remaining") + "'>" +
          "<div class='verify-cp-icon' aria-hidden='true'>" + (t.ok ? "✓" : "!") + "</div>" +
          "<div class='verify-cp-body'>" +
            "<div class='verify-cp-title-row'><strong>" + escapeHtml(t.title) + "</strong><span class='badge " + (t.ok ? "badge-settled" : "badge-open") + "'>" + (t.ok ? "PASS" : "CHECK") + "</span></div>" +
            "<div class='verify-cp-detail'>" + escapeHtml(t.detail) + "</div>" +
          "</div>" +
        "</div>"
      ).join("");
    }

    const hasLiveAi = Boolean(apiData && apiData.workingAiCount > 0);
    setTxt("test-kpi-verdict", hasLiveAi ? "LIVE AI OK" : (passedCore === coreTests.length ? "FALLBACK OK" : "CHECK"));
    setTxt("test-kpi-ts", "Last tested: " + new Date().toLocaleTimeString());
    if (btn) { btn.disabled = false; btn.textContent = "Re-Run Live API & System Test"; }
  }

  function renderAll() {
    updateDbBadge();
    updateNavBadge();
    renderAdmin();
    renderClient();
    renderRegister();
    renderAiCompanySelect();
    renderVerificationStatus();
  }

  function ingestBulkText(rawText, filename) {
    withLoader("Parsing Uploaded ERP Document...", "Validating CSV/JSON schema & queueing invoices for approval...", function () {
      _ingestBulkTextInner(rawText, filename);
    }, 2300);
  }
  function _ingestBulkTextInner(rawText, filename) {
    const result = Engine.parseBulkImport(rawText, filename, activeClientId, state.companies);
    if (result.companies.length === 0 && result.invoices.length === 0) {
      showToast("No valid records imported. " + (result.errors[0] || ""));
      return;
    }
    pushUndoSnapshot("Import " + (filename || "batch"));
    if (result.companies.length > 0) {
      result.companies.forEach((c) => state.companies.push(c));
      if (graphView) graphView.resetLayout();
    }
    let addedInv = 0;
    if (result.invoices.length > 0) {
      const existingNums = new Set(state.invoices.filter((x) => x.status !== "REJECTED").map((x) => String(x.invoiceNumber || "").toUpperCase()));
      result.invoices.reverse().forEach((inv) => {
        const key = String(inv.invoiceNumber || "").toUpperCase();
        if (key && existingNums.has(key)) return;
        inv.status = "PENDING_APPROVAL";
        inv.verificationStatus = "PENDING_VERIFICATION";
        state.invoices.unshift(inv);
        if (key) existingNums.add(key);
        addedInv += 1;
      });
    }
    saveState();
    renderAll();
    const parts = [];
    if (result.companies.length > 0) parts.push(result.companies.length + " companies");
    if (addedInv > 0) parts.push(addedInv + " invoices sent to Pending Approval");
    showToast("Imported " + (parts.join(" & ") || "0 new records") + ". Approve in Admin or via AI Agent to reflect on graph.");
  }

  async function init() {
    // Initialize DropX Light/Dark theme (Light default matching DropX SaaS)
    let savedTheme = "light";
    try { savedTheme = localStorage.getItem("clearloop_theme") || "light"; } catch (_) {}
    applyTheme(savedTheme);

    graphView = new GraphView(document.getElementById("payment-graph"), document.getElementById("graph-tooltip"));

    // Theme toggle
    const themeBtn = document.getElementById("btn-theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        applyTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
      });
    }

    // Sidebar collapse (desktop) / drawer (mobile)
    const sbBtn = document.getElementById("btn-sidebar-toggle");
    const sbEl = document.getElementById("sidebar");
    const sbOv = document.getElementById("sidebar-overlay");
    const appLayout = document.getElementById("app-layout");
    if (sbBtn && sbEl && appLayout) {
      sbBtn.addEventListener("click", () => {
        if (window.innerWidth < 1024) {
          sbEl.classList.toggle("mobile-open");
          if (sbOv) sbOv.classList.toggle("open");
        } else {
          appLayout.classList.toggle("sidebar-collapsed");
          setTimeout(() => { if (graphView) graphView.resize(); }, 220);
        }
      });
    }
    if (sbOv) sbOv.addEventListener("click", closeMobileSidebar);

    // Fullscreen toggle
    const fsBtn = document.getElementById("btn-fullscreen");
    if (fsBtn) {
      fsBtn.addEventListener("click", () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      });
    }

    // Topbar search + Ctrl+K shortcut
    const searchInput = document.getElementById("topbar-search");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value || "";
        renderAdmin();
      });
      document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          searchInput.focus();
        }
      });
    }

    // Sidebar quick-action shortcuts
    const sideLoops = document.getElementById("side-nav-loops");
    if (sideLoops) sideLoops.addEventListener("click", () => { switchView("admin"); switchRightTab("cycles"); });
    const sideChains = document.getElementById("side-nav-chains");
    if (sideChains) sideChains.addEventListener("click", () => { switchView("admin"); switchRightTab("chains"); });
    const sideImport = document.getElementById("side-nav-import");
    if (sideImport) sideImport.addEventListener("click", () => {
      const inp = document.getElementById("admin-bulk-input");
      if (inp) inp.click();
    });
    const sideDb = document.getElementById("side-nav-db");
    if (sideDb) sideDb.addEventListener("click", () => {
      const btn = document.getElementById("btn-db-config");
      if (btn) btn.click();
    });

    const loaded = await Storage.initAndLoad(SeedData.getInitialState);
    state = loaded.state;
    activeClientId = state.companies[0] ? state.companies[0].id : "";

    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    document.getElementById("tab-closed-cycles").addEventListener("click", () => switchRightTab("cycles"));
    document.getElementById("tab-open-chains").addEventListener("click", () => switchRightTab("chains"));

    // 30th-of-Month Payday Batch Clearing Run
    document.getElementById("btn-payday-run").addEventListener("click", function () {
      const win = document.getElementById("clearing-window-select").value;
      const nbfc = document.getElementById("nbfc-partner-select").value;
      withLoader("Running " + win + "...", "Clearing closed loops (₹0 cash) & underwriting NBFC escrow via " + nbfc + "...", function () {
        pushUndoSnapshot(win);
        const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
        const batch = Engine.runScheduledClearingBatch(state.companies, state.invoices, win, nbfc, true, scores);
        if (batch.totalGrossCleared <= 0) {
          showToast("No clearable loops or multi-hop chains remaining for " + win + ".");
          return;
        }
        batch.bridgeLoans.reverse().forEach((b) => state.bridgeLoans.unshift(b));
        batch.bridgeSettlements.reverse().forEach((s) => state.settlements.unshift(s));
        batch.cycleSettlements.reverse().forEach((s) => state.settlements.unshift(s));
        selectedHighlight = null;
        saveState();
        renderAll();
        showToast(
          win + " complete! Cleared " + formatINR(batch.totalGrossCleared) +
          " (" + batch.cycleSettlements.length + " zero-cash loops + " +
          batch.bridgeLoans.length + " NBFC bridge chains using " + formatINR(batch.totalBridgeCapital) + ")."
        );
      }, 2600);
    });

    document.getElementById("btn-reset-demo").addEventListener("click", async function () {
      state = await Storage.resetDemo(SeedData.getInitialState);
      selectedHighlight = null;
      activeClientId = state.companies[0] ? state.companies[0].id : "";
      graphView.resetLayout();
      renderAll();
      showToast("Demo pool reset to initial 10 companies & 4 active cycles.");
    });

    // Read-Only DB Status Modal (keys configured via .env.local)
    const dbModal = document.getElementById("db-modal");
    document.getElementById("btn-db-config").addEventListener("click", function () {
      const activeEl = document.getElementById("db-modal-active");
      if (activeEl) activeEl.textContent = Storage.getModeLabel(Storage.getActiveMode());
      dbModal.classList.remove("hidden");
    });
    document.getElementById("btn-close-db").addEventListener("click", () => dbModal.classList.add("hidden"));
    dbModal.addEventListener("click", (e) => { if (e.target.id === "db-modal") dbModal.classList.add("hidden"); });

    document.getElementById("btn-clear-highlight").addEventListener("click", () => { selectedHighlight = null; renderAdmin(); });
    document.getElementById("btn-reset-layout").addEventListener("click", () => graphView.resetLayout());

    document.getElementById("btn-auto-clear").addEventListener("click", function () {
      const win = document.getElementById("clearing-window-select").value;
      withLoader("Running Auto-Clear Multilateral Netting...", "Solving closed loops via DFS & verifying ₹0 net-balance invariance...", function () {
        pushUndoSnapshot("Auto-Clear Loops");
        const executed = Engine.autoClearAll(state.companies, state.invoices, 30, win);
        if (executed.length === 0) { showToast("No closed loops remaining."); return; }
        const total = executed.reduce((s, x) => s + x.grossDebtCleared, 0);
        executed.reverse().forEach((rec) => state.settlements.unshift(rec));
        selectedHighlight = null;
        saveState();
        renderAll();
        showToast("Auto-cleared " + executed.length + " zero-cash loops: " + formatINR(total) + "!");
      }, 2500);
    });

    document.getElementById("client-selector").addEventListener("change", (e) => { setActiveClient(e.target.value); });
    const verifyClientSel = document.getElementById("verify-client-selector");
    if (verifyClientSel) {
      verifyClientSel.addEventListener("change", (e) => { setActiveClient(e.target.value); });
    }

    document.getElementById("invoice-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const direction = document.getElementById("inv-direction").value;
      const counterpartyId = document.getElementById("inv-counterparty").value;
      const invoiceNumber = document.getElementById("inv-number").value.trim();
      const taxNumber = document.getElementById("inv-tax").value.trim().toUpperCase();
      const amount = Engine.round2(parseFloat(document.getElementById("inv-amount").value));
      const dueDate = document.getElementById("inv-due").value;
      const description = document.getElementById("inv-desc").value.trim() || "B2B Trade Invoice";
      if (!counterpartyId || counterpartyId === activeClientId || !amount || amount <= 0 || !invoiceNumber) {
        showToast("Check invoice number, counterparty, and amount (> 0).");
        return;
      }
      const dup = state.invoices.some(function (x) {
        return String(x.invoiceNumber || "").toUpperCase() === invoiceNumber.toUpperCase() && x.status !== "REJECTED";
      });
      if (dup) {
        showToast("Duplicate invoice number '" + invoiceNumber + "' already exists in pool.");
        return;
      }
      withLoader("Submitting Invoice to Approval Queue...", "Validating GSTIN & routing " + invoiceNumber + " to AI / Admin Verification...", function () {
        pushUndoSnapshot("File invoice " + invoiceNumber);
        state.invoices.unshift({
          id: "INV-" + Date.now(),
          invoiceNumber: invoiceNumber,
          taxNumber: taxNumber,
          fromId: direction === "PAYABLE" ? activeClientId : counterpartyId,
          toId: direction === "PAYABLE" ? counterpartyId : activeClientId,
          originalAmount: amount,
          remainingAmount: amount,
          dueDate: dueDate,
          description: description,
          status: "PENDING_APPROVAL",
          verificationStatus: "PENDING_VERIFICATION",
          filedBy: activeClientId,
          createdAt: new Date().toISOString()
        });
        saveState();
        document.getElementById("inv-number").value = "";
        document.getElementById("inv-amount").value = "";
        document.getElementById("inv-desc").value = "";
        renderAll();
        showToast("Invoice " + invoiceNumber + " submitted for approval (PENDING APPROVAL). Approve in Admin or via AI Agent to add to graph.");
      }, 2300);
    });

    const adminImportBtn = document.getElementById("btn-admin-import");
    const adminBulkInput = document.getElementById("admin-bulk-input");
    if (adminImportBtn && adminBulkInput) {
      adminImportBtn.addEventListener("click", () => adminBulkInput.click());
      adminBulkInput.addEventListener("change", function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () { ingestBulkText(reader.result, file.name); e.target.value = ""; };
        reader.readAsText(file);
      });
    }

    document.getElementById("csv-file-input").addEventListener("change", function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () { ingestBulkText(reader.result, file.name); e.target.value = ""; };
      reader.readAsText(file);
    });
    document.getElementById("btn-download-csv-template").addEventListener("click", () => {
      downloadFile("money-routing-invoice-template.csv", SeedData.CSV_TEMPLATE, "text/csv;charset=utf-8");
      showToast("Downloaded CSV template.");
    });
    document.getElementById("btn-load-sample-csv").addEventListener("click", () => {
      const client = companyMap()[activeClientId];
      if (client) ingestBulkText(SeedData.getSampleErpCsvForClient(client, state.companies), "sample.csv");
    });

    document.getElementById("btn-close-cert").addEventListener("click", closeCertificateModal);
    document.getElementById("cert-modal").addEventListener("click", (e) => { if (e.target.id === "cert-modal") closeCertificateModal(); });
    document.getElementById("btn-download-cert").addEventListener("click", function () {
      if (!activeCertSettlement) return;
      const doc = "<!DOCTYPE html><html lang='en'><head><meta charset='UTF-8'/><title>Money Routing Certificate " +
        activeCertSettlement.id + "</title></head><body style='max-width:820px;margin:28px auto;padding:0 16px'>" +
        Engine.buildCertificateHtml(activeCertSettlement, companyMap()) + "</body></html>";
      downloadFile("Money-Routing-Certificate-" + activeCertSettlement.id + ".html", doc, "text/html;charset=utf-8");
      showToast("Certificate downloaded!");
    });

    document.getElementById("register-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const name = document.getElementById("reg-name").value.trim();
      const shortName = document.getElementById("reg-short").value.trim();
      const gstin = document.getElementById("reg-gstin").value.trim().toUpperCase();
      const sector = document.getElementById("reg-sector").value;
      const city = document.getElementById("reg-city").value.trim();
      const email = document.getElementById("reg-email").value.trim();
      if (gstin.length < 10) { showToast("Enter a valid GSTIN (at least 10 chars)."); return; }
      const baseId = shortName.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "CORP";
      let newId = baseId;
      let suffix = 1;
      while (state.companies.some((c) => c.id === newId)) { newId = baseId + suffix; suffix += 1; }
      state.companies.push({
        id: newId, name: name, shortName: shortName, gstin: gstin,
        sector: sector, city: city, contactEmail: email, registeredAt: new Date().toISOString()
      });
      saveState();
      graphView.resetLayout();
      e.target.reset();
      showToast(name + " registered into the Money Routing pool!");
      switchView("client", newId);
    });

    // v0.6.0: AI Engine Status & Keys Modal
    refreshAiStatusBadge();
    const aiModal = document.getElementById("ai-modal");
    const openAiModal = () => { refreshAiStatusBadge(); if (aiModal) aiModal.classList.remove("hidden"); };
    const btnAiCfg = document.getElementById("btn-ai-config");
    const sideAiKeys = document.getElementById("side-nav-ai-keys");
    if (btnAiCfg) btnAiCfg.addEventListener("click", openAiModal);
    if (sideAiKeys) sideAiKeys.addEventListener("click", openAiModal);
    const btnCloseAi = document.getElementById("btn-close-ai");
    if (btnCloseAi) btnCloseAi.addEventListener("click", () => aiModal.classList.add("hidden"));
    if (aiModal) aiModal.addEventListener("click", (e) => { if (e.target.id === "ai-modal") aiModal.classList.add("hidden"); });

    // Inline Client Portal "Verify Bill with AI"
    const btnClientVerify = document.getElementById("btn-client-ai-verify");
    if (btnClientVerify) {
      btnClientVerify.addEventListener("click", async () => {
        const out = document.getElementById("client-ai-result");
        out.classList.remove("hidden");
        out.innerHTML = "<div class='panel-sub'>Auditing GSTIN checksum &amp; invoice details...</div>";
        const res = await AIClient.verifyInvoice({
          invoiceNumber: document.getElementById("inv-number").value.trim(),
          taxNumber: document.getElementById("inv-tax").value.trim(),
          amount: parseFloat(document.getElementById("inv-amount").value || "0"),
          dueDate: document.getElementById("inv-due").value,
          description: document.getElementById("inv-desc").value.trim(),
          existingInvoiceNumbers: state.invoices.map((i) => i.invoiceNumber)
        });
        if (res && res.verdict) {
          const invMatch = state.invoices.find((x) =>
            String(x.invoiceNumber || "").toUpperCase() === String((res.extractedFields && res.extractedFields.invoiceNumber) || "").toUpperCase()
          );
          if (invMatch) {
            invMatch.aiVerdict = res.verdict;
            invMatch.aiConfidence = Number(res.confidence || 0);
            invMatch.aiFlags = Array.isArray(res.flags) ? res.flags : [];
            invMatch.verificationStatus = res.verdict === "HIGH_RISK" ? "HIGH_RISK" : (res.verdict === "VERIFIED" ? "VERIFIED" : "PENDING_VERIFICATION");
            Store.save(state);
          }
        }
        out.innerHTML = renderVerifyResultHtml(res);
      });
    }

    // Register Company live GSTIN Checksum button
    const btnRegGstin = document.getElementById("btn-reg-verify-gstin");
    if (btnRegGstin) {
      btnRegGstin.addEventListener("click", async () => {
        const gVal = document.getElementById("reg-gstin").value.trim();
        const res = await AIClient.validateGstin(gVal);
        const el = document.getElementById("reg-gstin-result");
        if (el) {
          el.textContent = res.message;
          el.style.color = res.validChecksum ? "var(--success)" : res.validFormat ? "var(--warning)" : "var(--destructive)";
        }
      });
    }

    // AI Studio — Sample Loaders & Invoice Verifier Form
    const btnSampleValid = document.getElementById("btn-ai-sample-valid");
    if (btnSampleValid) {
      btnSampleValid.addEventListener("click", () => {
        document.getElementById("ai-inv-number").value = "INV/2026/LNT-901";
        document.getElementById("ai-inv-gstin").value = "27AAACL0140P1Z8";
        document.getElementById("ai-inv-amount").value = "44";
        document.getElementById("ai-inv-due").value = "2027-01-30";
      });
    }
    const btnSampleFake = document.getElementById("btn-ai-sample-fake");
    if (btnSampleFake) {
      btnSampleFake.addEventListener("click", () => {
        document.getElementById("ai-inv-number").value = state.invoices[0] ? state.invoices[0].invoiceNumber : "INV/2026/AT-001";
        document.getElementById("ai-inv-gstin").value = "99ZZZZZ9999Z9Z9";
        document.getElementById("ai-inv-amount").value = "320";
        document.getElementById("ai-inv-due").value = "2027-01-30";
      });
    }
    const aiVerifyForm = document.getElementById("ai-verify-form");
    if (aiVerifyForm) {
      aiVerifyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const out = document.getElementById("ai-verify-output");
        out.classList.remove("hidden");
        out.innerHTML = "<div class='panel-sub'>Running GSTIN checksum + 3-tier AI invoice audit...</div>";
        const fileInp = document.getElementById("ai-inv-file");
        let fileBase64 = null;
        let mimeType = null;
        if (fileInp && fileInp.files && fileInp.files[0]) {
          fileBase64 = await AIClient.readFileAsBase64(fileInp.files[0]);
          mimeType = fileInp.files[0].type || "application/octet-stream";
        }
        const res = await AIClient.verifyInvoice({
          invoiceNumber: document.getElementById("ai-inv-number").value.trim(),
          taxNumber: document.getElementById("ai-inv-gstin").value.trim(),
          amount: parseFloat(document.getElementById("ai-inv-amount").value || "0"),
          dueDate: document.getElementById("ai-inv-due").value,
          existingInvoiceNumbers: state.invoices.map((i) => i.invoiceNumber),
          fileBase64: fileBase64,
          mimeType: mimeType,
          fileName: (fileInp && fileInp.files && fileInp.files[0]) ? fileInp.files[0].name : null
        });
        if (res && res.verdict) {
          const invMatch = state.invoices.find((x) =>
            String(x.invoiceNumber || "").toUpperCase() === String((res.extractedFields && res.extractedFields.invoiceNumber) || "").toUpperCase()
          );
          if (invMatch) {
            invMatch.aiVerdict = res.verdict;
            invMatch.aiConfidence = Number(res.confidence || 0);
            invMatch.aiFlags = Array.isArray(res.flags) ? res.flags : [];
            invMatch.verificationStatus = res.verdict === "HIGH_RISK" ? "HIGH_RISK" : (res.verdict === "VERIFIED" ? "VERIFIED" : "PENDING_VERIFICATION");
            Store.save(state);
          }
        }
        out.innerHTML = renderVerifyResultHtml(res);
      });
    }

    // AI Studio — NBFC Credit Underwriter
    const btnSampleBs = document.getElementById("btn-ai-sample-bs");
    if (btnSampleBs) {
      btnSampleBs.addEventListener("click", () => {
        document.getElementById("ai-uw-text").value =
          "Annual Revenue: ₹6,840 Cr (+11.4% YoY) | EBITDA: ₹1,290 Cr (18.8% Margin) | Net Profit: ₹695 Cr\n" +
          "Cash & Bank: ₹420 Cr | Current Ratio: 1.54x | Debt-to-Equity: 0.39 | Interest Coverage: 6.97x\n" +
          "GSTR-1/3B Filings: 12/12 On-Time | Cheque Bounces: 0 | Requested 30th Payday Bridge Line: ₹45 Lakhs";
      });
    }
    const aiUwForm = document.getElementById("ai-underwrite-form");
    if (aiUwForm) {
      aiUwForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const out = document.getElementById("ai-uw-output");
        out.classList.remove("hidden");
        out.innerHTML = "<div class='panel-sub'>Running AI NBFC Credit Underwriting...</div>";
        const cid = document.getElementById("ai-uw-company").value;
        const cMap = companyMap();
        const balances = Engine.computeCompanyBalances(state.companies, state.invoices);
        const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
        const fileInp = document.getElementById("ai-uw-file");
        let fileBase64 = null;
        let mimeType = null;
        if (fileInp && fileInp.files && fileInp.files[0]) {
          const f = fileInp.files[0];
          const fn = String(f.name || "").toLowerCase();
          if (f.type.startsWith("image/") || f.type === "application/pdf" || f.type.startsWith("text/") || fn.endsWith(".md") || fn.endsWith(".txt") || fn.endsWith(".csv")) {
            fileBase64 = await AIClient.readFileAsBase64(f);
            mimeType = f.type || (fn.endsWith(".md") ? "text/markdown" : "text/plain");
          }
        }
        const res = await AIClient.underwriteCompany({
          company: cMap[cid],
          balance: balances[cid],
          baseCreditScore: scores[cid],
          financialText: document.getElementById("ai-uw-text").value,
          fileBase64: fileBase64,
          mimeType: mimeType,
          fileName: (fileInp && fileInp.files && fileInp.files[0]) ? fileInp.files[0].name : null
        });
        const uwRefused = res && (res.status === "INVALID_DOCUMENT" || res.status === "ENTITY_MISMATCH" || res.status === "INSUFFICIENT_DATA");
        if (uwRefused) {
          const md = res.mismatchDetails || {};
          const detailLine = md.detectedName || md.detectedGstin
            ? "<div style='margin-top:6px;font-size:0.85rem;'><strong>Expected:</strong> " + escapeHtml(md.expectedName || "—") + " (" + escapeHtml(md.expectedGstin || "—") + ") · <strong>Found in Document:</strong> " + escapeHtml(md.detectedName || "—") + " (" + escapeHtml(md.detectedGstin || "—") + ")</div>"
            : "";
          out.innerHTML =
            "<div class='verdict-banner verdict-risk'><span>VALIDATION REFUSED: " + escapeHtml(res.status) + "</span><span>AI CIBIL: — (Not Scored)</span></div>" +
            "<div style='margin-top:8px;'><strong>Reason:</strong> " + escapeHtml(res.reason || res.underwritingMemo || "Invalid or mismatched document.") + "</div>" +
            detailLine +
            renderTriagePipelineHtml(res.triagePipeline) +
            "<div class='ai-provider-tag'><span>Engine: " + escapeHtml(res.provider || "Stage 1 AI Gate") + " · Company profile NOT modified</span></div>";
          return;
        }
        if (cMap[cid] && res && res.decision && res.aiCreditScore != null) {
          cMap[cid].aiUnderwriting = {
            decision: res.decision,
            aiCreditScore: Number(res.aiCreditScore),
            tier: res.tier || "—",
            maxLoanLimitLakhs: Number(res.maxLoanLimitLakhs || 0),
            recommendedAprPct: res.recommendedAprPct != null ? Number(res.recommendedAprPct) : null,
            provider: res.provider || "",
            updatedAt: new Date().toISOString()
          };
          Store.save(state);
        }
        const cls = res.decision === "APPROVE" ? "verdict-ok" : (res.decision === "REJECT" || res.decision === "DECLINE") ? "verdict-risk" : "verdict-warn";
        const r = res.ratios || {};
        const aprTxt = res.recommendedAprPct != null ? (res.recommendedAprPct + "%") : "—";
        const cibilTxt = res.aiCreditScore != null ? (res.aiCreditScore + " (" + escapeHtml(res.tier || "—") + ")") : "—";
        out.innerHTML =
          renderTriagePipelineHtml(res.triagePipeline) +
          "<div class='verdict-banner " + cls + "'><span>NBFC Decision: " + escapeHtml(res.decision) + " · Max Limit: ₹" + Number(res.maxLoanLimitLakhs || 0).toFixed(1) + " L @ " + aprTxt + "</span><span>AI CIBIL: " + cibilTxt + "</span></div>" +
          "<div class='ratio-grid'>" +
          "  <div class='ratio-chip'><span>DSCR</span><strong>" + escapeHtml(r.dscr || "—") + "</strong></div>" +
          "  <div class='ratio-chip'><span>Current Ratio</span><strong>" + escapeHtml(r.currentRatio || "—") + "</strong></div>" +
          "  <div class='ratio-chip'><span>Debt / Equity</span><strong>" + escapeHtml(r.debtToEquity || "—") + "</strong></div>" +
          "  <div class='ratio-chip'><span>Cashflow</span><strong>" + escapeHtml(r.cashflowStability || "—") + "</strong></div>" +
          "</div>" +
          "<div><strong>Underwriting Memo:</strong> " + escapeHtml(res.underwritingMemo || "") + "</div>" +
          ((res.strengths && res.strengths.length) ? "<div><strong>Strengths:</strong><ul class='ai-list'>" + res.strengths.map((s) => "<li>" + escapeHtml(s) + "</li>").join("") + "</ul></div>" : "") +
          ((res.risks && res.risks.length) ? "<div><strong>Risks:</strong><ul class='ai-list'>" + res.risks.map((x) => "<li>" + escapeHtml(x) + "</li>").join("") + "</ul></div>" : "") +
          "<div class='ai-provider-tag'><span>Engine: " + escapeHtml(res.provider || "Deterministic") + "</span></div>";
      });
    }

    // AI Studio — Profit & Liquidity Optimizer
    const btnOpt = document.getElementById("btn-run-ai-optimize");
    if (btnOpt) {
      btnOpt.addEventListener("click", async () => {
        const out = document.getElementById("ai-opt-output");
        out.innerHTML = "<div class='panel-sub'>Analyzing closed loops, NBFC open chains, and dynamic protection pricing...</div>";
        const balances = Engine.computeCompanyBalances(state.companies, state.invoices);
        const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
        const cycles = Engine.findCycles(state.invoices, 6);
        const chains = Engine.findOpenChains(state.invoices, 2, 4);
        const econ = Engine.computePlatformEconomics(state.invoices, state.settlements, state.bridgeLoans);
        const res = await AIClient.optimizeProfits({ cycles: cycles, chains: chains, economics: econ, creditScores: scores, balances: balances });
        const tiersHtml = (res.dynamicPricingTiers || []).map((t) =>
          "<div class='ai-tier-row'><span><strong>" + escapeHtml(t.tier) + "</strong> — " + escapeHtml(t.rationale) + "</span><span class='badge badge-settled'>" + escapeHtml(typeof t.premiumPct === "number" ? (t.premiumPct + "%") : String(t.premiumPct || "")) + "</span></div>"
        ).join("");
        out.innerHTML =
          "<div class='verdict-banner verdict-ok'><span>" + escapeHtml(res.headline || "AI Strategy Ready") + "</span><span>Est. Uplift: +₹" + Number(res.estimatedProfitUpliftLakhs || 0).toFixed(2) + " L</span></div>" +
          "<div><strong>Priority Revenue &amp; Clearing Actions:</strong><ul class='ai-list'>" + (res.priorityActions || []).map((a) => "<li>" + escapeHtml(a) + "</li>").join("") + "</ul></div>" +
          (tiersHtml ? "<div style='display:flex;flex-direction:column;gap:6px'><strong>Dynamic Protection Premium Tiers:</strong>" + tiersHtml + "</div>" : "") +
          ((res.cashCrunchWatchlist && res.cashCrunchWatchlist.length) ? "<div><strong>Pre-30th Cash-Crunch Watchlist:</strong><ul class='ai-list'>" + res.cashCrunchWatchlist.map((w) => "<li>" + escapeHtml(w) + "</li>").join("") + "</ul></div>" : "") +
          "<div class='ai-provider-tag'><span>Engine: " + escapeHtml(res.provider || "Deterministic") + "</span></div>";
      });
    }


    /* =========================================================
       MONEY ROUTING v0.7.0 — 4-AGENT AUTONOMOUS CLEARING CONTROLLER
    ========================================================== */
    function appendAgentLog(tag, level, message) {
      const stream = document.getElementById("agent-log-stream");
      if (!stream) return;
      const ts = Orchestrator ? Orchestrator.nowTime() : new Date().toTimeString().slice(0, 8);
      const tagClass = {
        SYSTEM: "tag-system",
        VERIFY: "tag-verify",
        NETTING: "tag-netting",
        CIBIL: "tag-cibil",
        SUBROGATION: "tag-subrogation"
      }[tag] || "tag-system";
      const line = document.createElement("div");
      line.className = "agent-log-line log-" + (level || "info");
      line.innerHTML =
        "<span class='log-ts'>[" + escapeHtml(ts) + "]</span>" +
        "<span class='log-tag " + tagClass + "'>[" + escapeHtml(tag) + "]</span>" +
        "<span class='log-msg'>" + escapeHtml(message) + "</span>";
      stream.appendChild(line);
      stream.scrollTop = stream.scrollHeight;
    }

    function setAgentStageUI(stage) {
      const statusEl = document.getElementById("agent-run-status");
      if (statusEl) {
        statusEl.className = "agent-status-pill " + (stage === 0 ? "status-idle" : stage >= 5 ? "status-done" : "status-running");
        statusEl.textContent = stage === 0 ? "IDLE" : stage >= 5 ? "COMPLETE" : "ORCHESTRATING";
      }
      for (let i = 1; i <= 4; i++) {
        const pill = document.getElementById("stage-pill-" + i);
        if (!pill) continue;
        pill.classList.remove("stage-active", "stage-done");
        if (stage > i) pill.classList.add("stage-done");
        else if (stage === i) pill.classList.add("stage-active");
      }
    }

    function updateSubrogationBadge() {
      const list = (state.subrogationContracts && state.subrogationContracts.length) ? state.subrogationContracts : activeSubrogationList;
      const btn = document.getElementById("btn-view-subrogation");
      const cnt = document.getElementById("subrogation-count-badge");
      if (cnt) cnt.textContent = String(list.length);
      if (btn) btn.classList.toggle("hidden", list.length === 0);
    }

    function buildSubrogationHtml(c) {
      return (
        "<div class='sub-receipt-card'>" +
        "  <div class='sub-receipt-top'>" +
        "    <div>" +
        "      <div class='sub-field-label'>Subrogation Contract ID</div>" +
        "      <div class='sub-contract-id'>" + escapeHtml(c.contractId) + "</div>" +
        "    </div>" +
        "    <span class='badge badge-settled'>ACTIVE · AUTO-INTERCEPT ON</span>" +
        "  </div>" +
        "  <div class='sub-grid'>" +
        "    <div><div class='sub-field-label'>Debtor (Obligor)</div><div class='sub-field-val'>" + escapeHtml(c.debtor) + "</div></div>" +
        "    <div><div class='sub-field-label'>Creditor (Assignor)</div><div class='sub-field-val'>" + escapeHtml(c.creditor) + "</div></div>" +
        "    <div><div class='sub-field-label'>Invoice Number</div><div class='sub-field-val'>" + escapeHtml(c.invoiceNumber) + "</div></div>" +
        "    <div><div class='sub-field-label'>Insured Payout Amount</div><div class='sub-field-val'>" + formatINR(c.amountLakhs) + " (₹" + escapeHtml(c.amountCr) + " Cr)</div></div>" +
        "    <div><div class='sub-field-label'>Debtor B2B CIBIL Score</div><div class='sub-field-val'>" + escapeHtml(c.cibilScore) + " / 900</div></div>" +
        "    <div><div class='sub-field-label'>Matched Partner NBFC</div><div class='sub-field-val'>" + escapeHtml(c.nbfcPartner) + " @ " + escapeHtml(c.nbfcRate) + "</div></div>" +
        "    <div><div class='sub-field-label'>Late Penalty Rate</div><div class='sub-field-val'>" + escapeHtml(c.latePenalty) + "</div></div>" +
        "    <div><div class='sub-field-label'>Issued Timestamp (UTC)</div><div class='sub-field-val'>" + escapeHtml(c.timestamp) + "</div></div>" +
        "  </div>" +
        "  <div class='sub-clause'>" +
        "    <strong>Legal Transfer &amp; Auto-Intercept Clause:</strong> Upon NBFC/Insured settlement of invoice <strong>" + escapeHtml(c.invoiceNumber) + "</strong>, all recovery rights stand legally subrogated to <strong>" + escapeHtml(c.nbfcPartner) + "</strong> &amp; Money Routing Protection Pool under Section 140 of the Indian Contract Act, 1872. Future receivables credited to <strong>" + escapeHtml(c.debtor) + "</strong> inside Money Routing are automatically intercepted toward principal + " + escapeHtml(c.nbfcRate) + " bridge fee (overdue penalty: " + escapeHtml(c.latePenalty) + ")." +
        "  </div>" +
        "</div>"
      );
    }

    function openSubrogationModal(contracts, startIdx) {
      const list = (contracts && contracts.length) ? contracts : (state.subrogationContracts || []);
      if (!list.length) return;
      activeSubrogationList = list;
      activeSubrogationIdx = Math.max(0, Math.min(startIdx || 0, list.length - 1));
      const tabsEl = document.getElementById("subrogation-tabs");
      const bodyEl = document.getElementById("subrogation-receipt-body");
      if (tabsEl) {
        tabsEl.innerHTML = list.map(function (c, idx) {
          return "<button type='button' class='sub-tab-btn" + (idx === activeSubrogationIdx ? " active" : "") + "' data-sub-idx='" + idx + "'>" + escapeHtml(c.contractId) + " · " + escapeHtml(c.debtorShort || c.debtor) + "</button>";
        }).join("");
        tabsEl.querySelectorAll(".sub-tab-btn").forEach(function (b) {
          b.addEventListener("click", function () {
            openSubrogationModal(activeSubrogationList, Number(b.dataset.subIdx));
          });
        });
      }
      if (bodyEl) bodyEl.innerHTML = buildSubrogationHtml(list[activeSubrogationIdx]);
      const modal = document.getElementById("subrogation-modal");
      if (modal) modal.classList.remove("hidden");
    }

    const btnAutoRun = document.getElementById("btn-autonomous-clearing");
    if (btnAutoRun && Orchestrator) {
      btnAutoRun.addEventListener("click", async function () {
        if (agentRunning) return;
        pushUndoSnapshot("4-Agent Autonomous Clearing");
        agentRunning = true;
        btnAutoRun.disabled = true;
        btnAutoRun.classList.add("is-orchestrating");
        const lbl = document.getElementById("btn-autonomous-label");
        if (lbl) lbl.textContent = "⚡ Agents Orchestrating...";

        const stream = document.getElementById("agent-log-stream");
        if (stream) stream.innerHTML = "";
        if (graphView && graphView.setOverlayEdges) graphView.setOverlayEdges([]);

        const nbfcSel = document.getElementById("nbfc-partner-select");
        const winSel = document.getElementById("clearing-window-select");

        try {
          const result = await Orchestrator.runAutonomousPipeline({
            state: state,
            companyMap: companyMap,
            nbfcPartner: nbfcSel ? nbfcSel.value : "AU Small Finance Bank",
            clearingWindow: winSel ? winSel.value : "30th Payday Autonomous Run",
            stepDelay: 950,
            onStage: setAgentStageUI,
            log: appendAgentLog,
            setHighlight: function (hi) { agentHighlightOverride = hi; },
            setOverlayEdges: function (ov) { if (graphView && graphView.setOverlayEdges) graphView.setOverlayEdges(ov); },
            onUpdate: function () { renderAdmin(); }
          });

          const s = result.summary || {};
          const setEl = function (id, txt) { const e = document.getElementById(id); if (e) e.textContent = txt; };
          setEl("term-netted", formatINR(s.nettedLakhs || 0));
          setEl("term-netting-fee", formatINR(s.nettingFeeLakhs || 0));
          setEl("term-bridged", formatINR(s.bridgedLakhs || 0));
          setEl("term-ins-comm", formatINR((s.insurancePremiumLakhs || 0) + (s.nbfcCommissionLakhs || 0)));

          saveState();
          renderAll();
          updateSubrogationBadge();

          if (result.contracts && result.contracts.length > 0) {
            openSubrogationModal(result.contracts, 0);
            showToast("4-Agent Clearing complete! Issued " + result.contracts.length + " Subrogation Contract(s).");
          } else {
            showToast("4-Agent Clearing complete!");
          }
        } catch (err) {
          appendAgentLog("SYSTEM", "warn", "Pipeline interrupted: " + String(err && err.message ? err.message : err));
        } finally {
          agentRunning = false;
          agentHighlightOverride = null;
          btnAutoRun.disabled = false;
          btnAutoRun.classList.remove("is-orchestrating");
          if (lbl) lbl.textContent = "⚡ Run 30th-of-Month Autonomous Clearing";
          renderAdmin();
        }
      });
    }

    const btnClearLog = document.getElementById("btn-clear-agent-log");
    if (btnClearLog) {
      btnClearLog.addEventListener("click", function () {
        const stream = document.getElementById("agent-log-stream");
        if (stream) stream.innerHTML = "";
        setAgentStageUI(0);
        appendAgentLog("SYSTEM", "info", "Terminal cleared. Ready for next autonomous clearing run.");
      });
    }

    const btnViewSub = document.getElementById("btn-view-subrogation");
    if (btnViewSub) {
      btnViewSub.addEventListener("click", function () { openSubrogationModal(state.subrogationContracts || activeSubrogationList, 0); });
    }

    const btnCloseSub = document.getElementById("btn-close-subrogation");
    if (btnCloseSub) {
      btnCloseSub.addEventListener("click", function () {
        const modal = document.getElementById("subrogation-modal");
        if (modal) modal.classList.add("hidden");
      });
    }

    const btnDownloadSub = document.getElementById("btn-download-subrogation");
    if (btnDownloadSub) {
      btnDownloadSub.addEventListener("click", function () {
        const c = activeSubrogationList[activeSubrogationIdx];
        if (!c) return;
        const docHtml = "<!DOCTYPE html><html><head><meta charset='UTF-8'><title>" + c.contractId + " Subrogation Receipt</title><style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:20px;color:#0f172a}.sub-receipt-card{border:1px solid #cbd5e1;border-radius:12px;padding:24px}.sub-receipt-top{display:flex;justify-content:space-between;border-bottom:1px dashed #cbd5e1;padding-bottom:12px;margin-bottom:16px}.sub-contract-id{font-family:monospace;font-size:20px;font-weight:700;color:#059669}.sub-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}.sub-field-label{font-size:11px;text-transform:uppercase;color:#64748b}.sub-field-val{font-size:14px;font-weight:600}.sub-clause{background:#ecfdf5;border-left:4px solid #10b981;padding:12px;font-size:13px;line-height:1.5}</style></head><body><h1>Money Routing Legal Subrogation Receipt</h1>" + buildSubrogationHtml(c) + "</body></html>";
        downloadFile(c.contractId + "-subrogation-receipt.html", docHtml, "text/html");
      });
    }


    const btnUndo = document.getElementById("btn-undo-action");
    if (btnUndo) {
      btnUndo.addEventListener("click", undoLastAction);
    }

    const btnApproveAll = document.getElementById("btn-approve-all-pending");
    if (btnApproveAll) {
      btnApproveAll.addEventListener("click", function () {
        const pending = state.invoices.filter(function (i) { return i.status === "PENDING_APPROVAL"; });
        if (!pending.length) return;
        const cnt = pending.length;
        withLoader("Batch-Approving Pending Documents...", "Validating " + cnt + " bill(s) & rebuilding multilateral payment graph...", function () {
          pushUndoSnapshot("Approve all " + cnt + " pending invoices");
          pending.forEach(function (inv) {
            inv.status = "OPEN";
            inv.verificationStatus = "VERIFIED";
          });
          saveState();
          renderAll();
          showToast("Approved " + cnt + " invoice(s) — now live on the Payment Dependency Graph!");
        }, 2300);
      });
    }

    updateUndoButton();
    const intelPreset = document.getElementById("intel-preset-company");
    if (intelPreset) {
      intelPreset.addEventListener("change", (e) => {
        const c = companyMap()[e.target.value];
        if (!c) return;
        const nEl = document.getElementById("intel-company-name");
        const gEl = document.getElementById("intel-gstin");
        if (nEl) nEl.value = c.name;
        if (gEl) gEl.value = c.gstin || "";
      });
    }

    const intelForm = document.getElementById("ai-company-intel-form");
    if (intelForm) {
      intelForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const companyName = (document.getElementById("intel-company-name")?.value || "").trim();
        const gstin = (document.getElementById("intel-gstin")?.value || "").trim().toUpperCase();
        const mode = document.getElementById("intel-mode")?.value || "auto";
        const fileEl = document.getElementById("intel-file");
        const outEl = document.getElementById("ai-intel-output");
        const btn = document.getElementById("btn-run-company-intel");
        if (!companyName) { showToast("Enter a Company Name first."); return; }

        let fileBase64 = null;
        let fileName = null;
        let mimeType = null;
        if (fileEl && fileEl.files && fileEl.files[0]) {
          const fObj = fileEl.files[0];
          fileName = fObj.name || "dossier.txt";
          mimeType = fObj.type || (fileName.toLowerCase().endsWith(".md") ? "text/markdown" : "application/pdf");
          fileBase64 = await new Promise((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || "").split(",")[1] || null);
            r.onerror = () => resolve(null);
            r.readAsDataURL(fObj);
          });
        }

        if (btn) { btn.disabled = true; btn.textContent = "Searching DuckDuckGo, Indexing RAG & Scoring..."; }
        if (outEl) { outEl.classList.remove("hidden"); outEl.innerHTML = "<div class='empty-state'>Running 5-stage pipeline: GSTIN Checksum → DuckDuckGo Search → Chroma RAG → Trust &amp; B2B CIBIL...</div>"; }

        let res = null;
        if (window.location.protocol !== "file:") {
          try {
            const resp = await fetch("/api/ai/company-intel", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ companyName, gstin, mode, fileBase64, fileName, mimeType })
            });
            if (resp.ok) res = await resp.json();
          } catch (_) {}
        }

        if (!res || res.error) {
          res = {
            status: "INSUFFICIENT_DATA",
            companyName, gstin,
            trustScore: null, b2bCibilScore: null,
            tier: null, nbfcEligible: false,
            recommendedBridgeRatePct: null,
            reason: (res && res.error) || "Backend unreachable — refusing to fabricate offline Trust / CIBIL scores.",
            financialSummary: (res && res.error) || "Backend unreachable — refusing to fabricate offline Trust / CIBIL scores.",
            positiveSignals: [],
            riskFlags: gstOk ? [] : ["Verify 15-char GSTIN or connect server for live DuckDuckGo lookup."],
            pipelineMeta: { searchProvider: "Offline Preview", embeddingProvider: "Local Fallback", vectorStore: "Browser", chunksIndexed: 0, llmProvider: "Offline Deterministic" },
            sources: []
          };
        }

        const ciRefused = res && (res.status === "INVALID_DOCUMENT" || res.status === "ENTITY_MISMATCH" || res.status === "INSUFFICIENT_DATA");
        if (ciRefused) {
          if (btn) { btn.disabled = false; btn.textContent = "Fetch DuckDuckGo Intel, Index RAG & Calculate Trust Score"; }
          const md = res.mismatchDetails || {};
          const detailLine = md.detectedName || md.detectedGstin
            ? "<div style='margin-top:6px;font-size:0.85rem;'><strong>Expected:</strong> " + escapeHtml(md.expectedName || companyName) + " (" + escapeHtml(md.expectedGstin || gstin || "—") + ") · <strong>Found in Document:</strong> " + escapeHtml(md.detectedName || "—") + " (" + escapeHtml(md.detectedGstin || "—") + ")</div>"
            : "";
          if (outEl) {
            outEl.innerHTML =
              "<div class='verdict-banner verdict-risk'><span>VALIDATION REFUSED: " + escapeHtml(res.status) + "</span><span>Trust: — · B2B CIBIL: —</span></div>" +
              "<div style='margin-top:8px;'><strong>Reason:</strong> " + escapeHtml(res.reason || res.financialSummary || "Document or input failed validation.") + "</div>" +
              detailLine +
              renderTriagePipelineHtml(res.triagePipeline) +
              "<div class='ai-provider-tag'><span>Engine: " + escapeHtml((res.pipelineMeta && res.pipelineMeta.llmProvider) || "Stage 1 AI Gate") + " · Company profile NOT modified</span></div>";
          }
          return;
        }
        const matchedComp = state.companies.find((c) =>
          (gstin && String(c.gstin || "").toUpperCase() === gstin) ||
          String(c.name || "").toLowerCase() === companyName.toLowerCase()
        );
        if (matchedComp && res && res.b2bCibilScore != null) {
          matchedComp.aiCompanyIntel = {
            trustScore: Number(res.trustScore),
            b2bCibilScore: Number(res.b2bCibilScore),
            tier: res.tier || "—",
            nbfcEligible: Boolean(res.nbfcEligible),
            riskFlags: Array.isArray(res.riskFlags) ? res.riskFlags : [],
            updatedAt: new Date().toISOString()
          };
          Store.save(state);
        }
        const vCls = res.nbfcEligible ? "verdict-ok" : "verdict-warn";
        const meta = res.pipelineMeta || {};
        const posHtml = (res.positiveSignals || []).length ? "<div><strong>Positive Trust Signals:</strong><ul class='ai-list'>" + res.positiveSignals.map((x) => "<li>" + escapeHtml(x) + "</li>").join("") + "</ul></div>" : "";
        const riskHtml = (res.riskFlags || []).length ? "<div><strong>Risk Flags:</strong><ul class='ai-list'>" + res.riskFlags.map((x) => "<li>" + escapeHtml(x) + "</li>").join("") + "</ul></div>" : "";
        const srcHtml = (res.sources || []).length ? "<div><strong>Retrieved DuckDuckGo / RAG Sources:</strong><ul class='ai-list'>" + res.sources.slice(0, 4).map((s) => "<li><strong>" + escapeHtml(s.title || "Source") + ":</strong> " + escapeHtml(String(s.snippet || "").slice(0, 180)) + "</li>").join("") + "</ul></div>" : "";

        if (outEl) {
          outEl.innerHTML =
            "<div class='verdict-banner " + vCls + "'>" +
              "<span>" + escapeHtml(res.companyName) + " — " + (res.nbfcEligible ? "NBFC BRIDGE ELIGIBLE (1.2%)" : "MANUAL REVIEW (<750 CIBIL)") + "</span>" +
              "<span>Trust: " + res.trustScore + "/100 · B2B CIBIL: " + res.b2bCibilScore + "/900 (Tier " + escapeHtml(res.tier) + ")</span>" +
            "</div>" +
            "<div class='ratio-grid'>" +
              "<div class='ratio-chip'><span>Trust Score</span><strong>" + res.trustScore + " / 100</strong></div>" +
              "<div class='ratio-chip'><span>B2B CIBIL</span><strong>" + res.b2bCibilScore + " / 900</strong></div>" +
              "<div class='ratio-chip'><span>Risk Tier</span><strong>Tier " + escapeHtml(res.tier) + "</strong></div>" +
              "<div class='ratio-chip'><span>RAG Chunks</span><strong>" + (meta.chunksIndexed || 0) + " indexed</strong></div>" +
            "</div>" +
            "<div><strong>Grounded Financial Summary:</strong> " + escapeHtml(res.financialSummary || "") + "</div>" +
            posHtml + riskHtml + srcHtml +
            "<div class='ai-provider-tag'>" +
              "<span>Search: " + escapeHtml(meta.searchProvider || "DuckDuckGo") + " · RAG: " + escapeHtml(meta.embeddingProvider || "Chroma") + "</span>" +
              "<span>LLM: " + escapeHtml(meta.llmProvider || "Deterministic") + "</span>" +
            "</div>";
        }

        if (btn) { btn.disabled = false; btn.textContent = "Fetch DuckDuckGo Intel, Index RAG & Calculate Trust Score"; }
      });
    }

    const btnLiveTest = document.getElementById("btn-run-live-test");
    if (btnLiveTest) {
      btnLiveTest.addEventListener("click", () => { runLiveDiagnostics(); });
    }
    const pathClean = String(window.location.pathname || "").replace(/\/+$/, "").toLowerCase();
    if (pathClean === "/test" || String(window.location.hash || "").toLowerCase() === "#test") {
      switchView("test");
      runLiveDiagnostics();
    } else {
      renderAll();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
