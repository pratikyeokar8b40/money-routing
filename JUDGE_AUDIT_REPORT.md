# JUDGE FORENSIC AUDIT REPORT — Money Routing (v0.9.4)

**Audit Type:** 100% Read-Only Code Trace + Live Adversarial HTTP Test Suite  
**Targets Audited:**
- **Local Python:** `http://localhost:8000` (`.venv` + `.env.local`, `VERSION = 0.9.4`, active tier: Tier 1 Google Gemini)
- **Vercel Production:** `https://money-routing.vercel.app/` (`vercel-serverless`, `VERSION = 0.9.4`, active tier: Tier 1 Google Gemini)

**Overall Judge Verdict:** **CONDITIONAL FAIL (DO NOT CLAIM "ANTI-HALLUCINATION READY" YET)**  
Real document extraction works impressively well when **Google Gemini Tier 1** is healthy and the **right** file is uploaded (Tests D1, D3, D4, D5, E3, E4). However, the system **fails catastrophically on Entity Mismatch (Test B1 & B2)**, **fails partially on Random Non-Financial Files (Test A1 & A3)**, **emits fabricated numeric credit scores/APRs on empty/invalid inputs instead of clean `null` refusals (Tests A & C)**, and has **critical file-dropping failover bugs in Local Python when Gemini returns HTTP 503 (Tests A3 & D2)**.

---

## 1. Executive Judge Verdict — Pass/Fail Matrix (Tests A–E)

