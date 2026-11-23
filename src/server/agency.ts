import { isAtRisk } from "../domain/book";
import { endOfDayDefault, inRange, isSellingDay, previousSellingDay, sellingDaysBetween, timeframeRange, type Timeframe } from "../domain/pipeline";
import { addDays } from "../domain/values";
import { HttpError } from "./repo";
import { getMembership } from "./teams";
import type { Sql } from "./sql";

export const RECRUIT_STAGES = ["Outreach", "Studying", "Exam passed", "Contracting", "Training", "Active Agent", "Archived"] as const;
const STEPS = ["Welcome", "Login", "E&O", "Contracting"];

type Person = { id: string; name: string; email: string; team_id: string; role: string; comp_level: number; monthly_goal: number; parent_team_id: string | null };

export async function downline(sql: Sql, actorId: string) {
  const member = await getMembership(sql, actorId);
  if (!member || member.role !== "manager") {
    const self = await sql.get<Person>("SELECT a.id, a.name, a.email, '' AS team_id, 'agent' AS role, a.comp_level, a.monthly_goal, NULL AS parent_team_id FROM agents a WHERE a.id = ?", [actorId]);
    return self ? [{ ...self, viewOnly: false }] : [];
  }
  const teamIds = await descendantTeamIds(sql, member.team_id);
  const placeholders = teamIds.map(() => "?").join(", ");
  const people = await sql.all<Person>(
    `SELECT a.id, a.name, a.email, m.team_id, m.role, a.comp_level, a.monthly_goal, t.parent_team_id
     FROM team_members m JOIN agents a ON a.id = m.agent_id JOIN teams t ON t.id = m.team_id
     WHERE m.team_id IN (${placeholders})`,
    teamIds,
  );
  return people.map((person) => ({ ...person, viewOnly: person.id !== actorId }));
}

async function descendantTeamIds(sql: Sql, rootId: string): Promise<string[]> {
  const rows = await sql.all<{ id: string; parent_team_id: string | null }>("SELECT id, parent_team_id FROM teams");
  const ids = [rootId];
  let added = true;
  while (added) {
    added = false;
    for (const row of rows) {
      if (row.parent_team_id && ids.includes(row.parent_team_id) && !ids.includes(row.id)) {
        ids.push(row.id);
        added = true;
      }
    }
  }
  return ids;
}

export async function agencySummary(sql: Sql, actorId: string, timeframe: Timeframe, today: string) {
  await assertManager(sql, actorId);
  const people = await downline(sql, actorId);
  const range = timeframeRange(timeframe, today);
  const previous = previousRange(range, timeframe, today);
  const ids = people.map((person) => person.id);
  const deals = await policiesFor(sql, ids);
  const kpis = await kpisFor(sql, ids);
  const currentDeals = deals.filter((row) => row.pipeline_status !== "Cancelled" && inRange(row.sold_date || row.created_at.slice(0, 10), range));
  const priorDeals = deals.filter((row) => row.pipeline_status !== "Cancelled" && inRange(row.sold_date || row.created_at.slice(0, 10), previous));
  const premium = sum(currentDeals.map((row) => Number(row.annual_premium || 0)));
  const priorPremium = sum(priorDeals.map((row) => Number(row.annual_premium || 0)));
  const agents = people.filter((person) => person.role === "agent" || person.id === actorId);
  const rows = agents.map((person) => {
    const mine = currentDeals.filter((row) => row.agent_id === person.id);
    const activity = kpis.filter((row) => row.agent_id === person.id && inRange(row.day, range));
    const written = sum(mine.map((row) => Number(row.annual_premium || 0)));
    const spend = sum(activity.map((row) => Number(row.lead_spend)));
    const deposits = sum(activity.map((row) => Number(row.deposits)));
    return {
      id: person.id,
      name: person.name,
      email: person.email,
      viewOnly: person.viewOnly,
      premium: written,
      dials: sum(activity.map((row) => Number(row.dials))),
      calls: sum(activity.map((row) => Number(row.answers))),
      appointments: sum(activity.map((row) => Number(row.appointments))),
      presentations: sum(activity.map((row) => Number(row.presentations))),
      deals: mine.length,
      leadSpend: spend,
      deposits,
      roi: spend ? (deposits - spend) / spend : 0,
      average: mine.length ? written / mine.length : 0,
    };
  }).sort((a, b) => b.premium - a.premium);
  const days = range.from && range.to ? Math.max(1, sellingDaysBetween(range.from, range.to)) : 1;
  return {
    premium,
    premiumDelta: priorPremium ? (premium - priorPremium) / priorPremium : 0,
    dealDelta: priorDeals.length ? (currentDeals.length - priorDeals.length) / priorDeals.length : 0,
    averagePremium: currentDeals.length ? premium / currentDeals.length : 0,
    averagePerDay: premium / days,
    deals: currentDeals.length,
    averageDealsPerDay: currentDeals.length / days,
    agents: agents.length,
    rows,
    mix: mix(currentDeals),
    series: series(currentDeals, range.from || today, range.to || today),
  };
}

