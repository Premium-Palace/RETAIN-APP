import { describe, expect, it } from "vitest";
import { parseCsv, planImport, suggestMapping } from "../src/domain/csv";
import { dedupeKey } from "../src/domain/book";

const csv = [
  "Client name,Phone,Carrier,Policy #,Product,Face amount,Monthly premium,Draft day,Effective date,Writing agent,Status,Notes,Paid-to date,Grace end",
  `Elena Voss,+1 555-010-0101,Northstar Life,NS-44021,Term 20,"$250,000",$48.00,3,2024-01-15,Casey Mora,Active,On time,11/01/2026,11/30/2026`,
  "Elena Voss,+1 555-010-0101,Northstar Life,NS-44021,Term 20,250000,52,3,01/15/2024,Casey Mora,in force,Updated premium,11/01/2026,11/30/2026",
  "Willa Hart,+1 555-010-0120,Harbor and Pine,HP-1,Term 10,100000,30,8,2025-05-01,Riley Chen,Pending issuance,New,2026-12-01,2027-01-01",
  "No Number,+1 555-010-0121,Northstar Life,,Term 20,10000,10,1,2024-01-01,Casey Mora,Active,,,",
  `"Quoted Name",+1 555-010-0122,"Redbird, Assurance",RB-9,Whole Life,50000,40,2,2023-04-04,Casey Mora,Lapsed,"Said ""call me""",2026-01-01,2026-02-01`,
].join("\n");

describe("CSV import", () => {
  it("maps headers, parses quotes and dates, and de-duplicates by carrier + policy # + writing agent", () => {
    const parsed = parseCsv(`\uFEFF${csv}`);
    const mapping = suggestMapping(parsed.headers);
    expect(mapping.clientName).toBe("Client name");
    expect(mapping.policyNumber).toBe("Policy #");
    expect(mapping.paidToDate).toBe("Paid-to date");
    expect(mapping.graceEnd).toBe("Grace end");

    const plan = planImport({
      headers: parsed.headers,
      rows: parsed.rows,
      mapping,
      statusMap: {},
      existingKeys: new Set([dedupeKey("Northstar Life", "NS-44021", "Casey Mora")]),
    });

    expect(plan.errors).toEqual([{ row: 5, message: "Policy # is required." }]);
    expect(plan.creates.map((row) => row.clientName)).toEqual(["Willa Hart", "Quoted Name"]);
    expect(plan.updates).toHaveLength(2);
    expect(plan.updates[1]).toMatchObject({
      clientName: "Elena Voss",
      monthlyPremium: 52,
      faceAmount: 250000,
      effectiveDate: "2024-01-15",
      paidToDate: "2026-11-01",
      status: "Active",
      dedupeKey: dedupeKey("Northstar Life", "NS-44021", "Casey Mora"),
    });
    expect(plan.creates[0].status).toBe("Pending issuance");
    expect(plan.creates[1]).toMatchObject({
      carrier: "Redbird, Assurance",
      notes: 'Said "call me"',
      status: "Lapsed",
    });
    const samePolicyDifferentWriter = planImport({
      headers: ["Carrier", "Policy #", "Writing agent", "Client name", "Status"],
      rows: [["Northstar Life", "NS-44021", "Riley Chen", "Elena Voss", "Active"]],
      mapping: suggestMapping(["Carrier", "Policy #", "Writing agent", "Client name", "Status"]),
      statusMap: {},
      existingKeys: new Set([dedupeKey("Northstar Life", "NS-44021", "Casey Mora")]),
    });
    expect(samePolicyDifferentWriter.creates).toHaveLength(1);
    expect(samePolicyDifferentWriter.updates).toHaveLength(0);
  });

  it("requires an explicit map for unknown carrier statuses", () => {
    const parsed = parseCsv("Client name,Carrier,Policy #,Writing agent,Status\nIdris Cole,Kindling Mutual,KM-1,Casey Mora,IPF\n");
    const mapping = suggestMapping(parsed.headers);
    const blocked = planImport({
      headers: parsed.headers,
      rows: parsed.rows,
      mapping,
      statusMap: {},
      existingKeys: new Set(),
    });
    expect(blocked.errors[0].message).toContain("IPF");
    const mapped = planImport({
      headers: parsed.headers,
      rows: parsed.rows,
      mapping,
      statusMap: { IPF: "Initial premium failed" },
      existingKeys: new Set(),
    });
    expect(mapped.creates[0].status).toBe("Initial premium failed");
  });
});
