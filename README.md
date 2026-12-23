# ClearLoop — B2B Multilateral Payment & Cycle Clearing Platform

**Version:** `0.1.0`  
**Domain:** B2B FinTech · Working Capital Optimization · Multilateral Debt Netting  

ClearLoop is a B2B clearinghouse platform that detects closed payment dependency loops across a network of enterprises and settles overlapping receivables and payables **simultaneously with zero cash movement**.

---

## The Problem

In B2B supply chains, businesses frequently get trapped in circular liquidity gridlock:
- **Airtel** owes **L&T** ₹48 Lakhs
- **L&T** owes **UltraTech Cement** ₹62 Lakhs
- **UltraTech Cement** owes **Airtel** ₹35 Lakhs

Even though ₹35 Lakhs can cancel out around the loop, each company waits 60–90 days for cash inflows or borrows expensive working-capital credit to settle invoices bilaterally.

## The Solution (Multilateral Cycle Clearing)

ClearLoop models B2B invoices as a weighted directed graph $G = (V, E)$:
1. **Companies onboard** with their GSTIN / Tax Number and company profile.
2. **Clients file invoices** (Payables owed or Receivables expected) tagged with GSTIN, Invoice Number, Counterparty, Amount, and Due Date.
3. **The Netting Engine detects elementary payment cycles** ($A \to B \to C \to A$) and computes the maximum clearable flow $\Delta = \min_{e \in C} w(e)$ along each cycle.
4. **One-click Cycle Settlement** reduces every edge in the cycle by $\Delta$, extinguishing $|C| \times \Delta$ in gross B2B obligations while **mathematically preserving every company's exact net financial position**.

---

## Key Features in v0.1.0

- **Admin Clearinghouse Dashboard**
  - Monitor a pre-seeded pool of **10 major Indian B2B enterprises** (Bharti Airtel, UltraTech Cement, L&T, Tata Steel, Reliance Jio, Mahindra Logistics, Infosys BPM, Asian Paints, Bharat Forge, Siemens India) plus newly registered companies.
  - **Interactive Payment Dependency Graph**: Visualizes directed debt flows, hover tooltips, node filtering, and animated highlighting of selected payment cycles.
  - **Cycle Detection & Netting Optimizer**: Lists all active payment cycles, shows exact gross debt cleared and liquidity freed, and supports **Settle Single Cycle** or **Auto-Clear All Cycles**.
  - **Settlement Audit Ledger**: Immutable log of every multilateral clearing event with before/after net-position verification.
- **Client Portal (Company View)**
  - Switch into any registered company (e.g., **Bharti Airtel** or **UltraTech Cement**).
  - **File Bills / Invoices**: Submit invoices with **Tax Number (GSTIN)**, **Invoice Number**, **Counterparty**, **Direction (Payable vs. Expected Receivable)**, **Amount (₹ Lakhs)**, and **Due Date**.
  - View **Accounts Receivable**, **Accounts Payable**, **Net Position**, and **Cycle-Settled Invoices**.
- **Company Self-Registration**
  - Onboard new B2B clients directly into the live clearing pool with GSTIN validation, sector tagging, and instant availability in both the Admin Graph and Client Portal.
- **Python Backend & Unit Tests**
  - Includes a Python mirror of the multilateral netting engine (`backend/netting_service.py`), a zero-dependency local server (`backend/server.py`), and automated unit tests (`tests/test_netting.py`).

---

## Quick Start (Zero-Setup Hackathon Demo)

### Option 1: Open Directly in Browser (Fastest)
1. Unzip `clearloop-v0.1.0.zip`.
2. Double-click `index.html` (or open it in Chrome, Edge, or Firefox).
3. Everything runs locally with `localStorage` persistence. Use **"Reset Demo Data"** in the top bar anytime before pitching to judges.

### Option 2: Run with Local Python Server
```bash
cd clearloop-v0.1.0
python3 backend/server.py
```
Then open `http://localhost:8000` in your browser.

### Run Automated Netting Engine Tests
```bash
cd clearloop-v0.1.0
python3 -m unittest discover -s tests -v
```

---

## 3-Minute Hackathon Demo Script

1. **Admin View (0:00–1:00):** Show the 10-company pool and the live payment graph. Point out the **Detected Payment Cycles** panel showing over ₹4 Cr of circular B2B debt stuck in loops.
2. **Highlight & Settle a Cycle (1:00–1:45):** Hover/select the `Airtel → L&T → UltraTech → Airtel` loop on the graph. Click **"Settle Cycle"** and show ₹105 Lakhs of gross debt vanish instantly while every company's Net Position stays unchanged.
3. **Client Portal (1:45–2:30):** Switch to **Bharti Airtel** or **UltraTech Cement** in the Client Portal. File a new invoice with a GSTIN and Invoice Number creating a fresh loop, then jump back to Admin to watch the graph detect the new cycle in real time.
4. **Self-Registration (2:30–3:00):** Register a brand-new company (e.g., *Wipro Enterprises*) on the **Register Company** tab and show it appear immediately in the clearing pool.

---

## Project Structure

```text
clearloop-v0.1.0/
├── VERSION                  # Semantic version tag (0.1.0)
├── README.md                # Project overview, quickstart, and demo guide
├── HANDOVER.md              # Full technical handover for developers & AI models
├── index.html               # Single-entry web application
├── css/
│   └── styles.css           # Responsive executive FinTech UI stylesheet
├── js/
│   ├── data.js              # Seed data (10 Indian B2B companies + overlapping cycles)
│   ├── netting-engine.js    # Graph cycle detection & multilateral netting engine
│   ├── graph.js             # Interactive HTML5 Canvas directed graph renderer
│   └── app.js               # UI controller, Client Portal, Registration, Audit Log
├── backend/
│   ├── netting_service.py   # Python implementation of the netting engine
│   └── server.py            # Local HTTP + JSON API server (Python stdlib)
└── tests/
    └── test_netting.py      # Unit tests for netting math & balance invariance
```

---

## Versioning Policy

Every iteration increments `VERSION`, updates the changelog in `HANDOVER.md`, and packages a new zip archive named `clearloop-vX.Y.Z.zip`.
