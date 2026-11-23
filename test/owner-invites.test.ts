import { describe, expect, it } from "vitest";
import { HttpError, insertAgent } from "../src/server/repo";
import { listManagers } from "../src/server/admin";
import { acceptOwnerInvite, createOwnerInvite, inviteStatus, listOwnerInvites, newInviteToken, revokeOwnerInvite } from "../src/server/owner-invites";
import { getMembership } from "../src/server/teams";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";
const owners = { ownerEmails: ["owner@example.com"], seedEnabled: false };
const appUrl = "https://retain.nate-nguyen.workers.dev";

async function person(sql: ReturnType<typeof createSql>, email: string, status = "inactive") {
  return insertAgent(sql, {
    email,
    passwordHash: "x",
    name: email.split("@")[0],
    phone: "",
    agencyName: "",
    subscriptionStatus: status,
    trialEndsAt: null,
    now,
  });
}

describe("owner invites", () => {
  it("returns 403 when a non-owner creates or lists invites", async () => {
    const sql = createSql();
    const stranger = await person(sql, "stranger@example.com");
    await expect(listOwnerInvites(sql, stranger.email, owners, now, appUrl)).rejects.toMatchObject({ status: 403 });
    await expect(createOwnerInvite(sql, stranger, { label: "Managers demo", role: "agent", comp: "none" }, now, owners, appUrl)).rejects.toBeInstanceOf(HttpError);
  });

  it("places joiners in the owner downline with the invited role and comp access", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const managerInvite = await createOwnerInvite(sql, owner, { label: "Managers demo", role: "manager", comp: "forever" }, now, owners, appUrl);
    const token = managerInvite.url.split("/join/")[1] ?? "";
    expect(Buffer.from(token, "base64url").length).toBeGreaterThanOrEqual(16);
    const manager = await person(sql, "manager@example.com", "active");
    await acceptOwnerInvite(sql, manager.id, token, now);
    const managerSeat = await getMembership(sql, manager.id);
    const ownerSeat = await getMembership(sql, owner.id);
    expect(ownerSeat?.team.name).toBe("Premium Palace");
    expect(managerSeat?.role).toBe("manager");
    expect(managerSeat?.team.parent_team_id).toBe(ownerSeat?.team.id);
    const comp = await sql.get<{ note: string; expires_at: string | null }>("SELECT note, expires_at FROM comp_access WHERE agent_id = ?", [manager.id]);
    expect(comp).toMatchObject({ note: "via invite Managers demo", expires_at: null });
    const audit = await sql.get<{ note: string; action: string }>("SELECT action, note FROM admin_audit WHERE target_id = ?", [manager.id]);
    expect(audit).toMatchObject({ action: "grant", note: "via invite Managers demo" });

    const agentInvite = await createOwnerInvite(
      sql,
      owner,
      { label: "Agent seats", role: "agent", comp: "until", compUntil: "2026-12-31" },
      now,
      owners,
      appUrl,
    );
    const agent = await person(sql, "agent@example.com");
    await acceptOwnerInvite(sql, agent.id, agentInvite.url.split("/join/")[1] ?? "", now);
    const agentSeat = await getMembership(sql, agent.id);
    expect(agentSeat?.role).toBe("agent");
    expect(agentSeat?.team.id).toBe(ownerSeat?.team.id);
    const agentComp = await sql.get<{ note: string; expires_at: string }>("SELECT note, expires_at FROM comp_access WHERE agent_id = ?", [agent.id]);
    expect(agentComp?.note).toBe("via invite Agent seats");
    expect(agentComp?.expires_at.startsWith("2026-12-31")).toBe(true);

    const listed = await listManagers(sql, owner.email, owners, now, "preview");
    const child = listed.managers.find((item) => item.email === manager.email);
    const root = listed.managers.find((item) => item.email === owner.email);
    expect(child?.teamParentId).toBe(root?.teamId);
    expect(root?.downline.map((item) => item.email)).toContain(agent.email);
  });

  it("refuses expired, revoked, and used-up links", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const expired = await createOwnerInvite(sql, owner, { label: "Old", role: "agent", comp: "none", expiresAt: "2026-12-01" }, now, owners, appUrl);
    await sql.run("UPDATE owner_invites SET expires_at = ? WHERE id = ?", ["2026-11-01T00:00:00.000Z", expired.id]);
    const personA = await person(sql, "a@example.com");
    await expect(acceptOwnerInvite(sql, personA.id, expired.url.split("/join/")[1] ?? "", now)).rejects.toThrow(/expired/);

    const revoked = await createOwnerInvite(sql, owner, { label: "Stop", role: "agent", comp: "none" }, now, owners, appUrl);
    await revokeOwnerInvite(sql, owner, revoked.id, now, owners);
    await expect(acceptOwnerInvite(sql, personA.id, revoked.url.split("/join/")[1] ?? "", now)).rejects.toThrow(/revoked/);

    const limited = await createOwnerInvite(sql, owner, { label: "Once", role: "agent", comp: "none", maxUses: 1 }, now, owners, appUrl);
    await acceptOwnerInvite(sql, personA.id, limited.url.split("/join/")[1] ?? "", now);
    const personB = await person(sql, "b@example.com");
    await expect(acceptOwnerInvite(sql, personB.id, limited.url.split("/join/")[1] ?? "", now)).rejects.toThrow(/used up/);
    expect(inviteStatus({ revoked_at: null, expires_at: null, max_uses: 1 }, 1, now)).toBe("used up");
  });

  it("uses a token with at least 128 bits of randomness", () => {
    const first = newInviteToken();
    const second = newInviteToken();
    expect(first).not.toBe(second);
    expect(Buffer.from(first, "base64url").length).toBeGreaterThanOrEqual(16);
    expect(first).not.toMatch(/^[a-z0-9]{1,16}$/);
  });
});