export async function endOfDay(sql: Sql, actorId: string, date: string | null, now: Date) {
  await assertManager(sql, actorId);
  const people = await downline(sql, actorId);
  const day = date || endOfDayDefault(now);
  const ids = people.map((person) => person.id);
  const deals = await policiesFor(sql, ids);
  const kpis = await kpisFor(sql, ids);
  const weekStart = mondayOf(day);
  const monthStart = `${day.slice(0, 7)}-01`;
  const writers = new Set(deals.filter((row) => (row.sold_date || "").slice(0, 10) === day && row.pipeline_status !== "Cancelled").map((row) => row.agent_id));
  const goal = sum(people.map((person) => Number(person.monthly_goal || 0)));
  const monthPremium = sum(deals.filter((row) => row.pipeline_status !== "Cancelled" && (row.sold_date || "") >= monthStart && (row.sold_date || "") <= day).map((row) => Number(row.annual_premium || 0)));
  const rows = people.map((person) => {
    const dayDeals = deals.filter((row) => row.agent_id === person.id && (row.sold_date || "").slice(0, 10) === day && row.pipeline_status !== "Cancelled");
    const weekDeals = deals.filter((row) => row.agent_id === person.id && (row.sold_date || "") >= weekStart && (row.sold_date || "") <= day && row.pipeline_status !== "Cancelled");
    const monthDeals = deals.filter((row) => row.agent_id === person.id && (row.sold_date || "") >= monthStart && (row.sold_date || "") <= day && row.pipeline_status !== "Cancelled");
    const activity = kpis.find((row) => row.agent_id === person.id && row.day === day);
    const last = deals.filter((row) => row.agent_id === person.id && row.pipeline_status !== "Cancelled" && row.sold_date).map((row) => row.sold_date as string).sort().at(-1) || null;
    return {
      id: person.id,
      name: person.name,
      viewOnly: person.viewOnly,
      dayPremium: sum(dayDeals.map((row) => Number(row.annual_premium || 0))),
      dayDeals: dayDeals.length,
      weekPremium: sum(weekDeals.map((row) => Number(row.annual_premium || 0))),
      weekDeals: weekDeals.length,
      monthPremium: sum(monthDeals.map((row) => Number(row.annual_premium || 0))),
      monthDeals: monthDeals.length,
      goal: Number(person.monthly_goal || 0),
      lastSale: last,
      dials: Number(activity?.dials || 0),
      calls: Number(activity?.answers || 0),
      appointments: Number(activity?.appointments || 0),
      presentations: Number(activity?.presentations || 0),
      leadSpend: Number(activity?.lead_spend || 0),
    };
  });
  const sold = deals.filter((row) => (row.sold_date || "").slice(0, 10) === day && row.pipeline_status !== "Cancelled").map((row) => ({
    agent: people.find((person) => person.id === row.agent_id)?.name || "",
    client: row.client_name,
    carrier: row.carrier,
    product: row.product,
    premium: Number(row.annual_premium || 0),
  }));
  const monthEnd = lastOfMonth(day);
  const sellingLeft = sellingDaysBetween(addDays(day, 1), monthEnd);
  return {
    date: day,
    writers: writers.size,
    agents: people.length,
    monthProgress: goal ? monthPremium / goal : 0,
    sellingDaysLeft: sellingLeft,
    rows,
    sold,
    bars: lastSellingDays(day, 14).map((item) => ({
      day: item,
      premium: sum(deals.filter((row) => (row.sold_date || "").slice(0, 10) === item && row.pipeline_status !== "Cancelled").map((row) => Number(row.annual_premium || 0))),
    })),
  };
}

