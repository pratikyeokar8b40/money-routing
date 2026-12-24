"""
Money Routing v0.8.8 — Dual-Mode LLM & Embedding Factory (`llm.py`)
===================================================================
Priority order (API Keys First, Local Ollama / HuggingFace Fallback):
  LLM:
    1. Google Gemini (`GEMINI_API_KEY`) via `langchain_google_genai`
    2. Groq LPU (`GROQ_API_KEY`) via `langchain_groq`
    3. OpenRouter (`OPENROUTER_API_KEY`) via `langchain_openai`
    4. Local Ollama (`qwen3:0.6b` or `OLLAMA_MODEL`) via `langchain_ollama`

  Embeddings:
    1. Google Gemini API Embeddings (`models/text-embedding-004`, 768-dim) when `GEMINI_API_KEY` is set
    2. Local HuggingFace (`sentence-transformers/all-MiniLM-L6-v2`, 384-dim, offline)

Override via `.env.local`:
  LLM_MODE=auto | api | local
  EMBEDDING_MODE=auto | api | local
  OLLAMA_MODEL=qwen3:0.6b
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any


def _load_env_local() -> None:
    """Loads `.env.local` or `.env` from the project root if present."""
    for fname in (".env.local", ".env"):
        p = Path(fname)
        if not p.exists():
            continue
        for raw in p.read_text(encoding="utf-8-sig").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


_load_env_local()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()

API_KEY = (
    os.getenv("CLEARLOOP_API_KEY", "").strip()
    or GEMINI_API_KEY
    or GROQ_API_KEY
    or OPENROUTER_API_KEY
    or "INSERT_YOUR_API_KEY_HERE"
)

VERIFICATION_API_KEY = os.getenv("VERIFICATION_API_KEY", "").strip() or API_KEY
NETTING_API_KEY = os.getenv("NETTING_API_KEY", "").strip() or API_KEY
UNDERWRITING_API_KEY = os.getenv("UNDERWRITING_API_KEY", "").strip() or API_KEY
SUBROGATION_API_KEY = os.getenv("SUBROGATION_API_KEY", "").strip() or API_KEY
COPILOT_API_KEY = os.getenv("COPILOT_API_KEY", "").strip() or API_KEY

DEFAULT_LLM_MODE = os.getenv("LLM_MODE", "auto").strip().lower()
DEFAULT_EMBEDDING_MODE = os.getenv("EMBEDDING_MODE", "auto").strip().lower()
DEFAULT_OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3:0.6b").strip()


def get_llm(mode: str | None = None, temperature: float = 0.2) -> tuple[Any, str]:
    """
    Returns `(llm_instance, provider_label)`.
    `mode="auto"` tries API keys first (Gemini -> Groq -> OpenRouter), then Local Ollama.
    `mode="api"` tries API keys only.
    `mode="local"` uses Local Ollama (`ChatOllama`) directly.
    """
    active_mode = (mode or DEFAULT_LLM_MODE or "auto").lower()

    gemini_key = os.getenv("GEMINI_API_KEY", "").strip() or GEMINI_API_KEY
    groq_key = os.getenv("GROQ_API_KEY", "").strip() or GROQ_API_KEY
    or_key = os.getenv("OPENROUTER_API_KEY", "").strip() or OPENROUTER_API_KEY

    if active_mode in ("auto", "api"):
        if gemini_key:
            try:
                from langchain_google_genai import ChatGoogleGenerativeAI
                return ChatGoogleGenerativeAI(model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"), google_api_key=gemini_key, temperature=temperature), "API: Google Gemini (gemini-3.5-flash-lite)"
            except Exception:
                pass
        if groq_key:
            try:
                from langchain_groq import ChatGroq
                return ChatGroq(model=os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b"), api_key=groq_key, temperature=temperature), "API: Groq LPU (qwen/qwen3.8-27b)"
            except Exception:
                pass
        if or_key:
            try:
                from langchain_openai import ChatOpenAI
                return ChatOpenAI(
                    model=os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-super-vl:free"),
                    api_key=or_key,
                    base_url="https://openrouter.ai/api/v1",
                    temperature=temperature,
                ), "API: OpenRouter"
            except Exception:
                pass

    if active_mode in ("auto", "local"):
        try:
            from langchain_ollama import ChatOllama
            return ChatOllama(model=DEFAULT_OLLAMA_MODEL, temperature=temperature), f"Local Ollama ({DEFAULT_OLLAMA_MODEL})"
        except Exception:
            pass

    return API_KEY, "Offline Deterministic Engine"


def get_embeddings(mode: str | None = None) -> tuple[Any, str, str]:
    """
    Returns `(embeddings_instance, provider_label, collection_suffix)`.
    Separate Chroma collection suffixes prevent 768-dim API vectors from colliding
    with 384-dim local HuggingFace vectors.
    """
    active_mode = (mode or DEFAULT_EMBEDDING_MODE or "auto").lower()

    gemini_key = os.getenv("GEMINI_API_KEY", "").strip() or GEMINI_API_KEY
    if active_mode in ("auto", "api") and gemini_key:
        try:
            from langchain_google_genai import GoogleGenerativeAIEmbeddings
            return (
                GoogleGenerativeAIEmbeddings(model="models/text-embedding-004", google_api_key=gemini_key),
                "API: Gemini Embeddings (text-embedding-004)",
                "gemini_768",
            )
        except Exception:
            pass

    if active_mode in ("auto", "local"):
        try:
            from langchain_huggingface import HuggingFaceEmbeddings
            return (
                HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2"),
                "Local HuggingFace (all-MiniLM-L6-v2)",
                "hf_384",
            )
        except Exception:
            pass

    return None, "In-Memory Keyword Retriever (install langchain-chroma + sentence-transformers for vector RAG)", "memory"


run_llm, ACTIVE_LLM_PROVIDER = get_llm()
