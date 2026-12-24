// Money Routing v0.3.0 — Vercel Serverless Multilateral Netting Preview Endpoint
// POST /api/netting  { "invoices": [{ "fromId", "toId", "remainingAmount" }] }

const EPS = 0.005;
const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

function findCycles(invoices, maxDepth = 6) {
  const adj = {};
  for (const inv of invoices || []) {
    const rem = round2(inv.remainingAmount ?? inv.originalAmount ?? 0);
    if (rem <= EPS || inv.fromId === inv.toId) continue;
    adj[inv.fromId] = adj[inv.fromId] || {};
    adj[inv.fromId][inv.toId] = round2((adj[inv.fromId][inv.toId] || 0) + rem);
  }
  const nodes = Object.keys(adj).sort();
  const rank = Object.fromEntries(nodes.map((n, i) => [n, i]));
  const seen = new Set();
  const cycles = [];

  for (const start of nodes) {
    const startRank = rank[start];
    const path = [start];
    const visited = new Set([start]);

    const dfs = (curr) => {
      const nbrs = adj[curr] || {};
      for (const [nxt, weight] of Object.entries(nbrs)) {
        if (weight <= EPS) continue;
        if (nxt === start && path.length >= 2) {
          const key = path.join("->");
          if (!seen.has(key)) {
            seen.add(key);
            let minEdge = Infinity;
            for (let i = 0; i < path.length; i++) {
              const w = adj[path[i]][path[(i + 1) % path.length]];
              if (w < minEdge) minEdge = w;
            }
            minEdge = round2(minEdge);
            cycles.push({
              id: key,
              nodes: [...path],
              hopCount: path.length,
              minEdge,
              grossCleared: round2(minEdge * path.length)
            });
          }
        } else if (path.length < maxDepth && !visited.has(nxt) && rank[nxt] > startRank) {
          visited.add(nxt);
          path.push(nxt);
          dfs(nxt);
          path.pop();
          visited.delete(nxt);
        }
      }
    };
    dfs(start);
  }

  cycles.sort((a, b) => b.grossCleared - a.grossCleared || a.hopCount - b.hopCount);
  return cycles;
}

module.exports = function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Use POST with { invoices: [...] }" });
    return;
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const cycles = findCycles(body.invoices || [], Number(body.maxDepth) || 6);
    res.status(200).json({ version: "0.3.0", cycleCount: cycles.length, cycles });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
};
