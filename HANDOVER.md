# ClearLoop — Technical Handover Document

**Current Version:** `0.1.0`  
**Last Updated:** `2026-12-24`  
**Purpose:** Complete architectural and operational context so any developer or AI model can immediately understand, extend, debug, and version-bump this project without needing prior chat history.

---

## 1. Product Vision & Business Domain

ClearLoop is a **B2B Multilateral Debt Netting & Payment Cycle Clearing Platform** built for a FinTech hackathon.

- **Core Value Proposition:** Detect circular B2B invoice dependencies ($A \to B \to \dots \to A$) across a pool of registered corporate clients and execute **multilateral set-offs** that extinguish gross payables/receivables with zero cash movement.
- **Target Market Context:** Built with Indian B2B enterprise conventions — **GSTIN (15-character Indian Tax Number)**, **Invoice Numbers**, and **₹ INR (Lakhs / Crores)** formatting — while remaining currency/tax-format extensible.
- **Three User Surfaces:**
  1. **Admin Clearinghouse Dashboard:** Views the full network pool (10 pre-seeded companies + registered clients), interactive directed payment graph, detected cycles, one-click cycle settlement, auto-clear all cycles, and settlement audit ledger.
  2. **Client Portal:** Allows switching into any registered company (e.g., *Bharti Airtel Ltd*, *UltraTech Cement Ltd*) to file payables or expected receivables (with GSTIN, invoice number, counterparty, amount, due date) and track open vs. cycle-cleared obligations.
  3. **Company Registration:** Self-service onboarding form for new companies to join the clearing pool.

---

## 2. Architecture & File Map

The project is intentionally **zero-build and zero-dependency** so it can be demoed immediately by opening `index.html` directly via `file://` OR served via `python3 backend/server.py`.

> **Important Technical Constraint:** Frontend scripts in `index.html` use classic `<script src="js/...">` tags attached to `window.ClearLoop` instead of ES Modules (`type="module"`) so double-clicking `index.html` works locally without browser `file://` CORS blocks. Keep this pattern unless migrating to a Vite/Next.js build pipeline.

| File | Responsibility |
| :--- | :--- |
| `VERSION` | Single source of truth for the current semantic version (`0.1.0`). |
| `README.md` | Judge-facing overview, quickstart instructions, and 3-minute demo script. |
| `HANDOVER.md` | This document — technical spec, schemas, algorithms, and roadmap. |
| `index.html` | App shell with 3 primary views (`admin`, `client`, `register`), modals, and canvas host. |
| `css/styles.css` | Full design system (slate/indigo/emerald FinTech palette, responsive grid, tables, badges). |
| `js/data.js` | Exposes `window.ClearLoop.SeedData`: 10 pre-seeded Indian B2B enterprises and 16 realistic invoices forming 4 overlapping cycles plus 2 non-cyclic residual edges. |
| `js/netting-engine.js` | Exposes `window.ClearLoop.NettingEngine`: graph aggregation, canonical elementary cycle detection, cycle ranking, single-cycle settlement, iterative auto-clear, and net-balance invariance verification. |
| `js/graph.js` | Exposes `window.ClearLoop.GraphView`: interactive HTML5 `<canvas>` directed graph renderer with circular layout, curved edges (to separate bidirectional flows $A \to B$ and $B \to A$), directional arrowheads, edge amount labels, hover tooltips, node dragging, and highlighted cycle overlays. |
| `js/app.js` | Application state store (`localStorage` key: `clearloop_state_v0_1_0`), DOM rendering, event wiring, GSTIN validation, invoice filing, company registration, and audit log rendering. |
| `backend/netting_service.py` | Python 3 port of `NettingEngine` with identical math, ready to wire into FastAPI/PostgreSQL. |
| `backend/server.py` | Stdlib `http.server` serving static frontend files plus JSON endpoints (`GET /api/health`, `POST /api/netting/preview`). |
| `tests/test_netting.py` | `unittest` suite verifying cycle detection, multi-cycle clearing, residual edge accuracy, and strict net-position conservation. |

