"""
Money Routing v0.8.8 — Lazy-Loaded DuckDuckGo + PDF Chroma RAG Service (`rag_service.py`)
=========================================================================================
Built on your class `rag_service.py` design:
  - Fast server startup: `Chroma`, `pypdf`, and embedding models load lazily on first use.
  - API-first embeddings (`models/text-embedding-004`) with automatic Local HuggingFace
    (`sentence-transformers/all-MiniLM-L6-v2`) fallback and separate Chroma collections
    so 768-dim and 384-dim vectors never collide.
  - SHA-256 deduplication in `./vector_db/company_rag_registry.json`.
  - Clean fallback to in-memory chunking & keyword ranking if optional LangChain/Chroma
    packages are not installed yet.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import threading
from typing import Any

from llm import get_embeddings

BASE_DIR = Path(__file__).resolve().parent
PERSIST_DIR = BASE_DIR / "vector_db"
REGISTRY_FILE = PERSIST_DIR / "company_rag_registry.json"

_LOCK = threading.Lock()
_VECTOR_STORES: dict[str, Any] = {}
_MEMORY_CORPUS: dict[str, list[dict[str, Any]]] = {}


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(text or "company").lower()).strip("_")[:48] or "company"


def _load_registry() -> dict[str, dict[str, Any]]:
    if not REGISTRY_FILE.exists():
        return {}
    try:
        data = json.loads(REGISTRY_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_registry(reg: dict[str, dict[str, Any]]) -> None:
    PERSIST_DIR.mkdir(parents=True, exist_ok=True)
    REGISTRY_FILE.write_text(json.dumps(reg, indent=2), encoding="utf-8")


def _split_text_simple(text: str, chunk_size: int = 550, overlap: int = 100) -> list[str]:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip()
    if not cleaned:
        return []
    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + chunk_size)
        chunks.append(cleaned[start:end].strip())
        if end >= len(cleaned):
            break
        start = max(0, end - overlap)
    return [c for c in chunks if c]


def _get_vector_store(embedding_mode: str = "auto") -> tuple[Any, str]:
    emb, provider_label, suffix = get_embeddings(mode=embedding_mode)
    if emb is None:
        return None, provider_label

    if suffix in _VECTOR_STORES:
        return _VECTOR_STORES[suffix], provider_label

    try:
        from langchain_chroma import Chroma

        PERSIST_DIR.mkdir(parents=True, exist_ok=True)
        store = Chroma(
            embedding_function=emb,
            persist_directory=str(PERSIST_DIR),
            collection_name=f"money_routing_intel_{suffix}",
        )
        _VECTOR_STORES[suffix] = store
        return store, provider_label
    except Exception:
        return None, "In-Memory Keyword Retriever (Chroma unavailable)"


def index_company_documents(
    company_name: str,
    gstin: str,
    snippets: list[dict[str, str]],
    pdf_text: str = "",
    embedding_mode: str = "auto",
) -> dict[str, Any]:
    """
    Indexes DuckDuckGo search snippets + optional PDF text into Chroma RAG
    (or in-memory fallback), deduplicated by SHA-256 hash per company.
    """
    cid = _slug(company_name)
    raw_docs: list[dict[str, Any]] = []
    for idx, s in enumerate(snippets, start=1):
        txt = f"{s.get('title', '')}. {s.get('snippet', '')}".strip()
        if txt:
            raw_docs.append({"source": s.get("url") or f"duckduckgo_result_{idx}", "title": s.get("title", "Web Result"), "text": txt})
    if pdf_text.strip():
        raw_docs.append({"source": "uploaded_financial_pdf", "title": "Uploaded Financial / GST Document", "text": pdf_text.strip()})

    combined_hash = hashlib.sha256(
        json.dumps({"cid": cid, "gstin": gstin, "docs": raw_docs}, sort_keys=True).encode("utf-8")
    ).hexdigest()

    chunk_records: list[dict[str, Any]] = []
    for doc in raw_docs:
        for part in _split_text_simple(doc["text"]):
            chunk_records.append({"text": part, "source": doc["source"], "title": doc["title"]})

    with _LOCK:
        _MEMORY_CORPUS[cid] = chunk_records
        store, emb_provider = _get_vector_store(embedding_mode=embedding_mode)
        reg = _load_registry()
        already_indexed = bool(reg.get(cid, {}).get("sha256") == combined_hash and store is not None)

        if store is not None and chunk_records and not already_indexed:
            try:
                from langchain_core.documents import Document

                lc_docs = [
                    Document(
                        page_content=rec["text"],
                        metadata={"company_id": cid, "company_name": company_name, "gstin": gstin, "source": rec["source"], "title": rec["title"]},
                    )
                    for rec in chunk_records
                ]
                ids = [f"{cid}_{combined_hash[:8]}_{i}" for i in range(len(lc_docs))]
                try:
                    store.delete(where={"company_id": cid})
                except Exception:
                    pass
                store.add_documents(lc_docs, ids=ids)
                reg[cid] = {
                    "company_id": cid,
                    "company_name": company_name,
                    "gstin": gstin,
                    "sha256": combined_hash,
                    "chunks": len(lc_docs),
                    "embedding_provider": emb_provider,
                    "indexed_at": datetime.now(timezone.utc).isoformat(),
                }
                _save_registry(reg)
            except Exception as exc:
                emb_provider = f"In-Memory Fallback ({str(exc)[:80]})"

    return {
        "company_id": cid,
        "chunks_indexed": len(chunk_records),
        "already_indexed": already_indexed,
        "embedding_provider": emb_provider,
        "vector_store": "Chroma (./vector_db)" if store is not None else "In-Memory Fallback",
    }


def retrieve_company_context(
    company_name: str,
    query: str,
    k: int = 4,
    embedding_mode: str = "auto",
) -> tuple[str, list[dict[str, Any]], str]:
    """Retrieves top-k relevant chunks for a company via Chroma MMR or keyword fallback."""
    cid = _slug(company_name)
    with _LOCK:
        store, emb_provider = _get_vector_store(embedding_mode=embedding_mode)
        if store is not None:
            try:
                docs = store.max_marginal_relevance_search(query, k=k, fetch_k=max(k * 2, 8), filter={"company_id": cid})
                if docs:
                    sources = [{"title": d.metadata.get("title", "Source"), "source": d.metadata.get("source", ""), "snippet": d.page_content} for d in docs]
                    ctx = "\n\n".join(f"[{i+1}] {s['title']} ({s['source']}):\n{s['snippet']}" for i, s in enumerate(sources))
                    return ctx, sources, emb_provider
            except Exception:
                pass

        # Clean in-memory fallback
        mem_docs = _MEMORY_CORPUS.get(cid, [])
        q_words = set(re.findall(r"[a-z0-9]{3,}", query.lower()))
        scored = []
        for d in mem_docs:
            words = set(re.findall(r"[a-z0-9]{3,}", d["text"].lower()))
            scored.append((len(q_words & words), d))
        scored.sort(key=lambda x: x[0], reverse=True)
        top = [d for _, d in scored[:k]]
        sources = [{"title": d["title"], "source": d["source"], "snippet": d["text"]} for d in top]
        ctx = "\n\n".join(f"[{i+1}] {s['title']} ({s['source']}):\n{s['snippet']}" for i, s in enumerate(sources))
        return ctx, sources, emb_provider
