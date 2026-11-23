import { compIsActive, hasProductAccess, planKind, type CompAccess, type PlanKind } from "../domain/billing";
import { HttpError } from "./repo";
import { DEMO_AGENT_EMAIL } from "./seed";
import { getMembership } from "./teams";
import type { Sql } from "./sql";

export type OwnerConfig = {
  ownerEmails: string[];
  seedEnabled: boolean;
};

export type CompRow = {
  agent_id: string;
  note: string;
  expires_at: string | null;
  granted_by: string;
  granted_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
};

export type DirectoryUser = {
  id: string;
  name: string;
  email: string;
  teamName: string | null;
  teamRole: string | null;
  subscriptionStatus: string;
  access: boolean;
  comp: { active: boolean; note: string; expiresAt: string | null } | null;
};

export type AuditRow = {
  id: string;
  actor_id: string;
  action: string;
  target_id: string;
  note: string;
  created_at: string;
  actor_email?: string;
  target_email?: string;
};

export function isPlatformOwner(email: string, config: OwnerConfig): boolean {
  const normalized = email.trim().toLowerCase();
  if (config.ownerEmails.some((item) => item.trim().toLowerCase() === normalized)) return true;
  return config.seedEnabled && normalized === DEMO_AGENT_EMAIL.toLowerCase();
}

export function assertPlatformOwner(email: string, config: OwnerConfig): void {
  if (!isPlatformOwner(email, config)) throw new HttpError("Only the platform owner can do that.", 403);
}

export async function compMap(sql: Sql): Promise<Map<string, CompAccess | null>> {
  const rows = await sql.all<CompRow>("SELECT * FROM comp_access");
  return new Map(rows.map((row) => [row.agent_id, compInput(row)]));
}

export async function getComp(sql: Sql, agentId: string): Promise<CompRow | undefined> {
  return sql.get<CompRow>("SELECT * FROM comp_access WHERE agent_id = ?", [agentId]);
}

export function compInput(row: Pick<CompRow, "expires_at" | "revoked_at"> | undefined): CompAccess | null {
  if (!row) return null;
  return { expiresAt: row.expires_at, revokedAt: row.revoked_at };
}

export async function productAccess(
  sql: Sql,
  agent: { id: string; subscription_status: string; trial_ends_at: string | null },
  now: string,
): Promise<boolean> {
  const comp = await getComp(sql, agent.id);
  return hasProductAccess({
    subscriptionStatus: agent.subscription_status,
    trialEndsAt: agent.trial_ends_at,
    now,
    comp: compInput(comp),
  });
}

export async function listDirectory(sql: Sql, actorEmail: string, config: OwnerConfig, now: string) {
  assertPlatformOwner(actorEmail, config);
  const rows = await sql.all<{
    id: string;
    name: string;
    email: string;
    subscription_status: string;
    trial_ends_at: string | null;
    team_name: string | null;
    team_role: string | null;
    note: string | null;
    expires_at: string | null;
    revoked_at: string | null;
  }>(
    `SELECT a.id, a.name, a.email, a.subscription_status, a.trial_ends_at,
        t.name AS team_name, m.role AS team_role,
        c.note, c.expires_at, c.revoked_at
     FROM agents a
     LEFT JOIN team_members m ON m.agent_id = a.id
     LEFT JOIN teams t ON t.id = m.team_id
     LEFT JOIN comp_access c ON c.agent_id = a.id
     ORDER BY a.email ASC`,
  );
  const users: DirectoryUser[] = rows.map((row) => {
    const comp = row.note == null && row.expires_at == null && row.revoked_at == null
      ? null
      : { expiresAt: row.expires_at, revokedAt: row.revoked_at };
    const active = compIsActive(comp, now);
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      teamName: row.team_name,
      teamRole: row.team_role,
      subscriptionStatus: row.subscription_status,
      access: hasProductAccess({
        subscriptionStatus: row.subscription_status,
        trialEndsAt: row.trial_ends_at,
        now,
        comp,
      }),
      comp: row.note == null && !row.expires_at && !row.revoked_at
        ? null
        : { active, note: row.note ?? "", expiresAt: row.expires_at },
    };
  });
  const audit = await listAudit(sql);
  return { users, audit };
}