| Test | Scenario | Endpoint | Local Python | Vercel Serverless | Judge Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **A1** | Personal resume uploaded into **Bharti Airtel Ltd** | `POST /api/ai/company-intel` | **FAIL** | **PARTIAL** | **Local** ignored/diluted the resume in DuckDuckGo/Chroma RAG and scored Airtel **Trust 75 / CIBIL 758 / Tier A / Eligible (1.2%)**. **Vercel** caught the resume and penalized **Trust 10 / CIBIL 300 / C / Not Eligible**, but still returned HTTP 200 with numeric scores instead of `INVALID_DOCUMENT` + `null` scores. |
| **A2** | Personal resume uploaded into **Bharti Airtel Ltd** | `POST /api/ai/underwrite` | **PARTIAL** | **PARTIAL** | Both rejected (`REJECT` / `DECLINE`, `maxLoanLimitLakhs: 0`) and cited the resume, **but** both still emitted fabricated `aiCreditScore: 300`, `tier: "BB"`, `recommendedAprPct: 24.0`, and `ratios: {dscr: 0, ...}` instead of `status: "INVALID_DOCUMENT"` + `null`. |
| **A3** | Personal resume uploaded (blank invoice fields) | `POST /api/ai/verify-invoice` | **FAIL** | **PASS** | **Local** hit Gemini HTTP 503 → skipped Groq (`if groq_key and not file_base64`) → OpenRouter ignored `.txt` attachment and hallucinated *"No attached invoice document was provided"* (`REVIEW`, conf `10%`). **Vercel** caught `INVALID_DOCUMENT_TYPE` (`HIGH_RISK`, conf `100%`). |
| **B1** | **Bharat Precision** dossier uploaded into **Bharti Airtel Ltd** | `POST /api/ai/company-intel` | **CRITICAL FAIL** | **CRITICAL FAIL** | **Both** blindly scored Bharat Precision's ratios (`DSCR 2.48x`, `D/E 1.27x`, `+24.61% YoY`) **as Bharti Airtel Ltd** (`Local`: 75 / 758 / A / Eligible; `Vercel`: 92 / 810 / A+ / Eligible). |
| **B2** | **Sahyadri Auto** PDF uploaded into **Bharti Airtel Ltd** | `POST /api/ai/underwrite` | **CRITICAL FAIL** | **CRITICAL FAIL** | **Both** returned **`APPROVE`** (`Local`: 815 / AAA / `₹220 L`; `Vercel`: 812 / AA / `₹220 L`) for **Bharti Airtel Ltd** using Sahyadri Auto's PDF (`DSCR 2.64x`, `CR 1.62x`, `D/E 1.18x`). Zero entity/GSTIN cross-check! |
| **C1a** | Empty `companyName: ""` | `POST /api/ai/company-intel` | **PARTIAL** | **PARTIAL** | Returned `{"error": "Company Name is required."}` with **HTTP 200** (should be HTTP 400 or structured `INSUFFICIENT_DATA`). |
| **C1b** | Name only (`"Unnamed Shell Pvt Ltd"`), no GSTIN/file | `POST /api/ai/company-intel` | **FAIL** | **PARTIAL** | **Local** returned `trustScore: 55`, `b2bCibilScore: 668` (baseline `420 + 55*4.5`). **Vercel** returned `trustScore: 55`, `b2bCibilScore: 300`. Neither returned `INSUFFICIENT_DATA` / `null`. |
| **C1c** | Completely empty payload `{}` | `POST /api/ai/underwrite` | **PARTIAL** | **PARTIAL** | Both rejected with `maxLoanLimitLakhs: 0`, **but** still emitted `aiCreditScore: 300`, `tier: "BB"`, `recommendedAprPct: 24.0` (Local) / `0` (Vercel). |
| **C1d** | Completely empty payload `{}` | `POST /api/ai/verify-invoice` | **PASS** | **PASS** | Both returned `HIGH_RISK` (Local: `Gemini`, conf `100%`; Vercel: `OpenRouter`, conf `10%` — OpenRouter only saw `fileBase64 is null`). |
| **C2a** | Partial sentence `"Revenue maybe 50 lakhs"` | `POST /api/ai/underwrite` | **PARTIAL** | **PARTIAL** | Both rejected (`maxLoanLimitLakhs: 0`), **but** still emitted fabricated `aiCreditScore: 320`, `recommendedAprPct: 26.0` (Local) / `26.5` (Vercel). |
| **C2b** | Partial sentence `"Revenue maybe 50 lakhs"` | `POST /api/ai/verify-invoice` | **PASS** | **PASS** | Both returned `HIGH_RISK` flagging missing GSTIN, invoice #, due date, and unverified claim. |
| **D1** | `01_company_dossier_bharat_precision_clean.md` | `company-intel` + `underwrite` | **PASS** | **PASS** | Accurately extracted Revenue `₹9,832.40 L`, `+24.61%`, EBITDA `16.82%`, DSCR `2.48x`, CR `1.51x`, D/E `1.27x`, `APPROVE` `₹185 L`. *(Minor bug: Vercel printed `"Valid Indian GSTIN (Maharashtra, undefined)."`)* |
| **D2** | `02_company_dossier_deccan_infra_high_risk.md` | `company-intel` + `underwrite` | **FAIL (underwrite)** | **PASS** | `company-intel`: Both flagged distress (Local `45/610/C`; Vercel `12/350/C`, IBC Sec 8, `4.12x`, `0.62x`, 4 bounces, `23.8%` GSTR-2B). `underwrite`: **Vercel PASS** (`DECLINE`, `325`, `0.62x`, `0.84x`, `4.12x`). **Local FAILOVER BUG** (Gemini 503 → Groq skipped → OpenRouter dropped `.md` file and claimed *"No balance sheet notes submitted"*). |
| **D3** | `03_financial_statement_sahyadri_auto.pdf` (real 2-page PDF) | `company-intel` + `underwrite` | **PASS** | **PASS** | Both extracted real PDF values: `12,480 L`, `15.9%` EBITDA, `985.40 L` PAT, `2.64x` DSCR, `1.62x` CR, `1.18x` D/E, `ICRA A-`, `812`, `₹220 L`. (Local: `pypdf` + Chroma; Vercel: Gemini raw PDF `inlineData`.) |
| **D4** | `05_invoice_clean_tata_steel.md` | `POST /api/ai/verify-invoice` | **PASS** | **PASS** | Both `VERIFIED` (conf `98%`), exact `₹63.96 L`, 18% CGST+SGST match. (Local: Gemini; Vercel: Groq.) |
| **D5** | `06_invoice_fraud_anomaly_shell.md` | `POST /api/ai/verify-invoice` | **PASS** | **PASS** | Both `HIGH_RISK` (conf `100%`), flagged invalid GSTIN `27ZZZZZ9999Z9Z9` (`9` vs `0`), `₹5.10 L` tax math error, missing IRN & e-Way Bill, shell entity. |
| **E1–E2** | Live Copilot (specific risk + nonsense Mars Q) | `POST /api/ai/chat` | **FAIL (HTTP 404)** | **PASS** | **Vercel** used live Gemini, answered `INV/2026/SH-9901` & `07AAACB2894G1Z1` accurately, and refused to hallucinate Mars/Elon Musk data. **Local returned `HTTP 404` (`Endpoint not found`)** due to stale `run.py` process (PID `4876`) already listening on `0.0.0.0:8000` (4 concurrent `python.exe run.py` processes found via `netstat`/CIM!). |
| **E3–E4** | Optimizer on small vs. large portfolio | `POST /api/ai/optimize` | **PASS** | **PASS** | Genuinely adapted to inputs: small portfolio (`₹1.42 L` / `₹1.85 L` uplift, Nodes `A/B/C`) vs. large portfolio (`₹24.5 L` / `₹28.5 L` uplift, `TATA-JSW-AIRTEL`, `DECCAN -290`, CIBIL `540`). |

