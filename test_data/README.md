# Money Routing — Complete Feature Testing Suite (`test_data/`)

Use these 7 full-length, realistic Indian B2B test files to verify every workflow on **https://money-routing.vercel.app/** or your local server (`http://localhost:8000/`).

| # | Test File | Where to Upload / Use | Expected Result |
| :-: | :--- | :--- | :--- |
| 1 | `01_company_dossier_bharat_precision_clean.md` | **AI Risk & Underwriter** (`#view-ai`) → Company Risk Intelligence | Valid GSTIN `27AABCB4821K1ZQ`, **Trust Score ≥ 80**, **B2B CIBIL ≥ 780 (Tier A/A+)**, **NBFC Eligible: Yes** |
| 2 | `02_company_dossier_deccan_infra_high_risk.md` | **AI Risk & Underwriter** (`#view-ai`) → Company Risk Intelligence | Invalid GSTIN `27AAACD9988M1Z9` flagged, NCLT/NACH bounces flagged, **Low CIBIL / NBFC Ineligible** |
| 3 | `03_financial_statement_sahyadri_auto.pdf` | **AI Risk & Underwriter** (`#view-ai`) → Upload PDF (`#intel-file`) | Tests real **2-page PDF** ingestion (Gemini Vision on Vercel / `pypdf` + Chroma RAG locally) for GSTIN `27AADCS7412N1Z0` |
| 4 | `04_bulk_invoices_multi_cycle.csv` | **My Invoices** (`#view-invoices`) → Bulk CSV Import (as `AIRTEL`) | Parses **18 valid B2B invoices** across all 9 counterparties into `PENDING_APPROVAL` and cleanly rejects **2 edge-case rows** |
| 5 | `05_invoice_clean_tata_steel.md` | **AI Risk & Underwriter** → AI Invoice Verifier | Valid GSTINs + exact 18% GST math + IRN/e-Way Bill → **`VERIFIED`** |
| 6 | `06_invoice_fraud_anomaly_shell.md` | **AI Risk & Underwriter** → AI Invoice Verifier | Catches invalid GSTIN `27ZZZZZ9999Z9Z9`, rigged 24.375% GST math, missing IRN/e-Way Bill → **`HIGH_RISK`** |
| 7 | `07_trade_credit_subrogation_claim_case.md` | **Trade Credit Protection** / **AI Copilot** | Full `SUB-9042` 80% payout (₹36 L) & receivable auto-intercept walkthrough |
