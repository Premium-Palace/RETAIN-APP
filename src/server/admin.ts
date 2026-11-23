import { compIsActive, hasProductAccess, planKind, type CompAccess, type PlanKind } from "../domain/billing";
import { hashPassword } from "./passwords";
import { HttpError, getAgentByEmail } from "./repo";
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
  old_value?: string;
  new_value?: string;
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
  disabled: number;
  team_id: string | null;
  team_name: string | null;
  team_parent_id: string | null;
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
  teamParentId: string | null;
  teamRole: string | null;
  standing: "comped" | "trial" | "paying" | "preview" | "locked" | "disabled";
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
    teams: groupTeams(accounts),
    unassigned: accounts
      .filter((account) => !account.teamId)
      .map((account) => ({
        id: account.id,
        name: account.name,
        email: account.email,
        standing: account.standing,
        planLabel: account.planLabel,
      })),
  };
}

function groupTeams(accounts: AccountRecord[]) {
  return accounts
    .filter((account) => account.teamRole === "manager" && account.teamId)
    .map((manager) => ({
      id: manager.id,
      name: manager.name,
      email: manager.email,
      teamId: manager.teamId,
      teamName: manager.teamName,
      teamParentId: manager.teamParentId,
      standing: manager.standing,
      planLabel: manager.planLabel,
      downline: accounts
        .filter((account) => account.teamId === manager.teamId && account.teamRole === "agent")
        .map((agent) => ({
          id: agent.id,
          name: agent.name,
          email: agent.email,
          standing: agent.standing,
          planLabel: agent.planLabel,
        })),
    }));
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
    if (status === "disabled") return account.standing === "disabled";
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
      teamParentId: manager.teamParentId,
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
        s.signed_in_at AS last_sign_in_at, a.disabled,
        t.id AS team_id, t.name AS team_name, t.parent_team_id AS team_parent_id, m.role AS team_role,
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
    disabled: Boolean(row.disabled),
  });
  const standing = row.disabled ? "disabled" : standingFor(plan);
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
    teamParentId: row.team_parent_id,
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
    `SELECT l.id, l.actor_id, l.action, l.target_id, l.note, l.old_value, l.new_value, l.created_at,
        actor.email AS actor_email, target.email AS target_email
     FROM admin_audit l
     LEFT JOIN agents actor ON actor.id = l.actor_id
     LEFT JOIN agents target ON target.id = l.target_id
     ORDER BY l.created_at DESC LIMIT 50`,
  );
}

async function writeAudit(sql: Sql, actorId: string, action: string, targetId: string, note: string, now: string, oldValue = "", newValue = "") {
  await sql.run(
    "INSERT INTO admin_audit (id, actor_id, action, target_id, note, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [crypto.randomUUID(), actorId, action, targetId, note, oldValue, newValue, now],
  );
}

function cleanNote(value: string | undefined): string {
  const note = (value ?? "").replace(/[\r\n\t]/g, " ").trim();
  if (note.length > 500) throw new HttpError("The note is too long.", 400);
  return note;
}

export type AccountDetail = AccountRecord & {
  phone: string;
  disabled: boolean;
  emailNeedsReview: boolean;
  planLabel: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  cancelAtPeriodEnd: boolean;
  audit: AuditRow[];
};

export async function getAccountDetail(
  sql: Sql,
  actorEmail: string,
  config: OwnerConfig,
  accountId: string,
  now: string,
  billingMode: "preview" | "stripe",
): Promise<AccountDetail> {
  assertPlatformOwner(actorEmail, config);
  const row = await sql.get<AccountRow & { phone: string; stripe_customer_id: string | null; stripe_subscription_id: string | null; cancel_at_period_end: number; email_needs_review: number; plan_label: string }>(
    `SELECT a.id, a.name, a.email, a.phone, a.created_at, a.subscription_status, a.trial_ends_at, a.disabled,
        a.email_needs_review, a.plan_label,
        a.stripe_customer_id, a.stripe_subscription_id, a.cancel_at_period_end,
        s.signed_in_at AS last_sign_in_at,
        t.id AS team_id, t.name AS team_name, t.parent_team_id AS team_parent_id, m.role AS team_role,
        c.note, c.expires_at, c.revoked_at
     FROM agents a
     LEFT JOIN agent_sign_ins s ON s.agent_id = a.id
     LEFT JOIN team_members m ON m.agent_id = a.id
     LEFT JOIN teams t ON t.id = m.team_id
     LEFT JOIN comp_access c ON c.agent_id = a.id
     WHERE a.id = ?`,
    [accountId],
  );
  if (!row) throw new HttpError("That account was not found.", 404);
  const account = toAccount(row, now, billingMode);
  const audit = (await listAudit(sql)).filter((item) => item.target_id === accountId);
  return {
    ...account,
    phone: row.phone,
    disabled: Boolean(row.disabled),
    emailNeedsReview: Boolean(row.email_needs_review),
    planLabel: row.plan_label || account.planLabel,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    audit,
  };
}

