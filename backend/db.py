"""ClearLoop v0.3.0 — Persistent Database Layer (Local SQLite + Cloud Supabase).

Zero third-party dependencies: uses Python's built-in `sqlite3` for local
persistence (`data/clearloop.db`) and `urllib.request` for Supabase PostgREST
when `DB_BACKEND=supabase` is configured in `.env`.
"""

from __future__ import annotations

import json
import os
import sqlite3
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SQLITE_PATH = ROOT_DIR / "data" / "clearloop.db"

SEED_COMPANIES: list[dict[str, Any]] = [
    {"id": "AIRTEL", "name": "Bharti Airtel Ltd", "shortName": "Airtel", "gstin": "07AAACB2894G1Z1", "sector": "Telecom", "city": "New Delhi", "contactEmail": "treasury@airtel.in", "registeredAt": "2026-12-18T09:00:00Z"},
    {"id": "ULTRATECH", "name": "UltraTech Cement Ltd", "shortName": "UltraTech", "gstin": "27AAACU1234F1Z5", "sector": "Building Materials", "city": "Mumbai", "contactEmail": "ap-ar@ultratechcement.com", "registeredAt": "2026-12-18T09:15:00Z"},
    {"id": "LNT", "name": "Larsen & Toubro Ltd", "shortName": "L&T", "gstin": "27AAACL0140P1Z8", "sector": "Engineering & Infra", "city": "Mumbai", "contactEmail": "finance@larsentoubro.com", "registeredAt": "2026-12-18T09:30:00Z"},
    {"id": "TATASTEEL", "name": "Tata Steel Ltd", "shortName": "Tata Steel", "gstin": "20AAACT2727Q1ZW", "sector": "Metals & Mining", "city": "Jamshedpur", "contactEmail": "treasury@tatasteel.com", "registeredAt": "2026-12-18T10:00:00Z"},
    {"id": "JIO", "name": "Reliance Jio Infocomm", "shortName": "Reliance Jio", "gstin": "27AABCR1718E1Z2", "sector": "Telecom", "city": "Navi Mumbai", "contactEmail": "settlements@jio.com", "registeredAt": "2026-12-18T10:20:00Z"},
    {"id": "MAHLOG", "name": "Mahindra Logistics Ltd", "shortName": "Mahindra Log.", "gstin": "27AAECM2997H1Z6", "sector": "Logistics", "city": "Mumbai", "contactEmail": "billing@mahindralogistics.com", "registeredAt": "2026-12-18T10:45:00Z"},
    {"id": "INFYBPM", "name": "Infosys BPM Ltd", "shortName": "Infosys BPM", "gstin": "29AAACI4798B1Z4", "sector": "IT & Enterprise", "city": "Bengaluru", "contactEmail": "ar-desk@infosys.com", "registeredAt": "2026-12-18T11:00:00Z"},
    {"id": "ASIANPNT", "name": "Asian Paints Ltd", "shortName": "Asian Paints", "gstin": "27AAACA3622K1Z1", "sector": "Manufacturing", "city": "Mumbai", "contactEmail": "credit-control@asianpaints.com", "registeredAt": "2026-12-18T11:30:00Z"},
    {"id": "BHARATFRG", "name": "Bharat Forge Ltd", "shortName": "Bharat Forge", "gstin": "27AAACB1234M1Z9", "sector": "Manufacturing", "city": "Pune", "contactEmail": "treasury@bharatforge.com", "registeredAt": "2026-12-18T12:00:00Z"},
    {"id": "SIEMENS", "name": "Siemens India Ltd", "shortName": "Siemens", "gstin": "27AAACS0764L1Z3", "sector": "Engineering & Infra", "city": "Mumbai", "contactEmail": "finance.in@siemens.com", "registeredAt": "2026-12-18T12:30:00Z"},
]

