// Money Routing v0.8.5 — Vercel Serverless Health Check
function envTrim(name) {
  return String(process.env[name] || "").trim();
}

module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const hasSupaUrl = Boolean(envTrim("SUPABASE_URL") || envTrim("SUPABASE_PROJECT_ID"));
  const hasSupaKey = Boolean(envTrim("SUPABASE_SECRET_KEY") || envTrim("SUPABASE_ANON_KEY"));
  const g = Boolean(envTrim("GEMINI_API_KEY"));
  const q = Boolean(envTrim("GROQ_API_KEY"));
  const o = Boolean(envTrim("OPENROUTER_API_KEY"));
  const setu = Boolean(envTrim("SETU_CLIENT_ID") && envTrim("SETU_CLIENT_SECRET"));
  res.status(200).json({
    status: "ok",
    service: "Money Routing",
    version: "0.8.5",
    runtime: "vercel-serverless",
    supabaseConfigured: hasSupaUrl && hasSupaKey,
    ai: {
      gemini: g,
      groq: q,
      openrouter: o,
      setu,
      activeTier: g ? "Tier 1: Google Gemini" : q ? "Tier 2: Groq" : o ? "Tier 3: OpenRouter" : "Offline Deterministic Engine"
    },
    timestamp: new Date().toISOString()
  });
};
