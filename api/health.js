// ClearLoop v0.3.0 — Vercel Serverless Health Check
module.exports = function handler(req, res) {
  res.status(200).json({
    status: "ok",
    service: "ClearLoop",
    version: "0.3.0",
    runtime: "vercel-serverless",
    supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
    timestamp: new Date().toISOString()
  });
};