export async function updateAccountProfile(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  input: { name: string; email: string; phone: string },
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (!name) throw new HttpError("Enter a name.", 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError("Enter a valid email.", 400);
  const existing = await getAgentByEmail(sql, email);
  if (existing && existing.id !== accountId) throw new HttpError("That email is already in use.", 409);
  const current = await mustAccount(sql, accountId);
  const emailChanged = current.email.toLowerCase() !== email;
  await sql.run(
    "UPDATE agents SET name = ?, email = ?, phone = ?, email_needs_review = ?, updated_at = ? WHERE id = ?",
    [name, email, phone, emailChanged ? 1 : current.email_needs_review, now, accountId],
  );
  await writeAudit(
    sql,
    actor.id,
    "update_profile",
    accountId,
    emailChanged ? "Email changed and flagged for review" : "Profile updated",
    now,
    JSON.stringify({ name: current.name, email: current.email, phone: current.phone }),
    JSON.stringify({ name, email, phone }),
  );
}

export async function setAccountRole(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  input: { role: "agent" | "manager"; teamId: string | null },
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const current = await mustAccount(sql, accountId);
  if (input.role === "agent" || !input.teamId) await assertKeepsOwner(sql, config, current, "demote");
  if (!input.teamId) {
    await sql.run("DELETE FROM team_members WHERE agent_id = ?", [accountId]);
    await writeAudit(sql, actor.id, "remove_team", accountId, "Removed from team", now);
    return;
  }
  const team = await sql.get<{ id: string; name: string }>("SELECT id, name FROM teams WHERE id = ?", [input.teamId]);
  if (!team) throw new HttpError("That team was not found.", 404);
  if (input.role === "manager") {
    // A manager seat is allowed.
  } else if (input.role !== "agent") {
    throw new HttpError("Role must be agent or manager.", 400);
  }
  const member = await sql.get("SELECT agent_id FROM team_members WHERE agent_id = ?", [accountId]);
  if (member) {
    await sql.run("UPDATE team_members SET team_id = ?, role = ? WHERE agent_id = ?", [team.id, input.role, accountId]);
  } else {
    await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, ?, ?)", [team.id, accountId, input.role, now]);
  }
  await writeAudit(sql, actor.id, "set_role", accountId, `${input.role} on ${team.name}`, now);
}

export async function setAccountDisabled(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  disabled: boolean,
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const current = await mustAccount(sql, accountId);
  if (disabled) await assertKeepsOwner(sql, config, current, "disable");
  await sql.run("UPDATE agents SET disabled = ?, updated_at = ? WHERE id = ?", [disabled ? 1 : 0, now, accountId]);
  await writeAudit(sql, actor.id, disabled ? "disable_account" : "enable_account", accountId, current.email, now);
}

export async function setAccountTrial(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  input: { action: "extend" | "reset"; endsAt?: string | null },
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  await mustAccount(sql, accountId);
  if (input.action === "reset") {
    await sql.run(
      `UPDATE agents SET trial_ends_at = NULL,
         subscription_status = CASE WHEN subscription_status = 'trialing' THEN 'inactive' ELSE subscription_status END,
         updated_at = ? WHERE id = ?`,
      [now, accountId],
    );
    await writeAudit(sql, actor.id, "reset_trial", accountId, "Trial cleared", now);
    return;
  }
  const endsAt = normalizeExpiry(input.endsAt, now);
  if (!endsAt) throw new HttpError("Choose a trial end date.", 400);
  await sql.run(
    `UPDATE agents SET trial_ends_at = ?,
       subscription_status = CASE WHEN subscription_status = 'active' THEN subscription_status ELSE 'trialing' END,
       updated_at = ? WHERE id = ?`,
    [endsAt, now, accountId],
  );
  await writeAudit(sql, actor.id, "extend_trial", accountId, endsAt, now);
}

export async function listSessionTokens(sql: Sql, accountId: string): Promise<string[]> {
  const rows = await sql.all<{ token: string }>("SELECT token FROM agent_sessions WHERE agent_id = ?", [accountId]);
  return rows.map((row) => row.token);
}

