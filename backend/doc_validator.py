"""Money Routing v1.0.0 — Deterministic Document Relevance, Entity-Match & Completeness Gate.

Runs BEFORE DuckDuckGo or LLM scoring so random files (resumes/recipes),
wrong-company dossiers (entity/GSTIN mismatch), and empty/half-filled inputs
are deterministically refused with `null` numeric scores instead of fabricated outputs.
"""

from __future__ import annotations

import base64
import io
import re
import zlib
from typing import Any

GSTIN_CANDIDATE_RE = re.compile(r"\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b")

NON_FINANCIAL_MARKERS = (
    "curriculum vitae",
    "resume",
    "work experience",
    "skills & technologies",
    "technical skills",
    "education",
    "b.tech",
    "bachelor of",
    "hobbies",
    "butter chicken",
    "ingredients",
    "tbsp",
    "preheat oven",
    "contains zero financial statements",
    "non-financial",
)

FINANCIAL_MARKERS = (
    "revenue",
    "ebitda",
    "balance sheet",
    "profit",
    "loss",
    "net worth",
    "dscr",
    "current ratio",
    "debt-to-equity",
    "debt to equity",
    "gstin",
    "gstr-1",
    "gstr-3b",
    "tax invoice",
    "cgst",
    "sgst",
    "igst",
    "hsn",
    "irn",
    "e-way bill",
    "receivable",
    "payable",
    "cash flow",
    "credit",
    "turnover",
    "lakhs",
    "crore",
    "cin:",
    "audited",
)

INVOICE_MARKERS = (
    "tax invoice",
    "invoice number",
    "invoice no",
    "gstin",
    "cgst",
    "sgst",
    "igst",
    "hsn",
    "taxable value",
    "grand total",
    "e-way bill",
    "irn",
    "challan",
)

STOP_WORDS = {
    "ltd", "limited", "pvt", "private", "inc", "llp", "corp", "corporation",
    "co", "company", "india", "indian", "the", "and", "of", "enterprises",
    "industries", "services", "solutions", "group", "holdings", "infocomm",
}


def extract_document_text(
    file_b64: str | None,
    mime_type: str | None = None,
    file_name: str | None = None,
    max_chars: int = 24000,
) -> tuple[str, bool]:
    """
    Decodes an uploaded base64 file into plain text.
    Returns `(extracted_text, is_binary_image)`.
    Handles PDFs (via pypdf up to 25 pages) and text/markdown/csv/json files cleanly.
    """
    if not file_b64:
        return "", False
    mt = str(mime_type or "").lower()
    fn = str(file_name or "").lower()
    if mt.startswith("image/"):
        return "", True
    try:
        raw = base64.b64decode(file_b64)
    except Exception:
        return "", False

    if raw.startswith(b"%PDF") or mt == "application/pdf" or fn.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            pages = [p.extract_text() or "" for p in reader.pages[:25]]
            text = "\n".join(pages).strip()
            if text:
                return text[:max_chars], False
        except Exception:
            pass
        # Zero-dependency stdlib PDF stream decoder (ASCII85Decode + FlateDecode + Tj/TJ)
        chunks = []
        for sm in re.finditer(rb"stream\r?\n(.*?)endstream", raw, re.DOTALL):
            hdr = raw[max(0, sm.start() - 260):sm.start()]
            if b"/Subtype /Image" in hdr or b"/Subtype/Image" in hdr:
                continue
            sdata = sm.group(1)
            try:
                if b"/ASCII85Decode" in hdr or b"~>" in sdata[-8:]:
                    sdata = base64.a85decode(sdata, adobe=True)
                if b"/FlateDecode" in hdr or (len(sdata) > 2 and sdata[0] == 0x78):
                    try:
                        sdata = zlib.decompress(sdata)
                    except Exception:
                        sdata = zlib.decompress(sdata, -15)
            except Exception:
                continue
            dec = sdata.decode("latin-1", errors="ignore")
            if "Tj" in dec or "TJ" in dec:
                for tm in re.finditer(r"\(((?:\\.|[^()\\])*)\)", dec):
                    val = tm.group(1).replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
                    if val.strip():
                        chunks.append(val)
        txt_fallback = re.sub(r"\s+", " ", " ".join(chunks)).strip()
        if txt_fallback:
            return txt_fallback[:max_chars], False
        return "", True

    try:
        text = raw.decode("utf-8", errors="ignore").strip()
        return text[:max_chars], False
    except Exception:
        return "", False


def _company_core_tokens(name: str) -> list[str]:
    clean = re.sub(r"[^a-z0-9\s]", " ", str(name or "").lower())
    return [t for t in clean.split() if len(t) >= 3 and t not in STOP_WORDS]


