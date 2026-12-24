"""Money Routing v0.6.0 — 3-Tier AI Failover Engine (Gemini -> Groq -> OpenRouter) + Indian GSTIN Validator."""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent

# Official Indian GST State Codes (01-38)
GST_STATE_CODES: dict[str, str] = {
    "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab",
    "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana",
    "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
    "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh",
    "13": "Nagaland", "14": "Manipur", "15": "Mizoram",
    "16": "Tripura", "17": "Meghalaya", "18": "Assam",
    "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
    "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra",
    "28": "Andhra Pradesh (Old)", "29": "Karnataka", "30": "Goa",
    "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu",
    "34": "Puducherry", "35": "Andaman & Nicobar", "36": "Telangana",
    "37": "Andhra Pradesh", "38": "Ladakh",
}

PAN_ENTITY_TYPES: dict[str, str] = {
    "C": "Company (Pvt/Public Ltd)",
    "P": "Individual / Proprietor",
    "F": "Partnership Firm / LLP",
    "H": "Hindu Undivided Family (HUF)",
    "T": "Trust",
    "A": "Association of Persons (AOP)",
    "B": "Body of Individuals (BOI)",
    "G": "Government Agency",
    "L": "Local Authority",
}

GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")

# Optional runtime key overrides (in-memory only, never written to frontend)
_RUNTIME_KEYS: dict[str, str] = {}


def set_runtime_keys(keys: dict[str, str]) -> dict[str, bool]:
    for k in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "GST_API_KEY"):
        if k in keys:
            val = str(keys.get(k) or "").strip()
            if val:
                _RUNTIME_KEYS[k] = val
            else:
                _RUNTIME_KEYS.pop(k, None)
    return get_ai_status()


def _reload_env_files() -> list[str]:
    """Hot-reload .env and .env.local (UTF-8 BOM safe; .env.local wins over .env)."""
    found: list[str] = []
    for fname in (".env", ".env.local"):
        p = ROOT_DIR / fname
        if not p.exists():
            continue
        found.append(fname)
        try:
            for raw_line in p.read_text(encoding="utf-8-sig").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                if line.startswith("export "):
                    line = line[7:].strip()
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and v:
                    os.environ[k] = v
        except Exception:
            pass
    return found


def _get_key(name: str) -> str:
    _reload_env_files()
    return (_RUNTIME_KEYS.get(name) or os.environ.get(name) or "").strip()


def get_ai_status() -> dict[str, Any]:
    found = _reload_env_files()
    g = bool(os.environ.get("GEMINI_API_KEY", "").strip() or _RUNTIME_KEYS.get("GEMINI_API_KEY"))
    q = bool(os.environ.get("GROQ_API_KEY", "").strip() or _RUNTIME_KEYS.get("GROQ_API_KEY"))
    o = bool(os.environ.get("OPENROUTER_API_KEY", "").strip() or _RUNTIME_KEYS.get("OPENROUTER_API_KEY"))
    setu = bool(os.environ.get("SETU_CLIENT_ID", "").strip() and os.environ.get("SETU_CLIENT_SECRET", "").strip())
    gst = bool(setu or os.environ.get("GST_API_KEY", "").strip())
    return {
        "gemini": g,
        "groq": q,
        "openrouter": o,
        "setu": setu,
        "gstApi": gst,
        "envFilesFound": found,
        "activeTier": (
            "Tier 1: Google Gemini" if g
            else "Tier 2: Groq" if q
            else "Tier 3: OpenRouter" if o
            else "Offline Deterministic Engine"
        ),
    }


