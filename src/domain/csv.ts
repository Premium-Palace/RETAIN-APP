import { dedupeKey, normalizeStatus, type PolicyStatus } from "./book";
import { parseDate, parseDraftDay, parseMoney, phoneDigits } from "./values";

export const IMPORT_FIELDS = [
  "clientName",
  "phone",
  "carrier",
  "policyNumber",
  "product",
  "faceAmount",
  "monthlyPremium",
  "draftDay",
  "effectiveDate",
  "writingAgent",
  "status",
  "notes",
  "lapseReason",
  "dateFlagged",
  "paidToDate",
  "graceEnd",
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABELS: Record<ImportField, string> = {
  clientName: "Client name",
  phone: "Phone",
  carrier: "Carrier",
  policyNumber: "Policy #",
  product: "Product",
  faceAmount: "Face amount",
  monthlyPremium: "Monthly premium",
  draftDay: "Draft day",
  effectiveDate: "Effective date",
  writingAgent: "Writing agent",
  status: "Status",
  notes: "Notes",
  lapseReason: "Lapse reason",
  dateFlagged: "Date flagged",
  paidToDate: "Paid-to date",
  graceEnd: "Grace end",
};

const HEADER_ALIASES: Record<ImportField, string[]> = {
  clientName: ["client name", "client", "insured", "insured name", "owner name", "customer", "customer name"],
  phone: ["phone", "phone number", "mobile", "cell", "cell phone", "client phone"],
  carrier: ["carrier", "company", "insurance company", "carrier name"],
  policyNumber: ["policy #", "policy number", "policy no", "policy no.", "policynumber", "contract", "contract number"],
  product: ["product", "product name", "plan", "plan name", "plan type"],
  faceAmount: ["face amount", "face", "coverage", "death benefit", "benefit amount"],
  monthlyPremium: ["monthly premium", "premium", "modal premium", "premium amount", "mode premium"],
  draftDay: ["draft day", "draft date", "billing day", "draft"],
  effectiveDate: ["effective date", "issue date", "policy date", "effective"],
  writingAgent: ["writing agent", "writing agent name", "agent", "agent name", "producer"],
  status: ["status", "policy status"],
  notes: ["notes", "note", "comments", "comment"],
  lapseReason: ["lapse reason", "reason", "termination reason"],
  dateFlagged: ["date flagged", "flagged date", "flag date"],
  paidToDate: ["paid-to date", "paid to date", "paid to", "paid-to", "paid to date"],
  graceEnd: ["grace end", "grace end date", "grace period end", "grace date"],
};

export type ColumnMapping = Partial<Record<ImportField, string | null>>;

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n") {
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
  }
  const headers = (rows.shift() ?? []).map((header) => header.trim());
  return { headers, rows };
}

export function suggestMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<string>();
  for (const field of IMPORT_FIELDS) {
    const aliases = new Set(HEADER_ALIASES[field]);
    const match = headers.find((header) => {
      if (used.has(header)) return false;
      return aliases.has(header.trim().toLowerCase().replace(/\s+/g, " "));
    });
    mapping[field] = match ?? null;
    if (match) used.add(match);
  }
  return mapping;
}

export type ImportedPolicy = {
  clientName: string;
  phone: string;
  phoneDigits: string;
  carrier: string;
  policyNumber: string;
  product: string;
  faceAmount: number | null;
  monthlyPremium: number | null;
  draftDay: number | null;
  effectiveDate: string | null;
  writingAgent: string;
  status: PolicyStatus;
  notes: string;
  lapseReason: string;
  dateFlagged: string | null;
  paidToDate: string | null;
  graceEnd: string | null;
  dedupeKey: string;
  potentialLapse?: boolean;
  pastDueFlag?: string;
  priorCarrier?: string;
  priorPolicyNumber?: string;
};

export type ImportPlan = {
  creates: ImportedPolicy[];
  updates: ImportedPolicy[];
  errors: { row: number; message: string }[];
};

function cell(row: string[], headers: string[], column: string | null | undefined): string {
  if (!column) return "";
  const index = headers.indexOf(column);
  if (index < 0) return "";
  return (row[index] ?? "").trim();
}

export function planImport(input: {
  headers: string[];
  rows: string[][];
  mapping: ColumnMapping;
  statusMap: Record<string, PolicyStatus>;
  existingKeys: Set<string>;
}): ImportPlan {
  const plan: ImportPlan = { creates: [], updates: [], errors: [] };
  const seen = new Set(input.existingKeys);
  input.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const read = (field: ImportField) => cell(row, input.headers, input.mapping[field]);
    const policyNumber = read("policyNumber");
    const carrier = read("carrier");
    const clientName = read("clientName");
    if (!policyNumber) {
      plan.errors.push({ row: rowNumber, message: "Policy # is required." });
      return;
    }
    if (!carrier) {
      plan.errors.push({ row: rowNumber, message: "Carrier is required." });
      return;
    }
    if (!clientName) {
      plan.errors.push({ row: rowNumber, message: "Client name is required." });
      return;
    }
    const rawStatus = read("status");
    const status = input.statusMap[rawStatus] ?? normalizeStatus(rawStatus);
    if (!status) {
      plan.errors.push({
        row: rowNumber,
        message: rawStatus ? `Map the status "${rawStatus}" before import.` : "Status is required.",
      });
      return;
    }
    const dateFields = [
      ["effectiveDate", "Effective date"],
      ["dateFlagged", "Date flagged"],
      ["paidToDate", "Paid-to date"],
      ["graceEnd", "Grace end"],
    ] as const;
    const dates: Record<string, string | null> = {};
    for (const [field, label] of dateFields) {
      const raw = read(field);
      if (!raw) {
        dates[field] = null;
        continue;
      }
      const parsed = parseDate(raw);
      if (!parsed) {
        plan.errors.push({ row: rowNumber, message: `${label} could not be read: ${raw}` });
        return;
      }
      dates[field] = parsed;
    }
    const faceRaw = read("faceAmount");
    const premiumRaw = read("monthlyPremium");
    const draftRaw = read("draftDay");
    const faceAmount = faceRaw ? parseMoney(faceRaw) : null;
    const monthlyPremium = premiumRaw ? parseMoney(premiumRaw) : null;
    const draftDay = draftRaw ? parseDraftDay(draftRaw) : null;
    if (faceRaw && faceAmount == null) {
      plan.errors.push({ row: rowNumber, message: `Face amount could not be read: ${faceRaw}` });
      return;
    }
    if (premiumRaw && monthlyPremium == null) {
      plan.errors.push({ row: rowNumber, message: `Monthly premium could not be read: ${premiumRaw}` });
      return;
    }
    if (draftRaw && draftDay == null) {
      plan.errors.push({ row: rowNumber, message: `Draft day must be a number from 1 to 31.` });
      return;
    }
    const writingAgent = read("writingAgent");
    const phone = read("phone");
    const imported: ImportedPolicy = {
      clientName,
      phone,
      phoneDigits: phoneDigits(phone),
      carrier,
      policyNumber,
      product: read("product"),
      faceAmount,
      monthlyPremium,
      draftDay,
      effectiveDate: dates.effectiveDate,
      writingAgent,
      status,
      notes: read("notes"),
      lapseReason: read("lapseReason"),
      dateFlagged: dates.dateFlagged,
      paidToDate: dates.paidToDate,
      graceEnd: dates.graceEnd,
      dedupeKey: dedupeKey(carrier, policyNumber, writingAgent),
    };
    if (seen.has(imported.dedupeKey)) plan.updates.push(imported);
    else plan.creates.push(imported);
    seen.add(imported.dedupeKey);
  });
  return plan;
}
