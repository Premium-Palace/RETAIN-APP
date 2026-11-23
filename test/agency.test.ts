import { describe, expect, it } from "vitest";
import { agencyPolicies, agencySummary } from "../src/server/agency";
import { submitDeal, updateDeal } from "../src/server/desk";
import { insertAgent } from "../src/server/repo";
import { createTeam } from "../src/server/teams";
import { createSql } from "./helpers";

const now = "2026-11-23T18:00:00.000Z";

async function person(sql: ReturnType<typeof createSql>, email: string) {
  return insertAgent(sql, { email, passwordHash: "x", name: email.split("@")[0], phone: "555-010-1111", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
}

describe("agency downline", () => {
  it("shows downline policies as view only and refuses edits from another agent", async () => {
    const sql = createSql();
    const manager = await person(sql, "casey@example.com");
    const agent = await person(sql, "avery@example.com");
    const outsider = await person(sql, "outsider@example.com");
    await createTeam(sql, manager.id, "Premium Palace", now);
    const team = await sql.get<{ id: string }>("SELECT id FROM teams WHERE name = 'Premium Palace'");
    await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'agent', ?)", [team?.id, agent.id, now]);
    const deal = await submitDeal(sql, agent.id, {
      clientName: "Ada Example",
      phone: "555-010-2222",
      annualPremium: 1000,
      policyNumber: "VW-1",
      carrier: "Aetna",
      product: "ACC Final Expense Level Benefit",
      soldDate: "2026-11-20",
      effectiveDate: "2026-12-01",
      needsCancel: false,
      pipeline: "Approved",
    }, now);
    await expect(agencySummary(sql, outsider.id, "mtd", "2026-11-23")).rejects.toThrow(/managers/);
    const policies = await agencyPolicies(sql, manager.id, { timeframe: "mtd", today: "2026-11-23" });
    const row = policies.find((item) => item.id === deal?.id);
    expect(row?.viewOnly).toBe(true);
    expect(row?.clientName).toBe("Ada Example");
    await expect(updateDeal(sql, manager.id, deal!.id, { pipeline: "Issue Paid" }, now)).rejects.toThrow(/not found/);
    const own = await agencyPolicies(sql, manager.id, { timeframe: "all", today: "2026-11-23" });
    expect(own.every((item) => item.agentId === agent.id || item.agentId === manager.id)).toBe(true);
    expect(own.some((item) => item.agentId === outsider.id)).toBe(false);
  });
});