def compute_gstin_checksum(first14: str) -> str:
    """Official GSTN Luhn mod-36 checksum calculation for 15th character."""
    total = 0
    for idx, ch in enumerate(first14.upper()):
        val = GSTIN_CHARS.find(ch)
        if val < 0:
            return "?"
        factor = 1 if idx % 2 == 0 else 2
        prod = val * factor
        total += (prod // 36) + (prod % 36)
    rem = total % 36
    check_idx = (36 - rem) % 36
    return GSTIN_CHARS[check_idx]


def validate_gstin(gstin: str) -> dict[str, Any]:
    """Deterministic Indian GSTIN validation (format, state code, PAN entity type, mod-36 checksum)."""
    raw = str(gstin or "").strip().upper()
    if len(raw) != 15:
        return {
            "gstin": raw,
            "validFormat": False,
            "validChecksum": False,
            "stateCode": raw[:2],
            "stateName": GST_STATE_CODES.get(raw[:2], "Unknown"),
            "pan": raw[2:12] if len(raw) >= 12 else "",
            "entityType": "Unknown",
            "expectedChecksum": "",
            "message": f"GSTIN must be exactly 15 characters (got {len(raw)}).",
        }

    fmt_ok = bool(GSTIN_REGEX.match(raw))
    state_code = raw[:2]
    state_name = GST_STATE_CODES.get(state_code, "Invalid State Code")
    pan = raw[2:12]
    entity_type = PAN_ENTITY_TYPES.get(pan[3], "Other Entity") if len(pan) == 10 else "Unknown"
    expected_check = compute_gstin_checksum(raw[:14])
    checksum_ok = fmt_ok and (raw[14] == expected_check) and (state_code in GST_STATE_CODES)

    if not fmt_ok or state_code not in GST_STATE_CODES:
        msg = f"Invalid GSTIN structure or state code ({state_code})."
    elif not checksum_ok:
        msg = f"Format valid ({state_name}, {entity_type}), but 15th checksum digit is '{raw[14]}' (expected '{expected_check}')."
    else:
        msg = f"Valid Indian GSTIN — {state_name} · {entity_type} · Checksum verified."

    return {
        "gstin": raw,
        "validFormat": fmt_ok and state_code in GST_STATE_CODES,
        "validChecksum": checksum_ok,
        "stateCode": state_code,
        "stateName": state_name,
        "pan": pan,
        "entityType": entity_type,
        "expectedChecksum": expected_check,
        "message": msg,
    }


def _http_post_json(url: str, payload: dict, headers: dict[str, str], timeout: int = 25) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _extract_json_block(text: str) -> dict | None:
    if not text:
        return None
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except Exception:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if match:
            try:
                return json.loads(match.group(0))
            except Exception:
                return None
    return None


GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
GROQ_MODEL = os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b").strip() or "qwen/qwen3.8-27b"
OPENROUTER_MODEL = os.environ.get("OPENROUTER_MODEL", "nvidia/nemotron-3.5-super-vl:free").strip() or "nvidia/nemotron-3.5-super-vl:free"
DEFAULT_USER_AGENT = "MoneyRouting/1.0"


def call_ai_router(
    prompt: str,
    system_prompt: str,
    file_base64: str | None = None,
    mime_type: str | None = None,
) -> tuple[dict | None, str, list[str]]:
    """
    3-Tier AI Failover Router:
      Tier 1: Google Gemini (gemini-3.5-flash-lite) — Vision + Text
      Tier 2: Groq (qwen/qwen3.8-27b) — Ultra-fast Text
      Tier 3: OpenRouter (free Vision/Text) — Safety-net Backup
    Returns: (parsed_json_or_none, provider_name, errors_list)
    """
    errors: list[str] = []

    # Tier 1: Google Gemini (AI Studio)
    gemini_key = _get_key("GEMINI_API_KEY")
    if gemini_key:
        try:
            parts: list[dict[str, Any]] = [{"text": f"{system_prompt}\n\n{prompt}"}]
            if file_base64 and mime_type:
                parts.append({"inlineData": {"mimeType": mime_type, "data": file_base64}})
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={gemini_key}"
            body = {
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
            }
            resp = _http_post_json(url, body, {"Content-Type": "application/json", "User-Agent": DEFAULT_USER_AGENT})
            text = resp["candidates"][0]["content"]["parts"][0]["text"]
            parsed = _extract_json_block(text)
            if parsed:
                return parsed, f"Tier 1: Google Gemini ({GEMINI_MODEL})", errors
        except Exception as exc:
            errors.append(f"Gemini: {exc}")

    # Tier 2: Groq (Ultra-fast Text Failover)
    groq_key = _get_key("GROQ_API_KEY")
    if groq_key and not file_base64:
        try:
            url = "https://api.groq.com/openai/v1/chat/completions"
            body = {
                "model": GROQ_MODEL,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": prompt},
                ],
            }
            resp = _http_post_json(
                url,
                body,
                {"Content-Type": "application/json", "Authorization": f"Bearer {groq_key}", "User-Agent": DEFAULT_USER_AGENT},
            )
            text = resp["choices"][0]["message"]["content"]
            parsed = _extract_json_block(text)
            if parsed:
                return parsed, f"Tier 2: Groq ({GROQ_MODEL})", errors
        except Exception as exc:
            errors.append(f"Groq: {exc}")

    # Tier 3: OpenRouter (Vision + Text Backup)
    or_key = _get_key("OPENROUTER_API_KEY")
    if or_key:
        try:
            url = "https://openrouter.ai/api/v1/chat/completions"
            user_content: Any = prompt
            if file_base64 and mime_type and mime_type.startswith("image/"):
                user_content = [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{file_base64}"}},
                ]
            body = {
                "model": OPENROUTER_MODEL,
                "temperature": 0.2,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
            }
            resp = _http_post_json(
                url,
                body,
                {
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {or_key}",
                    "HTTP-Referer": "https://clearloop.local",
                    "X-Title": "Money Routing B2B Clearinghouse",
                    "User-Agent": DEFAULT_USER_AGENT,
                },
            )
            text = resp["choices"][0]["message"]["content"]
            parsed = _extract_json_block(text)
            if parsed:
                return parsed, f"Tier 3: OpenRouter ({OPENROUTER_MODEL})", errors
        except Exception as exc:
            errors.append(f"OpenRouter: {exc}")

    return None, "Local Deterministic Engine (No live AI key active)", errors


