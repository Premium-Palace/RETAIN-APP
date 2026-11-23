import { dedupeKey, type PolicyStatus } from "./book";
import { planImport, type ColumnMapping, type ImportedPolicy } from "./csv";
import { daysBetween, parseDate, parseDraftDay, parseMoney, phoneDigits } from "./values";

export const AETNA_HEADERS = [
  "COMPANYCODE",
  "POLICYNUMBER",
  "STATUSCATEGORY",
  "STATUSDISPLAYTEXT",
  "PRODUCT",
  "APP TYPE",
  "APPRECDDATE",
  "APPSIGNATUREDATE",
  "ORIGEFFDATE",
  "PAIDTODATE",
  "ISSUEDATE",
  "TERMDATE",
  "ISSUEDPREMIUM",
  "CURRENTANNUALPREMIUM",
  "CURRENTMODALPREMIUM",
  "DRAFTDAY",
  "PAYMENTMODEDISPLAYTEXT",
  "PAYMENTMETHODDISPLAYTEXT",
  "LASTPAYMENTDATE",
  "LASTPAYAMT",
  "ISSUEZIP",
  "REPLACEMENTIND",
  "REPLCOMPANYCODE",
  "REPLPOLICYNUMBER",
  "FACEVALUE",
  "ISSUESTATE",
  "HOUSEHOLD DISCOUNT %",
  "MULTIPLE POLICY DISCOUNT %",
  "LONGDESCRIPTION",
  "INSUREDNAME",
  "SUFFIXTITLE",
  "SEX",
  "BIRTHDATE",
  "ADDRESSLINE1",
  "ADDRESSLINE2",
  "ADDRESSLINE3",
  "CITY",
  "STATE",
  "POSTALCODE",
  "PHONE1",
  "EMAIL",
  "ISSUEAGE",
  "AGENTNUMBER",
  "AGENTCOMPLETENAME",
  "SPLITLEVEL",
  "SPLIT %",
] as const;

export const AETNA_PRESET = "Aetna";

const headerKey = (value: string) => value.trim().toUpperCase().replace(/\s+/g, " ");

export function isAetnaReport(headers: string[]): boolean {
  const got = headers.map(headerKey);
  return got.length === AETNA_HEADERS.length && AETNA_HEADERS.every((header, index) => got[index] === header);
}

export function headerSignature(headers: string[]): string {
  return headers.map((header) => header.trim().toLowerCase().replace(/\s+/g, " ")).sort().join("|");
}

export function aetnaColumnMapping(headers: string[]): ColumnMapping {
  const find = (name: string) => headers.find((header) => headerKey(header) === name) ?? null;
  return {
    clientName: find("INSUREDNAME"),
    phone: find("PHONE1"),
    policyNumber: find("POLICYNUMBER"),
    product: find("PRODUCT"),
    faceAmount: find("FACEVALUE"),
    monthlyPremium: find("CURRENTMODALPREMIUM"),
    draftDay: find("DRAFTDAY"),
    effectiveDate: find("ORIGEFFDATE"),
    paidToDate: find("PAIDTODATE"),
    writingAgent: find("AGENTCOMPLETENAME"),
    status: find("STATUSDISPLAYTEXT"),
  };
}

export function mapAetnaStatus(category: string, display: string): PolicyStatus | null {
  const text = `${category} ${display}`.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (/\bdeclined\b/.test(text)) return "Declined";
  if (/\bwithdrawn\b/.test(text)) return "Withdrawn";
  if (/\bnot taken\b/.test(text)) return "Not taken";
  if (/\bclosed\b/.test(text)) return "Closed";
  if (/approved not issued|pending issuance|\bpending\b/.test(text)) return "Pending";
  if (/\blapsed\b/.test(text) || /\blapse\b/.test(text)) return "Lapsed";
  if (/\bactive\b/.test(text) || /in force/.test(text)) return "Active";
  return null;
}

export function paidToFlags(paidTo: string | null, importDate: string, status: PolicyStatus): { potentialLapse: boolean; pastDueFlag: string } {
  if (status !== "Active" || !paidTo) return { potentialLapse: false, pastDueFlag: "" };
  const daysPast = daysBetween(paidTo, importDate);
  if (daysPast > 30) return { potentialLapse: true, pastDueFlag: "" };
  if (daysPast >= 1) return { potentialLapse: false, pastDueFlag: "Slightly past due" };
  return { potentialLapse: false, pastDueFlag: "" };
}

