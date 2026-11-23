import { describe, expect, it } from "vitest";
import { myPipeline } from "../src/server/my-pipeline";
import { submitDeal } from "../src/server/desk";
import { insertAgent } from "../src/server/repo";
import { createChildTeam, createTeam, getMembership, placeOnTeam } from "../src/server/teams";
import { createSql } from "./helpers";

const now = "2026-11-23T18:00:00.000Z";
const today = "2026-11-23";

async function person(sql: ReturnType<typeof createSql>, email: string) {
  return insertAgent(sql, { email, passwordHash: "x", name: email.split("@")[0], phone: "555-010-1111", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
}

async function deal(sql: ReturnType<typeof createSql>, agentId: string, name: string, number: string, pipeline: "Underwriting" | "Approved" = "Underwriting") {
  return submitDeal(sql, agentId, {
    clientName: name,
    phone: "555-010-2222",
    annualPremium: 1000,
    policyNumber: number,
    carrier: "Aetna",
    product: "ACC Final Expense Level Benefit",
    soldDate: "2026-11-20",
    effectiveDate: "2026-12-01",
    needsCancel: false,
    pipeline,
  }, now);
}

describe("my pipeline scope", () => {
  it("keeps an agent on their own policies and a manager inside their downline", async () => {
    const sql = createSql();
    const manager = await person(sql, "manager@example.com");
    const agent = await person(sql, "agent@example.com");
    const peer = await person(sql, "peer@example.com");
    const child = await person(sql, "child@example.com");
    const outsider = await person(sql, "outsider@example.com");
    await createTeam(sql, manager.id, "Palace", now);
    const root = await getMembership(sql, manager.id);
    await placeOnTeam(sql, agent.id, root!.team.id, "agent", now);
    await placeOnTeam(sql, peer.id, root!.team.id, "agent", now);
    await createChildTeam(sql, child.id, root!.team, "Child desk", now);
    await createTeam(sql, outsider.id, "Other", now);

    await deal(sql, manager.id, "Manager Client", "M-1");
    await deal(sql, agent.id, "Agent Client", "A-1", "Approved");
    await deal(sql, peer.id, "Peer Client", "P-1");
    await deal(sql, child.id, "Child Client", "C-1");
    await deal(sql, outsider.id, "Outside Client", "O-1");
    await sql.run("UPDATE policies SET approved_at = ? WHERE policy_number = 'A-1'", ["2026-11-01T15:00:00.000Z"]);

    const own = await myPipeline(sql, agent.id, { view: "mine", manager: false, timeframe: "mtd", today });
    expect(own.policies.map((row) => row.clientName)).toEqual(["Agent Client"]);
    expect(own.canSeeDownline).toBe(false);
    expect(own.policies[0]?.needsAttention).toBe(true);
    expect(own.policies[0]?.daysInStatus).toBe(22);
    await expect(myPipeline(sql, agent.id, { view: "downline", manager: false, timeframe: "mtd", today })).rejects.toThrow(/managers and owners/);

    const team = await myPipeline(sql, manager.id, { view: "downline", manager: true, timeframe: "all", today });
    expect(team.policies.map((row) => row.clientName).sort()).toEqual(["Agent Client", "Child Client", "Manager Client", "Peer Client"]);
    expect(team.agents.map((row) => row.name).sort()).toEqual(["agent", "child", "manager", "peer"]);
    expect(team.agents.find((row) => row.name === "agent")).toMatchObject({ submitted: 1, approved: 1, premium: 1000 });
    const drilled = await myPipeline(sql, manager.id, { view: "downline", manager: true, timeframe: "all", today, agentId: child.id });
    expect(drilled.policies.map((row) => row.clientName)).toEqual(["Child Client"]);
    expect(drilled.agents.some((row) => row.name === "outsider")).toBe(false);

    const childTeam = await myPipeline(sql, child.id, { view: "downline", manager: true, timeframe: "all", today });
    expect(childTeam.policies.map((row) => row.clientName)).toEqual(["Child Client"]);

    const managerOwn = await myPipeline(sql, manager.id, { view: "mine", manager: true, timeframe: "all", today });
    expect(managerOwn.policies.map((row) => row.clientName)).toEqual(["Manager Client"]);
  });
});
