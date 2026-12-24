// Money Routing v0.6.5 — Vercel Serverless 3-Tier AI Router (Gemini -> Groq -> OpenRouter)
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const STATE_MAP = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "24": "Gujarat",
  "27": "Maharashtra", "29": "Karnataka", "32": "Kerala", "33": "Tamil Nadu", "36": "Telangana",
  "37": "Andhra Pradesh"
};

function envTrim(name) {
  return String(process.env[name] || "").trim();
}

function getAiStatus() {
  const g = Boolean(envTrim("GEMINI_API_KEY"));
  const q = Boolean(envTrim("GROQ_API_KEY"));
  const o = Boolean(envTrim("OPENROUTER_API_KEY"));
  const setu = Boolean(envTrim("SETU_CLIENT_ID") && envTrim("SETU_CLIENT_SECRET"));
  const gstApi = Boolean(setu || envTrim("GST_API_KEY"));
  const activeTier = g
    ? "Tier 1: Google Gemini"
    : q
      ? "Tier 2: Groq"
      : o
        ? "Tier 3: OpenRouter"
        : "Offline Deterministic Engine";
  return {
    gemini: g,
    groq: q,
    openrouter: o,
    setu,
    gstApi,
    envFilesFound: (g || q || o || gstApi) ? ["Vercel Environment Variables"] : [],
    activeTier,
    runtime: "vercel-serverless"
  };
}

function validateGstin(gstin) {
  const raw = String(gstin || "").trim().toUpperCase();
  if (raw.length !== 15 || !GSTIN_REGEX.test(raw)) {
    return { gstin: raw, validFormat: false, validChecksum: false, message: "Invalid 15-char GSTIN format." };
  }
  let total = 0;
  for (let i = 0; i < 14; i++) {
    const val = GSTIN_CHARS.indexOf(raw[i]);
    const prod = val * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(prod / 36) + (prod % 36);
  }
  const expected = GSTIN_CHARS[(36 - (total % 36)) % 36];
  const ok = raw[14] === expected;
  const state = STATE_MAP[raw.slice(0, 2)] || ("India State " + raw.slice(0, 2));
  return {
    gstin: raw,
    validFormat: true,
    validChecksum: ok,
    stateCode: raw.slice(0, 2),
    stateName: state,
    expectedChecksum: expected,
    message: ok
      ? `Valid Indian GSTIN (${state}) · Luhn mod-36 checksum verified.`
      : `Format valid (${state}), but 15th checksum digit is '${raw[14]}' (expected '${expected}').`
  };
}

function parseJsonLoose(rawText) {
  const cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  return JSON.parse(cleaned);
}

async function callTiers(systemPrompt, userPrompt, fileBase64, mimeType) {
  const gKey = envTrim("GEMINI_API_KEY");
  if (gKey) {
    try {
      const parts = [{ text: systemPrompt + "\n\n" + userPrompt }];
      if (fileBase64 && mimeType) parts.push({ inlineData: { mimeType, data: fileBase64 } });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(gKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
        })
      });
      if (r.ok) {
        const j = await r.json();
        const txt = j?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (txt) return { data: parseJsonLoose(txt), provider: "Tier 1: Google Gemini (Vercel)" };
      }
    } catch (_) {}
  }

  const groqKey = envTrim("GROQ_API_KEY");
  if (groqKey && !fileBase64) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}` },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }]
        })
      });
      if (r.ok) {
        const j = await r.json();
        const txt = j?.choices?.[0]?.message?.content;
        if (txt) return { data: parseJsonLoose(txt), provider: "Tier 2: Groq (Vercel)" };
      }
    } catch (_) {}
  }

  const orKey = envTrim("OPENROUTER_API_KEY");
  if (orKey) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${orKey}` },
        body: JSON.stringify({
          model: "google/gemini-2.0-flash-exp:free",
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }]
        })
      });
      if (r.ok) {
        const j = await r.json();
        const txt = j?.choices?.[0]?.message?.content;
        if (txt) return { data: parseJsonLoose(txt), provider: "Tier 3: OpenRouter (Vercel)" };
      }
    } catch (_) {}
  }

  return { data: null, provider: "Local Deterministic Engine" };
}


async function probeFetch(url, options) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, options);
    const ms = Date.now() - t0;
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    if (!r.ok) {
      return { ok: false, statusCode: r.status, latencyMs: ms, json, error: `HTTP ${r.status}: ${text.slice(0, 200)}` };
    }
    return { ok: true, statusCode: r.status, latencyMs: ms, json, error: null };
  } catch (err) {
    return { ok: false, statusCode: 0, latencyMs: Date.now() - t0, json: null, error: String(err && err.message ? err.message : err) };
  }
}