SEED_INVOICES: list[dict[str, Any]] = [
    {"id": "INV-1001", "invoiceNumber": "INV/2026/AT-LN-01", "taxNumber": "07AAACB2894G1Z1", "fromId": "AIRTEL", "toId": "LNT", "originalAmount": 48.0, "remainingAmount": 48.0, "dueDate": "2027-01-12", "description": "5G Tower Civil Works & Site Readiness", "status": "OPEN", "filedBy": "AIRTEL", "createdAt": "2026-12-19T09:10:00Z"},
    {"id": "INV-1002", "invoiceNumber": "INV/2026/LN-UT-04", "taxNumber": "27AAACL0140P1Z8", "fromId": "LNT", "toId": "ULTRATECH", "originalAmount": 62.0, "remainingAmount": 62.0, "dueDate": "2027-01-18", "description": "Bulk OPC 53 Grade Cement Supply", "status": "OPEN", "filedBy": "ULTRATECH", "createdAt": "2026-12-19T10:05:00Z"},
    {"id": "INV-1003", "invoiceNumber": "INV/2026/UT-AT-09", "taxNumber": "27AAACU1234F1Z5", "fromId": "ULTRATECH", "toId": "AIRTEL", "originalAmount": 35.0, "remainingAmount": 35.0, "dueDate": "2027-01-10", "description": "Enterprise MPLS, Plant IoT & Cloud Links", "status": "OPEN", "filedBy": "AIRTEL", "createdAt": "2026-12-19T11:20:00Z"},
    {"id": "INV-1004", "invoiceNumber": "INV/2026/TS-ML-12", "taxNumber": "20AAACT2727Q1ZW", "fromId": "TATASTEEL", "toId": "MAHLOG", "originalAmount": 54.0, "remainingAmount": 54.0, "dueDate": "2027-01-22", "description": "Outbound Coil Freight & Fleet Handling", "status": "OPEN", "filedBy": "TATASTEEL", "createdAt": "2026-12-19T12:00:00Z"},
    {"id": "INV-1005", "invoiceNumber": "INV/2026/ML-JO-03", "taxNumber": "27AAECM2997H1Z6", "fromId": "MAHLOG", "toId": "JIO", "originalAmount": 38.0, "remainingAmount": 38.0, "dueDate": "2027-01-19", "description": "Fleet GPS Telemetry & Warehouse 5G", "status": "OPEN", "filedBy": "MAHLOG", "createdAt": "2026-12-19T13:15:00Z"},
    {"id": "INV-1006", "invoiceNumber": "INV/2026/JO-SM-08", "taxNumber": "27AABCR1718E1Z2", "fromId": "JIO", "toId": "SIEMENS", "originalAmount": 46.0, "remainingAmount": 46.0, "dueDate": "2027-01-25", "description": "Data Center HV Switchgear & Cooling Controls", "status": "OPEN", "filedBy": "JIO", "createdAt": "2026-12-19T14:40:00Z"},
    {"id": "INV-1007", "invoiceNumber": "INV/2026/SM-TS-11", "taxNumber": "27AAACS0764L1Z3", "fromId": "SIEMENS", "toId": "TATASTEEL", "originalAmount": 32.0, "remainingAmount": 32.0, "dueDate": "2027-01-14", "description": "Cold-Rolled Electrical Steel Sheets", "status": "OPEN", "filedBy": "SIEMENS", "createdAt": "2026-12-19T15:10:00Z"},
    {"id": "INV-1008", "invoiceNumber": "INV/2026/UT-ML-15", "taxNumber": "27AAACU1234F1Z5", "fromId": "ULTRATECH", "toId": "MAHLOG", "originalAmount": 45.0, "remainingAmount": 45.0, "dueDate": "2027-01-28", "description": "Clinker & Bagged Cement Regional Haulage", "status": "OPEN", "filedBy": "ULTRATECH", "createdAt": "2026-12-20T09:00:00Z"},
    {"id": "INV-1009", "invoiceNumber": "INV/2026/ML-BF-07", "taxNumber": "27AAECM2997H1Z6", "fromId": "MAHLOG", "toId": "BHARATFRG", "originalAmount": 36.0, "remainingAmount": 36.0, "dueDate": "2027-01-21", "description": "Heavy Commercial Vehicle Forged Axles", "status": "OPEN", "filedBy": "BHARATFRG", "createdAt": "2026-12-20T10:30:00Z"},
    {"id": "INV-1010", "invoiceNumber": "INV/2026/BF-AP-02", "taxNumber": "27AAACB1234M1Z9", "fromId": "BHARATFRG", "toId": "ASIANPNT", "originalAmount": 28.0, "remainingAmount": 28.0, "dueDate": "2027-01-16", "description": "Anti-Corrosion Industrial Protective Coatings", "status": "OPEN", "filedBy": "BHARATFRG", "createdAt": "2026-12-20T11:45:00Z"},
    {"id": "INV-1011", "invoiceNumber": "INV/2026/AP-UT-06", "taxNumber": "27AAACA3622K1Z1", "fromId": "ASIANPNT", "toId": "ULTRATECH", "originalAmount": 30.0, "remainingAmount": 30.0, "dueDate": "2027-01-17", "description": "White Cement Base for Wall Putty Line", "status": "OPEN", "filedBy": "ASIANPNT", "createdAt": "2026-12-20T12:20:00Z"},
    {"id": "INV-1012", "invoiceNumber": "INV/2026/IB-AT-19", "taxNumber": "29AAACI4798B1Z4", "fromId": "INFYBPM", "toId": "AIRTEL", "originalAmount": 25.0, "remainingAmount": 25.0, "dueDate": "2027-01-11", "description": "Dedicated Campus Fiber & SIP Trunking", "status": "OPEN", "filedBy": "INFYBPM", "createdAt": "2026-12-20T14:00:00Z"},
    {"id": "INV-1013", "invoiceNumber": "INV/2026/AT-SM-21", "taxNumber": "07AAACB2894G1Z1", "fromId": "AIRTEL", "toId": "SIEMENS", "originalAmount": 22.0, "remainingAmount": 22.0, "dueDate": "2027-01-20", "description": "Core Switch Room Power Automation", "status": "OPEN", "filedBy": "AIRTEL", "createdAt": "2026-12-20T15:10:00Z"},
    {"id": "INV-1014", "invoiceNumber": "INV/2026/SM-IB-05", "taxNumber": "27AAACS0764L1Z3", "fromId": "SIEMENS", "toId": "INFYBPM", "originalAmount": 30.0, "remainingAmount": 30.0, "dueDate": "2027-01-24", "description": "SAP S/4HANA Finance Operations Managed Services", "status": "OPEN", "filedBy": "INFYBPM", "createdAt": "2026-12-20T16:00:00Z"},
    {"id": "INV-1015", "invoiceNumber": "INV/2026/LN-TS-33", "taxNumber": "27AAACL0140P1Z8", "fromId": "LNT", "toId": "TATASTEEL", "originalAmount": 80.0, "remainingAmount": 80.0, "dueDate": "2027-02-05", "description": "Structural Steel Girders for Metro Viaduct", "status": "OPEN", "filedBy": "LNT", "createdAt": "2026-12-21T09:30:00Z"},
    {"id": "INV-1016", "invoiceNumber": "INV/2026/AP-IB-14", "taxNumber": "27AAACA3622K1Z1", "fromId": "ASIANPNT", "toId": "INFYBPM", "originalAmount": 18.0, "remainingAmount": 18.0, "dueDate": "2027-02-01", "description": "Dealer Billing & GST Reconciliation Ops", "status": "OPEN", "filedBy": "ASIANPNT", "createdAt": "2026-12-21T11:00:00Z"},
]


