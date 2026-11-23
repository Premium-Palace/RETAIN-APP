import { inRange, timeframeRange, type Timeframe } from "../domain/pipeline";
import { addDays } from "../domain/values";
import { downline } from "./agency";
import { HttpError } from "./repo";
import type { Sql } from "./sql";

const STATUSES = ["Underwriting", "Approved", "Issue Paid", "Cancelled"] as const;
type Status = (typeof STATUSES)[number];

type Row = {
  id: string;
  agent_id: string;
  client_name: string;
  phone: string;
  carrier: string;
  product: string;
  policy_number: string;
  pipeline_status: string;
  status: string;
  sold_date: string | null;
  effective_date: string | null;
  annual_premium: number | null;
  approved_at: string | null;
  issue_paid_at: string | null;
  created_at: string;
};

export async function myPipeline(
  sql: Sql,
  actorId: string,
  input: { view: "mine" | "downline"; manager: boolean; timeframe: Timeframe; today: string; from?: string; to?: string; agentId?: string },
) {
  if (input.view === "downline" && !input.manager) throw new HttpError("My Downline is for managers and owners.", 403);
  const people = input.view === "downline" ? await downline(sql, actorId) : await downline(sql, actorId).then((rows) => rows.filter((person) => person.id === actorId));
  const range = timeframeRange(input.timeframe, input.today, { from: input.from, to: input.to });
  const deals = (await policiesFor(sql, people.map((person) => person.id))).filter((row) => inRange((row.sold_date || row.created_at).slice(0, 10), range));
  const presented = deals.map((row) => present(row, people, input.today));
  const visible = input.agentId ? presented.filter((row) => row.agentId === input.agentId) : presented;
  const active = presented.filter((row) => row.pipeline !== "Cancelled");
  const premium = sum(active.map((row) => row.annualPremium));
  return {
    view: input.view,
    canSeeDownline: input.manager,
    summary: {
      premium,
      deals: active.length,
      averagePremium: active.length ? Math.round((premium / active.length) * 100) / 100 : 0,
      byStatus: STATUSES.map((status) => {
        const rows = presented.filter((row) => row.pipeline === status);
        return { status, count: rows.length, premium: sum(rows.map((row) => row.annualPremium)) };
      }),
    },
    attention: presented.filter((row) => row.needsAttention),
    series: chart(presented, range, input.today),
    agents: people
      .map((person) => {
        const mine = presented.filter((row) => row.agentId === person.id);
        return {
          id: person.id,
          name: person.name,
          viewOnly: person.viewOnly,
          submitted: mine.length,
          underwriting: mine.filter((row) => row.pipeline === "Underwriting").length,
          approved: mine.filter((row) => row.pipeline === "Approved").length,
          issuePaid: mine.filter((row) => row.pipeline === "Issue Paid").length,
          cancelled: mine.filter((row) => row.pipeline === "Cancelled").length,
          premium: sum(mine.filter((row) => row.pipeline !== "Cancelled").map((row) => row.annualPremium)),
        };
      })
      .sort((a, b) => b.premium - a.premium),
    policies: visible.sort((a, b) => b.soldDate.localeCompare(a.soldDate)),
  };
}

function present(row: Row, people: { id: string; name: string; viewOnly: boolean }[], today: string) {
  const pipeline = (STATUSES as readonly string[]).includes(row.pipeline_status) ? (row.pipeline_status as Status) : "Underwriting";
  const started = statusStart(row, pipeline);
  const daysInStatus = daysBetween(started, today);
  return {
    id: row.id,
    agentId: row.agent_id,
    agentName: people.find((person) => person.id === row.agent_id)?.name ?? "",
    viewOnly: people.find((person) => person.id === row.agent_id)?.viewOnly ?? true,
    clientName: row.client_name,
    phone: row.phone,
    carrier: row.carrier,
    product: row.product,
    policyNumber: row.policy_number,
    pipeline,
    soldDate: (row.sold_date || row.created_at).slice(0, 10),
    effectiveDate: row.effective_date,
    annualPremium: Number(row.annual_premium || 0),
    daysInStatus,
    needsAttention: pipeline === "Approved" && daysBetween((row.approved_at || row.sold_date || row.created_at).slice(0, 10), today) >= 15,
  };
}

function statusStart(row: Row, pipeline: Status) {
  if (pipeline === "Approved") return (row.approved_at || row.sold_date || row.created_at).slice(0, 10);
  if (pipeline === "Issue Paid") return (row.issue_paid_at || row.approved_at || row.sold_date || row.created_at).slice(0, 10);
  return (row.sold_date || row.created_at).slice(0, 10);
}

