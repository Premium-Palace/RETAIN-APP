import { describe, expect, it } from "vitest";
import { pipelineDesk, saveOwnRecruit } from "../src/server/agency";
import { submitDeal } from "../src/server/desk";
import { insertAgent } from "../src/server/repo";
import { createChildTeam, createTeam, getMembership, placeOnTeam } from "../src/server/teams";
import { createSql } from "./helpers";

const now = "2026-11-23T18:00:00.000Z";

async function person(sql: ReturnType<typeof createSql>, email: string) {
  return insertAgent(sql, { email, passwordHash: "x", name: email.split("@")[0], phone: "555-010-1111", agencyName: "Premium Palace", subscriptionStatus: "active", trialEndsAt: null, now });
}

function names(rows: { name: string }[]) {
  return rows.map((row) => row.name).sort();
}

type TreeNode = { name: string; depth: number; children: TreeNode[] };

function flat(node: TreeNode, into: { name: string; depth: number }[] = []) {
  into.push({ name: node.name, depth: node.depth });
  for (const child of node.children) flat(child, into);
  return into;
}

describe("pipeline building scope", () => {
  it("lets an agent see their own recruits and direct downline, and a manager see the full tree", async () => {
    const sql = createSql();
    const manager = await person(sql, "manager@example.com");
    const agent = await person(sql, "agent@example.com");
    const peer = await person(sql, "peer@example.com");
    const child = await person(sql, "child@example.com");
    const grand = await person(sql, "grand@example.com");
    const outsider = await person(sql, "outsider@example.com");
    await createTeam(sql, manager.id, "Palace", now);
    const root = await getMembership(sql, manager.id);
    await placeOnTeam(sql, agent.id, root!.team.id, "agent", now);
    await placeOnTeam(sql, peer.id, root!.team.id, "agent", now);
    const childTeam = await createChildTeam(sql, child.id, root!.team, "Child desk", now);
    await createChildTeam(sql, grand.id, childTeam, "Grand desk", now);
    await createTeam(sql, outsider.id, "Other", now);

    await saveOwnRecruit(sql, agent.id, { name: "Agent Recruit", stage: "Outreach" }, now);
    await saveOwnRecruit(sql, peer.id, { name: "Peer Recruit", stage: "Studying" }, now);
    await saveOwnRecruit(sql, child.id, { name: "Child Recruit", stage: "Exam passed" }, now);
    await saveOwnRecruit(sql, grand.id, { name: "Grand Recruit", stage: "Training" }, now);
    await saveOwnRecruit(sql, outsider.id, { name: "Outside Recruit", stage: "Outreach" }, now);
    const deal = { annualPremium: 900, carrier: "Aetna", product: "ACC Final Expense Level Benefit", soldDate: "2026-11-20", effectiveDate: "2026-12-01", needsCancel: false as const, pipeline: "Underwriting" as const };
    await submitDeal(sql, agent.id, { ...deal, clientName: "Agent Client", phone: "555-010-2222", policyNumber: "A-1" }, now);
    await submitDeal(sql, peer.id, { ...deal, clientName: "Peer Client", phone: "555-010-2223", policyNumber: "P-1", pipeline: "Approved" }, now);
    await submitDeal(sql, child.id, { ...deal, clientName: "Child Client", phone: "555-010-2224", policyNumber: "C-1" }, now);
    await submitDeal(sql, grand.id, { ...deal, clientName: "Grand Client", phone: "555-010-2225", policyNumber: "G-1" }, now);

    const agentView = await pipelineDesk(sql, agent.id, false);
    expect(agentView.scope).toBe("direct");
    expect(names(agentView.recruits)).toEqual(["Agent Recruit"]);
    expect(names(agentView.agents)).toEqual(["agent", "child"]);
    expect(agentView.agents.find((row) => row.name === "child")?.viewOnly).toBe(true);
    expect(flat(agentView.hierarchy).map((row) => row.name)).toEqual(["agent", "child"]);
    expect(flat(agentView.hierarchy).some((row) => row.depth > 1)).toBe(false);
    expect(agentView.policies.map((row) => row.clientName).sort()).toEqual(["Agent Client", "Child Client"]);

    const managerView = await pipelineDesk(sql, manager.id, true);
    expect(managerView.scope).toBe("full");
    expect(names(managerView.recruits)).toEqual(["Agent Recruit", "Child Recruit", "Grand Recruit", "Peer Recruit"]);
    expect(names(managerView.agents)).toEqual(["agent", "child", "grand", "manager", "peer"]);
    expect(names(managerView.agents)).not.toContain("outsider");
    expect(flat(managerView.hierarchy).map((row) => `${row.depth}:${row.name}`).sort()).toEqual(["0:manager", "1:child", "2:grand"]);
    expect(managerView.policies.map((row) => row.clientName).sort()).toEqual(["Agent Client", "Child Client", "Grand Client", "Peer Client"]);

    const childView = await pipelineDesk(sql, child.id, true);
    expect(names(childView.recruits)).toEqual(["Child Recruit", "Grand Recruit"]);
    expect(names(childView.agents)).toEqual(["child", "grand"]);
    expect(childView.policies.map((row) => row.clientName).sort()).toEqual(["Child Client", "Grand Client"]);
  });
});