export async function clearSessionRows(sql: Sql, accountId: string) {
  await sql.run("DELETE FROM agent_sessions WHERE agent_id = ?", [accountId]);
}

export async function recordForcedSignOut(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const current = await mustAccount(sql, accountId);
  await writeAudit(sql, actor.id, "force_sign_out", accountId, current.email, now);
}

export async function createPasswordResetLink(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  now: string,
  config: OwnerConfig,
  appUrl: string,
) {
  assertPlatformOwner(actor.email, config);
  const current = await mustAccount(sql, accountId);
  const token = [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const expiresAt = new Date(new Date(now).getTime() + 24 * 60 * 60 * 1000).toISOString();
  await sql.run(
    "INSERT INTO password_resets (id, agent_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    [crypto.randomUUID(), accountId, await sha256(token), expiresAt, now],
  );
  await writeAudit(sql, actor.id, "reset_link", accountId, current.email, now);
  return { url: `${appUrl.replace(/\/$/, "")}/reset-password/${token}`, expiresAt };
}

export async function consumePasswordReset(sql: Sql, token: string, password: string, now: string) {
  if (password.length < 10) throw new HttpError("Use at least 10 characters for the password.", 400);
  const row = await sql.get<{ id: string; agent_id: string; expires_at: string; used_at: string | null }>(
    "SELECT id, agent_id, expires_at, used_at FROM password_resets WHERE token_hash = ?",
    [await sha256(token)],
  );
  if (!row || row.used_at || row.expires_at <= now) throw new HttpError("This reset link is no longer valid.", 400);
  await sql.run("UPDATE agents SET password_hash = ?, updated_at = ? WHERE id = ?", [await hashPassword(password), now, row.agent_id]);
  await sql.run("UPDATE password_resets SET used_at = ? WHERE id = ?", [now, row.id]);
}

export async function setAccountPlan(
  sql: Sql,
  actor: { id: string; email: string },
  accountId: string,
  planLabel: string,
  now: string,
  config: OwnerConfig,
) {
  assertPlatformOwner(actor.email, config);
  const current = await mustAccount(sql, accountId);
  const next = planLabel.trim().slice(0, 80);
  if (!next) throw new HttpError("Choose a plan label.", 400);
  await sql.run("UPDATE agents SET plan_label = ?, updated_at = ? WHERE id = ?", [next, now, accountId]);
  await writeAudit(sql, actor.id, "change_plan", accountId, "Plan label updated. No card data is stored.", now, current.plan_label, next);
}

export async function markSubscriptionCancelFlag(sql: Sql, accountId: string, cancel: boolean, now: string) {
  await sql.run("UPDATE agents SET cancel_at_period_end = ?, updated_at = ? WHERE id = ?", [cancel ? 1 : 0, now, accountId]);
}

export async function requireStripeSubscription(
  sql: Sql,
  actorEmail: string,
  accountId: string,
  config: OwnerConfig,
  billingMode: "preview" | "stripe",
  stripeReady: boolean,
) {
  assertPlatformOwner(actorEmail, config);
  if (billingMode !== "stripe" || !stripeReady) {
    throw new HttpError("Stripe changes stay off in preview mode. They run only with a test key.", 400);
  }
  const agent = await mustAccount(sql, accountId);
  if (!agent.stripe_subscription_id) throw new HttpError("This account has no Stripe subscription.", 400);
  return agent.stripe_subscription_id;
}

async function mustAccount(sql: Sql, accountId: string) {
  const row = await sql.get<{ id: string; name: string; email: string; phone: string; disabled: number; email_needs_review: number; plan_label: string; stripe_subscription_id: string | null }>(
    "SELECT id, name, email, phone, disabled, email_needs_review, plan_label, stripe_subscription_id FROM agents WHERE id = ?",
    [accountId],
  );
  if (!row) throw new HttpError("That account was not found.", 404);
  return row;
}

async function assertKeepsOwner(
  sql: Sql,
  config: OwnerConfig,
  target: { id: string; email: string },
  action: "disable" | "demote",
) {
  if (!isPlatformOwner(target.email, config)) return;
  const rows = await sql.all<{ id: string; email: string; disabled: number }>("SELECT id, email, disabled FROM agents");
  const others = rows.filter((row) => row.id !== target.id && !row.disabled && isPlatformOwner(row.email, config));
  if (others.length > 0) return;
  throw new HttpError(
    action === "disable" ? "The last platform owner cannot be disabled." : "The last platform owner cannot be demoted.",
    400,
  );
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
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
