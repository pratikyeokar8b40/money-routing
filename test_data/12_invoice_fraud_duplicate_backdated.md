# TAX INVOICE — FRAUD TEST #2 (DUPLICATE IRN, BAD CHECKSUM & RATE RIGGING)
**Invoice Number:** INV/2026/FR-8804  
**Invoice Date:** 2026-12-23  
**Payment Due Date:** 2026-12-25 (2 Days — Urgent Cash-Out Demand)  
**IRN (Invoice Reference Number):** `DUPLICATE-REUSED-IRN-0000` *(Previously billed on INV/2026/FR-8801)*  
**E-Way Bill No.:** *EXPIRED / CANCELLED ON PORTAL*  
**Delivery Challan / Weighbridge Slip:** Missing vehicle registration number; photocopy signature mismatch

---

## SUPPLIER & RECIPIENT DETAILS
- **Supplier:** Phantom Scrap & Trading Corp  
  **Supplier GSTIN:** `27AABCF7711H1Z7` *(INTENTIONAL INVALID LUHN MOD-36 CHECKSUM)*
- **Recipient:** Deccan Infra & Alloys Pvt. Ltd.  
  **Recipient GSTIN:** `27AAACD9988M1Z9` *(INTENTIONAL INVALID LUHN MOD-36 CHECKSUM)*

---

## LINE-ITEM SCHEDULE (INTENTIONAL HSN & TAX RATE FRAUD)

| Sr. | Description of Goods | HSN Code | Taxable Value (₹) | Claimed GST | Total Claimed (₹) |
| :-: | :--- | :---: | ---: | ---: | ---: |
| 1 | Ferrous Metal Scrap (Standard GST 18%) | 7204 | ₹50,00,000.00 | ₹18,00,000.00 *(36% — ILLEGAL TAX RATE!)* | ₹68,00,000.00 (₹68.00 L) |

- **Expected AI Verdict:** `HIGH_RISK` — flags invalid GSTIN checksums, illegal 36% GST calculation (₹9.00 L overcharge), duplicate IRN, and cancelled e-Way Bill.
