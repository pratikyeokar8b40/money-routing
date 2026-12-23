"""Automated tests for ClearLoop v0.1.0 multilateral netting math."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from netting_service import (  # noqa: E402
    auto_clear_all,
    compute_company_balances,
    find_cycles,
    settle_cycle,
)


class TestMultilateralNetting(unittest.TestCase):
    def setUp(self) -> None:
        self.companies = [
            {"id": "AIRTEL", "name": "Bharti Airtel Ltd"},
            {"id": "LNT", "name": "Larsen & Toubro Ltd"},
            {"id": "ULTRATECH", "name": "UltraTech Cement Ltd"},
            {"id": "TATASTEEL", "name": "Tata Steel Ltd"},
        ]
        self.invoices = [
            {
                "id": "INV-1",
                "invoiceNumber": "INV/AT-LN",
                "fromId": "AIRTEL",
                "toId": "LNT",
                "originalAmount": 48.0,
                "remainingAmount": 48.0,
                "dueDate": "2027-01-12",
                "status": "OPEN",
            },
            {
                "id": "INV-2",
                "invoiceNumber": "INV/LN-UT",
                "fromId": "LNT",
                "toId": "ULTRATECH",
                "originalAmount": 62.0,
                "remainingAmount": 62.0,
                "dueDate": "2027-01-18",
                "status": "OPEN",
            },
            {
                "id": "INV-3",
                "invoiceNumber": "INV/UT-AT",
                "fromId": "ULTRATECH",
                "toId": "AIRTEL",
                "originalAmount": 35.0,
                "remainingAmount": 35.0,
                "dueDate": "2027-01-10",
                "status": "OPEN",
            },
            {
                "id": "INV-4",
                "invoiceNumber": "INV/LN-TS",
                "fromId": "LNT",
                "toId": "TATASTEEL",
                "originalAmount": 80.0,
                "remainingAmount": 80.0,
                "dueDate": "2027-02-01",
                "status": "OPEN",
            },
        ]

    def test_cycle_detection_finds_three_hop_loop(self) -> None:
        cycles = find_cycles(self.invoices)
        self.assertEqual(len(cycles), 1)
        cyc = cycles[0]
        self.assertEqual(cyc["hopCount"], 3)
        self.assertEqual(cyc["minEdge"], 35.0)
        self.assertEqual(cyc["grossCleared"], 105.0)

    def test_settlement_preserves_net_positions_exactly(self) -> None:
        before = compute_company_balances(self.companies, self.invoices)
        cycles = find_cycles(self.invoices)
        rec = settle_cycle(self.companies, self.invoices, cycles[0]["nodes"])
        after = compute_company_balances(self.companies, self.invoices)

        self.assertTrue(rec["invarianceVerified"])
        self.assertEqual(rec["grossDebtCleared"], 105.0)
        for cid in before:
            self.assertAlmostEqual(
                before[cid]["netPosition"], after[cid]["netPosition"], places=2
            )

        # Residual non-cyclic edge remains untouched
        inv4 = next(i for i in self.invoices if i["id"] == "INV-4")
        self.assertEqual(inv4["remainingAmount"], 80.0)
        self.assertEqual(inv4["status"], "OPEN")

        # Minimum edge invoice is fully settled
        inv3 = next(i for i in self.invoices if i["id"] == "INV-3")
        self.assertEqual(inv3["remainingAmount"], 0.0)
        self.assertEqual(inv3["status"], "SETTLED")

    def test_auto_clear_leaves_no_remaining_cycles(self) -> None:
        settlements = auto_clear_all(self.companies, self.invoices)
        self.assertEqual(len(settlements), 1)
        self.assertEqual(find_cycles(self.invoices), [])


if __name__ == "__main__":
    unittest.main()
