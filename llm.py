"""
Money Routing — LLM & API Key Configuration (`llm.py`)
==================================================
Paste the API key you get from your provider site into `API_KEY` below
(or set `CLEARLOOP_API_KEY` / `GEMINI_API_KEY` in `.env.local`).

Every Agent and Tool in `agent.py` and `shared_tools.py` accepts `model=API_KEY`
(or `run_llm` once your provider SDK is configured).
"""

import os
from pathlib import Path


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

# ==============================================================================
# PASTE YOUR PROVIDER API KEY HERE (OR IN .env.local AS CLEARLOOP_API_KEY)
# ==============================================================================
API_KEY = os.getenv("CLEARLOOP_API_KEY") or os.getenv("GEMINI_API_KEY") or "INSERT_YOUR_API_KEY_HERE"

# Per-agent API key slots (default to API_KEY; replace individually if needed)
VERIFICATION_API_KEY = os.getenv("VERIFICATION_API_KEY") or API_KEY
NETTING_API_KEY = os.getenv("NETTING_API_KEY") or API_KEY
UNDERWRITING_API_KEY = os.getenv("UNDERWRITING_API_KEY") or API_KEY
SUBROGATION_API_KEY = os.getenv("SUBROGATION_API_KEY") or API_KEY
COPILOT_API_KEY = os.getenv("COPILOT_API_KEY") or API_KEY

# Optional: LangChain LLM instance (uncomment the provider you use with API_KEY)
try:
    # Option A: OpenAI-compatible / Gemini / Groq / OpenRouter via langchain_openai
    # from langchain_openai import ChatOpenAI
    # run_llm = ChatOpenAI(model=API_KEY, api_key=API_KEY, temperature=0.2)

    # Option B: Local Ollama fallback (same pattern as your workshop session)
    from langchain_ollama import ChatOllama

    run_llm = ChatOllama(
        model=API_KEY,  # Replace with local model name (e.g. "qwen3:0.6b") if using Ollama
        temperature=0.2,
    )
except Exception:
    # Safe fallback so the file imports cleanly even before LangChain packages are installed
    run_llm = API_KEY
