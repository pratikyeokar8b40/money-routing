# Money Routing — Technical Handover Document

**Current Version:** `0.8.7`  
**Last Updated:** `2026-12-24`  

---

## 1. 3-Tier AI Engine & Indian GSTIN Verification Architecture (v0.8.7)

### 1.1 Backend Modules (`backend/ai_engine.py`, `backend/server.py`, `api/ai.js`)
- **Zero-dependency Python stdlib (`urllib.request`) + Vercel Node.js (`fetch`)** with automatic 3-tier failover:
  1. **Tier 1:** Google Gemini (`gemini-2.5-flash` via `GEMINI_API_KEY`) — Text + Multimodal Vision (PDF/Image base64).
  2. **Tier 2:** Groq (`llama-3.3-70b-versatile` via `GROQ_API_KEY`) — Ultra-fast text failover.
  3. **Tier 3:** OpenRouter (`google/gemini-2.0-flash-exp:free` via `OPENROUTER_API_KEY`) — Vision + Text safety-net backup.
  4. **Tier 0:** Offline deterministic financial/GSTIN rule engine (guarantees zero crashes when keys are absent).
- **Official Indian GSTIN Validator (`validate_gstin`):** Checks 15-char regex, decodes State Code (`01`–`38`), decodes 4th PAN character (`C`/`P`/`F`/`T`/`H`), and validates the official **GSTN Luhn mod-36 checksum** at character 15.
- **API Endpoints:**
  - `GET /api/ai/status` — Active tier status booleans (never leaks keys).
  - `POST /api/ai/keys` — Optional in-memory runtime session key overrides.
  - `POST /api/ai/validate-gstin` — Instant GSTIN checksum & metadata decode.
  - `POST /api/ai/verify-invoice` — Deterministic GSTIN/duplicate check + Vision/Text AI fraud audit.
  - `POST /api/ai/underwrite` — Balance Sheet / Bank Statement + Money Routing ledger → NBFC Credit Decision, 300–900 AI score, DSCR/Current Ratio/D-E, max loan limit, APR.
  - `POST /api/ai/optimize` — Ranks highest-ROI NBFC chains, dynamic protection pricing tiers, and pre-30th cash-crunch watchlist.

### 1.2 Frontend Integration (`js/ai-client.js`, `index.html`, `js/app.js`)
- New DropX-styled **`AI Risk & Underwriter`** view (`#view-ai`) with 3 cards: Invoice & GSTIN Verifier, NBFC Credit Underwriter, and Profit & Liquidity Optimizer.
- Embedded **"Verify Bill with AI"** inside Client Portal's invoice form and **"Verify GSTIN"** inside Company Registration.
- Topbar **`AI:`** pill opens `#ai-modal` to view active tiers or paste runtime keys.

---

## 2. Changelog

- **`v0.8.7` (2026-12-24):**
  - Added `backend/ai_engine.py`, `api/ai.js`, and `js/ai-client.js` with 3-tier AI failover (`Gemini → Groq → OpenRouter`) + official Indian GSTIN Luhn mod-36 checksum validator.
  - Added **`AI Risk & Underwriter`** view (Invoice & GSTIN Fraud Verifier, AI NBFC Credit Underwriter, AI Profit & Liquidity Optimizer), inline Client Portal AI verification, Register GSTIN check, and AI Keys modal.
  - Added `sample-imports/sample-balance-sheet-ultratech.txt` and expanded unit tests for GSTIN checksum, invoice audit, underwriting, and profit optimization.
- **`v0.5.0` (2026-12-24):** Full DropX Admin SaaS UI redesign (Light & Dark themes, 252px sidebar, 69px sticky topbar, Geist font, 135° gradient KPI cards, theme-aware Canvas graph).
- **`v0.4.1` (2026-12-24):** Zero-overflow graph labels, unified Admin + Client CSV/JSON bulk import, 3 files in `sample-imports/`.
- **`v0.4.0` (2026-12-24):** Open-Chain NBFC Bridge Loan engine, B2B Credit Bureau (300–900), 30th-of-Month Payday Clearing Run, Platform Economics bar.
- **`v0.3.0` (2026-12-24):** `.gitignore`, `vercel.json`, SQLite + Supabase DB, one-click `run.py`.
- **`v0.2.0` (2026-12-24):** Multi-party consent workflow, CSV upload, Set-Off Certificates.
- **`v0.1.0` (2026-12-24):** Initial MVP.

