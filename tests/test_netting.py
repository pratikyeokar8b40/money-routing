"""Automated tests for ClearLoop v0.3.0 (Netting Engine + Local SQLite Persistence)."""

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from db import SQLiteStore  # noqa: E402
from netting_service import (  # noqa: E402
    auto_clear_all,
    compute_company_balances,
    compute_working_capital_impact,
    find_cycles,
    parse_invoice_csv,
    settle_cycle,
)


class TestClearLoopV030(unittest.TestCase):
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
        self.assertEqual(cycles[0]["minEdge"], 35.0)
        self.assertEqual(cycles[0]["grossCleared"], 105.0)

    def test_settlement_preserves_net_positions_exactly(self) -> None:
        before = compute_company_balances(self.companies, self.invoices)
        cycles = find_cycles(self.invoices)
        rec = settle_cycle(self.companies, self.invoices, cycles[0]["nodes"], proposal_id="PROP-1")
        after = compute_company_balances(self.companies, self.invoices)

        self.assertTrue(rec["invarianceVerified"])
        self.assertEqual(rec["proposalId"], "PROP-1")
        for cid in before:
            self.assertAlmostEqual(
                before[cid]["netPosition"], after[cid]["netPosition"], places=2
            )

    def test_auto_clear_leaves_no_remaining_cycles(self) -> None:
        settlements = auto_clear_all(self.companies, self.invoices)
        self.assertEqual(len(settlements), 1)
        self.assertEqual(find_cycles(self.invoices), [])

    def test_csv_bulk_import_parses_valid_and_rejects_invalid(self) -> None:
        csv_text = (
            "invoiceNumber,taxNumber,direction,counterpartyId,amount,dueDate,description\n"
            "INV/CSV/1,07AAACB2894G1Z1,PAYABLE,TATASTEEL,20,2027-02-10,Steel Cable\n"
            "INV/CSV/2,07AAACB2894G1Z1,RECEIVABLE,LNT,15.5,2027-02-12,Fiber Link\n"
            "INV/CSV/BAD,07AAACB2894G1Z1,PAYABLE,UNKNOWN,10,2027-02-12,Bad Row\n"
        )
        res = parse_invoice_csv(csv_text, "AIRTEL", self.companies)
        self.assertEqual(len(res["invoices"]), 2)
        self.assertEqual(len(res["errors"]), 1)

    def test_working_capital_impact_calculations(self) -> None:
        impact = compute_working_capital_impact(open_gross=300.0, clearable_gross=100.0, cleared_total=100.0)
        self.assertEqual(impact["originalTotal"], 400.0)
        self.assertEqual(impact["clearedPct"], 25.0)
        self.assertAlmostEqual(impact["interestSaved"], 1.97, places=2)

    def test_sqlite_store_seed_persist_and_reset(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_clearloop.db"
            store = SQLiteStore(db_file)
            state = store.get_state()
            self.assertEqual(len(state["companies"]), 10)
            self.assertEqual(len(state["invoices"]), 16)

            # Mutate and persist
            state["companies"].append(
                {
                    "id": "WIPRO",
                    "name": "Wipro Enterprises Ltd",
                    "shortName": "Wipro",
                    "gstin": "29AAACW0387R1Z2",
                    "sector": "IT & Enterprise",
                    "city": "Bengaluru",
                    "contactEmail": "treasury@wipro.com",
                    "registeredAt": "2026-12-24T00:00:00Z",
                }
            )
            store.replace_state(state)
            reloaded = store.get_state()
            self.assertEqual(len(reloaded["companies"]), 11)

            # Reset demo restores 10 companies
            reset = store.reset_demo()
            self.assertEqual(len(reset["companies"]), 10)



class TestClearLoopV060AI(unittest.TestCase):
    def test_gstin_checksum_and_state_decode(self) -> None:
        from ai_engine import compute_gstin_checksum, validate_gstin
        base14 = "27AAACL0140P1Z"
        chk = compute_gstin_checksum(base14)
        valid = validate_gstin(base14 + chk)
        self.assertTrue(valid["validFormat"])
        self.assertTrue(valid["validChecksum"])
        self.assertEqual(valid["stateName"], "Maharashtra")

        bad = validate_gstin("99ZZZZZ9999Z9Z9")
        self.assertFalse(bad["validChecksum"])

    def test_ai_verify_invoice_flags_duplicates_and_bad_gstin(self) -> None:
        from ai_engine import verify_invoice_with_ai
        res = verify_invoice_with_ai({
            "invoiceNumber": "INV/DUP/1",
            "taxNumber": "99ZZZZZ9999Z9Z9",
            "amount": 320,
            "existingInvoiceNumbers": ["INV/DUP/1"],
        })
        self.assertEqual(res["verdict"], "HIGH_RISK")
        self.assertGreaterEqual(len(res["flags"]), 2)

    def test_ai_underwrite_and_optimize_offline_fallback(self) -> None:
        from ai_engine import optimize_profits_with_ai, underwrite_company_with_ai
        uw = underwrite_company_with_ai({
            "company": {"id": "ULTRATECH", "name": "UltraTech Cement Ltd"},
            "balance": {"receivables": 120, "payables": 60, "settledVolume": 90},
            "baseCreditScore": {"score": 780, "creditLimit": 120, "interestRate": 11.25},
            "financialText": "Strong EBITDA margin 18.8% and net profit.",
        })
        self.assertIn(uw["decision"], ("APPROVE", "CONDITIONAL", "REJECT"))
        self.assertGreaterEqual(uw["aiCreditScore"], 300)
        self.assertLessEqual(uw["aiCreditScore"], 900)

        opt = optimize_profits_with_ai({
            "cycles": [{"nodes": ["AIRTEL", "LNT", "ULTRATECH"], "grossCleared": 105}],
            "chains": [{"nodes": ["LNT", "JIO", "AIRTEL"], "loanAmount": 30, "grossCleared": 60, "capitalMultiplier": 2}],
            "balances": {"LNT": {"netPosition": -40}},
        })
        self.assertGreater(opt["estimatedProfitUpliftLakhs"], 0)
        self.assertTrue(len(opt["priorityActions"]) >= 2)


if __name__ == "__main__":
    unittest.main()
