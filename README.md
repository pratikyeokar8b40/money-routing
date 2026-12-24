# Money Routing — B2B Multilateral Clearinghouse, NBFC Bridge & AI Credit Engine

**Version:** `0.8.5`  
**Domain:** B2B FinTech · Multilateral Debt Netting · NBFC LSP · Indian GSTIN Verification · AI Credit Bureau  

Money Routing unlocks trapped B2B working capital using a **3-Layer Clearing & Credit Architecture** backed by a **3-Tier AI Risk & Underwriting Engine**:
1. **Zero-Cash Closed Loops (`A → B → C → A`):** Pure multilateral debt netting with ₹0 cash movement.
2. **NBFC Bridge-Financed Open Chains (`A → B → C → D`):** Originates one closed-loop escrow loan from a partner NBFC / Small Finance Bank to `A` (disbursed directly to `D`), clearing the entire chain with a **2x–5x Capital Multiplier**.
3. **Protection Premium Pool + AI B2B Credit Bureau ("CIBIL for B2B"):** Enterprises pay a risk-tiered protection premium for on-time settlement on **30th-of-Month Payday Clearing Runs**, while AI audits invoices, GSTINs, and balance sheets.

---

## What's New in v0.8.5

- **3-Tier AI Failover Backend (`backend/ai_engine.py` + `api/ai.js`):**
  - **Tier 1:** Google Gemini (`gemini-2.5-flash` via AI Studio) — Multimodal Vision (PDF/Image invoice & balance sheet OCR) + structured JSON.
  - **Tier 2:** Groq (`llama-3.3-70b-versatile`) — Ultra-fast sub-second text failover.
  - **Tier 3:** OpenRouter (Free Vision + Text) — Safety-net failover if Tier 1/2 hit rate limits.
  - **Tier 0 (Offline Deterministic Fallback):** Runs cleanly with zero crashes even when no API keys are configured yet.
- **Official Indian GSTIN Luhn Mod-36 Validator:** Validates 15-character GSTIN structure, decodes Indian State Code (`01`–`38`) & PAN entity type (`C`/`P`/`F`), and mathematically checks the 15th checksum digit—live inside **AI Risk & Underwriter**, **Client Portal**, and **Register Company**.
- **AI Risk & Underwriter Studio (`AI Risk & Underwriter` sidebar view):**
  - **AI Invoice & GSTIN Fraud Verifier** (with 1-click *Load Valid Bill* & *Load Tampered Bill* demo presets + PDF/image upload).
  - **AI NBFC Credit Underwriter ("AI B2B CIBIL")** (evaluates Balance Sheets & Bank Statements to output Approve/Conditional/Reject, 300–900 AI Score, DSCR/Current Ratio/Debt-to-Equity, max loan limit, and APR).
  - **AI Profit & Liquidity Strategy Optimizer** (ranks top ROI NBFC chains, recommends dynamic protection premiums, and flags pre-30th cash-crunch companies).
- **In-App AI Keys Modal (`AI:` button in Topbar):** Inspect live status of all 3 tiers from `.env.local` or paste session keys on the fly without restarting `run.py`.

---

## Quick Start

### 1. Add Your AI Keys (`.env.local`)
Copy `.env.example` to `.env.local` and add your free keys:
```env
GEMINI_API_KEY=your_google_ai_studio_key
GROQ_API_KEY=your_groq_key
OPENROUTER_API_KEY=your_openrouter_key
```
*(Or paste them into the **`AI:`** button in the topbar after launching.)*

### 2. One-Click Local Live Demo
```bash
python run.py
```
Flags: `python run.py --reset` (reset SQLite demo DB), `python run.py --test` (run all automated tests).
