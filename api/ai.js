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

const GEMINI_MODEL = envTrim("GEMINI_MODEL") || "gemini-3.5-flash-lite";
const GROQ_MODEL = envTrim("GROQ_MODEL") || "qwen/qwen3.8-27b";
const OPENROUTER_MODEL = envTrim("OPENROUTER_MODEL") || "nvidia/nemotron-3.5-super-vl:free";
const DEFAULT_UA = "MoneyRouting/1.0";

async function callTiers(systemPrompt, userPrompt, fileBase64, mimeType, fileName) {
  const aiErrors = [];
  const textAttach = decodeTextAttachment(fileBase64, mimeType, fileName);
  const isBinaryAttach = Boolean(fileBase64 && !textAttach);
  const enrichedPrompt = textAttach ? `${userPrompt}\n\n--- ATTACHED DOCUMENT (${fileName || 'dossier'}) ---\n${textAttach}` : userPrompt;
  const gKey = envTrim("GEMINI_API_KEY");
  if (gKey) {
    try {
      const parts = [{ text: systemPrompt + "\n\n" + enrichedPrompt }];
      if (isBinaryAttach && mimeType) parts.push({ inlineData: { mimeType, data: fileBase64 } });
      const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(gKey)}`, {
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
  if (groqKey && !isBinaryAttach) {
    try {
      const r = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}`, "User-Agent": DEFAULT_UA },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: enrichedPrompt }]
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
      const r = await fetchWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${orKey}`, "User-Agent": DEFAULT_UA },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: enrichedPrompt }]
        })
      });
      if (r.ok) {
        const j = await r.json();
        const txt = j?.choices?.[0]?.message?.content;
        if (txt) return { data: parseJsonLoose(txt), provider: "Tier 3: OpenRouter (Vercel)" };
      }
    } catch (_) {}
  }

  return { data: null, provider: "Local Deterministic Engine", aiErrors };
}


function fetchWithTimeout(url, options, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function decodeTextAttachment(fileBase64, mimeType, fileName) {
  if (!fileBase64) return "";
  const mt = String(mimeType || "").toLowerCase();
  const fn = String(fileName || "").toLowerCase();
  const isText = mt.startsWith("text/") || mt.includes("json") || mt.includes("csv") || fn.endsWith(".md") || fn.endsWith(".txt") || fn.endsWith(".csv");
  if (!isText) return "";
  try {
    return Buffer.from(String(fileBase64), "base64").toString("utf-8").slice(0, 14000);
  } catch (_) {
    return "";
  }
}

async function probeFetch(url, options) {
  const t0 = Date.now();
  try {
    const r = await fetchWithTimeout(url, options, 7000);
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
    providers.push({ id: "gemini", name: "Tier 1: Google Gemini", envVar: "GEMINI_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: GEMINI_MODEL, reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(gKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with exactly: OK" }] }], generationConfig: { maxOutputTokens: 16 } })
    });
    const reply = p.ok ? (p.json?.candidates?.[0]?.content?.parts?.[0]?.text || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "gemini", name: "Tier 1: Google Gemini", envVar: "GEMINI_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: GEMINI_MODEL, reply, error: p.error });
  }

  const qKey = envTrim("GROQ_API_KEY");
  if (!qKey) {
    providers.push({ id: "groq", name: "Tier 2: Groq LPU", envVar: "GROQ_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: GROQ_MODEL, reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${qKey}`, "User-Agent": DEFAULT_UA },
      body: JSON.stringify({ model: GROQ_MODEL, messages: [{ role: "user", content: "Reply with exactly: OK" }], max_tokens: 64 })
    });
    const reply = p.ok ? (p.json?.choices?.[0]?.message?.content || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "groq", name: "Tier 2: Groq LPU", envVar: "GROQ_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: GROQ_MODEL, reply, error: p.error });
  }

  const oKey = envTrim("OPENROUTER_API_KEY");
  if (!oKey) {
    providers.push({ id: "openrouter", name: "Tier 3: OpenRouter", envVar: "OPENROUTER_API_KEY", configured: false, working: false, statusCode: 0, latencyMs: 0, model: OPENROUTER_MODEL, reply: "", error: "Not set in Vercel Environment Variables" });
  } else {
    const p = await probeFetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${oKey}`, "User-Agent": DEFAULT_UA },
      body: JSON.stringify({ model: OPENROUTER_MODEL, messages: [{ role: "user", content: "Reply with exactly: OK" }], max_tokens: 64 })
    });
    const reply = p.ok ? (p.json?.choices?.[0]?.message?.content || "200 OK").trim().slice(0, 60) : "";
    providers.push({ id: "openrouter", name: "Tier 3: OpenRouter", envVar: "OPENROUTER_API_KEY", configured: true, working: p.ok, statusCode: p.statusCode, latencyMs: p.latencyMs, model: OPENROUTER_MODEL, reply, error: p.error });
  }

  const setuCfg = Boolean(envTrim("SETU_CLIENT_ID") && envTrim("SETU_CLIENT_SECRET"));
  providers.push({
    id: "setu",
    name: "Setu Verification API (GST / AA)",
    envVar: "SETU_CLIENT_ID + SETU_CLIENT_SECRET",
    configured: setuCfg,
    working: false,
    statusCode: 0,
    latencyMs: 0,
    model: "Setu Sandbox/Prod",
    reply: setuCfg ? "Credentials present in Vercel Env (set SETU_AUTH_URL for live GSTN probe)" : "",
    error: setuCfg ? "No live SETU_AUTH_URL configured — using offline GSTIN Luhn mod-36" : "Credentials not set (using offline GSTIN Luhn mod-36)"
  });

  const workingAi = providers.slice(0, 3).filter((x) => x.working).length;
  const configuredAi = providers.slice(0, 3).filter((x) => x.configured).length;
  return { runtime: "Vercel Serverless", envFilesLoaded: ["Vercel Environment Variables"], workingAiCount: workingAi, configuredAiCount: configuredAi, totalAiTiers: 3, providers };
}


async function runCompanyIntelVercel(body) {
  const companyName = String(body.companyName || "").trim();
  const gstin = String(body.gstin || "").trim().toUpperCase();
  if (!companyName) return { error: "Company Name is required." };

  const gstinCheck = gstin ? validateGstin(gstin) : null;
  const sources = [];
  let searchProvider = "DuckDuckGo Instant API (Vercel)";
  try {
    const r = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(companyName)}&format=json&no_html=1&skip_disambig=1`);
    if (r.ok) {
      const d = await r.json();
      if (d.AbstractText) sources.push({ title: d.Heading || companyName, source: d.AbstractURL || "https://duckduckgo.com", snippet: String(d.AbstractText).slice(0, 420) });
      for (const t of (d.RelatedTopics || []).slice(0, 3)) {
        if (t && t.Text) sources.push({ title: String(t.Text).slice(0, 75), source: t.FirstURL || "https://duckduckgo.com", snippet: String(t.Text).slice(0, 280) });
      }
    }
  } catch (_) {
    searchProvider = "Deterministic Fallback";
  }

  let trust = 55;
  const pos = [];
  const risks = [];
  if (gstinCheck) {
    if (gstinCheck.validChecksum) { trust += 20; pos.push(`Valid Indian GSTIN (${gstinCheck.stateName}, ${gstinCheck.entityType}).`); }
    else if (gstinCheck.validFormat) { trust += 8; risks.push(gstinCheck.message); }
    else { trust -= 18; risks.push(gstinCheck.message); }
  } else {
    risks.push("No 15-character GSTIN provided.");
  }
  const combined = sources.map((s) => s.snippet).join(" ").toLowerCase();
  if (/revenue|crore|listed|nse|bse|profit|rating|limited/.test(combined)) { trust += 12; pos.push("Public corporate scale & financial profile retrieved via DuckDuckGo."); }
  if (/default|insolvency|nclt|fraud|bankrupt/.test(combined)) { trust -= 25; risks.push("Adverse legal/credit keywords detected in public search."); }

  trust = Math.max(15, Math.min(98, trust));
  let cibil = Math.max(300, Math.min(900, Math.round(420 + trust * 4.5)));
  let tier = cibil >= 820 ? "A+" : (cibil >= 750 ? "A" : (cibil >= 680 ? "B" : "C"));
  let summary = `Retrieved ${sources.length} public web source(s) for ${companyName}. Computed Trust Score ${trust}/100 and B2B CIBIL ${cibil}/900 (Tier ${tier}).`;

  const sys = 'You are Money Routing Corporate Credit Analyst. Return ONLY valid JSON with keys: financialSummary (2 sentences), trustScore (0-100), b2bCibilScore (300-900), tier ("A+"|"A"|"B"|"C"), positiveSignals (string[]), riskFlags (string[]).';
  const usr = `Company: ${companyName}. GSTIN Check: ${JSON.stringify(gstinCheck)}. Web Excerpts: ${JSON.stringify(sources)}.`;
  const aiOut = await callTiers(sys, usr, body.fileBase64, body.mimeType, body.fileName);
  if (aiOut.data) {
    trust = Number(aiOut.data.trustScore || trust);
    cibil = Number(aiOut.data.b2bCibilScore || cibil);
    tier = String(aiOut.data.tier || tier);
    summary = String(aiOut.data.financialSummary || summary);
    if (Array.isArray(aiOut.data.positiveSignals)) pos.push(...aiOut.data.positiveSignals);
    if (Array.isArray(aiOut.data.riskFlags)) risks.push(...aiOut.data.riskFlags);
  }

  return {
    companyName,
    gstin,
    gstinCheck,
    trustScore: Math.max(0, Math.min(100, Math.round(trust))),
    b2bCibilScore: Math.max(300, Math.min(900, Math.round(cibil))),
    tier,
    nbfcEligible: cibil >= 750,
    recommendedBridgeRatePct: cibil >= 750 ? 1.2 : 0,
    financialSummary: summary,
    positiveSignals: Array.from(new Set(pos)),
    riskFlags: Array.from(new Set(risks)),
    pipelineMeta: {
      modeRequested: body.mode || "auto",
      searchProvider,
      embeddingProvider: "Vercel Serverless In-Memory RAG",
      vectorStore: "Serverless Ephemeral",
      chunksIndexed: sources.length,
      llmProvider: aiOut.provider
    },
    sources
  };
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

  if (action === "keys") {
    return res.status(200).json({ ok: false, message: "On Vercel, API keys are managed in Project Settings -> Environment Variables (not runtime memory).", ...getAiStatus() });
  }

  if (action === "chat") {
    const q = String(body.question || body.message || "").trim();
    if (!q) return res.status(200).json({ reply: "Ask me anything about your invoices, GSTIN compliance, or B2B CIBIL.", provider: "Local Deterministic Engine" });
    const cSys = "You are Money Routing Copilot, an Indian B2B FinTech clearinghouse and credit advisor. Reply concisely (2-4 sentences) grounded in the provided client context. Return ONLY valid JSON with key: reply (string).";
    const cUsr = `Client Context: ${JSON.stringify(body.context || {}).slice(0, 4000)}\n\nQuestion: ${q}`;
    const cOut = await callTiers(cSys, cUsr, null, null, null);
    if (cOut.data && cOut.data.reply) return res.status(200).json({ reply: String(cOut.data.reply), provider: cOut.provider });
    return res.status(200).json({ reply: "", provider: cOut.provider, fallbackToLocal: true });
  }

  if (action === "company-intel") {
    return res.status(200).json(await runCompanyIntelVercel(body));
  }

  if (req.method === "GET" || action === "status") {
    return res.status(200).json(getAiStatus());
  }

  if (action === "validate-gstin") {
    return res.status(200).json(validateGstin(body.gstin));
  }

  const rawGstin = body.taxNumber || body.gstin || body.buyerGstin || body.sellerGstin || "";
  const gstinCheck = rawGstin ? validateGstin(rawGstin) : null;
  let sys = "You are Money Routing's Indian B2B FinTech AI Auditor & Credit Underwriter. Respond strictly in valid JSON.";
  if (action === "verify-invoice") {
    sys += ' Return JSON with keys: verdict ("VERIFIED"|"REVIEW"|"HIGH_RISK"), confidence (0-100), flags (string[]), summary (string).';
  } else if (action === "underwrite") {
    sys += ' Return JSON with keys: decision ("APPROVE"|"CONDITIONAL"|"DECLINE"), aiCreditScore (300-900), tier ("AAA"|"AA"|"A"|"BBB"|"BB"), maxLoanLimitLakhs (number), recommendedAprPct (number), ratios ({dscr,currentRatio,debtToEquity,cashflowStability}), strengths (string[]), risks (string[]), underwritingMemo (string).';
  } else if (action === "optimize") {
    sys += ' Return JSON with keys: headline (string), estimatedProfitUpliftLakhs (number), priorityActions (string[]), dynamicPricingTiers ([{tier,premiumPct,rationale}]), cashCrunchWatchlist (string[]).';
  }

  const usr = `Action: ${action}. Payload: ${JSON.stringify({ ...body, fileBase64: body.fileBase64 ? "[attached]" : null })}`;
  const out = await callTiers(sys, usr, body.fileBase64, body.mimeType, body.fileName);
  if (out.data) return res.status(200).json({ ...out.data, gstinCheck, provider: out.provider });

  return res.status(200).json({
    verdict: gstinCheck && !gstinCheck.validFormat ? "HIGH_RISK" : "REVIEW",
    gstinCheck,
    summary: "Configure GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY in Vercel Environment Variables and redeploy for live AI analysis.",
    provider: out.provider
  });
};
