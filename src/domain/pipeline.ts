import { addDays, todayIso } from "./values";

export const PIPELINE_STATUSES = ["Underwriting", "Approved", "Issue Paid", "Cancelled"] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

export const DEAL_TASKS = [
  "Mark approved",
  "Confirm old policy is canceled",
  "Mark the policy issue paid",
  "Confirm welcome packet was received",
] as const;

export function isPipelineStatus(value: string): value is PipelineStatus {
  return (PIPELINE_STATUSES as readonly string[]).includes(value);
}

export function inForceForPipeline(status: PipelineStatus): string {
  if (status === "Issue Paid") return "Active";
  if (status === "Cancelled") return "Cancelled";
  return "Pending issuance";
}

export function applyPipelineChange(
  current: { pipeline: string; approvedAt: string | null; issuePaidAt: string | null },
  next: PipelineStatus,
  now: string,
): { pipeline: PipelineStatus; approvedAt: string | null; issuePaidAt: string | null; inForce: string } {
  const from = current.pipeline || "Underwriting";
  if (!isPipelineStatus(from) && from !== "") throw new Error("That status cannot be changed.");
  if (from === "Cancelled" && next !== "Cancelled") throw new Error("A cancelled deal stays cancelled.");
  if (from === "Issue Paid" && (next === "Underwriting" || next === "Approved")) {
    throw new Error("An issue paid policy cannot move back. Mark it cancelled instead.");
  }
  const approvedAt =
    next === "Approved" || next === "Issue Paid" ? current.approvedAt || now : next === "Underwriting" ? null : current.approvedAt;
  const issuePaidAt = next === "Issue Paid" ? current.issuePaidAt || now : current.issuePaidAt;
  return { pipeline: next, approvedAt, issuePaidAt, inForce: inForceForPipeline(next) };
}

export function commissionOf(annualPremium: number, compLevelPercent: number): number {
  return Math.round(annualPremium * (compLevelPercent / 100) * 100) / 100;
}

export function pipelineSplit(commission: number, advancePercent: number): { advance: number; backend: number } {
  const advance = Math.round(commission * (advancePercent / 100) * 100) / 100;
  return { advance, backend: Math.round((commission - advance) * 100) / 100 };
}

export type Timeframe =
  | "today"
  | "yesterday"
  | "wtd"
  | "mtd"
  | "last30"
  | "ytd"
  | "lastWeek"
  | "lastMonth"
  | "all"
  | "custom";

export function timeframeRange(kind: Timeframe, today: string, custom?: { from?: string; to?: string }): { from: string | null; to: string | null } {
  if (kind === "all") return { from: null, to: null };
  if (kind === "custom") return { from: custom?.from || null, to: custom?.to || null };
  if (kind === "today") return { from: today, to: today };
  if (kind === "yesterday") {
    const day = addDays(today, -1);
    return { from: day, to: day };
  }
  if (kind === "last30") return { from: addDays(today, -29), to: today };
  if (kind === "ytd" || kind === "mtd") {
    const [year, month] = today.split("-");
    return { from: kind === "ytd" ? `${year}-01-01` : `${year}-${month}-01`, to: today };
  }
  const weekday = utcWeekday(today);
  if (kind === "wtd") return { from: addDays(today, -(weekday === 0 ? 6 : weekday - 1)), to: today };
  if (kind === "lastWeek") {
    const thisMonday = addDays(today, -(weekday === 0 ? 6 : weekday - 1));
    return { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) };
  }
  const [year, month] = today.split("-").map(Number);
  const firstThis = `${today.slice(0, 7)}-01`;
  const lastPrev = addDays(firstThis, -1);
  const firstPrev = `${lastPrev.slice(0, 7)}-01`;
  void year;
  void month;
  return { from: firstPrev, to: lastPrev };
}

export function inRange(day: string | null, range: { from: string | null; to: string | null }): boolean {
  if (!day) return false;
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

export function isSellingDay(isoDate: string): boolean {
  const day = utcWeekday(isoDate);
  return day >= 1 && day <= 5;
}

export function previousSellingDay(isoDate: string): string {
  let cursor = addDays(isoDate, -1);
  while (!isSellingDay(cursor)) cursor = addDays(cursor, -1);
  return cursor;
}

export function sellingDaysBetween(from: string, to: string): number {
  if (to < from) return 0;
  let count = 0;
  let cursor = from;
  while (cursor <= to) {
    if (isSellingDay(cursor)) count += 1;
    cursor = addDays(cursor, 1);
  }
  return count;
}

export function endOfDayDefault(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const iso = `${read("year")}-${read("month")}-${read("day")}`;
  const hour = Number(read("hour"));
  if (hour < 20) return previousSellingDay(iso);
  return isSellingDay(iso) ? iso : previousSellingDay(iso);
}

export function dayOfYear(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.round((current - start) / 86_400_000) + 1;
}

function utcWeekday(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isoToday(now = new Date()): string {
  return todayIso(now);
}
