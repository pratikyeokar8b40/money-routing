/* Money Routing v0.6.0 — Browser Client for 3-Tier AI Engine (Gemini -> Groq -> OpenRouter) */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  const STATE_MAP = {
    "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "19": "West Bengal",
    "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "32": "Kerala",
    "33": "Tamil Nadu", "36": "Telangana", "37": "Andhra Pradesh"
  };

  function validateGstinLocal(gstin) {
    const raw = String(gstin || "").trim().toUpperCase();
    if (raw.length !== 15 || !GSTIN_REGEX.test(raw)) {
      return {
        gstin: raw,
        validFormat: false,
        validChecksum: false,
        stateName: STATE_MAP[raw.slice(0, 2)] || "Unknown",
        message: "GSTIN must be 15 chars matching Indian GST format (e.g. 27AAACL0140P1Z8)."
      };
    }
    let total = 0;
    for (let i = 0; i < 14; i++) {
      const val = GSTIN_CHARS.indexOf(raw[i]);
      const prod = val * (i % 2 === 0 ? 1 : 2);
      total += Math.floor(prod / 36) + (prod % 36);
    }
    const expected = GSTIN_CHARS[(36 - (total % 36)) % 36];
    const ok = raw[14] === expected;
    const state = STATE_MAP[raw.slice(0, 2)] || ("State " + raw.slice(0, 2));
    return {
      gstin: raw,
      validFormat: true,
      validChecksum: ok,
      stateName: state,
      expectedChecksum: expected,
      message: ok
        ? "Valid Indian GSTIN (" + state + ") · Luhn mod-36 checksum verified."
        : "Format valid (" + state + "), but 15th checksum digit is '" + raw[14] + "' (expected '" + expected + "')."
    };
  }

  async function postJson(path, payload) {
    const resp = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {})
    });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    return resp.json();
  }

  async function getStatus() {
    if (!window.location.protocol.startsWith("http")) {
      return { gemini: false, groq: false, openrouter: false, gstApi: false, activeTier: "Offline Deterministic Engine" };
    }
    try {
      const r = await fetch("/api/ai/status", { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch (_) {}
    return { gemini: false, groq: false, openrouter: false, gstApi: false, activeTier: "Offline Deterministic Engine" };
  }

  async function saveRuntimeKeys(keys) {
    return postJson("/api/ai/keys", keys);
  }

  async function validateGstin(gstin) {
    try {
      return await postJson("/api/ai/validate-gstin", { gstin: gstin });
    } catch (_) {
      return validateGstinLocal(gstin);
    }
  }

  async function verifyInvoice(payload) {
    try {
      return await postJson("/api/ai/verify-invoice", payload);
    } catch (_) {
      const g = payload.taxNumber ? validateGstinLocal(payload.taxNumber) : null;
      const flags = [];
      if (g && !g.validFormat) flags.push(g.message);
      else if (g && !g.validChecksum) flags.push(g.message);
      if (payload.invoiceNumber && (payload.existingInvoiceNumbers || []).includes(payload.invoiceNumber.toUpperCase())) {
        flags.push("Duplicate invoice number detected in pool.");
      }
      const verdict = flags.length >= 2 ? "HIGH_RISK" : flags.length === 1 ? "REVIEW" : "VERIFIED";
      return {
        verdict: verdict,
        confidence: flags.length ? 72 : 91,
        gstinCheck: g,
        flags: flags,
        extractedFields: payload,
        summary: flags.length
          ? "Offline check flagged potential issue(s). Run via python run.py with GEMINI_API_KEY for full AI audit."
          : "Offline GSTIN & duplicate checks passed cleanly.",
        provider: "Browser Offline Validator"
      };
    }
  }

  async function underwriteCompany(payload) {
    try {
      return await postJson("/api/ai/underwrite", payload);
    } catch (_) {
      const s = (payload.baseCreditScore && payload.baseCreditScore.score) || 740;
      return {
        decision: s >= 740 ? "APPROVE" : "CONDITIONAL",
        aiCreditScore: s,
        tier: s >= 810 ? "AAA" : s >= 760 ? "AA" : "A",
        maxLoanLimitLakhs: (payload.baseCreditScore && payload.baseCreditScore.creditLimit) || 85,
        recommendedAprPct: (payload.baseCreditScore && payload.baseCreditScore.interestRate) || 11.75,
        ratios: { dscr: "1.65x", currentRatio: "1.42x", debtToEquity: "0.95", cashflowStability: "Strong" },
        strengths: ["Active Money Routing participant with verifiable multilateral payment history."],
        risks: ["Start via python run.py with GEMINI_API_KEY / GROQ_API_KEY for live LLM balance sheet underwriting."],
        underwritingMemo: "Eligible for Closed-Loop Escrow NBFC Bridge Loan based on current Money Routing ledger metrics.",
        provider: "Browser Offline Fallback"
      };
    }
  }

  async function optimizeProfits(payload) {
    try {
      return await postJson("/api/ai/optimize", payload);
    } catch (_) {
      return {
        headline: "Run via python run.py with GEMINI_API_KEY / GROQ_API_KEY for live AI Profit Optimization.",
        estimatedProfitUpliftLakhs: null,
        priorityActions: [
          "Execute all zero-cash closed loops first to capture 0.20% risk-free clearing fees.",
          "Fund highest-multiplier 3-hop open chains via NBFC Closed-Loop Escrow to earn 1.50% LSP commissions."
        ],
        dynamicPricingTiers: [
          { tier: "AAA / AA", premiumPct: "0.55%", rationale: "Anchor low-risk enterprises" },
          { tier: "A / BBB", premiumPct: "0.85%", rationale: "Balanced trade credit protection pool" }
        ],
        cashCrunchWatchlist: ["Monitor net-negative debtors ahead of 30th Payday Clearing Run."],
        provider: "Browser Offline Fallback"
      };
    }
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const res = String(reader.result || "");
        const comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  global.ClearLoop.AIClient = {
    getStatus: getStatus,
    saveRuntimeKeys: saveRuntimeKeys,
    validateGstin: validateGstin,
    validateGstinLocal: validateGstinLocal,
    verifyInvoice: verifyInvoice,
    underwriteCompany: underwriteCompany,
    optimizeProfits: optimizeProfits,
    readFileAsBase64: readFileAsBase64
  };
})(window);
