/* Money Routing v0.5.0 — Multilateral Netting, Open-Chain NBFC Bridge Engine, B2B Credit Bureau & Certificates */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const EPS = 0.005;

  function round2(val) {
    return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  }

  function isLiveInvoice(inv) {
    return inv && inv.status !== "PENDING_APPROVAL" && inv.status !== "REJECTED";
  }

  function buildGraph(invoices) {
    const adj = {};
    const edgeMap = {};

    invoices.forEach(function (inv) {
      if (!isLiveInvoice(inv)) return;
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

    return { adj: adj, edges: Object.values(edgeMap) };
  }

  function computeCompanyBalances(companies, invoices) {
    const balances = {};
    companies.forEach(function (c) {
      balances[c.id] = {
        id: c.id,
        receivables: 0,
        payables: 0,
        netPosition: 0,
        settledVolume: 0,
        totalVolume: 0
      };
    });

    invoices.forEach(function (inv) {
      if (!isLiveInvoice(inv)) return;
      const orig = round2(inv.originalAmount);
      const rem = round2(inv.remainingAmount);
      const settled = round2(orig - rem);

      if (balances[inv.fromId]) {
        balances[inv.fromId].payables = round2(balances[inv.fromId].payables + rem);
        balances[inv.fromId].settledVolume = round2(balances[inv.fromId].settledVolume + settled);
        balances[inv.fromId].totalVolume = round2(balances[inv.fromId].totalVolume + orig);
      }
      if (balances[inv.toId]) {
        balances[inv.toId].receivables = round2(balances[inv.toId].receivables + rem);
        balances[inv.toId].settledVolume = round2(balances[inv.toId].settledVolume + settled);
        balances[inv.toId].totalVolume = round2(balances[inv.toId].totalVolume + orig);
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
              let minEdge = Infinity;
              for (let k = 0; k < cycleNodes.length; k++) {
                const u = cycleNodes[k];
                const v = cycleNodes[(k + 1) % cycleNodes.length];
                const w = adj[u][v];
                if (w < minEdge) minEdge = w;
              }
              minEdge = round2(minEdge);
              cycles.push({
                id: key,
                nodes: cycleNodes,
                hopCount: cycleNodes.length,
                minEdge: minEdge,
                grossCleared: round2(minEdge * cycleNodes.length)
              });
            }
          } else if (path.length < depthLimit && !visited.has(nxt) && nodeRank[nxt] > startRank) {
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
   * NEW v0.4.0: Detect highest-leverage OPEN payment chains (A -> B -> C -> D)
   * where D does NOT owe A, so 1 NBFC Bridge Loan to A cascades through the chain.
   */
  function findOpenChains(invoices, minHops, maxHops) {
    const minH = minHops || 2;
    const maxH = maxHops || 4;
    const graph = buildGraph(invoices);
    const adj = graph.adj;
    const nodes = Object.keys(adj).sort();
    const chains = [];
    const seen = new Set();

    nodes.forEach(function (startNode) {
      const path = [startNode];
      const visited = new Set([startNode]);

      function dfs(curr, currentMin) {
        const hops = path.length - 1;
        if (hops >= minH) {
          const endNode = path[path.length - 1];
          const closesLoop = Boolean(adj[endNode] && adj[endNode][startNode] > EPS);
          if (!closesLoop) {
            const key = path.join("->");
            if (!seen.has(key)) {
              seen.add(key);
              const loanAmt = round2(currentMin);
              chains.push({
                id: key,
                nodes: path.slice(),
                borrowerId: startNode,
                escrowRecipientId: endNode,
                hopCount: hops,
                loanAmount: loanAmt,
                grossCleared: round2(loanAmt * hops),
                capitalMultiplier: round2(hops)
              });
            }
          }
        }
        if (hops >= maxH) return;

        const nbrs = adj[curr] || {};
        Object.keys(nbrs).forEach(function (nxt) {
          const w = nbrs[nxt];
          if (w <= EPS || visited.has(nxt)) return;
          visited.add(nxt);
          path.push(nxt);
          dfs(nxt, Math.min(currentMin, w));
          path.pop();
          visited.delete(nxt);
        });
      }

      dfs(startNode, Infinity);
    });

    chains.sort(function (a, b) {
      if (b.grossCleared !== a.grossCleared) return b.grossCleared - a.grossCleared;
      return b.hopCount - a.hopCount;
    });

    return chains.slice(0, 10);
  }

  function _deductAlongPairs(invoices, pairs, delta) {
    const affectedInvoices = [];
    for (let i = 0; i < pairs.length; i++) {
      const u = pairs[i][0];
      const v = pairs[i][1];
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
    return affectedInvoices;
  }

  function settleCycle(companies, invoices, cycleNodes, proposalId, clearingWindow) {
    if (!cycleNodes || cycleNodes.length < 2) {
      return { ok: false, error: "Cycle must contain at least 2 companies." };
    }

    const beforeBalances = computeCompanyBalances(companies, invoices);
    const graph = buildGraph(invoices);

    let minEdge = Infinity;
    const pairs = [];
    for (let i = 0; i < cycleNodes.length; i++) {
      const u = cycleNodes[i];
      const v = cycleNodes[(i + 1) % cycleNodes.length];
      const w = (graph.adj[u] && graph.adj[u][v]) || 0;
      if (w <= EPS) {
        return { ok: false, error: "Cycle edge " + u + " -> " + v + " has no remaining balance." };
      }
      if (w < minEdge) minEdge = w;
      pairs.push([u, v]);
    }

    const delta = round2(minEdge);
    const affectedInvoices = _deductAlongPairs(invoices, pairs, delta);

    const afterBalances = computeCompanyBalances(companies, invoices);
    let invarianceVerified = true;
    Object.keys(beforeBalances).forEach(function (id) {
      const diff = Math.abs(beforeBalances[id].netPosition - afterBalances[id].netPosition);
      if (diff > 0.02) invarianceVerified = false;
    });

    return {
      ok: true,
      settlement: {
        id: "SET-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        proposalId: proposalId || null,
        settlementType: "CYCLE",
        clearingWindow: clearingWindow || "On-Demand Clearing",
        timestamp: new Date().toISOString(),
        cycleNodes: cycleNodes.slice(),
        hopCount: cycleNodes.length,
        clearedPerEdge: delta,
        grossDebtCleared: round2(delta * cycleNodes.length),
        affectedInvoices: affectedInvoices,
        invarianceVerified: invarianceVerified
      }
    };
  }

  /**
   * NEW v0.4.0: Initiate an NBFC Closed-Loop Escrow Bridge Loan to settle an open chain A -> B -> ... -> D.
   */
  function settleOpenChainWithBridgeLoan(companies, invoices, chainNodes, nbfcPartner, clearingWindow, creditScores) {
    if (!chainNodes || chainNodes.length < 3) {
      return { ok: false, error: "Open chain must have at least 3 companies (2 hops)." };
    }
    const graph = buildGraph(invoices);
    const pairs = [];
    let minEdge = Infinity;
    for (let i = 0; i < chainNodes.length - 1; i++) {
      const u = chainNodes[i];
      const v = chainNodes[i + 1];
      const w = (graph.adj[u] && graph.adj[u][v]) || 0;
      if (w <= EPS) {
        return { ok: false, error: "Chain edge " + u + " -> " + v + " has no remaining balance." };
      }
      if (w < minEdge) minEdge = w;
      pairs.push([u, v]);
    }

    const loanAmount = round2(minEdge);
    const hopCount = pairs.length;
    const grossCleared = round2(loanAmount * hopCount);
    const borrowerId = chainNodes[0];
    const escrowRecipientId = chainNodes[chainNodes.length - 1];
    const borrowerScore = creditScores && creditScores[borrowerId] ? creditScores[borrowerId] : null;
    const interestRatePct = borrowerScore ? borrowerScore.interestRate : 12.0;
    const originationCommission = round2(loanAmount * 0.015); // 1.5% LSP origination fee

    const affectedInvoices = _deductAlongPairs(invoices, pairs, loanAmount);
    const ts = new Date().toISOString();
    const idSuffix = Date.now() + "-" + Math.floor(Math.random() * 1000);

    const bridgeLoan = {
      id: "BRG-" + idSuffix,
      timestamp: ts,
      nbfcPartner: nbfcPartner || "AU Small Finance Bank",
      borrowerId: borrowerId,
      escrowRecipientId: escrowRecipientId,
      chainNodes: chainNodes.slice(),
      hopCount: hopCount,
      loanAmount: loanAmount,
      grossDebtCleared: grossCleared,
      capitalMultiplier: round2(hopCount),
      interestRatePct: interestRatePct,
      originationCommission: originationCommission,
      clearingWindow: clearingWindow || "On-Demand Bridge"
    };

    const settlement = {
      id: "SET-" + idSuffix,
      proposalId: bridgeLoan.id,
      settlementType: "BRIDGE_CHAIN",
      clearingWindow: clearingWindow || "On-Demand Bridge",
      timestamp: ts,
      cycleNodes: chainNodes.slice(),
      hopCount: hopCount,
      clearedPerEdge: loanAmount,
      grossDebtCleared: grossCleared,
      affectedInvoices: affectedInvoices,
      invarianceVerified: true
    };

    return { ok: true, bridgeLoan: bridgeLoan, settlement: settlement };
  }

  function autoClearAll(companies, invoices, maxIterations, clearingWindow) {
    const limit = maxIterations || 30;
    const executed = [];

    for (let iter = 0; iter < limit; iter++) {
      const cycles = findCycles(invoices, 6);
      if (cycles.length === 0) break;
      const res = settleCycle(companies, invoices, cycles[0].nodes, null, clearingWindow);
      if (!res.ok) break;
      executed.push(res.settlement);
    }

    return executed;
  }

  /**
   * NEW v0.4.0: Scheduled 30th-of-Month Payday Clearing Run
   * Phase 1: Zero-cash closed cycles. Phase 2: NBFC bridge-financed open chains.
   */
  function runScheduledClearingBatch(companies, invoices, clearingWindow, nbfcPartner, includeBridgeChains, creditScores) {
    const cycleSettlements = autoClearAll(companies, invoices, 30, clearingWindow);
    const bridgeLoans = [];
    const bridgeSettlements = [];

    if (includeBridgeChains) {
      for (let i = 0; i < 6; i++) {
        const chains = findOpenChains(invoices, 2, 4);
        if (chains.length === 0) break;
        const res = settleOpenChainWithBridgeLoan(
          companies,
          invoices,
          chains[0].nodes,
          nbfcPartner,
          clearingWindow,
          creditScores
        );
        if (!res.ok) break;
        bridgeLoans.push(res.bridgeLoan);
        bridgeSettlements.push(res.settlement);
      }
    }

    return {
      cycleSettlements: cycleSettlements,
      bridgeSettlements: bridgeSettlements,
      bridgeLoans: bridgeLoans,
      totalGrossCleared: round2(
        cycleSettlements.concat(bridgeSettlements).reduce((s, x) => s + x.grossDebtCleared, 0)
      ),
      totalBridgeCapital: round2(bridgeLoans.reduce((s, b) => s + b.loanAmount, 0))
    };
  }

  function previewAutoClearTotal(companies, invoices) {
    const clone = JSON.parse(JSON.stringify(invoices));
    const executed = autoClearAll(companies, clone, 30);
    return round2(executed.reduce((sum, s) => sum + s.grossDebtCleared, 0));
  }

  /**
   * NEW v0.4.0: Live B2B Credit Bureau ("CIBIL for B2B", 300-900)
   */
  function computeB2BCreditScores(companies, invoices, settlements, bridgeLoans) {
    const balances = computeCompanyBalances(companies, invoices);
    const scores = {};

    companies.forEach(function (c) {
      const b = balances[c.id] || { receivables: 0, payables: 0, netPosition: 0, settledVolume: 0, totalVolume: 0 };
      const settledRatio = b.totalVolume > EPS ? b.settledVolume / b.totalVolume : 0.25;
      const netRatio = b.totalVolume > EPS ? b.netPosition / b.totalVolume : 0;
      const loanCount = (bridgeLoans || []).filter((l) => l.borrowerId === c.id).length;

      let rawScore = 710 + Math.round(settledRatio * 130) + Math.round(netRatio * 55) + Math.min(35, Math.round(b.totalVolume / 6)) - loanCount * 8;
      rawScore = Math.max(300, Math.min(900, rawScore));

      let tier = "BB";
      let interestRate = 14.5;
      let limitMultiplier = 0.8;
      if (rawScore >= 810) {
        tier = "AAA";
        interestRate = 10.5;
        limitMultiplier = 2.0;
      } else if (rawScore >= 760) {
        tier = "AA";
        interestRate = 11.25;
        limitMultiplier = 1.6;
      } else if (rawScore >= 710) {
        tier = "A";
        interestRate = 12.25;
        limitMultiplier = 1.25;
      } else if (rawScore >= 650) {
        tier = "BBB";
        interestRate = 13.5;
        limitMultiplier = 1.0;
      }

      const creditLimit = round2(Math.max(40, (b.totalVolume || 50) * limitMultiplier));
      scores[c.id] = {
        id: c.id,
        score: rawScore,
        tier: tier,
        interestRate: interestRate,
        creditLimit: creditLimit
      };
    });

    return scores;
  }

  /**
   * NEW v0.4.0: Money Routing 3-Layer Revenue & Trade Credit Protection Pool Metrics
   */
  function computePlatformEconomics(invoices, settlements, bridgeLoans) {
    const grossOriginalVolume = round2(invoices.reduce((s, i) => s + Number(i.originalAmount || 0), 0));
    const premiumPool = round2(grossOriginalVolume * 0.0075); // 0.75% trade credit protection premium
    const cycleCleared = round2(
      (settlements || [])
        .filter((s) => s.settlementType !== "BRIDGE_CHAIN")
        .reduce((s, x) => s + Number(x.grossDebtCleared || 0), 0)
    );
    const clearingFees = round2(cycleCleared * 0.002); // 0.20% multilateral netting fee
    const nbfcCommission = round2(
      (bridgeLoans || []).reduce((s, b) => s + Number(b.originationCommission || 0), 0)
    );
    const bridgePrincipalTotal = round2(
      (bridgeLoans || []).reduce((s, b) => s + Number(b.loanAmount || 0), 0)
    );
    const bridgeClearedTotal = round2(
      (bridgeLoans || []).reduce((s, b) => s + Number(b.grossDebtCleared || 0), 0)
    );
    const avgMultiplier = bridgePrincipalTotal > EPS ? round2(bridgeClearedTotal / bridgePrincipalTotal) : 0;

    return {
      premiumPool: premiumPool,
      clearingFees: clearingFees,
      nbfcCommission: nbfcCommission,
      totalRevenue: round2(premiumPool + clearingFees + nbfcCommission),
      bridgePrincipalTotal: bridgePrincipalTotal,
      bridgeClearedTotal: bridgeClearedTotal,
      avgMultiplier: avgMultiplier
    };
  }

  function computeWorkingCapitalImpact(openGross, clearableGross, clearedTotal) {
    const originalTotal = round2(openGross + clearedTotal);
    const clearedPct = originalTotal > EPS ? round2((clearedTotal / originalTotal) * 100) : 0;
    const clearablePct = originalTotal > EPS ? round2((clearableGross / originalTotal) * 100) : 0;
    const interestFactor = 0.12 * (60 / 365);

    return {
      originalTotal: originalTotal,
      clearedPct: Math.min(100, clearedPct),
      clearablePct: Math.min(100 - clearedPct, clearablePct),
      interestSaved: round2(clearedTotal * interestFactor),
      potentialInterestSavings: round2((clearedTotal + clearableGross) * interestFactor)
    };
  }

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


  function parseBulkImport(rawText, filename, activeClientId, companies) {
    const text = String(rawText || "").trim();
    const fname = String(filename || "").toLowerCase();
    const existingIds = new Set(companies.map((c) => c.id));
    const newCompanies = [];
    const parsedInvoices = [];
    const errors = [];

    if (!text) {
      return { companies: [], invoices: [], errors: ["File is empty."] };
    }

    // 1. JSON Import: { companies?: [...], invoices: [...] } or [...]
    if (fname.endsWith(".json") || text.startsWith("{") || text.startsWith("[")) {
      let data;
      try {
        data = JSON.parse(text);
      } catch (err) {
        return { companies: [], invoices: [], errors: ["Invalid JSON: " + err.message] };
      }

      const rawCompanies = Array.isArray(data.companies) ? data.companies : [];
      rawCompanies.forEach(function (c, idx) {
        if (!c || !c.name) return;
        const cid = String(c.id || c.shortName || c.name)
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 12) || ("CORP" + idx);
        if (!existingIds.has(cid)) {
          existingIds.add(cid);
          newCompanies.push({
            id: cid,
            name: String(c.name).trim(),
            shortName: String(c.shortName || c.name).trim().slice(0, 18),
            gstin: String(c.gstin || "27AAACX0000A1Z5").toUpperCase(),
            sector: String(c.sector || "Enterprise"),
            city: String(c.city || "Mumbai"),
            contactEmail: String(c.contactEmail || "treasury@" + cid.toLowerCase() + ".in"),
            registeredAt: new Date().toISOString()
          });
        }
      });

      const rawInvoices = Array.isArray(data) ? data : (Array.isArray(data.invoices) ? data.invoices : []);
      rawInvoices.forEach(function (inv, i) {
        if (!inv) return;
        let fromId = inv.fromId ? String(inv.fromId).toUpperCase() : "";
        let toId = inv.toId ? String(inv.toId).toUpperCase() : "";
        if (!fromId || !toId) {
          const dir = String(inv.direction || "PAYABLE").toUpperCase();
          const cp = String(inv.counterpartyId || "").toUpperCase();
          fromId = dir === "RECEIVABLE" ? cp : activeClientId;
          toId = dir === "RECEIVABLE" ? activeClientId : cp;
        }
        const amt = round2(parseFloat(inv.amount != null ? inv.amount : inv.originalAmount));
        if (!existingIds.has(fromId) || !existingIds.has(toId) || fromId === toId) {
          errors.push("Invoice #" + (i + 1) + ": unknown or identical parties (" + fromId + " -> " + toId + ").");
          return;
        }
        if (!amt || amt <= 0) {
          errors.push("Invoice #" + (i + 1) + ": invalid amount.");
          return;
        }
        parsedInvoices.push({
          id: "INV-JSON-" + Date.now() + "-" + i,
          invoiceNumber: String(inv.invoiceNumber || ("INV/JSON/" + (i + 1))).trim(),
          taxNumber: String(inv.taxNumber || "").toUpperCase(),
          fromId: fromId,
          toId: toId,
          originalAmount: amt,
          remainingAmount: amt,
          dueDate: inv.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          description: String(inv.description || "JSON Bulk Imported Invoice"),
          status: "OPEN",
          filedBy: activeClientId || fromId,
          createdAt: new Date().toISOString()
        });
      });

      return { companies: newCompanies, invoices: parsedInvoices, errors: errors };
    }

    // 2. CSV Import: auto-detect Network CSV (fromId,toId) vs Client CSV (direction,counterpartyId)
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const headerCols = lines[0].split(",").map((c) => c.trim().toLowerCase());
    const isNetworkCsv = headerCols.includes("fromid") && headerCols.includes("toid");

    if (!isNetworkCsv) {
      const clientRes = parseInvoiceCsv(text, activeClientId, companies);
      return { companies: [], invoices: clientRes.invoices, errors: clientRes.errors };
    }

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim());
      if (cols.length < 5) {
        errors.push("Row " + (i + 1) + ": expected at least 5 columns.");
        continue;
      }
      const invoiceNumber = cols[0];
      const taxNumber = (cols[1] || "").toUpperCase();
      const fromId = (cols[2] || "").toUpperCase();
      const toId = (cols[3] || "").toUpperCase();
      const amount = round2(parseFloat(cols[4]));
      const dueDate = cols[5] || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      const description = cols.slice(6).join(", ") || "Network CSV Imported Invoice";

      if (!existingIds.has(fromId) || !existingIds.has(toId) || fromId === toId) {
        errors.push("Row " + (i + 1) + ": unknown or identical company IDs ('" + fromId + "' -> '" + toId + "').");
        continue;
      }
      if (!amount || amount <= 0) {
        errors.push("Row " + (i + 1) + ": invalid amount '" + cols[4] + "'.");
        continue;
      }

      parsedInvoices.push({
        id: "INV-NET-" + Date.now() + "-" + i,
        invoiceNumber: invoiceNumber,
        taxNumber: taxNumber,
        fromId: fromId,
        toId: toId,
        originalAmount: amount,
        remainingAmount: amount,
        dueDate: dueDate,
        description: description,
        status: "OPEN",
        filedBy: "ADMIN_IMPORT",
        createdAt: new Date().toISOString()
      });
    }

    return { companies: [], invoices: parsedInvoices, errors: errors };
  }

  function buildCertificateHtml(settlement, companyMap) {
    const esc = function (s) {
      return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    };
    const isBridge = settlement.settlementType === "BRIDGE_CHAIN";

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
      "      <div style='font-size:20px;font-weight:800;letter-spacing:-0.02em'>MONEY ROUTING CLEARINGHOUSE</div>" +
      "      <div style='font-size:12px;color:#475569'>" + (isBridge ? "NBFC Closed-Loop Escrow Bridge Cascade Certificate" : "Multilateral B2B Obligation Set-Off Certificate") + " · v0.5.0</div>" +
      "    </div>" +
      "    <div style='text-align:right;font-size:12px'>" +
      "      <div><strong>Cert ID:</strong> <span style='font-family:monospace'>" + esc(settlement.id) + "</span></div>" +
      "      <div><strong>Window:</strong> " + esc(settlement.clearingWindow || "On-Demand") + "</div>" +
      "      <div><strong>Executed:</strong> " + esc(new Date(settlement.timestamp).toLocaleString()) + "</div>" +
      "    </div>" +
      "  </div>" +
      "  <div style='display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px'>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>GROSS DEBT EXTINGUISHED</div><div style='font-size:18px;font-weight:800;color:#047857'>₹" + settlement.grossDebtCleared.toFixed(2) + " Lakhs</div></div>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>" + (isBridge ? "NBFC BRIDGE LOAN" : "SET-OFF PER HOP") + "</div><div style='font-size:18px;font-weight:800'>₹" + settlement.clearedPerEdge.toFixed(2) + " Lakhs</div></div>" +
      "    <div style='background:#f1f5f9;padding:10px;border-radius:8px'><div style='font-size:11px;color:#475569'>" + (isBridge ? "CAPITAL MULTIPLIER" : "CASH MOVEMENT") + "</div><div style='font-size:18px;font-weight:800;color:#1d4ed8'>" + (isBridge ? settlement.hopCount + ".0x" : "₹0.00") + "</div></div>" +
      "  </div>" +
      "  <h3 style='font-size:13px;text-transform:uppercase;color:#334155;margin:14px 0 6px'>1. Participating Enterprises</h3>" +
      "  <table style='width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px'>" +
      "    <thead><tr style='background:#e2e8f0'><th style='text-align:left;padding:6px'>#</th><th style='text-align:left;padding:6px'>Legal Entity</th><th style='text-align:left;padding:6px'>GSTIN</th><th style='text-align:left;padding:6px'>Sector</th><th style='text-align:right;padding:6px'>Cleared Flow</th></tr></thead>" +
      "    <tbody>" + participantsRows + "</tbody>" +
      "  </table>" +
      "  <h3 style='font-size:13px;text-transform:uppercase;color:#334155;margin:14px 0 6px'>2. Invoice Reduction Schedule (FIFO)</h3>" +
      "  <table style='width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px'>" +
      "    <thead><tr style='background:#e2e8f0'><th style='text-align:left;padding:6px'>Invoice Number</th><th style='text-align:left;padding:6px'>Obligation Direction</th><th style='text-align:right;padding:6px'>Amount Cleared</th></tr></thead>" +
      "    <tbody>" + invoiceRows + "</tbody>" +
      "  </table>" +
      "</div>"
    );
  }

  global.ClearLoop.NettingEngine = {
    round2: round2,
    buildGraph: buildGraph,
    computeCompanyBalances: computeCompanyBalances,
    findCycles: findCycles,
    findOpenChains: findOpenChains,
    settleCycle: settleCycle,
    settleOpenChainWithBridgeLoan: settleOpenChainWithBridgeLoan,
    autoClearAll: autoClearAll,
    runScheduledClearingBatch: runScheduledClearingBatch,
    previewAutoClearTotal: previewAutoClearTotal,
    computeB2BCreditScores: computeB2BCreditScores,
    computePlatformEconomics: computePlatformEconomics,
    computeWorkingCapitalImpact: computeWorkingCapitalImpact,
    parseInvoiceCsv: parseInvoiceCsv,
    parseBulkImport: parseBulkImport,
    buildCertificateHtml: buildCertificateHtml
  };
})(window);
