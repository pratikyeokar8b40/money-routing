<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.svg">
    <img src="assets/readme/banner-light.svg" width="100%" alt="Money Routing: Clear circular Indian B2B debt with ₹0 bank cash. Verify every invoice with AI.">
  </picture>
</h1>

<p align="center">
  <a href="VERSION"><img src="https://img.shields.io/badge/version-v1.1.0-10b981?style=flat-square" alt="Version v1.1.0"></a>
  <a href="https://money-routing.vercel.app/"><img src="https://img.shields.io/badge/live%20app-money--routing.vercel.app-10b981?style=flat-square&logo=vercel&logoColor=white" alt="Live App on Vercel"></a>
  <a href="https://money-routing.vercel.app/test"><img src="https://img.shields.io/badge/live%20diagnostics-%2Ftest-6366f1?style=flat-square&logo=statuspage&logoColor=white" alt="Live /test Diagnostics"></a>
  <img src="https://img.shields.io/badge/AI%20tiers-3%2F3%20live-6366f1?style=flat-square" alt="3 of 3 AI Tiers Live">
  <a href="run.py"><img src="https://img.shields.io/badge/python-3.10%2B%20stdlib-3b82f6?style=flat-square&logo=python&logoColor=white" alt="Python 3.10+"></a>
  <a href="tests/test_netting.py"><img src="https://img.shields.io/badge/tests-9%2F9%20passing-10b981?style=flat-square" alt="9 of 9 Tests Passing"></a>
  <a href="test_data/README.md"><img src="https://img.shields.io/badge/test%20suite-16%20real%20files-f59e0b?style=flat-square" alt="16 Bundled Test Files"></a>
</p>

<p align="center">
  <sub><a href="https://money-routing.vercel.app/"><b>Live Website</b></a> &middot; <a href="https://money-routing.vercel.app/test"><b>Verify Live (/test)</b></a> &middot; <a href="#how-to-use-the-website">How to Use</a> &middot; <a href="#tech-stack-frameworks--file-map">Tech Stack &amp; Files</a> &middot; <a href="test_data/README.md">Test Data Suite</a> &middot; <a href="#run-locally-or-deploy">Quick Start</a></sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/stats-dark.svg">
    <img src="assets/readme/stats-light.svg" width="880" alt="Money Routing key metrics: ₹0 bank cash to clear circular debt, 3 of 3 live AI failover tiers, 300-900 B2B CIBIL credit bureau, and 100% exact net-balance invariance.">
  </picture>
</p>

<p align="center"><b>Cancel circular Indian B2B invoices with ₹0 cash. Catch fake GSTINs before money moves.</b></p>

```bash
python run.py
```

<p align="center">
  <a href="https://money-routing.vercel.app/test">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/strip-dark.svg">
      <img src="assets/readme/strip-light.svg" width="880" alt="Live on Vercel — Click to verify all 3 AI keys, database, and math engines in real time at money-routing.vercel.app/test">
    </picture>
  </a>
</p>

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

## What Problem Does Money Routing Solve? *(In Plain English)*

Every month before the **20th (GST deadline)** and **30th (payroll deadline)**, healthy Indian businesses get stuck waiting for cash—even when the money is just going around in a circle:

- **Company A** owes **Company B** ₹30 Lakhs.
- **Company B** owes **Company C** ₹40 Lakhs.
- **Company C** owes **Company A** ₹45 Lakhs.

Nobody wants to pay first because they are waiting to be paid. So businesses take expensive **14–18% bank working-capital loans** just to survive the month.

**Money Routing** detects that closed loop automatically and cancels **₹30 Lakhs off all three invoices at once**—wiping out **₹90 Lakhs of debt using ₹0 of bank cash**, while keeping every company's exact net balance (`Receivables − Payables`) **100% mathematically unchanged**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/problem-vs-solution-dark.svg">
    <img src="assets/readme/problem-vs-solution-light.svg" width="880" alt="Before vs After: Traditional cash gridlock freezes ₹115 L in a 3-company loop. Money Routing subtracts ₹30 L simultaneously, clearing ₹90 L with ₹0 cash while preserving exact net balances.">
  </picture>
</p>

<details>
<summary><b>See the exact before &amp; after math (Net-Balance Invariance Proof)</b></summary>
<br>