export async function agencyPolicies(sql: Sql, actorId: string, query: { timeframe: Timeframe; rep?: string; pipeline?: string; carrier?: string; today: string }) {
  await assertManager(sql, actorId);
  const people = await downline(sql, actorId);
  const range = timeframeRange(query.timeframe, query.today);
  const deals = (await policiesFor(sql, people.map((person) => person.id))).filter((row) => {
    if (query.rep && row.agent_id !== query.rep) return false;
    if (query.carrier && row.carrier !== query.carrier) return false;
    if (query.pipeline && row.pipeline_status !== query.pipeline) return false;
    return inRange(row.sold_date || row.created_at.slice(0, 10), range);
  });
  return deals.map((row) => ({
    id: row.id,
    agentId: row.agent_id,
    agentName: people.find((person) => person.id === row.agent_id)?.name || "",
    viewOnly: people.find((person) => person.id === row.agent_id)?.viewOnly ?? true,
    clientName: row.client_name,
    phone: row.phone,
    annualPremium: Number(row.annual_premium || 0),
    carrier: row.carrier,
    product: row.product,
    policyNumber: row.policy_number,
    pipeline: row.pipeline_status || row.status,
    soldDate: (row.sold_date || row.created_at).slice(0, 10),
    effectiveDate: row.effective_date,
  }));
}

export async function listRecruits(sql: Sql, actorId: string) {
  await assertManager(sql, actorId);
  const rows = await sql.all<Recruit>("SELECT * FROM recruits WHERE owner_agent_id = ? ORDER BY name", [actorId]);
  const steps = await sql.all<{ recruit_id: string; title: string; done_at: string | null }>("SELECT recruit_id, title, done_at FROM recruit_steps");
  return rows.map((row) => ({
    ...presentRecruit(row),
    steps: STEPS.map((title) => ({ title, done: Boolean(steps.find((step) => step.recruit_id === row.id && step.title === title && step.done_at)) })),
    progress: steps.filter((step) => step.recruit_id === row.id && step.done_at).length / STEPS.length,
  }));
}

export async function saveRecruit(sql: Sql, actorId: string, input: { id?: string; name: string; email?: string; phone?: string; city?: string; state?: string; stage: string; compLevel?: number; examDate?: string }, now: string) {
  await assertManager(sql, actorId);
  return writeRecruit(sql, actorId, input, now);
}

export async function saveOwnRecruit(sql: Sql, actorId: string, input: { id?: string; name: string; email?: string; phone?: string; city?: string; state?: string; stage: string; compLevel?: number; examDate?: string }, now: string) {
  return writeRecruit(sql, actorId, input, now);
}

export async function pipelineDesk(sql: Sql, actorId: string, fullTree: boolean) {
  const member = await getMembership(sql, actorId);
  const self = await sql.get<Person>("SELECT a.id, a.name, a.email, '' AS team_id, 'agent' AS role, a.comp_level, a.monthly_goal, NULL AS parent_team_id FROM agents a WHERE a.id = ?", [actorId]);
  if (!self) throw new HttpError("That account was not found.", 404);
  const teams = await sql.all<{ id: string; name: string; parent_team_id: string | null }>("SELECT id, name, parent_team_id FROM teams");
  const teamIds = !member ? [] : fullTree ? await descendantTeamIds(sql, member.team_id) : teams.filter((team) => team.parent_team_id === member.team_id).map((team) => team.id);
  let people = await peopleOnTeams(sql, teamIds);
  if (!fullTree) people = people.filter((person) => person.team_id !== member?.team_id);
  if (!people.some((person) => person.id === actorId)) {
    people.unshift({
      ...self,
      team_id: member?.team_id ?? "",
      role: member?.role ?? "agent",
      parent_team_id: member?.team.parent_team_id ?? null,
      team_name: teams.find((team) => team.id === member?.team_id)?.name ?? "",
    });
  }
  const visible = people.map((person) => ({ ...person, viewOnly: person.id !== actorId }));
  const ownerIds = fullTree ? visible.map((person) => person.id) : [actorId];
  const recruits = await recruitsOwnedBy(sql, ownerIds);
  const hierarchy = hierarchyFor(actorId, member?.team_id ?? "", visible, teams, fullTree);
  const deals = await policiesFor(sql, visible.map((person) => person.id));
  return {
    scope: fullTree ? ("full" as const) : ("direct" as const),
    dashboard: {
      recruits: recruits.length,
      downline: visible.filter((person) => person.id !== actorId).length,
      stages: RECRUIT_STAGES.map((stage) => ({ stage, count: recruits.filter((recruit) => recruit.stage === stage).length })),
    },
    recruits,
    agents: visible.map((person) => ({
      id: person.id,
      name: person.name,
      email: person.email,
      role: person.role,
      teamName: person.team_name,
      compLevel: person.comp_level,
      viewOnly: person.viewOnly,
    })),
    hierarchy,
    policies: deals.map((row) => ({
      id: row.id,
      agentId: row.agent_id,
      agentName: visible.find((person) => person.id === row.agent_id)?.name ?? "",
      viewOnly: row.agent_id !== actorId,
      clientName: row.client_name,
      annualPremium: Number(row.annual_premium || 0),
      carrier: row.carrier,
      product: row.product,
      policyNumber: row.policy_number,
      pipeline: row.pipeline_status || row.status,
    })),
  };
}

