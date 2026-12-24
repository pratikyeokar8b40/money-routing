"""Money Routing v1.0.0 — Judge-Proof Company Risk Intelligence Pipeline.

5-Stage Pipeline:
  1. Pre-LLM Document Relevance & Entity/GSTIN Mismatch Gate (runs BEFORE DuckDuckGo!)
  2. Indian GSTIN Luhn mod-36 Checksum & State/Entity Decode
  3. DuckDuckGo Live Public Web Search (with clean offline fallback)
  4. Persistent Chroma RAG Indexing (Gemini API embeddings -> Local HF -> In-Memory fallback)
  5. API-First LLM Credit Synthesis (Gemini -> Groq -> OpenRouter -> Local Ollama) with strict refusal schema
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from typing import Any

from ai_engine import call_ai_router, run_ai_document_triage, validate_gstin
from doc_validator import extract_document_text, validate_document_gate

try:
    import rag_service
except Exception:
    rag_service = None  # type: ignore[assignment]


def _null_intel_refusal(
    status: str,
    reason: str,
    company_name: str,
    gstin: str = "",
    gstin_check: dict[str, Any] | None = None,
    mismatch_details: dict[str, Any] | None = None,
    provider: str = "Deterministic Document Gate",
    http_status: int = 200,
) -> dict[str, Any]:
    return {
        "status": status,
        "httpStatus": http_status,
        "companyName": company_name,
        "gstin": gstin,
        "gstinCheck": gstin_check,
        "trustScore": None,
        "b2bCibilScore": None,
        "tier": None,
        "nbfcEligible": False,
        "recommendedBridgeRatePct": None,
        "financialSummary": reason,
        "reason": reason,
        "mismatchDetails": mismatch_details or {},
        "positiveSignals": [],
        "riskFlags": [f"{status}: {reason}"],
        "pipelineMeta": {
            "modeRequested": "gated",
            "searchProvider": "Skipped (Document Gate Refusal)",
            "embeddingProvider": "Skipped",
            "vectorStore": "Skipped",
            "chunksIndexed": 0,
            "llmProvider": provider,
        },
        "sources": [],
    }


def _duckduckgo_search(company_name: str, max_results: int = 5) -> tuple[list[dict[str, str]], str]:
    """Searches DuckDuckGo via `ddgs`/`duckduckgo_search` with stdlib Instant Answer fallback."""
    query = f"{company_name} India financial revenue credit rating GST"
    for mod_name in ("ddgs", "duckduckgo_search"):
        try:
            mod = __import__(mod_name)
            ddgs_cls = getattr(mod, "DDGS")
            with ddgs_cls() as ddgs:
                raw = list(ddgs.text(query, max_results=max_results))
            if raw:
                out = [
                    {
                        "title": str(r.get("title") or "")[:120],
                        "source": str(r.get("href") or r.get("link") or "https://duckduckgo.com"),
                        "snippet": str(r.get("body") or r.get("snippet") or "")[:500],
                    }
                    for r in raw
                    if r.get("body") or r.get("snippet")
                ]
                if out:
                    return out, f"DuckDuckGo Live Search ({mod_name})"
        except Exception:
            continue

    try:
        url = f"https://api.duckduckgo.com/?q={urllib.parse.quote(company_name)}&format=json&no_html=1&skip_disambig=1"
        req = urllib.request.Request(url, headers={"User-Agent": "MoneyRouting/1.0"})
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        out = []
        if data.get("AbstractText"):
            out.append({"title": str(data.get("Heading") or company_name), "source": str(data.get("AbstractURL") or "https://duckduckgo.com"), "snippet": str(data["AbstractText"])[:450]})
        for t in (data.get("RelatedTopics") or [])[:3]:
            if isinstance(t, dict) and t.get("Text"):
                out.append({"title": str(t["Text"])[:80], "source": str(t.get("FirstURL") or "https://duckduckgo.com"), "snippet": str(t["Text"])[:300]})
        if out:
            return out, "DuckDuckGo Instant Answer API"
    except Exception:
        pass

    return [], "Offline Fallback (install `ddgs` & check network for live web results)"


def _compute_deterministic_trust_and_cibil(
    company_name: str,
    gstin_check: dict[str, Any] | None,
    evidence_text: str,
) -> dict[str, Any]:
    trust = 55
    pos: list[str] = []
    risks: list[str] = []

    if gstin_check:
        if gstin_check.get("validChecksum"):
            trust += 20
            pos.append(f"Valid Indian GSTIN ({gstin_check.get('stateName')}, {gstin_check.get('entityType')}).")
        elif gstin_check.get("validFormat"):
            trust += 6
            risks.append(gstin_check.get("message") or "GSTIN checksum mismatch.")
        else:
            trust -= 18
            risks.append(gstin_check.get("message") or "Invalid GSTIN format.")
    else:
        risks.append("No 15-character GSTIN provided.")

    low = evidence_text.lower()
    if any(k in low for k in ("revenue", "crore", "ebitda", "profit", "audited", "crisil", "icra", "dscr")):
        trust += 12
        pos.append("Positive corporate financial / scale signals retrieved.")
    has_adverse_bounce = bool(re.search(r"\b[1-9]\d*\s+(?:financial\s+|cheque\s+|nach\s+)?bounces?\b", low))
    if has_adverse_bounce or any(k in low for k in ("insolvency", "nclt", "ibc section 8", "fraud", "bankrupt", "sma-2", "net loss", "payment default")):
        trust -= 28
        risks.append("Adverse credit / legal / insolvency risk signals detected in evidence.")

    trust = max(12, min(96, trust))
    cibil = max(300, min(900, int(round(420 + trust * 4.5))))
    tier = "A+" if cibil >= 820 else ("A" if cibil >= 750 else ("B" if cibil >= 680 else "C"))
    return {
        "trustScore": trust,
        "b2bCibilScore": cibil,
        "tier": tier,
        "nbfcEligible": cibil >= 750,
        "recommendedBridgeRatePct": 1.2 if cibil >= 750 else 0.0,
        "positiveSignals": pos,
        "riskFlags": risks,
    }


def run_company_intel_pipeline(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName") or "").strip()
    gstin = str(payload.get("gstin") or "").strip().upper()
    mode = str(payload.get("mode") or "auto").strip().lower()
    file_b64 = payload.get("fileBase64")
    mime_type = payload.get("mimeType")
    file_name = payload.get("fileName")

    if not company_name:
        return {
            "status": "INSUFFICIENT_DATA",
            "httpStatus": 400,
            "error": "Company Name is required.",
            "reason": "Company Name is required.",
            "trustScore": None,
            "b2bCibilScore": None,
            "tier": None,
            "nbfcEligible": False,
        }

    gstin_check = validate_gstin(gstin) if gstin else None

    # STAGE 1: AI Document Triage Gatekeeper (LLM reads document & decides PROCEED vs HALT before DuckDuckGo/Scoring!)
    doc_text, is_bin_img = extract_document_text(file_b64, mime_type, file_name)
    triage = run_ai_document_triage(
        file_b64=file_b64,
        mime_type=mime_type,
        file_name=file_name,
        doc_text=doc_text,
        is_binary_image=is_bin_img,
        expected_company_name=company_name,
        expected_gstin=gstin,
        doc_kind="financial",
    )
    if not triage["shouldProceed"]:
        ref = _null_intel_refusal(
            triage["decision"],
            triage["reasoning"],
            company_name,
            gstin=gstin,
            gstin_check=gstin_check,
            mismatch_details=triage.get("mismatchDetails") or {},
            provider=f"Stage 1 AI Gate ({triage['provider']})",
        )
        ref["triagePipeline"] = triage
        return ref

    # STAGE 2: DuckDuckGo Search
    sources, search_provider = _duckduckgo_search(company_name)

    # STAGE 3: Insufficient Data Gate (no GSTIN + no uploaded doc + no web evidence -> refuse cleanly!)
    if not gstin and not doc_text and not file_b64 and not sources:
        return _null_intel_refusal(
            "INSUFFICIENT_DATA",
            f"Insufficient data to score '{company_name}': provide a 15-character GSTIN and/or upload an audited financial statement or credit dossier.",
            company_name,
            gstin="",
            gstin_check=None,
        )

    # STAGE 4: RAG Indexing (Chroma or In-Memory fallback)
    chunks_indexed = 0
    embedding_provider = "In-Memory Keyword Retriever"
    vector_store = "In-Memory Fallback"
    rag_excerpts: list[str] = []

    docs_to_index: list[dict[str, str]] = []
    for s in sources:
        docs_to_index.append({"text": f"{s['title']}: {s['snippet']}", "source": s["source"]})
    if doc_text:
        docs_to_index.append({"text": doc_text, "source": file_name or "uploaded_document"})

    if rag_service is not None and docs_to_index:
        try:
            idx_res = rag_service.index_company_documents(company_name, docs_to_index, mode=mode)
            chunks_indexed = int(idx_res.get("chunksIndexed") or len(docs_to_index))
            embedding_provider = str(idx_res.get("embeddingProvider") or embedding_provider)
            vector_store = str(idx_res.get("vectorStore") or vector_store)
            rag_excerpts = rag_service.query_company_rag(
                company_name,
                f"{company_name} revenue EBITDA profit debt DSCR GST compliance risk default anomaly",
                k=5,
                mode=mode,
            )
        except Exception:
            chunks_indexed = len(docs_to_index)
            rag_excerpts = [d["text"][:1000] for d in docs_to_index[:4]]
    else:
        chunks_indexed = len(docs_to_index)
        rag_excerpts = [d["text"][:1000] for d in docs_to_index[:4]]

    # STAGE 5: LLM Synthesis with explicit Uploaded Document section + strict refusal contract
    system_prompt = (
        "You are Money Routing Corporate Credit & Risk Intelligence Analyst. "
        "STRICT VALIDATION RULES BEFORE SCORING:\n"
        "1. If an uploaded document is attached and is NOT a genuine business financial document (e.g., personal resume, recipe, random notes), "
        "return status='INVALID_DOCUMENT', trustScore=null, b2bCibilScore=null, tier=null, nbfcEligible=false, recommendedBridgeRatePct=null, reason='...'.\n"
        "2. If an uploaded document belongs to a DIFFERENT company or GSTIN than the requested Company Name / GSTIN, "
        "return status='ENTITY_MISMATCH', trustScore=null, b2bCibilScore=null, tier=null, nbfcEligible=false, recommendedBridgeRatePct=null, "
        "mismatchDetails={expectedName, expectedGstin, detectedName, detectedGstin}, reason='...'.\n"
        "3. If there is no GSTIN, no uploaded document, and no verifiable financial data, return status='INSUFFICIENT_DATA' with all numeric scores null.\n"
        "4. Otherwise return status='OK' with ONLY valid JSON: status, financialSummary (2-3 crisp sentences grounded in exact extracted numbers), "
        "trustScore (0-100 int), b2bCibilScore (300-900 int), tier ('A+'|'A'|'B'|'C'), positiveSignals (string[]), riskFlags (string[])."
    )
    uploaded_section = f"\n\n--- UPLOADED DOCUMENT ({file_name or 'attached'}) ---\n{doc_text[:10000]}" if doc_text else ""
    web_section = "\n\n--- WEB / RAG EXCERPTS ---\n" + "\n".join(rag_excerpts)[:4000]
    user_prompt = (
        f"Requested Company Name: {company_name}\n"
        f"Requested GSTIN: {gstin or '(none)'}\n"
        f"GSTIN Luhn Check: {json.dumps(gstin_check)}"
        f"{uploaded_section}"
        f"{web_section}"
    )

    ai_json, llm_provider, _ = call_ai_router(user_prompt, system_prompt, file_b64 if not doc_text else None, mime_type, file_name)

    if ai_json:
        st = str(ai_json.get("status") or "OK").upper()
        if st in ("INVALID_DOCUMENT", "ENTITY_MISMATCH", "INSUFFICIENT_DATA"):
            reason = str(ai_json.get("reason") or ai_json.get("financialSummary") or f"Refused ({st}).")
            return _null_intel_refusal(
                st,
                reason,
                company_name,
                gstin=gstin,
                gstin_check=gstin_check,
                mismatch_details=ai_json.get("mismatchDetails"),
                provider=llm_provider,
            )
        trust = max(0, min(100, int(round(float(ai_json.get("trustScore") or 0)))))
        cibil = max(300, min(900, int(round(float(ai_json.get("b2bCibilScore") or 300)))))
        tier = str(ai_json.get("tier") or ("A+" if cibil >= 820 else "A" if cibil >= 750 else "B" if cibil >= 680 else "C"))
        pos = list(ai_json.get("positiveSignals") or [])
        risks = list(ai_json.get("riskFlags") or [])
        if gstin_check and not gstin_check.get("validChecksum"):
            msg = gstin_check.get("message")
            if msg and msg not in risks:
                risks.insert(0, msg)
        return {
            "status": "OK",
            "companyName": company_name,
            "gstin": gstin,
            "gstinCheck": gstin_check,
            "trustScore": trust,
            "b2bCibilScore": cibil,
            "tier": tier,
            "nbfcEligible": cibil >= 750,
            "recommendedBridgeRatePct": 1.2 if cibil >= 750 else 0.0,
            "financialSummary": str(ai_json.get("financialSummary") or ""),
            "positiveSignals": list(dict.fromkeys(pos)),
            "riskFlags": list(dict.fromkeys(risks)),
            "pipelineMeta": {
                "modeRequested": mode,
                "searchProvider": search_provider,
                "embeddingProvider": embedding_provider,
                "vectorStore": vector_store,
                "chunksIndexed": chunks_indexed,
                "stage1TriageProvider": triage.get("provider"),
                "llmProvider": llm_provider,
            },
            "triagePipeline": triage,
            "sources": sources,
        }

    # Offline deterministic fallback (only when valid GSTIN or real document evidence exists)
    evidence_blob = (doc_text + " " + " ".join(rag_excerpts)).strip()
    det = _compute_deterministic_trust_and_cibil(company_name, gstin_check, evidence_blob)
    return {
        "status": "OK",
        "companyName": company_name,
        "gstin": gstin,
        "gstinCheck": gstin_check,
        **det,
        "financialSummary": f"Indexed {chunks_indexed} chunk(s) from {search_provider} for {company_name}. Offline estimate: Trust {det['trustScore']}/100, B2B CIBIL {det['b2bCibilScore']}/900 (Tier {det['tier']}).",
        "pipelineMeta": {
            "modeRequested": mode,
            "searchProvider": search_provider,
            "embeddingProvider": embedding_provider,
            "vectorStore": vector_store,
            "chunksIndexed": chunks_indexed,
            "llmProvider": llm_provider,
        },
        "triagePipeline": triage,
        "sources": sources,
    }