def load_dotenv(env_path: Path | None = None) -> None:
    """Minimal .env loader (no python-dotenv dependency required)."""
    path = env_path or (ROOT_DIR / ".env")
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


class SQLiteStore:
    """Persistent local SQLite store for ClearLoop state."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.db_path = Path(db_path or os.environ.get("SQLITE_PATH") or DEFAULT_SQLITE_PATH)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()
        self._seed_if_empty()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS companies (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    short_name TEXT NOT NULL,
                    gstin TEXT NOT NULL,
                    sector TEXT NOT NULL,
                    city TEXT NOT NULL,
                    contact_email TEXT NOT NULL,
                    registered_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS invoices (
                    id TEXT PRIMARY KEY,
                    invoice_number TEXT NOT NULL,
                    tax_number TEXT NOT NULL,
                    from_id TEXT NOT NULL,
                    to_id TEXT NOT NULL,
                    original_amount REAL NOT NULL,
                    remaining_amount REAL NOT NULL,
                    due_date TEXT,
                    description TEXT,
                    status TEXT NOT NULL,
                    filed_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS proposals (
                    id TEXT PRIMARY KEY,
                    cycle_nodes TEXT NOT NULL,
                    hop_count INTEGER NOT NULL,
                    min_edge REAL NOT NULL,
                    gross_cleared REAL NOT NULL,
                    approvals TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS settlements (
                    id TEXT PRIMARY KEY,
                    proposal_id TEXT,
                    cycle_nodes TEXT NOT NULL,
                    hop_count INTEGER NOT NULL,
                    cleared_per_edge REAL NOT NULL,
                    gross_debt_cleared REAL NOT NULL,
                    affected_invoices TEXT NOT NULL,
                    invariance_verified INTEGER NOT NULL,
                    timestamp TEXT NOT NULL
                );
                """
            )

    def _seed_if_empty(self) -> None:
        with self._connect() as conn:
            count = conn.execute("SELECT COUNT(*) FROM companies").fetchone()[0]
            if count == 0:
                self.replace_state(
                    {
                        "version": "0.3.0",
                        "companies": SEED_COMPANIES,
                        "invoices": SEED_INVOICES,
                        "proposals": [],
                        "settlements": [],
                    }
                )

    def get_state(self) -> dict[str, Any]:
        with self._connect() as conn:
            companies = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "shortName": r["short_name"],
                    "gstin": r["gstin"],
                    "sector": r["sector"],
                    "city": r["city"],
                    "contactEmail": r["contact_email"],
                    "registeredAt": r["registered_at"],
                }
                for r in conn.execute("SELECT * FROM companies ORDER BY rowid ASC")
            ]
            invoices = [
                {
                    "id": r["id"],
                    "invoiceNumber": r["invoice_number"],
                    "taxNumber": r["tax_number"],
                    "fromId": r["from_id"],
                    "toId": r["to_id"],
                    "originalAmount": r["original_amount"],
                    "remainingAmount": r["remaining_amount"],
                    "dueDate": r["due_date"],
                    "description": r["description"],
                    "status": r["status"],
                    "filedBy": r["filed_by"],
                    "createdAt": r["created_at"],
                }
                for r in conn.execute("SELECT * FROM invoices ORDER BY rowid ASC")
            ]
            proposals = [
                {
                    "id": r["id"],
                    "cycleNodes": json.loads(r["cycle_nodes"]),
                    "hopCount": r["hop_count"],
                    "minEdge": r["min_edge"],
                    "grossCleared": r["gross_cleared"],
                    "approvals": json.loads(r["approvals"]),
                    "status": r["status"],
                    "createdAt": r["created_at"],
                }
                for r in conn.execute("SELECT * FROM proposals ORDER BY rowid ASC")
            ]
            settlements = [
                {
                    "id": r["id"],
                    "proposalId": r["proposal_id"],
                    "cycleNodes": json.loads(r["cycle_nodes"]),
                    "hopCount": r["hop_count"],
                    "clearedPerEdge": r["cleared_per_edge"],
                    "grossDebtCleared": r["gross_debt_cleared"],
                    "affectedInvoices": json.loads(r["affected_invoices"]),
                    "invarianceVerified": bool(r["invariance_verified"]),
                    "timestamp": r["timestamp"],
                }
                for r in conn.execute("SELECT * FROM settlements ORDER BY rowid ASC")
            ]
        return {
            "version": "0.3.0",
            "backend": "sqlite",
            "companies": companies,
            "invoices": invoices,
            "proposals": proposals,
            "settlements": settlements,
        }

    def replace_state(self, state: dict[str, Any]) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM settlements")
            conn.execute("DELETE FROM proposals")
            conn.execute("DELETE FROM invoices")
            conn.execute("DELETE FROM companies")

            conn.executemany(
                """
                INSERT INTO companies (id, name, short_name, gstin, sector, city, contact_email, registered_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        c["id"], c["name"], c["shortName"], c["gstin"],
                        c.get("sector", ""), c.get("city", ""),
                        c.get("contactEmail", ""), c.get("registeredAt", "")
                    )
                    for c in state.get("companies", [])
                ],
            )
            conn.executemany(
                """
                INSERT INTO invoices (id, invoice_number, tax_number, from_id, to_id, original_amount, remaining_amount, due_date, description, status, filed_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        i["id"], i["invoiceNumber"], i.get("taxNumber", ""),
                        i["fromId"], i["toId"], float(i["originalAmount"]),
                        float(i["remainingAmount"]), i.get("dueDate", ""),
                        i.get("description", ""), i.get("status", "OPEN"),
                        i.get("filedBy", ""), i.get("createdAt", "")
                    )
                    for i in state.get("invoices", [])
                ],
            )
            conn.executemany(
                """
                INSERT INTO proposals (id, cycle_nodes, hop_count, min_edge, gross_cleared, approvals, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        p["id"], json.dumps(p["cycleNodes"]), int(p["hopCount"]),
                        float(p["minEdge"]), float(p["grossCleared"]),
                        json.dumps(p.get("approvals", {})), p.get("status", "PENDING"),
                        p.get("createdAt", "")
                    )
                    for p in state.get("proposals", [])
                ],
            )
            conn.executemany(
                """
                INSERT INTO settlements (id, proposal_id, cycle_nodes, hop_count, cleared_per_edge, gross_debt_cleared, affected_invoices, invariance_verified, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        s["id"], s.get("proposalId"), json.dumps(s["cycleNodes"]),
                        int(s["hopCount"]), float(s["clearedPerEdge"]),
                        float(s["grossDebtCleared"]), json.dumps(s.get("affectedInvoices", [])),
                        1 if s.get("invarianceVerified", True) else 0,
                        s.get("timestamp", "")
                    )
                    for s in state.get("settlements", [])
                ],
            )

    def reset_demo(self) -> dict[str, Any]:
        self.replace_state(
            {
                "version": "0.3.0",
                "companies": SEED_COMPANIES,
                "invoices": SEED_INVOICES,
                "proposals": [],
                "settlements": [],
            }
        )
        return self.get_state()


