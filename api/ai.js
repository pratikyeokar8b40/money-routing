// ClearLoop v0.6.0 — Vercel Serverless 3-Tier AI Router (Gemini -> Groq -> OpenRouter)
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const STATE_MAP = {
  "07": "Delhi", "09": "Uttar Pradesh", "19": "West Bengal", "24": "Gujarat",
  "27": "Maharashtra", "29": "Karnataka", "32": "Kerala", "33": "Tamil Nadu", "36": "Telangana"
};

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
  return {
    gstin: raw,
    validFormat: true,
    validChecksum: ok,
    stateCode: raw.slice(0, 2),
    stateName: STATE_MAP[raw.slice(0, 2)] || "India State " + raw.slice(0, 2),
    expectedChecksum: expected,
    message: ok ? "Valid GSTIN & mod-36 checksum verified." : `Checksum mismatch (got ${raw[14]}, expected ${expected}).`
  };
}

async function callTiers(systemPrompt, userPrompt, fileBase64, mimeType) {
  const gKey = process.env.GEMINI_API_KEY;
  if (gKey) {
    try {
      const parts = [{ text: systemPrompt + "\n\n" + userPrompt }];
      if (fileBase64 && mimeType) parts.push({ inlineData: { mimeType, data: fileBase64 } });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${gKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } })
      });
      if (r.ok) {
        const j = await r.json();
        return { data: JSON.parse(j.candidates[0].content.parts[0].text), provider: "Tier 1: Google Gemini (Vercel)" };
      }
    } catch (_) {}
  }

  const groqKey = process.env.GROQ_API_KEY;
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
        return { data: JSON.parse(j.choices[0].message.content), provider: "Tier 2: Groq (Vercel)" };
      }
    } catch (_) {}
  }

  const orKey = process.env.OPENROUTER_API_KEY;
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
        const txt = j.choices[0].message.content.replace(/^```json?\s*|\s*```$/g, "");
        return { data: JSON.parse(txt), provider: "Tier 3: OpenRouter (Vercel)" };
      }
    } catch (_) {}
  }

  return { data: null, provider: "Local Deterministic Engine" };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    return res.status(200).json({
      gemini: Boolean(process.env.GEMINI_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      setu: Boolean(process.env.SETU_CLIENT_ID && process.env.SETU_CLIENT_SECRET),
      gstApi: Boolean((process.env.SETU_CLIENT_ID && process.env.SETU_CLIENT_SECRET) || process.env.GST_API_KEY)
    });
  }
  const body = req.body || {};
  const action = body.action || "verify-invoice";
  if (action === "validate-gstin") {
    return res.status(200).json(validateGstin(body.gstin));
  }
  const gstinCheck = body.taxNumber ? validateGstin(body.taxNumber) : null;
  const sys = "You are ClearLoop's Indian B2B FinTech AI Auditor & Credit Underwriter. Respond strictly in JSON.";
  const usr = `Action: ${action}. Payload: ${JSON.stringify({ ...body, fileBase64: body.fileBase64 ? "[attached]" : null })}`;
  const out = await callTiers(sys, usr, body.fileBase64, body.mimeType);
  if (out.data) return res.status(200).json({ ...out.data, gstinCheck, provider: out.provider });
  return res.status(200).json({
    verdict: gstinCheck && !gstinCheck.validFormat ? "HIGH_RISK" : "REVIEW",
    gstinCheck,
    summary: "Configure GEMINI_API_KEY / GROQ_API_KEY in Vercel Environment Variables for live AI analysis.",
    provider: out.provider
  });
};