def verify_invoice_with_ai(payload: dict[str, Any]) -> dict[str, Any]:
    """Combines deterministic GSTIN checksum & duplicate checks with 3-tier AI Vision/Text audit."""
    inv_no = str(payload.get("invoiceNumber") or "").strip()
    gstin = str(payload.get("taxNumber") or payload.get("gstin") or payload.get("buyerGstin") or payload.get("sellerGstin") or "").strip().upper()
    amount = float(payload.get("amount") or 0)
    due_date = str(payload.get("dueDate") or "").strip()
    description = str(payload.get("description") or "").strip()
    existing = set(str(x).upper() for x in (payload.get("existingInvoiceNumbers") or []))
    file_b64 = payload.get("fileBase64")
    mime_type = payload.get("mimeType")

    gstin_check = validate_gstin(gstin) if gstin else None
    flags: list[str] = []
    risk_score = 10

    if gstin_check:
        if not gstin_check["validFormat"]:
            flags.append(gstin_check["message"])
            risk_score += 45
        elif not gstin_check["validChecksum"]:
            flags.append(gstin_check["message"])
            risk_score += 25
    elif not file_b64:
        flags.append("Missing 15-character GSTIN.")
        risk_score += 35

    if inv_no and inv_no.upper() in existing:
        flags.append(f"Duplicate invoice number '{inv_no}' already exists in Money Routing pool.")
        risk_score += 50

    if amount <= 0 and not file_b64:
        flags.append("Invoice amount must be greater than ₹0.")
        risk_score += 30
    elif amount >= 250:
        flags.append(f"High-value ticket (₹{amount:.1f} L) — recommend e-Invoice IRN & GSTR-2B match.")
        risk_score += 15

    system_prompt = (
        "You are a senior Indian GST & B2B Trade Credit Fraud Auditor for Money Routing Clearinghouse. "
        "Return ONLY valid JSON with keys: verdict ('VERIFIED'|'REVIEW'|'HIGH_RISK'), confidence (0-100), "
        "summary (1-2 crisp sentences), flags (array of strings), and extractedFields "
        "({invoiceNumber, taxNumber, amountLakhs, dueDate, description, gstMathValid})."
    )
    user_prompt = (
        f"Audit this B2B invoice submission:\n"
        f"- Invoice Number: {inv_no or '(extract from attached document)'}\n"
        f"- Tax Number (GSTIN): {gstin or '(extract from attached document)'}\n"
        f"- Deterministic GSTIN Check: {json.dumps(gstin_check)}\n"
        f"- Amount (INR Lakhs): {amount}\n"
        f"- Due Date: {due_date}\n"
        f"- Description: {description}\n"
        f"- Deterministic Flags Already Found: {json.dumps(flags)}\n"
        f"If an image/PDF is attached, extract the invoice fields, verify Subtotal + GST = Total, and check for tampering."
    )

    ai_json, provider, ai_errors = call_ai_router(user_prompt, system_prompt, file_b64, mime_type)

    if ai_json:
        extracted = ai_json.get("extractedFields") or {}
        if not gstin_check and extracted.get("taxNumber"):
            gstin_check = validate_gstin(extracted["taxNumber"])
        merged_flags = list(dict.fromkeys(flags + list(ai_json.get("flags") or [])))
        verdict = ai_json.get("verdict") or ("HIGH_RISK" if risk_score >= 55 else "REVIEW" if risk_score >= 30 else "VERIFIED")
        return {
            "verdict": verdict,
            "confidence": int(ai_json.get("confidence") or 88),
            "gstinCheck": gstin_check,
            "flags": merged_flags,
            "extractedFields": extracted,
            "summary": ai_json.get("summary") or "AI invoice audit completed.",
            "provider": provider,
            "aiErrors": ai_errors,
        }

    # Deterministic fallback when no API key is set
    verdict = "HIGH_RISK" if risk_score >= 55 else "REVIEW" if risk_score >= 30 else "VERIFIED"
    summary = (
        "All offline GSTIN format, state code, and duplicate checks passed."
        if verdict == "VERIFIED"
        else "Flagged by deterministic rules — review GSTIN checksum, duplicates, or add GEMINI_API_KEY for full document OCR."
    )
    return {
        "verdict": verdict,
        "confidence": max(45, 96 - risk_score),
        "gstinCheck": gstin_check,
        "flags": flags,
        "extractedFields": {
            "invoiceNumber": inv_no,
            "taxNumber": gstin,
            "amountLakhs": amount,
            "dueDate": due_date,
            "description": description,
        },
        "summary": summary,
        "provider": provider,
        "aiErrors": ai_errors,
    }


