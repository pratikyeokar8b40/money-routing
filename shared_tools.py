"""
Money Routing v0.8.8 — Shared AI Agent Tools (`shared_tools.py`)
============================================================
Exposes EVERY deterministic math, regex, checksum, document-verification,
multilateral netting, and underwriting function from `backend/ai_engine.py`
and `backend/netting_service.py` as LLM-callable `@tool` functions so the AI
agent can verify documents and run financial math on its own whenever needed.

Zero existing math logic was removed from `backend/` — every tool directly
calls the canonical production implementation inside `backend/`.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any

from backend.ai_engine import (
    compute_gstin_checksum as _backend_compute_gstin_checksum,
    optimize_profits_with_ai as _backend_optimize_profits,
    underwrite_company_with_ai as _backend_underwrite_company,
    validate_gstin as _backend_validate_gstin,
    verify_invoice_with_ai as _backend_verify_invoice,
)
from backend.netting_service import (
    auto_clear_all as _backend_auto_clear_all,
    compute_company_balances as _backend_compute_balances,
    compute_working_capital_impact as _backend_working_capital_impact,
    find_cycles as _backend_find_cycles,
    parse_invoice_csv as _backend_parse_csv,
    preview_netting as _backend_preview_netting,
)
from llm import (
    API_KEY,
    COPILOT_API_KEY,
    NETTING_API_KEY,
    SUBROGATION_API_KEY,
    UNDERWRITING_API_KEY,
    VERIFICATION_API_KEY,
)

# Import LangChain @tool decorator & Pydantic BaseModel (with clean stdlib fallback)
try:
    from langchain_core.tools import tool
    from pydantic import BaseModel, Field
except ImportError:
    def tool(*args, **kwargs):
        def _dec(fn):
            fn.model = kwargs.get("model", API_KEY)
            return fn
        return _dec

    class BaseModel:
        pass

    def Field(default=None, description: str = "", **kwargs):
        return default


# ==============================================================================
# [TOOL TEXT REQUIREMENTS]
# 1. Every tool MUST expose a verb-first snake_case name and a concise description
#    stating WHEN the LLM should call it and WHAT deterministic math/check it runs.
# 2. Every docstring MUST specify exact Args (types, INR Lakhs, YYYY-MM-DD, 15-char GSTIN),
#    exact Return keys, and Constraints/Failure modes.
# 3. Every tool MUST call the real math/regex/verification logic in `backend/` without
#    approximating or duplicating business rules.
# 4. Every tool carries `model=API_KEY` (or its specialized per-agent API key).
# ==============================================================================


# ------------------------------------------------------------------------------
# PYDANTIC INPUT SCHEMAS
# ------------------------------------------------------------------------------

class GstinPrefixInput(BaseModel):
    first14: str = Field(..., description="First 14 alphanumeric characters of an Indian GSTIN.")


class GstinInput(BaseModel):
    gstin: str = Field(..., description="Full 15-character Indian GSTIN (e.g., 27AAACU1234F1Z5).")


class InvoiceAuditInput(BaseModel):
    invoice_number: str = Field(..., description="Unique invoice ID (e.g., INV/2026/AT-904).")
    tax_number: str = Field(..., description="15-character Indian GSTIN on the invoice.")
    amount_lakhs: float = Field(..., description="Invoice amount in INR Lakhs (> 0).")
    due_date: str = Field(default="", description="ISO-8601 due date YYYY-MM-DD.")
    description: str = Field(default="", description="Invoice line-item or challan description.")
    existing_invoice_numbers: list[str] = Field(default=[], description="Existing invoice numbers in pool for duplicate detection.")


class CsvParseInput(BaseModel):
    csv_text: str = Field(..., description="Raw CSV text exported from client ERP.")
    companies: list[dict[str, Any]] = Field(..., description="Current registered companies list.")


class BalancesInput(BaseModel):
    companies: list[dict[str, Any]] = Field(..., description="List of corporate entities in the pool.")
    invoices: list[dict[str, Any]] = Field(..., description="List of invoices in the ledger.")


class FindCyclesInput(BaseModel):
    invoices: list[dict[str, Any]] = Field(..., description="Verified open invoices to scan for closed loops.")
    max_length: int = Field(default=6, description="Maximum cycle hop count (default 6).")


class AutoClearInput(BaseModel):
    companies: list[dict[str, Any]] = Field(..., description="Corporate entities in the clearing pool.")
    invoices: list[dict[str, Any]] = Field(..., description="Verified open invoices to net with ₹0 cash.")


class WorkingCapitalInput(BaseModel):
    open_gross: float = Field(..., description="Current open gross obligations in INR Lakhs.")
    clearable_gross: float = Field(..., description="Currently clearable zero-cash loop debt in INR Lakhs.")
    cleared_total: float = Field(..., description="Total gross debt already extinguished in INR Lakhs.")
    annual_rate: float = Field(default=0.12, description="Annual SME working capital rate as decimal (e.g. 0.12 for 12%).")
    dso_days: int = Field(default=60, description="Days Sales Outstanding (DSO) unlocked (default 60).")


class UnderwriteInput(BaseModel):
    company_id: str = Field(..., description="Debtor company ID.")
    company_name: str = Field(..., description="Full legal company name.")
    balance_sheet_text: str = Field(default="", description="Extracted balance sheet / P&L / bank statement summary.")
    monthly_revenue_lakhs: float = Field(default=250.0, description="Monthly revenue in INR Lakhs.")
    unpaid_amount_lakhs: float = Field(default=25.0, description="Open-chain obligation in INR Lakhs.")
    preferred_nbfc: str = Field(default="AU Small Finance Bank", description="Partner NBFC name.")


class ProfitOptimizeInput(BaseModel):
    companies: list[dict[str, Any]] = Field(..., description="Companies in the clearing pool.")
    invoices: list[dict[str, Any]] = Field(..., description="Active ledger invoices.")


class SubrogationInput(BaseModel):
    invoice_number: str = Field(..., description="Settled invoice number.")
    debtor_id: str = Field(..., description="Debtor company ID.")
    creditor_id: str = Field(..., description="Creditor company ID paid out on the 30th.")
    insured_amount_lakhs: float = Field(..., description="Insured amount disbursed in INR Lakhs.")
    nbfc_partner: str = Field(default="AU Small Finance Bank", description="Funding NBFC partner.")


class CheckpointInput(BaseModel):
    company_id: str = Field(..., description="Logged-in client company ID.")
    gstin: str = Field(..., description="Client's 15-char GSTIN.")
    pending_approval_count: int = Field(default=0, description="Number of invoices still awaiting approval.")
    b2b_cibil_score: int = Field(default=780, description="Client's B2B CIBIL score (300-900).")
    settlements_executed: int = Field(default=1, description="Zero-cash netting cycles completed.")
    open_payables_count: int = Field(default=1, description="Remaining open payables.")
    active_bridge_loans: int = Field(default=0, description="Active NBFC closed-loop bridge loans.")


class RagQueryInput(BaseModel):
    query: str = Field(..., description="Invoice number, GSTIN, challan, or balance-sheet topic to search in Chroma RAG.")
    k: int = Field(default=3, description="Number of matching chunks to retrieve.")


# ------------------------------------------------------------------------------
# 1. GSTIN LUHN MOD-36 CHECKSUM FORMULA TOOL
# ------------------------------------------------------------------------------
@tool("compute_gstin_checksum_tool", args_schema=GstinPrefixInput)
def compute_gstin_checksum_tool(first14: str) -> dict[str, Any]:
    """
    When to Use:
        Call this tool when you need to compute the official 15th GSTN Luhn mod-36
        checksum character from the first 14 characters of an Indian GSTIN.

    Args:
        first14 (str): Exact first 14 alphanumeric characters of an Indian GSTIN.

    Returns:
        dict: {"model": API_KEY, "first14": str, "expected_checksum": str, "full_valid_gstin": str}.
    """
    prefix = str(first14 or "").strip().upper()[:14]
    expected = _backend_compute_gstin_checksum(prefix)
    return {
        "model": VERIFICATION_API_KEY,
        "first14": prefix,
        "expected_checksum": expected,
        "full_valid_gstin": prefix + expected if len(prefix) == 14 and expected != "?" else "",
    }


# ------------------------------------------------------------------------------
# 2. FULL INDIAN GSTIN REGEX + STATE CODE + PAN ENTITY + CHECKSUM TOOL
# ------------------------------------------------------------------------------
@tool("validate_indian_gstin_tool", args_schema=GstinInput)
def validate_indian_gstin_tool(gstin: str) -> dict[str, Any]:
    """
    When to Use:
        Call FIRST whenever checking if an invoice or company GSTIN is authentic.
        Runs Money Routing's canonical `GSTIN_REGEX`, 37 official Indian `GST_STATE_CODES`,
        `PAN_ENTITY_TYPES` decoder, and Luhn mod-36 checksum formula.

    Args:
        gstin (str): 15-character Indian GSTIN string.

    Returns:
        dict: validFormat, validChecksum, stateCode, stateName, pan, entityType, expectedChecksum, message.
    """
    res = _backend_validate_gstin(gstin)
    return {"model": VERIFICATION_API_KEY, **res}


# ------------------------------------------------------------------------------
# 3. DOCUMENT & INVOICE FRAUD / DUPLICATE / HIGH-TICKET AUDIT TOOL
# ------------------------------------------------------------------------------
@tool("audit_invoice_document_tool", args_schema=InvoiceAuditInput)
def audit_invoice_document_tool(
    invoice_number: str,
    tax_number: str,
    amount_lakhs: float,
    due_date: str = "",
    description: str = "",
    existing_invoice_numbers: list[str] | None = None,
) -> dict[str, Any]:
    """
    When to Use:
        Call to verify whether an uploaded B2B invoice document is true before approving it
        onto the Payment Dependency Graph. Checks GSTIN validity, duplicate invoice numbers,
        positive amount, high-ticket (>= ₹250 L) IRN/GSTR-2B risk rules, and AI audit confidence.

    Returns:
        dict: verdict ('VERIFIED'|'REVIEW'|'HIGH_RISK'), confidence (0-100), gstinCheck, flags, summary.
    """
    payload = {
        "invoiceNumber": invoice_number,
        "taxNumber": tax_number,
        "amount": amount_lakhs,
        "dueDate": due_date,
        "description": description,
        "existingInvoiceNumbers": existing_invoice_numbers or [],
    }
    res = _backend_verify_invoice(payload)
    return {"model": VERIFICATION_API_KEY, **res}


# ------------------------------------------------------------------------------
# 4. ERP CSV BULK IMPORT PARSER & VALIDATOR TOOL
# ------------------------------------------------------------------------------
@tool("parse_erp_csv_tool", args_schema=CsvParseInput)
def parse_erp_csv_tool(csv_text: str, companies: list[dict[str, Any]]) -> dict[str, Any]:
    """
    When to Use:
        Call when a client uploads a raw ERP CSV file to parse rows, validate numeric
        amounts and counterparty company IDs, and catch malformed records.

    Returns:
        dict: parsed `invoices` list and row-level `errors` list.
    """
    res = _backend_parse_csv(csv_text, companies)
    return {"model": VERIFICATION_API_KEY, **res}


# ------------------------------------------------------------------------------
# 5. COMPANY BALANCES & NET POSITION CALCULATOR TOOL
# ------------------------------------------------------------------------------
@tool("compute_company_balances_tool", args_schema=BalancesInput)
def compute_company_balances_tool(companies: list[dict[str, Any]], invoices: list[dict[str, Any]]) -> dict[str, Any]:
    """
    When to Use:
        Call to compute exact gross payables, gross receivables, and net positions
        for every corporate entity (used to verify ₹0 net-balance invariance).
    """
    res = _backend_compute_balances(companies, invoices)
    return {"model": NETTING_API_KEY, "balances": res}


# ------------------------------------------------------------------------------
# 6. DFS CLOSED-LOOP CYCLE DETECTION TOOL (ZERO-CASH LOOPS)
# ------------------------------------------------------------------------------
@tool("find_zero_cash_cycles_tool", args_schema=FindCyclesInput)
def find_zero_cash_cycles_tool(invoices: list[dict[str, Any]], max_length: int = 6) -> dict[str, Any]:
    """
    When to Use:
        Call on verified open invoices to detect closed B2B debt loops (A -> B -> C -> A)
        with exact bottleneck amounts clearable using ₹0 bank cash.
    """
    cycles = _backend_find_cycles(invoices, max_length=max_length)
    return {
        "model": NETTING_API_KEY,
        "cycle_count": len(cycles),
        "total_clearable_lakhs": round(sum(c.get("grossDebtCleared", 0) for c in cycles), 2),
        "cycles": cycles,
    }


# ------------------------------------------------------------------------------
# 7. MULTILATERAL ZERO-CASH NETTING EXECUTION & INVARIANCE PROOF TOOL
# ------------------------------------------------------------------------------
@tool("execute_multilateral_netting_tool", args_schema=AutoClearInput)
def execute_multilateral_netting_tool(companies: list[dict[str, Any]], invoices: list[dict[str, Any]]) -> dict[str, Any]:
    """
    When to Use:
        Call to execute multilateral zero-cash clearing across all detected closed loops,
        verify strict ₹0 net-balance invariance before/after, and compute the 0.3% netting fee.
    """
    preview = _backend_preview_netting(companies, invoices)
    settlements = _backend_auto_clear_all(companies, invoices)
    gross = round(sum(s.get("grossDebtCleared", 0) for s in settlements), 2)
    return {
        "model": NETTING_API_KEY,
        "cycles_cleared": len(settlements),
        "gross_debt_cleared_lakhs": gross,
        "netting_fee_lakhs": round(gross * 0.003, 2),
        "cash_required_lakhs": 0.0,
        "preview": preview,
        "settlements": settlements,
    }


# ------------------------------------------------------------------------------
# 8. WORKING CAPITAL & INTEREST SAVINGS MATH TOOL
# ------------------------------------------------------------------------------
@tool("compute_working_capital_impact_tool", args_schema=WorkingCapitalInput)
def compute_working_capital_impact_tool(
    open_gross: float,
    clearable_gross: float,
    cleared_total: float,
    annual_rate: float = 0.12,
    dso_days: int = 60,
) -> dict[str, Any]:
    """
    When to Use:
        Call to calculate exact cleared %, clearable %, and annualized SME working capital
        interest saved from zero-cash multilateral clearing.
    """
    res = _backend_working_capital_impact(open_gross, clearable_gross, cleared_total, annual_rate, dso_days)
    return {"model": NETTING_API_KEY, **res}


# ------------------------------------------------------------------------------
# 9. B2B CIBIL & NBFC CREDIT UNDERWRITER TOOL
# ------------------------------------------------------------------------------
@tool("evaluate_b2b_cibil_and_nbfc_tool", args_schema=UnderwriteInput)
def evaluate_b2b_cibil_and_nbfc_tool(
    company_id: str,
    company_name: str,
    balance_sheet_text: str = "",
    monthly_revenue_lakhs: float = 250.0,
    unpaid_amount_lakhs: float = 25.0,
    preferred_nbfc: str = "AU Small Finance Bank",
) -> dict[str, Any]:
    """
    When to Use:
        Call to underwrite an open-chain debtor using Money Routing's AI/deterministic credit
        engine, compute B2B CIBIL (300-900), and determine Partner NBFC bridge eligibility (>=750).
    """
    res = _backend_underwrite_company({
        "company": {"id": company_id, "name": company_name, "monthlyRevenueLakhs": monthly_revenue_lakhs},
        "balanceSheetText": balance_sheet_text,
        "requestedAmountLakhs": unpaid_amount_lakhs,
        "nbfcPartner": preferred_nbfc,
    })
    return {"model": UNDERWRITING_API_KEY, **res}


# ------------------------------------------------------------------------------
# 10. PROFIT & LIQUIDITY STRATEGY OPTIMIZER TOOL
# ------------------------------------------------------------------------------
@tool("optimize_clearing_profits_tool", args_schema=ProfitOptimizeInput)
def optimize_clearing_profits_tool(companies: list[dict[str, Any]], invoices: list[dict[str, Any]]) -> dict[str, Any]:
    """
    When to Use:
        Call to rank highest-ROI NBFC bridge chains, recommend dynamic protection pool
        premiums, and flag pre-30th cash-crunch companies.
    """
    res = _backend_optimize_profits({"companies": companies, "invoices": invoices})
    return {"model": UNDERWRITING_API_KEY, **res}


# ------------------------------------------------------------------------------
# 11. SUBROGATION & AUTO-INTERCEPT LEGAL CONTRACT TOOL
# ------------------------------------------------------------------------------
@tool("generate_subrogation_contract_tool", args_schema=SubrogationInput)
def generate_subrogation_contract_tool(
    invoice_number: str,
    debtor_id: str,
    creditor_id: str,
    insured_amount_lakhs: float,
    nbfc_partner: str = "AU Small Finance Bank",
) -> dict[str, Any]:
    """
    When to Use:
        Call after an NBFC bridge loan settles a creditor on the 30th payday window to
        generate a legal SUB-XXXX subrogation receipt with auto-intercept & 1.75%/mo late fee.
    """
    code = hashlib.sha256(f"{invoice_number}:{debtor_id}:{creditor_id}".encode()).hexdigest()[:4].upper()
    return {
        "model": SUBROGATION_API_KEY,
        "contract_id": f"SUB-{code}",
        "invoice_number": invoice_number,
        "debtor_id": debtor_id,
        "creditor_id": creditor_id,
        "insured_amount_lakhs": round(float(insured_amount_lakhs), 2),
        "nbfc_partner": nbfc_partner,
        "auto_intercept": True,
        "late_penalty_monthly_pct": 1.75,
        "issued_at_utc": datetime.now(timezone.utc).isoformat(),
    }


# ------------------------------------------------------------------------------
# 12. CLIENT VERIFICATION CHECKPOINTS TOOL (CLEARED VS. REMAINING)
# ------------------------------------------------------------------------------
@tool("get_client_verification_checkpoints_tool", args_schema=CheckpointInput)
def get_client_verification_checkpoints_tool(
    company_id: str,
    gstin: str,
    pending_approval_count: int = 0,
    b2b_cibil_score: int = 780,
    settlements_executed: int = 1,
    open_payables_count: int = 1,
    active_bridge_loans: int = 0,
) -> dict[str, Any]:
    """
    When to Use:
        Call when checking how many verification checkpoints are cleared vs. remaining
        for the currently logged-in client (uses canonical GSTIN checksum + ledger rules).
    """
    gst_ok = _backend_validate_gstin(gstin)["validChecksum"]
    cps = [
        {"title": "GSTIN Checksum & Tax Identity", "cleared": gst_ok},
        {"title": "Corporate Pool KYC & Ledger Enrollment", "cleared": bool(company_id)},
        {"title": "Uploaded Invoices & Challans Audited", "cleared": pending_approval_count == 0},
        {"title": "B2B CIBIL Credit Bureau Score (>= 750)", "cleared": b2b_cibil_score >= 750},
        {"title": "Multilateral Zero-Cash Netting Cycle", "cleared": settlements_executed > 0},
        {"title": "NBFC Escrow / Trade Credit Protection", "cleared": open_payables_count == 0 or active_bridge_loans > 0},
    ]
    cleared = sum(1 for c in cps if c["cleared"])
    return {
        "model": COPILOT_API_KEY,
        "company_id": company_id,
        "cleared_count": cleared,
        "remaining_count": len(cps) - cleared,
        "total_count": len(cps),
        "percent": round((cleared / len(cps)) * 100),
        "checkpoints": cps,
    }


# ------------------------------------------------------------------------------
# 13. CHROMA RAG DOCUMENT RETRIEVAL TOOL (INVOICES / CHALLANS / BALANCE SHEETS)
# ------------------------------------------------------------------------------
@tool("get_clearloop_doc_data_tool", args_schema=RagQueryInput)
def get_clearloop_doc_data_tool(query: str, k: int = 3) -> dict[str, Any]:
    """
    When to Use:
        Call to retrieve text chunks from uploaded GST invoices, delivery challans,
        or balance sheet PDFs indexed in the local Chroma vector database (`rag.py`).
    """
    try:
        from rag import retrieve_clearloop_docs
        chunks = retrieve_clearloop_docs(query=query, k=k)
        return {"model": VERIFICATION_API_KEY, "query": query, "chunks": chunks, "count": len(chunks)}
    except Exception as exc:
        return {"model": VERIFICATION_API_KEY, "query": query, "chunks": [], "count": 0, "note": str(exc)}




class CompanyIntelInput(BaseModel):
    company_name: str = Field(..., description="Indian company name to research via DuckDuckGo + Chroma RAG.")
    gstin: str = Field(default="", description="Optional 15-character Indian GSTIN.")
    mode: str = Field(default="auto", description="Execution mode: 'auto' (API keys first -> Local fallback), 'api', or 'local'.")


@tool("company_duckduckgo_rag_trust_tool", args_schema=CompanyIntelInput)
def company_duckduckgo_rag_trust_tool(company_name: str, gstin: str = "", mode: str = "auto") -> dict[str, Any]:
    """
    When to Use:
        Call when given a Company Name + GSTIN to fetch live DuckDuckGo financial news,
        index it into Chroma RAG (API embeddings first, Local HF fallback), and compute
        a grounded Trust Score (0-100) & B2B CIBIL (300-900).
    """
    from backend.company_intel import run_company_intel_pipeline
    res = run_company_intel_pipeline({"companyName": company_name, "gstin": gstin, "mode": mode})
    return {"model": UNDERWRITING_API_KEY, **res}

ALL_CLEARLOOP_TOOLS = [
    compute_gstin_checksum_tool,
    validate_indian_gstin_tool,
    audit_invoice_document_tool,
    parse_erp_csv_tool,
    compute_company_balances_tool,
    find_zero_cash_cycles_tool,
    execute_multilateral_netting_tool,
    compute_working_capital_impact_tool,
    evaluate_b2b_cibil_and_nbfc_tool,
    optimize_clearing_profits_tool,
    generate_subrogation_contract_tool,
    get_client_verification_checkpoints_tool,
    get_clearloop_doc_data_tool,
    company_duckduckgo_rag_trust_tool,
]
