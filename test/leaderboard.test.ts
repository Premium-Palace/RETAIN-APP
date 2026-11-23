import { describe, expect, it } from "vitest";
import { rankByPremium } from "../src/domain/leaderboard";
import { leaderboard } from "../src/server/workspace";
import { submitDeal } from "../src/server/desk";
import { insertAgent } from "../src/server/repo";
import { createTeam } from "../src/server/teams";
import { createSql } from "./helpers";

describe("leaderboard", () => {
  it("ranks producers by annual premium and breaks ties by name", () => {
    const ranked = rankByPremium([
      { id: "b", name: "Blake", premium: 500, policies: 1 },
      { id: "a", name: "Avery", premium: 900, policies: 2 },
      { id: "c", name: "Carmen", premium: 500, policies: 3 },
    ]);
    expect(ranked.map((row) => row.name)).toEqual(["Avery", "Blake", "Carmen"]);
    expect(ranked[0].rank).toBe(1);
  });

  it("ranks only the manager's downline", async () => {
    const sql = createSql();
    const now = "2026-11-23T18:00:00.000Z";
    const manager = await insertAgent(sql, { email: "casey@example.com", passwordHash: "x", name: "Casey", phone: "", agencyName: "", subscriptionStatus: "active", trialEndsAt: null, now });
    const agent = await insertAgent(sql, { email: "avery@example.com", passwordHash: "x", name: "Avery", phone: "", agencyName: "", subscriptionStatus: "active", trialEndsAt: null, now });
    const outsider = await insertAgent(sql, { email: "out@example.com", passwordHash: "x", name: "Outsider", phone: "", agencyName: "", subscriptionStatus: "active", trialEndsAt: null, now });
    await createTeam(sql, manager.id, "Premium Palace", now);
    const team = await sql.get<{ id: string }>("SELECT id FROM teams");
    await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'agent', ?)", [team?.id, agent.id, now]);
    const deal = { clientName: "Ada Example", phone: "555", annualPremium: 2000, policyNumber: "L-1", carrier: "Aetna", product: "ACC Final Expense Level Benefit", soldDate: "2026-11-20", effectiveDate: "2026-12-01", needsCancel: false, pipeline: "Approved" as const };
    await submitDeal(sql, agent.id, deal, now);
    await submitDeal(sql, outsider.id, { ...deal, policyNumber: "L-2", annualPremium: 9000, clientName: "Hidden Example" }, now);
    const rows = await leaderboard(sql, manager.id, "mtd", "2026-11-23");
    expect(rows.map((row) => row.name)).toContain("Avery");
    expect(rows.map((row) => row.name)).not.toContain("Outsider");
    expect(rows.find((row) => row.name === "Avery")?.rank).toBeLessThan(rows.find((row) => row.name === "Casey")?.rank ?? 99);
  });
});
