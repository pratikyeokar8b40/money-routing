/* ClearLoop v0.6.0 — Full Controller: Payday Clearing, NBFC Bridge Chains, B2B Credit Bureau & Economics */
(function (global) {
  "use strict";

  const Engine = global.ClearLoop.NettingEngine;
  const SeedData = global.ClearLoop.SeedData;
  const GraphView = global.ClearLoop.GraphView;
  const Storage = global.ClearLoop.Storage;
  const AIClient = global.ClearLoop.AIClient;

  let state = SeedData.getInitialState();
  let activeView = "admin";
  let activeClientId = state.companies[0] ? state.companies[0].id : "";
  let activeRightTab = "cycles"; // "cycles" | "chains"
  let selectedHighlight = null; // { key, mode: "cycle"|"chain" }
  let activeCertSettlement = null;
  let graphView = null;
  let toastTimer = null;
  let searchQuery = "";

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

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
    if (clientId) activeClientId = clientId;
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
        sub: "Enroll a new B2B enterprise into the ClearLoop multilateral clearing & credit pool"
      },
      ai: {
        crumb: "AI Risk & Underwriter",
        title: "AI Verification, NBFC Underwriter & Profit Optimizer",
        sub: "3-Tier AI Failover (Gemini → Groq → OpenRouter) + Official Indian GSTIN Luhn mod-36 Checksum Validator"
      }
    }[viewName] || { crumb: "Dashboard", title: "ClearLoop", sub: "" };
    const bc = document.getElementById("breadcrumb-current");
    const pt = document.getElementById("page-title");
    const ps = document.getElementById("page-subtitle");
    if (bc) bc.textContent = meta.crumb;
    if (pt) pt.textContent = meta.title;
    if (ps) ps.textContent = meta.sub;
    closeMobileSidebar();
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
    if (el) el.textContent = Storage.getModeLabel(Storage.getActiveMode());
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

    const openInvoices = state.invoices.filter((i) => i.remainingAmount > 0.005);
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
      graphView.setData(state.companies, graph.edges, balances, graphHi, creditScores);
    }

    // Closed Cycles List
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
      const badgeClass = inv.status === "SETTLED" ? "badge-settled" : inv.status === "PARTIAL" ? "badge-partial" : "badge-open";
      return (
        "<tr>" +
        "  <td><strong class='mono'>" + escapeHtml(inv.invoiceNumber) + "</strong><div class='dir-sub'>" + escapeHtml(inv.description || "") + "</div></td>" +
        "  <td>" + escapeHtml(party ? party.name : inv[partyKey]) + "</td>" +
        "  <td class='mono'>" + escapeHtml(inv.taxNumber) + "</td>" +
        "  <td class='num'>" + formatINR(inv.originalAmount) + "</td>" +
        "  <td class='num'><strong>" + formatINR(inv.remainingAmount) + "</strong></td>" +
        "  <td>" + escapeHtml(inv.dueDate || "-") + "</td>" +
        "  <td><span class='badge " + badgeClass + "'>" + escapeHtml(inv.status) + "</span></td>" +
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
    if (lbl) lbl.textContent = anyLive ? "AI: " + st.activeTier.replace(/^Tier \d:\s*/, "") : "AI: Offline Rules";
    if (dot) dot.style.background = anyLive ? "var(--success)" : "var(--warning)";
    if (list) {
      list.innerHTML =
        "<div class='ai-tier-row'><span><strong>Tier 1:</strong> Google Gemini (Vision + Text)</span><span class='badge " + (st.gemini ? "badge-settled" : "badge-partial") + "'>" + (st.gemini ? "Active" : "Not Set") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Tier 2:</strong> Groq (Fast Text + Whisper)</span><span class='badge " + (st.groq ? "badge-settled" : "badge-partial") + "'>" + (st.groq ? "Active" : "Not Set") + "</span></div>" +
        "<div class='ai-tier-row'><span><strong>Tier 3:</strong> OpenRouter (Backup)</span><span class='badge " + (st.openrouter ? "badge-settled" : "badge-partial") + "'>" + (st.openrouter ? "Active" : "Not Set") + "</span></div>";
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

  function renderAll() {
    updateDbBadge();
    updateNavBadge();
    renderAdmin();
    renderClient();
    renderRegister();
    renderAiCompanySelect();
  }

  function ingestBulkText(rawText, filename) {
    const result = Engine.parseBulkImport(rawText, filename, activeClientId, state.companies);
    if (result.companies.length === 0 && result.invoices.length === 0) {
      showToast("No valid records imported. " + (result.errors[0] || ""));
      return;
    }
    if (result.companies.length > 0) {
      result.companies.forEach((c) => state.companies.push(c));
      if (graphView) graphView.resetLayout();
    }
    if (result.invoices.length > 0) {
      result.invoices.reverse().forEach((inv) => state.invoices.unshift(inv));
    }
    saveState();
    renderAll();
    const activeCycles = Engine.findCycles(state.invoices, 6).length;
    const parts = [];
    if (result.companies.length > 0) parts.push(result.companies.length + " companies");
    if (result.invoices.length > 0) parts.push(result.invoices.length + " invoices");
    showToast("Imported " + parts.join(" & ") + " — " + activeCycles + " active loops detected!");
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
    });

    document.getElementById("btn-reset-demo").addEventListener("click", async function () {
      state = await Storage.resetDemo(SeedData.getInitialState);
      selectedHighlight = null;
      activeClientId = state.companies[0] ? state.companies[0].id : "";
      graphView.resetLayout();
      renderAll();
      showToast("Demo pool reset to initial 10 companies & 4 active cycles.");
    });

    // DB Modal
    const dbModal = document.getElementById("db-modal");
    document.getElementById("btn-db-config").addEventListener("click", function () {
      const cfg = Storage.getSavedSupabaseConfig();
      document.getElementById("supa-url").value = cfg ? cfg.url : "";
      document.getElementById("supa-key").value = cfg ? cfg.anonKey : "";
      dbModal.classList.remove("hidden");
    });
    document.getElementById("btn-close-db").addEventListener("click", () => dbModal.classList.add("hidden"));
    dbModal.addEventListener("click", (e) => { if (e.target.id === "db-modal") dbModal.classList.add("hidden"); });
    document.getElementById("supabase-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const url = document.getElementById("supa-url").value.trim();
      const key = document.getElementById("supa-key").value.trim();
      if (!url || !key) { showToast("Enter both Supabase URL and Anon Key."); return; }
      Storage.saveSupabaseConfig(url, key);
      const reloaded = await Storage.initAndLoad(SeedData.getInitialState);
      state = reloaded.state;
      dbModal.classList.add("hidden");
      renderAll();
      showToast("Connected! Active mode: " + Storage.getModeLabel(reloaded.mode));
    });
    document.getElementById("btn-clear-supa").addEventListener("click", async function () {
      Storage.saveSupabaseConfig("", "");
      const reloaded = await Storage.initAndLoad(SeedData.getInitialState);
      state = reloaded.state;
      dbModal.classList.add("hidden");
      renderAll();
      showToast("Disconnected cloud Supabase. Active mode: " + Storage.getModeLabel(reloaded.mode));
    });

    document.getElementById("btn-clear-highlight").addEventListener("click", () => { selectedHighlight = null; renderAdmin(); });
    document.getElementById("btn-reset-layout").addEventListener("click", () => graphView.resetLayout());

    document.getElementById("btn-auto-clear").addEventListener("click", function () {
      const win = document.getElementById("clearing-window-select").value;
      const executed = Engine.autoClearAll(state.companies, state.invoices, 30, win);
      if (executed.length === 0) { showToast("No closed loops remaining."); return; }
      const total = executed.reduce((s, x) => s + x.grossDebtCleared, 0);
      executed.reverse().forEach((rec) => state.settlements.unshift(rec));
      selectedHighlight = null;
      saveState();
      renderAll();
      showToast("Auto-cleared " + executed.length + " zero-cash loops: " + formatINR(total) + "!");
    });

    document.getElementById("client-selector").addEventListener("change", (e) => { activeClientId = e.target.value; renderClient(); });

    document.getElementById("invoice-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const direction = document.getElementById("inv-direction").value;
      const counterpartyId = document.getElementById("inv-counterparty").value;
      const invoiceNumber = document.getElementById("inv-number").value.trim();
      const taxNumber = document.getElementById("inv-tax").value.trim().toUpperCase();
      const amount = Engine.round2(parseFloat(document.getElementById("inv-amount").value));
      const dueDate = document.getElementById("inv-due").value;
      const description = document.getElementById("inv-desc").value.trim() || "B2B Trade Invoice";
      if (!counterpartyId || counterpartyId === activeClientId || !amount || amount <= 0) {
        showToast("Check counterparty and amount (> 0).");
        return;
      }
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
        status: "OPEN",
        filedBy: activeClientId,
        createdAt: new Date().toISOString()
      });
      saveState();
      document.getElementById("inv-number").value = "";
      document.getElementById("inv-amount").value = "";
      document.getElementById("inv-desc").value = "";
      renderAll();
      showToast("Invoice " + invoiceNumber + " filed into the live pool!");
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
      downloadFile("clearloop-invoice-template.csv", SeedData.CSV_TEMPLATE, "text/csv;charset=utf-8");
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
      const doc = "<!DOCTYPE html><html lang='en'><head><meta charset='UTF-8'/><title>ClearLoop Certificate " +
        activeCertSettlement.id + "</title></head><body style='max-width:820px;margin:28px auto;padding:0 16px'>" +
        Engine.buildCertificateHtml(activeCertSettlement, companyMap()) + "</body></html>";
      downloadFile("ClearLoop-Certificate-" + activeCertSettlement.id + ".html", doc, "text/html;charset=utf-8");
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
      showToast(name + " registered into the ClearLoop pool!");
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

    const aiKeysForm = document.getElementById("ai-keys-form");
    if (aiKeysForm) {
      aiKeysForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = {};
        const g = document.getElementById("key-gemini").value.trim();
        const q = document.getElementById("key-groq").value.trim();
        const o = document.getElementById("key-openrouter").value.trim();
        if (g) payload.GEMINI_API_KEY = g;
        if (q) payload.GROQ_API_KEY = q;
        if (o) payload.OPENROUTER_API_KEY = o;
        try {
          await AIClient.saveRuntimeKeys(payload);
          await refreshAiStatusBadge();
          aiModal.classList.add("hidden");
          showToast("AI session keys activated!");
        } catch (err) {
          showToast("Start via `python run.py` to activate backend AI keys.");
        }
      });
    }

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
          mimeType: mimeType
        });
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
          if (f.type.startsWith("image/") || f.type === "application/pdf") {
            fileBase64 = await AIClient.readFileAsBase64(f);
            mimeType = f.type;
          }
        }
        const res = await AIClient.underwriteCompany({
          company: cMap[cid],
          balance: balances[cid],
          baseCreditScore: scores[cid],
          financialText: document.getElementById("ai-uw-text").value,
          fileBase64: fileBase64,
          mimeType: mimeType
        });
        const cls = res.decision === "APPROVE" ? "verdict-ok" : res.decision === "REJECT" ? "verdict-risk" : "verdict-warn";
        const r = res.ratios || {};
        out.innerHTML =
          "<div class='verdict-banner " + cls + "'><span>NBFC Decision: " + escapeHtml(res.decision) + " · Max Limit: ₹" + Number(res.maxLoanLimitLakhs || 0).toFixed(1) + " L @ " + (res.recommendedAprPct || 12) + "%</span><span>AI CIBIL: " + (res.aiCreditScore || 750) + " (" + escapeHtml(res.tier || "A") + ")</span></div>" +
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
          "<div class='ai-tier-row'><span><strong>" + escapeHtml(t.tier) + "</strong> — " + escapeHtml(t.rationale) + "</span><span class='badge badge-settled'>" + escapeHtml(t.premiumPct) + "</span></div>"
        ).join("");
        out.innerHTML =
          "<div class='verdict-banner verdict-ok'><span>" + escapeHtml(res.headline || "AI Strategy Ready") + "</span><span>Est. Uplift: +₹" + Number(res.estimatedProfitUpliftLakhs || 0).toFixed(2) + " L</span></div>" +
          "<div><strong>Priority Revenue &amp; Clearing Actions:</strong><ul class='ai-list'>" + (res.priorityActions || []).map((a) => "<li>" + escapeHtml(a) + "</li>").join("") + "</ul></div>" +
          (tiersHtml ? "<div style='display:flex;flex-direction:column;gap:6px'><strong>Dynamic Protection Premium Tiers:</strong>" + tiersHtml + "</div>" : "") +
          ((res.cashCrunchWatchlist && res.cashCrunchWatchlist.length) ? "<div><strong>Pre-30th Cash-Crunch Watchlist:</strong><ul class='ai-list'>" + res.cashCrunchWatchlist.map((w) => "<li>" + escapeHtml(w) + "</li>").join("") + "</ul></div>" : "") +
          "<div class='ai-provider-tag'><span>Engine: " + escapeHtml(res.provider || "Deterministic") + "</span></div>";
      });
    }

    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
