/* ClearLoop v0.1.0 — Application State & UI Controller */
(function (global) {
  "use strict";

  const STORAGE_KEY = "clearloop_state_v0_1_0";
  const Engine = global.ClearLoop.NettingEngine;
  const SeedData = global.ClearLoop.SeedData;
  const GraphView = global.ClearLoop.GraphView;

  let state = loadState();
  let activeView = "admin";
  let activeClientId = state.companies[0] ? state.companies[0].id : "";
  let selectedCycleKey = null;
  let graphView = null;
  let toastTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.companies) && Array.isArray(parsed.invoices)) {
          return parsed;
        }
      }
    } catch (e) {
      // Fall back to seed data
    }
    return SeedData.getInitialState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota errors in private mode
    }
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

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add("hidden");
    }, 3400);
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

    // Validate selectedCycleKey still exists
    let highlightedNodes = null;
    if (selectedCycleKey) {
      const found = cycles.find((c) => c.id === selectedCycleKey);
      if (found) {
        highlightedNodes = found.nodes;
      } else {
        selectedCycleKey = null;
      }
    }

    if (graphView) {
      graphView.setData(state.companies, graph.edges, balances, highlightedNodes);
    }

    // Render detected cycles list
    const cyclesList = document.getElementById("cycles-list");
    const btnAuto = document.getElementById("btn-auto-clear");
    btnAuto.disabled = cycles.length === 0;

    if (cycles.length === 0) {
      cyclesList.innerHTML =
        "<div class='empty-state'>No closed payment cycles remaining. File new invoices in the Client Portal to generate new netting opportunities.</div>";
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
            "    <span>Min edge rotation: <strong>" + formatINR(cyc.minEdge) + "</strong></span>" +
            "    <button class='btn btn-emerald btn-xs btn-settle-cycle' data-cycle-id='" + cyc.id + "'>Settle Cycle</button>" +
            "  </div>" +
            "</div>"
          );
        })
        .join("");

      cyclesList.querySelectorAll(".cycle-card").forEach(function (card) {
        card.addEventListener("click", function (e) {
          if (e.target.classList.contains("btn-settle-cycle")) return;
          const cid = card.dataset.cycleId;
          selectedCycleKey = selectedCycleKey === cid ? null : cid;
          renderAdmin();
        });
      });

      cyclesList.querySelectorAll(".btn-settle-cycle").forEach(function (btn) {
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          const cid = btn.dataset.cycleId;
          const target = cycles.find((c) => c.id === cid);
          if (!target) return;
          const res = Engine.settleCycle(state.companies, state.invoices, target.nodes);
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

    // Render company pool table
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

    // Render settlement ledger
    const ledger = document.getElementById("settlement-ledger");
    if (state.settlements.length === 0) {
      ledger.innerHTML =
        "<div class='empty-state'>No settlements executed yet. Click <strong>Settle Cycle</strong> or <strong>Auto-Clear All</strong> above to run multilateral netting.</div>";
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
            "  <div class='ledger-sub'>Edge reduction: " + formatINR(s.clearedPerEdge) + " · " + s.affectedInvoices.length + " invoices updated · " + timeStr + "</div>" +
            "</div>"
          );
        })
        .join("");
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

    // Pre-fill client's GSTIN into invoice form if empty or belongs to another client
    const taxInput = document.getElementById("inv-tax");
    taxInput.value = client.gstin;

    // Populate counterparty dropdown (exclude self)
    const cpSelect = document.getElementById("inv-counterparty");
    const prevCp = cpSelect.value;
    cpSelect.innerHTML = state.companies
      .filter((c) => c.id !== client.id)
      .map(function (c) {
        return "<option value='" + c.id + "'" + (c.id === prevCp ? " selected" : "") + ">" +
          escapeHtml(c.name) + " (" + escapeHtml(c.shortName) + ")</option>";
      })
      .join("");

    // Default due date +30 days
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

  /* =========================================================
     RENDER: COMPANY REGISTRATION DIRECTORY
  ========================================================== */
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
    renderAdmin();
    renderClient();
    renderRegister();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* =========================================================
     EVENT WIRING
  ========================================================== */
  function init() {
    const canvas = document.getElementById("payment-graph");
    const tooltip = document.getElementById("graph-tooltip");
    graphView = new GraphView(canvas, tooltip);

    // Tab navigation
    document.querySelectorAll(".nav-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        switchView(tab.dataset.view);
      });
    });

    // Reset Demo Data
    document.getElementById("btn-reset-demo").addEventListener("click", function () {
      state = SeedData.getInitialState();
      selectedCycleKey = null;
      activeClientId = state.companies[0].id;
      saveState();
      graphView.resetLayout();
      renderAll();
      showToast("Demo pool reset to initial 10 companies & 4 active cycles.");
    });

    // Graph controls
    document.getElementById("btn-clear-highlight").addEventListener("click", function () {
      selectedCycleKey = null;
      renderAdmin();
    });

    document.getElementById("btn-reset-layout").addEventListener("click", function () {
      graphView.resetLayout();
    });

    // Auto-clear all cycles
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

    // Client switcher
    document.getElementById("client-selector").addEventListener("change", function (e) {
      activeClientId = e.target.value;
      renderClient();
    });

    // File Invoice Form
    document.getElementById("invoice-form").addEventListener("submit", function (e) {
      e.preventDefault();
      const direction = document.getElementById("inv-direction").value;
      const counterpartyId = document.getElementById("inv-counterparty").value;
      const invoiceNumber = document.getElementById("inv-number").value.trim();
      const taxNumber = document.getElementById("inv-tax").value.trim().toUpperCase();
      const amount = Engine.round2(parseFloat(document.getElementById("inv-amount").value));
      const dueDate = document.getElementById("inv-due").value;
      const description = document.getElementById("inv-desc").value.trim() || "B2B Trade Invoice";

      if (!counterpartyId || counterpartyId === activeClientId) {
        showToast("Please choose a valid counterparty company.");
        return;
      }
      if (!amount || amount <= 0) {
        showToast("Enter a valid invoice amount greater than 0.");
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

    // Register Company Form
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