async function writeRecruit(sql: Sql, actorId: string, input: { id?: string; name: string; email?: string; phone?: string; city?: string; state?: string; stage: string; compLevel?: number; examDate?: string }, now: string) {
  if (!RECRUIT_STAGES.includes(input.stage as (typeof RECRUIT_STAGES)[number])) throw new HttpError("Pick a recruiting stage.", 400);
  const name = input.name.trim();
  if (!name) throw new HttpError("Enter the recruit's name.", 400);
  if (input.id) {
    const existing = await sql.get("SELECT id FROM recruits WHERE id = ? AND owner_agent_id = ?", [input.id, actorId]);
    if (!existing) throw new HttpError("That recruit was not found.", 404);
    await sql.run(
      `UPDATE recruits SET name = ?, email = ?, phone = ?, city = ?, state = ?, stage = ?, comp_level = ?, exam_date = ?, stage_changed_at = ?, updated_at = ?
       WHERE owner_agent_id = ? AND id = ?`,
      [name, input.email?.trim() ?? "", input.phone?.trim() ?? "", input.city?.trim() ?? "", input.state?.trim() ?? "", input.stage, input.compLevel ?? 0, input.examDate || null, now, now, actorId, input.id],
    );
    return input.id;
  }
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO recruits (id, owner_agent_id, name, email, phone, city, state, stage, comp_level, exam_date, stage_changed_at, linked_agent_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [id, actorId, name, input.email?.trim() ?? "", input.phone?.trim() ?? "", input.city?.trim() ?? "", input.state?.trim() ?? "", input.stage, input.compLevel ?? 0, input.examDate || null, now, now, now],
  );
  for (const title of STEPS) {
    await sql.run("INSERT INTO recruit_steps (id, recruit_id, title, done_at) VALUES (?, ?, ?, NULL)", [crypto.randomUUID(), id, title]);
  }
  return id;
}

type ScopedPerson = Person & { team_name: string };

async function peopleOnTeams(sql: Sql, teamIds: string[]) {
  if (!teamIds.length) return [];
  return sql.all<ScopedPerson>(
    `SELECT a.id, a.name, a.email, m.team_id, m.role, a.comp_level, a.monthly_goal, t.parent_team_id, t.name AS team_name
     FROM team_members m JOIN agents a ON a.id = m.agent_id JOIN teams t ON t.id = m.team_id
     WHERE m.team_id IN (${teamIds.map(() => "?").join(", ")})`,
    teamIds,
  );
}

async function recruitsOwnedBy(sql: Sql, ownerIds: string[]) {
  if (!ownerIds.length) return [];
  const rows = await sql.all<Recruit>(
    `SELECT * FROM recruits WHERE owner_agent_id IN (${ownerIds.map(() => "?").join(", ")}) ORDER BY name`,
    ownerIds,
  );
  const steps = await sql.all<{ recruit_id: string; title: string; done_at: string | null }>("SELECT recruit_id, title, done_at FROM recruit_steps");
  return rows.map((row) => ({
    ...presentRecruit(row),
    ownerAgentId: row.owner_agent_id,
    steps: STEPS.map((title) => ({ title, done: Boolean(steps.find((step) => step.recruit_id === row.id && step.title === title && step.done_at)) })),
    progress: steps.filter((step) => step.recruit_id === row.id && step.done_at).length / STEPS.length,
  }));
}

type HierarchyNode = { id: string; name: string; role: string; depth: number; children: HierarchyNode[] };

