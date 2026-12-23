/* ClearLoop v0.1.0 — Multilateral Debt Netting & Cycle Detection Engine */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const EPS = 0.005;

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  /**
   * Build aggregated directed graph from open invoices.
   * Returns { adj: { fromId: { toId: totalAmount } }, edges: [{ fromId, toId, amount, invoiceCount }] }
   */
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

  /**
   * Compute per-company receivables, payables, and net position.
   */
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

  /**
   * Detect canonical elementary cycles (length 2..maxDepth) sorted by gross debt cleared.
   */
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

  /**
   * Execute multilateral settlement for a single cycle on the invoices array (in-place).
   * Uses FIFO by dueDate when multiple invoices share the same directed edge.
   * Verifies strict Net Position invariance for every company.
   */
  function settleCycle(companies, invoices, cycleNodes) {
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

  /**
   * Iteratively settle the highest-impact cycles until no elementary cycles remain.
   */
  function autoClearAll(companies, invoices, maxIterations) {
    const limit = maxIterations || 30;
    const executed = [];

    for (let iter = 0; iter < limit; iter++) {
      const cycles = findCycles(invoices, 6);
      if (cycles.length === 0) break;
      const res = settleCycle(companies, invoices, cycles[0].nodes);
      if (!res.ok) break;
      executed.push(res.settlement);
    }

    return executed;
  }

  /**
   * Estimate maximum clearable gross debt without mutating live invoices.
   */
  function previewAutoClearTotal(companies, invoices) {
    const clone = JSON.parse(JSON.stringify(invoices));
    const executed = autoClearAll(companies, clone, 30);
    return round2(
      executed.reduce(function (sum, s) {
        return sum + s.grossDebtCleared;
      }, 0)
    );
  }

  global.ClearLoop.NettingEngine = {
    round2: round2,
    buildGraph: buildGraph,
    computeCompanyBalances: computeCompanyBalances,
    findCycles: findCycles,
    settleCycle: settleCycle,
    autoClearAll: autoClearAll,
    previewAutoClearTotal: previewAutoClearTotal
  };
})(window);
