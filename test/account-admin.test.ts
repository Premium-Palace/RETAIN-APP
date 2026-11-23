import { describe, expect, it } from "vitest";
import { listAuditLog, updateAccountProfile } from "../src/server/admin";
import { hashPassword } from "../src/server/passwords";
import { insertAgent } from "../src/server/repo";
import { changeOwnPassword, updateOwnProfile } from "../src/server/self-account";
import { saveSettings } from "../src/server/settings";
import { createSql } from "./helpers";

const now = "2026-11-23T18:00:00.000Z";
const owners = { ownerEmails: ["owner@example.com"], seedEnabled: false };

async function person(sql: ReturnType<typeof createSql>, email: string) {
  return insertAgent(sql, {
    email,
    passwordHash: await hashPassword("DemoPass123!"),
    name: email.split("@")[0],
    phone: "555-010-1111",
    agencyName: "Palace",
    subscriptionStatus: "active",
    trialEndsAt: null,
    now,
  });
}

describe("account administration", () => {
  it("blocks a non-owner, writes the audit log, and lets a person update their own profile", async () => {
    const sql = createSql();
    const owner = await person(sql, "owner@example.com");
    const agent = await person(sql, "agent@example.com");
    const other = await person(sql, "other@example.com");

    await expect(updateAccountProfile(sql, { id: agent.id, email: agent.email }, other.id, { name: "Nope", email: other.email, phone: "" }, now, owners)).rejects.toThrow(/platform owner/);

    await updateAccountProfile(sql, { id: owner.id, email: owner.email }, other.id, { name: "Other Person", email: "renamed@example.com", phone: "555-010-2222" }, now, owners);
    const audit = await listAuditLog(sql, owner.email, owners);
    const entry = audit.audit.find((row) => row.action === "update_profile" && row.target_id === other.id);
    expect(entry?.old_value).toContain("other@example.com");
    expect(entry?.new_value).toContain("renamed@example.com");
    const flagged = await sql.get<{ email_needs_review: number }>("SELECT email_needs_review FROM agents WHERE id = ?", [other.id]);
    expect(flagged?.email_needs_review).toBe(1);

    const saved = await updateOwnProfile(sql, agent.id, { name: "Agent Mora", email: agent.email, phone: "555-010-3333" }, now);
    expect(saved.emailNeedsReview).toBe(false);
    const row = await sql.get<{ name: string; phone: string }>("SELECT name, phone FROM agents WHERE id = ?", [agent.id]);
    expect(row).toMatchObject({ name: "Agent Mora", phone: "555-010-3333" });
    await changeOwnPassword(sql, agent.id, "DemoPass123!", "NewPass12345", now);
    await expect(changeOwnPassword(sql, agent.id, "DemoPass123!", "AnotherPass1", now)).rejects.toThrow(/wrong/);

    const settings = await saveSettings(sql, { approved_unpaid_days: "20", default_theme: "dark" }, now);
    expect(settings.approved_unpaid_days).toBe("20");
  });
});