### v0.8.7 (2026-12-24)
- Hotfix: Relative `SQLITE_PATH` values from `.env.local` (e.g. `data/clearloop.db`) now resolve safely against `ROOT_DIR` in `backend/db.py` and `run.py` on Windows/Python 3.14 without `ValueError: not in the subpath`.

### v0.8.7 (2026-12-24)
- Fixed Vercel Serverless AI & Supabase routing: added `/api/ai/:action` and `/api/state` rewrites in `vercel.json`, upgraded `api/ai.js` to return `activeTier` + `envFilesFound` and route `status`/`verify-invoice`/`underwrite`/`optimize`/`validate-gstin`, added `api/state.js` for Vercel Supabase persistence, and updated `api/health.js`.

### v0.8.7 (2026-12-24)
- Integrated **4-Agent Autonomous Clearing Pipeline** (`js/agent-orchestrator.js`): prominent emerald **⚡ Run 30th-of-Month Autonomous Clearing** trigger button with pulsing state, sequential 550ms async orchestration (Verification Agent → DFS Liquidity & Netting Agent → B2B CIBIL & NBFC Underwriting Agent → Collections & Subrogation Agent), glowing emerald (`CLEARED_BY_NETTING`) & blue (`INSURED_PAID`) graph overlays, sleek dark-mode **Live Agent Orchestration Feed** terminal, and **Subrogation Contract Legal Receipt Modal** with HTML download.

### v0.8.7 (2026-12-24)
- UI/UX Polish & Client Portal Overflow Fixes: fixed File Bill form overflow (`overflow: hidden`, `min-width: 0`, `box-sizing: border-box`, stacked Entry Type/Counterparty), added `white-space: nowrap` on Client Portal Original/Remaining/Due Date/Status table cells inside `overflow-x: auto`, polished topbar status badges (`AI Engine: Active` pulsing emerald + `Ledger: Synced`), renamed Admin tab to dynamic `Zero-Cash Loops ({count})`, added sticky-header top clearance for 1080p projectors, and updated page `<title>`.

### v0.8.7 (2026-12-24)
- Added **Pending Approval Gate** (`PENDING_APPROVAL`): invoices and CSV/JSON batches uploaded from Client Portal enter the Admin **Pending Document & Invoice Approvals** queue and remain excluded from the Payment Dependency Graph until approved by **Admin** or **AI Agent** (including Agent 1 of the 4-Agent Autonomous Pipeline).
- Added **↩ Undo** button in the topbar with a 20-step deep-clone history stack covering invoice filings, approvals/rejections, settlements, NBFC bridges, imports, and autonomous clearing runs.
- Hardened edge cases: duplicate invoice detection, empty/invalid amount guards, and verified zero overflow in headless Chromium.

### v0.8.7 (2026-12-24)
- Added sleek glassmorphic **2–3 second processing loader** (`#cl-loader-overlay` with animated dual-ring spinner + contextual status messages) across invoice submissions, CSV/JSON uploads, AI/Admin approvals, cycle settlements, Auto-Clear Loops, Payday Clearing, AI Studio audits/underwriting/optimization, and Undo rollbacks; paced 4-Agent Autonomous Clearing at 950ms/step for stage demos.

### v0.8.7 (2026-12-24)
- Added self-contained floating **Money Routing Copilot** mini chatbot (`js/copilot.js`, 360×460px): bottom-right purple/indigo circular button with tooltip, 4 one-click demo quick-reply chips, and 100% client-side live state-aware query engine (remaining payments, earliest/latest due dates, live B2B CIBIL & NBFC eligibility, zero-cash netting, GSTIN/AI verification, and 30th payout/subrogation).