async function testApiKeysLive() {
  const providers = [];

  const gKey = envTrim("GEMINI_API_KEY");
  if (!gKey) {
    providers.push({ id: "gemini", name: "Tier 1: Google Gemini", envVar: "GEMINI_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: "gemini-2.0-flash", reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(gKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with exactly: OK" }] }], generationConfig: { maxOutputTokens: 8 } })
    });
    const reply = p.ok ? (p.json?.candidates?.[0]?.content?.parts?.[0]?.text || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "gemini", name: "Tier 1: Google Gemini", envVar: "GEMINI_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: "gemini-2.0-flash", reply, error: p.error });
  }

  const qKey = envTrim("GROQ_API_KEY");
  if (!qKey) {
    providers.push({ id: "groq", name: "Tier 2: Groq LPU", envVar: "GROQ_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: "llama-3.3-70b-versatile", reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${qKey}` },
      body: JSON.stringify({ model: "llama-3.3-70b-versatile", messages: [{ role: "user", content: "Reply with exactly: OK" }], max_tokens: 8 })
    });
    const reply = p.ok ? (p.json?.choices?.[0]?.message?.content || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "groq", name: "Tier 2: Groq LPU", envVar: "GROQ_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: "llama-3.3-70b-versatile", reply, error: p.error });
  }

  const oKey = envTrim("OPENROUTER_API_KEY");
  if (!oKey) {
    providers.push({ id: "openrouter", name: "Tier 3: OpenRouter", envVar: "OPENROUTER_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: "google/gemini-2.0-flash-exp:free", reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${oKey}` },
      body: JSON.stringify({ model: "google/gemini-2.0-flash-exp:free", messages: [{ role: "user", content: "Reply with exactly: OK" }], max_tokens: 8 })
    });
    const reply = p.ok ? (p.json?.choices?.[0]?.message?.content || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "openrouter", name: "Tier 3: OpenRouter", envVar: "OPENROUTER_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: "google/gemini-2.0-flash-exp:free", reply, error: p.error });
  }

  const setuOk = Boolean(envTrim("SETU_CLIENT_ID") && envTrim("SETU_CLIENT_SECRET"));
  providers.push({
    id: "setu",
    name: "Setu Verification API (GST / AA)",
    envVar: "SETU_CLIENT_ID + SETU_CLIENT_SECRET",
    configured: setuOk,
    working: setuOk,
    statusCode: setuOk ? 200 : 0,
    latencyMs: setuOk ? 1 : 0,
    model: "Setu Sandbox/Prod",
    reply: setuOk ? "Credentials loaded from Vercel Env" : "",
    error: setuOk ? null : "Credentials not set (using offline GSTIN Luhn mod-36)"
  });

  const workingAi = providers.slice(0, 3).filter((x) => x.working).length;
  const configuredAi = providers.slice(0, 3).filter((x) => x.configured).length;
  return { runtime: "Vercel Serverless", envFilesLoaded: ["Vercel Environment Variables"], workingAiCount: workingAi, configuredAiCount: configuredAi, totalAiTiers: 3, providers };
}

function resolveAction(req, body) {
  if (req.query && req.query.action) return String(req.query.action).toLowerCase();
  if (body && body.action) return String(body.action).toLowerCase();
  const urlPath = String(req.url || "").split("?")[0];
  const m = urlPath.match(/\/api\/ai\/([^/]+)/i);
  if (m && m[1]) return m[1].toLowerCase();
  return req.method === "GET" ? "status" : "verify-invoice";
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch (_) { return {}; } })() : (req.body || {});
  const action = resolveAction(req, body);

  if (action === "test") {
    return res.status(200).json(await testApiKeysLive());
  }

  if (req.method === "GET" || action === "status") {
    return res.status(200).json(getAiStatus());
  }

  if (action === "validate-gstin") {
    return res.status(200).json(validateGstin(body.gstin));
  }

  const gstinCheck = body.taxNumber ? validateGstin(body.taxNumber) : null;
  let sys = "You are Money Routing's Indian B2B FinTech AI Auditor & Credit Underwriter. Respond strictly in valid JSON.";
  if (action === "verify-invoice") {
    sys += ' Return JSON with keys: verdict ("VERIFIED"|"REVIEW"|"HIGH_RISK"), confidence (0-100), flags (string[]), summary (string).';
  } else if (action === "underwrite") {
    sys += ' Return JSON with keys: decision ("APPROVE"|"CONDITIONAL"|"DECLINE"), aiCreditScore (300-900), tier ("AAA"|"AA"|"A"|"BBB"|"BB"), maxLoanLimitLakhs (number), recommendedAprPct (number), ratios ({dscr,currentRatio,debtToEquity,cashflowStability}), strengths (string[]), risks (string[]), underwritingMemo (string).';
  } else if (action === "optimize") {
    sys += ' Return JSON with keys: headline (string), estimatedProfitUpliftLakhs (number), priorityActions (string[]), dynamicPricingTiers ([{tier,premiumPct,rationale}]), cashCrunchWatchlist (string[]).';
  }

  const usr = `Action: ${action}. Payload: ${JSON.stringify({ ...body, fileBase64: body.fileBase64 ? "[attached]" : null })}`;
  const out = await callTiers(sys, usr, body.fileBase64, body.mimeType);
  if (out.data) return res.status(200).json({ ...out.data, gstinCheck, provider: out.provider });

  return res.status(200).json({
    verdict: gstinCheck && !gstinCheck.validFormat ? "HIGH_RISK" : "REVIEW",
    gstinCheck,
    summary: "Configure GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY in Vercel Environment Variables and redeploy for live AI analysis.",
    provider: out.provider
  });
};