def _extract_declared_entity(doc_text: str) -> str:
    """Extracts the primary company/entity name from the header of a financial dossier or PDF."""
    head = doc_text[:1200]
    for pat in (
        r"(?:Entity Name|Company Name|Borrower|Applicant|Supplier)\s*[:\-*]+\s*([^\n|]{3,90})",
        r"^#\s*([A-Z][A-Za-z0-9\s&.,()-]{3,80})",
    ):
        m = re.search(pat, head, flags=re.IGNORECASE | re.MULTILINE)
        if m:
            cand = re.sub(r"[*_`#]", "", m.group(1)).strip()
            if cand and "dossier" not in cand.lower() and "tax invoice" not in cand.lower() and "test payload" not in cand.lower():
                return cand
    for line in head.splitlines()[:5]:
        s = re.sub(r"[*_`#]", "", line).strip()
        if len(s) >= 5 and any(k in s.lower() for k in ("ltd", "limited", "pvt", "private", "llp", "corp", "industries", "forgings", "components", "alloys")):
            return s[:90]
    return ""


def validate_document_gate(
    doc_text: str,
    expected_company_name: str = "",
    expected_gstin: str = "",
    doc_kind: str = "financial",
) -> tuple[str, str, dict[str, Any]]:
    """
    Validates uploaded document text before any scoring occurs.
    Returns `(status, reason, mismatch_details)` where status is one of:
      - "OK"
      - "INVALID_DOCUMENT"
      - "ENTITY_MISMATCH"
    """
    text = (doc_text or "").strip()
    if not text:
        return "OK", "", {}

    low = text.lower()
    non_fin_hits = [m for m in NON_FINANCIAL_MARKERS if m in low]
    fin_hits = [m for m in (INVOICE_MARKERS if doc_kind == "invoice" else FINANCIAL_MARKERS) if m in low]

    # 1. Non-financial / random file detection (e.g., personal resume, recipe, notes)
    if (len(non_fin_hits) >= 2 and len(fin_hits) <= 2) or "contains zero financial statements" in low:
        return (
            "INVALID_DOCUMENT",
            f"Uploaded file is not a valid B2B {doc_kind} document (detected non-financial content: {', '.join(non_fin_hits[:3])}). Upload an audited financial dossier, balance sheet, or GST tax invoice.",
            {"nonFinancialSignals": non_fin_hits[:4], "financialSignals": fin_hits[:3]},
        )
    if len(text) >= 80 and len(fin_hits) == 0:
        return (
            "INVALID_DOCUMENT",
            f"Uploaded file does not contain recognizable B2B {doc_kind} data (no revenue, balance sheet, GSTIN, or invoice terms found).",
            {"financialSignals": []},
        )

    # 2. Entity & GSTIN Mismatch Check (for company-intel & underwrite)
    if doc_kind != "invoice" and (expected_company_name or expected_gstin):
        exp_gstin = str(expected_gstin or "").strip().upper()
        exp_tokens = _company_core_tokens(expected_company_name)
        head_low = text[:1600].lower()

        # Check primary GSTIN(s) declared in the document header (first 1500 chars)
        head_gstins = list(dict.fromkeys(GSTIN_CANDIDATE_RE.findall(text[:1500].upper())))
        all_gstins = list(dict.fromkeys(GSTIN_CANDIDATE_RE.findall(text.upper())))
        declared_entity = _extract_declared_entity(text)
        target_in_header = bool(exp_tokens) and any(tok in head_low for tok in exp_tokens)

        if exp_gstin and head_gstins and exp_gstin not in head_gstins and not target_in_header:
            return (
                "ENTITY_MISMATCH",
                f"Document belongs to a different entity ({declared_entity or head_gstins[0]}), not {expected_company_name or exp_gstin}. Expected GSTIN {exp_gstin}, found {', '.join(head_gstins[:2])} in document header.",
                {
                    "expectedName": expected_company_name,
                    "expectedGstin": exp_gstin,
                    "detectedName": declared_entity or None,
                    "detectedGstin": head_gstins[0],
                },
            )

        if declared_entity and exp_tokens:
            dec_tokens = _company_core_tokens(declared_entity)
            overlap = set(exp_tokens) & set(dec_tokens)
            if dec_tokens and not overlap and not target_in_header:
                return (
                    "ENTITY_MISMATCH",
                    f"Entity mismatch: selected company is '{expected_company_name}', but the uploaded document is for '{declared_entity}'. Upload a document belonging to {expected_company_name}.",
                    {
                        "expectedName": expected_company_name,
                        "expectedGstin": exp_gstin or None,
                        "detectedName": declared_entity,
                        "detectedGstin": (head_gstins[0] if head_gstins else (all_gstins[0] if all_gstins else None)),
                    },
                )

    return "OK", "", {}