function readDate(raw: string): string | null {
  const parsed = parseDate(raw);
  if (parsed) return parsed;
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  const serial = Number(raw);
  if (serial < 20000 || serial > 80000) return null;
  const utc = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000);
  return utc.toISOString().slice(0, 10);
}

function indexes(headers: string[]): Map<string, number> {
  const map = new Map<string, number>();
  headers.forEach((header, index) => map.set(headerKey(header), index));
  return map;
}

function column(row: string[], map: Map<string, number>, name: string): string {
  const index = map.get(name);
  if (index == null) return "";
  return (row[index] ?? "").trim();
}

function replacementYes(value: string): boolean {
  const key = value.trim().toLowerCase();
  return key === "y" || key === "yes" || key === "true" || key === "1" || key === "x";
}

export function buildAetnaRows(input: {
  headers: string[];
  rows: string[][];
  importDate: string;
  carrierName?: string;
}): { imported: ImportedPolicy[]; errors: { row: number; message: string }[] } {
  const map = indexes(input.headers);
  const carrier = input.carrierName?.trim() || "Aetna";
  const imported: ImportedPolicy[] = [];
  const errors: { row: number; message: string }[] = [];
  input.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const clientName = column(row, map, "INSUREDNAME");
    const policyNumber = column(row, map, "POLICYNUMBER");
    if (!policyNumber) {
      errors.push({ row: rowNumber, message: "Policy # is required." });
      return;
    }
    if (!clientName) {
      errors.push({ row: rowNumber, message: "Client name is required." });
      return;
    }
    const status = mapAetnaStatus(column(row, map, "STATUSCATEGORY"), column(row, map, "STATUSDISPLAYTEXT"));
    if (!status) {
      const raw = `${column(row, map, "STATUSCATEGORY")} ${column(row, map, "STATUSDISPLAYTEXT")}`.trim();
      errors.push({ row: rowNumber, message: raw ? `Map the status "${raw}" before import.` : "Status is required." });
      return;
    }
    const effectiveRaw = column(row, map, "ORIGEFFDATE");
    const paidRaw = column(row, map, "PAIDTODATE");
    const effectiveDate = effectiveRaw ? readDate(effectiveRaw) : null;
    const paidToDate = paidRaw ? readDate(paidRaw) : null;
    if (effectiveRaw && !effectiveDate) {
      errors.push({ row: rowNumber, message: `Effective date could not be read: ${effectiveRaw}` });
      return;
    }
    if (paidRaw && !paidToDate) {
      errors.push({ row: rowNumber, message: `Paid-to date could not be read: ${paidRaw}` });
      return;
    }
    const faceRaw = column(row, map, "FACEVALUE");
    const premiumRaw = column(row, map, "CURRENTMODALPREMIUM");
    const draftRaw = column(row, map, "DRAFTDAY");
    const faceAmount = faceRaw ? parseMoney(faceRaw) : null;
    const monthlyPremium = premiumRaw ? parseMoney(premiumRaw) : null;
    const draftDay = draftRaw ? parseDraftDay(draftRaw) : null;
    if (faceRaw && faceAmount == null) {
      errors.push({ row: rowNumber, message: `Face amount could not be read: ${faceRaw}` });
      return;
    }
    if (premiumRaw && monthlyPremium == null) {
      errors.push({ row: rowNumber, message: `Monthly premium could not be read: ${premiumRaw}` });
      return;
    }
    if (draftRaw && draftDay == null) {
      errors.push({ row: rowNumber, message: "Draft day must be a number from 1 to 31." });
      return;
    }
    const agentName = column(row, map, "AGENTCOMPLETENAME");
    const agentNumber = column(row, map, "AGENTNUMBER");
    const writingAgent = agentName && agentNumber ? `${agentName} (${agentNumber})` : agentName || agentNumber;
    const email = column(row, map, "EMAIL");
    const lastDateRaw = column(row, map, "LASTPAYMENTDATE");
    const lastDate = lastDateRaw ? readDate(lastDateRaw) ?? lastDateRaw : "";
    const lastAmount = column(row, map, "LASTPAYAMT");
    const notes = [
      email ? `Email: ${email}` : "",
      lastDate || lastAmount ? `Last payment: ${[lastDate, lastAmount].filter(Boolean).join(" ")}` : "",
    ].filter(Boolean).join("\n");
    const flags = paidToFlags(paidToDate, input.importDate, status);
    const replaced = replacementYes(column(row, map, "REPLACEMENTIND"));
    const phone = column(row, map, "PHONE1");
    imported.push({
      clientName,
      phone,
      phoneDigits: phoneDigits(phone),
      carrier,
      policyNumber,
      product: column(row, map, "PRODUCT"),
      faceAmount,
      monthlyPremium,
      draftDay,
      effectiveDate,
      writingAgent,
      status,
      notes,
      lapseReason: flags.potentialLapse ? "Potential lapse" : flags.pastDueFlag,
      dateFlagged: flags.potentialLapse || flags.pastDueFlag ? input.importDate : null,
      paidToDate,
      graceEnd: null,
      dedupeKey: dedupeKey(carrier, policyNumber, writingAgent),
      potentialLapse: flags.potentialLapse,
      pastDueFlag: flags.pastDueFlag,
      priorCarrier: replaced ? column(row, map, "REPLCOMPANYCODE") : "",
      priorPolicyNumber: replaced ? column(row, map, "REPLPOLICYNUMBER") : "",
    });
  });
  return { imported, errors };
}

