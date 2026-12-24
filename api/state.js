// Money Routing v0.8.7 — Vercel Serverless Supabase State Adapter (GET / PUT /api/state)
function envTrim(name) {
  return String(process.env[name] || "").trim();
}

function getSupabaseConfig() {
  const backend = (envTrim("DB_BACKEND") || "supabase").toLowerCase();
  if (backend === "sqlite") return null;
  const projectId = envTrim("SUPABASE_PROJECT_ID");
  let url = envTrim("SUPABASE_URL").replace(/\/$/, "");
  if (!url && projectId) url = `https://${projectId}.supabase.co`;
  const key = envTrim("SUPABASE_SECRET_KEY") || envTrim("SUPABASE_ANON_KEY");
  if (!url || !key || url.includes("your-project-ref")) return null;
  return { url, key };
}

async function supaReq(cfg, method, path, body, prefer) {
  const headers = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  if (!r.ok) {
    const errText = await r.text().catch(() => "");
    throw new Error(`Supabase HTTP ${r.status}: ${errText.slice(0, 160)}`);
  }
  const text = await r.text();
  return text ? JSON.parse(text) : [];
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return res.status(503).json({ error: "Supabase not configured in Vercel Environment Variables", backend: "browser" });
  }

  try {
    if (req.method === "GET") {
      const companiesRaw = await supaReq(cfg, "GET", "companies?select=*&order=registered_at.asc");
      if (!companiesRaw || companiesRaw.length === 0) {
        return res.status(404).json({ error: "Supabase pool empty; browser will seed.", backend: "supabase" });
      }
      const [invoicesRaw, proposalsRaw, settlementsRaw, bridgeRaw] = await Promise.all([
        supaReq(cfg, "GET", "invoices?select=*&order=created_at.desc"),
        supaReq(cfg, "GET", "proposals?select=*&order=created_at.desc"),
        supaReq(cfg, "GET", "settlements?select=*&order=timestamp.desc"),
        supaReq(cfg, "GET", "bridge_loans?select=*&order=timestamp.desc").catch(() => [])
      ]);
      return res.status(200).json({
        version: "0.8.7",
        backend: "supabase",
        companies: companiesRaw.map((r) => ({
          id: r.id, name: r.name, shortName: r.short_name, gstin: r.gstin,
          sector: r.sector, city: r.city, contactEmail: r.contact_email, registeredAt: r.registered_at
        })),
        invoices: invoicesRaw.map((r) => ({
          id: r.id, invoiceNumber: r.invoice_number, taxNumber: r.tax_number,
          fromId: r.from_id, toId: r.to_id, originalAmount: Number(r.original_amount),
          remainingAmount: Number(r.remaining_amount), dueDate: r.due_date || "",
          description: r.description || "", status: r.status, filedBy: r.filed_by, createdAt: r.created_at
        })),
        proposals: proposalsRaw.map((r) => ({
          id: r.id, cycleNodes: r.cycle_nodes, hopCount: r.hop_count,
          minEdge: Number(r.min_edge), grossCleared: Number(r.gross_cleared),
          approvals: r.approvals || {}, status: r.status, createdAt: r.created_at
        })),
        settlements: settlementsRaw.map((r) => ({
          id: r.id, proposalId: r.proposal_id || null, settlementType: r.settlement_type || "CYCLE",
          clearingWindow: r.clearing_window || "", cycleNodes: r.cycle_nodes, hopCount: r.hop_count,
          clearedPerEdge: Number(r.cleared_per_edge), grossDebtCleared: Number(r.gross_debt_cleared),
          affectedInvoices: r.affected_invoices || [], invarianceVerified: Boolean(r.invariance_verified),
          timestamp: r.timestamp
        })),
        bridgeLoans: bridgeRaw.map((r) => ({
          id: r.id, nbfcPartner: r.nbfc_partner, borrowerId: r.borrower_id,
          escrowRecipientId: r.escrow_recipient_id, chainNodes: r.chain_nodes, hopCount: r.hop_count,
          loanAmount: Number(r.loan_amount), grossDebtCleared: Number(r.gross_debt_cleared),
          capitalMultiplier: Number(r.capital_multiplier), interestRatePct: Number(r.interest_rate_pct),
          originationCommission: Number(r.origination_commission), clearingWindow: r.clearing_window || "",
          timestamp: r.timestamp
        }))
      });
    }

    if (req.method === "PUT" || req.method === "POST") {
      const state = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      for (const tbl of ["bridge_loans", "settlements", "proposals", "invoices", "companies"]) {
        await supaReq(cfg, "DELETE", `${tbl}?id=neq.__none__`).catch(() => {});
      }
      if (Array.isArray(state.companies) && state.companies.length) {
        await supaReq(cfg, "POST", "companies", state.companies.map((c) => ({
          id: c.id, name: c.name, short_name: c.shortName, gstin: c.gstin,
          sector: c.sector || "", city: c.city || "", contact_email: c.contactEmail || "",
          registered_at: c.registeredAt || new Date().toISOString()
        })), "resolution=merge-duplicates");
      }
      if (Array.isArray(state.invoices) && state.invoices.length) {
        await supaReq(cfg, "POST", "invoices", state.invoices.map((i) => ({
          id: i.id, invoice_number: i.invoiceNumber, tax_number: i.taxNumber || "",
          from_id: i.fromId, to_id: i.toId, original_amount: Number(i.originalAmount),
          remaining_amount: Number(i.remainingAmount), due_date: i.dueDate || null,
          description: i.description || "", status: i.status || "OPEN",
          filed_by: i.filedBy || "", created_at: i.createdAt || new Date().toISOString()
        })), "resolution=merge-duplicates");
      }
      if (Array.isArray(state.proposals) && state.proposals.length) {
        await supaReq(cfg, "POST", "proposals", state.proposals.map((p) => ({
          id: p.id, cycle_nodes: p.cycleNodes, hop_count: Number(p.hopCount),
          min_edge: Number(p.minEdge), gross_cleared: Number(p.grossCleared),
          approvals: p.approvals || {}, status: p.status || "PENDING",
          created_at: p.createdAt || new Date().toISOString()
        })), "resolution=merge-duplicates");
      }
      if (Array.isArray(state.settlements) && state.settlements.length) {
        await supaReq(cfg, "POST", "settlements", state.settlements.map((s) => ({
          id: s.id, proposal_id: s.proposalId || null, settlement_type: s.settlementType || "CYCLE",
          clearing_window: s.clearingWindow || "", cycle_nodes: s.cycleNodes, hop_count: Number(s.hopCount),
          cleared_per_edge: Number(s.clearedPerEdge), gross_debt_cleared: Number(s.grossDebtCleared),
          affected_invoices: s.affectedInvoices || [], invariance_verified: Boolean(s.invarianceVerified),
          timestamp: s.timestamp || new Date().toISOString()
        })), "resolution=merge-duplicates");
      }
      if (Array.isArray(state.bridgeLoans) && state.bridgeLoans.length) {
        await supaReq(cfg, "POST", "bridge_loans", state.bridgeLoans.map((b) => ({
          id: b.id, nbfc_partner: b.nbfcPartner, borrower_id: b.borrowerId,
          escrow_recipient_id: b.escrowRecipientId, chain_nodes: b.chainNodes, hop_count: Number(b.hopCount),
          loan_amount: Number(b.loanAmount), gross_debt_cleared: Number(b.grossDebtCleared),
          capital_multiplier: Number(b.capitalMultiplier), interest_rate_pct: Number(b.interestRatePct),
          origination_commission: Number(b.originationCommission), clearing_window: b.clearingWindow || "",
          timestamp: b.timestamp || new Date().toISOString()
        })), "resolution=merge-duplicates").catch(() => {});
      }
      return res.status(200).json({ ok: true, backend: "supabase" });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    return res.status(500).json({ error: String(err.message || err), backend: "supabase" });
  }
};
