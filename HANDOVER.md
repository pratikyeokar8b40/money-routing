# ClearLoop — Technical Handover Document

**Current Version:** `0.4.1`  
**Last Updated:** `2026-12-24`  

---

## 1. Business & Financial Architecture

ClearLoop combines three FinTech primitives in a single zero-dependency codebase:
1. **Multilateral Netting (Closed Cycles):** $A \to B \to C \to A$ cleared with ₹0 cash movement. Platform clearing fee: **0.20%** of gross debt cleared.
2. **Closed-Loop Escrow NBFC Bridge Lending (Open Chains):** $A \to B \to C \to D$ where $D$ does not owe $A$. A partner NBFC / Small Finance Bank lends $\Delta = \min(w)$ to $A$, disbursed directly to $D$ via escrow while extinguishing all intermediate hops. Capital multiplier = number of hops ($k\times$). Platform LSP origination commission: **1.50%** of loan principal.
3. **Trade Credit Protection Pool & B2B Credit Bureau ("CIBIL for B2B"):**
   - **Protection Pool:** **0.75%** premium collected on gross invoice volume in the network to backstop timely clearing on scheduled clearing dates (20th GST Run / 30th Payday Run).
   - **B2B Credit Score (300–900):** Live score computed from settled volume, net liquidity ratio, open obligation exposure, and bridge-loan participation. Determines credit tier (`AAA`–`BB`), indicative NBFC rate (10.5%–14.5% p.a.), and pre-approved bridge credit limit.

---

## 2. Schemas, Engine Functions & Bulk Import (v0.4.1)

### 2.1 Unified Bulk Import (`Engine.parseBulkImport`)
Supports three input formats seamlessly in both Admin (**Import CSV / JSON** in the Graph panel) and Client Portal (**Bulk CSV / JSON ERP Import**):
1. **Client CSV:** `invoiceNumber,taxNumber,direction,counterpartyId,amount,dueDate,description` (`sample-imports/airtel-erp-invoices.csv`)
2. **Network CSV:** `invoiceNumber,taxNumber,fromId,toId,amount,dueDate,description` (`sample-imports/network-new-cycle-invoices.csv`)
3. **JSON Batch:** `{ "companies": [...], "invoices": [...] }` or `[...]` (`sample-imports/hackathon-demo-batch.json`) — automatically registers any new companies, resets the circular graph layout, and appends all valid invoices.

### 2.2 Graph Renderer (`js/graph.js`)
- Renders 2–3 letter tickers inside each corporate circle (`r = 24px`) and places full `shortName` labels in radial pill badges outside each node with canvas-bounds clamping (`540px` tall canvas).
- Defers highlighted edge amount pills (`₹22L`) to the final top-layer pass so pills never clip behind dimmed nodes.

### 2.3 Core Engine Functions (`js/netting-engine.js` & `backend/netting_service.py`)
- `findCycles(invoices, maxDepth=6)` / `settleCycle(...)` / `autoClearAll(...)`
- `findOpenChains(invoices, minHops=2, maxHops=4)` / `settleOpenChainWithBridgeLoan(...)`
- `runScheduledClearingBatch(companies, invoices, clearingWindow, nbfcPartner, includeBridgeChains, creditScores)`
- `computeB2BCreditScores(companies, invoices, settlements, bridgeLoans)`
- `computePlatformEconomics(invoices, settlements, bridgeLoans)`
- `parseBulkImport(rawText, filename, activeClientId, companies)`

---

## 3. Database Persistence & Cache Busting
- `backend/db.py` (`SQLiteStore` & `SupabaseStore`), `js/storage.js`, and `supabase/schema.sql` persist `companies`, `invoices`, `proposals`, `settlements`, and `bridge_loans`.
- `index.html` appends `?v=0.4.1` to `css/styles.css` and all `js/*.js` scripts to prevent stale browser caching across rapid zip updates.

---

## 4. Changelog

- **`v0.4.1` (2026-12-24):**
  - Rewrote `js/graph.js` to eliminate text clipping/overflow inside nodes (inner tickers + external radial pill labels + top-layer edge amount pills + `540px` canvas).
  - Added `?v=0.4.1` cache-busting query strings to CSS & JS assets in `index.html` to fix stale-cache button styling.
  - Added `Engine.parseBulkImport()` supporting Client CSV, Network CSV (`fromId,toId`), and JSON (`{ companies, invoices }`), wired to both the new Admin **Import CSV / JSON** button and Client Portal file input.
  - Added 3 ready-to-upload demo files in `sample-imports/`.
- **`v0.4.0` (2026-12-24):** Open-Chain Detector & NBFC Bridge Loan Engine, B2B Credit Bureau (300–900), 30th-of-Month Payday Batch Clearing Run, Platform Economics & Protection Pool bar.
- **`v0.3.0` (2026-12-24):** `.gitignore`, `vercel.json`, Vercel serverless APIs, local SQLite DB, Cloud Supabase schema & adapter, one-click `run.py` launcher.
- **`v0.2.0` (2026-12-24):** Multi-party treasury consent workflow, CSV bulk ERP upload, downloadable Set-Off Certificates, Working Capital Impact bar.
- **`v0.1.0` (2026-12-24):** Initial MVP.
