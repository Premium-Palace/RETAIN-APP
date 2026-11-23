import { hasProductAccess, type CompAccess } from "../domain/billing";
import {
  buildManifest,
  defaultBrand,
  validateBrandInput,
  validateLogo,
  isReservedSlug,
  slugify,
  type BrandInput,
  type PublicBrand,
} from "../domain/brand";
import { HttpError } from "./repo";
import type { Sql } from "./sql";

export type TeamRow = {
  id: string;
  name: string;
  slug: string;
  app_name: string;
  agency_label: string;
  logo_mime: string | null;
  logo_data: string | null;
  primary_color: string;
  accent_color: string;
  support_email: string;
  support_phone: string;
  powered_by: number;
  parent_team_id?: string | null;
  created_at: string;
  updated_at: string;
};

type MemberRow = {
  team_id: string;
  agent_id: string;
  role: string;
  created_at: string;
};

export type TeamOverview = {
  role: "manager" | "agent" | null;
  team: { id: string; name: string; slug: string } | null;
  brand: PublicBrand;
  members: { id: string; name: string; email: string; role: string; subscriptionStatus: string; access: boolean }[] | null;
  invites: { id: string; code: string; path: string }[] | null;
  stats: { members: number; activeSeats: number; policies: number; atRisk: number; pendingIssuance: number; lapsed: number } | null;
};

export function toPublicBrand(team: TeamRow | null): PublicBrand {
  if (!team) return defaultBrand();
  return {
    appName: team.app_name,
    agencyLabel: team.agency_label,
    primaryColor: team.primary_color,
    accentColor: team.accent_color,
    supportEmail: team.support_email,
    supportPhone: team.support_phone,
    poweredBy: Boolean(team.powered_by),
    slug: team.slug,
    logoUrl: team.logo_data ? `/api/brand/${team.slug}/logo` : null,
  };
}

export async function getMembership(sql: Sql, agentId: string): Promise<(MemberRow & { team: TeamRow }) | undefined> {
  const member = await sql.get<MemberRow>("SELECT team_id, agent_id, role, created_at FROM team_members WHERE agent_id = ?", [
    agentId,
  ]);
  if (!member) return undefined;
  const team = await getTeam(sql, member.team_id);
  if (!team) return undefined;
  return { ...member, team };
}

export async function getTeam(sql: Sql, id: string): Promise<TeamRow | undefined> {
  return sql.get<TeamRow>("SELECT * FROM teams WHERE id = ?", [id]);
}

export async function getTeamBySlug(sql: Sql, slug: string): Promise<TeamRow | undefined> {
  return sql.get<TeamRow>("SELECT * FROM teams WHERE slug = ?", [slugify(slug)]);
}

export async function presentationExtras(sql: Sql, agentId: string) {
  const member = await getMembership(sql, agentId);
  if (!member) return { brand: defaultBrand(), teamRole: null as null, teamId: null as string | null };
  const role = member.role === "manager" ? "manager" : "agent";
  return { brand: toPublicBrand(member.team), teamRole: role as "manager" | "agent", teamId: member.team_id };
}

export async function publicBrandForSlug(sql: Sql, slug: string): Promise<PublicBrand | undefined> {
  const team = await getTeamBySlug(sql, slug);
  if (!team) return undefined;
  return toPublicBrand(team);
}

export async function logoForSlug(sql: Sql, slug: string): Promise<{ mime: string; base64: string } | undefined> {
  const team = await getTeamBySlug(sql, slug);
  if (!team?.logo_data || !team.logo_mime) return undefined;
  return { mime: team.logo_mime, base64: team.logo_data };
}

export function manifestFor(brand: PublicBrand) {
  return buildManifest(brand);
}

export async function createTeam(sql: Sql, agentId: string, name: string, now: string): Promise<TeamOverview> {
  if (await getMembership(sql, agentId)) throw new HttpError("You are already on a team.", 409);
  const clean = name.replace(/[\r\n\t]/g, " ").trim();
  if (!clean || clean.length > 80) throw new HttpError("Enter a team name of 80 characters or fewer.", 400);
  const slug = await uniqueSlug(sql, slugify(clean) || "team");
  const id = crypto.randomUUID();
  const brand = defaultBrand();
  await sql.run(
    `INSERT INTO teams (
      id, name, slug, app_name, agency_label, primary_color, accent_color, support_email, support_phone, powered_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', 1, ?, ?)`,
    [id, clean, slug, brand.appName, clean.slice(0, 40), brand.primaryColor, brand.accentColor, now, now],
  );
  await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'manager', ?)", [id, agentId, now]);
  return teamOverview(sql, agentId);
}

