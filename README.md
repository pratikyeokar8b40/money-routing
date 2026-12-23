# ClearLoop — B2B Multilateral Clearinghouse, NBFC Bridge & B2B Credit Bureau

**Version:** `0.4.1`  
**Domain:** B2B FinTech · Multilateral Debt Netting · Trade Credit Protection · NBFC LSP & B2B Credit Bureau  

ClearLoop unlocks trapped B2B working capital using a **3-Layer Clearing & Credit Architecture**:
1. **Zero-Cash Closed Loops (`A → B → C → A`):** Pure multilateral debt netting with ₹0 cash movement.
2. **NBFC Bridge-Financed Open Chains (`A → B → C → D`):** When a loop doesn't close, ClearLoop originates **one single closed-loop escrow loan** from a partner NBFC / Small Finance Bank to `A` (disbursed directly to `D`), clearing the entire chain with a **2x–5x Capital Multiplier**.
3. **Protection Premium Pool + "CIBIL for B2B":** Enterprises pay a protection premium for guaranteed on-time settlement on **30th-of-Month Payday Clearing Runs**, while live payment behavior powers a real-time **B2B Credit Score (300–900)** licensed to NBFCs.

---

## What's New in v0.4.1

- **Zero-Overflow Payment Dependency Graph (`js/graph.js`):** Replaced clipped text inside circles with crisp 2–3 letter tickers inside each node, external full-name pill badges positioned radially outside the ring with canvas-bounds clamping, taller `540px` canvas, and top-layer edge amount pills (`₹22L`) so labels never overlap nodes.
- **Unified Bulk CSV & JSON Import (Admin + Client Portal):** Upload **Client CSV** (`direction,counterpartyId`), **Network CSV** (`fromId,toId`), or **JSON batches** (`{ companies, invoices }`) directly from the Admin Graph toolbar (**Import CSV / JSON**) or the Client Portal.
- **Ready-to-Demo Sample Files (`sample-imports/`):**
  - `sample-imports/airtel-erp-invoices.csv` — Client Portal CSV (3 invoices for Airtel creating new loops).
  - `sample-imports/network-new-cycle-invoices.csv` — Admin Network CSV (4 invoices adding a new `L&T → Jio → Bharat Forge → L&T` loop).
  - `sample-imports/hackathon-demo-batch.json` — Admin JSON batch (auto-registers 2 new companies, **Wipro** & **Adani Ports**, + 3 invoices forming a live `Wipro → Adani Ports → Airtel → Wipro` loop).
- **Cache-Busted Assets (`?v=0.4.1`):** Ensures browser refreshes immediately pick up the latest dark-mode CSS and JS after zip updates.

---

## Quick Start

### 1. One-Click Local Live Demo
```bash
python run.py
```
Flags: `python run.py --reset` (reset SQLite demo DB), `python run.py --test` (run all automated tests).

### 2. Cloud Supabase & Vercel
- Run `supabase/schema.sql` in Supabase SQL Editor (includes `bridge_loans` table).
- Connect via the top-bar **`DB:`** button or `.env`, and deploy with `npx vercel --prod`.

---

## 3-Minute Winning Hackathon Demo Script (v0.4.1)

1. **The Problem & Live Graph (0:00–0:40):** Show the 10-company pool on the Admin Dashboard, highlighting closed loops (emerald) and open chains (amber).
2. **Live Bulk Import (0:40–1:15):** Click **Import CSV / JSON** on the Admin Graph and select `sample-imports/hackathon-demo-batch.json` — watch **Wipro** and **Adani Ports** join the graph and immediately form a new clearable loop.
3. **Layer 1 + Layer 2 Clearing (1:15–2:00):** Click **Run 30th Payday Clearing** (or settle a closed cycle with ₹0 cash, then click **Finance via NBFC** on a 3-hop open chain to show 1 loan clearing 3x the debt via closed-loop escrow).
4. **Business Model, B2B CIBIL & Certificate (2:00–3:00):** Point to the **Platform Economics & Protection Pool** bar, the **B2B Credit Score (300–900)** column, and open **Bharti Airtel** in the Client Portal to show a downloadable **Multilateral Set-Off Certificate**.
