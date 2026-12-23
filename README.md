# ClearLoop — B2B Multilateral Payment & Cycle Clearing Platform

**Version:** `0.3.0`  
**Domain:** B2B FinTech · Working Capital Optimization · Multilateral Debt Netting  

ClearLoop detects circular B2B invoice dependencies across corporate networks, collects multi-party treasury consent, and settles overlapping receivables and payables **simultaneously with zero cash movement**.

---

## What's New in v0.3.0 (Hackathon Live-Deploy Ready)

- **One-Click Live Local Launcher (`run.py`):** Run `python3 run.py` to auto-initialize the local SQLite database, start the live server, print your local + hackathon Wi-Fi LAN URL, and open the dashboard in your browser automatically.
- **Local Persistent Database (SQLite):** Zero-dependency `backend/db.py` persists companies, invoices, consent proposals, and settlements to `data/clearloop.db` so multiple laptops/tabs stay in sync.
- **Cloud Database (Supabase PostgreSQL):** Ready-to-run `supabase/schema.sql`, `.env.example`, and an in-dashboard **DB Settings** modal to connect your Supabase Project URL + Anon Key in seconds.
- **Vercel Deployment Ready:** Includes `vercel.json` plus zero-dependency serverless functions (`/api/health` and `/api/netting`).
- **Clean `.gitignore`:** Ignores `.env`, local SQLite `.db` files, Python caches, `.vercel`, and synced `.zip.done` archives.

---

## Quick Start

### 1. One-Click Local Live Demo (Recommended for Hackathon)
```bash
python3 run.py
```
Useful flags:
- `python3 run.py --reset` — Wipe and re-seed the 10-company demo pool before pitching.
- `python3 run.py --test` — Run all automated unit & database tests.
- `python3 run.py --port 8080` — Launch on a custom port.

### 2. Connect Cloud Supabase (Optional, 30 Seconds)
1. Open your **Supabase Dashboard → SQL Editor** and run `supabase/schema.sql`.
2. Either:
   - Click the **`DB: ...`** button in the ClearLoop top bar and paste your **Supabase Project URL** and **Anon Key** (works both locally and on Vercel), **OR**
   - Copy `.env.example` to `.env`, set `DB_BACKEND=supabase`, fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY`, and run `python3 run.py`.

### 3. Deploy to Vercel (1 Command)
```bash
npx vercel --prod
```
Or push this folder to GitHub and import it in **Vercel → Add New Project** (zero build step required).

---

## Project Structure

```text
clearloop-v0.3.0/
├── VERSION                  # 0.3.0
├── run.py                   # One-click live local launcher (SQLite + auto-browser)
├── vercel.json              # Vercel static + serverless routing config
├── .gitignore               # Python, SQLite, Vercel, Supabase, OS ignores
├── .env.example             # Local SQLite & Cloud Supabase env template
├── README.md                # Quickstart, deployment, and demo guide
├── HANDOVER.md              # Full technical handover for developers & AI models
├── index.html               # Dashboard UI (Admin, Client Portal, Registration, DB Modal)
├── css/styles.css           # Executive FinTech UI stylesheet
├── js/
│   ├── data.js              # 10 Indian B2B companies + 4 active overlapping cycles
│   ├── netting-engine.js    # Cycle detection, netting math, CSV parser, Certificate HTML
│   ├── storage.js           # Unified adapter: SQLite API / Cloud Supabase / LocalStorage
│   ├── graph.js             # Interactive HTML5 Canvas directed payment graph
│   └── app.js               # UI controller, consent queue, CSV import, DB settings
├── api/
│   ├── health.js            # Vercel serverless GET /api/health
│   └── netting.js           # Vercel serverless POST /api/netting
├── backend/
│   ├── db.py                # Local SQLite + Cloud Supabase PostgREST store
│   ├── netting_service.py   # Python netting engine
│   └── server.py            # Live HTTP + JSON state API server
├── supabase/
│   └── schema.sql           # PostgreSQL tables & demo RLS policies
└── tests/
    └── test_netting.py      # Automated netting + SQLite persistence tests
```