export async function updateTeamBrand(sql: Sql, actorId: string, teamId: string, input: Parameters<typeof validateBrandInput>[0], now: string) {
  await assertManager(sql, actorId, teamId);
  const parsed = validateBrandInput(input);
  if (!parsed.ok) throw new HttpError(parsed.error, 400);
  const taken = await sql.get<{ id: string }>("SELECT id FROM teams WHERE slug = ? AND id != ?", [parsed.value.slug, teamId]);
  if (taken) throw new HttpError("That sign-in link is already used.", 409);
  await writeBrand(sql, teamId, parsed.value, now);
  return teamOverview(sql, actorId);
}

export async function setTeamLogo(sql: Sql, actorId: string, teamId: string, bytes: Uint8Array, mime: string, now: string) {
  await assertManager(sql, actorId, teamId);
  const parsed = validateLogo(bytes, mime);
  if (!parsed.ok) throw new HttpError(parsed.error, 400);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  await sql.run("UPDATE teams SET logo_mime = ?, logo_data = ?, updated_at = ? WHERE id = ?", [parsed.mime, btoa(binary), now, teamId]);
  return teamOverview(sql, actorId);
}

export async function clearTeamLogo(sql: Sql, actorId: string, teamId: string, now: string) {
  await assertManager(sql, actorId, teamId);
  await sql.run("UPDATE teams SET logo_mime = NULL, logo_data = NULL, updated_at = ? WHERE id = ?", [now, teamId]);
  return teamOverview(sql, actorId);
}

export async function createInvite(sql: Sql, actorId: string, now: string) {
  const member = await requireOwnManager(sql, actorId);
  const code = inviteCode();
  const id = crypto.randomUUID();
  await sql.run("INSERT INTO team_invites (id, team_id, code, created_by, created_at) VALUES (?, ?, ?, ?, ?)", [
    id,
    member.team_id,
    code,
    actorId,
    now,
  ]);
  return { id, code, path: `/t/${member.team.slug}?code=${code}` };
}

export async function placeOnTeam(sql: Sql, agentId: string, teamId: string, role: "agent" | "manager", now: string) {
  await sql.run("DELETE FROM team_members WHERE agent_id = ?", [agentId]);
  await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, ?, ?)", [teamId, agentId, role, now]);
}

export async function createChildTeam(sql: Sql, agentId: string, parent: TeamRow, name: string, now: string): Promise<TeamRow> {
  await sql.run("DELETE FROM team_members WHERE agent_id = ?", [agentId]);
  const clean = name.replace(/[\r\n\t]/g, " ").trim().slice(0, 80) || "Team";
  const slug = await uniqueSlug(sql, slugify(clean) || "team");
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO teams (
      id, name, slug, app_name, agency_label, logo_mime, logo_data, primary_color, accent_color,
      support_email, support_phone, powered_by, parent_team_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      clean,
      slug,
      parent.app_name,
      parent.agency_label,
      parent.logo_mime,
      parent.logo_data,
      parent.primary_color,
      parent.accent_color,
      parent.support_email,
      parent.support_phone,
      parent.powered_by,
      parent.id,
      now,
      now,
    ],
  );
  await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'manager', ?)", [id, agentId, now]);
  const team = await getTeam(sql, id);
  if (!team) throw new HttpError("Could not create the team.", 500);
  return team;
}

export async function joinTeam(sql: Sql, agentId: string, code: string, now: string) {
  if (await getMembership(sql, agentId)) throw new HttpError("You are already on a team.", 409);
  const invite = await sql.get<{ team_id: string }>("SELECT team_id FROM team_invites WHERE code = ?", [code.trim().toUpperCase()]);
  if (!invite) throw new HttpError("That invite code was not found.", 404);
  await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'agent', ?)", [
    invite.team_id,
    agentId,
    now,
  ]);
  return teamOverview(sql, agentId);
}

export async function removeMember(sql: Sql, actorId: string, memberId: string) {
  const actor = await requireOwnManager(sql, actorId);
  if (memberId === actorId) throw new HttpError("You cannot remove yourself.", 400);
  const target = await sql.get<MemberRow>("SELECT team_id, agent_id, role, created_at FROM team_members WHERE agent_id = ? AND team_id = ?", [
    memberId,
    actor.team_id,
  ]);
  if (!target) throw new HttpError("That person is not on your team.", 404);
  if (target.role === "manager") {
    const managers = await sql.get<{ total: number }>(
      "SELECT COUNT(*) AS total FROM team_members WHERE team_id = ? AND role = 'manager'",
      [actor.team_id],
    );
    if ((managers?.total ?? 0) <= 1) throw new HttpError("The team needs at least one manager.", 400);
  }
  await sql.run("DELETE FROM team_members WHERE team_id = ? AND agent_id = ?", [actor.team_id, memberId]);
  return teamOverview(sql, actorId);
}

