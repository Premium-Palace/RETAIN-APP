import { describe, expect, it } from "vitest";
import { accessReason, hasProductAccess } from "../src/domain/billing";
import { grantComp, isPlatformOwner, listDirectory, productAccess, promoteManager, revokeComp } from "../src/server/admin";
import { insertAgent } from "../src/server/repo";
import { createInvite, createTeam, getMembership, joinTeam } from "../src/server/teams";
import type { Sql } from "../src/server/sql";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";
const ownerConfig = { ownerEmails: ["owner@example.com"], seedEnabled: false };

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

describe("complimentary access", () => {
  it("blocks a non-owner from the directory and comp actions", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const agent = await person(sql, "agent@example.com");
    expect(isPlatformOwner(agent.email, ownerConfig)).toBe(false);
    expect(isPlatformOwner("casey.mora@northwind.example", { ownerEmails: [], seedEnabled: false })).toBe(false);
    expect(isPlatformOwner("casey.mora@northwind.example", { ownerEmails: [], seedEnabled: true })).toBe(true);
    await expect(listDirectory(sql, agent.email, ownerConfig, now)).rejects.toThrow(/platform owner/);
    await expect(grantComp(sql, agent, owner.id, { note: "nope" }, now, ownerConfig)).rejects.toThrow(/platform owner/);
    await expect(revokeComp(sql, agent, owner.id, now, ownerConfig)).rejects.toThrow(/platform owner/);
    await expect(promoteManager(sql, agent, owner.id, now, ownerConfig)).rejects.toThrow(/platform owner/);
  });

  it("lets a comped user through the gate until the grant expires or is revoked", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com", "active");
    const agent = await person(sql, "agent@example.com");
    expect(hasProductAccess({ subscriptionStatus: "inactive", trialEndsAt: null, now })).toBe(false);

    await grantComp(sql, owner, agent.id, { note: "Courtesy", expiresAt: "2026-12-01" }, now, ownerConfig);
    expect(await productAccess(sql, agent, now)).toBe(true);
    expect(
      accessReason({
        subscriptionStatus: "inactive",
        trialEndsAt: null,
        now,
        comp: { expiresAt: "2026-12-01T23:59:59.000Z", revokedAt: null },
      }),
    ).toBe("comp");
    expect(await productAccess(sql, agent, "2026-12-02T00:00:00.000Z")).toBe(false);

    await grantComp(sql, owner, agent.id, { note: "Open ended" }, now, ownerConfig);
    expect(await productAccess(sql, agent, "2027-01-01T00:00:00.000Z")).toBe(true);
    await revokeComp(sql, owner, agent.id, now, ownerConfig);
    expect(await productAccess(sql, agent, now)).toBe(false);
    expect(
      hasProductAccess({
        subscriptionStatus: "inactive",
        trialEndsAt: null,
        now,
        comp: { expiresAt: null, revokedAt: now },
      }),
    ).toBe(false);

    const teamOwner = await person(sql, "manager@example.com", "inactive");
    await createTeam(sql, teamOwner.id, "Northwind", now);
    await grantComp(sql, owner, teamOwner.id, { note: "Manager courtesy" }, now, ownerConfig);
    const invite = await createInvite(sql, teamOwner.id, now);
    const guest = await person(sql, "guest@example.com");
    await joinTeam(sql, guest.id, invite.code, now);
    expect(await productAccess(sql, guest, now)).toBe(false);
    expect((await getMembership(sql, guest.id))?.role).toBe("agent");
    await promoteManager(sql, owner, guest.id, now, ownerConfig);
    expect((await getMembership(sql, guest.id))?.role).toBe("manager");
    const book = await sql.get("SELECT id FROM policies WHERE agent_id = ?", [agent.id]);
    expect(book).toBeUndefined();
  });
});