function daysBetween(from: string, to: string) {
  const start = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

function chart(rows: { soldDate: string; annualPremium: number; pipeline: string }[], range: { from: string | null; to: string | null }, today: string) {
  const to = range.to || today;
  const from = range.from || addDays(to, -29);
  const points: { day: string; premium: number }[] = [];
  let cursor = from;
  while (cursor <= to && points.length < 62) {
    const premium = sum(rows.filter((row) => row.pipeline !== "Cancelled" && row.soldDate === cursor).map((row) => row.annualPremium));
    points.push({ day: cursor, premium });
    cursor = addDays(cursor, 1);
  }
  return points;
}

async function policiesFor(sql: Sql, ids: string[]) {
  if (!ids.length) return [];
  return sql.all<Row>(
    `SELECT id, agent_id, client_name, phone, carrier, product, policy_number, pipeline_status, status, sold_date, effective_date, annual_premium, approved_at, issue_paid_at, created_at
     FROM policies WHERE agent_id IN (${ids.map(() => "?").join(",")})`,
    ids,
  );
}

function sum(values: number[]) {
  return Math.round(values.reduce((total, value) => total + Number(value || 0), 0) * 100) / 100;
}

type Person = { id: string; name: string; team_id: string; team_name: string; role: string; parent_team_id: string | null };

export async function platformDesk(sql: Sql, input: { timeframe: Timeframe; today: string; from?: string; to?: string; teamId?: string; agentId?: string }) {
  const people = await sql.all<Person>(
    `SELECT a.id, a.name, COALESCE(m.team_id, '') AS team_id, COALESCE(t.name, '') AS team_name, COALESCE(m.role, 'agent') AS role, t.parent_team_id
     FROM agents a
     LEFT JOIN team_members m ON m.agent_id = a.id
     LEFT JOIN teams t ON t.id = m.team_id
     ORDER BY a.name`,
  );
  const teams = await sql.all<{ id: string; name: string; parent_team_id: string | null }>("SELECT id, name, parent_team_id FROM teams ORDER BY name");
  const teamIds = input.teamId ? descendantIds(teams, input.teamId) : null;
  const scoped = people.filter((person) => !teamIds || teamIds.includes(person.team_id));
  const range = timeframeRange(input.timeframe, input.today, { from: input.from, to: input.to });
  const deals = (await policiesFor(sql, scoped.map((person) => person.id))).filter((row) => inRange((row.sold_date || row.created_at).slice(0, 10), range));
  const presented = deals.map((row) => present(row, scoped.map((person) => ({ id: person.id, name: person.name, viewOnly: true })), input.today));
  const visible = input.agentId ? presented.filter((row) => row.agentId === input.agentId) : presented;
  const recruits = scoped.length
    ? await sql.all<{ id: string; name: string; stage: string; owner_agent_id: string }>(
        `SELECT id, name, stage, owner_agent_id FROM recruits WHERE owner_agent_id IN (${scoped.map(() => "?").join(",")}) ORDER BY name`,
        scoped.map((person) => person.id),
      )
    : [];
  return {
    teams: teams.map((team) => ({ id: team.id, name: team.name })),
    agents: scoped.map((person) => ({
      id: person.id,
      name: person.name,
      teamName: person.team_name,
      role: person.role,
      submitted: presented.filter((row) => row.agentId === person.id).length,
      premium: sum(presented.filter((row) => row.agentId === person.id && row.pipeline !== "Cancelled").map((row) => row.annualPremium)),
    })),
    summary: {
      premium: sum(visible.filter((row) => row.pipeline !== "Cancelled").map((row) => row.annualPremium)),
      byStatus: STATUSES.map((status) => ({ status, count: visible.filter((row) => row.pipeline === status).length })),
    },
    policies: visible,
    recruits: recruits.map((row) => ({ ...row, owner: scoped.find((person) => person.id === row.owner_agent_id)?.name ?? "" })),
    hierarchy: teamTree(teams.filter((team) => !teamIds || teamIds.includes(team.id)), scoped, null, 0),
  };
}

function descendantIds(teams: { id: string; parent_team_id: string | null }[], rootId: string) {
  const ids = [rootId];
  let added = true;
  while (added) {
    added = false;
    for (const team of teams) {
      if (team.parent_team_id && ids.includes(team.parent_team_id) && !ids.includes(team.id)) {
        ids.push(team.id);
        added = true;
      }
    }
  }
  return ids;
}

function teamTree(teams: { id: string; name: string; parent_team_id: string | null }[], people: Person[], parentId: string | null, depth: number): { id: string; name: string; depth: number; people: string[]; children: ReturnType<typeof teamTree> }[] {
  return teams
    .filter((team) => (team.parent_team_id ?? null) === parentId)
    .map((team) => ({
      id: team.id,
      name: team.name,
      depth,
      people: people.filter((person) => person.team_id === team.id).map((person) => person.name),
      children: teamTree(teams, people, team.id, depth + 1),
    }));
}
