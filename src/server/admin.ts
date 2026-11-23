import { compIsActive, hasProductAccess, type CompAccess } from "../domain/billing";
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