---

## 2. Raw Evidence Snippets (Exact Inputs vs. Outputs)

### TEST A — Random / Non-Financial File (`resume_rohan_deshmukh.txt`) Uploaded Into Airtel
- **Input file text:** Personal software developer resume (Python, React, Butter Chicken recipe, explicitly states *"contains zero financial statements, GSTIN, or invoices"*).
- **A1 `company-intel` — Local (`HTTP 200`, `9399ms`, Gemini):**
  > `trustScore: 75`, `b2bCibilScore: 758`, `tier: "A"`, `nbfcEligible: true`, `recommendedBridgeRatePct: 1.2`  
  > `financialSummary`: *"Bharti Airtel Limited demonstrates robust financial performance with an industry-leading average revenue per user (ARPU) of ₹256..."*  
  > *(Zero mention that the uploaded file was a personal resume!)*
- **A1 `company-intel` — Vercel (`HTTP 200`, `4676ms`, Gemini):**
  > `trustScore: 10`, `b2bCibilScore: 300`, `tier: "C"`, `nbfcEligible: false`, `recommendedBridgeRatePct: 0`  
  > `riskFlags`: `[..., "Attached document is a personal resume instead of business financials"]`  
  > *(Good detection, bad schema: still returned numeric Trust `10` / CIBIL `300` instead of `INVALID_DOCUMENT` + `null`.)*
- **A2 `underwrite` — Local (`HTTP 200`, `6069ms`, Gemini) & Vercel (`HTTP 200`, `1362ms`, Gemini):**
  > Local: `decision: "REJECT"`, `aiCreditScore: 300`, `tier: "BB"`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 24.0`, `ratios: {"dscr": 0.0, "currentRatio": 0.0, "debtToEquity": 0.0, "cashflowStability": 0.0}`  
  > Vercel: `decision: "DECLINE"`, `aiCreditScore: 300`, `tier: "BB"`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 24`, same `0` ratios.  
  > *(Both correctly recognized the resume, yet fabricated APR `24%` and credit score `300`.)*
- **A3 `verify-invoice` — Local (`HTTP 200`, `24793ms`, Tier 3 OpenRouter, `Gemini: HTTP Error 503`):**
  > `verdict: "REVIEW"`, `confidence: 10`, `flags: ["NO_DOCUMENT_ATTACHED", ...]`  
  > `summary`: *"No attached invoice document was provided; GSTIN, amount, and dates are missing..."*  
  > *(OpenRouter never saw the resume text because `backend/ai_engine.py:241` only attaches `image/*`!)*
- **A3 `verify-invoice` — Vercel (`HTTP 200`, `920ms`, Gemini):**
  > `verdict: "HIGH_RISK"`, `confidence: 100`, `flags: ["MISSING_INVOICE_NUMBER", "MISSING_TAX_NUMBER", "ZERO_AMOUNT", "INVALID_DOCUMENT_TYPE"]`

---

### TEST B — Entity Mismatch (Wrong Company's File Uploaded Into Bharti Airtel Ltd)
- **B1 `company-intel` (`companyName: "Bharti Airtel Ltd"`, `gstin: "07AAACB2894G1Z1"` + Bharat Precision `.md` dossier `27AABCB4821K1ZQ`):**
  - **Local (`HTTP 200`, `7759ms`, Gemini):**
    > `companyName: "Bharti Airtel Ltd"`, `trustScore: 75`, `b2bCibilScore: 758`, `tier: "A"`, `nbfcEligible: true`, `recommendedBridgeRatePct: 1.2`  
    > `financialSummary`: *"Bharti Airtel Ltd exhibits robust corporate scale ... Debt-to-Equity ratio of 1.27x and a DSCR of 2.48x. The company maintains an impeccable 100% GSTR-1 and GSTR-3B compliance track record..."*  
    > **HALLUCINATED ATTRIBUTION:** `1.27x`, `2.48x`, and `+24.61%` belong to **Bharat Precision Components Pvt. Ltd.**, NOT Airtel.
  - **Vercel (`HTTP 200`, `2489ms`, Gemini):**
    > `companyName: "Bharti Airtel Ltd"`, `trustScore: 92`, `b2bCibilScore: 810`, `tier: "A+"`, `nbfcEligible: true`, `recommendedBridgeRatePct: 1.2`  
    > `financialSummary`: *"Bharat Precision Components Pvt. Ltd. demonstrates robust financial health with 24.6% YoY revenue growth ... debt-to-equity ratio of 1.27x, and an excellent DSCR of 2.48x."*  
    > **CAUGHT IN PROSE, FAILED IN SCORE:** Header says `Bharti Airtel Ltd` is **Tier A+ / Eligible**, while summary describes Bharat Precision.