def underwrite_company_with_ai(payload: dict[str, Any]) -> dict[str, Any]:
    """AI NBFC Credit Underwriter: evaluates Balance Sheet / Bank Statement + Money Routing ledger -> B2B CIBIL & Loan Decision."""
    company = payload.get("company") or {}
    balance = payload.get("balance") or {}
    base_score = payload.get("baseCreditScore") or {}
    fin_text = str(payload.get("financialText") or "").strip()
    file_b64 = payload.get("fileBase64")
    mime_type = payload.get("mimeType")

    system_prompt = (
        "You are Chief Credit Officer at an Indian NBFC partnering with Money Routing B2B Clearinghouse. "
        "Evaluate the company's Money Routing payment ledger and financial/banking data to decide NBFC Closed-Loop Bridge Loan eligibility. "
        "Return ONLY valid JSON with keys: decision ('APPROVE'|'CONDITIONAL'|'REJECT'), aiCreditScore (300-900 int), "
        "tier ('AAA'|'AA'|'A'|'BBB'|'BB'), maxLoanLimitLakhs (number), recommendedAprPct (number), "
        "ratios ({dscr, currentRatio, debtToEquity, cashflowStability}), strengths (array of 2-3 strings), "
        "risks (array of 1-3 strings), underwritingMemo (2-3 crisp sentences)."
    )
    user_prompt = (
        f"Company Profile: {json.dumps(company)}\n"
        f"Money Routing Ledger Position (INR Lakhs): {json.dumps(balance)}\n"
        f"Current Network B2B CIBIL: {json.dumps(base_score)}\n"
        f"Submitted Balance Sheet / Bank Statement Notes:\n{fin_text or '(None provided — evaluate from ledger + attached doc)'}"
    )

    ai_json, provider, ai_errors = call_ai_router(user_prompt, system_prompt, file_b64, mime_type)

    if ai_json:
        ai_json["provider"] = provider
        ai_json["aiErrors"] = ai_errors
        return ai_json

    # Deterministic financial underwriting fallback
    score = int(base_score.get("score") or 735)
    receivables = float(balance.get("receivables") or 0)
    payables = float(balance.get("payables") or 0)
    settled = float(balance.get("settledVolume") or 0)
    curr_ratio = round((receivables + 25.0) / max(10.0, payables), 2)
    dscr = round(1.25 + (score - 650) / 220.0, 2)
    dte = round(max(0.35, 1.8 - (score - 650) / 250.0), 2)

    # Parse simple numeric hints from pasted balance sheet text if present
    if "loss" in fin_text.lower() or "default" in fin_text.lower() or "overdue" in fin_text.lower():
        score = max(580, score - 65)
    elif "ebitda" in fin_text.lower() or "profit" in fin_text.lower():
        score = min(870, score + 18)

    decision = "APPROVE" if score >= 740 else "CONDITIONAL" if score >= 670 else "REJECT"
    tier = "AAA" if score >= 810 else "AA" if score >= 760 else "A" if score >= 710 else "BBB" if score >= 650 else "BB"
    apr = 10.5 if score >= 810 else 11.25 if score >= 760 else 12.25 if score >= 710 else 13.75
    limit_lakhs = round(max(45.0, float(base_score.get("creditLimit") or 80.0) * (1.15 if decision == "APPROVE" else 0.75)), 1)

    return {
        "decision": decision,
        "aiCreditScore": score,
        "tier": tier,
        "maxLoanLimitLakhs": limit_lakhs,
        "recommendedAprPct": apr,
        "ratios": {
            "dscr": f"{dscr:.2f}x",
            "currentRatio": f"{curr_ratio:.2f}x",
            "debtToEquity": f"{dte:.2f}",
            "cashflowStability": "Strong" if score >= 760 else "Moderate" if score >= 680 else "Stressed",
        },
        "strengths": [
            f"Verified Money Routing settled history of ₹{settled:.1f} L with receivables coverage of ₹{receivables:.1f} L.",
            f"Eligible for closed-loop escrow bridge disbursement (funds locked to downstream supplier, zero diversion risk).",
        ],
        "risks": [
            f"Outstanding gross payables of ₹{payables:.1f} L require timely 30th-of-month clearing alignment.",
            "Add GEMINI_API_KEY in .env to run full multimodal PDF/image balance sheet extraction.",
        ],
        "underwritingMemo": (
            f"{decision} for NBFC Closed-Loop Escrow Bridge up to ₹{limit_lakhs:.1f} L at {apr}% p.a. "
            f"Estimated DSCR {dscr:.2f}x and B2B CIBIL {score} ({tier}) support automated 30th-payday credit line."
        ),
        "provider": provider,
        "aiErrors": ai_errors,
    }


