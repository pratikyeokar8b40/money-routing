# ClearLoop — Technical Handover Document

**Current Version:** `0.5.0`  
**Last Updated:** `2026-12-24`  

---

## 1. UI Design System (v0.5.0 — DropX Admin SaaS)

ClearLoop `v0.5.0` implements the **DropX Admin SaaS UI Design System**:
- **Color Tokens (`css/styles.css`):** Full `:root` (Light Mode default: `#f9fafb` background, `#ffffff` cards/sidebar, `#e5e7eb` borders, `#6366f1` indigo primary) and `.dark` (Dark Mode: `#0f172a` background, `#1e293b` cards/sidebar, `#334155` borders and `--accent` for visible button contrast on dark cards). Theme persists in `localStorage.clearloop_theme`.
- **Typography:** Loads `Geist` (`400;500;600;700`) via Google Fonts with `system-ui, sans-serif` fallback.
- **App Shell (`index.html`):**
  - `252px` fixed collapsible left `<aside class="sidebar">` (collapses on desktop via `#btn-sidebar-toggle`, slides as drawer below `1024px` with `#sidebar-overlay`).
  - `69px` sticky translucent `<header class="topbar">` (`backdrop-filter: blur(12px)`) with `Ctrl+K` live company filter (`#topbar-search`), DB status button, Light/Dark toggle (`#btn-theme-toggle`), Fullscreen toggle (`#btn-fullscreen`), and user pill.
  - Breadcrumb + dynamic `<h1>` page header updated by `switchView()`.
- **KPI Cards & Buttons:** 4-column `135deg` gradient stat cards (`.gradient-primary`, `.gradient-danger`, `.gradient-ocean`, `.gradient-success`) with `#ffffff` text and zero border/shadow; flat shadowless `8px` radius buttons with `150ms` transitions.
- **Theme-Aware Canvas Graph (`js/graph.js`):** Reads `document.documentElement.classList.contains("dark")` on every `render()` call so grid lines, node fills, outer name pills, and edge amount pills automatically adapt to Light and Dark mode.

---

## 2. Core Financial Engine & Bulk Import (Preserved 100%)

1. **Multilateral Netting (Closed Cycles):** $A \to B \to C \to A$ cleared with ₹0 cash movement (0.20% clearing fee, strict net-position invariance).
2. **Closed-Loop Escrow NBFC Bridge Lending (Open Chains):** $A \to B \to C \to D$ financed via 1 NBFC loan to $A$ disbursed via escrow to $D$ ($k\times$ capital multiplier, 1.50% LSP commission).
3. **Trade Credit Protection Pool (0.75%) & B2B Credit Bureau ("CIBIL for B2B", 300–900)** + **30th-of-Month Payday Clearing Run**.
4. **Unified Bulk Import (`Engine.parseBulkImport`):** Supports Client CSV (`sample-imports/airtel-erp-invoices.csv`), Network CSV (`sample-imports/network-new-cycle-invoices.csv`), and JSON batches (`sample-imports/hackathon-demo-batch.json`).

---

## 3. Changelog

- **`v0.5.0` (2026-12-24):**
  - Applied the **DropX Admin SaaS UI Design System** across `index.html`, `css/styles.css`, `js/graph.js`, and `js/app.js` (Light + Dark theme toggle, 252px collapsible sidebar, 69px sticky translucent topbar, Geist font, 135° gradient KPI cards, flat button system, `Ctrl+K` live company filter, theme-aware Canvas graph).
  - Updated cache-busting query params to `?v=0.5.0`.
- **`v0.4.1` (2026-12-24):** Zero-overflow graph labels (inner tickers + external pill badges), unified Admin + Client CSV/JSON bulk import, 3 files in `sample-imports/`, CSS/JS cache-busting.
- **`v0.4.0` (2026-12-24):** Open-Chain NBFC Bridge Loan engine, B2B Credit Bureau (300–900), 30th-of-Month Payday Clearing Run, Platform Economics bar.
- **`v0.3.0` (2026-12-24):** `.gitignore`, `vercel.json`, Vercel serverless APIs, local SQLite DB, Cloud Supabase schema & adapter, one-click `run.py` launcher.
- **`v0.2.0` (2026-12-24):** Multi-party treasury consent workflow, CSV bulk upload, Set-Off Certificates, Working Capital Impact bar.
- **`v0.1.0` (2026-12-24):** Initial MVP.