export type BookSnapshot = {
  id: string;
  dedupeKey: string;
  status: string;
  paidToDate: string | null;
  potentialLapse: boolean;
  pastDueFlag: string;
};

export type ImportChange = {
  policyId: string | null;
  policyNumber: string;
  clientName: string;
  text: string;
};

export function classifyImport(imported: ImportedPolicy[], existing: BookSnapshot[]) {
  const byKey = new Map(existing.map((row) => [row.dedupeKey, row]));
  const latest = new Map<string, ImportedPolicy>();
  for (const row of imported) latest.set(row.dedupeKey, row);
  const creates: ImportedPolicy[] = [];
  const updates: ImportedPolicy[] = [];
  const unchanged: ImportedPolicy[] = [];
  const changes: ImportChange[] = [];
  const byStatus: Record<string, number> = {};
  for (const row of latest.values()) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    const prior = byKey.get(row.dedupeKey);
    if (!prior) {
      creates.push(row);
      if (row.potentialLapse) changes.push({ policyId: null, policyNumber: row.policyNumber, clientName: row.clientName, text: "Flagged potential lapse" });
      if (row.pastDueFlag === "Slightly past due") changes.push({ policyId: null, policyNumber: row.policyNumber, clientName: row.clientName, text: "Flagged slightly past due" });
      continue;
    }
    const statusChanged = prior.status !== row.status;
    const paidChanged = (prior.paidToDate ?? "") !== (row.paidToDate ?? "");
    const lapseChanged = prior.potentialLapse !== Boolean(row.potentialLapse);
    const dueChanged = (prior.pastDueFlag ?? "") !== (row.pastDueFlag ?? "");
    if (!statusChanged && !paidChanged && !lapseChanged && !dueChanged) {
      unchanged.push(row);
      continue;
    }
    updates.push(row);
    const parts: string[] = [];
    if (statusChanged) parts.push(`${prior.status} to ${row.status}`);
    if (!prior.potentialLapse && row.potentialLapse) parts.push("Flagged potential lapse");
    if (prior.potentialLapse && !row.potentialLapse && row.status === "Active") parts.push("Cleared potential lapse");
    if ((prior.pastDueFlag ?? "") !== "Slightly past due" && row.pastDueFlag === "Slightly past due") parts.push("Flagged slightly past due");
    if (!parts.length && paidChanged) parts.push(`Paid-to ${prior.paidToDate || "blank"} to ${row.paidToDate || "blank"}`);
    if (parts.length) {
      changes.push({ policyId: prior.id, policyNumber: row.policyNumber, clientName: row.clientName, text: parts.join(". ") });
    }
  }
  return { creates, updates, unchanged, changes, byStatus };
}

export function withCarrierColumn(headers: string[], rows: string[][], carrierName: string): { headers: string[]; rows: string[][] } {
  if (!carrierName.trim()) return { headers, rows };
  if (headers.some((header) => header.trim().toLowerCase() === "carrier")) return { headers, rows };
  return { headers: ["Carrier", ...headers], rows: rows.map((row) => [carrierName.trim(), ...row]) };
}

export function mapGenericRows(input: {
  headers: string[];
  rows: string[][];
  mapping: ColumnMapping;
  statusMap: Record<string, PolicyStatus>;
}): { imported: ImportedPolicy[]; errors: { row: number; message: string }[] } {
  const plan = planImport({ ...input, existingKeys: new Set() });
  return { imported: [...plan.creates, ...plan.updates], errors: plan.errors };
}