type AccountRow = {
  id: string;
  name: string;
  email: string;
  created_at: string;
  subscription_status: string;
  trial_ends_at: string | null;
  last_sign_in_at: string | null;
  team_id: string | null;
  team_name: string | null;
  team_role: string | null;
  note: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export type AccountRecord = {
  id: string;
  name: string;
  email: string;
  teamId: string | null;
  teamName: string | null;
  teamRole: string | null;
  standing: "comped" | "trial" | "paying" | "preview" | "locked";
  plan: PlanKind;
  planLabel: string;
  subscriptionStatus: string;
  stripeStatus: string | null;
  renewalOrExpiry: string | null;
  signedUpAt: string;
  lastSignInAt: string | null;
  access: boolean;
  comp: { active: boolean; note: string; expiresAt: string | null } | null;
};

const PLAN_LABEL: Record<PlanKind, string> = {
  standard: "$20/mo standard",
  complimentary: "Complimentary",
  trial: "Trial",
  preview: "Preview",
  none: "None",
};

export async function adminOverview(
  sql: Sql,
  actorEmail: string,
  config: OwnerConfig,
  now: string,
  billingMode: "preview" | "stripe",
) {
  assertPlatformOwner(actorEmail, config);
  const accounts = await loadAccounts(sql, now, billingMode);
  const managers = accounts.filter((account) => account.teamRole === "manager").length;
  return {
    accounts: accounts.length,
    active: accounts.filter((account) => account.access).length,
    paying: accounts.filter((account) => account.standing === "paying").length,
    comped: accounts.filter((account) => account.standing === "comped").length,
    trial: accounts.filter((account) => account.standing === "trial").length,
    preview: accounts.filter((account) => account.standing === "preview").length,
    locked: accounts.filter((account) => account.standing === "locked").length,
    managers,
    billingMode,
  };
}

export async function listAccounts(
  sql: Sql,
  actorEmail: string,
  config: OwnerConfig,
  now: string,
  billingMode: "preview" | "stripe",
  query: { q?: string; status?: string },
) {
  assertPlatformOwner(actorEmail, config);
  const needle = (query.q ?? "").trim().toLowerCase();
  const status = query.status ?? "all";
  const accounts = (await loadAccounts(sql, now, billingMode)).filter((account) => {
    const haystack = `${account.name} ${account.email} ${account.teamName ?? ""}`.toLowerCase();
    if (needle && !haystack.includes(needle)) return false;
    if (status === "all" || !status) return true;
    if (status === "active") return account.access;
    if (status === "locked") return account.standing === "locked";
    if (status === "paying") return account.standing === "paying";
    if (status === "comped") return account.standing === "comped";
    if (status === "trial") return account.standing === "trial";
    if (status === "preview") return account.standing === "preview";
    return true;
  });
  return { accounts, billingMode };
}

export async function listSubscriptions(
  sql: Sql,
  actorEmail: string,
  config: OwnerConfig,
  now: string,
  billingMode: "preview" | "stripe",
) {
  assertPlatformOwner(actorEmail, config);
  const accounts = await loadAccounts(sql, now, billingMode);
  return {
    billingMode,
    subscriptions: accounts.map((account) => ({
      id: account.id,
      name: account.name,
      email: account.email,
      plan: account.plan,
      planLabel: account.planLabel,
      status: account.subscriptionStatus,
      stripeStatus: account.stripeStatus,
      renewalOrExpiry: account.renewalOrExpiry,
      access: account.access,
    })),
  };
}

export async function listManagers(sql: Sql, actorEmail: string, config: OwnerConfig, now: string, billingMode: "preview" | "stripe") {
  assertPlatformOwner(actorEmail, config);
  const accounts = await loadAccounts(sql, now, billingMode);
  const counts = await sql.all<{ agent_id: string; policies: number; at_risk: number; pending: number }>(
    `SELECT agent_id,
        COUNT(*) AS policies,
        COALESCE(SUM(CASE WHEN status IN ('Initial premium failed', 'Lapsed') OR (status = 'Active' AND potential_lapse = 1) THEN 1 ELSE 0 END), 0) AS at_risk,
        COALESCE(SUM(CASE WHEN status = 'Pending issuance' THEN 1 ELSE 0 END), 0) AS pending
     FROM policies
     GROUP BY agent_id`,
  );
  const byAgent = new Map(counts.map((row) => [row.agent_id, row]));
  const managers = accounts
    .filter((account) => account.teamRole === "manager")
    .map((manager) => ({
      id: manager.id,
      name: manager.name,
      email: manager.email,
      teamId: manager.teamId,
      teamName: manager.teamName,
      planLabel: manager.planLabel,
      standing: manager.standing,
      downline: accounts
        .filter((account) => account.teamId === manager.teamId && account.teamRole === "agent")
        .map((agent) => {
          const tally = byAgent.get(agent.id);
          return {
            id: agent.id,
            name: agent.name,
            email: agent.email,
            standing: agent.standing,
            planLabel: agent.planLabel,
            policies: tally?.policies ?? 0,
            atRisk: tally?.at_risk ?? 0,
            pending: tally?.pending ?? 0,
          };
        }),
    }));
  return { managers };
}

export async function listAuditLog(sql: Sql, actorEmail: string, config: OwnerConfig, action?: string) {
  assertPlatformOwner(actorEmail, config);
  const rows = await listAudit(sql);
  const filtered = action && action !== "all" ? rows.filter((row) => row.action === action) : rows;
  return { audit: filtered };
}

async function loadAccounts(sql: Sql, now: string, billingMode: "preview" | "stripe"): Promise<AccountRecord[]> {
  const rows = await sql.all<AccountRow>(
    `SELECT a.id, a.name, a.email, a.created_at, a.subscription_status, a.trial_ends_at,
        s.signed_in_at AS last_sign_in_at,
        t.id AS team_id, t.name AS team_name, m.role AS team_role,
        c.note, c.expires_at, c.revoked_at
     FROM agents a
     LEFT JOIN agent_sign_ins s ON s.agent_id = a.id
     LEFT JOIN team_members m ON m.agent_id = a.id
     LEFT JOIN teams t ON t.id = m.team_id
     LEFT JOIN comp_access c ON c.agent_id = a.id
     ORDER BY a.created_at DESC`,
  );
  return rows.map((row) => toAccount(row, now, billingMode));
}

function toAccount(row: AccountRow, now: string, billingMode: "preview" | "stripe"): AccountRecord {
  const hasCompRow = !(row.note == null && row.expires_at == null && row.revoked_at == null);
  const comp = hasCompRow ? { expiresAt: row.expires_at, revokedAt: row.revoked_at } : null;
  const plan = planKind({
    subscriptionStatus: row.subscription_status,
    trialEndsAt: row.trial_ends_at,
    now,
    comp,
    billingMode,
  });
  const access = hasProductAccess({
    subscriptionStatus: row.subscription_status,
    trialEndsAt: row.trial_ends_at,
    now,
    comp,
  });
  const standing = standingFor(plan);
  const renewalOrExpiry =
    plan === "complimentary"
      ? row.expires_at
      : plan === "trial"
        ? row.trial_ends_at
        : null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    teamId: row.team_id,
    teamName: row.team_name,
    teamRole: row.team_role,
    standing,
    plan,
    planLabel: PLAN_LABEL[plan],
    subscriptionStatus: row.subscription_status,
    stripeStatus: billingMode === "stripe" ? row.subscription_status : null,
    renewalOrExpiry,
    signedUpAt: row.created_at,
    lastSignInAt: row.last_sign_in_at,
    access,
    comp: hasCompRow ? { active: compIsActive(comp, now), note: row.note ?? "", expiresAt: row.expires_at } : null,
  };
}