function hierarchyFor(actorId: string, teamId: string, people: ScopedPerson[], teams: { id: string; parent_team_id: string | null }[], fullTree: boolean): HierarchyNode {
  const actor = people.find((person) => person.id === actorId);
  const walk = (parentTeamId: string, depth: number): HierarchyNode[] => {
    if (!parentTeamId || depth > (fullTree ? 12 : 1)) return [];
    const nodes: HierarchyNode[] = [];
    for (const team of teams.filter((item) => item.parent_team_id === parentTeamId)) {
      for (const person of people.filter((item) => item.team_id === team.id)) {
        nodes.push({
          id: person.id,
          name: person.name,
          role: person.role,
          depth,
          children: person.role === "manager" ? walk(team.id, depth + 1) : [],
        });
      }
    }
    return nodes;
  };
  return {
    id: actor?.id ?? actorId,
    name: actor?.name ?? "",
    role: actor?.role ?? "agent",
    depth: 0,
    children: walk(teamId, 1),
  };
}

async function assertManager(sql: Sql, actorId: string) {
  const member = await getMembership(sql, actorId);
  if (!member || member.role !== "manager") throw new HttpError("Agency HQ is for managers.", 403);
}

type Deal = { id: string; agent_id: string; client_name: string; phone: string; carrier: string; product: string; policy_number: string; pipeline_status: string; status: string; sold_date: string | null; effective_date: string | null; annual_premium: number | null; created_at: string; potential_lapse: number };
type Kpi = { agent_id: string; day: string; dials: number; answers: number; presentations: number; appointments: number; lead_spend: number; deposits: number };
type Recruit = { id: string; owner_agent_id: string; name: string; email: string; phone: string; city: string; state: string; stage: string; comp_level: number; exam_date: string | null; stage_changed_at: string };

async function policiesFor(sql: Sql, ids: string[]) {
  if (!ids.length) return [];
  return sql.all<Deal>(`SELECT id, agent_id, client_name, phone, carrier, product, policy_number, pipeline_status, status, sold_date, effective_date, annual_premium, created_at, potential_lapse FROM policies WHERE agent_id IN (${ids.map(() => "?").join(",")})`, ids);
}

async function kpisFor(sql: Sql, ids: string[]) {
  if (!ids.length) return [];
  return sql.all<Kpi>(`SELECT agent_id, day, dials, answers, presentations, appointments, lead_spend, deposits FROM daily_kpis WHERE agent_id IN (${ids.map(() => "?").join(",")})`, ids);
}

function presentRecruit(row: Recruit) {
  const changed = row.stage_changed_at.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  let cursor = changed;
  let days = 0;
  while (cursor < today) {
    days += 1;
    const [year, month, day] = cursor.split("-").map(Number);
    const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    cursor = next;
  }
  return { id: row.id, name: row.name, email: row.email, phone: row.phone, city: row.city, state: row.state, stage: row.stage, compLevel: row.comp_level, examDate: row.exam_date, daysInStage: days };
}

function previousRange(range: { from: string | null; to: string | null }, timeframe: Timeframe, today: string) {
  if (!range.from || !range.to) return { from: null, to: null };
  const length = Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
  return { from: addDays(range.from, -length), to: addDays(range.from, -1) };
  void timeframe;
  void today;
}

function mondayOf(iso: string) {
  const date = new Date(`${iso}T00:00:00Z`);
  const day = date.getUTCDay();
  return addDays(iso, -(day === 0 ? 6 : day - 1));
}

function lastOfMonth(iso: string) {
  const [year, month] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${iso.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

function lastSellingDays(end: string, count: number) {
  const days: string[] = [];
  let cursor = isSellingDay(end) ? end : previousSellingDay(end);
  while (days.length < count) {
    days.unshift(cursor);
    cursor = previousSellingDay(cursor);
  }
  return days;
}

function mix(deals: Deal[]) {
  const map = new Map<string, number>();
  for (const deal of deals) map.set(deal.carrier, (map.get(deal.carrier) || 0) + Number(deal.annual_premium || 0));
  const total = sum([...map.values()]);
  return [...map.entries()].map(([carrier, amount]) => ({ carrier, amount, share: total ? amount / total : 0 })).sort((a, b) => b.amount - a.amount);
}

function series(deals: Deal[], from: string, to: string) {
  const points: { day: string; actual: number }[] = [];
  let actual = 0;
  let cursor = from;
  while (cursor <= to) {
    actual += sum(deals.filter((row) => (row.sold_date || row.created_at.slice(0, 10)) === cursor).map((row) => Number(row.annual_premium || 0)));
    points.push({ day: cursor, actual });
    cursor = addDays(cursor, 1);
  }
  return points;
}

function sum(values: number[]) {
  return Math.round(values.reduce((total, value) => total + Number(value || 0), 0) * 100) / 100;
}

export { isAtRisk };
