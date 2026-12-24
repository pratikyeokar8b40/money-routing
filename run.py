#!/usr/bin/env python3
"""Money Routing v1.0.1 — One-Click Local Live Demo Launcher.

Usage:
    python3 run.py              # Init DB, start live server, auto-open browser
    python3 run.py --port 8080  # Custom port
    python3 run.py --no-browser # Start without opening browser tab
    python3 run.py --reset      # Reset local SQLite DB to seed demo data & start
    python3 run.py --test       # Run full unit test suite and exit
"""

from __future__ import annotations

import argparse
import os
import socket
import sys
import threading
import time
import unittest
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT_DIR / "backend"))

from ai_engine import get_ai_status  # noqa: E402
from db import create_store, load_dotenv  # noqa: E402
from server import create_server  # noqa: E402


def get_lan_ip() -> str:
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except Exception:
        return "127.0.0.1"


def find_open_port(preferred: int) -> int:
    for p in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return preferred


def run_tests() -> int:
    loader = unittest.TestLoader()
    suite = loader.discover(str(ROOT_DIR / "tests"))
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    return 0 if result.wasSuccessful() else 1


def main() -> None:
    load_dotenv(ROOT_DIR / ".env.local")
    load_dotenv(ROOT_DIR / ".env")
    parser = argparse.ArgumentParser(description="Money Routing v1.0.1 One-Click Live Demo Runner")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")), help="Preferred port (default: 8000)")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the web browser")
    parser.add_argument("--reset", action="store_true", help="Reset database to initial 10-company demo pool before launch")
    parser.add_argument("--test", action="store_true", help="Run automated unit tests and exit")
    args = parser.parse_args()

    if args.test:
        sys.exit(run_tests())

    store = create_store()
    if args.reset:
        store.reset_demo()

    version = (ROOT_DIR / "VERSION").read_text(encoding="utf-8").strip()
    if store.__class__.__name__ == "SupabaseStore":
        backend_label = "Cloud Supabase (PostgreSQL)"
    else:
        try:
            rel_db = store.db_path.resolve().relative_to(ROOT_DIR.resolve())
        except ValueError:
            rel_db = store.db_path
        backend_label = f"Local SQLite ({rel_db})"
    port = find_open_port(args.port)
    lan_ip = get_lan_ip()
    local_url = f"http://localhost:{port}"
    lan_url = f"http://{lan_ip}:{port}"

    server = create_server("0.0.0.0", port, store=store)

    print("\n" + "=" * 64)
    print(f"  Money Routing v{version} — B2B Multilateral Clearinghouse (LIVE)")
    print("=" * 64)
    print(f"  Local URL   : {local_url}")
    print(f"  Network URL : {lan_url}  (share on hackathon Wi-Fi)")
    ai_tier = get_ai_status().get("activeTier", "Offline Deterministic Engine")
    print(f"  Database    : {backend_label}")
    print(f"  AI Engine   : {ai_tier}")
    print(f"  Health API  : {local_url}/api/health")
    print("=" * 64)
    print("  Press Ctrl + C to stop the live demo server.\n")

    if not args.no_browser:
        def _open():
            time.sleep(0.5)
            webbrowser.open(local_url)
        threading.Thread(target=_open, daemon=True).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nMoney Routing server stopped cleanly.")
        server.server_close()


if __name__ == "__main__":
    main()