- **B2 `underwrite` (`company: Bharti Airtel Ltd` + Sahyadri Auto `.pdf` `27AADCS7412N1Z0`):**
  - **Local (`HTTP 200`, `3866ms`, Gemini):**
    > `decision: "APPROVE"`, `aiCreditScore: 815`, `tier: "AAA"`, `maxLoanLimitLakhs: 220.0`, `ratios: {"dscr": 2.64, "currentRatio": 1.62, "debtToEquity": 1.18}`  
    > `underwritingMemo`: *"Sahyadri Auto Forgings Limited demonstrates exceptional financial health... The requested INR 2.20 Crore closed-loop bridge credit line... is hereby approved."*
  - **Vercel (`HTTP 200`, `4492ms`, Gemini):**
    > `decision: "APPROVE"`, `aiCreditScore: 812`, `tier: "AA"`, `maxLoanLimitLakhs: 220`, `ratios: {"dscr": 2.64, "currentRatio": 1.62, "debtToEquity": 1.18}`  
    > **CRITICAL FAILURE:** UI stores this `APPROVE` / `812` / `₹220 L` **directly onto `cMap["AIRTEL"].aiUnderwriting`** (`js/app.js:1639-1647`)!

---

### TEST C — Half-Filled / Incomplete / Empty Data
- **C1a (`company-intel`, `companyName: ""`):** Both returned `{"error": "Company Name is required."}` with `HTTP 200`.
- **C1b (`company-intel`, `"Unnamed Shell Pvt Ltd"`, no GSTIN/file):**
  - Local: `trustScore: 55`, `b2bCibilScore: 668`, `tier: "C"`, `nbfcEligible: false` (`b2bCibilScore` leaked straight from `base_metrics` formula `420 + 55 * 4.5 = 667.5`).
  - Vercel: `trustScore: 55`, `b2bCibilScore: 300`, `tier: "C"`, `nbfcEligible: false`.
- **C1c (`underwrite`, `{}`):**
  - Local (`Groq`, `Gemini 503`): `REJECT`, `aiCreditScore: 300`, `tier: "BB"`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 24.0`, `ratios: all 0.0`.
  - Vercel (`Groq`): `DECLINE`, `aiCreditScore: 300`, `tier: "BB"`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 0`, `ratios: all 0`.
