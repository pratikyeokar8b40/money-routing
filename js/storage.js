/* ClearLoop v0.3.0 — Unified Storage Adapter (Local SQLite API, Cloud Supabase, or Browser LocalStorage) */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const LOCAL_STATE_KEY = "clearloop_state_v0_3_0";
  const SUPABASE_CFG_KEY = "clearloop_supabase_cfg_v0_3_0";

  function getSavedSupabaseConfig() {
    try {
      const raw = localStorage.getItem(SUPABASE_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.url && parsed.anonKey) return parsed;
      }
    } catch (e) {
      // ignore
    }
    return null;
  }

  function saveSupabaseConfig(url, anonKey) {
    if (!url || !anonKey) {
      localStorage.removeItem(SUPABASE_CFG_KEY);
      return;
    }
    localStorage.setItem(
      SUPABASE_CFG_KEY,
      JSON.stringify({ url: url.trim().replace(/\/$/, ""), anonKey: anonKey.trim() })
    );
  }

  async function supaFetch(cfg, method, path, body, prefer) {
    const headers = {
      apikey: cfg.anonKey,
      Authorization: "Bearer " + cfg.anonKey,
      "Content-Type": "application/json"
    };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(cfg.url + "/rest/v1/" + path, {
      method: method,
      headers: headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      throw new Error("Supabase HTTP " + res.status);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : [];
  }

  async function loadFromSupabase(cfg, seedFallback) {
    const companiesRaw = await supaFetch(cfg, "GET", "companies?select=*&order=registered_at.asc");
    if (!companiesRaw || companiesRaw.length === 0) {
      const seed = seedFallback();
      await saveToSupabase(cfg, seed);
      return seed;
    }
    const [invoicesRaw, proposalsRaw, settlementsRaw] = await Promise.all([
      supaFetch(cfg, "GET", "invoices?select=*&order=created_at.desc"),
      supaFetch(cfg, "GET", "proposals?select=*&order=created_at.desc"),
      supaFetch(cfg, "GET", "settlements?select=*&order=timestamp.desc")
    ]);

    return {
      version: "0.3.0",
      companies: companiesRaw.map((r) => ({
        id: r.id,
        name: r.name,
        shortName: r.short_name,
        gstin: r.gstin,
        sector: r.sector,
        city: r.city,
        contactEmail: r.contact_email,
        registeredAt: r.registered_at
      })),
      invoices: invoicesRaw.map((r) => ({
        id: r.id,
        invoiceNumber: r.invoice_number,
        taxNumber: r.tax_number,
        fromId: r.from_id,
        toId: r.to_id,
        originalAmount: Number(r.original_amount),
        remainingAmount: Number(r.remaining_amount),
        dueDate: r.due_date || "",
        description: r.description || "",
        status: r.status,
        filedBy: r.filed_by,
        createdAt: r.created_at
      })),
      proposals: proposalsRaw.map((r) => ({
        id: r.id,
        cycleNodes: r.cycle_nodes,
        hopCount: r.hop_count,
        minEdge: Number(r.min_edge),
        grossCleared: Number(r.gross_cleared),
        approvals: r.approvals || {},
        status: r.status,
        createdAt: r.created_at
      })),
      settlements: settlementsRaw.map((r) => ({
        id: r.id,
        proposalId: r.proposal_id || null,
        cycleNodes: r.cycle_nodes,
        hopCount: r.hop_count,
        clearedPerEdge: Number(r.cleared_per_edge),
        grossDebtCleared: Number(r.gross_debt_cleared),
        affectedInvoices: r.affected_invoices || [],
        invarianceVerified: Boolean(r.invariance_verified),
        timestamp: r.timestamp
      }))
    };
  }

  async function saveToSupabase(cfg, state) {
    const tables = ["settlements", "proposals", "invoices", "companies"];
    for (let i = 0; i < tables.length; i++) {
      await supaFetch(cfg, "DELETE", tables[i] + "?id=neq.__none__");
    }

    if (state.companies.length) {
      await supaFetch(
        cfg,
        "POST",
        "companies",
        state.companies.map((c) => ({
          id: c.id,
          name: c.name,
          short_name: c.shortName,
          gstin: c.gstin,
          sector: c.sector || "",
          city: c.city || "",
          contact_email: c.contactEmail || "",
          registered_at: c.registeredAt || new Date().toISOString()
        })),
        "resolution=merge-duplicates"
      );
    }

    if (state.invoices.length) {
      await supaFetch(
        cfg,
        "POST",
        "invoices",
        state.invoices.map((inv) => ({
          id: inv.id,
          invoice_number: inv.invoiceNumber,
          tax_number: inv.taxNumber || "",
          from_id: inv.fromId,
          to_id: inv.toId,
          original_amount: Number(inv.originalAmount),
          remaining_amount: Number(inv.remainingAmount),
          due_date: inv.dueDate || null,
          description: inv.description || "",
          status: inv.status || "OPEN",
          filed_by: inv.filedBy || "",
          created_at: inv.createdAt || new Date().toISOString()
        })),
        "resolution=merge-duplicates"
      );
    }

    if (state.proposals.length) {
      await supaFetch(
        cfg,
        "POST",
        "proposals",
        state.proposals.map((p) => ({
          id: p.id,
          cycle_nodes: p.cycleNodes,
          hop_count: p.hopCount,
          min_edge: Number(p.minEdge),
          gross_cleared: Number(p.grossCleared),
          approvals: p.approvals || {},
          status: p.status || "PENDING",
          created_at: p.createdAt || new Date().toISOString()
        })),
        "resolution=merge-duplicates"
      );
    }

    if (state.settlements.length) {
      await supaFetch(
        cfg,
        "POST",
        "settlements",
        state.settlements.map((s) => ({
          id: s.id,
          proposal_id: s.proposalId || null,
          cycle_nodes: s.cycleNodes,
          hop_count: s.hopCount,
          cleared_per_edge: Number(s.clearedPerEdge),
          gross_debt_cleared: Number(s.grossDebtCleared),
          affected_invoices: s.affectedInvoices || [],
          invariance_verified: Boolean(s.invarianceVerified),
          timestamp: s.timestamp || new Date().toISOString()
        })),
        "resolution=merge-duplicates"
      );
    }
  }

  let activeMode = "browser"; // "sqlite" | "supabase-server" | "supabase-browser" | "browser"

  async function initAndLoad(seedFn) {
    // 1. Check if browser-side Supabase cloud config is set (works on Vercel & static hosting)
    const supaCfg = getSavedSupabaseConfig();
    if (supaCfg) {
      try {
        const cloudState = await loadFromSupabase(supaCfg, seedFn);
        activeMode = "supabase-browser";
        return { state: cloudState, mode: activeMode };
      } catch (e) {
        // Fall through to local server / browser storage
      }
    }

    // 2. Check if local run.py Python API server is available (SQLite or server-side Supabase)
    if (window.location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.companies)) {
            activeMode = data.backend === "supabase" ? "supabase-server" : "sqlite";
            return { state: data, mode: activeMode };
          }
        }
      } catch (e) {
        // Not running behind run.py; fall back to localStorage
      }
    }

    // 3. Offline browser localStorage fallback
    activeMode = "browser";
    try {
      const raw = localStorage.getItem(LOCAL_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.companies) && Array.isArray(parsed.invoices)) {
          if (!Array.isArray(parsed.proposals)) parsed.proposals = [];
          if (!Array.isArray(parsed.settlements)) parsed.settlements = [];
          return { state: parsed, mode: activeMode };
        }
      }
    } catch (e) {
      // ignore
    }
    return { state: seedFn(), mode: activeMode };
  }

  async function persist(state) {
    try {
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    } catch (e) {
      // ignore
    }

    if (activeMode === "supabase-browser") {
      const cfg = getSavedSupabaseConfig();
      if (cfg) {
        await saveToSupabase(cfg, state);
      }
      return;
    }

    if (activeMode === "sqlite" || activeMode === "supabase-server") {
      try {
        await fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state)
        });
      } catch (e) {
        // keep browser copy
      }
    }
  }

  async function resetDemo(seedFn) {
    if (activeMode === "sqlite" || activeMode === "supabase-server") {
      try {
        const res = await fetch("/api/reset", { method: "POST" });
        if (res.ok) return await res.json();
      } catch (e) {
        // fallback below
      }
    }
    const fresh = seedFn();
    await persist(fresh);
    return fresh;
  }

  function getModeLabel(mode) {
    if (mode === "sqlite") return "DB: Local SQLite";
    if (mode === "supabase-server" || mode === "supabase-browser") return "DB: Supabase Cloud";
    return "DB: Browser Local";
  }

  global.ClearLoop.Storage = {
    initAndLoad: initAndLoad,
    persist: persist,
    resetDemo: resetDemo,
    getSavedSupabaseConfig: getSavedSupabaseConfig,
    saveSupabaseConfig: saveSupabaseConfig,
    getModeLabel: getModeLabel,
    getActiveMode: function () {
      return activeMode;
    }
  };
})(window);
