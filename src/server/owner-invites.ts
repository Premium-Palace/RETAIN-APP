import { DEFAULT_AGENCY_LABEL } from "../domain/brand";
import { assertPlatformOwner, type OwnerConfig } from "./admin";
import { HttpError, getAgent } from "./repo";
import { createChildTeam, createTeam, getMembership, getTeam, placeOnTeam, toPublicBrand, type TeamRow } from "./teams";
import type { Sql } from "./sql";

export type InviteRole = "agent" | "manager";
export type CompKind = "none" | "forever" | "until";
export type InviteStatus = "active" | "expired" | "used up" | "revoked";

type InviteRow = {
  id: string;
  token: string;
  label: string;
  role: string;
  upline_agent_id: string;
  comp_kind: string;
  comp_until: string | null;
  max_uses: number | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_by: string;
  created_at: string;
};

export function newInviteToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function inviteStatus(row: { revoked_at: string | null; expires_at: string | null; max_uses: number | null }, uses: number, now: string): InviteStatus {
  if (row.revoked_at) return "revoked";
  if (row.expires_at && row.expires_at <= now) return "expired";
  if (row.max_uses != null && uses >= Number(row.max_uses)) return "used up";
  return "active";
}

export async function createOwnerInvite(
  sql: Sql,
  actor: { id: string; email: string },
  input: { label: string; role: string; uplineAgentId?: string; comp: string; compUntil?: string | null; maxUses?: number | null; expiresAt?: string | null },
  now: string,
  config: OwnerConfig,
  appUrl: string,
) {
  assertPlatformOwner(actor.email, config);
  const label = input.label.replace(/[\r\n\t]/g, " ").trim();
  if (!label || label.length > 80) throw new HttpError("Enter a label of 80 characters or fewer.", 400);
  if (input.role !== "agent" && input.role !== "manager") throw new HttpError("Role must be agent or manager.", 400);
  const comp = input.comp === "forever" || input.comp === "until" ? input.comp : input.comp === "none" ? "none" : null;
  if (!comp) throw new HttpError("Choose complimentary access: none, forever, or until a date.", 400);
  const compUntil = comp === "until" ? futureDate(input.compUntil, now) : null;
  if (comp === "until" && !compUntil) throw new HttpError("Choose the date complimentary access ends.", 400);
  const maxUses = input.maxUses == null || input.maxUses === ("" as unknown) ? null : Number(input.maxUses);
  if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1)) throw new HttpError("Max uses has to be a whole number of at least 1.", 400);
  const expiresAt = input.expiresAt ? futureDate(input.expiresAt, now) : null;
  const uplineId = input.uplineAgentId?.trim() || actor.id;
  await teamForUpline(sql, uplineId, actor.id, now);
  const id = crypto.randomUUID();
  const token = newInviteToken();
  await sql.run(
    `INSERT INTO owner_invites (
      id, token, label, role, upline_agent_id, comp_kind, comp_until, max_uses, expires_at, revoked_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [id, token, label, input.role, uplineId, comp, compUntil, maxUses, expiresAt, actor.id, now],
  );
  return present(await mustInvite(sql, id), 0, now, appUrl);
}

export async function listOwnerInvites(sql: Sql, actorEmail: string, config: OwnerConfig, now: string, appUrl: string) {
  assertPlatformOwner(actorEmail, config);
  const rows = await sql.all<InviteRow>("SELECT * FROM owner_invites ORDER BY created_at DESC");
  const invites = [];
  for (const row of rows) {
    const uses = await useCount(sql, row.id);
    invites.push(present(row, uses, now, appUrl));
  }
  const owner = await sql.get<{ id: string }>("SELECT id FROM agents WHERE email = ?", [actorEmail]);
  const uplines = owner ? await uplineChoices(sql, owner.id, now) : [];
  return { invites, uplines };
}

export async function getOwnerInvite(sql: Sql, actorEmail: string, config: OwnerConfig, id: string, now: string, appUrl: string) {
  assertPlatformOwner(actorEmail, config);
  const row = await mustInvite(sql, id);
  const uses = await useCount(sql, id);
  const joiners = await sql.all<{ id: string; name: string; email: string; created_at: string }>(
    `SELECT a.id, a.name, a.email, u.created_at
     FROM owner_invite_uses u JOIN agents a ON a.id = u.agent_id
     WHERE u.invite_id = ? ORDER BY u.created_at DESC`,
    [id],
  );
  return {
    ...present(row, uses, now, appUrl),
    joiners: joiners.map((joiner) => ({ id: joiner.id, name: joiner.name, email: joiner.email, joinedAt: joiner.created_at })),
  };
}

export async function revokeOwnerInvite(sql: Sql, actor: { id: string; email: string }, id: string, now: string, config: OwnerConfig) {
  assertPlatformOwner(actor.email, config);
  const row = await mustInvite(sql, id);
  if (!row.revoked_at) {
    await sql.run("UPDATE owner_invites SET revoked_at = ? WHERE id = ?", [now, id]);
  }
  return { ok: true };
}

export async function previewOwnerInvite(sql: Sql, token: string, now: string) {
  const row = await sql.get<InviteRow>("SELECT * FROM owner_invites WHERE token = ?", [token]);
  if (!row) throw new HttpError("That invite was not found.", 404);
  const uses = await useCount(sql, row.id);
  const status = inviteStatus(row, uses, now);
  const uplineTeam = await teamForUpline(sql, row.upline_agent_id, row.created_by, now);
  const brand = toPublicBrand(uplineTeam);
  return {
    label: row.label,
    role: row.role,
    teamName: uplineTeam.name,
    appName: brand.appName,
    brand,
    status,
    comp: row.comp_kind,
  };
}

export async function acceptOwnerInvite(sql: Sql, agentId: string, token: string, now: string) {
  const row = await sql.get<InviteRow>("SELECT * FROM owner_invites WHERE token = ?", [token]);
  if (!row) throw new HttpError("That invite was not found.", 404);
  const uses = await useCount(sql, row.id);
  const status = inviteStatus(row, uses, now);
  if (status === "revoked") throw new HttpError("This invite was revoked.", 410);
  if (status === "expired") throw new HttpError("This invite has expired.", 410);
  if (status === "used up") throw new HttpError("This invite has been used up.", 410);
  const already = await sql.get("SELECT id FROM owner_invite_uses WHERE invite_id = ? AND agent_id = ?", [row.id, agentId]);
  if (already) throw new HttpError("You already joined through this invite.", 409);
  const agent = await getAgent(sql, agentId);
  if (!agent) throw new HttpError("That account was not found.", 404);
  if (agentId === row.upline_agent_id) throw new HttpError("You are already the upline for this invite.", 400);
  const uplineTeam = await teamForUpline(sql, row.upline_agent_id, row.created_by, now);
  if (row.role === "manager") {
    await createChildTeam(sql, agentId, uplineTeam, `${agent.name} team`, now);
  } else {
    await placeOnTeam(sql, agentId, uplineTeam.id, "agent", now);
  }
  if (row.comp_kind === "forever" || row.comp_kind === "until") {
    const note = `via invite ${row.label}`;
    const expiresAt = row.comp_kind === "until" ? row.comp_until : null;
    const existing = await sql.get("SELECT agent_id FROM comp_access WHERE agent_id = ?", [agentId]);
    if (existing) {
      await sql.run(
        `UPDATE comp_access SET note = ?, expires_at = ?, granted_by = ?, granted_at = ?, revoked_at = NULL, revoked_by = NULL WHERE agent_id = ?`,
        [note, expiresAt, row.created_by, now, agentId],
      );
    } else {
      await sql.run(
        `INSERT INTO comp_access (agent_id, note, expires_at, granted_by, granted_at, revoked_at, revoked_by)
         VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
        [agentId, note, expiresAt, row.created_by, now],
      );
    }
    await sql.run(
      "INSERT INTO admin_audit (id, actor_id, action, target_id, note, created_at) VALUES (?, ?, 'grant', ?, ?, ?)",
      [crypto.randomUUID(), row.created_by, agentId, note, now],
    );
  }
  await sql.run("INSERT INTO owner_invite_uses (id, invite_id, agent_id, created_at) VALUES (?, ?, ?, ?)", [
    crypto.randomUUID(),
    row.id,
    agentId,
    now,
  ]);
  return getMembership(sql, agentId);
}

