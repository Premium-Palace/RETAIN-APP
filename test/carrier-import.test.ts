import { describe, expect, it } from "vitest";
import { AETNA_HEADERS, buildAetnaRows, isAetnaReport, mapAetnaStatus, paidToFlags } from "../src/domain/reports";
import { readXlsx } from "../src/domain/xlsx";
import { createAgentCarrier, listAgentCarriers } from "../src/server/carrier-book";
import { commitCarrierImport, listImportPresets, previewCarrierImport, saveImportPreset } from "../src/server/imports";
import { runReportReminders } from "../src/server/job";
import { insertAgent } from "../src/server/repo";
import { createSql } from "./helpers";

const now = "2026-11-23T15:00:00.000Z";

function blankRow(values: Record<string, string>): string[] {
  return AETNA_HEADERS.map((header) => values[header] ?? "");
}

const headers = [...AETNA_HEADERS];
const rows = [
  blankRow({
    POLICYNUMBER: "AE-100",
    STATUSCATEGORY: "Active",
    STATUSDISPLAYTEXT: "In Force",
    PRODUCT: "Final Expense",
    ORIGEFFDATE: "2024-02-01",
    PAIDTODATE: "2026-12-15",
    CURRENTMODALPREMIUM: "40",
    DRAFTDAY: "5",
    LASTPAYMENTDATE: "2026-11-01",
    LASTPAYAMT: "40",
    FACEVALUE: "10000",
    INSUREDNAME: "Ada Example",
    BIRTHDATE: "1970-04-04",
    ADDRESSLINE1: "123 Example St",
    PHONE1: "555-010-2001",
    EMAIL: "ada@example.com",
    AGENTNUMBER: "AG100",
    AGENTCOMPLETENAME: "Casey Mora",
  }),
  blankRow({
    POLICYNUMBER: "AE-101",
    STATUSCATEGORY: "Active",
    STATUSDISPLAYTEXT: "In Force",
    PAIDTODATE: "2026-11-10",
    INSUREDNAME: "Ben Example",
    AGENTCOMPLETENAME: "Casey Mora",
  }),
  blankRow({
    POLICYNUMBER: "AE-102",
    STATUSCATEGORY: "Active",
    STATUSDISPLAYTEXT: "In Force",
    PAIDTODATE: "2026-10-01",
    INSUREDNAME: "Cara Example",
    AGENTCOMPLETENAME: "Casey Mora",
  }),
  blankRow({ POLICYNUMBER: "AE-103", STATUSCATEGORY: "Lapsed", STATUSDISPLAYTEXT: "Lapsed", INSUREDNAME: "Drew Example", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-104", STATUSCATEGORY: "Pending", STATUSDISPLAYTEXT: "Pending Issuance", INSUREDNAME: "Eve Example", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-105", STATUSDISPLAYTEXT: "Approved-Not-Issued", INSUREDNAME: "Finn Example", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-106", STATUSCATEGORY: "Declined", INSUREDNAME: "Gia Example", REPLACEMENTIND: "Y", REPLCOMPANYCODE: "Old Mutual", REPLPOLICYNUMBER: "OM-9", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-107", STATUSCATEGORY: "Withdrawn", INSUREDNAME: "Hal Example", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-108", STATUSCATEGORY: "Closed", INSUREDNAME: "Ivy Example", AGENTCOMPLETENAME: "Casey Mora" }),
  blankRow({ POLICYNUMBER: "AE-109", STATUSDISPLAYTEXT: "Not Taken", INSUREDNAME: "Jed Example", AGENTCOMPLETENAME: "Casey Mora" }),
];

async function person(email: string, status = "active") {
  const sql = createSql();
  const agent = await insertAgent(sql, {
    email,
    passwordHash: "x",
    name: email,
    phone: "555-010-0140",
    agencyName: "Premium Palace",
    subscriptionStatus: status,
    trialEndsAt: null,
    now,
  });
  return { sql, agent };
}

describe("carrier report import", () => {
  it("detects the Aetna header and maps status, flags, and prior coverage", () => {
    expect(isAetnaReport(headers)).toBe(true);
    expect(isAetnaReport([...headers, "EXTRA"])).toBe(false);
    expect(mapAetnaStatus("Active", "In Force")).toBe("Active");
    expect(mapAetnaStatus("", "Approved-Not-Issued")).toBe("Pending");
    expect(paidToFlags("2026-10-01", "2026-11-23", "Active").potentialLapse).toBe(true);
    expect(paidToFlags("2026-11-10", "2026-11-23", "Active").pastDueFlag).toBe("Slightly past due");

    const built = buildAetnaRows({ headers, rows, importDate: "2026-11-23" });
    expect(built.errors).toEqual([]);
    const ada = built.imported.find((row) => row.policyNumber === "AE-100");
    expect(ada).toMatchObject({
      clientName: "Ada Example",
      carrier: "Aetna",
      phone: "555-010-2001",
      writingAgent: "Casey Mora (AG100)",
      status: "Active",
      monthlyPremium: 40,
      faceAmount: 10000,
      potentialLapse: false,
      pastDueFlag: "",
    });
    expect(ada?.notes).toContain("Email: ada@example.com");
    expect(ada?.notes).toContain("Last payment: 2026-11-01 40");
    expect(JSON.stringify(ada)).not.toContain("1970-04-04");
    expect(JSON.stringify(ada)).not.toContain("123 Example St");
    expect(built.imported.find((row) => row.policyNumber === "AE-101")?.pastDueFlag).toBe("Slightly past due");
    expect(built.imported.find((row) => row.policyNumber === "AE-102")).toMatchObject({ status: "Active", potentialLapse: true });
    expect(built.imported.find((row) => row.policyNumber === "AE-103")?.status).toBe("Lapsed");
    expect(built.imported.find((row) => row.policyNumber === "AE-104")?.status).toBe("Pending");
    expect(built.imported.find((row) => row.policyNumber === "AE-105")?.status).toBe("Pending");
    expect(built.imported.find((row) => row.policyNumber === "AE-106")).toMatchObject({
      status: "Declined",
      priorCarrier: "Old Mutual",
      priorPolicyNumber: "OM-9",
    });
    expect(built.imported.map((row) => row.status)).toEqual([
      "Active",
      "Active",
      "Active",
      "Lapsed",
      "Pending",
      "Pending",
      "Declined",
      "Withdrawn",
      "Closed",
      "Not taken",
    ]);
  });

  it("saves a preset per agent and reuses it on the next file", async () => {
    const sql = createSql();
    const casey = await insertAgent(sql, { email: "casey@example.com", passwordHash: "x", name: "Casey", phone: "", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
    const jordan = await insertAgent(sql, { email: "jordan@example.com", passwordHash: "x", name: "Jordan", phone: "", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
    const customHeaders = ["Carrier", "Member", "Contract", "Plan", "Code", "Writer"];
    const mapping = { clientName: "Member", policyNumber: "Contract", product: "Plan", status: "Code", writingAgent: "Writer", carrier: "Carrier" };
    await saveImportPreset(sql, casey.id, { name: "TruStage", headers: customHeaders, mapping, statusMap: { A: "Active", P: "Pending" }, now });
    expect(await listImportPresets(sql, jordan.id)).toEqual([]);
    const table = { headers: customHeaders, rows: [["TruStage", "Ada Example", "TS-1", "Whole Life", "A", "Casey Mora"]] };
    const caseyPreview = await previewCarrierImport(sql, casey.id, table, { now });
    expect(caseyPreview.preset).toMatchObject({ name: "TruStage", source: "saved" });
    expect(caseyPreview.needsMapping).toBe(false);
    expect(caseyPreview.counts?.created).toBe(1);
    const jordanPreview = await previewCarrierImport(sql, jordan.id, table, { carrierName: "TruStage", now });
    expect(jordanPreview.preset).toBeNull();
    expect(jordanPreview.needsMapping).toBe(true);
  });

  it("keeps imports inside one book and logs a status change on re-import", async () => {
    const sql = createSql();
    const casey = await insertAgent(sql, { email: "casey@example.com", passwordHash: "x", name: "Casey", phone: "", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
    const jordan = await insertAgent(sql, { email: "jordan@example.com", passwordHash: "x", name: "Jordan", phone: "", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
    const first = { headers, rows: [rows[0]] };
    const preview = await previewCarrierImport(sql, casey.id, first, { now });
    expect(preview.preset?.name).toBe("Aetna");
    expect(preview.counts).toMatchObject({ created: 1, updated: 0, unchanged: 0 });
    expect(preview.counts?.byStatus.Active).toBe(1);
    await commitCarrierImport(sql, casey.id, first, { now });
    const again = await commitCarrierImport(sql, casey.id, first, { now });
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    const lapsed = {
      headers,
      rows: [blankRow({ POLICYNUMBER: "AE-100", STATUSCATEGORY: "Lapsed", STATUSDISPLAYTEXT: "Lapsed", INSUREDNAME: "Ada Example", AGENTNUMBER: "AG100", AGENTCOMPLETENAME: "Casey Mora", PAIDTODATE: "2026-10-01" })],
    };
    const second = await commitCarrierImport(sql, casey.id, lapsed, { now });
    expect(second.updated).toBe(1);
    expect(second.changes[0]).toContain("Active to Lapsed");
    const jordanBook = await sql.all("SELECT id FROM policies WHERE agent_id = ?", [jordan.id]);
    expect(jordanBook).toEqual([]);
    const saved = await sql.get<{ status: string; prior_carrier: string }>("SELECT status, prior_carrier FROM policies WHERE agent_id = ?", [casey.id]);
    expect(saved?.status).toBe("Lapsed");
    await createAgentCarrier(sql, jordan.id, { name: "Secret Carrier", portalUrl: "https://example.com" }, now);
    const caseyCarriers = await listAgentCarriers(sql, casey.id, now);
    expect(caseyCarriers.some((carrier) => carrier.name === "Secret Carrier")).toBe(false);
  });

  it("emails a weekly reminder only for stale carriers when email is configured", async () => {
    const { sql, agent } = await person("casey@example.com");
    const jordan = await insertAgent(sql, { email: "jordan@example.com", passwordHash: "x", name: "Jordan", phone: "", agencyName: "Premium Palace", subscriptionStatus: "inactive", trialEndsAt: null, now });
    const skipped = await runReportReminders(sql, { now: new Date(now), emailConfigured: false, deliver: async () => "sent" });
    expect(skipped).toEqual([]);
    const sent = await runReportReminders(sql, { now: new Date(now), emailConfigured: true, deliver: async () => "sent" });
    expect(sent.map((item) => item.agentId)).toEqual([agent.id]);
    expect(sent[0].carriers).toContain("Aetna");
    expect(sent[0].carriers).not.toContain("Secret");
    const outbox = await sql.get<{ subject: string }>("SELECT subject FROM email_outbox WHERE agent_id = ?", [agent.id]);
    expect(outbox?.subject).toBe("Upload fresh carrier reports");
    const second = await runReportReminders(sql, { now: new Date(now), emailConfigured: true, deliver: async () => "sent" });
    expect(second).toEqual([]);
    const jordanMail = await sql.all("SELECT id FROM email_outbox WHERE agent_id = ?", [jordan.id]);
    expect(jordanMail).toEqual([]);
  });

  it("reads the first worksheet from an xlsx file", async () => {
    const shared = `<?xml version="1.0"?><sst><si><t>Member</t></si><si><t>Ada Example</t></si></sst>`;
    const sheet = `<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Ada Example</t></is></c></row></sheetData></worksheet>`;
    const buffer = zipStored([
      { name: "xl/sharedStrings.xml", data: new TextEncoder().encode(shared) },
      { name: "xl/worksheets/sheet1.xml", data: new TextEncoder().encode(sheet) },
    ]);
    const copy = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(copy).set(buffer);
    const parsed = await readXlsx(copy);
    expect(parsed.headers).toEqual(["Member"]);
    expect(parsed.rows).toEqual([["Ada Example"]]);
  });
});

function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name);
    const local = new Uint8Array(30 + name.length + file.data.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint32(18, file.data.length, true);
    view.setUint32(22, file.data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(file.data, 30 + name.length);
    parts.push(local);
    const header = new Uint8Array(46 + name.length);
    const centralView = new DataView(header.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint32(20, file.data.length, true);
    centralView.setUint32(24, file.data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    header.set(name, 46);
    central.push(header);
    offset += local.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const end = new DataView(eocd.buffer);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...parts, ...central, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}