function standingFor(plan: PlanKind): AccountRecord["standing"] {
  if (plan === "complimentary") return "comped";
  if (plan === "trial") return "trial";
  if (plan === "standard") return "paying";
  if (plan === "preview") return "preview";
  return "locked";
}

export async function grantComp(
  sql: Sql,
  actor: { id: string; email: string },
  targetId: string,
  input: { note?: string; expiresAt?: string | null },
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const target = await sql.get<{ id: string }>("SELECT id FROM agents WHERE id = ?", [targetId]);
  if (!target) throw new HttpError("That person was not found.", 404);
  const note = cleanNote(input.note);
  const expiresAt = normalizeExpiry(input.expiresAt, now);
  const existing = await getComp(sql, targetId);
  if (existing) {
    await sql.run(
      `UPDATE comp_access SET note = ?, expires_at = ?, granted_by = ?, granted_at = ?, revoked_at = NULL, revoked_by = NULL WHERE agent_id = ?`,
      [note, expiresAt, actor.id, now, targetId],
    );
  } else {
    await sql.run(
      `INSERT INTO comp_access (agent_id, note, expires_at, granted_by, granted_at, revoked_at, revoked_by)
       VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
      [targetId, note, expiresAt, actor.id, now],
    );
  }
  await writeAudit(sql, actor.id, "grant", targetId, note, now);
  return listDirectory(sql, actor.email, config, now);
}

export async function revokeComp(
  sql: Sql,
  actor: { id: string; email: string },
  targetId: string,
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const existing = await getComp(sql, targetId);
  if (!existing || existing.revoked_at) throw new HttpError("That person does not have complimentary access.", 404);
  await sql.run("UPDATE comp_access SET revoked_at = ?, revoked_by = ? WHERE agent_id = ?", [now, actor.id, targetId]);
  await writeAudit(sql, actor.id, "revoke", targetId, existing.note, now);
  return listDirectory(sql, actor.email, config, now);
}

export async function promoteManager(
  sql: Sql,
  actor: { id: string; email: string },
  targetId: string,
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const member = await getMembership(sql, targetId);
  if (!member) throw new HttpError("That person needs a team before they can be a manager.", 400);
  if (member.role !== "manager") {
    await sql.run("UPDATE team_members SET role = 'manager' WHERE agent_id = ? AND team_id = ?", [targetId, member.team_id]);
    await writeAudit(sql, actor.id, "make_manager", targetId, member.team.name, now);
  }
  return listDirectory(sql, actor.email, config, now);
}

async function listAudit(sql: Sql): Promise<AuditRow[]> {
  return sql.all<AuditRow>(
    `SELECT l.id, l.actor_id, l.action, l.target_id, l.note, l.created_at,
        actor.email AS actor_email, target.email AS target_email
     FROM admin_audit l
     LEFT JOIN agents actor ON actor.id = l.actor_id
     LEFT JOIN agents target ON target.id = l.target_id
     ORDER BY l.created_at DESC LIMIT 50`,
  );
}

async function writeAudit(sql: Sql, actorId: string, action: string, targetId: string, note: string, now: string) {
  await sql.run(
    "INSERT INTO admin_audit (id, actor_id, action, target_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [crypto.randomUUID(), actorId, action, targetId, note, now],
  );
}

function cleanNote(value: string | undefined): string {
  const note = (value ?? "").replace(/[\r\n\t]/g, " ").trim();
  if (note.length > 500) throw new HttpError("The note is too long.", 400);
  return note;
}

function normalizeExpiry(value: string | null | undefined, now: string): string | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000Z` : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) throw new HttpError("Expiry date is not valid.", 400);
  if (parsed.toISOString() <= now) throw new HttpError("Expiry has to be in the future.", 400);
  return parsed.toISOString();
}
