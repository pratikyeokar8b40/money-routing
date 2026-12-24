"""Money Routing v1.0.2 — Live Local HTTP + Persistent DB + 3-Tier AI Verification Server."""

from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend"))

from ai_engine import (  # noqa: E402
    get_ai_status,
    optimize_profits_with_ai,
    underwrite_company_with_ai,
    validate_gstin,
    verify_invoice_with_ai,
    chat_with_copilot_ai,
    set_runtime_keys,
    test_api_keys_live,
)
from db import create_store  # noqa: E402
from netting_service import preview_netting  # noqa: E402
from company_intel import run_company_intel_pipeline  # noqa: E402


def make_handler(store: Any):
    class ClearLoopHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            if os.environ.get("CLEARLOOP_QUIET") == "1":
                return
            super().log_message(format, *args)

        def _send_json(self, status: int, payload: dict) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8"))

        def do_GET(self) -> None:
            if self.path == "/api/health":
                version = (ROOT_DIR / "VERSION").read_text(encoding="utf-8").strip()
                backend_name = store.__class__.__name__.replace("Store", "").lower()
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "service": "Money Routing",
                        "version": version,
                        "backend": backend_name,
                        "ai": get_ai_status(),
                    },
                )
                return

            if self.path == "/api/ai/status":
                self._send_json(200, get_ai_status())
                return

            if self.path == "/api/ai/test":
                self._send_json(200, test_api_keys_live())
                return

            if self.path in ("/test", "/test/"):
                self.path = "/index.html"
                super().do_GET()
                return

            if self.path == "/api/state":
                try:
                    self._send_json(200, store.get_state())
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            super().do_GET()

        def do_PUT(self) -> None:
            if self.path == "/api/state":
                try:
                    data = self._read_json()
                    store.replace_state(data)
                    self._send_json(200, {"ok": True})
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return
            self._send_json(404, {"error": "Endpoint not found"})

        def do_POST(self) -> None:
            if self.path == "/api/reset":
                try:
                    state = store.reset_demo()
                    self._send_json(200, state)
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if self.path == "/api/netting/preview":
                try:
                    data = self._read_json()
                    result = preview_netting(data.get("companies", []), data.get("invoices", []))
                    self._send_json(200, result)
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/validate-gstin":
                try:
                    data = self._read_json()
                    self._send_json(200, validate_gstin(data.get("gstin", "")))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/verify-invoice":
                try:
                    data = self._read_json()
                    self._send_json(200, verify_invoice_with_ai(data))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/underwrite":
                try:
                    data = self._read_json()
                    self._send_json(200, underwrite_company_with_ai(data))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/keys":
                try:
                    data = self._read_json()
                    self._send_json(200, set_runtime_keys(data))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/test":
                try:
                    self._send_json(200, test_api_keys_live())
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if self.path == "/api/ai/company-intel":
                try:
                    data = self._read_json()
                    res_ci = run_company_intel_pipeline(data)
                    code = int(res_ci.pop("httpStatus", 200)) if isinstance(res_ci, dict) else 200
                    self._send_json(code, res_ci)
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/chat":
                try:
                    data = self._read_json()
                    self._send_json(200, chat_with_copilot_ai(data))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            if self.path == "/api/ai/optimize":
                try:
                    data = self._read_json()
                    self._send_json(200, optimize_profits_with_ai(data))
                except Exception as exc:
                    self._send_json(400, {"error": str(exc)})
                return

            self._send_json(404, {"error": "Endpoint not found"})

    return ClearLoopHandler


def create_server(host: str = "0.0.0.0", port: int = 8000, store: Any = None) -> ThreadingHTTPServer:
    active_store = store or create_store()
    return ThreadingHTTPServer((host, port), make_handler(active_store))


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    srv = create_server("0.0.0.0", port)
    print(f"Money Routing v1.0.2 running at http://localhost:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Money Routing server.")
