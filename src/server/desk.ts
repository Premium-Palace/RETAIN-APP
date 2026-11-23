import { PRODUCT_CATALOG, productsFor } from "../domain/catalog";
import { dedupeKey, isAtRisk } from "../domain/book";
import {
  DEAL_TASKS,
  applyPipelineChange,
  commissionOf,
  dayOfYear,
  inRange,
  isPipelineStatus,
  pipelineSplit,
  timeframeRange,
  type PipelineStatus,
  type Timeframe,
} from "../domain/pipeline";
import { addDays, phoneDigits, todayIso } from "../domain/values";
import { HttpError, getAgent } from "./repo";
import { approvedUnpaidDays } from "./settings";
import { getMembership } from "./teams";
import type { Sql } from "./sql";

const EXPENSE_CATEGORIES = ["Licensing", "E&O Insurance", "Software", "Continuing Ed", "Travel", "Marketing", "Equipment", "Other"];

type DealRow = {
  id: string;
  agent_id: string;
  client_name: string;
  phone: string;
  carrier: string;
  policy_number: string;
  product: string;
  status: string;
  pipeline_status: string;
  sold_date: string | null;
  effective_date: string | null;
  annual_premium: number | null;
  needs_cancel: number;
  approved_at: string | null;
  issue_paid_at: string | null;
  potential_lapse: number;
  created_at: string;
};

export async function ensureCatalog(sql: Sql, now: string) {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'catalog_v1'");
  if (flag) return;
  for (const entry of PRODUCT_CATALOG) {
    for (const product of entry.products) {
      await sql.run(
        "INSERT INTO carrier_products (id, team_id, carrier, product, created_at) VALUES (?, NULL, ?, ?, ?)",
        [crypto.randomUUID(), entry.carrier, product, now],
      );
    }
  }
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('catalog_v1', ?)", [now]);
}

export async function listCatalog(sql: Sql, agentId: string) {
  const teamId = (await getMembership(sql, agentId))?.team_id ?? "";
  const rows = await sql.all<{ id: string; team_id: string | null; carrier: string; product: string }>(
    "SELECT id, team_id, carrier, product FROM carrier_products WHERE team_id IS NULL OR team_id = ? ORDER BY carrier, product",
    [teamId],
  );
  const carriers = [...new Set(rows.map((row) => row.carrier))].sort();
  return {
    carriers: carriers.map((carrier) => ({
      carrier,
      products: productsFor(carrier, rows.map((row) => ({ carrier: row.carrier, product: row.product }))),
    })),
    rows,
  };
}

export async function addCatalogProduct(sql: Sql, agentId: string, carrier: string, product: string, now: string, owner: boolean) {
  const name = carrier.trim();
  const item = product.trim();
  if (!name || !item) throw new HttpError("Enter a carrier and a product.", 400);
  const member = await getMembership(sql, agentId);
  if (!owner && member?.role !== "manager") throw new HttpError("Only a manager can edit the product list.", 403);
  await sql.run("INSERT INTO carrier_products (id, team_id, carrier, product, created_at) VALUES (?, ?, ?, ?, ?)", [
    crypto.randomUUID(),
    owner ? null : member?.team_id ?? null,
    name,
    item,
    now,
  ]);
}