| Company | Before: Receives / Owes | Net Position Before | After Netting (₹30 L Cleared) | Net Position After | Change |
| :--- | :--- | ---: | :--- | ---: | :---: |
| **Company A (Airtel)** | +₹45 L / −₹30 L | **+₹15 L** | +₹15 L / ₹0 | **+₹15 L** | **₹0** |
| **Company B (UltraTech)** | +₹30 L / −₹40 L | **−₹10 L** | ₹0 / −₹10 L | **−₹10 L** | **₹0** |
| **Company C (L&amp;T)** | +₹40 L / −₹45 L | **−₹5 L** | +₹10 L / −₹15 L | **−₹5 L** | **₹0** |

Every single rupee of net wealth stays identical. Only the circular deadlock disappears—for a **0.3% netting fee** instead of 18% bank interest.

</details>

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

## How to Use the Website

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/how-to-use-dark.svg">
    <img src="assets/readme/how-to-use-light.svg" width="880" alt="5 simple steps to use Money Routing: 1 Pick Company, 2 Upload Invoice/CSV/PDF, 3 AI & GSTIN Gate, 4 Clear Debt Loops, 5 NBFC Bridge & Copilot.">
  </picture>
</p>

### Verify Live Right Now (Zero Setup)

| What You Want to Check | Live Link | What Happens When You Open It |
| :--- | :--- | :--- |
| **Use the Full Platform** | [**money-routing.vercel.app**](https://money-routing.vercel.app/) | Opens the live dashboard with 10 Indian enterprises, interactive Payment Graph, AI Risk &amp; Underwriter, Verification Tracker &amp; Copilot. |
| **Verify Live AI &amp; System Health** | [**money-routing.vercel.app/test**](https://money-routing.vercel.app/test) | Runs **real live HTTP probes** against Gemini, Groq, OpenRouter, Setu config, Supabase DB, and core math engines—showing live latency in ms. |
| **Raw Health JSON** | [**/api/health**](https://money-routing.vercel.app/api/health) | Shows deployed version (`v1.1.0`), runtime status, Supabase status, and active AI tier. |
| **Raw 3-Tier AI Probe JSON** | [**/api/ai/test**](https://money-routing.vercel.app/api/ai/test) | Returns live HTTP status (`200 OK`), model IDs, and `workingAiCount` (`3/3`). |

### Try Every Feature in 2 Minutes Using `test_data/`

We bundled **16 full-length, realistic Indian B2B test files (2+ per test category, including 4 PDFs)** inside [`test_data/`](test_data/README.md) so anyone can test both **clean approvals** and **fraud/default detection** immediately:

| File in `test_data/` | Where to Upload on the Website | What You Will See |
| :--- | :--- | :--- |
| `01_company_dossier_bharat_precision_clean.md` | **AI Risk &amp; Underwriter** → Company Risk Intelligence | Valid GSTIN (`27AABCB4821K1ZQ`), **Trust Score ≥ 80**, **B2B CIBIL ≥ 780 (Tier A/A+)**, NBFC Eligible. |
| `02_company_dossier_deccan_infra_high_risk.md` | **AI Risk &amp; Underwriter** → Company Risk Intelligence | Catches invalid GSTIN (`27AAACD9988M1Z9`), NACH bounces &amp; NCLT notice → **High Risk / Ineligible**. |
| `03_financial_statement_sahyadri_auto.pdf` | **AI Risk &amp; Underwriter** → Upload PDF (`#intel-file`) | Real **2-page formatted PDF** analyzed live via Gemini Vision (Vercel) or `pypdf` + Chroma RAG (Local). |
| `04_bulk_invoices_multi_cycle.csv` | **My Invoices** → Bulk CSV Import *(as `AIRTEL`)* | Imports **18 valid invoices** across 9 companies and cleanly rejects **2 intentional bad rows**. |
| `05_invoice_clean_tata_steel.md` | **AI Risk &amp; Underwriter** → AI Invoice Verifier | Valid GSTINs + exact 18% GST math + IRN/e-Way Bill → **`VERIFIED`**. |
| `06_invoice_fraud_anomaly_shell.md` | **AI Risk &amp; Underwriter** → AI Invoice Verifier | Flags invalid GSTIN (`27ZZZZZ9999Z9Z9`), rigged GST math &amp; missing e-Way Bill → **`HIGH_RISK`**. |
| `07_trade_credit_subrogation_claim_case.md` | **Trade Credit Protection** / **AI Copilot** | Walks through `SUB-9042` 90-day default, 80% protection payout (₹36 L) &amp; receivable auto-intercept. |

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

## Tech Stack, Frameworks &amp; File Map

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/tech-stack-dark.svg">
    <img src="assets/readme/tech-stack-light.svg" width="880" alt="Money Routing Tech Stack: Zero-Build HTML5/Canvas Frontend, Deterministic DFS & GSTIN Math Engine, 3-Tier AI Failover (Gemini, Groq, OpenRouter), LangChain + DuckDuckGo + Chroma RAG Agent Kit, and Dual Local Python/SQLite + Vercel Node/Supabase Runtime.">
  </picture>
</p>

### Frameworks &amp; Technologies Used

| Layer | Technologies &amp; Frameworks | Why We Chose It |
| :--- | :--- | :--- |
| **Frontend &amp; Graph UI** | HTML5, CSS3, Vanilla ES6 JavaScript, HTML5 Canvas 2D | Zero build step, instant loads, custom interactive Payment Dependency Graph &amp; floating Copilot widget. |
| **Core Financial Math** | Depth-First Search (DFS) Cycle Netting, Indian GSTIN Regex + **Luhn mod-36 Checksum**, B2B CIBIL Scoring (300–900) | 100% deterministic, auditable math—AI never hallucinates accounting balances. |
| **3-Tier Live AI Failover** | **Tier 1:** Google Gemini (`gemini-3.5-flash-lite`) · **Tier 2:** Groq LPU (`qwen/qwen3.8-27b`) · **Tier 3:** OpenRouter (`nvidia/nemotron-3.5-super-vl:free`) | Automatic failover across 3 providers with 7s timeouts + custom `User-Agent` headers so AI never goes down. |
| **RAG &amp; AI Agent Kit** | **LangChain**, **DuckDuckGo (`ddgs`)**, **ChromaDB**, **HuggingFace** (`all-MiniLM-L6-v2`), **Ollama** (`qwen3:0.6b`), **PyPDF**, **Gradio** | API-keys-first research pipeline with local Ollama/HuggingFace fallback and 14 `@tool`-wrapped financial verifiers. |
| **Local Server &amp; DB** | Python 3.10+ Standard Library (`http.server`, `sqlite3`, `urllib`) | Core web app runs locally with **zero `pip install` required**; optional `.venv` unlocks LangChain/RAG. |
| **Cloud Production** | **Vercel** Serverless Functions (Node.js) + **Supabase** (PostgreSQL REST) | Free-tier cloud deployment with live `/test` diagnostics and persistent cloud ledger state. |

### What Every File in This Repository Does

| File / Folder | Role &amp; Framework |
| :--- | :--- |
| `index.html` &amp; `css/styles.css` | Single-page FinTech workspace UI: Dashboard, Client Portal, Payment Graph, Clearinghouse, AI Risk &amp; Underwriter, Verification Tracker, and `/test` Diagnostics. |
| `js/app.js` | Main UI controller: state sync, CSV/PDF/Markdown uploaders, AI verdict persistence onto invoices &amp; companies, and live `/test` runner. |
| `js/netting-engine.js` | Client-side DFS multilateral debt cycle detector, working-capital savings math, and B2B CIBIL (300–900) calculator. |
| `js/agent-orchestrator.js` | 4-Agent clearing pipeline: Agent 1 (GSTIN checksum + AI fraud gate), Agent 2 (zero-cash netting), Agent 3 (AI-gated NBFC matching), Agent 4 (`SUB-XXXX` subrogation). |
| `js/copilot.js` | Floating client-personalized **Money Routing Copilot** wired to live `POST /api/ai/chat` (Gemini → Groq → OpenRouter) with instant offline fallback. |
| `js/graph.js`, `js/store.js`, `js/ai-client.js` | Interactive Canvas 2D debt graph renderer, localStorage/API persistence adapter, and frontend AI client. |
| `run.py` &amp; `backend/server.py` | Zero-dependency Python HTTP server serving the frontend + all `/api/*` endpoints (`/api/health`, `/api/state`, `/api/ai/test`, `/api/ai/chat`, `/api/ai/company-intel`, `/api/ai/verify-invoice`, `/api/ai/underwrite`). |
| `backend/ai_engine.py` | 3-Tier AI Failover Router, live `/api/ai/test` key probes, GSTIN Luhn mod-36 engine, invoice auditor, credit underwriter, profit optimizer, and Copilot chat handler. |
| `backend/company_intel.py` | 5-stage Company Risk Intelligence pipeline: GSTIN Check → DuckDuckGo Search → Chroma RAG → LLM Synthesis → Trust Score &amp; B2B CIBIL. |
| `backend/netting_service.py` &amp; `backend/db.py` | Server-side Python DFS netting engine, CSV parser, and dual SQLite / Supabase persistence store. |
| `api/ai.js`, `api/health.js`, `api/state.js`, `api/netting.js`, `vercel.json` | Vercel Node.js serverless mirrors of every API endpoint + SPA routing so `/test` and `/api/*` run seamlessly in production. |
| `llm.py`, `rag_service.py`, `rag.py`, `shared_tools.py`, `agent.py` | Standalone LangChain + Chroma RAG + Gradio Agent Kit exposing all 14 deterministic math &amp; verification functions as LLM `@tool`s. |
| `tests/test_netting.py` &amp; `test_data/` | 9 automated unit tests (`python run.py --test`) + 7 realistic corporate test files (dossiers, 2-page PDF, 20-row CSV, clean &amp; fraud invoices). |

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

## System Architecture &amp; AI Verification Flow

<details open>
<summary><b>System Architecture Diagram</b></summary>
<br>
<p align="center">
  <img src="docs/diagrams/architecture.svg" width="880" alt="Money Routing System Architecture">
</p>
</details>

<details>
<summary><b>Document Approval Gate, 6 Checkpoints &amp; AI Agent Workflow</b></summary>
<br>
<p align="center">
  <img src="docs/diagrams/agent-workflow.svg" width="880" alt="Approval Gate and AI Agent Verification Workflow">
</p>
</details>

<details>
<summary><b>Zero-Cash Multilateral Netting Diagram</b></summary>
<br>
<p align="center">
  <img src="docs/diagrams/zero-cash-netting.svg" width="880" alt="Zero-Cash Multilateral Netting Diagram">
</p>
</details>

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

## Run Locally or Deploy

### 1. Instant Local Run *(Zero Dependencies)*

```bash
git clone <your-repo-url>
cd money-routing
python run.py
```

Open **`http://localhost:8000`** for the app or **`http://localhost:8000/test`** for live API diagnostics.

<details>
<summary><b>2. Full Local AI + DuckDuckGo + Chroma RAG Setup (Windows PowerShell `.venv`)</b></summary>
<br>

```powershell
# Create & activate Python 3.1x virtual environment
py -m venv .venv
.\.venv\Scripts\Activate.ps1

# Install optional LangChain, DuckDuckGo & Chroma RAG packages
python -m pip install --upgrade pip
pip install -r requirements-agents.txt

# Run unit tests (9/9) and start server
python run.py --test
python run.py --port 8000
```

Create a `.env.local` file in the project root (already excluded by `.gitignore`):

```env
GEMINI_API_KEY=your_gemini_key
GROQ_API_KEY=your_groq_key
OPENROUTER_API_KEY=your_openrouter_key
LLM_MODE=auto
EMBEDDING_MODE=auto
OLLAMA_MODEL=qwen3:0.6b
```

</details>

<details>
<summary><b>3. Deploy to Vercel (Production Cloud)</b></summary>
<br>

1. Import this GitHub repository into **Vercel** (Framework Preset: **Other**, no build command needed).
2. Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` (and optionally `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `DB_BACKEND=supabase`) in **Project Settings → Environment Variables**.
3. Deploy and visit **`/test`** to confirm `workingAiCount: 3/3` live.

</details>

<p align="center"><img src="assets/readme/line.svg" width="100%" height="4" alt=""></p>

<p align="center">
  <sub><b>Money Routing v1.1.0</b> &middot; Indian B2B Multilateral Clearinghouse, NBFC Escrow Bridge &amp; AI Credit Bureau &middot; <a href="https://money-routing.vercel.app/">Live App</a> &middot; <a href="https://money-routing.vercel.app/test">Live /test</a> &middot; <a href="test_data/README.md">Test Suite</a></sub>
</p>