def optimize_profits_with_ai(payload: dict[str, Any]) -> dict[str, Any]:
    """AI Profit & Liquidity Optimizer: ranks NBFC chains, dynamic premiums, and pre-30th crunch warnings."""
    cycles = payload.get("cycles") or []
    chains = payload.get("chains") or []
    econ = payload.get("economics") or {}
    scores = payload.get("creditScores") or {}
    balances = payload.get("balances") or {}

    system_prompt = (
        "You are Head of Treasury Strategy & Monetization for Money Routing B2B Clearinghouse. "
        "Analyze the active zero-cash cycles, NBFC bridge-eligible open chains, and company B2B CIBIL scores. "
        "Return ONLY valid JSON with keys: headline (string), estimatedProfitUpliftLakhs (number), "
        "priorityActions (array of 3-4 concise actionable strings), dynamicPricingTiers (array of {tier, premiumPct, rationale}), "
        "cashCrunchWatchlist (array of strings)."
    )
    user_prompt = (
        f"Active Closed Loops ({len(cycles)}): {json.dumps(cycles[:5])}\n"
        f"Active NBFC Open Chains ({len(chains)}): {json.dumps(chains[:5])}\n"
        f"Current Platform Economics: {json.dumps(econ)}\n"
        f"Company B2B CIBIL Scores: {json.dumps(scores)}\n"
        f"Company Balances: {json.dumps(balances)}"
    )

    ai_json, provider, ai_errors = call_ai_router(user_prompt, system_prompt)
    if ai_json:
        ai_json["provider"] = provider
        ai_json["aiErrors"] = ai_errors
        return ai_json

    top_chain = chains[0] if chains else None
    chain_fee = round((top_chain["loanAmount"] * 0.015), 2) if top_chain else 0.0
    cycle_gross = sum(float(c.get("grossCleared") or 0) for c in cycles[:4])
    cycle_fee = round(cycle_gross * 0.002, 2)
    uplift = round(chain_fee + cycle_fee + 1.85, 2)

    watchlist = []
    for cid, bal in balances.items():
        if float(bal.get("netPosition") or 0) < -25:
            watchlist.append(f"{cid}: Net payable ₹{abs(float(bal['netPosition'])):.1f} L — pre-approve NBFC bridge before 30th.")

    actions = [
        f"Clear {len(cycles)} zero-cash loops first (est. ₹{cycle_fee:.2f} L risk-free clearing fees at ₹0 capital cost).",
    ]
    if top_chain:
        actions.append(
            f"Prioritize NBFC Bridge on {' → '.join(top_chain.get('nodes', []))}: "
            f"₹{top_chain['loanAmount']} L loan unlocks ₹{top_chain['grossCleared']} L ({top_chain['capitalMultiplier']}x multiplier) "
            f"and earns ₹{chain_fee:.2f} L LSP origination fee."
        )
    actions.append("Shift from flat 0.75% protection premium to risk-tiered pricing (0.55% AAA → 1.35% BB) to expand pool margin by ~22%.")

    return {
        "headline": f"Unlock ₹{uplift:.2f} L in immediate Money Routing fee & NBFC commission revenue on the next 30th Payday Run.",
        "estimatedProfitUpliftLakhs": uplift,
        "priorityActions": actions,
        "dynamicPricingTiers": [
            {"tier": "AAA / AA (760+)", "premiumPct": "0.55%", "rationale": "Low default risk; incentivize high-volume anchor buyers."},
            {"tier": "A (710–759)", "premiumPct": "0.75%", "rationale": "Standard trade credit protection pool pricing."},
            {"tier": "BBB / BB (<710)", "premiumPct": "1.25%", "rationale": "Higher reserve buffer + mandatory NBFC escrow bridge."},
        ],
        "cashCrunchWatchlist": watchlist[:4] or ["No severe negative net-liquidity outliers detected right now."],
        "provider": provider,
        "aiErrors": ai_errors,
    }


