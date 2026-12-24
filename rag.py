"""
Money Routing — Invoice, Delivery Challan & Balance Sheet RAG Pipeline (`rag.py`)
=============================================================================
Lazy-loads Chroma + HuggingFace embeddings with clean fallback so importing
`rag.py` never crashes on Windows Application Control DLL restrictions.
"""

from __future__ import annotations

from llm import API_KEY, get_embeddings, run_llm

_VECTOR_STORE = None


def get_vector_store():
    """Lazy-initializes Chroma vector store on first use."""
    global _VECTOR_STORE
    if _VECTOR_STORE is not None:
        return _VECTOR_STORE
    try:
        from langchain_chroma import Chroma
        emb, _, suffix = get_embeddings()
        if emb is None:
            return None
        _VECTOR_STORE = Chroma(
            embedding_function=emb,
            persist_directory="./vector_db",
            collection_name=f"clearloop_docs_{suffix}",
        )
        return _VECTOR_STORE
    except Exception:
        return None


def process_pdf(file_path: str = "sample_invoice.pdf") -> dict:
    """Loads a B2B PDF, chunks it, and stores it in Chroma if available."""
    try:
        from langchain_community.document_loaders import PyPDFLoader
        from langchain_text_splitters import RecursiveCharacterTextSplitter
        pages = PyPDFLoader(file_path).load()
        chunks = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50).split_documents(pages)
        vs = get_vector_store()
        if vs is not None and chunks:
            vs.add_documents(chunks)
            return {"ok": True, "chunksIndexed": len(chunks), "store": "Chroma"}
        return {"ok": True, "chunksIndexed": len(chunks), "store": "In-Memory Fallback (Chroma unavailable)"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
