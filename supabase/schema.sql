-- ClearLoop v0.4.0 — Cloud Supabase (PostgreSQL) Schema
-- Paste and run this in Supabase Dashboard -> SQL Editor -> New Query.

CREATE TABLE IF NOT EXISTS public.companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  gstin TEXT NOT NULL,
  sector TEXT NOT NULL,
  city TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL,
  tax_number TEXT NOT NULL,
  from_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  original_amount NUMERIC(12, 2) NOT NULL CHECK (original_amount > 0),
  remaining_amount NUMERIC(12, 2) NOT NULL CHECK (remaining_amount >= 0),
  due_date DATE,
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIAL', 'SETTLED')),
  filed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.proposals (
  id TEXT PRIMARY KEY,
  cycle_nodes JSONB NOT NULL,
  hop_count INTEGER NOT NULL,
  min_edge NUMERIC(12, 2) NOT NULL,
  gross_cleared NUMERIC(12, 2) NOT NULL,
  approvals JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'REJECTED', 'EXECUTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.settlements (
  id TEXT PRIMARY KEY,
  proposal_id TEXT,
  settlement_type TEXT NOT NULL DEFAULT 'CYCLE',
  cycle_nodes JSONB NOT NULL,
  hop_count INTEGER NOT NULL,
  cleared_per_edge NUMERIC(12, 2) NOT NULL,
  gross_debt_cleared NUMERIC(12, 2) NOT NULL,
  affected_invoices JSONB NOT NULL DEFAULT '[]'::jsonb,
  invariance_verified BOOLEAN NOT NULL DEFAULT TRUE,
  clearing_window TEXT DEFAULT '',
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bridge_loans (
  id TEXT PRIMARY KEY,
  nbfc_partner TEXT NOT NULL,
  borrower_id TEXT NOT NULL,
  escrow_recipient_id TEXT NOT NULL,
  chain_nodes JSONB NOT NULL,
  hop_count INTEGER NOT NULL,
  loan_amount NUMERIC(12, 2) NOT NULL,
  gross_debt_cleared NUMERIC(12, 2) NOT NULL,
  capital_multiplier NUMERIC(6, 2) NOT NULL,
  interest_rate_pct NUMERIC(5, 2) NOT NULL,
  origination_commission NUMERIC(12, 2) NOT NULL,
  clearing_window TEXT DEFAULT '',
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hackathon Demo RLS Policies
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bridge_loans ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['companies', 'invoices', 'proposals', 'settlements', 'bridge_loans']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "demo_all_%s" ON public.%I', tbl, tbl);
    EXECUTE format('CREATE POLICY "demo_all_%s" ON public.%I FOR ALL USING (true) WITH CHECK (true)', tbl, tbl);
  END LOOP;
END $$;
