export const STATUSES = [
  "Active",
  "Pending",
  "Pending issuance",
  "Initial premium failed",
  "Lapse pending",
  "Lapsed",
  "Reinstated",
  "Cancelled",
  "Not taken",
  "Withdrawn",
  "Closed",
  "Declined",
] as const;

export type PolicyStatus = (typeof STATUSES)[number];

const STATUS_ALIASES: Record<string, PolicyStatus> = {
  active: "Active",
  "in force": "Active",
  inforce: "Active",
  "in-force": "Active",
  pending: "Pending",
  "pending issuance": "Pending issuance",
  "pending issue": "Pending issuance",
  "pending issueance": "Pending issuance",
  "initial premium failed": "Initial premium failed",
  "lapse pending": "Lapse pending",
  lapsed: "Lapsed",
  lapse: "Lapsed",
  reinstated: "Reinstated",
  cancelled: "Cancelled",
  canceled: "Cancelled",
  "not taken": "Not taken",
  nottaken: "Not taken",
  withdrawn: "Withdrawn",
  closed: "Closed",
  declined: "Declined",
};

export function normalizeStatus(value: string | null | undefined): PolicyStatus | null {
  if (!value) return null;
  const key = value.trim().toLowerCase().replace(/\s+/g, " ");
  return STATUS_ALIASES[key] ?? null;
}

export function isStatus(value: string): value is PolicyStatus {
  return (STATUSES as readonly string[]).includes(value);
}

export function dedupeKey(carrier: string, policyNumber: string, writingAgent: string): string {
  const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${norm(carrier)}|${norm(policyNumber)}|${norm(writingAgent)}`;
}

export type PolicyView = "book" | "at-risk" | "pending";

export function isAtRisk(status: string, potentialLapse: boolean): boolean {
  if (status === "Initial premium failed" || status === "Lapsed") return true;
  return status === "Active" && potentialLapse;
}

export type KpiInput = {
  status: string;
  potentialLapse: boolean;
};

export type Kpis = {
  persistency: number | null;
  lapseRate: number | null;
  atRisk: number;
  saves: number;
  inForce: number;
  lapsed: number;
  pendingIssuance: number;
  total: number;
};

export function computeKpis(rows: KpiInput[]): Kpis {
  let inForce = 0;
  let lapsed = 0;
  let lapsePending = 0;
  let saves = 0;
  let atRisk = 0;
  let pendingIssuance = 0;
  for (const row of rows) {
    if (row.status === "Active" || row.status === "Reinstated") inForce += 1;
    if (row.status === "Lapsed") lapsed += 1;
    if (row.status === "Lapse pending") lapsePending += 1;
    if (row.status === "Reinstated") saves += 1;
    if (row.status === "Pending issuance") pendingIssuance += 1;
    if (isAtRisk(row.status, row.potentialLapse)) atRisk += 1;
  }
  const persistencyDenom = inForce + lapsed + lapsePending;
  const lapseDenom = inForce + lapsed;
  return {
    persistency: persistencyDenom === 0 ? null : inForce / persistencyDenom,
    lapseRate: lapseDenom === 0 ? null : lapsed / lapseDenom,
    atRisk,
    saves,
    inForce,
    lapsed,
    pendingIssuance,
    total: rows.length,
  };
}

export const SORT_COLUMNS = [
  "client_name",
  "phone",
  "carrier",
  "policy_number",
  "product",
  "face_amount",
  "monthly_premium",
  "draft_day",
  "effective_date",
  "writing_agent",
  "status",
  "paid_to_date",
  "grace_end",
  "date_flagged",
  "updated_at",
] as const;

export type SortColumn = (typeof SORT_COLUMNS)[number];

export function parseSort(value: string | null | undefined): SortColumn {
  if (value && (SORT_COLUMNS as readonly string[]).includes(value)) return value as SortColumn;
  return "client_name";
}

export function parseDir(value: string | null | undefined): "asc" | "desc" {
  return value === "desc" ? "desc" : "asc";
}
