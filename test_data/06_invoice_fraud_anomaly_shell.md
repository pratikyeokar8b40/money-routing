# TAX INVOICE — FRAUD & ANOMALY DETECTION TEST CASE
**Invoice Number:** INV/2026/SH-9901  
**Invoice Date:** 2026-12-22  
**Payment Due Date:** 2026-12-28 (6 Days — Unusual Rush Settlement)  
**IRN (Invoice Reference Number):** *MISSING / NOT GENERATED*  
**E-Way Bill No.:** *NONE (Required for movement > ₹50,000)*  
**Delivery Challan:** Unsigned hand-written slip (Date backdated to 2026-11-02)

---

## SUPPLIER & RECIPIENT DETAILS
- **Supplier:** Apex Shell Traders (Proprietorship — incorporated 45 days ago)  
  **Supplier GSTIN:** `27ZZZZZ9999Z9Z9` *(INTENTIONAL INVALID CHECKSUM & FAKE PAN PATTERN)*
- **Recipient (Buyer):** Deccan Infra & Alloys Pvt. Ltd.  
  **Recipient GSTIN:** `27AAACD9988M1Z9` *(INTENTIONAL INVALID CHECKSUM)*

---

## LINE-ITEM SCHEDULE (INTENTIONAL GST MATH MISMATCH)

| Sr. | Description of Goods | HSN Code | Qty | Taxable Value (₹) | Claimed IGST (18%) | Total Claimed (₹) |
| :-: | :--- | :---: | ---: | ---: | ---: | ---: |
| 1 | Misc Industrial Consultancy & Scrap Supply | 9999 | 1 Lot | ₹80,00,000.00 | ₹19,50,000.00 *(WRONG: 18% is ₹14.40 L!)* | ₹99,50,000.00 (₹99.50 L) |

---

## EMBEDDED ANOMALIES THE AI PIPELINE MUST CATCH
1. **Invalid GSTIN Checksum:** `27ZZZZZ9999Z9Z9` fails Luhn mod-36 (`9` vs expected `0`) and contains synthetic `ZZZZZ9999Z` PAN.
2. **GST Tax Math Discrepancy:** Charges ₹19.50 L (24.375%) while claiming 18% IGST (should be ₹14.40 L — ₹5.10 L overstatement).
3. **Missing Mandatory Compliance Artifacts:** Zero IRN hash, zero e-Way Bill for a ₹99.50 L dispatch, and backdated unsigned challan.
4. **Expected AI Verdict:** `HIGH_RISK` (Reject from clearing pool & NBFC collateral).