async function uplineChoices(sql: Sql, ownerId: string, now: string) {
  const ownerTeam = await ensureOwnerTeam(sql, ownerId, now);
  const people = await sql.all<{ id: string; name: string; email: string; team_id: string; team_name: string; parent_team_id: string | null }>(
    `SELECT a.id, a.name, a.email, t.id AS team_id, t.name AS team_name, t.parent_team_id
     FROM team_members m
     JOIN agents a ON a.id = m.agent_id
     JOIN teams t ON t.id = m.team_id
     WHERE m.role = 'manager'`,
  );
  const allowed = new Set<string>();
  const visit = (teamId: string) => {
    allowed.add(teamId);
    for (const person of people) {
      if (person.parent_team_id === teamId) visit(person.team_id);
    }
  };
  visit(ownerTeam.id);
  return people
    .filter((person) => allowed.has(person.team_id))
    .map((person) => ({ id: person.id, name: person.name, email: person.email, teamName: person.team_name }));
}

export async function ensureOwnerTeam(sql: Sql, ownerId: string, now: string): Promise<TeamRow> {
  const member = await getMembership(sql, ownerId);
  if (member) {
    if (member.role !== "manager") await sql.run("UPDATE team_members SET role = 'manager' WHERE agent_id = ?", [ownerId]);
    return (await getTeam(sql, member.team_id)) ?? member.team;
  }
  const agent = await getAgent(sql, ownerId);
  const name = agent?.agency_name?.trim() || DEFAULT_AGENCY_LABEL;
  await createTeam(sql, ownerId, name, now);
  const created = await getMembership(sql, ownerId);
  if (!created) throw new HttpError("Could not create the owner's team.", 500);
  return created.team;
}

