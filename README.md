<div align="center">

# Money Routing

### Indian B2B Multilateral Zero-Cash Clearinghouse, NBFC Bridge Lending, AI B2B Credit Bureau & Verification Copilot

[![Version](https://img.shields.io/badge/version-v0.9.2-4f46e5?style=for-the-badge)](VERSION)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-10b981?style=for-the-badge&logo=vercel&logoColor=white)](https://money-routing.vercel.app/)
[![Live /test Diagnostics](https://img.shields.io/badge/Live%20API%20Tester-%2Ftest-6366f1?style=for-the-badge&logo=statuspage&logoColor=white)](https://money-routing.vercel.app/test)
[![Python](https://img.shields.io/badge/Python-3.10%2B%20Stdlib-3776ab?style=for-the-badge&logo=python&logoColor=white)](run.py)
[![Frontend](https://img.shields.io/badge/Frontend-Zero--Build%20HTML5%20Canvas-f59e0b?style=for-the-badge)](index.html)
[![Tests](https://img.shields.io/badge/Unit%20Tests-9%2F9%20Passing-059669?style=for-the-badge)](tests/test_netting.py)

*Extinguish circular Indian B2B debt with **₹0 bank cash**, unlock working capital before payroll & GST deadlines, and verify every invoice with Indian GSTIN Luhn mod-36 math + 3-tier AI failover.*

[Live App](https://money-routing.vercel.app/) · [Live `/test` Diagnostics](https://money-routing.vercel.app/test) · [Test Data Suite](test_data/README.md) · [How It Works](#-how-it-works) · [Architecture](#-system-architecture) · [Core Concepts](#-core-concepts--math) · [Quick Start](#-step-by-step-setup--how-to-run) · [AI Agent Kit](#-ai-agent-kit-langchain--chroma-rag)

</div>

---

## Live Deployment & Instant Verification (`/test`)

You can verify the live platform, database connection, and all 3 AI failover tiers in your browser right now—no setup required:

| Live Endpoint | URL | What It Verifies |
| :--- | :--- | :--- |
| **Live Web App** | [https://money-routing.vercel.app/](https://money-routing.vercel.app/) | Full Money Routing platform: Multilateral Clearinghouse, NBFC Bridge Lending, AI Risk & Underwriter, Verification Tracker & Copilot. |
| **Live API & System Tester (`/test`)** | [https://money-routing.vercel.app/test](https://money-routing.vercel.app/test) | Interactive diagnostics dashboard that runs **real live HTTP probes** against Gemini, Groq, OpenRouter, Setu, Supabase DB, and core math engines. |
| **Live Health Check (JSON)** | [https://money-routing.vercel.app/api/health](https://money-routing.vercel.app/api/health) | Confirms deployed version (`v0.9.2`), Vercel runtime, Supabase connectivity, and active AI tier. |
| **Live 3-Tier AI Key Probe (JSON)** | [https://money-routing.vercel.app/api/ai/test](https://money-routing.vercel.app/api/ai/test) | Pings all 3 AI providers live and returns HTTP status, latency (ms), verified model ID, and `workingAiCount` (`3/3`). |

### How `/test` Works
1. Opening [`/test`](https://money-routing.vercel.app/test) automatically triggers `POST /api/ai/test` and `GET /api/health` on the backend (Vercel Serverless in production or `backend/server.py` locally).
2. Each AI tier receives a live probe request (`"Reply with exactly: OK"`) with strict timeouts:
   - **Tier 1 — Google Gemini:** `gemini-3.5-flash-lite` (Text + Multimodal Vision)
   - **Tier 2 — Groq LPU:** `qwen/qwen3.8-27b` (Ultra-fast text failover)
   - **Tier 3 — OpenRouter:** `nvidia/nemotron-3.5-super-vl:free` (Safety-net backup)
3. The dashboard displays exact HTTP status codes (`200 OK`), round-trip latency in milliseconds, Setu GST/AA credential status, database persistence health, and in-browser deterministic math checks (GSTIN Luhn mod-36 + DFS cycle netting).

### Ready-to-Use Test Data Suite (`test_data/`)
Want to test every feature with realistic multi-page Indian B2B corporate files? See [`test_data/README.md`](test_data/README.md) for 7 bundled test files:
- **`01_company_dossier_bharat_precision_clean.md`** — Clean FY23–26 corporate dossier (valid GSTIN `27AABCB4821K1ZQ`) → tests **Approve / Tier A+** underwriting.
- **`02_company_dossier_deccan_infra_high_risk.md`** — Distressed company with NACH bounces, NCLT notice & invalid GSTIN (`27AAACD9988M1Z9`) → tests **Decline / High Risk** detection.
- **`03_financial_statement_sahyadri_auto.pdf`** — Real **2-page formatted PDF** financial statement (`27AADCS7412N1Z0`) → tests multimodal PDF upload & `pypdf` + Chroma RAG ingestion.
- **`04_bulk_invoices_multi_cycle.csv`** — 20-row ERP invoice batch (18 valid multi-counterparty invoices + 2 intentional error rows) → tests Bulk CSV Import & multilateral netting.
- **`05_invoice_clean_tata_steel.md`** & **`06_invoice_fraud_anomaly_shell.md`** — Clean GST invoice vs. fraud invoice (invalid GSTIN `27ZZZZZ9999Z9Z9`, rigged GST math, missing e-Way Bill) → tests **AI Invoice Verifier**.
- **`07_trade_credit_subrogation_claim_case.md`** — Full 90-day default & `SUB-9042` 80% protection pool payout walkthrough.

---

## Why Money Routing?

Across Indian B2B supply chains, healthy enterprises routinely face a **working-capital gridlock**:

- **Company A** owes **Company B** ₹30 L
- **Company B** owes **Company C** ₹40 L
- **Company C** owes **Company A** ₹45 L

Even though **₹90 L** of those obligations cancel each other out mathematically, every company waits on cash inflows before paying salaries on the 30th or GST on the 20th—forcing SMEs into expensive 14–18% working-capital credit lines.

**Money Routing** solves this in four integrated layers:

1. **Zero-Cash Multilateral Netting**: Runs Depth-First Search (DFS) cycle detection on verified B2B invoices to cancel closed debt loops (`A → B → C → A`) simultaneously using **₹0 bank cash**, proving strict mathematical **Net-Balance Invariance** ($\Delta \text{Net}_i = 0$ for every company).
2. **Document Approval Gate & GSTIN Verification**: Every uploaded invoice or CSV/JSON ERP batch enters a **`PENDING_APPROVAL`** quarantine queue and is checked with official 15-character **Indian GSTIN regex + Luhn mod-36 checksum**, duplicate guards, and AI fraud auditing before it ever reflects on the live Payment Dependency Graph.
3. **B2B CIBIL (300–900) & NBFC Closed-Loop Escrow**: Remaining open chains that cannot be netted to zero are scored on a live **B2B Credit Bureau**. Debtors with **B2B CIBIL ≥ 750** are matched with Partner NBFCs (AU Small Finance Bank, Bajaj Finserv SME, Ujjivan SFB, Lendingkart) at a **1.2% bridge rate**, backed by a **1.5% Trade Credit Protection Pool** and legal **`SUB-XXXX`** subrogation contracts with receivable auto-intercept.
4. **Live Verification Checkpoints & Client-Personalized Copilot**: A real-time sidebar **Verification Status** tracker shows exact checkpoints cleared vs. remaining (out of 6), while the floating **Money Routing Copilot** dynamically adapts to whichever client is logged in.

---

## System Architecture

![Money Routing System Architecture](docs/diagrams/architecture.svg)

---

## How It Works

### 1. Zero-Cash Multilateral Netting (Pictorial Example)

![Zero-Cash Multilateral Netting Diagram](docs/diagrams/zero-cash-netting.svg)

- **Before Netting**: ₹115 L of gross B2B debt is locked in a 3-company loop (`Airtel → UltraTech → L&T → Airtel`).
- **Bottleneck Subtraction**: Money Routing finds the minimum edge in the cycle (`min(30, 40, 45) = ₹30 L`) and subtracts ₹30 L from every edge simultaneously.
- **After Netting**: **₹90 L** (`3 × ₹30 L`) is extinguished with **₹0 bank cash**, charging only a **0.3% multilateral netting fee** (₹0.27 L). Every company's exact net balance (`Receivables - Payables`) remains **100% unchanged** (`+₹15 L`, `-₹5 L`, `-₹10 L`).

---

### 2. Document Approval Gate, Verification Checkpoints & AI Agent Flow

![Approval Gate and AI Agent Verification Workflow](docs/diagrams/agent-workflow.svg)

---

### 3. 3-Tier AI Failover Router (Zero-Downtime Design)

```mermaid
flowchart LR
    A["Client / Admin Request<br/>(Invoice Audit · Underwriting · Optimizer)"] --> B{"Tier 1<br/>GEMINI_API_KEY?"}
    B -- "Active" --> C["Google Gemini<br/>Vision OCR + Text"]
    B -- "Missing / Error" --> D{"Tier 2<br/>GROQ_API_KEY?"}
    D -- "Active" --> E["Groq LPU<br/>Fast Text Inference"]
    D -- "Missing / Error" --> F{"Tier 3<br/>OPENROUTER_API_KEY?"}
    F -- "Active" --> G["OpenRouter<br/>Multi-Model Backup"]
    F -- "Offline / No Keys" --> H["Offline Deterministic Engine<br/>GSTIN Luhn mod-36 + Ledger Math"]
    C & E & G & H --> I["Structured JSON Verdict<br/>+ Live UI Update"]
```

---

## Core Concepts & Math

| Concept | Mechanism / Formula | Business Impact |
| :--- | :--- | :--- |
| **Multilateral Cycle Netting** | Iterative DFS finds simple cycles $C = (v_1 \to v_2 \to \dots \to v_k \to v_1)$; bottleneck $b = \min_{e \in C} w(e)$; gross debt cleared $= k \cdot b$ | Eliminates circular B2B debt with **₹0 cash** and **0.3%** netting fee |
| **Net-Balance Invariance** | $\text{Net}_i = \sum \text{Recv}_i - \sum \text{Pay}_i$; after subtracting $b$ from both 1 incoming and 1 outgoing edge of $v_i$, $\Delta \text{Net}_i = (-b) - (-b) = 0$ | Legally auditable set-off under Indian Contract Act; generates downloadable HTML Set-Off Certificates |
| **Indian GSTIN Luhn mod-36** | Regex `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` + 37 Indian state codes + PAN entity decoder + base-36 weighted checksum for 15th char | Catches fake or mistyped GSTINs offline in `<1 ms` with zero API cost |
| **Pending Approval Gate** | Client Portal submissions & CSV/JSON uploads enter `PENDING_APPROVAL` and are excluded from the Canvas Graph until approved by AI Audit or Admin | Prevents unverified or duplicate invoices from polluting live clearing cycles |
| **B2B CIBIL (300–900)** | Weighted composite of historical settlement ratio, netting participation, receivables coverage, and revenue scale (`A+` ≥ 820, `A` ≥ 750, `B` ≥ 680, `C` < 680) | Instant NBFC Closed-Loop Escrow eligibility (`≥ 750` @ **1.2%** bridge rate) |
| **3-Layer Platform Revenue** | `0.3%` Multilateral Netting Fee + `1.5%` Trade Credit Protection Pool + `0.8%` NBFC Origination Commission | Sustainable fintech unit economics on every 30th Payday Clearing Run |
| **6-Checkpoint Verification** | Tracks (1) GSTIN Checksum, (2) Pool KYC, (3) Pending Invoice Audits, (4) B2B CIBIL ≥ 750, (5) Netting Cycle, (6) NBFC/Protection Status | Live sidebar progress bar (`Cleared` vs. `Remaining`) + dedicated Verification view |
| **Client-Personalized Copilot** | Floating bottom-right widget synced live to active client workspace with realistic typing delay and zero API failures | Instant answers on remaining dues, next/last due dates, checkpoints, and CIBIL |

---

## Tech Stack

| Layer | Technology | Role in Money Routing |
| :--- | :--- | :--- |
| **Frontend UI** | Vanilla HTML5, CSS3 (Light/Dark DropX SaaS theme), Classic JS | Zero-build, instant load, responsive tables, Undo stack, 2–3s processing loader |
| **Graph Engine** | Custom HTML5 `<canvas>` (`js/graph.js`) | Interactive directed payment graph with cycle/chain highlighting & hover tooltips |
| **Local Backend** | Python 3.10+ stdlib (`run.py`, `backend/server.py`) | Zero `pip install` local HTTP server, REST API, SQLite persistence, live LAN sharing |
| **Cloud Backend** | Vercel Serverless Functions (`api/*.js`, `vercel.json`) | Live production deployment at `money-routing.vercel.app` with `/api/ai/*` & `/api/state` |
| **Database** | Local SQLite (`data/clearloop.db`) + Cloud Supabase (`supabase/schema.sql`) | ACID local persistence with seamless switch to PostgreSQL via `.env.local` |
| **AI & Agents** | 3-Tier Failover (`Gemini → Groq → OpenRouter`) + LangChain / Chroma RAG (`agent.py`, `shared_tools.py`) | Invoice OCR/fraud audit, NBFC underwriting, PDF RAG, and 13 decorated LLM tools |

---

## Step-by-Step Setup & How to Run

### Option 1: Run the Main Web App Locally (Zero Dependencies — Recommended)

Money Routing's core web platform requires **zero `pip install`** and **zero `npm install`**.

**Step 1 — Clone or extract the repository:**
```bash
git clone <your-repo-url>
cd money-routing
```

**Step 2 — (Optional) Configure API keys & database in `.env.local`:**
```bash
cp .env.example .env.local
```
Open `.env.local` and fill in any keys you want (all are optional — the app runs 100% offline with its deterministic engine if left blank):
```env
# 3-Tier AI Failover (optional)
GEMINI_API_KEY=your_gemini_key_here
GROQ_API_KEY=your_groq_key_here
OPENROUTER_API_KEY=your_openrouter_key_here

# Database Backend: "sqlite" (default) or "supabase"
DB_BACKEND=sqlite
SQLITE_PATH=data/clearloop.db
```
> **Security Note:** API keys and database credentials are **never** entered in the browser UI. They are loaded strictly from `.env.local` (git-ignored) or Vercel Environment Variables.

**Step 3 — Start the live server:**
```bash
python run.py
```
You will see:
```text
================================================================
  Money Routing v0.9.2 — B2B Multilateral Clearinghouse (LIVE)
================================================================
  Local URL   : http://localhost:8000
  Network URL : http://<your-lan-ip>:8000
  Database    : Local SQLite (data/clearloop.db)
  Health API  : http://localhost:8000/api/health
================================================================
```
Open **`http://localhost:8000`** in your browser.

---

### Option 2: Run the Automated Unit Test Suite

Verify all 9 core tests (DFS cycle detection, net-balance invariance, CSV bulk parsing, SQLite persistence, GSTIN Luhn mod-36 checksum, and AI underwriting fallbacks):

```bash
python run.py --test
```

---

### Option 3: Run the LangChain + Chroma RAG + Gradio AI Agent Console

All 13 deterministic math, regex, GSTIN checksum, netting, and underwriting functions from `backend/` are wrapped as `@tool`-decorated functions in `shared_tools.py` for autonomous LLM tool calling.

**Step 1 — Install optional agent dependencies:**
```bash
pip install -r requirements-agents.txt
```

**Step 2 — Add your provider key in `llm.py` (`API_KEY`) or `.env.local` (`CLEARLOOP_API_KEY`).**

**Step 3 — Launch the Gradio Agent & PDF RAG Console:**
```bash
python agent.py
```

---

### Option 4: Deploy to Vercel (Cloud Demo)

1. Push the repository to GitHub and import it in [Vercel](https://vercel.com/).
2. Add your environment variables (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, and optionally `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`) in **Project Settings → Environment Variables**.
3. Deploy — `vercel.json` automatically routes `/api/ai/:action`, `/api/state`, `/api/health`, and `/api/netting` to the Node.js serverless functions in `api/`.

---

## REST API Reference

| Endpoint | Method | Description |
| :--- | :---: | :--- |
| `/api/health` | `GET` | Server health, version, active database backend, and uptime check |
| `/api/state` | `GET` / `PUT` | Load or persist full clearinghouse pool (companies, invoices, settlements, bridge loans) |
| `/api/reset` | `POST` | Reset local SQLite ledger back to the 10-company pre-seeded Indian B2B demo pool |
| `/api/ai/status` | `GET` | Read-only 3-Tier AI Engine & Setu configuration status (never exposes secret values) |
| `/api/ai/verify` | `POST` | Audit invoice/document via GSTIN Luhn mod-36 + duplicate guard + 3-tier AI Vision/Text |
| `/api/ai/underwrite` | `POST` | Compute B2B CIBIL (300–900) and Partner NBFC Closed-Loop Escrow eligibility |
| `/api/ai/optimize` | `POST` | Rank highest-ROI NBFC bridge chains and flag pre-30th cash-crunch companies |
| `/api/netting/preview` | `POST` | Preview zero-cash closed loops and net-balance invariance without mutating state |

---

## Repository Structure

```text
money-routing/
├── index.html                  # Main single-page DropX SaaS interface
├── run.py                      # One-click local launcher + --test runner
├── VERSION                     # Semantic release version (0.9.2)
├── vercel.json                 # Vercel serverless rewrites
├── .env.example                # Safe environment variable reference template
├── css/
│   └── styles.css              # Light/Dark theme, responsive tables, Copilot & Verification UI
├── js/
│   ├── app.js                  # Main UI controller, Approval Gate, Verification Status, Undo stack
│   ├── copilot.js              # Client-personalized floating Money Routing Copilot widget
│   ├── graph.js                # Interactive HTML5 Canvas Payment Dependency Graph
│   ├── netting-engine.js       # Client-side DFS cycle solver, NBFC bridge & B2B CIBIL math
│   ├── ai-client.js            # Browser client for /api/ai/* with offline fallback
│   ├── storage.js              # Unified SQLite API / Supabase / localStorage adapter
│   └── data.js                 # Pre-seeded 10-company Indian B2B corporate pool
├── backend/
│   ├── server.py               # Zero-dependency Python HTTP + REST API server
│   ├── db.py                   # SQLite & Supabase persistence layer
│   ├── netting_service.py      # Canonical Python DFS netting & working-capital math
│   └── ai_engine.py            # 3-Tier AI router + Indian GSTIN Luhn mod-36 validator
├── api/                        # Vercel Node.js serverless endpoints (health, state, ai, netting)
├── agent.py                    # LangChain create_agent + Gradio AI console
├── shared_tools.py             # 13 @tool-decorated wrappers over all backend math & verification logic
├── rag.py                      # Chroma vector DB + MiniLM-L6-v2 PDF RAG pipeline
├── llm.py                      # API_KEY & LLM provider configuration
├── requirements-agents.txt     # Optional deps for agent.py (not needed for run.py)
├── supabase/schema.sql         # PostgreSQL schema for Cloud Supabase persistence
├── sample-imports/             # Ready-to-test ERP CSV & JSON invoice batches
├── tests/test_netting.py       # 9 automated unit tests
└── docs/diagrams/              # Vector SVG diagrams embedded in this README
    ├── architecture.svg
    ├── zero-cash-netting.svg
    └── agent-workflow.svg
```

---

## License

Built for Indian B2B Fintech & Hackathon demonstration. See `HANDOVER.md` for release history and deployment notes.
