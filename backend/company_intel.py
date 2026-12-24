"""
Money Routing v0.8.8 — DuckDuckGo → Chroma RAG → Trust & B2B CIBIL Intelligence Pipeline
=========================================================================================
Powers `POST /api/ai/company-intel` on the AI Risk & Underwriter page and wraps cleanly
inside `shared_tools.py` for autonomous LangChain agent calls.

Pipeline stages:
  1. Deterministic Indian GSTIN Luhn mod-36 + Regex + State/PAN verification
  2. Live DuckDuckGo search (`ddgs` / `duckduckgo_search`, with stdlib fallback)
  3. Chroma RAG indexing & MMR retrieval (API Gemini Embeddings first → Local HF fallback)
  4. Grounded Financial & Risk Summary (API Keys First: Gemini → Groq → OpenRouter → Local Ollama → Rules)
  5. Deterministic Trust Score (0–100) + B2B CIBIL (300–900) + NBFC Bridge Eligibility (≥ 750)
"""

from __future__ import annotations

import base64
import io
import json
import re
import urllib.parse
import urllib.request
from typing import Any

from backend.ai_engine import call_ai_router, validate_gstin
from rag_service import index_company_documents, retrieve_company_context


def search_company_duckduckgo(company_name: str, gstin: str = "", max_results: int = 5) -> tuple[list[dict[str, str]], str]:
    """
    Searches DuckDuckGo for live public financial, turnover, credit rating, GST/MCA,
    and default/litigation news for the given Indian company.
    Tries `ddgs` / `duckduckgo_search` first, then falls back to stdlib DuckDuckGo API.
    """
    query = f'"{company_name}" India financials revenue credit rating GST'
    results: list[dict[str, str]] = []

    # Tier 1: `ddgs` or `duckduckgo_search` (installed in user's Python venv)
    for mod_name in ("ddgs", "duckduckgo_search"):
        try:
            mod = __import__(mod_name, fromlist=["DDGS"])
            DDGS = getattr(mod, "DDGS")
            with DDGS() as ddgs:
                for row in ddgs.text(query, max_results=max_results):
                    title = str(row.get("title") or "").strip()
                    body = str(row.get("body") or row.get("snippet") or "").strip()
                    href = str(row.get("href") or row.get("link") or "").strip()
                    if title or body:
                        results.append({"title": title, "snippet": body, "url": href})
            if results:
                return results, f"DuckDuckGo Live ({mod_name})"
        except Exception:
            continue

    # Tier 2: Zero-dependency stdlib DuckDuckGo Instant Answer JSON API
    try:
        url = "https://api.duckduckgo.com/?q=" + urllib.parse.quote(company_name) + "&format=json&no_html=1&skip_disambig=1"
        req = urllib.request.Request(url, headers={"User-Agent": "MoneyRouting/0.8.8"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
        if data.get("AbstractText"):
            results.append({
                "title": data.get("Heading") or company_name,
                "snippet": str(data["AbstractText"])[:450],
                "url": str(data.get("AbstractURL") or "https://duckduckgo.com"),
            })
        for topic in (data.get("RelatedTopics") or [])[:max_results - len(results)]:
            if isinstance(topic, dict) and topic.get("Text"):
                results.append({
                    "title": str(topic.get("Text"))[:80],
                    "snippet": str(topic.get("Text"))[:320],
                    "url": str(topic.get("FirstURL") or "https://duckduckgo.com"),
                })
        if results:
            return results, "DuckDuckGo Instant API (stdlib)"
    except Exception:
        pass

    # Tier 3: Offline fallback note (keeps pipeline deterministic even without internet)
    results.append({
        "title": f"{company_name} — Corporate Verification Profile",
        "snippet": (
            f"Public web search unavailable in current network environment for {company_name} "
            f"(GSTIN: {gstin or 'Not Provided'}). Scoring relies on deterministic GSTIN Luhn mod-36 "
            f"verification, uploaded financial documents, and Money Routing ledger history."
        ),
        "url": "offline://money-routing-deterministic",
    })
    return results, "Offline Fallback (install `ddgs` & check network for live web results)"


def _extract_pdf_text_from_b64(file_b64: str | None) -> str:
    if not file_b64:
        return ""
    try:
        raw = base64.b64decode(file_b64)
        if raw.lstrip().startswith(b"%PDF-"):
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            return "\n".join((p.extract_text() or "").strip() for p in reader.pages[:8]).strip()
        return raw.decode("utf-8", errors="ignore")[:8000]
    except Exception:
        return ""


def _call_local_ollama_json(system_prompt: str, user_prompt: str) -> tuple[dict | None, str]:
    """Optional Local Ollama (`qwen3:0.6b`) fallback when user picks Local mode or API keys are unset."""
    try:
        from llm import get_llm
        llm_inst, label = get_llm(mode="local", temperature=0.2)
        if isinstance(llm_inst, str):
            return None, label
        resp = llm_inst.invoke([("system", system_prompt), ("human", user_prompt)])
        txt = str(getattr(resp, "content", "") or "")
        m = re.search(r"\{[\s\S]*\}", txt)
        if m:
            return json.loads(m.group(0)), label
    except Exception:
        pass
    return None, "Local Ollama unavailable"


def _compute_deterministic_trust_and_cibil(
    gstin_check: dict[str, Any] | None,
    rag_text: str,
    ledger_balance: dict[str, Any] | None,
) -> dict[str, Any]:
    """Deterministic Trust Score (0-100) + B2B CIBIL (300-900) combining GSTIN, RAG signals & ledger."""
    trust = 55
    pos_signals: list[str] = []
    risk_flags: list[str] = []

    if gstin_check:
        if gstin_check.get("validChecksum"):
            trust += 20
            pos_signals.append(f"Valid 15-char Indian GSTIN ({gstin_check.get('stateName')}, {gstin_check.get('entityType')}).")
        elif gstin_check.get("validFormat"):
            trust += 8
            risk_flags.append(gstin_check.get("message", "GSTIN checksum mismatch."))
        else:
            trust -= 18
            risk_flags.append(gstin_check.get("message", "Invalid GSTIN format."))
    else:
        risk_flags.append("No 15-character GSTIN provided.")

    low = rag_text.lower()
    if any(k in low for k in ("aaa", "aa+", "investment grade", "profit", "revenue", "listed", "nse", "bse", "crore")):
        trust += 12
        pos_signals.append("Positive public financial / corporate scale signals retrieved via RAG.")
    if any(k in low for k in ("default", "insolvency", "nclt", "fraud", "bankrupt", "wilful defaulter", "penalty")):
        trust -= 25
        risk_flags.append("Adverse credit / legal risk keywords detected in retrieved web/PDF sources.")

    if ledger_balance:
        settled = float(ledger_balance.get("settled", 0) or 0)
        if settled > 0:
            trust += 8
            pos_signals.append(f"Verified Money Routing settled volume: ₹{settled:.1f} L.")

    trust = max(15, min(98, int(round(trust))))
    b2b_cibil = int(max(300, min(900, round(420 + trust * 4.5))))
    tier = "A+" if b2b_cibil >= 820 else ("A" if b2b_cibil >= 750 else ("B" if b2b_cibil >= 680 else "C"))
    eligible = b2b_cibil >= 750
    return {
        "trustScore": trust,
        "b2bCibilScore": b2b_cibil,
        "tier": tier,
        "nbfcEligible": eligible,
        "recommendedBridgeRatePct": 1.2 if eligible else 0.0,
        "positiveSignals": pos_signals,
        "riskFlags": risk_flags,
    }


def run_company_intel_pipeline(payload: dict[str, Any]) -> dict[str, Any]:
    """Executes the complete GSTIN + DuckDuckGo + Chroma RAG + Trust/CIBIL pipeline."""
    company_name = str(payload.get("companyName") or "").strip()
    gstin = str(payload.get("gstin") or "").strip().upper()
    mode = str(payload.get("mode") or "auto").strip().lower()  # auto (API first) | api | local
    ledger_balance = payload.get("ledgerBalance") or None
    pdf_text = _extract_pdf_text_from_b64(payload.get("fileBase64"))

    if not company_name:
        return {"error": "Company Name is required."}

    # Stage 1: Deterministic Indian GSTIN verification
    gstin_check = validate_gstin(gstin) if gstin else None

    # Stage 2: Live DuckDuckGo Search
    ddg_results, search_provider = search_company_duckduckgo(company_name, gstin, max_results=5)

    # Stage 3: Chroma RAG Ingestion + Retrieval (API embeddings first -> Local HF fallback)
    emb_mode = "local" if mode == "local" else ("api" if mode == "api" else "auto")
    rag_index = index_company_documents(company_name, gstin, ddg_results, pdf_text=pdf_text, embedding_mode=emb_mode)
    rag_context, retrieved_sources, emb_provider = retrieve_company_context(
        company_name,
        query=f"{company_name} revenue financials credit rating GST compliance default risk",
        k=4,
        embedding_mode=emb_mode,
    )

    # Stage 4: Baseline Deterministic Trust & B2B CIBIL Math
    base_metrics = _compute_deterministic_trust_and_cibil(gstin_check, rag_context, ledger_balance)

    # Stage 5: LLM Synthesis (API Keys First -> Local Ollama -> Deterministic Fallback)
    sys_prompt = (
        "You are Money Routing's Corporate Credit & Trust Intelligence Analyst. "
        "Using ONLY the GSTIN verification and retrieved DuckDuckGo/PDF RAG excerpts below, "
        "return ONLY valid JSON with keys: financialSummary (2-3 crisp sentences), "
        "trustScore (0-100 integer), b2bCibilScore (300-900 integer), tier ('A+'|'A'|'B'|'C'), "
        "nbfcEligible (boolean, true if b2bCibilScore >= 750), positiveSignals (string[]), riskFlags (string[])."
    )
    usr_prompt = (
        f"Company: {company_name}\n"
        f"GSTIN Check: {json.dumps(gstin_check)}\n"
        f"Baseline Deterministic Score: {json.dumps(base_metrics)}\n"
        f"Retrieved RAG Excerpts:\n{rag_context[:3500]}"
    )

    ai_json = None
    llm_provider = "Offline Deterministic Engine"

    if mode in ("auto", "api"):
        ai_json, llm_provider, _ = call_ai_router(usr_prompt, sys_prompt)
    if ai_json is None and mode in ("auto", "local"):
        ai_json, ollama_lbl = _call_local_ollama_json(sys_prompt, usr_prompt)
        if ai_json is not None:
            llm_provider = ollama_lbl

    if ai_json:
        trust_score = int(ai_json.get("trustScore") or base_metrics["trustScore"])
        cibil_score = int(ai_json.get("b2bCibilScore") or base_metrics["b2bCibilScore"])
        tier = str(ai_json.get("tier") or base_metrics["tier"])
        eligible = bool(cibil_score >= 750)
        summary = str(ai_json.get("financialSummary") or "Grounded financial intelligence synthesized from DuckDuckGo + Chroma RAG.")
        pos = list(dict.fromkeys(base_metrics["positiveSignals"] + list(ai_json.get("positiveSignals") or [])))
        risks = list(dict.fromkeys(base_metrics["riskFlags"] + list(ai_json.get("riskFlags") or [])))
    else:
        trust_score = base_metrics["trustScore"]
        cibil_score = base_metrics["b2bCibilScore"]
        tier = base_metrics["tier"]
        eligible = base_metrics["nbfcEligible"]
        summary = (
            f"Indexed {rag_index['chunks_indexed']} chunk(s) from {search_provider} for {company_name}. "
            f"Computed Trust Score {trust_score}/100 and B2B CIBIL {cibil_score}/900 (Tier {tier})."
        )
        pos = base_metrics["positiveSignals"]
        risks = base_metrics["riskFlags"]

    return {
        "companyName": company_name,
        "gstin": gstin,
        "gstinCheck": gstin_check,
        "trustScore": max(0, min(100, trust_score)),
        "b2bCibilScore": max(300, min(900, cibil_score)),
        "tier": tier,
        "nbfcEligible": eligible,
        "recommendedBridgeRatePct": 1.2 if eligible else 0.0,
        "financialSummary": summary,
        "positiveSignals": pos,
        "riskFlags": risks,
        "pipelineMeta": {
            "modeRequested": mode,
            "searchProvider": search_provider,
            "embeddingProvider": emb_provider,
            "vectorStore": rag_index["vector_store"],
            "chunksIndexed": rag_index["chunks_indexed"],
            "llmProvider": llm_provider,
        },
        "sources": retrieved_sources or [{"title": r["title"], "source": r["url"], "snippet": r["snippet"]} for r in ddg_results[:4]],
    }