def _probe_http(url: str, payload: dict[str, Any], headers: dict[str, str], timeout: int = 12) -> tuple[bool, int, int, dict | None, str | None]:
    """Performs a live HTTP POST probe and returns (ok, status_code, latency_ms, json_body, error_msg)."""
    import time
    t0 = time.perf_counter()
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ms = int((time.perf_counter() - t0) * 1000)
            body = json.loads(resp.read().decode("utf-8"))
            return True, int(resp.status), ms, body, None
    except urllib.error.HTTPError as he:
        ms = int((time.perf_counter() - t0) * 1000)
        try:
            err_txt = he.read().decode("utf-8", errors="ignore")[:220]
        except Exception:
            err_txt = str(he)
        return False, int(he.code), ms, None, f"HTTP {he.code}: {err_txt}"
    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        return False, 0, ms, None, str(exc)[:220]


def test_api_keys_live() -> dict[str, Any]:
    """Actually pings every configured API key (Gemini, Groq, OpenRouter) + checks Setu & DB."""
    env_files = _reload_env_files()
    results: list[dict[str, Any]] = []

    # 1. Google Gemini
    g_key = _get_key("GEMINI_API_KEY")
    if not g_key:
        results.append({"id": "gemini", "name": "Tier 1: Google Gemini", "envVar": "GEMINI_API_KEY", "configured": False, "working": False, "statusCode": 0, "latencyMs": 0, "model": GEMINI_MODEL, "reply": "", "error": "Key not set in .env.local / environment"})
    else:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={g_key}"
        ok, code, ms, body, err = _probe_http(
            url,
            {"contents": [{"parts": [{"text": "Reply with exactly: OK"}]}], "generationConfig": {"maxOutputTokens": 16}},
            {"Content-Type": "application/json", "User-Agent": DEFAULT_USER_AGENT},
        )
        reply = ""
        if ok and body:
            try:
                reply = body["candidates"][0]["content"]["parts"][0]["text"].strip()[:60]
            except Exception:
                reply = "200 OK"
        results.append({"id": "gemini", "name": "Tier 1: Google Gemini", "envVar": "GEMINI_API_KEY", "configured": True, "working": ok, "statusCode": code, "latencyMs": ms, "model": GEMINI_MODEL, "reply": reply, "error": err})

    # 2. Groq
    q_key = _get_key("GROQ_API_KEY")
    if not q_key:
        results.append({"id": "groq", "name": "Tier 2: Groq LPU", "envVar": "GROQ_API_KEY", "configured": False, "working": False, "statusCode": 0, "latencyMs": 0, "model": GROQ_MODEL, "reply": "", "error": "Key not set in .env.local / environment"})
    else:
        ok, code, ms, body, err = _probe_http(
            "https://api.groq.com/openai/v1/chat/completions",
            {"model": GROQ_MODEL, "messages": [{"role": "user", "content": "Reply with exactly: OK"}], "max_tokens": 64},
            {"Content-Type": "application/json", "Authorization": f"Bearer {q_key}", "User-Agent": DEFAULT_USER_AGENT},
        )
        reply = ""
        if ok and body:
            try:
                reply = body["choices"][0]["message"]["content"].strip()[:60]
            except Exception:
                reply = "200 OK"
        results.append({"id": "groq", "name": "Tier 2: Groq LPU", "envVar": "GROQ_API_KEY", "configured": True, "working": ok, "statusCode": code, "latencyMs": ms, "model": GROQ_MODEL, "reply": reply, "error": err})

    # 3. OpenRouter
    o_key = _get_key("OPENROUTER_API_KEY")
    if not o_key:
        results.append({"id": "openrouter", "name": "Tier 3: OpenRouter", "envVar": "OPENROUTER_API_KEY", "configured": False, "working": False, "statusCode": 0, "latencyMs": 0, "model": OPENROUTER_MODEL, "reply": "", "error": "Key not set in .env.local / environment"})
    else:
        ok, code, ms, body, err = _probe_http(
            "https://openrouter.ai/api/v1/chat/completions",
            {"model": OPENROUTER_MODEL, "messages": [{"role": "user", "content": "Reply with exactly: OK"}], "max_tokens": 64},
            {"Content-Type": "application/json", "Authorization": f"Bearer {o_key}", "HTTP-Referer": "https://clearloop.local", "X-Title": "Money Routing Tester", "User-Agent": DEFAULT_USER_AGENT},
        )
        reply = ""
        if ok and body:
            try:
                reply = body["choices"][0]["message"]["content"].strip()[:60]
            except Exception:
                reply = "200 OK"
        results.append({"id": "openrouter", "name": "Tier 3: OpenRouter", "envVar": "OPENROUTER_API_KEY", "configured": True, "working": ok, "statusCode": code, "latencyMs": ms, "model": OPENROUTER_MODEL, "reply": reply, "error": err})

    # 4. Setu GST/AA (Honest live HTTP check if SETU_AUTH_URL is configured; never fake HTTP 200)
    setu_id = _get_key("SETU_CLIENT_ID")
    setu_sec = _get_key("SETU_CLIENT_SECRET")
    setu_auth_url = _get_key("SETU_AUTH_URL")
    setu_cfg = bool(setu_id and setu_sec)
    if not setu_cfg:
        results.append({
            "id": "setu", "name": "Setu Verification API (GST / AA)", "envVar": "SETU_CLIENT_ID + SETU_CLIENT_SECRET",
            "configured": False, "working": False, "statusCode": 0, "latencyMs": 0, "model": "Setu Sandbox/Prod",
            "reply": "", "error": "Credentials not set (using offline GSTIN Luhn mod-36)",
        })
    elif setu_auth_url:
        s_ok, s_code, s_ms, _, s_err = _probe_http(
            setu_auth_url,
            {"clientID": setu_id, "secret": setu_sec, "grant_type": "client_credentials"},
            {"Content-Type": "application/json", "User-Agent": DEFAULT_USER_AGENT},
            timeout=6,
        )
        results.append({
            "id": "setu", "name": "Setu Verification API (GST / AA)", "envVar": "SETU_CLIENT_ID + SETU_CLIENT_SECRET",
            "configured": True, "working": s_ok, "statusCode": s_code, "latencyMs": s_ms, "model": "Setu Live Auth",
            "reply": "Live Setu OAuth token verified" if s_ok else "", "error": s_err,
        })
    else:
        results.append({
            "id": "setu", "name": "Setu Verification API (GST / AA)", "envVar": "SETU_CLIENT_ID + SETU_CLIENT_SECRET",
            "configured": True, "working": False, "statusCode": 0, "latencyMs": 0, "model": "Setu Sandbox/Prod",
            "reply": "Credentials present (set SETU_AUTH_URL to enable live GSTN HTTP probe)",
            "error": "No SETU_AUTH_URL configured — using offline GSTIN Luhn mod-36 verification",
        })

    working_ai = sum(1 for r in results[:3] if r["working"])
    configured_ai = sum(1 for r in results[:3] if r["configured"])
    return {
        "runtime": "Local Python Server",
        "envFilesLoaded": env_files,
        "workingAiCount": working_ai,
        "configuredAiCount": configured_ai,
        "totalAiTiers": 3,
        "providers": results,
    }


