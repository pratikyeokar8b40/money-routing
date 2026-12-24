/* Money Routing v0.7.0 — 4-Agent Autonomous Clearing Pipeline
 * Sequential async orchestration with 500-700ms real-time pacing:
 *   Agent 1: Verification Agent (auditInvoice)
 *   Agent 2: Liquidity & Netting Agent (findAndClearCycles)
 *   Agent 3: B2B CIBIL & NBFC Underwriting Agent (evaluateCibilAndMatchNBFC)
 *   Agent 4: Collections & Subrogation Agent (generateSubrogationContract)
 */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function round2(v) {
    return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
  }

  function fmtCr(lakhs) {
    return "₹" + (Number(lakhs || 0) / 100).toFixed(2) + " Cr";
  }

  function fmtInr(lakhs) {
    const v = Number(lakhs || 0);
    if (Math.abs(v) >= 100) return "₹" + (v / 100).toFixed(2) + " Cr";
    return "₹" + v.toFixed(1) + " L";
  }

  function nowTime() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  /* ---------------------------------------------------------
     AGENT 1: Verification Agent (auditInvoice)
  ---------------------------------------------------------- */
  function auditInvoice(invoice) {
    const AIClient = global.ClearLoop.AIClient;
    let confidence = typeof invoice.confidence === "number" ? invoice.confidence : (typeof invoice.aiConfidence === "number" ? invoice.aiConfidence : (invoice.taxNumber ? 88 : 0));
    let reason = "Challan matched";

    if (invoice.aiVerdict === "HIGH_RISK") {
      confidence = Math.min(confidence, 25);
      reason = "Blocked by AI Auditor (HIGH_RISK): " + ((invoice.aiFlags && invoice.aiFlags[0]) || "Fraud / compliance anomaly detected");
    } else if (invoice.taxNumber && AIClient && typeof AIClient.validateGstinLocal === "function") {
      const check = AIClient.validateGstinLocal(invoice.taxNumber);
      if (!check.validFormat) {
        confidence = 35;
        reason = "Invalid GSTIN format / missing e-Way bill";
      } else if (!check.validChecksum) {
        confidence = 28;
        reason = "Invalid GSTIN Luhn mod-36 checksum (" + (check.message || "checksum mismatch") + ")";
      }
    }
    if (invoice.missingDocs) {
      confidence = Math.min(confidence, 68);
      reason = "Delivery challan signature missing";
    }

    const approved = confidence >= 85;
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      confidence: confidence,
      approved: approved,
      status: approved ? "VERIFIED" : "PENDING_VERIFICATION",
      log: approved
        ? "Audited " + invoice.invoiceNumber + " — " + reason + ". Confidence: " + confidence + "%. Unlocked for clearing."
        : "Flagged " + invoice.invoiceNumber + " — Confidence: " + confidence + "%. Auto-dispatched missing-document alert to supplier."
    };
  }

  /* ---------------------------------------------------------
     AGENT 2: Liquidity & Netting Agent (findAndClearCycles)
  ---------------------------------------------------------- */
  async function findAndClearCycles(ctx) {
    const Engine = global.ClearLoop.NettingEngine;
    const state = ctx.state;
    const cMap = ctx.companyMap();
    const clearingWindow = ctx.clearingWindow || "30th Payday Autonomous Run";
    const clearedEdges = [];
    let totalClearedLakhs = 0;
    let loopCount = 0;
    const maxIterations = 25;

    for (let iter = 0; iter < maxIterations; iter++) {
      // Only consider VERIFIED invoices with remainingAmount > 0
      const verifiedOpen = state.invoices.filter(function (inv) {
        return inv.remainingAmount > 0.005 && inv.status !== "PENDING_APPROVAL" && inv.status !== "REJECTED" && inv.verificationStatus === "VERIFIED";
      });
      const cycles = Engine.findCycles(verifiedOpen, 6);
      if (!cycles.length) break;

      const best = cycles[0];
      const names = best.nodes.map(function (id) { return cMap[id] ? cMap[id].shortName : id; });
      ctx.setHighlight({ nodes: best.nodes, mode: "cycle" });
      ctx.log("NETTING", "info", "DFS loop locked: " + names.join(" → ") + " → " + names[0] + " (bottleneck " + fmtInr(best.minEdge) + "). Executing ₹0-cash set-off...");
      ctx.onUpdate();
      await sleep(ctx.stepDelay || 600);

      const res = Engine.settleCycle(state.companies, state.invoices, best.nodes, null, clearingWindow);
      if (!res || !res.settlement) break;
      if (Array.isArray(res.invoices)) state.invoices = res.invoices;

      loopCount += 1;
      totalClearedLakhs = round2(totalClearedLakhs + res.settlement.grossDebtCleared);
      state.settlements.unshift(res.settlement);

      // Mark zeroed invoices as CLEARED_BY_NETTING and record emerald overlay edges
      for (let h = 0; h < best.nodes.length; h++) {
        const u = best.nodes[h];
        const v = best.nodes[(h + 1) % best.nodes.length];
        clearedEdges.push({ fromId: u, toId: v, amount: best.minEdge, kind: "CLEARED_BY_NETTING" });
      }
      state.invoices.forEach(function (inv) {
        if (inv.remainingAmount <= 0.005 && inv.status === "SETTLED" && !inv.clearingBadge) {
          inv.clearingBadge = "CLEARED_BY_NETTING";
        }
      });

      ctx.setOverlayEdges(clearedEdges.slice());
      ctx.onUpdate();
    }

    const nettingFeeLakhs = round2(totalClearedLakhs * 0.003); // 0.3% netting fee
    ctx.setHighlight(null);

    if (loopCount > 0) {
      ctx.log(
        "NETTING",
        "success",
        "Cleared " + loopCount + " closed loop(s) totaling " + fmtInr(totalClearedLakhs) + " (" + fmtCr(totalClearedLakhs) + ") with ₹0 capital · Netting fee earned (0.3%): " + fmtInr(nettingFeeLakhs) + "."
      );
    } else {
      ctx.log("NETTING", "info", "No remaining closed loops among VERIFIED invoices. Passing open-chain receivables to Agent 3.");
    }

    const remainingVerified = state.invoices.filter(function (inv) {
      return inv.remainingAmount > 0.005 && inv.status !== "PENDING_APPROVAL" && inv.status !== "REJECTED" && inv.verificationStatus === "VERIFIED";
    });

    return {
      loopCount: loopCount,
      totalClearedLakhs: totalClearedLakhs,
      nettingFeeLakhs: nettingFeeLakhs,
      remainingInvoices: remainingVerified,
      overlayEdges: clearedEdges
    };
  }

  /* ---------------------------------------------------------
     AGENT 3: B2B CIBIL & NBFC Underwriting Agent (evaluateCibilAndMatchNBFC)
  ---------------------------------------------------------- */
  async function evaluateCibilAndMatchNBFC(ctx, remainingInvoices, existingOverlays) {
    const Engine = global.ClearLoop.NettingEngine;
    const state = ctx.state;
    const cMap = ctx.companyMap();
    const nbfcPartner = ctx.nbfcPartner || "AU Small Finance Bank";
    const scores = Engine.computeB2BCreditScores(state.companies, state.invoices, state.settlements, state.bridgeLoans);
    const overlays = (existingOverlays || []).slice();
    const settledForSubrogation = [];
    let totalBridgedLakhs = 0;
    let totalInsurancePremiumLakhs = 0;
    let totalNbfcCommissionLakhs = 0;
    let flaggedCount = 0;

    if (!remainingInvoices.length) {
      ctx.log("CIBIL", "info", "All VERIFIED invoices already extinguished by zero-cash netting. No NBFC bridge required.");
      return { settledInvoices: [], totalBridgedLakhs: 0, insurancePremiumLakhs: 0, nbfcCommissionLakhs: 0, flaggedCount: 0, overlayEdges: overlays };
    }

    for (let i = 0; i < remainingInvoices.length; i++) {
      const inv = remainingInvoices[i];
      const debtor = cMap[inv.fromId] || { id: inv.fromId, name: inv.fromId, shortName: inv.fromId, gstin: "" };
      const creditor = cMap[inv.toId] || { id: inv.toId, name: inv.toId, shortName: inv.toId, gstin: "" };
      const scoreObj = scores[inv.fromId] || { score: 740, tier: "A" };
      const aiUw = debtor.aiUnderwriting || null;
      const aiIntel = debtor.aiCompanyIntel || null;
      const baseCibil = Number(scoreObj.score || 740);
      const aiScore = (aiUw && Number(aiUw.aiCreditScore)) || (aiIntel && Number(aiIntel.b2bCibilScore)) || null;
      const cibilScore = aiScore ? Math.round((baseCibil + aiScore) / 2) : baseCibil;
      const aiBlocked = (aiUw && (aiUw.decision === "DECLINE" || aiUw.decision === "REJECT")) || (aiIntel && aiIntel.nbfcEligible === false);
      const amt = round2(inv.remainingAmount);

      ctx.setHighlight({ nodes: [inv.fromId, inv.toId], mode: "chain" });
      ctx.onUpdate();
      await sleep(ctx.stepDelay || 550);

      if (cibilScore >= 750 && !aiBlocked) {
        const insPrem = round2(amt * 0.015); // 1.5% insurance premium
        const nbfcComm = round2(amt * 0.008); // 0.8% NBFC commission
        totalBridgedLakhs = round2(totalBridgedLakhs + amt);
        totalInsurancePremiumLakhs = round2(totalInsurancePremiumLakhs + insPrem);
        totalNbfcCommissionLakhs = round2(totalNbfcCommissionLakhs + nbfcComm);

        inv.remainingAmount = 0;
        inv.status = "INSURED_PAID";
        inv.clearingBadge = "INSURED_PAID";

        const ts = new Date().toISOString();
        const bridgeId = "BRG-" + Math.random().toString(36).slice(2, 6).toUpperCase();
        const stlId = "STL-" + Math.random().toString(36).slice(2, 6).toUpperCase();

        state.bridgeLoans.unshift({
          id: bridgeId,
          nbfcPartner: nbfcPartner,
          borrowerId: inv.fromId,
          escrowRecipientId: inv.toId,
          chainNodes: [inv.fromId, inv.toId],
          hopCount: 1,
          loanAmount: amt,
          grossDebtCleared: amt,
          capitalMultiplier: 1.0,
          interestRatePct: 1.2,
          originationCommission: nbfcComm,
          clearingWindow: ctx.clearingWindow || "30th Payday Autonomous Run",
          timestamp: ts
        });

        state.settlements.unshift({
          id: stlId,
          proposalId: null,
          settlementType: "NBFC_INSURED_BRIDGE",
          clearingWindow: ctx.clearingWindow || "30th Payday Autonomous Run",
          cycleNodes: [inv.fromId, inv.toId],
          hopCount: 1,
          clearedPerEdge: amt,
          grossDebtCleared: amt,
          affectedInvoices: [{ id: inv.id, invoiceNumber: inv.invoiceNumber, fromId: inv.fromId, toId: inv.toId, amountCleared: amt }],
          invarianceVerified: true,
          timestamp: ts
        });

        overlays.push({ fromId: inv.fromId, toId: inv.toId, amount: amt, kind: "INSURED_PAID" });
        ctx.setOverlayEdges(overlays.slice());

        ctx.log(
          "CIBIL",
          "blue",
          debtor.shortName + " CIBIL " + cibilScore + "/900 (≥750) — Matched " + nbfcPartner + " @ 1.2% bridge rate for " + inv.invoiceNumber + " (" + fmtInr(amt) + "). Status: INSURED_PAID · Ins. Premium (1.5%): " + fmtInr(insPrem) + " · NBFC Comm (0.8%): " + fmtInr(nbfcComm) + "."
        );

        settledForSubrogation.push({
          invoice: inv,
          debtor: debtor,
          creditor: creditor,
          amountLakhs: amt,
          cibilScore: cibilScore,
          nbfcPartner: nbfcPartner,
          insurancePremiumLakhs: insPrem,
          nbfcCommissionLakhs: nbfcComm
        });
      } else {
        flaggedCount += 1;
        inv.clearingBadge = "MANUAL_REVIEW";
        ctx.log(
          "CIBIL",
          "warn",
          debtor.shortName + " CIBIL " + cibilScore + "/900 (<750) — Flagged " + inv.invoiceNumber + " (" + fmtInr(amt) + ") for manual high-risk collateral review."
        );
      }
      ctx.onUpdate();
    }

    ctx.setHighlight(null);
    return {
      settledInvoices: settledForSubrogation,
      totalBridgedLakhs: totalBridgedLakhs,
      insurancePremiumLakhs: totalInsurancePremiumLakhs,
      nbfcCommissionLakhs: totalNbfcCommissionLakhs,
      flaggedCount: flaggedCount,
      overlayEdges: overlays
    };
  }

  /* ---------------------------------------------------------
     AGENT 4: Collections & Subrogation Agent (generateSubrogationContract)
  ---------------------------------------------------------- */
  function generateSubrogationContract(item) {
    const code = Math.floor(1000 + Math.random() * 9000);
    return {
      contractId: "SUB-" + code,
      invoiceNumber: item.invoice.invoiceNumber,
      invoiceId: item.invoice.id,
      debtor: item.debtor.name || item.debtor.shortName,
      debtorShort: item.debtor.shortName,
      debtorGstin: item.debtor.gstin || "",
      creditor: item.creditor.name || item.creditor.shortName,
      creditorShort: item.creditor.shortName,
      creditorGstin: item.creditor.gstin || "",
      amountLakhs: item.amountLakhs,
      amountCr: (item.amountLakhs / 100).toFixed(2),
      cibilScore: item.cibilScore,
      nbfcPartner: item.nbfcPartner,
      nbfcRate: "1.2%",
      insurancePremiumPct: "1.5%",
      nbfcCommissionPct: "0.8%",
      latePenalty: "1.75%/mo",
      autoIntercept: true,
      timestamp: new Date().toISOString()
    };
  }

  /* ---------------------------------------------------------
     MASTER SEQUENTIAL 4-AGENT PIPELINE
  ---------------------------------------------------------- */
  async function runAutonomousPipeline(ctx) {
    const delayMs = ctx.stepDelay || 580;
    const state = ctx.state;
    if (!Array.isArray(state.subrogationContracts)) state.subrogationContracts = [];

    ctx.onStage(1);
    ctx.log("SYSTEM", "info", "Initiating 30th-of-Month 4-Agent Autonomous Clearing Pipeline...");
    await sleep(delayMs);

    // --- AGENT 1: VERIFICATION ---
    const openInvoices = state.invoices.filter(function (inv) { return inv.remainingAmount > 0.005 && inv.status !== "REJECTED"; });
    if (!openInvoices.length) {
      ctx.log("VERIFY", "warn", "No open invoices in pool. Click 'Reset Demo Pool' to reload the 16-invoice clearing graph.");
      ctx.onStage(0);
      return { contracts: [], summary: { verified: 0, flagged: 0, nettedLakhs: 0, nettingFeeLakhs: 0, bridgedLakhs: 0, insurancePremiumLakhs: 0, nbfcCommissionLakhs: 0 } };
    }

    let verifiedCount = 0;
    let verifyFlagged = 0;
    // Batch-log individual audits smoothly (show up to 6 individually + summarize rest if large)
    for (let i = 0; i < openInvoices.length; i++) {
      const inv = openInvoices[i];
      if (inv.status === "PENDING_APPROVAL" || !inv.verificationStatus || inv.verificationStatus === "PENDING_VERIFICATION") {
        const res = auditInvoice(inv);
        inv.verificationStatus = res.status;
        inv.confidence = res.confidence;
        if (res.approved) {
          if (inv.status === "PENDING_APPROVAL") inv.status = "OPEN";
          verifiedCount += 1;
        } else {
          verifyFlagged += 1;
        }
        if (i < 6 || !res.approved) {
          ctx.log("VERIFY", res.approved ? "success" : "warn", res.log);
          ctx.onUpdate();
          await sleep(Math.min(delayMs, 260));
        }
      } else if (inv.verificationStatus === "VERIFIED") {
        verifiedCount += 1;
      }
    }
    if (openInvoices.length > 6) {
      ctx.log("VERIFY", "success", "Verification complete — " + verifiedCount + " invoice(s) VERIFIED (≥85% confidence), " + verifyFlagged + " flagged.");
    }
    ctx.onUpdate();
    await sleep(delayMs);

    // --- AGENT 2: LIQUIDITY & NETTING ---
    ctx.onStage(2);
    const netRes = await findAndClearCycles(ctx);
    ctx.onUpdate();
    await sleep(delayMs);

    // --- AGENT 3: B2B CIBIL & NBFC UNDERWRITING ---
    ctx.onStage(3);
    const uwRes = await evaluateCibilAndMatchNBFC(ctx, netRes.remainingInvoices, netRes.overlayEdges);
    ctx.onUpdate();
    await sleep(delayMs);

    // --- AGENT 4: COLLECTIONS & SUBROGATION ---
    ctx.onStage(4);
    const contracts = [];
    for (let j = 0; j < uwRes.settledInvoices.length; j++) {
      const contract = generateSubrogationContract(uwRes.settledInvoices[j]);
      contracts.push(contract);
      state.subrogationContracts.unshift(contract);
      ctx.log(
        "SUBROGATION",
        "purple",
        "Issued Subrogation Contract " + contract.contractId + " against " + contract.debtorShort + " (" + fmtInr(contract.amountLakhs) + ", NBFC @ " + contract.nbfcRate + ", Late Penalty " + contract.latePenalty + "). Auto-intercept active on future receivables."
      );
      ctx.onUpdate();
      await sleep(Math.min(delayMs, 420));
    }

    if (!contracts.length) {
      ctx.log("SUBROGATION", "info", "No NBFC payouts required subrogation contracts in this run.");
    }

    const totalRevenueLakhs = round2(netRes.nettingFeeLakhs + uwRes.insurancePremiumLakhs + uwRes.nbfcCommissionLakhs);
    ctx.log(
      "SYSTEM",
      "success",
      "Autonomous Clearing Complete · Netted: " + fmtInr(netRes.totalClearedLakhs) + " (₹0 cash) · NBFC Insured: " + fmtInr(uwRes.totalBridgedLakhs) + " · Platform Revenue: " + fmtInr(totalRevenueLakhs) + " · Contracts: " + contracts.length + "."
    );

    ctx.onStage(5);
    return {
      contracts: contracts,
      summary: {
        verified: verifiedCount,
        flagged: verifyFlagged + uwRes.flaggedCount,
        nettedLakhs: netRes.totalClearedLakhs,
        nettingFeeLakhs: netRes.nettingFeeLakhs,
        bridgedLakhs: uwRes.totalBridgedLakhs,
        insurancePremiumLakhs: uwRes.insurancePremiumLakhs,
        nbfcCommissionLakhs: uwRes.nbfcCommissionLakhs,
        totalRevenueLakhs: totalRevenueLakhs
      }
    };
  }

  global.ClearLoop.AgentOrchestrator = {
    auditInvoice: auditInvoice,
    findAndClearCycles: findAndClearCycles,
    evaluateCibilAndMatchNBFC: evaluateCibilAndMatchNBFC,
    generateSubrogationContract: generateSubrogationContract,
    runAutonomousPipeline: runAutonomousPipeline,
    nowTime: nowTime
  };
})(window);