async function teamForUpline(sql: Sql, uplineId: string, ownerId: string, now: string): Promise<TeamRow> {
  const ownerTeam = await ensureOwnerTeam(sql, ownerId, now);
  if (uplineId === ownerId) return ownerTeam;
  const member = await getMembership(sql, uplineId);
  if (!member || member.role !== "manager") throw new HttpError("Choose a manager in your organization.", 400);
  let cursor: TeamRow | undefined = member.team;
  for (let step = 0; step < 12 && cursor; step += 1) {
    if (cursor.id === ownerTeam.id) return member.team;
    if (!cursor.parent_team_id) break;
    cursor = await getTeam(sql, cursor.parent_team_id);
  }
  throw new HttpError("That upline is outside your organization.", 400);
}

function present(row: InviteRow, uses: number, now: string, appUrl: string) {
  return {
    id: row.id,
    label: row.label,
    role: row.role,
    comp: row.comp_kind,
    compUntil: row.comp_until,
    uses,
    maxUses: row.max_uses,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    status: inviteStatus(row, uses, now),
    url: `${appUrl.replace(/\/$/, "")}/join/${row.token}`,
    uplineAgentId: row.upline_agent_id,
  };
}

async function mustInvite(sql: Sql, id: string): Promise<InviteRow> {
  const row = await sql.get<InviteRow>("SELECT * FROM owner_invites WHERE id = ?", [id]);
  if (!row) throw new HttpError("That invite was not found.", 404);
  return row;
}

async function useCount(sql: Sql, inviteId: string): Promise<number> {
  const row = await sql.get<{ total: number }>("SELECT COUNT(*) AS total FROM owner_invite_uses WHERE invite_id = ?", [inviteId]);
  return Number(row?.total ?? 0);
}

function futureDate(value: string | null | undefined, now: string): string | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000Z` : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) throw new HttpError("That date is not valid.", 400);
  if (parsed.toISOString() <= now) throw new HttpError("That date has to be in the future.", 400);
  return parsed.toISOString();
}
