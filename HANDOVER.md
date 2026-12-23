# ClearLoop — Technical Handover Document

**Current Version:** `0.3.0`  
**Last Updated:** `2026-12-24`  
**Purpose:** Complete architectural and operational context so any developer or AI model can immediately continue building, deploying, or debugging ClearLoop.

---

## 1. Architecture Overview (v0.3.0)

ClearLoop now runs in **three seamless storage modes** with zero external package installs (`pip install` or `npm install` not required):

1. **Local SQLite Mode (Default via `python3 run.py`):**
   - `run.py` initializes `data/clearloop.db` via `backend/db.py` (`SQLiteStore`), starts `backend/server.py` on `0.0.0.0:8000` (auto-picking an open port if busy), displays both `localhost` and LAN Wi-Fi URLs, and opens the browser.
   - Frontend `js/storage.js` auto-detects `/api/state` and persists all mutations via `PUT /api/state` and `POST /api/reset`.
2. **Cloud Supabase Mode (PostgreSQL via PostgREST):**
   - Run `supabase/schema.sql` in Supabase SQL Editor.
   - **Browser-Direct (works on Vercel):** Users click the `DB:` button in the topbar and enter `SUPABASE_URL` + `SUPABASE_ANON_KEY`. `js/storage.js` talks directly to Supabase PostgREST.
   - **Server-Side (via `.env`):** Set `DB_BACKEND=supabase`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY` in `.env` and run `python3 run.py`. `backend/db.py` (`SupabaseStore`) handles all persistence via stdlib `urllib.request`.
3. **Offline Browser Mode (`file://` or static Vercel without Supabase):**
   - Automatically falls back to `localStorage` (`clearloop_state_v0_3_0`).

---

## 2. API Endpoints

### Local Python Server (`backend/server.py` / `run.py`)
- `GET /api/health` → `{ status, service, version, backend }`
- `GET /api/state` → Full `{ version, backend, companies, invoices, proposals, settlements }`
- `PUT /api/state` → Persists updated state to SQLite or Supabase
- `POST /api/reset` → Resets DB to initial 10-company / 16-invoice demo pool
- `POST /api/netting/preview` → Runs Python cycle detection & auto-clear preview

### Vercel Serverless Functions (`api/` + `vercel.json`)
- `GET /api/health` (`api/health.js`) → Live health & version check
- `POST /api/netting` (`api/netting.js`) → Stateless multilateral cycle detection API

---

## 3. File Map (New/Updated in v0.3.0)

| File | Role |
| :--- | :--- |
| `run.py` | One-click live local launcher (`--port`, `--no-browser`, `--reset`, `--test`). |
| `.gitignore` | Ignores `.env`, `data/*.db`, `__pycache__`, `.vercel`, `node_modules`, `*.zip.done`. |
| `.env.example` | Environment template for `PORT`, `DB_BACKEND`, `SQLITE_PATH`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. |
| `vercel.json` | Vercel routing and security headers. |
| `api/health.js`, `api/netting.js` | Zero-dependency Vercel Node serverless endpoints. |
| `supabase/schema.sql` | PostgreSQL DDL for `companies`, `invoices`, `proposals`, `settlements` + demo RLS policies. |
| `backend/db.py` | `SQLiteStore`, `SupabaseStore`, `.env` loader, and seed data. |
| `backend/server.py` | Serves static UI + `/api/state`, `/api/reset`, `/api/health`, `/api/netting/preview`. |
| `js/storage.js` | Browser unified storage adapter (Supabase PostgREST → Local SQLite API → `localStorage`). |
| `tests/test_netting.py` | Unit tests for netting math, CSV parsing, working-capital impact, and SQLite persistence. |

---

## 4. Changelog

- **`v0.3.0` (2026-12-24):**
  - Added `.gitignore`, `.env.example`, `vercel.json`, and Vercel serverless endpoints (`api/health.js`, `api/netting.js`).
  - Added persistent local SQLite database (`backend/db.py`, `data/clearloop.db`).
  - Added Cloud Supabase PostgreSQL schema (`supabase/schema.sql`), backend `SupabaseStore`, browser `js/storage.js` PostgREST adapter, and topbar DB Settings modal.
  - Added one-click live demo runner `run.py` (auto-DB init, LAN IP display, auto-browser launch, `--reset`, `--test`).
  - Added SQLite persistence tests to `tests/test_netting.py`.
- **`v0.2.0` (2026-12-24):** Multi-party treasury consent workflow, CSV bulk ERP upload, downloadable Multilateral Set-Off Certificates, Working Capital Impact bar.
- **`v0.1.0` (2026-12-24):** Initial MVP (10-company pool, Canvas dependency graph, cycle netting engine, Client Portal, self-registration).

---

## 5. Next-Version Roadmap (`v0.4.0+`)

1. **Two-Way Invoice Reconciliation:** Require counterparty confirmation on filed bills before inclusion in netting cycles.
2. **Global Max-Circulation Optimizer:** Add a LP/Min-Cost-Flow comparison mode vs. greedy cycle-by-cycle clearing.
3. **Live Auto-Polling / Supabase Realtime:** Push live graph updates across multiple browser tabs without manual refresh.