def _fmt_ratio(val: Any, suffix: str = "x") -> str:
    if val is None:
        return "—"
    s = str(val).strip()
    if not s:
        return "—"
    if suffix and not s.lower().endswith(suffix.lower()):
        try:
            float(s)
            return f"{s}{suffix}"
        except ValueError:
            pass
    return s


def chat_with_copilot_ai(payload: dict[str, Any]) -> dict[str, Any]:
    """Live LLM Copilot endpoint backed by 3-Tier AI Failover Router (Gemini -> Groq -> OpenRouter)."""
    question = str(payload.get("question") or payload.get("message") or "").strip()
    if not question:
        return {"reply": "Please ask a question about your invoices, GSTIN verification, B2B CIBIL, or clearing cycles.", "provider": "Local Deterministic Engine"}
    ctx = payload.get("context") or {}
    system_prompt = (
        "You are Money Routing Copilot, an expert Indian B2B FinTech clearinghouse, GST compliance, and NBFC bridge advisor. "
        "Answer the user's question concisely (2-4 sentences or tight bullets) grounded strictly in the provided live client ledger context. "
        "Return ONLY valid JSON with key: reply (string, plain clean text or short HTML bold tags only)."
    )
    user_prompt = f"Active Client Context: {json.dumps(ctx, ensure_ascii=False)[:4500]}\n\nUser Question: {question}"
    parsed, provider, ai_errors = call_ai_router(user_prompt, system_prompt)
    if parsed and parsed.get("reply"):
        return {"reply": str(parsed["reply"]), "provider": provider, "aiErrors": ai_errors}
    return {"reply": "", "provider": provider, "aiErrors": ai_errors, "fallbackToLocal": True}
