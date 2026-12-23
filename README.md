# ClearLoop — B2B Multilateral Clearinghouse, NBFC Bridge & B2B Credit Bureau

**Version:** `0.5.0`  
**Domain:** B2B FinTech · Multilateral Debt Netting · Trade Credit Protection · NBFC LSP & B2B Credit Bureau  

ClearLoop unlocks trapped B2B working capital using a **3-Layer Clearing & Credit Architecture**:
1. **Zero-Cash Closed Loops (`A → B → C → A`):** Pure multilateral debt netting with ₹0 cash movement.
2. **NBFC Bridge-Financed Open Chains (`A → B → C → D`):** When a loop doesn't close, ClearLoop originates **one single closed-loop escrow loan** from a partner NBFC / Small Finance Bank to `A` (disbursed directly to `D`), clearing the entire chain with a **2x–5x Capital Multiplier**.
3. **Protection Premium Pool + "CIBIL for B2B":** Enterprises pay a protection premium for guaranteed on-time settlement on **30th-of-Month Payday Clearing Runs**, while live payment behavior powers a real-time **B2B Credit Score (300–900)** licensed to NBFCs.

---

## What's New in v0.5.0

- **DropX Admin SaaS UI Redesign:** Rebuilt the entire interface using the **DropX Admin SaaS Design System**:
  - **Light & Dark Mode Toggle:** Clean Light Mode default (`#f9fafb` canvas, `#ffffff` cards, `#6366f1` indigo accents) + full Dark Mode (`.dark` `#0f172a` / `#1e293b` with `#334155` dark-card contrast fix), persisted in `localStorage` and mirrored live on the HTML5 Canvas payment graph.
  - **252px Collapsible Left Sidebar & 69px Sticky Translucent Topbar:** Grouped navigation (`Clearinghouse`, `Operations`, `Infrastructure`), `Ctrl+K` live company/GSTIN search bar, fullscreen toggle, DB status pill, and breadcrumbs.
  - **135° Gradient KPI Stat Cards & Flat Button System:** Executive indigo, ocean, emerald, and crimson gradient KPI cards, Geist typography, `12px` card radii, `8px` flat shadowless buttons, and rounded `8px` liquidity progress bars.
- **All v0.4.1 Capabilities Preserved:** Unified Admin + Client CSV/JSON bulk import (`sample-imports/`), zero-overflow graph labels, NBFC bridge lending, 30th Payday Clearing Run, SQLite + Supabase persistence, and downloadable Set-Off Certificates.

---

## Quick Start

### 1. One-Click Local Live Demo
```bash
python run.py
```
Flags: `python run.py --reset` (reset SQLite demo DB), `python run.py --test` (run all automated tests).

### 2. Sample Bulk Imports (`sample-imports/`)
- `sample-imports/hackathon-demo-batch.json` — Registers **Wipro & Adani Ports** + 3 invoices forming a live loop.
- `sample-imports/network-new-cycle-invoices.csv` — Admin Network CSV (`fromId,toId`) adding 4 invoices.
- `sample-imports/airtel-erp-invoices.csv` — Client Portal CSV (`direction,counterpartyId`) for Airtel.

### 3. Cloud Supabase & Vercel
- Run `supabase/schema.sql` in Supabase SQL Editor and connect via the top-bar **`DB:`** button or `.env`.
- Deploy with `npx vercel --prod`.
