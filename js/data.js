/* Money Routing v0.2.0 — Pre-seeded Indian B2B Clearing Pool + Sample ERP CSV */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  const INITIAL_COMPANIES = [
    {
      id: "AIRTEL",
      name: "Bharti Airtel Ltd",
      shortName: "Airtel",
      gstin: "07AAACB2894G1Z1",
      sector: "Telecom",
      city: "New Delhi",
      contactEmail: "treasury@airtel.in",
      registeredAt: "2026-12-18T09:00:00Z"
    },
    {
      id: "ULTRATECH",
      name: "UltraTech Cement Ltd",
      shortName: "UltraTech",
      gstin: "27AAACU1234F1Z5",
      sector: "Building Materials",
      city: "Mumbai",
      contactEmail: "ap-ar@ultratechcement.com",
      registeredAt: "2026-12-18T09:15:00Z"
    },
    {
      id: "LNT",
      name: "Larsen & Toubro Ltd",
      shortName: "L&T",
      gstin: "27AAACL0140P1Z8",
      sector: "Engineering & Infra",
      city: "Mumbai",
      contactEmail: "finance@larsentoubro.com",
      registeredAt: "2026-12-18T09:30:00Z"
    },
    {
      id: "TATASTEEL",
      name: "Tata Steel Ltd",
      shortName: "Tata Steel",
      gstin: "20AAACT2727Q1ZW",
      sector: "Metals & Mining",
      city: "Jamshedpur",
      contactEmail: "treasury@tatasteel.com",
      registeredAt: "2026-12-18T10:00:00Z"
    },
    {
      id: "JIO",
      name: "Reliance Jio Infocomm",
      shortName: "Reliance Jio",
      gstin: "27AABCR1718E1Z2",
      sector: "Telecom",
      city: "Navi Mumbai",
      contactEmail: "settlements@jio.com",
      registeredAt: "2026-12-18T10:20:00Z"
    },
    {
      id: "MAHLOG",
      name: "Mahindra Logistics Ltd",
      shortName: "Mahindra Log.",
      gstin: "27AAECM2997H1Z6",
      sector: "Logistics",
      city: "Mumbai",
      contactEmail: "billing@mahindralogistics.com",
      registeredAt: "2026-12-18T10:45:00Z"
    },
    {
      id: "INFYBPM",
      name: "Infosys BPM Ltd",
      shortName: "Infosys BPM",
      gstin: "29AAACI4798B1Z4",
      sector: "IT & Enterprise",
      city: "Bengaluru",
      contactEmail: "ar-desk@infosys.com",
      registeredAt: "2026-12-18T11:00:00Z"
    },
    {
      id: "ASIANPNT",
      name: "Asian Paints Ltd",
      shortName: "Asian Paints",
      gstin: "27AAACA3622K1Z1",
      sector: "Manufacturing",
      city: "Mumbai",
      contactEmail: "credit-control@asianpaints.com",
      registeredAt: "2026-12-18T11:30:00Z"
    },
    {
      id: "BHARATFRG",
      name: "Bharat Forge Ltd",
      shortName: "Bharat Forge",
      gstin: "27AAACB1234M1Z9",
      sector: "Manufacturing",
      city: "Pune",
      contactEmail: "treasury@bharatforge.com",
      registeredAt: "2026-12-18T12:00:00Z"
    },
    {
      id: "SIEMENS",
      name: "Siemens India Ltd",
      shortName: "Siemens",
      gstin: "27AAACS0764L1Z3",
      sector: "Engineering & Infra",
      city: "Mumbai",
      contactEmail: "finance.in@siemens.com",
      registeredAt: "2026-12-18T12:30:00Z"
    }
  ];

  // Amounts are in INR Lakhs (100.0 = ₹1.00 Cr)
  const INITIAL_INVOICES = [
    // Cycle 1: AIRTEL -> LNT -> ULTRATECH -> AIRTEL (min 35L, clears 105L gross)
    {
      id: "INV-1001",
      invoiceNumber: "INV/2026/AT-LN-01",
      taxNumber: "07AAACB2894G1Z1",
      fromId: "AIRTEL",
      toId: "LNT",
      originalAmount: 48.0,
      remainingAmount: 48.0,
      dueDate: "2027-01-12",
      description: "5G Tower Civil Works & Site Readiness",
      status: "OPEN",
      filedBy: "AIRTEL",
      createdAt: "2026-12-19T09:10:00Z"
    },
    {
      id: "INV-1002",
      invoiceNumber: "INV/2026/LN-UT-04",
      taxNumber: "27AAACL0140P1Z8",
      fromId: "LNT",
      toId: "ULTRATECH",
      originalAmount: 62.0,
      remainingAmount: 62.0,
      dueDate: "2027-01-18",
      description: "Bulk OPC 53 Grade Cement Supply",
      status: "OPEN",
      filedBy: "ULTRATECH",
      createdAt: "2026-12-19T10:05:00Z"
    },
    {
      id: "INV-1003",
      invoiceNumber: "INV/2026/UT-AT-09",
      taxNumber: "27AAACU1234F1Z5",
      fromId: "ULTRATECH",
      toId: "AIRTEL",
      originalAmount: 35.0,
      remainingAmount: 35.0,
      dueDate: "2027-01-10",
      description: "Enterprise MPLS, Plant IoT & Cloud Links",
      status: "OPEN",
      filedBy: "AIRTEL",
      createdAt: "2026-12-19T11:20:00Z"
    },

    // Cycle 2: TATASTEEL -> MAHLOG -> JIO -> SIEMENS -> TATASTEEL (min 32L, clears 128L gross)
    {
      id: "INV-1004",
      invoiceNumber: "INV/2026/TS-ML-12",
      taxNumber: "20AAACT2727Q1ZW",
      fromId: "TATASTEEL",
      toId: "MAHLOG",
      originalAmount: 54.0,
      remainingAmount: 54.0,
      dueDate: "2027-01-22",
      description: "Outbound Coil Freight & Fleet Handling",
      status: "OPEN",
      filedBy: "TATASTEEL",
      createdAt: "2026-12-19T12:00:00Z"
    },
    {
      id: "INV-1005",
      invoiceNumber: "INV/2026/ML-JO-03",
      taxNumber: "27AAECM2997H1Z6",
      fromId: "MAHLOG",
      toId: "JIO",
      originalAmount: 38.0,
      remainingAmount: 38.0,
      dueDate: "2027-01-19",
      description: "Fleet GPS Telemetry & Warehouse 5G",
      status: "OPEN",
      filedBy: "MAHLOG",
      createdAt: "2026-12-19T13:15:00Z"
    },
    {
      id: "INV-1006",
      invoiceNumber: "INV/2026/JO-SM-08",
      taxNumber: "27AABCR1718E1Z2",
      fromId: "JIO",
      toId: "SIEMENS",
      originalAmount: 46.0,
      remainingAmount: 46.0,
      dueDate: "2027-01-25",
      description: "Data Center HV Switchgear & Cooling Controls",
      status: "OPEN",
      filedBy: "JIO",
      createdAt: "2026-12-19T14:40:00Z"
    },
    {
      id: "INV-1007",
      invoiceNumber: "INV/2026/SM-TS-11",
      taxNumber: "27AAACS0764L1Z3",
      fromId: "SIEMENS",
      toId: "TATASTEEL",
      originalAmount: 32.0,
      remainingAmount: 32.0,
      dueDate: "2027-01-14",
      description: "Cold-Rolled Electrical Steel Sheets",
      status: "OPEN",
      filedBy: "SIEMENS",
      createdAt: "2026-12-19T15:10:00Z"
    },

    // Cycle 3: ULTRATECH -> MAHLOG -> BHARATFRG -> ASIANPNT -> ULTRATECH (min 28L, clears 112L gross)
    {
      id: "INV-1008",
      invoiceNumber: "INV/2026/UT-ML-15",
      taxNumber: "27AAACU1234F1Z5",
      fromId: "ULTRATECH",
      toId: "MAHLOG",
      originalAmount: 45.0,
      remainingAmount: 45.0,
      dueDate: "2027-01-28",
      description: "Clinker & Bagged Cement Regional Haulage",
      status: "OPEN",
      filedBy: "ULTRATECH",
      createdAt: "2026-12-20T09:00:00Z"
    },
    {
      id: "INV-1009",
      invoiceNumber: "INV/2026/ML-BF-07",
      taxNumber: "27AAECM2997H1Z6",
      fromId: "MAHLOG",
      toId: "BHARATFRG",
      originalAmount: 36.0,
      remainingAmount: 36.0,
      dueDate: "2027-01-21",
      description: "Heavy Commercial Vehicle Forged Axles",
      status: "OPEN",
      filedBy: "BHARATFRG",
      createdAt: "2026-12-20T10:30:00Z"
    },
    {
      id: "INV-1010",
      invoiceNumber: "INV/2026/BF-AP-02",
      taxNumber: "27AAACB1234M1Z9",
      fromId: "BHARATFRG",
      toId: "ASIANPNT",
      originalAmount: 28.0,
      remainingAmount: 28.0,
      dueDate: "2027-01-16",
      description: "Anti-Corrosion Industrial Protective Coatings",
      status: "OPEN",
      filedBy: "BHARATFRG",
      createdAt: "2026-12-20T11:45:00Z"
    },
    {
      id: "INV-1011",
      invoiceNumber: "INV/2026/AP-UT-06",
      taxNumber: "27AAACA3622K1Z1",
      fromId: "ASIANPNT",
      toId: "ULTRATECH",
      originalAmount: 30.0,
      remainingAmount: 30.0,
      dueDate: "2027-01-17",
      description: "White Cement Base for Wall Putty Line",
      status: "OPEN",
      filedBy: "ASIANPNT",
      createdAt: "2026-12-20T12:20:00Z"
    },

    // Cycle 4: INFYBPM -> AIRTEL -> SIEMENS -> INFYBPM (min 22L, clears 66L gross)
    {
      id: "INV-1012",
      invoiceNumber: "INV/2026/IB-AT-19",
      taxNumber: "29AAACI4798B1Z4",
      fromId: "INFYBPM",
      toId: "AIRTEL",
      originalAmount: 25.0,
      remainingAmount: 25.0,
      dueDate: "2027-01-11",
      description: "Dedicated Campus Fiber & SIP Trunking",
      status: "OPEN",
      filedBy: "INFYBPM",
      createdAt: "2026-12-20T14:00:00Z"
    },
    {
      id: "INV-1013",
      invoiceNumber: "INV/2026/AT-SM-21",
      taxNumber: "07AAACB2894G1Z1",
      fromId: "AIRTEL",
      toId: "SIEMENS",
      originalAmount: 22.0,
      remainingAmount: 22.0,
      dueDate: "2027-01-20",
      description: "Core Switch Room Power Automation",
      status: "OPEN",
      filedBy: "AIRTEL",
      createdAt: "2026-12-20T15:10:00Z"
    },
    {
      id: "INV-1014",
      invoiceNumber: "INV/2026/SM-IB-05",
      taxNumber: "27AAACS0764L1Z3",
      fromId: "SIEMENS",
      toId: "INFYBPM",
      originalAmount: 30.0,
      remainingAmount: 30.0,
      dueDate: "2027-01-24",
      description: "SAP S/4HANA Finance Operations Managed Services",
      status: "OPEN",
      filedBy: "INFYBPM",
      createdAt: "2026-12-20T16:00:00Z"
    },

    // Residual bilateral obligations
    {
      id: "INV-1015",
      invoiceNumber: "INV/2026/LN-TS-33",
      taxNumber: "27AAACL0140P1Z8",
      fromId: "LNT",
      toId: "TATASTEEL",
      originalAmount: 80.0,
      remainingAmount: 80.0,
      dueDate: "2027-02-05",
      description: "Structural Steel Girders for Metro Viaduct",
      status: "OPEN",
      filedBy: "LNT",
      createdAt: "2026-12-21T09:30:00Z"
    },
    {
      id: "INV-1016",
      invoiceNumber: "INV/2026/AP-IB-14",
      taxNumber: "27AAACA3622K1Z1",
      fromId: "ASIANPNT",
      toId: "INFYBPM",
      originalAmount: 18.0,
      remainingAmount: 18.0,
      dueDate: "2027-02-01",
      description: "Dealer Billing & GST Reconciliation Ops",
      status: "OPEN",
      filedBy: "ASIANPNT",
      createdAt: "2026-12-21T11:00:00Z"
    }
  ];

  const CSV_TEMPLATE = [
    "invoiceNumber,taxNumber,direction,counterpartyId,amount,dueDate,description",
    "INV/2026/ERP-101,07AAACB2894G1Z1,PAYABLE,JIO,24.5,2027-02-10,Interconnect Bandwidth Charges",
    "INV/2026/ERP-102,07AAACB2894G1Z1,RECEIVABLE,TATASTEEL,29.0,2027-02-14,Plant SD-WAN Managed Network"
  ].join("\n");

  global.ClearLoop.SeedData = {
    CSV_TEMPLATE: CSV_TEMPLATE,
    getSampleErpCsvForClient: function (client, companies) {
      const others = companies.filter((c) => c.id !== client.id);
      const cp1 = others[0] ? others[0].id : "LNT";
      const cp2 = others[1] ? others[1].id : "TATASTEEL";
      const stamp = String(Date.now()).slice(-4);
      return [
        "invoiceNumber,taxNumber,direction,counterpartyId,amount,dueDate,description",
        "INV/2026/ERP-" + stamp + "A," + client.gstin + ",PAYABLE," + cp1 + ",26,2027-02-12,ERP Imported Trade Payable",
        "INV/2026/ERP-" + stamp + "B," + client.gstin + ",RECEIVABLE," + cp2 + ",31,2027-02-18,ERP Imported Expected Receivable"
      ].join("\n");
    },
    getInitialState: function () {
      return {
        version: "0.4.0",
        companies: JSON.parse(JSON.stringify(INITIAL_COMPANIES)),
        invoices: JSON.parse(JSON.stringify(INITIAL_INVOICES)),
        proposals: [],
        settlements: [],
        bridgeLoans: []
      };
    }
  };
})(window);