export async function teamOverview(sql: Sql, agentId: string): Promise<TeamOverview> {
  const member = await getMembership(sql, agentId);
  if (!member) {
    return { role: null, team: null, brand: defaultBrand(), members: null, invites: null, stats: null };
  }
  const team = { id: member.team.id, name: member.team.name, slug: member.team.slug };
  const brand = toPublicBrand(member.team);
  if (member.role !== "manager") {
    return { role: "agent", team, brand, members: null, invites: null, stats: null };
  }
  const people = await sql.all<{
    id: string;
    name: string;
    email: string;
    role: string;
    subscription_status: string;
    trial_ends_at: string | null;
    disabled: number;
  }>(
    `SELECT a.id, a.name, a.email, m.role, a.subscription_status, a.trial_ends_at, a.disabled
     FROM team_members m JOIN agents a ON a.id = m.agent_id
     WHERE m.team_id = ? ORDER BY m.role DESC, a.name ASC`,
    [member.team_id],
  );
  const now = new Date().toISOString();
  const compRows = await sql.all<{ agent_id: string; expires_at: string | null; revoked_at: string | null }>(
    `SELECT c.agent_id, c.expires_at, c.revoked_at FROM comp_access c
     JOIN team_members m ON m.agent_id = c.agent_id WHERE m.team_id = ?`,
    [member.team_id],
  );
  const comps = new Map<string, CompAccess>(
    compRows.map((row) => [row.agent_id, { expiresAt: row.expires_at, revokedAt: row.revoked_at }]),
  );
  const members = people.map((person) => ({
    id: person.id,
    name: person.name,
    email: person.email,
    role: person.role,
    subscriptionStatus: person.subscription_status,
    access: hasProductAccess({
      subscriptionStatus: person.subscription_status,
      trialEndsAt: person.trial_ends_at,
      now,
      comp: comps.get(person.id) ?? null,
      disabled: Boolean(person.disabled),
    }),
  }));
  const invites = await sql.all<{ id: string; code: string }>(
    "SELECT id, code FROM team_invites WHERE team_id = ? ORDER BY created_at DESC",
    [member.team_id],
  );
  const counts = await sql.get<{ total: number; at_risk: number; pending: number; lapsed: number }>(
    `SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status IN ('Initial premium failed', 'Lapsed') OR (status = 'Active' AND potential_lapse = 1) THEN 1 ELSE 0 END), 0) AS at_risk,
        COALESCE(SUM(CASE WHEN status = 'Pending issuance' THEN 1 ELSE 0 END), 0) AS pending,
        COALESCE(SUM(CASE WHEN status = 'Lapsed' THEN 1 ELSE 0 END), 0) AS lapsed
     FROM policies
     WHERE agent_id IN (SELECT agent_id FROM team_members WHERE team_id = ?)`,
    [member.team_id],
  );
  return {
    role: "manager",
    team,
    brand,
    members,
    invites: invites.map((invite) => ({ ...invite, path: `/t/${member.team.slug}?code=${invite.code}` })),
    stats: {
      members: members.length,
      activeSeats: members.filter((person) => person.access).length,
      policies: counts?.total ?? 0,
      atRisk: counts?.at_risk ?? 0,
      pendingIssuance: counts?.pending ?? 0,
      lapsed: counts?.lapsed ?? 0,
    },
  };
}

export async function assertManager(sql: Sql, actorId: string, teamId: string) {
  const member = await getMembership(sql, actorId);
  if (!member || member.team_id !== teamId) throw new HttpError("You cannot change another team.", 403);
  if (member.role !== "manager") throw new HttpError("Only a manager can change branding.", 403);
  return member;
}

async function requireOwnManager(sql: Sql, actorId: string) {
  const member = await getMembership(sql, actorId);
  if (!member || member.role !== "manager") throw new HttpError("Only a manager can change branding.", 403);
  return member;
}

async function writeBrand(sql: Sql, teamId: string, value: BrandInput, now: string) {
  await sql.run(
    `UPDATE teams SET app_name = ?, agency_label = ?, primary_color = ?, accent_color = ?, support_email = ?,
      support_phone = ?, slug = ?, powered_by = ?, updated_at = ? WHERE id = ?`,
    [
      value.appName,
      value.agencyLabel,
      value.primaryColor,
      value.accentColor,
      value.supportEmail,
      value.supportPhone,
      value.slug,
      value.poweredBy ? 1 : 0,
      now,
      teamId,
    ],
  );
}

async function uniqueSlug(sql: Sql, base: string): Promise<string> {
  let root = base.length >= 3 ? base : `${base}-team`;
  if (isReservedSlug(root)) root = `${root}-team`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const slug = attempt === 0 ? root : `${root.slice(0, 36)}-${attempt + 1}`;
    const existing = await sql.get("SELECT id FROM teams WHERE slug = ?", [slug]);
    if (!existing) return slug;
  }
  return `${root.slice(0, 28)}-${crypto.randomUUID().slice(0, 8)}`;
}

function inviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}
