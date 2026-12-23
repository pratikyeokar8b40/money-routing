"""ClearLoop v0.1.0 — Zero-Dependency Local HTTP & API Server.

Usage:
    python3 backend/server.py
    Open http://localhost:8000
"""

from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend"))

from netting_service import preview_netting  # noqa: E402


class ClearLoopHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/api/health":
            version = (ROOT_DIR / "VERSION").read_text(encoding="utf-8").strip()
            self._send_json(200, {"status": "ok", "service": "ClearLoop", "version": version})
            return
        super().do_GET()

    def do_POST(self) -> None:
        if self.path == "/api/netting/preview":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                data = json.loads(raw.decode("utf-8"))
                result = preview_netting(data.get("companies", []), data.get("invoices", []))
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return
        self._send_json(404, {"error": "Endpoint not found"})


def main() -> None:
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), ClearLoopHandler)
    print(f"ClearLoop v0.1.0 running at http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down ClearLoop server.")


if __name__ == "__main__":
    main()