---

## 3. Data Schemas

### 3.1 Company Object
```json
{
  "id": "AIRTEL",
  "name": "Bharti Airtel Ltd",
  "shortName": "Airtel",
  "gstin": "07AAACB2894G1Z1",
  "sector": "Telecom",
  "city": "New Delhi",
  "contactEmail": "treasury@airtel.in",
  "registeredAt": "2026-12-20T09:00:00Z"
}
```

### 3.2 Invoice / Obligation Object
An invoice represents a directed payment obligation: **`fromId` (Debtor / Payer) owes `toId` (Creditor / Payee)**.
```json
{
  "id": "INV-1001",
  "invoiceNumber": "INV/2026/AT-LN-01",
  "taxNumber": "07AAACB2894G1Z1",
  "fromId": "AIRTEL",
  "toId": "LNT",
  "originalAmount": 48.0,
  "remainingAmount": 48.0,
  "dueDate": "2027-01-15",
  "description": "5G Tower Civil Infrastructure",
  "status": "OPEN",
  "filedBy": "AIRTEL",
  "createdAt": "2026-12-21T10:30:00Z"
}
```
- **Units:** All monetary amounts are stored as floating-point numbers in **₹ Lakhs** (rounded to 2 decimal places). `100.0` = `₹1.00 Cr`.
- **Statuses:** `"OPEN"` (`remainingAmount === originalAmount`), `"PARTIAL"` (`0 < remainingAmount < originalAmount`), `"SETTLED"` (`remainingAmount === 0`).

### 3.3 Settlement Log Entry
```json
{
  "id": "SET-1703376000000",
  "timestamp": "2026-12-24T00:30:00Z",
  "cycleNodes": ["AIRTEL", "LNT", "ULTRATECH"],
  "hopCount": 3,
  "clearedPerEdge": 35.0,
  "grossDebtCleared": 105.0,
  "affectedInvoices": [
    { "invoiceNumber": "INV/2026/AT-LN-01", "fromId": "AIRTEL", "toId": "LNT", "amountReduced": 35.0 }
  ],
  "invarianceVerified": true
}
```

---

## 4. Multilateral Netting Algorithm (`NettingEngine`)

### 4.1 Graph Construction
1. Filter all invoices with `remainingAmount > 0.001`.
2. Aggregate parallel invoices between the same ordered pair `(fromId, toId)` into a single weighted directed edge whose weight is `sum(remainingAmount)`.

### 4.2 Cycle Detection
- Runs a bounded canonical DFS from each node $s$, only traversing nodes with lexicographical index $\ge s$ to avoid duplicate rotations of the same cycle (e.g., `A→B→C` is canonical; `B→C→A` is skipped).
- Default max cycle length is `6` hops (configurable via `maxDepth`) to keep browser latency instant even as the company pool grows.
- For each detected cycle $C = [v_0, v_1, \dots, v_{k-1}]$:
  - `minEdge = min(weight(v_i, v_{(i+1) mod k}))`
  - `grossCleared = minEdge * k` (total obligation volume extinguished across all $k$ participants)
- Cycles are sorted descending by `grossCleared` so the highest-liquidity-impact loops appear first.

### 4.3 Settlement Execution & FIFO Invoice Allocation
When settling cycle $C$ by amount $\Delta = \text{minEdge}$:
- For each directed hop $(u \to v)$ in $C$, sort open invoices between $u$ and $v$ by earliest `dueDate` (FIFO) and deduct $\Delta$ across them until fully allocated.
- Update invoice `status` (`PARTIAL` or `SETTLED`).

