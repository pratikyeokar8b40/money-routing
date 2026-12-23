"""ClearLoop v0.1.0 — Python Multilateral Debt Netting Service.

Mirrors js/netting-engine.js so the same clearing logic can run server-side
(FastAPI, Django, or stdlib HTTP server) with strict net-position invariance.
"""

from __future__ import annotations

from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

EPS = 0.005


def round2(value: float) -> float:
    return round(float(value), 2)


def build_graph(invoices: list[dict[str, Any]]) -> dict[str, dict[str, float]]:
    """Aggregate open invoice remaining amounts into a weighted directed graph."""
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
    """Compute receivables, payables, and net position per company."""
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
    """Find canonical elementary payment cycles sorted descending by gross debt cleared."""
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
) -> dict[str, Any]:
    """Execute zero-cash multilateral netting along cycle_nodes (mutates invoices in-place)."""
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
    """Iteratively clear highest-impact cycles until no elementary cycles remain."""
    settlements: list[dict[str, Any]] = []
    for _ in range(max_iterations):
        cycles = find_cycles(invoices)
        if not cycles:
            break
        settlements.append(settle_cycle(companies, invoices, cycles[0]["nodes"]))
    return settlements


def preview_netting(
    companies: list[dict[str, Any]], invoices: list[dict[str, Any]]
) -> dict[str, Any]:
    """Non-destructive preview of active cycles and maximum auto-clearable debt."""
    clone = deepcopy(invoices)
    active_cycles = find_cycles(clone)
    simulated = auto_clear_all(companies, clone)
    total_clearable = round2(sum(s["grossDebtCleared"] for s in simulated))
    return {
        "activeCycles": active_cycles,
        "simulatedSettlements": simulated,
        "totalClearableGross": total_clearable,
    }
