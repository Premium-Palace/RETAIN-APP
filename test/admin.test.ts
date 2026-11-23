import { describe, expect, it } from "vitest";
import { signInRefusal } from "../src/domain/billing";
import { HttpError, createPolicy, insertAgent } from "../src/server/repo";
import {
  adminOverview,
  createPasswordResetLink,
  getAccountDetail,
  grantComp,
  listAccounts,
  listAuditLog,
  listDirectory,
  listManagers,
  listSubscriptions,
  promoteManager,
  recordForcedSignOut,
  requireStripeSubscription,
  revokeComp,
  setAccountDisabled,
  setAccountRole,
  setAccountTrial,
  updateAccountProfile,
} from "../src/server/admin";
import { createOwnerInvite, listOwnerInvites, revokeOwnerInvite } from "../src/server/owner-invites";
import { createTeam, joinTeam, createInvite } from "../src/server/teams";
import type { Sql } from "../src/server/sql";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";
const owners = { ownerEmails: ["owner@example.com"], seedEnabled: false };

async function person(sql: Sql, email: string, status = "inactive") {
  return insertAgent(sql, {
    email,
    passwordHash: "pbkdf2$test",
    name: email,
    phone: "",
    agencyName: "",
    subscriptionStatus: status,
    trialEndsAt: null,
    now,
  });
}

describe("admin APIs", () => {
  it("returns 403 for a non-owner on every admin read and write", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const stranger = await person(sql, "stranger@example.com");
    const calls = [
      () => adminOverview(sql, stranger.email, owners, now, "preview"),
      () => listAccounts(sql, stranger.email, owners, now, "preview", {}),
      () => listSubscriptions(sql, stranger.email, owners, now, "preview"),
      () => listManagers(sql, stranger.email, owners, now, "preview"),
      () => listAuditLog(sql, stranger.email, owners),
      () => listDirectory(sql, stranger.email, owners, now),
      () => grantComp(sql, stranger, owner.id, { note: "no" }, now, owners),
      () => revokeComp(sql, stranger, owner.id, now, owners),
      () => promoteManager(sql, stranger, owner.id, now, owners),
      () => getAccountDetail(sql, stranger.email, owners, owner.id, now, "preview"),
      () => updateAccountProfile(sql, stranger, owner.id, { name: "A", email: "a@example.com", phone: "" }, now, owners),
      () => setAccountRole(sql, stranger, owner.id, { role: "agent", teamId: null }, now, owners),
      () => setAccountDisabled(sql, stranger, owner.id, true, now, owners),
      () => setAccountTrial(sql, stranger, owner.id, { action: "reset" }, now, owners),
      () => recordForcedSignOut(sql, stranger, owner.id, now, owners),
      () => createPasswordResetLink(sql, stranger, owner.id, now, owners, "http://localhost"),
      () => requireStripeSubscription(sql, stranger.email, owner.id, owners, "stripe", true),
      () => listOwnerInvites(sql, stranger.email, owners, now, "https://retain.example"),
      () => createOwnerInvite(sql, stranger, { label: "Managers demo", role: "agent", comp: "none" }, now, owners, "https://retain.example"),
      () => revokeOwnerInvite(sql, stranger, "missing", now, owners),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toBeInstanceOf(HttpError);
      await expect(call()).rejects.toMatchObject({ status: 403 });
    }
  });

  it("lists a manager downline with counts and no client details", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const manager = await person(sql, "casey@example.com", "active");
    const agent = await person(sql, "jordan@example.com");
    await createTeam(sql, manager.id, "Premium Palace", now);
    const invite = await createInvite(sql, manager.id, now);
    await joinTeam(sql, agent.id, invite.code, now);
    await createPolicy(
      sql,
      agent.id,
      {
        clientName: "Elena Voss",
        phone: "+1 555-010-0199",
        carrier: "Northstar Life",
        policyNumber: "NS-SECRET",
        status: "Lapsed",
        notes: "private note about Elena",
        writingAgent: "Jordan",
      },
      now,
    );
    await createPolicy(
      sql,
      agent.id,
      {
        clientName: "Owen Blake",
        phone: "+1 555-010-0188",
        carrier: "Harbor and Pine",
        policyNumber: "HP-1",
        status: "Pending issuance",
        writingAgent: "Jordan",
      },
      now,
    );

    const result = await listManagers(sql, owner.email, owners, now, "stripe");
    const text = JSON.stringify(result);
    expect(text).not.toContain("Elena");
    expect(text).not.toContain("Owen");
    expect(text).not.toContain("NS-SECRET");
    expect(text).not.toContain("555-010");
    expect(text).not.toContain("private note");
    expect(text).not.toContain("Northstar");
    const downline = result.managers.find((item) => item.email === manager.email)?.downline ?? [];
    expect(downline).toHaveLength(1);
    expect(downline[0]).toMatchObject({ email: agent.email, policies: 2, atRisk: 1, pending: 1, standing: "locked" });

    const overview = await adminOverview(sql, owner.email, owners, now, "stripe");
    const overviewText = JSON.stringify(overview);
    expect(overviewText).not.toContain("Elena");
    expect(overviewText).not.toContain("NS-SECRET");
    expect(overviewText).not.toContain("private note");
    expect(overview.teams[0]?.downline[0]?.name).toBe(agent.name);
  });

  it("blocks disabling or demoting the last platform owner, and records audit events", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    await expect(setAccountDisabled(sql, owner, owner.id, true, now, owners)).rejects.toThrow(/cannot be disabled/);
    await createTeam(sql, owner.id, "Desk", now);
    const teamId = (await adminOverview(sql, owner.email, owners, now, "preview")).teams[0]?.id;
    await expect(setAccountRole(sql, owner, owner.id, { role: "agent", teamId: teamId ?? null }, now, owners)).rejects.toThrow(/cannot be demoted/);
    expect(signInRefusal({ disabled: 1 })).toMatch(/disabled/);
    expect(signInRefusal({ disabled: 0 })).toBeNull();

    const agent = await person(sql, "agent@example.com");
    await setAccountDisabled(sql, owner, agent.id, true, now, owners);
    const saved = await sql.get<{ disabled: number }>("SELECT disabled FROM agents WHERE id = ?", [agent.id]);
    expect(saved?.disabled).toBe(1);
    expect(signInRefusal({ disabled: saved?.disabled })).toMatch(/disabled/);
    await updateAccountProfile(sql, owner, agent.id, { name: "Agent Example", email: agent.email, phone: "555" }, now, owners);
    const audit = await listAuditLog(sql, owner.email, owners);
    expect(audit.audit.map((item) => item.action)).toEqual(expect.arrayContaining(["disable_account", "update_profile"]));
  });
});
