/* ClearLoop v0.3.0 — Application Controller with SQLite / Supabase / Browser Sync */
(function (global) {
  "use strict";

  const Engine = global.ClearLoop.NettingEngine;
  const SeedData = global.ClearLoop.SeedData;
  const GraphView = global.ClearLoop.GraphView;
  const Storage = global.ClearLoop.Storage;

  let state = SeedData.getInitialState();
  let activeView = "admin";
  let activeClientId = state.companies[0] ? state.companies[0].id : "";
  let selectedCycleKey = null;
  let activeCertSettlement = null;
  let graphView = null;
  let toastTimer = null;

  function saveState() {
    Storage.persist(state).catch(function () {
      // Local backup already saved
    });
  }

  function formatINR(lakhs) {
    const val = Number(lakhs) || 0;
    const abs = Math.abs(val);
    const sign = val < 0 ? "-" : "";
    if (abs >= 100) {
      return sign + "₹" + (abs / 100).toFixed(2) + " Cr";
    }
    return sign + "₹" + abs.toFixed(1) + " L";
  }

  function companyMap() {
    const map = {};
    state.companies.forEach(function (c) {
      map[c.id] = c;
    });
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
    toastTimer = setTimeout(function () {
      el.classList.add("hidden");
    }, 3600);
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

    renderAll();
    if (viewName === "admin" && graphView) {
      graphView.resize();
    }
  }

  function updateDbBadge() {
    const el = document.getElementById("db-mode-label");
    if (el) el.textContent = Storage.getModeLabel(Storage.getActiveMode());
  }

  /* =========================================================
     MULTI-PARTY CONSENT HELPERS
  ========================================================== */
  function createProposal(cycle) {
    const exists = state.proposals.some(
      (p) => (p.status === "PENDING" || p.status === "READY") && p.cycleNodes.join("->") === cycle.nodes.join("->")
    );
    if (exists) {
      showToast("A consent proposal for this cycle is already active.");
      return;
    }

    const approvals = {};
    cycle.nodes.forEach((id) => {
      approvals[id] = "PENDING";
    });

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
    if (vals.includes("REJECTED")) {
      prop.status = "REJECTED";
    } else if (vals.every((v) => v === "APPROVED")) {
      prop.status = "READY";
    } else {
      prop.status = "PENDING";
    }

    saveState();
    renderAll();
    showToast(
      decision === "APPROVED"
        ? "Approved proposal (" + prop.status + ")."
        : "Proposal rejected by " + companyId + "."
    );
  }

  function simulateAllApprovals(proposalId) {
    const prop = state.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status === "EXECUTED") return;
    Object.keys(prop.approvals).forEach((cid) => {
      prop.approvals[cid] = "APPROVED";
    });
    prop.status = "READY";
    saveState();
    renderAll();
    showToast("All participating treasuries approved! Ready to execute.");
  }

  function executeApprovedProposal(proposalId) {
    const prop = state.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status !== "READY") return;

    const res = Engine.settleCycle(state.companies, state.invoices, prop.cycleNodes, prop.id);
    if (!res.ok) {
      showToast("Cannot execute: " + res.error);
      return;
    }

    prop.status = "EXECUTED";
    state.settlements.unshift(res.settlement);
    selectedCycleKey = null;
    saveState();
    renderAll();
    showToast(
      "Approved loop settled! " + formatINR(res.settlement.grossDebtCleared) + " cleared with ₹0 cash."
    );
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
    const cycles = Engine.findCycles(state.invoices, 6);

    const openInvoices = state.invoices.filter((i) => i.remainingAmount > 0.005);
    const openGross = openInvoices.reduce((s, i) => s + i.remainingAmount, 0);
    const clearableGross = Engine.previewAutoClearTotal(state.companies, state.invoices);
    const clearedTotal = state.settlements.reduce((s, x) => s + x.grossDebtCleared, 0);

    document.getElementById("kpi-companies").textContent = String(state.companies.length);
    document.getElementById("kpi-open-debt").textContent = formatINR(openGross);
    document.getElementById("kpi-open-invoices").textContent = openInvoices.length + " open invoices";
    document.getElementById("kpi-clearable").textContent = formatINR(clearableGross);
    document.getElementById("kpi-cycle-count").textContent = cycles.length + " active cycles detected";
    document.getElementById("kpi-cleared-total").textContent = formatINR(clearedTotal);
    document.getElementById("kpi-settlement-count").textContent =
      state.settlements.length + " multilateral settlements";

    const impact = Engine.computeWorkingCapitalImpact(openGross, clearableGross, clearedTotal);
    document.getElementById("impact-pct").textContent = impact.clearedPct.toFixed(1) + "%";
    document.getElementById("impact-interest").textContent = formatINR(impact.interestSaved);
    document.getElementById("impact-potential").textContent = formatINR(impact.potentialInterestSavings);
    document.getElementById("impact-bar-cleared").style.width = impact.clearedPct + "%";
    document.getElementById("impact-bar-clearable").style.width = impact.clearablePct + "%";

    let highlightedNodes = null;
    if (selectedCycleKey) {
      const found = cycles.find((c) => c.id === selectedCycleKey);
      if (found) highlightedNodes = found.nodes;
      else selectedCycleKey = null;
    }
    if (graphView) {
      graphView.setData(state.companies, graph.edges, balances, highlightedNodes);
    }

    const cyclesList = document.getElementById("cycles-list");
    document.getElementById("btn-auto-clear").disabled = cycles.length === 0;

    if (cycles.length === 0) {
      cyclesList.innerHTML =
        "<div class='empty-state'>No closed payment cycles remaining. File or CSV-import new invoices in the Client Portal to generate new loops.</div>";
    } else {
      cyclesList.innerHTML = cycles
        .slice(0, 12)
        .map(function (cyc) {
          const isSel = cyc.id === selectedCycleKey;
          const labels = cyc.nodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
          const pathText = labels.join(" → ") + " → " + labels[0];
          return (
            "<div class='cycle-card" + (isSel ? " selected" : "") + "' data-cycle-id='" + cyc.id + "'>" +
            "  <div class='cycle-top'>" +
            "    <span class='cycle-badge'>" + cyc.hopCount + "-Hop Loop</span>" +
            "    <span class='cycle-gross'>Clears " + formatINR(cyc.grossCleared) + "</span>" +
            "  </div>" +
            "  <div class='cycle-path'>" + escapeHtml(pathText) + "</div>" +
            "  <div class='cycle-meta'>" +
            "    <span>Min edge: <strong>" + formatINR(cyc.minEdge) + "</strong></span>" +
            "    <div class='cycle-btn-row'>" +
            "      <button class='btn btn-ghost btn-xs btn-propose-cycle' data-cycle-id='" + cyc.id + "'>Propose</button>" +
            "      <button class='btn btn-emerald btn-xs btn-settle-cycle' data-cycle-id='" + cyc.id + "'>Instant Settle</button>" +
            "    </div>" +
            "  </div>" +
            "</div>"
          );
        })
        .join("");

      cyclesList.querySelectorAll(".cycle-card").forEach(function (card) {
        card.addEventListener("click", function (e) {
          if (e.target.closest("button")) return;
          const cid = card.dataset.cycleId;
          selectedCycleKey = selectedCycleKey === cid ? null : cid;
          renderAdmin();
        });
      });

      cyclesList.querySelectorAll(".btn-propose-cycle").forEach(function (btn) {
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          const target = cycles.find((c) => c.id === btn.dataset.cycleId);
          if (target) createProposal(target);
        });
      });

      cyclesList.querySelectorAll(".btn-settle-cycle").forEach(function (btn) {
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          const target = cycles.find((c) => c.id === btn.dataset.cycleId);
          if (!target) return;
          const res = Engine.settleCycle(state.companies, state.invoices, target.nodes, null);
          if (res.ok) {
            state.settlements.unshift(res.settlement);
            selectedCycleKey = null;
            saveState();
            renderAll();
            showToast(
              "Settled " + target.hopCount + "-company loop: " +
              formatINR(res.settlement.grossDebtCleared) + " cleared with ₹0 cash!"
            );
          }
        });
      });
    }

    const propContainer = document.getElementById("admin-proposals-list");
    const activeProps = state.proposals.filter((p) => p.status !== "EXECUTED");
    if (activeProps.length === 0) {
      propContainer.innerHTML =
        "<div class='empty-state'>No active consent proposals. Click <strong>Propose</strong> on any detected cycle above to initiate multi-party treasury sign-off.</div>";
    } else {
      propContainer.innerHTML = activeProps
        .map(function (p) {
          const names = p.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
          const loopLabel = names.join(" → ") + " → " + names[0];
          const chips = p.cycleNodes
            .map((id) => {
              const st = p.approvals[id] || "PENDING";
              const nm = cMap[id] ? cMap[id].shortName : id;
              return "<span class='approval-chip " + st + "'>" + escapeHtml(nm) + ": " + st + "</span>";
            })
            .join("");

          return (
            "<div class='proposal-card" + (p.status === "READY" ? " ready" : "") + "'>" +
            "  <div class='cycle-top'>" +
            "    <span class='badge " + (p.status === "READY" ? "badge-settled" : p.status === "REJECTED" ? "badge-rejected" : "badge-partial") + "'>" + p.status + "</span>" +
            "    <strong>Clears " + formatINR(p.grossCleared) + "</strong>" +
            "  </div>" +
            "  <div class='cycle-path' style='margin-bottom:0'>" + escapeHtml(loopLabel) + "</div>" +
            "  <div class='approval-chips'>" + chips + "</div>" +
            "  <div class='proposal-actions'>" +
            (p.status === "PENDING"
              ? "<button class='btn btn-ghost btn-xs btn-sim-approve' data-prop-id='" + p.id + "'>Simulate All Approvals</button>"
              : "") +
            (p.status === "READY"
              ? "<button class='btn btn-emerald btn-xs btn-exec-prop' data-prop-id='" + p.id + "'>Execute Approved Settlement</button>"
              : "") +
            "    <button class='btn btn-rose btn-xs btn-dismiss-prop' data-prop-id='" + p.id + "'>Dismiss</button>" +
            "  </div>" +
            "</div>"
          );
        })
        .join("");

      propContainer.querySelectorAll(".btn-sim-approve").forEach((b) =>
        b.addEventListener("click", () => simulateAllApprovals(b.dataset.propId))
      );
      propContainer.querySelectorAll(".btn-exec-prop").forEach((b) =>
        b.addEventListener("click", () => executeApprovedProposal(b.dataset.propId))
      );
      propContainer.querySelectorAll(".btn-dismiss-prop").forEach((b) =>
        b.addEventListener("click", () => {
          state.proposals = state.proposals.filter((x) => x.id !== b.dataset.propId);
          saveState();
          renderAll();
        })
      );
    }

    const tbody = document.getElementById("admin-company-table");
    tbody.innerHTML = state.companies
      .map(function (c) {
        const b = balances[c.id] || { receivables: 0, payables: 0, netPosition: 0 };
        const netClass = b.netPosition > 0 ? "text-emerald" : b.netPosition < 0 ? "text-amber" : "";
        return (
          "<tr>" +
          "  <td><strong>" + escapeHtml(c.name) + "</strong><div class='dir-sub'>" + escapeHtml(c.sector) + " · " + escapeHtml(c.city) + "</div></td>" +
          "  <td class='mono'>" + escapeHtml(c.gstin) + "</td>" +
          "  <td class='num text-emerald'>" + formatINR(b.receivables) + "</td>" +
          "  <td class='num text-amber'>" + formatINR(b.payables) + "</td>" +
          "  <td class='num " + netClass + "'><strong>" + (b.netPosition > 0 ? "+" : "") + formatINR(b.netPosition) + "</strong></td>" +
          "  <td><button class='btn btn-ghost btn-xs btn-open-portal' data-company-id='" + c.id + "'>Open Portal</button></td>" +
          "</tr>"
        );
      })
      .join("");

    tbody.querySelectorAll(".btn-open-portal").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchView("client", btn.dataset.companyId);
      });
    });

    const ledger = document.getElementById("settlement-ledger");
    if (state.settlements.length === 0) {
      ledger.innerHTML =
        "<div class='empty-state'>No settlements executed yet. Settle a cycle above to generate an immutable ledger record and Set-Off Certificate.</div>";
    } else {
      ledger.innerHTML = state.settlements
        .map(function (s) {
          const names = s.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
          const loopLabel = names.join(" → ") + " → " + names[0];
          const timeStr = new Date(s.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          return (
            "<div class='ledger-item'>" +
            "  <div class='ledger-head'>" +
            "    <span>" + formatINR(s.grossDebtCleared) + " Cleared (" + s.hopCount + " hops)</span>" +
            "    <span class='badge badge-settled'>" + (s.invarianceVerified ? "Net-Balance Verified" : "Settled") + "</span>" +
            "  </div>" +
            "  <div class='cycle-path' style='margin-bottom:4px'>" + escapeHtml(loopLabel) + "</div>" +
            "  <div class='ledger-foot'>" +
            "    <span class='ledger-sub'>Per-edge: " + formatINR(s.clearedPerEdge) + " · " + s.affectedInvoices.length + " invoices · " + timeStr + "</span>" +
            "    <button class='btn btn-ghost btn-xs btn-view-cert' data-set-id='" + s.id + "'>Certificate</button>" +
            "  </div>" +
            "</div>"
          );
        })
        .join("");

      ledger.querySelectorAll(".btn-view-cert").forEach(function (btn) {
        btn.addEventListener("click", function () {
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
    if (!cMap[activeClientId] && state.companies.length > 0) {
      activeClientId = state.companies[0].id;
    }
    const client = cMap[activeClientId];
    if (!client) return;

    const selector = document.getElementById("client-selector");
    selector.innerHTML = state.companies
      .map(function (c) {
        return "<option value='" + c.id + "'" + (c.id === activeClientId ? " selected" : "") + ">" +
          escapeHtml(c.name) + " (" + escapeHtml(c.gstin) + ")</option>";
      })
      .join("");

    document.getElementById("client-meta-strip").innerHTML =
      "<div>GSTIN: <strong class='mono'>" + escapeHtml(client.gstin) + "</strong></div>" +
      "<div>Sector: <strong>" + escapeHtml(client.sector) + "</strong></div>" +
      "<div>City: <strong>" + escapeHtml(client.city) + "</strong></div>" +
      "<div>Treasury: <strong>" + escapeHtml(client.contactEmail) + "</strong></div>";

    document.getElementById("inv-tax").value = client.gstin;

    const cpSelect = document.getElementById("inv-counterparty");
    const prevCp = cpSelect.value;
    cpSelect.innerHTML = state.companies
      .filter((c) => c.id !== client.id)
      .map(function (c) {
        return "<option value='" + c.id + "'" + (c.id === prevCp ? " selected" : "") + ">" +
          escapeHtml(c.name) + " (" + escapeHtml(c.shortName) + ")</option>";
      })
      .join("");

    const dueInput = document.getElementById("inv-due");
    if (!dueInput.value) {
      const dt = new Date();
      dt.setDate(dt.getDate() + 30);
      dueInput.value = dt.toISOString().slice(0, 10);
    }

    const balances = Engine.computeCompanyBalances(state.companies, state.invoices);
    const bal = balances[client.id] || { receivables: 0, payables: 0, netPosition: 0, settledVolume: 0 };

    document.getElementById("client-kpi-recv").textContent = formatINR(bal.receivables);
    document.getElementById("client-kpi-pay").textContent = formatINR(bal.payables);
    const netEl = document.getElementById("client-kpi-net");
    netEl.textContent = (bal.netPosition > 0 ? "+" : "") + formatINR(bal.netPosition);
    netEl.className = "kpi-value " + (bal.netPosition >= 0 ? "text-emerald" : "text-amber");
    document.getElementById("client-kpi-settled").textContent = formatINR(bal.settledVolume);

    const clientProps = state.proposals.filter(
      (p) => p.status !== "EXECUTED" && p.cycleNodes.includes(client.id)
    );
    const clientPropsList = document.getElementById("client-proposals-list");
    if (clientProps.length === 0) {
      clientPropsList.innerHTML =
        "<div class='empty-state'>No pending multilateral settlement proposals for " + escapeHtml(client.shortName) + ".</div>";
    } else {
      clientPropsList.innerHTML = clientProps
        .map(function (p) {
          const myStatus = p.approvals[client.id] || "PENDING";
          const names = p.cycleNodes.map((id) => (cMap[id] ? cMap[id].shortName : id));
          const loopLabel = names.join(" → ") + " → " + names[0];
          return (
            "<div class='proposal-card" + (myStatus === "APPROVED" ? " ready" : "") + "'>" +
            "  <div class='cycle-top'>" +
            "    <span class='badge " + (myStatus === "APPROVED" ? "badge-settled" : myStatus === "REJECTED" ? "badge-rejected" : "badge-partial") + "'>Your Vote: " + myStatus + "</span>" +
            "    <strong>Reduces Your Dues by " + formatINR(p.minEdge) + "</strong>" +
            "  </div>" +
            "  <div class='cycle-path' style='margin-bottom:0'>" + escapeHtml(loopLabel) + "</div>" +
            "  <div class='ledger-sub'>Total loop extinguishes " + formatINR(p.grossCleared) + " with ₹0 cash movement</div>" +
            "  <div class='proposal-actions'>" +
            "    <button class='btn btn-emerald btn-xs btn-client-approve' data-prop-id='" + p.id + "'" + (myStatus === "APPROVED" ? " disabled" : "") + ">Approve Set-Off</button>" +
            "    <button class='btn btn-rose btn-xs btn-client-reject' data-prop-id='" + p.id + "'" + (myStatus === "REJECTED" ? " disabled" : "") + ">Reject</button>" +
            "  </div>" +
            "</div>"
          );
        })
        .join("");

      clientPropsList.querySelectorAll(".btn-client-approve").forEach((b) =>
        b.addEventListener("click", () => updateProposalDecision(b.dataset.propId, client.id, "APPROVED"))
      );
      clientPropsList.querySelectorAll(".btn-client-reject").forEach((b) =>
        b.addEventListener("click", () => updateProposalDecision(b.dataset.propId, client.id, "REJECTED"))
      );
    }

    const receivables = state.invoices.filter((i) => i.toId === client.id);
    const payables = state.invoices.filter((i) => i.fromId === client.id);
    document.getElementById("client-recv-table").innerHTML = renderInvoiceRows(receivables, "fromId", cMap);
    document.getElementById("client-pay-table").innerHTML = renderInvoiceRows(payables, "toId", cMap);
  }

  function renderInvoiceRows(list, partyKey, cMap) {
    if (list.length === 0) {
      return "<tr><td colspan='7' class='empty-state'>No invoices recorded yet.</td></tr>";
    }
    return list
      .map(function (inv) {
        const party = cMap[inv[partyKey]];
        const badgeClass =
          inv.status === "SETTLED" ? "badge-settled" : inv.status === "PARTIAL" ? "badge-partial" : "badge-open";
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
      })
      .join("");
  }

  function openCertificateModal(settlement) {
    activeCertSettlement = settlement;
    const html = Engine.buildCertificateHtml(settlement, companyMap());
    document.getElementById("cert-preview-body").innerHTML = html;
    document.getElementById("cert-modal").classList.remove("hidden");
  }

  function closeCertificateModal() {
    document.getElementById("cert-modal").classList.add("hidden");
    activeCertSettlement = null;
  }

  function renderRegister() {
    const dir = document.getElementById("registered-directory");
    dir.innerHTML = state.companies
      .map(function (c) {
        return (
          "<div class='dir-card'>" +
          "  <div class='dir-name'>" + escapeHtml(c.name) + "</div>" +
          "  <div class='dir-sub mono'>" + escapeHtml(c.gstin) + "</div>" +
          "  <div class='dir-sub'>" + escapeHtml(c.sector) + " · " + escapeHtml(c.city) + "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function renderAll() {
    updateDbBadge();
    updateNavBadge();
    renderAdmin();
    renderClient();
    renderRegister();
  }

  function ingestCsvText(csvText) {
    const result = Engine.parseInvoiceCsv(csvText, activeClientId, state.companies);
    if (result.invoices.length === 0) {
      showToast("No valid rows imported. " + (result.errors[0] || ""));
      return;
    }
    result.invoices.reverse().forEach((inv) => state.invoices.unshift(inv));
    saveState();
    renderAll();
    const cyclesNow = Engine.findCycles(state.invoices, 6).length;
    showToast("Imported " + result.invoices.length + " ERP invoices! Active loops in pool: " + cyclesNow + ".");
  }

  async function init() {
    graphView = new GraphView(
      document.getElementById("payment-graph"),
      document.getElementById("graph-tooltip")
    );

    const loaded = await Storage.initAndLoad(SeedData.getInitialState);
    state = loaded.state;
    activeClientId = state.companies[0] ? state.companies[0].id : "";

    document.querySelectorAll(".nav-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        switchView(tab.dataset.view);
      });
    });

    document.getElementById("btn-reset-demo").addEventListener("click", async function () {
      state = await Storage.resetDemo(SeedData.getInitialState);
      selectedCycleKey = null;
      activeClientId = state.companies[0] ? state.companies[0].id : "";
      graphView.resetLayout();
      renderAll();
      showToast("Demo pool reset to initial 10 companies & 4 active cycles.");
    });

    // Database & Supabase Modal
    const dbModal = document.getElementById("db-modal");
    document.getElementById("btn-db-config").addEventListener("click", function () {
      const cfg = Storage.getSavedSupabaseConfig();
      document.getElementById("supa-url").value = cfg ? cfg.url : "";
      document.getElementById("supa-key").value = cfg ? cfg.anonKey : "";
      dbModal.classList.remove("hidden");
    });
    document.getElementById("btn-close-db").addEventListener("click", function () {
      dbModal.classList.add("hidden");
    });
    dbModal.addEventListener("click", function (e) {
      if (e.target.id === "db-modal") dbModal.classList.add("hidden");
    });
    document.getElementById("supabase-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const url = document.getElementById("supa-url").value.trim();
      const key = document.getElementById("supa-key").value.trim();
      if (!url || !key) {
        showToast("Enter both Supabase URL and Anon Key.");
        return;
      }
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

    document.getElementById("btn-clear-highlight").addEventListener("click", function () {
      selectedCycleKey = null;
      renderAdmin();
    });

    document.getElementById("btn-reset-layout").addEventListener("click", function () {
      graphView.resetLayout();
    });

    document.getElementById("btn-auto-clear").addEventListener("click", function () {
      const executed = Engine.autoClearAll(state.companies, state.invoices, 30);
      if (executed.length === 0) {
        showToast("No active cycles available to clear.");
        return;
      }
      const total = executed.reduce((s, x) => s + x.grossDebtCleared, 0);
      executed.reverse().forEach((rec) => state.settlements.unshift(rec));
      selectedCycleKey = null;
      saveState();
      renderAll();
      showToast("Auto-cleared " + executed.length + " loops: " + formatINR(total) + " extinguished with ₹0 cash!");
    });

    document.getElementById("client-selector").addEventListener("change", function (e) {
      activeClientId = e.target.value;
      renderClient();
    });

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

      const fromId = direction === "PAYABLE" ? activeClientId : counterpartyId;
      const toId = direction === "PAYABLE" ? counterpartyId : activeClientId;

      state.invoices.unshift({
        id: "INV-" + Date.now(),
        invoiceNumber: invoiceNumber,
        taxNumber: taxNumber,
        fromId: fromId,
        toId: toId,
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
      const cyclesNow = Engine.findCycles(state.invoices, 6).length;
      showToast("Invoice " + invoiceNumber + " filed! Active loops in pool: " + cyclesNow + ".");
    });

    document.getElementById("csv-file-input").addEventListener("change", function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        ingestCsvText(reader.result);
        e.target.value = "";
      };
      reader.readAsText(file);
    });

    document.getElementById("btn-download-csv-template").addEventListener("click", function () {
      downloadFile("clearloop-invoice-template.csv", SeedData.CSV_TEMPLATE, "text/csv;charset=utf-8");
      showToast("Downloaded CSV invoice template.");
    });

    document.getElementById("btn-load-sample-csv").addEventListener("click", function () {
      const client = companyMap()[activeClientId];
      if (!client) return;
      const sample = SeedData.getSampleErpCsvForClient(client, state.companies);
      ingestCsvText(sample);
    });

    document.getElementById("btn-close-cert").addEventListener("click", closeCertificateModal);
    document.getElementById("cert-modal").addEventListener("click", function (e) {
      if (e.target.id === "cert-modal") closeCertificateModal();
    });
    document.getElementById("btn-download-cert").addEventListener("click", function () {
      if (!activeCertSettlement) return;
      const bodyHtml = Engine.buildCertificateHtml(activeCertSettlement, companyMap());
      const doc =
        "<!DOCTYPE html><html lang='en'><head><meta charset='UTF-8'/><title>ClearLoop Certificate " +
        activeCertSettlement.id +
        "</title></head><body style='max-width:820px;margin:28px auto;padding:0 16px'>" +
        bodyHtml +
        "</body></html>";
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

      if (gstin.length < 10) {
        showToast("Please enter a valid GSTIN / Tax Number (at least 10 characters).");
        return;
      }

      const baseId = shortName.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "CORP";
      let newId = baseId;
      let suffix = 1;
      while (state.companies.some((c) => c.id === newId)) {
        newId = baseId + suffix;
        suffix += 1;
      }

      state.companies.push({
        id: newId,
        name: name,
        shortName: shortName,
        gstin: gstin,
        sector: sector,
        city: city,
        contactEmail: email,
        registeredAt: new Date().toISOString()
      });

      saveState();
      graphView.resetLayout();
      e.target.reset();
      showToast(name + " registered into the ClearLoop pool!");
      switchView("client", newId);
    });

    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