### 4.4 Mathematical Invariance Guarantee
For every company $v \in V$:
$$\text{NetPosition}(v) = \text{TotalReceivables}(v) - \text{TotalPayables}(v)$$
Because every node in a cycle has both an incoming edge reduced by $\Delta$ and an outgoing edge reduced by $\Delta$:
$$\Delta \text{NetPosition}(v) = (-\Delta) - (-\Delta) = 0$$
Both `js/netting-engine.js` and `backend/netting_service.py` assert this invariant before and after every settlement.

---

## 5. Pre-Seeded Demo Graph (`js/data.js`)

10 Indian B2B companies with 16 initial invoices forming 4 clearable loops + 2 residual bilateral edges:
1. **3-Hop Telecom/Infra Loop:** `AIRTEL → LNT (₹48L) → ULTRATECH (₹62L) → AIRTEL (₹35L)` → Min `₹35L`, clears `₹105L`.
2. **4-Hop Steel/Logistics/Digital Loop:** `TATASTEEL → MAHLOG (₹54L) → JIO (₹38L) → SIEMENS (₹46L) → TATASTEEL (₹32L)` → Min `₹32L`, clears `₹128L`.
3. **4-Hop Cement/Auto/Paints Loop:** `ULTRATECH → MAHLOG (₹45L) → BHARATFRG (₹36L) → ASIANPNT (₹28L) → ULTRATECH (₹30L)` → Min `₹28L`, clears `₹112L`.
4. **3-Hop IT/Telecom/Automation Loop:** `INFYBPM → AIRTEL (₹25L) → SIEMENS (₹22L) → INFYBPM (₹30L)` → Min `₹22L`, clears `₹66L`.
5. **Residual Non-Cyclic Edges:** `LNT → TATASTEEL (₹80L)` and `ASIANPNT → INFYBPM (₹18L)` (remain after auto-clearing to demonstrate partial-network reality).

---

## 6. Versioning & Change Protocol

When making any changes to this project:
1. Bump the semantic version in `VERSION` (e.g., `0.1.0` → `0.2.0` for features, `0.1.1` for fixes).
2. Update the version badge in `index.html`, `localStorage` state key in `js/app.js` (if schema changed), `README.md`, and Section 7 (Changelog) below.
3. Package the entire folder into `clearloop-vX.Y.Z.zip`.

---

## 7. Changelog

- **`v0.1.0` (2026-12-24):** Initial hackathon MVP.
  - 10 pre-seeded Indian B2B companies + live self-registration with GSTIN format check.
  - Interactive HTML5 Canvas payment dependency graph with curved edges, arrowheads, node drag, hover tooltips, and cycle highlighting.
  - Multilateral cycle detection engine (JS + Python mirror) with FIFO invoice reduction and net-balance invariance verification.
  - Admin Clearinghouse Dashboard (single-cycle settle, auto-clear all, KPI metrics, audit ledger).
  - Client Portal for filing payable/receivable bills with Tax Number (GSTIN), Invoice Number, Counterparty, Amount, and Due Date.
  - Automated Python unit test suite (`tests/test_netting.py`).

---

## 8. Recommended Next-Version Roadmap (`v0.2.0+`)

1. **Multi-Party Consent / Approval Workflow (`v0.2.0`):** Require digital sign-off from each company in a proposed cycle before Admin executes settlement (simulate approve/reject toggles per client).
2. **Global Min-Cost Flow / Linear Programming Optimizer (`v0.2.0`):** Upgrade greedy cycle-by-cycle clearing to global maximum circulation (LP / Max-Flow) so overlapping cycles always achieve the mathematically maximum possible gross debt reduction.
3. **GST / e-Invoice Verification & CSV Bulk Upload (`v0.3.0`):** Allow clients to upload Tally/ERP invoice CSVs and auto-match counterparty invoices (two-way reconciliation).
4. **Settlement Certificate PDF / JSON Export (`v0.3.0`):** Generate legally structured multilateral set-off credit/debit notes for accounting teams.
5. **Persistent Backend (`v0.4.0`):** Wire `backend/netting_service.py` to FastAPI + SQLite/PostgreSQL with JWT auth per corporate client.