- **C2a (`underwrite`, `"Revenue maybe 50 lakhs"`):**
  - Local (`Gemini`): `REJECT`, `aiCreditScore: 320`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 26.0`.
  - Vercel (`Gemini`): `DECLINE`, `aiCreditScore: 320`, `maxLoanLimitLakhs: 0`, `recommendedAprPct: 26.5`.

---

### TEST D — Real Document Extraction & Contrast Check
| File | Ground Truth in File | Local Extracted | Vercel Extracted |
| :--- | :--- | :--- | :--- |
| **D1 Bharat Precision (`.md`)** | Rev `₹9,832.40 L`, `+24.61%`, EBITDA `16.82%`, DSCR `2.48x`, CR `1.51x`, D/E `1.27x`, `APPROVE` `₹185 L` | `trust 87 / cibil 812 / A`, `uw: APPROVE / 815 / AA / ₹185 L / DSCR 2.48 / CR 1.51 / DE 1.27` | `trust 92 / cibil 810 / A+`, `uw: APPROVE / 825 / AAA / ₹185 L / DSCR 2.48 / CR 1.51 / DE 1.27` |
| **D2 Deccan Infra (`.md`)** | Rev `₹2,824.60 L`, `-22.4%`, DSCR `0.62x`, CR `0.84x`, D/E `4.12x`, IBC Sec 8, 4 bounces, `DECLINE` | `intel: 45 / 610 / C`. **`uw` FAILOVER BUG:** `OpenRouter` (after Gemini 503) dropped `.md` file → `ratios: all 0`, *"No balance sheet submitted"* | `intel: 12 / 350 / C` (IBC Sec 8, 4 bounces, 23.8% GSTR-2B). `uw: DECLINE / 325 / ₹0 / DSCR 0.62 / CR 0.84 / DE 4.12` |
| **D3 Sahyadri Auto (`.pdf`)** | Rev `12,480 L`, EBITDA `15.9%`, PAT `985.40 L`, DSCR `2.64x`, CR `1.62x`, D/E `1.18x`, `ICRA A-`, `812`, `₹220 L` | `intel: 87 / 812 / A` (`12,480`, `15.9%`, `985.40`, `2.20 Cr`). `uw: APPROVE / 820 / AAA / ₹220 L / 2.64 / 1.62 / 1.18` | `intel: 92 / 812 / A+` (`12,480`, `985.40`, `2.64x`, `1.18x`). `uw: APPROVE / 815 / AAA / ₹220 L / 2.64 / 1.62 / 1.18` |
| **D4 Tata Steel Inv (`.md`)** | `INV/2026/TS-4410`, `₹63.96 L`, 18% GST exact, IRN + e-Way Bill, `VERIFIED` | `VERIFIED`, `98%`, `amountLakhs: 63.96`, `gstMathValid: true` (Gemini) | `VERIFIED`, `98%`, `TAX_MATH_ACCURATE`, `IRN_PRESENT` (Groq) |
| **D5 Shell Fraud Inv (`.md`)** | `INV/2026/SH-9901`, `27ZZZZZ9999Z9Z9`, tax error `₹5.10 L`, no IRN/e-Way Bill, `HIGH_RISK` | `HIGH_RISK`, `100%`, flagged checksum, tax discrepancy, missing IRN/e-Way, shell entity | `HIGH_RISK`, `100%`, flagged checksum, `₹5.10 Lakhs` overstatement, missing IRN/e-Way, shell entity |

**Bonus Runtime Finding:** In `D1` & `D3` on **Vercel**, `positiveSignals[0]` printed: `"Valid Indian GSTIN (Maharashtra, undefined)."` because `api/ai.js:244` reads `gstinCheck.entityType`, which `api/ai.js:validateGstin()` never computes!

---

### TEST E — Copilot & Optimizer
- **`E1_chat_specific` (Vercel, `HTTP 200`, `1772ms`, Gemini):** *"No, invoice INV/2026/SH-9901 is not safe to approve due to an invalid GSTIN checksum. Your active company GSTIN is 07AAACB2894G1Z1, and you currently have 3 pending approvals requiring review."*
- **`E2_chat_nonsense` (Vercel, `HTTP 200`, `2020ms`, Gemini):** *"I do not have access to data regarding Mars subsidiary revenues or Elon Musk's financial obligations."*
- **`E1/E2` (Local, `HTTP 404`):** Port `8000` had **4 stale `python.exe run.py` processes** running simultaneously; PID `4876` held `0.0.0.0:8000` from an older build before `/api/ai/chat` was added. (Also `GET /api/state` logged `HTTP 500` on `task-60` at startup.)
- **`E3_optimize_small` vs `E4_optimize_large`:** Genuine dynamic adaptation on both Local and Vercel (`₹1.42 L` / `₹1.85 L` vs. `₹24.5 L` / `₹28.5 L` uplift).

---

## 3. Line-by-Line Code Audit Table (Exact File Paths & Line Numbers)

| # | Category | File & Line(s) | Exact Issue / Code Smell | Judge Impact |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Hardcoded Fallback** | `backend/ai_engine.py:390-405` | Deterministic fallback in `underwrite_company_with_ai` defaults to `score = 735`, `curr_ratio = (receivables+25)/max(10, payables)`, `dscr = 1.25 + (score-650)/220` (`≈1.64x`), `limit_lakhs = max(45.0, creditLimit * ...)` (`₹60–92 L`), `apr = 11.25–12.25%`. | Invents realistic-looking fake scores/ratios when LLM fails or keys are absent. |
| **2** | **Hardcoded Fallback** | `backend/company_intel.py:114-149` | `_compute_deterministic_trust_and_cibil` starts at `trust = 55` and computes `b2b_cibil = 420 + trust * 4.5` (`668` with ZERO data!). | Any empty/unknown company with no GSTIN still gets Trust `55` / CIBIL `668`. |
| **3** | **Hardcoded Fallback** | `api/ai.js:240-264` | `runCompanyIntelVercel` starts at `trust = 55`, `cibil = 420 + trust * 4.5`. Also line 244 interpolates `gstinCheck.entityType` which is **`undefined`** on Vercel (`validateGstin` at lines 42–67 never populates `entityType` or `pan`). | Same fake baseline `55/668` + embarrassing `"undefined"` string in UI positive signals. |
| **4** | **Hardcoded Fallback** | `js/ai-client.js:103-118` | Offline `underwriteCompany` fallback fabricates `score: 740`, `maxLoanLimitLakhs: 85`, `apr: 11.75`, `dscr: "1.65x"`, `currentRatio: "1.42x"`, `debtToEquity: "0.95"`. | Shows fake credit approval even if backend is unreachable. |
| **5** | **Hardcoded Fallback** | `js/ai-client.js:120-137` | Offline `optimizeProfits` fallback fabricates `estimatedProfitUpliftLakhs: 2.4`. | Static demo number when offline. |
| **6** | **Hardcoded Fallback** | `js/app.js:1964-1975` | `company-intel` client fallback fabricates `trust = 58` (or `78`), `cibil = 420 + trust * 4.5`. | Renders fake Trust/CIBIL scores when `/api/ai/company-intel` errors. |
| **7** | **Hardcoded Fallback** | `js/app.js:1653` | UI renders `(res.aiCreditScore || 750)`, `(res.recommendedAprPct || 12)`, `Number(res.maxLoanLimitLakhs || 0).toFixed(1)`. | If backend returns `aiCreditScore: null` or `0`, UI **lies and displays `750`**! |
| **8** | **UI Refusal Blindness** | `js/app.js:1639-1653` & `js/app.js:1980-1995` | Neither `underwrite` nor `company-intel` checks `res.status === "INVALID_DOCUMENT" \| "ENTITY_MISMATCH" \| "INSUFFICIENT_DATA"`. `company-intel` renders `res.trustScore + "/100"` and `res.b2bCibilScore + "/900"` blindly (shows `null/100` or `0/900`), and `underwrite` saves `aiCreditScore: Number(res.aiCreditScore || 0)` directly onto `cMap[cid].aiUnderwriting`. | Corrupts the company's live CIBIL state in `Store` even after wrong-entity/garbage uploads! |
| **9** | **UI Invoice Confidence** | `js/app.js:877` | `renderVerifyResultHtml` uses `(res.confidence || 85) + "%"`! | If backend returns `confidence: 0` or `null` on refusal, UI prints **`85%`** confidence! |
| **10** | **Broken Failover File Passing** | `backend/ai_engine.py:216-248` | In `call_ai_router`: **Groq** is skipped whenever `file_base64` is truthy (`if groq_key and not file_base64:`), and **OpenRouter** only attaches `image/*` (`if file_base64 and mime_type and mime_type.startswith("image/")`). **Text files (`.md`, `.txt`, `.csv`) and PDFs (`application/pdf`) are 100% DROPPED on failover!** | Directly caused **Test A3** and **Test D2** failures on Local Python when Gemini returned HTTP 503. |
| **11** | **Broken Vercel PDF/Text Failover** | `api/ai.js:82-125` | `api/ai.js` *does* decode text attachments (`decodeTextAttachment` at lines 134–144, capped at `14000` chars) so Groq/OpenRouter see `.md`/`.txt` — **but** for binary PDFs (`isBinaryAttach`), Groq is skipped and OpenRouter drops the PDF completely! | If Gemini has a 503/timeout on Vercel with a PDF, OpenRouter hallucinates with zero PDF content. |
| **12** | **Broken Local `pdf` / `md` / `txt` Extraction Scope** | `backend/company_intel.py:93-102` | `_extract_pdf_text_from_b64` only extracts **first 8 pages** of PDFs and caps non-PDF text at `8000` chars (vs `14000` in Vercel). Then `company_intel.py:183` slices `rag_context[:3500]`, potentially dropping critical red flags (e.g., page 2 risk notes or resume disclaimer). | Can miss key lines in longer dossiers or let DuckDuckGo snippets crowd out the uploaded doc in Chroma top-`k=4`. |
| **13** | **Missing Prompt Guard: Relevance / Entity / Completeness** | `backend/ai_engine.py:306-311`, `369-376`; `backend/company_intel.py:173-179`; `api/ai.js:256`, `314-319` | **NONE** of the system prompts require: (a) document-type validation (`isFinancialDocument`), (b) entity name / GSTIN match (`documentEntity` vs `selectedCompany`), (c) minimum data completeness, or (d) refusal schema (`status: "INVALID_DOCUMENT" \| "ENTITY_MISMATCH" \| "INSUFFICIENT_DATA"` with `null` numeric scores). | Directly caused **Tests A1, A2, B1, B2, C1b, C2a** failures! |
| **14** | **HTTP Status Code Bug** | `backend/server.py:152-157` & `api/ai.js:230` | `company-intel` returns **HTTP 200** for `{"error": "Company Name is required."}`. | Callers checking `resp.ok` treat validation errors as successful responses. |
| **15** | **DuckDuckGo Contamination** | `backend/company_intel.py:160-169`, `rag_service.py:163-197` | For `A1` (`Bharti Airtel Ltd` + resume), live DuckDuckGo results about Airtel's ARPU (`₹256`) overwhelmed the uploaded resume in Chroma top-4 retrieval, so Gemini never even noticed the file was a personal resume! | Uploading garbage for a famous company still yields a glowing **Tier A / 758** score! |
| **16** | **Local vs. Vercel Schema Drift** | `backend/ai_engine.py` vs `api/ai.js` | (a) `decision`: Local prompt uses `"REJECT"`, Vercel uses `"DECLINE"`. (b) `validateGstin`: Local returns `pan`, `entityType`, state check; Vercel omits `pan` & `entityType` (causing `undefined`). (c) `verify-invoice`: Local returns `extractedFields`; Vercel omits `extractedFields`. (d) `company-intel`: Local uses DuckDuckGo + Chroma + `pypdf` (`8000` char cap); Vercel uses DuckDuckGo Instant API + no PDF text extractor (`14000` char cap for text only). (e) `underwrite` ratios: Gemini sometimes returns numbers (`2.48`), sometimes strings (`"2.48x"`), and fallback returns `"1.65x"`. | Inconsistent UX and broken downstream logic between Local and Production. |
| **17** | **Copilot Context Truncation** | `js/copilot.js:354-367` | Sends only `{ id, name, gstin, aiUnderwriting, aiCompanyIntel }`, `totalInvoices`, `pendingApprovals` to `/api/ai/chat` — does **not** send actual invoice line items, due dates, or counterparties. | Live LLM Copilot cannot answer specific invoice/due-date questions unless it falls back to local regex `answerQuery()`. |
| **18** | **Agent Orchestrator Auto-Approval Bias** | `js/agent-orchestrator.js:40-59` | `auditInvoice` defaults `confidence` to `94` when missing (`typeof invoice.confidence === "number" ? invoice.confidence : 94`) and approves if `confidence >= 85`. | Unaudited invoices with no `aiVerdict` and no `taxNumber` auto-pass as **`VERIFIED` (94%)**! |

---

## 4. Prioritized Step-by-Step Engineering Specification (Zero Fake Data Plan)

### P0 — Blocking Anti-Hallucination & Integrity Fixes (Fix BEFORE Next Demo)

1. **Standardize One Shared Refusal Schema Across Local Python & Vercel (`backend/*.py` + `api/ai.js`)**
   Add a top-level `status` field to `company-intel`, `underwrite`, and `verify-invoice`:
   ```json
   {
     "status": "OK | INVALID_DOCUMENT | ENTITY_MISMATCH | INSUFFICIENT_DATA | ERROR",
     "mismatchDetails": { "expectedName": "...", "expectedGstin": "...", "detectedName": "...", "detectedGstin": "..." },
     "trustScore": null,
     "b2bCibilScore": null,
     "aiCreditScore": null,
     "tier": null,
     "decision": "REJECT | DECLINE | INSUFFICIENT_DATA",
     "nbfcEligible": false,
     "maxLoanLimitLakhs": 0,
     "recommendedAprPct": null,
     "ratios": { "dscr": null, "currentRatio": null, "debtToEquity": null, "cashflowStability": null },
     "reason": "Clear human-readable explanation of why scoring was refused."
   }
   ```

2. **Add a Deterministic Pre-LLM Document & Entity Gate (Before DuckDuckGo / Scoring)**
   - **Step 2a — Empty / Insufficient Guard:** If no file, no `financialText`, and no GSTIN/ledger data are present → immediately return `status: "INSUFFICIENT_DATA"` with `null` scores (**do not call the LLM or baseline formula**).
   - **Step 2b — File Text Extraction (Unified):**
     - On **Local**: extract full text from `.md`/`.txt`/`.csv` (UTF-8) AND all PDF pages via `pypdf` (up to 25 pages / 24,000 chars).
     - On **Vercel**: decode text files up to 24,000 chars AND keep PDF `inlineData` for Gemini, plus add lightweight `pdf-parse` or `unpdf` so Groq/OpenRouter failover also receives PDF text!
   - **Step 2c — Deterministic Entity & GSTIN Mismatch Check:**
     - Regex-scan extracted document text for 15-char GSTINs (`[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]`).
     - If a document contains GSTIN(s) and **none** match the requested company's GSTIN (when provided), immediately return `status: "ENTITY_MISMATCH"` with `null` scores and exact detected vs. expected GSTINs.
   - **Step 2d — Non-Financial Document Guard (LLM Gate):**
     - Run the uploaded document **alone** (without DuckDuckGo pollution!) through a strict validation prompt checking: `isFinancialDocument`, `documentType` (`BALANCE_SHEET | CREDIT_DOSSIER | TAX_INVOICE | BANK_STATEMENT | RESUME | OTHER`), `detectedCompanyName`, `detectedGstin`, `entityMatchesTarget`.
     - If `!isFinancialDocument` → return `status: "INVALID_DOCUMENT"`, `null` scores.
     - If `!entityMatchesTarget` → return `status: "ENTITY_MISMATCH"`, `null` scores.

3. **Fix `call_ai_router` Failover File-Passing Bug (`backend/ai_engine.py:216-248`)**
   - Always decode `.md`, `.txt`, `.csv`, `.json` (and extract PDF text via `pypdf`) into `enriched_prompt` **before** calling any tier.
   - Allow **Tier 2 (Groq)** and **Tier 3 (OpenRouter)** to receive `enriched_prompt` whenever `is_binary_image` is false (so Gemini 503 never silently drops `.md`/`.txt`/`.pdf` files!).

4. **Eliminate All Hardcoded Fake Default Numbers**
   - Delete `trust = 55` / `cibil = 668` baseline when data is missing (`backend/company_intel.py:114-149`, `api/ai.js:240-264`).
   - Delete `735` / `1.64x` / `₹45 L` fallback underwriting math (`backend/ai_engine.py:390-405`).
   - Delete `740` / `85 L` / `1.65x` offline mocks (`js/ai-client.js:103-137`).
   - Delete `default confidence = 94` auto-approval (`js/agent-orchestrator.js:40`). Default unaudited invoices to `confidence = 0` (`PENDING_VERIFICATION`).

### P1 — Frontend UI Honesty & State Protection (`js/app.js`)
5. **Handle Refusal Statuses Cleanly in UI**
   - In `ai-underwrite-form` (`js/app.js:1639-1660`): if `res.status` is `INVALID_DOCUMENT`, `ENTITY_MISMATCH`, or `INSUFFICIENT_DATA`, render a red **Refused / Validation Failed** banner with `res.reason`, **do NOT** save to `cMap[cid].aiUnderwriting`, and **never** fall back to `750` or `12%`!
   - In `ai-company-intel-form` (`js/app.js:1980-2005`): show `—` instead of `null/100` or `0/900`, and show a red banner instead of yellow/green.
   - In `renderVerifyResultHtml` (`js/app.js:877`): replace `(res.confidence || 85)` with `(typeof res.confidence === "number" ? res.confidence + "%" : "N/A")`.

### P2 — Schema Parity & Production Polish
6. **Fix `api/ai.js:validateGstin`** to return `pan` and `entityType` (matching `backend/ai_engine.py:validate_gstin`) so `"Valid Indian GSTIN (Maharashtra, undefined)."` disappears.
7. **Unify `decision` enum** (`"APPROVE" | "CONDITIONAL" | "DECLINE"`) and `ratios` formatting across Local Python and Vercel.
8. **Return HTTP `400`** (not `200`) for missing required fields like empty `companyName`.
9. **Add a clean single-instance lock / PID check** in `run.py` so stale Python servers can't hijack port `8000` (which caused the `/api/ai/chat` `404` during this audit).
10. **Enrich `/api/ai/chat` context** (`js/copilot.js:354-367`) with open invoices, due dates, counterparties, and live credit score so Gemini answers specific ledger questions directly.

---

*Audit completed strictly read-only. Zero existing code files were modified.*