export async function submitDeal(
  sql: Sql,
  agentId: string,
  input: {
    clientName: string;
    phone: string;
    annualPremium: number;
    policyNumber: string;
    carrier: string;
    product: string;
    soldDate: string;
    effectiveDate: string;
    needsCancel: boolean;
    pipeline: PipelineStatus;
  },
  now: string,
) {
  const agent = await getAgent(sql, agentId);
  if (!agent) throw new HttpError("Account not found.", 404);
  const clientName = input.clientName.trim();
  const phone = input.phone.trim();
  const policyNumber = input.policyNumber.trim();
  const carrier = input.carrier.trim();
  const product = input.product.trim();
  if (!clientName || !phone || !policyNumber || !carrier || !product) throw new HttpError("Fill in every required field.", 400);
  if (!Number.isFinite(input.annualPremium) || input.annualPremium <= 0) throw new HttpError("Enter an annual premium greater than 0.", 400);
  if (!input.soldDate || !input.effectiveDate) throw new HttpError("Sold date and effective date are required.", 400);
  if (input.pipeline !== "Underwriting" && input.pipeline !== "Approved") {
    throw new HttpError("A new deal starts in Underwriting or Approved.", 400);
  }
  await ensureCatalog(sql, now);
  const catalog = await listCatalog(sql, agentId);
  const allowed = catalog.carriers.find((item) => item.carrier.toLowerCase() === carrier.toLowerCase());
  if (!allowed || !allowed.products.some((item) => item.toLowerCase() === product.toLowerCase())) {
    throw new HttpError("Pick a product from the list for that carrier.", 400);
  }
  const change = applyPipelineChange({ pipeline: "Underwriting", approvedAt: null, issuePaidAt: null }, input.pipeline, now);
  const id = crypto.randomUUID();
  const key = dedupeKey(carrier, policyNumber, agent.name);
  try {
    await sql.run(
      `INSERT INTO policies (
        id, agent_id, client_name, phone, phone_digits, carrier, policy_number, product, face_amount,
        monthly_premium, draft_day, effective_date, writing_agent, status, notes, lapse_reason, date_flagged,
        paid_to_date, grace_end, potential_lapse, sms_consent, sms_consent_at, sms_opted_out, dedupe_key,
        created_at, updated_at, pipeline_status, sold_date, annual_premium, needs_cancel, approved_at, issue_paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, '', '', NULL, NULL, NULL, 0, 0, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        id,
        agentId,
        clientName,
        phone,
        phoneDigits(phone),
        carrier,
        policyNumber,
        product,
        Math.round((input.annualPremium / 12) * 100) / 100,
        input.effectiveDate,
        agent.name,
        change.inForce,
        key,
        now,
        now,
        change.pipeline,
        input.soldDate,
        input.annualPremium,
        input.needsCancel ? 1 : 0,
        change.approvedAt,
      ],
    );
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new HttpError("That policy number is already in your book for this carrier.", 409);
    throw error;
  }
  const tasks = DEAL_TASKS.filter((title) => input.needsCancel || title !== "Confirm old policy is canceled");
  for (const title of tasks) {
    await sql.run(
      `INSERT INTO crm_tasks (id, agent_id, policy_id, client_name, title, kind, due_date, done_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'other', ?, NULL, ?)`,
      [crypto.randomUUID(), agentId, id, clientName, title, input.soldDate, now],
    );
  }
  return getDeal(sql, agentId, id);
}

export async function updateDeal(
  sql: Sql,
  agentId: string,
  id: string,
  input: { carrier?: string; product?: string; pipeline?: string; annualPremium?: number; phone?: string; effectiveDate?: string; soldDate?: string; needsCancel?: boolean },
  now: string,
) {
  const deal = await getDeal(sql, agentId, id);
  if (!deal) throw new HttpError("That policy was not found.", 404);
  const pipeline = input.pipeline && isPipelineStatus(input.pipeline) ? input.pipeline : (deal.pipeline_status as PipelineStatus);
  let change;
  try {
    change = applyPipelineChange(
      { pipeline: deal.pipeline_status || "Underwriting", approvedAt: deal.approved_at, issuePaidAt: deal.issue_paid_at },
      pipeline,
      now,
    );
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : "That status change is not allowed.", 400);
  }
  await sql.run(
    `UPDATE policies SET carrier = ?, product = ?, phone = ?, phone_digits = ?, annual_premium = ?, monthly_premium = ?,
      sold_date = ?, effective_date = ?, needs_cancel = ?, pipeline_status = ?, approved_at = ?, issue_paid_at = ?,
      status = ?, updated_at = ? WHERE agent_id = ? AND id = ?`,
    [
      input.carrier?.trim() || deal.carrier,
      input.product?.trim() || deal.product,
      input.phone?.trim() || deal.phone,
      phoneDigits(input.phone?.trim() || deal.phone),
      input.annualPremium ?? deal.annual_premium,
      Math.round((((input.annualPremium ?? deal.annual_premium) || 0) / 12) * 100) / 100,
      input.soldDate || deal.sold_date,
      input.effectiveDate || deal.effective_date,
      input.needsCancel == null ? deal.needs_cancel : input.needsCancel ? 1 : 0,
      change.pipeline,
      change.approvedAt,
      change.issuePaidAt,
      change.inForce,
      now,
      agentId,
      id,
    ],
  );
  if (change.pipeline === "Issue Paid") await completeTask(sql, agentId, id, "Mark the policy issue paid", now);
  if (change.pipeline === "Approved" || change.pipeline === "Issue Paid") await completeTask(sql, agentId, id, "Mark approved", now);
  return getDeal(sql, agentId, id);
}

export async function markIssuePaid(sql: Sql, agentId: string, id: string, now: string) {
  return updateDeal(sql, agentId, id, { pipeline: "Issue Paid" }, now);
}

export async function listDeals(
  sql: Sql,
  agentId: string,
  query: { timeframe?: string; from?: string; to?: string; carrier?: string; pipeline?: string; q?: string; today: string },
) {
  const rows = await sql.all<DealRow>(
    `SELECT id, agent_id, client_name, phone, carrier, policy_number, product, status, pipeline_status, sold_date,
      effective_date, annual_premium, needs_cancel, approved_at, issue_paid_at, potential_lapse, created_at
     FROM policies WHERE agent_id = ? ORDER BY COALESCE(sold_date, created_at) DESC`,
    [agentId],
  );
  const range = timeframeRange((query.timeframe as Timeframe) || "ytd", query.today, { from: query.from, to: query.to });
  const needle = (query.q ?? "").trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const pipeline = shownPipeline(row);
    if (query.pipeline === "underwriting" && pipeline !== "Underwriting") return false;
    if (query.pipeline === "approved" && pipeline !== "Approved") return false;
    if (query.pipeline === "issued" && pipeline !== "Issue Paid") return false;
    if (query.carrier && row.carrier.toLowerCase() !== query.carrier.toLowerCase()) return false;
    const day = (row.sold_date || row.created_at).slice(0, 10);
    if (!inRange(day, range)) return false;
    if (!needle) return true;
    return `${row.client_name} ${row.policy_number} ${row.phone}`.toLowerCase().includes(needle);
  });
  return filtered.map(presentDeal);
}

export async function upsertKpi(
  sql: Sql,
  agentId: string,
  input: { day: string; dials: number; answers: number; presentations: number; appointments: number; leadSpend: number; deposits: number },
  now: string,
) {
  if (!input.day) throw new HttpError("Pick a date.", 400);
  const numbers = [input.dials, input.answers, input.presentations, input.appointments, input.leadSpend, input.deposits];
  if (numbers.some((value) => !Number.isFinite(value) || value < 0)) throw new HttpError("Activity counts cannot be negative.", 400);
  const existing = await sql.get<{ id: string }>("SELECT id FROM daily_kpis WHERE agent_id = ? AND day = ?", [agentId, input.day]);
  if (existing) {
    await sql.run(
      `UPDATE daily_kpis SET dials = ?, answers = ?, presentations = ?, appointments = ?, lead_spend = ?, deposits = ?, updated_at = ?
       WHERE agent_id = ? AND id = ?`,
      [input.dials, input.answers, input.presentations, input.appointments, input.leadSpend, input.deposits, now, agentId, existing.id],
    );
    return existing.id;
  }
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO daily_kpis (id, agent_id, day, dials, answers, presentations, appointments, lead_spend, deposits, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, agentId, input.day, input.dials, input.answers, input.presentations, input.appointments, input.leadSpend, input.deposits, now, now],
  );
  return id;
}

export async function addExpense(sql: Sql, agentId: string, input: { amount: number; category: string; note: string; spentOn: string }, now: string) {
  if (!EXPENSE_CATEGORIES.includes(input.category)) throw new HttpError("Pick an expense category.", 400);
  if (!Number.isFinite(input.amount) || input.amount < 0) throw new HttpError("Enter an expense amount.", 400);
  if (!input.spentOn) throw new HttpError("Pick a date.", 400);
  const id = crypto.randomUUID();
  await sql.run(
    "INSERT INTO expenses (id, agent_id, amount, category, note, spent_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, agentId, input.amount, input.category, input.note.trim(), input.spentOn, now],
  );
  return id;
}

export async function attention(sql: Sql, agentId: string, today: string) {
  const agent = await agentSettings(sql, agentId);
  const deals = await sql.all<DealRow>("SELECT * FROM policies WHERE agent_id = ?", [agentId]);
  const cutoff = addDays(today, -(await approvedUnpaidDays(sql)));
  const approvedUnpaid = deals.filter((row) => shownPipeline(row) === "Approved" && (row.approved_at || row.sold_date || "").slice(0, 10) <= cutoff).length;
  const atRisk = deals.filter((row) => isAtRisk(row.status, Boolean(row.potential_lapse))).length;
  const lapsed = deals.filter((row) => row.status === "Lapsed").length;
  const license = `${agent?.npn ?? ""} ${agent?.license_numbers ?? ""}`.trim();
  return { missingLicense: !license, approvedUnpaid, approvedUnpaidDays: await approvedUnpaidDays(sql), atRisk, lapsed };
}

export async function tracker(sql: Sql, agentId: string, input: { hero: "annual" | "mtd"; cardFrom: string | null; cardTo: string | null; today: string }) {
  const agent = await agentSettings(sql, agentId);
  const comp = Number(agent?.comp_level ?? 0);
  const advancePercent = Number(agent?.advance_percent ?? 75);
  const advanceMonths = Number(agent?.advance_months ?? 9);
  const goal = Number(agent?.monthly_goal ?? 0);
  const deals = await sql.all<DealRow>("SELECT * FROM policies WHERE agent_id = ?", [agentId]);
  const kpis = await sql.all<{ day: string; dials: number; answers: number; presentations: number; appointments: number; lead_spend: number; deposits: number }>(
    "SELECT day, dials, answers, presentations, appointments, lead_spend, deposits FROM daily_kpis WHERE agent_id = ?",
    [agentId],
  );
  const expenses = await sql.all<{ id: string; amount: number; category: string; note: string; spent_on: string }>(
    "SELECT id, amount, category, note, spent_on FROM expenses WHERE agent_id = ? ORDER BY spent_on DESC",
    [agentId],
  );
  const heroRange = timeframeRange(input.hero === "annual" ? "ytd" : "mtd", input.today);
  const heroDeals = deals.filter((row) => shownPipeline(row) !== "Cancelled" && inRange((row.sold_date || row.created_at).slice(0, 10), heroRange));
  const heroPremium = sum(heroDeals.map((row) => Number(row.annual_premium || 0)));
  const open = deals.filter((row) => {
    const pipeline = shownPipeline(row);
    return pipeline === "Underwriting" || pipeline === "Approved";
  });
  const openCommission = sum(open.map((row) => commissionOf(Number(row.annual_premium || 0), comp)));
  const split = pipelineSplit(openCommission, advancePercent);
  const cardRange = { from: input.cardFrom, to: input.cardTo };
  const cardDeals = deals.filter((row) => shownPipeline(row) !== "Cancelled" && inRange((row.sold_date || row.created_at).slice(0, 10), cardRange));
  const issued = cardDeals.filter((row) => shownPipeline(row) === "Issue Paid");
  const cardKpis = kpis.filter((row) => inRange(row.day, cardRange));
  const premium = sum(cardDeals.map((row) => Number(row.annual_premium || 0)));
  const dealCount = cardDeals.length;
  const earned = sum(issued.map((row) => commissionOf(Number(row.annual_premium || 0), comp)));
  const deposited = sum(cardKpis.map((row) => Number(row.deposits)));
  const leadSpend = sum(cardKpis.map((row) => Number(row.lead_spend)));
  const answers = sum(cardKpis.map((row) => Number(row.answers)));
  const presentations = sum(cardKpis.map((row) => Number(row.presentations)));
  const series = cumulativeSeries(heroDeals, heroRange.from || `${input.today.slice(0, 4)}-01-01`, input.today, goal, input.hero);
  const mix = carrierMix(deals.filter((row) => inRange((row.sold_date || row.created_at).slice(0, 10), timeframeRange("mtd", input.today))));
  return {
    greetingName: agent?.name.split(" ")[0] || "there",
    dayOfYear: dayOfYear(input.today),
    goal,
    compLevel: comp,
    advancePercent,
    advanceMonths,
    heroPremium,
    pipeline: { total: openCommission, ...split },
    cards: {
      premium,
      deals: dealCount,
      commissionEarned: earned,
      commissionDeposited: deposited,
      averageDeal: dealCount ? premium / dealCount : 0,
      leadSpend,
      cpa: dealCount ? leadSpend / dealCount : 0,
      roi: leadSpend ? (deposited - leadSpend) / leadSpend : 0,
      answers,
      presentations,
      presentationClose: presentations ? dealCount / presentations : 0,
      conversationClose: answers ? dealCount / answers : 0,
    },
    series,
    heatmap: heatmap(kpis, input.today),
    days: groupDays(kpis, deals),
    expenses,
    mix,
    pnl: profitLoss(kpis, expenses, input.today.slice(0, 4)),
  };
}

export async function setGoal(sql: Sql, agentId: string, monthlyGoal: number, now: string) {
  if (!Number.isFinite(monthlyGoal) || monthlyGoal < 0) throw new HttpError("Enter a monthly goal of 0 or more.", 400);
  await sql.run("UPDATE agents SET monthly_goal = ?, updated_at = ? WHERE id = ?", [monthlyGoal, now, agentId]);
}

function shownPipeline(row: DealRow): PipelineStatus | "" {
  if (isPipelineStatus(row.pipeline_status)) return row.pipeline_status;
  if (row.status === "Pending" || row.status === "Pending issuance") return "Underwriting";
  if (row.status === "Cancelled" || row.status === "Withdrawn" || row.status === "Not taken" || row.status === "Declined" || row.status === "Closed") return "Cancelled";
  if (row.status) return "Issue Paid";
  return "";
}

function presentDeal(row: DealRow) {
  return {
    id: row.id,
    clientName: row.client_name,
    phone: row.phone,
    carrier: row.carrier,
    product: row.product,
    policyNumber: row.policy_number,
    pipeline: shownPipeline(row),
    inForce: row.status,
    soldDate: (row.sold_date || row.created_at).slice(0, 10),
    effectiveDate: row.effective_date,
    annualPremium: Number(row.annual_premium || 0),
    needsCancel: Boolean(row.needs_cancel),
    approvedAt: row.approved_at,
    issuePaidAt: row.issue_paid_at,
  };
}

async function getDeal(sql: Sql, agentId: string, id: string) {
  return sql.get<DealRow>("SELECT * FROM policies WHERE agent_id = ? AND id = ?", [agentId, id]);
}

async function completeTask(sql: Sql, agentId: string, policyId: string, title: string, now: string) {
  await sql.run(
    "UPDATE crm_tasks SET done_at = ? WHERE agent_id = ? AND policy_id = ? AND title = ? AND done_at IS NULL",
    [now, agentId, policyId, title],
  );
}

async function agentSettings(sql: Sql, agentId: string) {
  return sql.get<{
    name: string;
    monthly_goal: number;
    comp_level: number;
    advance_percent: number;
    advance_months: number;
    npn: string;
    license_numbers: string;
  }>("SELECT name, monthly_goal, comp_level, advance_percent, advance_months, npn, license_numbers FROM agents WHERE id = ?", [agentId]);
}

function sum(values: number[]): number {
  return Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
}

function cumulativeSeries(deals: DealRow[], from: string, today: string, monthlyGoal: number, hero: "annual" | "mtd") {
  const points: { day: string; actual: number; projected: number }[] = [];
  let actual = 0;
  let cursor = from;
  const yearDays = hero === "annual" ? 365 : daysInMonth(today);
  const dailyGoal = hero === "annual" ? (monthlyGoal * 12) / 365 : monthlyGoal / yearDays;
  let step = 0;
  while (cursor <= today) {
    step += 1;
    actual += sum(deals.filter((row) => (row.sold_date || row.created_at).slice(0, 10) === cursor).map((row) => Number(row.annual_premium || 0)));
    points.push({ day: cursor, actual: Math.round(actual), projected: Math.round(dailyGoal * step) });
    cursor = addDays(cursor, 1);
  }
  return points;
}

function daysInMonth(iso: string): number {
  const [year, month] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function heatmap(kpis: { day: string; dials: number; answers: number; presentations: number }[], today: string) {
  const start = `${addDays(`${today.slice(0, 7)}-01`, -32).slice(0, 7)}-01`;
  const cells: { day: string; value: number; future: boolean }[] = [];
  let cursor = start;
  const end = `${today.slice(0, 7)}-${String(daysInMonth(today)).padStart(2, "0")}`;
  while (cursor <= end) {
    const row = kpis.find((item) => item.day === cursor);
    const value = row ? Number(row.dials) + Number(row.answers) + Number(row.presentations) : 0;
    cells.push({ day: cursor, value, future: cursor > today });
    cursor = addDays(cursor, 1);
  }
  return cells;
}

function groupDays(
  kpis: { day: string; dials: number; answers: number; presentations: number; appointments: number; lead_spend: number; deposits: number }[],
  deals: DealRow[],
) {
  return [...kpis].sort((a, b) => (a.day < b.day ? 1 : -1)).map((row) => {
    const dayDeals = deals.filter((deal) => shownPipeline(deal) !== "Cancelled" && (deal.sold_date || "").slice(0, 10) === row.day);
    return {
      ...row,
      deals: dayDeals.length,
      premium: sum(dayDeals.map((deal) => Number(deal.annual_premium || 0))),
    };
  });
}

function carrierMix(deals: DealRow[]) {
  const map = new Map<string, { submitted: number; issued: number }>();
  for (const deal of deals) {
    const pipeline = shownPipeline(deal);
    if (pipeline === "Cancelled" || !pipeline) continue;
    const current = map.get(deal.carrier) ?? { submitted: 0, issued: 0 };
    current.submitted += 1;
    if (pipeline === "Issue Paid") current.issued += 1;
    map.set(deal.carrier, current);
  }
  return [...map.entries()].map(([carrier, counts]) => ({ carrier, ...counts }));
}

function profitLoss(
  kpis: { day: string; deposits: number }[],
  expenses: { amount: number; spent_on: string }[],
  year: string,
) {
  return Array.from({ length: 12 }, (_, index) => {
    const month = String(index + 1).padStart(2, "0");
    const prefix = `${year}-${month}`;
    return {
      month,
      deposited: sum(kpis.filter((row) => row.day.startsWith(prefix)).map((row) => Number(row.deposits))),
      expenses: sum(expenses.filter((row) => row.spent_on.startsWith(prefix)).map((row) => Number(row.amount))),
    };
  });
}

export function dealTasksFor(needsCancel: boolean): string[] {
  return DEAL_TASKS.filter((title) => needsCancel || title !== "Confirm old policy is canceled");
}

export { todayIso };