class SupabaseStore:
    """Zero-dependency PostgREST client for Cloud Supabase."""

    def __init__(self, url: str, anon_key: str) -> None:
        self.base_url = url.rstrip("/") + "/rest/v1"
        self.anon_key = anon_key

    def _request(self, method: str, path: str, payload: Any = None, prefer: str | None = None) -> Any:
        headers = {
            "apikey": self.anon_key,
            "Authorization": f"Bearer {self.anon_key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = urllib.request.Request(f"{self.base_url}/{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8").strip()
            return json.loads(raw) if raw else []

    def get_state(self) -> dict[str, Any]:
        companies_raw = self._request("GET", "companies?select=*&order=registered_at.asc")
        if not companies_raw:
            return self.reset_demo()
        invoices_raw = self._request("GET", "invoices?select=*&order=created_at.desc")
        proposals_raw = self._request("GET", "proposals?select=*&order=created_at.desc")
        settlements_raw = self._request("GET", "settlements?select=*&order=timestamp.desc")

        return {
            "version": "0.3.0",
            "backend": "supabase",
            "companies": [
                {
                    "id": r["id"], "name": r["name"], "shortName": r["short_name"],
                    "gstin": r["gstin"], "sector": r["sector"], "city": r["city"],
                    "contactEmail": r["contact_email"], "registeredAt": r["registered_at"]
                }
                for r in companies_raw
            ],
            "invoices": [
                {
                    "id": r["id"], "invoiceNumber": r["invoice_number"], "taxNumber": r["tax_number"],
                    "fromId": r["from_id"], "toId": r["to_id"],
                    "originalAmount": float(r["original_amount"]),
                    "remainingAmount": float(r["remaining_amount"]),
                    "dueDate": r.get("due_date") or "", "description": r.get("description") or "",
                    "status": r["status"], "filedBy": r["filed_by"], "createdAt": r["created_at"]
                }
                for r in invoices_raw
            ],
            "proposals": [
                {
                    "id": r["id"], "cycleNodes": r["cycle_nodes"], "hopCount": r["hop_count"],
                    "minEdge": float(r["min_edge"]), "grossCleared": float(r["gross_cleared"]),
                    "approvals": r["approvals"], "status": r["status"], "createdAt": r["created_at"]
                }
                for r in proposals_raw
            ],
            "settlements": [
                {
                    "id": r["id"], "proposalId": r.get("proposal_id"), "cycleNodes": r["cycle_nodes"],
                    "hopCount": r["hop_count"], "clearedPerEdge": float(r["cleared_per_edge"]),
                    "grossDebtCleared": float(r["gross_debt_cleared"]),
                    "affectedInvoices": r["affected_invoices"],
                    "invarianceVerified": bool(r["invariance_verified"]), "timestamp": r["timestamp"]
                }
                for r in settlements_raw
            ],
        }

    def replace_state(self, state: dict[str, Any]) -> None:
        # Clear child tables first due to foreign keys
        for tbl in ("settlements", "proposals", "invoices", "companies"):
            self._request("DELETE", f"{tbl}?id=neq.__none__")

        if state.get("companies"):
            self._request(
                "POST", "companies",
                [
                    {
                        "id": c["id"], "name": c["name"], "short_name": c["shortName"],
                        "gstin": c["gstin"], "sector": c.get("sector", ""),
                        "city": c.get("city", ""), "contact_email": c.get("contactEmail", ""),
                        "registered_at": c.get("registeredAt") or "2026-12-20T00:00:00Z"
                    }
                    for c in state["companies"]
                ],
                prefer="resolution=merge-duplicates",
            )
        if state.get("invoices"):
            self._request(
                "POST", "invoices",
                [
                    {
                        "id": i["id"], "invoice_number": i["invoiceNumber"], "tax_number": i.get("taxNumber", ""),
                        "from_id": i["fromId"], "to_id": i["toId"],
                        "original_amount": float(i["originalAmount"]),
                        "remaining_amount": float(i["remainingAmount"]),
                        "due_date": i.get("dueDate") or None, "description": i.get("description", ""),
                        "status": i.get("status", "OPEN"), "filed_by": i.get("filedBy", ""),
                        "created_at": i.get("createdAt") or "2026-12-20T00:00:00Z"
                    }
                    for i in state["invoices"]
                ],
                prefer="resolution=merge-duplicates",
            )
        if state.get("proposals"):
            self._request(
                "POST", "proposals",
                [
                    {
                        "id": p["id"], "cycle_nodes": p["cycleNodes"], "hop_count": int(p["hopCount"]),
                        "min_edge": float(p["minEdge"]), "gross_cleared": float(p["grossCleared"]),
                        "approvals": p.get("approvals", {}), "status": p.get("status", "PENDING"),
                        "created_at": p.get("createdAt") or "2026-12-20T00:00:00Z"
                    }
                    for p in state["proposals"]
                ],
                prefer="resolution=merge-duplicates",
            )
        if state.get("settlements"):
            self._request(
                "POST", "settlements",
                [
                    {
                        "id": s["id"], "proposal_id": s.get("proposalId"),
                        "cycle_nodes": s["cycleNodes"], "hop_count": int(s["hopCount"]),
                        "cleared_per_edge": float(s["clearedPerEdge"]),
                        "gross_debt_cleared": float(s["grossDebtCleared"]),
                        "affected_invoices": s.get("affectedInvoices", []),
                        "invariance_verified": bool(s.get("invarianceVerified", True)),
                        "timestamp": s.get("timestamp") or "2026-12-20T00:00:00Z"
                    }
                    for s in state["settlements"]
                ],
                prefer="resolution=merge-duplicates",
            )

    def reset_demo(self) -> dict[str, Any]:
        self.replace_state(
            {
                "version": "0.3.0",
                "companies": SEED_COMPANIES,
                "invoices": SEED_INVOICES,
                "proposals": [],
                "settlements": [],
            }
        )
        return self.get_state()


def create_store(sqlite_path: str | Path | None = None) -> SQLiteStore | SupabaseStore:
    load_dotenv()
    backend = os.environ.get("DB_BACKEND", "sqlite").strip().lower()
    supa_url = os.environ.get("SUPABASE_URL", "").strip()
    supa_key = os.environ.get("SUPABASE_ANON_KEY", "").strip()
    if backend == "supabase" and supa_url and supa_key and "your-project-ref" not in supa_url:
        return SupabaseStore(supa_url, supa_key)
    return SQLiteStore(sqlite_path)
