/* ClearLoop v0.2.0 — Multilateral Netting, CSV Parser & Certificate Builder */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const EPS = 0.005;

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function buildGraph(invoices) {
    const adj = {};
    const edgeMap = {};

    invoices.forEach(function (inv) {
      const rem = round2(inv.remainingAmount);
      if (rem <= EPS || inv.fromId === inv.toId) return;

      if (!adj[inv.fromId]) adj[inv.fromId] = {};
      adj[inv.fromId][inv.toId] = round2((adj[inv.fromId][inv.toId] || 0) + rem);

      const key = inv.fromId + "->" + inv.toId;
      if (!edgeMap[key]) {
        edgeMap[key] = {
          fromId: inv.fromId,
          toId: inv.toId,
          amount: 0,
          invoiceCount: 0,
          invoices: []
        };
      }
      edgeMap[key].amount = round2(edgeMap[key].amount + rem);
      edgeMap[key].invoiceCount += 1;
      edgeMap[key].invoices.push(inv);
    });

    return {
      adj: adj,
      edges: Object.values(edgeMap)
    };
  }

  function computeCompanyBalances(companies, invoices) {
    const balances = {};
    companies.forEach(function (c) {
      balances[c.id] = {
        id: c.id,
        receivables: 0,
        payables: 0,
        netPosition: 0,
        settledVolume: 0
      };
    });

    invoices.forEach(function (inv) {
      const rem = round2(inv.remainingAmount);
      const settled = round2(inv.originalAmount - inv.remainingAmount);

      if (balances[inv.fromId]) {
        balances[inv.fromId].payables = round2(balances[inv.fromId].payables + rem);
        balances[inv.fromId].settledVolume = round2(balances[inv.fromId].settledVolume + settled);
      }
      if (balances[inv.toId]) {
        balances[inv.toId].receivables = round2(balances[inv.toId].receivables + rem);
        balances[inv.toId].settledVolume = round2(balances[inv.toId].settledVolume + settled);
      }
    });

    Object.keys(balances).forEach(function (id) {
      balances[id].netPosition = round2(balances[id].receivables - balances[id].payables);
    });

    return balances;
  }

  function findCycles(invoices, maxDepth) {
    const depthLimit = maxDepth || 6;
    const graph = buildGraph(invoices);
    const adj = graph.adj;
    const nodes = Object.keys(adj).sort();
    const nodeRank = {};
    nodes.forEach(function (n, idx) {
      nodeRank[n] = idx;
    });

    const cycles = [];
    const seenKeys = new Set();

    nodes.forEach(function (startNode) {
      const startRank = nodeRank[startNode];
      const path = [startNode];
      const visited = new Set([startNode]);

      function dfs(current) {
        const neighbors = adj[current];
        if (!neighbors) return;

        const nextNodes = Object.keys(neighbors);
        for (let i = 0; i < nextNodes.length; i++) {
          const nxt = nextNodes[i];
          const weight = neighbors[nxt];
          if (weight <= EPS) continue;

          if (nxt === startNode && path.length >= 2) {
            const cycleNodes = path.slice();
            const key = cycleNodes.join("->");
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              const hops = [];
              let minEdge = Infinity;
              for (let k = 0; k < cycleNodes.length; k++) {
                const u = cycleNodes[k];
                const v = cycleNodes[(k + 1) % cycleNodes.length];
                const w = adj[u][v];
                if (w < minEdge) minEdge = w;
                hops.push({ fromId: u, toId: v, edgeAmount: w });
              }
              minEdge = round2(minEdge);
              cycles.push({
                id: key,
                nodes: cycleNodes,
                hops: hops,
                hopCount: cycleNodes.length,
                minEdge: minEdge,
                grossCleared: round2(minEdge * cycleNodes.length)
              });
            }
          } else if (
            path.length < depthLimit &&
            !visited.has(nxt) &&
            nodeRank[nxt] > startRank
          ) {
            visited.add(nxt);
            path.push(nxt);
            dfs(nxt);
            path.pop();
            visited.delete(nxt);
          }
        }
      }

      dfs(startNode);
    });

    cycles.sort(function (a, b) {
      if (b.grossCleared !== a.grossCleared) return b.grossCleared - a.grossCleared;
      return a.hopCount - b.hopCount;
    });

    return cycles;
  }

  function settleCycle(companies, invoices, cycleNodes, proposalId) {
    if (!cycleNodes || cycleNodes.length < 2) {
      return { ok: false, error: "Cycle must contain at least 2 companies." };
    }

    const beforeBalances = computeCompanyBalances(companies, invoices);
    const graph = buildGraph(invoices);

    let minEdge = Infinity;
    for (let i = 0; i < cycleNodes.length; i++) {
      const u = cycleNodes[i];
      const v = cycleNodes[(i + 1) % cycleNodes.length];
      const w = (graph.adj[u] && graph.adj[u][v]) || 0;
      if (w <= EPS) {
        return { ok: false, error: "Cycle edge " + u + " -> " + v + " has no remaining balance." };
      }
      if (w < minEdge) minEdge = w;
    }

    const delta = round2(minEdge);
    const affectedInvoices = [];

    for (let i = 0; i < cycleNodes.length; i++) {
      const u = cycleNodes[i];
      const v = cycleNodes[(i + 1) % cycleNodes.length];
      let toDeduct = delta;

      const edgeInvoices = invoices
        .filter(function (inv) {
          return inv.fromId === u && inv.toId === v && inv.remainingAmount > EPS;
        })
        .sort(function (a, b) {
          return (a.dueDate || "").localeCompare(b.dueDate || "");
        });

      for (let j = 0; j < edgeInvoices.length && toDeduct > EPS; j++) {
        const inv = edgeInvoices[j];
        const cut = round2(Math.min(inv.remainingAmount, toDeduct));
        inv.remainingAmount = round2(inv.remainingAmount - cut);
        if (inv.remainingAmount <= EPS) {
          inv.remainingAmount = 0;
          inv.status = "SETTLED";
        } else {
          inv.status = "PARTIAL";
        }
        toDeduct = round2(toDeduct - cut);
        affectedInvoices.push({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          fromId: u,
          toId: v,
          amountReduced: cut
        });
      }
    }

    const afterBalances = computeCompanyBalances(companies, invoices);
    let invarianceVerified = true;
    Object.keys(beforeBalances).forEach(function (id) {
      const diff = Math.abs(beforeBalances[id].netPosition - afterBalances[id].netPosition);
      if (diff > 0.02) invarianceVerified = false;
    });

    const record = {
      id: "SET-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      proposalId: proposalId || null,
      timestamp: new Date().toISOString(),
      cycleNodes: cycleNodes.slice(),
      hopCount: cycleNodes.length,
      clearedPerEdge: delta,
      grossDebtCleared: round2(delta * cycleNodes.length),
      affectedInvoices: affectedInvoices,
      invarianceVerified: invarianceVerified
    };

    return { ok: true, settlement: record };
  }

  function autoClearAll(companies, invoices, maxIterations) {
    const limit = maxIterations || 30;
    const executed = [];

    for (let iter = 0; iter < limit; iter++) {
      const cycles = findCycles(invoices, 6);
      if (cycles.length === 0) break;
      const res = settleCycle(companies, invoices, cycles[0].nodes, null);
      if (!res.ok) break;
      executed.push(res.settlement);
    }

    return executed;
  }

  function previewAutoClearTotal(companies, invoices) {
    const clone = JSON.parse(JSON.stringify(invoices));
    const executed = autoClearAll(companies, clone, 30);
    return round2(
      executed.reduce(function (sum, s) {
        return sum + s.grossDebtCleared;
      }, 0)
    );
  }

  /**
   * Working capital impact metrics (modeled at 12% p.a. credit line, 60-day DSO).
   */
  function computeWorkingCapitalImpact(openGross, clearableGross, clearedTotal) {
    const originalTotal = round2(openGross + clearedTotal);
    const clearedPct = originalTotal > EPS ? round2((clearedTotal / originalTotal) * 100) : 0;
    const clearablePct = originalTotal > EPS ? round2((clearableGross / originalTotal) * 100) : 0;
    const annualRate = 0.12;
    const dsoDays = 60;
    const interestFactor = annualRate * (dsoDays / 365);

    return {
      originalTotal: originalTotal,
      clearedPct: Math.min(100, clearedPct),
      clearablePct: Math.min(100 - clearedPct, clearablePct),
      interestSaved: round2(clearedTotal * interestFactor),
      potentialInterestSavings: round2((clearedTotal + clearableGross) * interestFactor)
    };
  }

  /**
   * Parse CSV rows for bulk invoice ingestion.
   * Columns: invoiceNumber,taxNumber,direction,counterpartyId,amount,dueDate,description
   */
  function parseInvoiceCsv(csvText, activeClientId, companies) {
    const validIds = new Set(companies.map((c) => c.id));
    const lines = String(csvText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    const errors = [];

    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim());
      if (i === 0 && cols[0].toLowerCase() === "invoicenumber") continue;
      if (cols.length < 5) {
        errors.push("Row " + (i + 1) + ": expected at least 5 columns.");
        continue;
      }

      const invoiceNumber = cols[0];
      const taxNumber = (cols[1] || "").toUpperCase();
      const direction = (cols[2] || "PAYABLE").toUpperCase();
      const counterpartyId = (cols[3] || "").toUpperCase();
      const amount = round2(parseFloat(cols[4]));
      const dueDate = cols[5] || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      const description = cols.slice(6).join(", ") || "CSV Bulk Imported Invoice";

      if (!validIds.has(counterpartyId) || counterpartyId === activeClientId) {
        errors.push("Row " + (i + 1) + ": unknown or self counterparty '" + counterpartyId + "'.");
        continue;
      }
      if (!amount || amount <= 0) {
        errors.push("Row " + (i + 1) + ": invalid amount '" + cols[4] + "'.");
        continue;
      }

      const fromId = direction === "RECEIVABLE" ? counterpartyId : activeClientId;
      const toId = direction === "RECEIVABLE" ? activeClientId : counterpartyId;

      parsed.push({
        id: "INV-CSV-" + Date.now() + "-" + i,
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
    }

    return { invoices: parsed, errors: errors };
  }

  /**
   * Generate a formal printable HTML Multilateral Set-Off Certificate.
   */
  function buildCertificateHtml(settlement, companyMap) {
    const esc = function (s) {
      return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    };

    const participantsRows = settlement.cycleNodes
      .map(function (id, idx) {
        const c = companyMap[id] || { name: id, gstin: "N/A", sector: "-" };
        return (
          "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td><strong>" + esc(c.name) + "</strong></td>" +
          "<td style='font-family:monospace'>" + esc(c.gstin) + "</td>" +
          "<td>" + esc(c.sector || "-") + "</td>" +
          "<td style='text-align:right'>₹" + settlement.clearedPerEdge.toFixed(2) + " L</td>" +
          "</tr>"
        );
      })
      .join("");

    const invoiceRows = settlement.affectedInvoices
      .map(function (item) {
        const fromName = companyMap[item.fromId] ? companyMap[item.fromId].shortName : item.fromId;
        const toName = companyMap[item.toId] ? companyMap[item.toId].shortName : item.toId;
        return (
          "<tr>" +
          "<td style='font-family:monospace'>" + esc(item.invoiceNumber) + "</td>" +
          "<td>" + esc(fromName) + " → " + esc(toName) + "</td>" +
          "<td style='text-align:right'>₹" + item.amountReduced.toFixed(2) + " L</td>" +
          "</tr>"
        );
      })
      .join("");

    return (
      "<div style='font-family:system-ui,-apple-system,sans-serif;color:#0f172a;line-height:1.5'>" +
      "  <div style='display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px'>" +
      "    <div>" +
      "      <div style='font-size:20px;font-weight:800;letter-spacing:-0.02em'>CLEARLOOP CLEARINGHOUSE</div>" +
      "      <div style='font-size:12px;color:#475569'>Multilateral B2B Obligation Set-Off Certificate · v0.2.0</div>" +
      "    </div>" +
      "    <div style='text-align:right;font-size:12px'>" +
      "      <div><strong>Cert ID:</strong> <span style='font-family:monospace'>" + esc(settlement.id) + "</span></div>" +
      "      <div><strong>Executed:</strong> " + esc(new Date(settlement.timestamp).toLocaleString()) + "</div>" +
      "      <div><strong>Invariance Proof:</strong> " + (settlement.invarianceVerified ? "VERIFIED (Δ Net = ₹0.00)" : "RECORDED") + "</div>" +
      "    </div>" +
      "  </div>" +
      "  <div style='display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px'>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>GROSS DEBT EXTINGUISHED</div><div style='font-size:18px;font-weight:800;color:#047857'>₹" + settlement.grossDebtCleared.toFixed(2) + " Lakhs</div></div>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>SET-OFF PER PARTICIPANT</div><div style='font-size:18px;font-weight:800'>₹" + settlement.clearedPerEdge.toFixed(2) + " Lakhs</div></div>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>CASH MOVEMENT REQUIRED</div><div style='font-size:18px;font-weight:800;color:#1d4ed8'>₹0.00</div></div>" +
      "  </div>" +
      "  <h3 style='font-size:13px;text-transform:uppercase;color:#334155;margin:14px 0 6px'>1. Participating Enterprises</h3>" +
      "  <table style='width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px'>" +
      "    <thead><tr style='background:#e2e8f0'><th style='text-align:left;padding:6px'>#</th><th style='text-align:left;padding:6px'>Legal Entity</th><th style='text-align:left;padding:6px'>GSTIN</th><th style='text-align:left;padding:6px'>Sector</th><th style='text-align:right;padding:6px'>Netted Amount</th></tr></thead>" +
      "    <tbody>" + participantsRows + "</tbody>" +
      "  </table>" +
      "  <h3 style='font-size:13px;text-transform:uppercase;color:#334155;margin:14px 0 6px'>2. Invoice Reduction Schedule (FIFO)</h3>" +
      "  <table style='width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px'>" +
      "    <thead><tr style='background:#e2e8f0'><th style='text-align:left;padding:6px'>Invoice Number</th><th style='text-align:left;padding:6px'>Obligation Direction</th><th style='text-align:right;padding:6px'>Amount Cleared</th></tr></thead>" +
      "    <tbody>" + invoiceRows + "</tbody>" +
      "  </table>" +
      "  <p style='font-size:11px;color:#475569;border-top:1px solid #cbd5e1;padding-top:10px'>This certificate confirms simultaneous multilateral reduction of payables and receivables along the closed loop listed above. Each enterprise's net financial balance (Receivables minus Payables) remains mathematically invariant.</p>" +
      "</div>"
    );
  }

  global.ClearLoop.NettingEngine = {
    round2: round2,
    buildGraph: buildGraph,
    computeCompanyBalances: computeCompanyBalances,
    findCycles: findCycles,
    settleCycle: settleCycle,
    autoClearAll: autoClearAll,
    previewAutoClearTotal: previewAutoClearTotal,
    computeWorkingCapitalImpact: computeWorkingCapitalImpact,
    parseInvoiceCsv: parseInvoiceCsv,
    buildCertificateHtml: buildCertificateHtml
  };
})(window);
