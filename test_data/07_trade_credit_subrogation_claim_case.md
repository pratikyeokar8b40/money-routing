# TRADE CREDIT PROTECTION POOL & SUBROGATION CLAIM CASE
**Contract ID:** SUB-9042  
**Trigger Event:** 90-Day Payment Default on Residual Open Chain (`D+90 Auto-Subrogation`)  
**Defaulting Debtor:** Deccan Infra & Alloys Pvt. Ltd. (`27AAACD9988M1Z9`)  
**Protected Creditor:** Bharat Precision Components Pvt. Ltd. (`27AABCB4821K1ZQ`)  
**Escrow Bridge NBFC:** AU Small Finance Bank — Closed-Loop SME Desk

---

## 1. ORIGINAL TRANSACTION & PROTECTION MATH
- **Original Verified Invoice Value:** ₹60.00 Lakhs (`INV/2026/BP-712`)
- **Multilateral Netting Offset Applied:** ₹15.00 Lakhs extinguished with ₹0 cash (0.3% netting fee = ₹0.045 L)
- **Residual Open Balance Financed via NBFC Bridge:** ₹45.00 Lakhs (Bridge Fee 1.2% = ₹0.54 L)
- **Trade Credit Protection Pool Premium Paid (1.5%):** ₹0.675 Lakhs
- **Default Status (Day 90):** Debtor failed to honor NACH mandate on due date + 90-day cure period.

---

## 2. PROTECTION POOL PAYOUT & SUBROGATION WATERFALL
1. **80% Immediate Protection Payout to Protected Creditor / NBFC Escrow:** `0.80 × ₹45.00 L = ₹36.00 Lakhs` disbursed from Money Routing Trade Credit Protection Pool within T+1 business day.
2. **100% Legal Debt Assignment (`SUB-9042`):** Creditor assigns 100% of legal recovery rights (₹45.00 L principal + accrued penal interest) to Money Routing Clearinghouse under Section 130 of the Transfer of Property Act, 1882.
3. **Receivable Auto-Intercept Lock:** Any future inward receivable cleared for `Deccan Infra & Alloys Pvt. Ltd.` inside the Money Routing Clearinghouse is automatically intercepted at settlement and routed to replenish the Protection Pool (first ₹36.00 L) and return the residual 20% (₹9.00 L) to the original creditor.
4. **B2B CIBIL Penalty:** Defaulting debtor's B2B CIBIL score drops immediately by -180 points (suspended from NBFC bridge eligibility until full subrogation recovery).
