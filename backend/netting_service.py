"""Money Routing v0.2.0 — Python Multilateral Debt Netting Service.

Mirrors js/netting-engine.js including working capital savings and CSV ingestion.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

EPS = 0.005


def round2(value: float) -> float:
    return round(float(value), 2)


def build_graph(invoices: list[dict[str, Any]]) -> dict[str, dict[str, float]]:
    adj: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for inv in invoices:
        rem = round2(inv.get("remainingAmount", 0.0))
        src = inv["fromId"]
        dst = inv["toId"]
        if rem <= EPS or src == dst:
            continue
        adj[src][dst] = round2(adj[src][dst] + rem)
    return {u: dict(nbrs) for u, nbrs in adj.items()}


def compute_company_balances(
    companies: list[dict[str, Any]], invoices: list[dict[str, Any]]
) -> dict[str, dict[str, float]]:
    balances: dict[str, dict[str, float]] = {
        c["id"]: {
            "receivables": 0.0,
            "payables": 0.0,
            "netPosition": 0.0,
            "settledVolume": 0.0,
        }
        for c in companies
    }

    for inv in invoices:
        rem = round2(inv["remainingAmount"])
        settled = round2(inv["originalAmount"] - inv["remainingAmount"])
        src, dst = inv["fromId"], inv["toId"]
        if src in balances:
            balances[src]["payables"] = round2(balances[src]["payables"] + rem)
            balances[src]["settledVolume"] = round2(
                balances[src]["settledVolume"] + settled
            )
        if dst in balances:
            balances[dst]["receivables"] = round2(balances[dst]["receivables"] + rem)
            balances[dst]["settledVolume"] = round2(
                balances[dst]["settledVolume"] + settled
            )

    for b in balances.values():
        b["netPosition"] = round2(b["receivables"] - b["payables"])

    return balances


def find_cycles(
    invoices: list[dict[str, Any]], max_depth: int = 6
) -> list[dict[str, Any]]:
    adj = build_graph(invoices)
    nodes = sorted(adj.keys())
    rank = {n: idx for idx, n in enumerate(nodes)}
    seen: set[str] = set()
    cycles: list[dict[str, Any]] = []

    for start in nodes:
        start_rank = rank[start]
        path = [start]
        visited = {start}

        def dfs(curr: str) -> None:
            for nxt, weight in adj.get(curr, {}).items():
                if weight <= EPS:
                    continue
                if nxt == start and len(path) >= 2:
                    key = "->".join(path)
                    if key not in seen:
                        seen.add(key)
                        min_edge = min(
                            adj[path[i]][path[(i + 1) % len(path)]]
                            for i in range(len(path))
                        )
                        min_edge = round2(min_edge)
                        cycles.append(
                            {
                                "id": key,
                                "nodes": list(path),
                                "hopCount": len(path),
                                "minEdge": min_edge,
                                "grossCleared": round2(min_edge * len(path)),
                            }
                        )
                elif (
                    len(path) < max_depth
                    and nxt not in visited
                    and rank.get(nxt, -1) > start_rank
                ):
                    visited.add(nxt)
                    path.append(nxt)
                    dfs(nxt)
                    path.pop()
                    visited.remove(nxt)

        dfs(start)

    cycles.sort(key=lambda c: (-c["grossCleared"], c["hopCount"]))
    return cycles


def settle_cycle(
    companies: list[dict[str, Any]],
    invoices: list[dict[str, Any]],
    cycle_nodes: list[str],
    proposal_id: str | None = None,
) -> dict[str, Any]:
    if len(cycle_nodes) < 2:
        raise ValueError("Cycle must include at least 2 companies.")

    before = compute_company_balances(companies, invoices)
    adj = build_graph(invoices)

    edge_weights = []
    for i, u in enumerate(cycle_nodes):
        v = cycle_nodes[(i + 1) % len(cycle_nodes)]
        w = adj.get(u, {}).get(v, 0.0)
        if w <= EPS:
            raise ValueError(f"Edge {u} -> {v} has no remaining balance.")
        edge_weights.append(w)

    delta = round2(min(edge_weights))
    affected: list[dict[str, Any]] = []

    for i, u in enumerate(cycle_nodes):
        v = cycle_nodes[(i + 1) % len(cycle_nodes)]
        to_deduct = delta
        candidates = sorted(
            [
                inv
                for inv in invoices
                if inv["fromId"] == u
                and inv["toId"] == v
                and inv["remainingAmount"] > EPS
            ],
            key=lambda x: x.get("dueDate", ""),
        )
        for inv in candidates:
            if to_deduct <= EPS:
                break
            cut = round2(min(inv["remainingAmount"], to_deduct))
            inv["remainingAmount"] = round2(inv["remainingAmount"] - cut)
            if inv["remainingAmount"] <= EPS:
                inv["remainingAmount"] = 0.0
                inv["status"] = "SETTLED"
            else:
                inv["status"] = "PARTIAL"
            to_deduct = round2(to_deduct - cut)
            affected.append(
                {
                    "invoiceId": inv["id"],
                    "invoiceNumber": inv["invoiceNumber"],
                    "fromId": u,
                    "toId": v,
                    "amountReduced": cut,
                }
            )

    after = compute_company_balances(companies, invoices)
    invariance_verified = all(
        abs(before[cid]["netPosition"] - after[cid]["netPosition"]) <= 0.02
        for cid in before
    )

    return {
        "proposalId": proposal_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "cycleNodes": list(cycle_nodes),
        "hopCount": len(cycle_nodes),
        "clearedPerEdge": delta,
        "grossDebtCleared": round2(delta * len(cycle_nodes)),
        "affectedInvoices": affected,
        "invarianceVerified": invariance_verified,
    }


def auto_clear_all(
    companies: list[dict[str, Any]],
    invoices: list[dict[str, Any]],
    max_iterations: int = 30,
) -> list[dict[str, Any]]:
    settlements: list[dict[str, Any]] = []
    for _ in range(max_iterations):
        cycles = find_cycles(invoices)
        if not cycles:
            break
        settlements.append(settle_cycle(companies, invoices, cycles[0]["nodes"]))
    return settlements


def compute_working_capital_impact(
    open_gross: float,
    clearable_gross: float,
    cleared_total: float,
    annual_rate: float = 0.12,
    dso_days: int = 60,
) -> dict[str, float]:
    original_total = round2(open_gross + cleared_total)
    cleared_pct = round2((cleared_total / original_total) * 100) if original_total > EPS else 0.0
    clearable_pct = round2((clearable_gross / original_total) * 100) if original_total > EPS else 0.0
    factor = annual_rate * (dso_days / 365.0)
    return {
        "originalTotal": original_total,
        "clearedPct": min(100.0, cleared_pct),
        "clearablePct": min(round2(100.0 - cleared_pct), clearable_pct),
        "interestSaved": round2(cleared_total * factor),
        "potentialInterestSavings": round2((cleared_total + clearable_gross) * factor),
    }


def parse_invoice_csv(
    csv_text: str, active_client_id: str, companies: list[dict[str, Any]]
) -> dict[str, Any]:
    valid_ids = {c["id"] for c in companies}
    reader = csv.reader(io.StringIO(csv_text.strip()))
    invoices: list[dict[str, Any]] = []
    errors: list[str] = []

    for idx, row in enumerate(reader, start=1):
        if not row:
            continue
        if idx == 1 and row[0].strip().lower() == "invoicenumber":
            continue
        if len(row) < 5:
            errors.append(f"Row {idx}: expected at least 5 columns.")
            continue

        inv_num = row[0].strip()
        tax_num = row[1].strip().upper()
        direction = row[2].strip().upper()
        cp_id = row[3].strip().upper()
        try:
            amount = round2(float(row[4].strip()))
        except ValueError:
            errors.append(f"Row {idx}: invalid amount.")
            continue

        if cp_id not in valid_ids or cp_id == active_client_id:
            errors.append(f"Row {idx}: invalid counterparty '{cp_id}'.")
            continue
        if amount <= 0:
            errors.append(f"Row {idx}: amount must be positive.")
            continue

        due_date = row[5].strip() if len(row) > 5 else "2027-02-01"
        desc = row[6].strip() if len(row) > 6 else "CSV Bulk Imported Invoice"
        from_id = cp_id if direction == "RECEIVABLE" else active_client_id
        to_id = active_client_id if direction == "RECEIVABLE" else cp_id

        invoices.append(
            {
                "id": f"INV-CSV-{idx}",
                "invoiceNumber": inv_num,
                "taxNumber": tax_num,
                "fromId": from_id,
                "toId": to_id,
                "originalAmount": amount,
                "remainingAmount": amount,
                "dueDate": due_date,
                "description": desc,
                "status": "OPEN",
                "filedBy": active_client_id,
            }
        )

    return {"invoices": invoices, "errors": errors}


def preview_netting(
    companies: list[dict[str, Any]], invoices: list[dict[str, Any]]
) -> dict[str, Any]:
    clone = deepcopy(invoices)
    active_cycles = find_cycles(clone)
    simulated = auto_clear_all(companies, clone)
    total_clearable = round2(sum(s["grossDebtCleared"] for s in simulated))
    return {
        "activeCycles": active_cycles,
        "simulatedSettlements": simulated,
        "totalClearableGross": total_clearable,
    }
