import { describe, expect, it } from "vitest";
import { applyPipelineChange, endOfDayDefault, isSellingDay, previousSellingDay, sellingDaysBetween } from "../src/domain/pipeline";
import { submitDeal, updateDeal, upsertKpi } from "../src/server/desk";
import { insertAgent } from "../src/server/repo";
import { createSql } from "./helpers";

const now = "2026-11-23T18:00:00.000Z";

describe("sales pipeline", () => {
  it("moves a deal from underwriting to approved to issue paid, and blocks a step backward", async () => {
    const sql = createSql();
    const agent = await insertAgent(sql, {
      email: "casey@example.com",
      passwordHash: "x",
      name: "Casey Mora",
      phone: "",
      agencyName: "Premium Palace",
      subscriptionStatus: "active",
      trialEndsAt: null,
      now,
    });
    const deal = await submitDeal(sql, agent.id, {
      clientName: "Ada Example",
      phone: "555-010-2001",
      annualPremium: 1200,
      policyNumber: "AE-1",
      carrier: "Aetna",
      product: "ACC Final Expense Level Benefit",
      soldDate: "2026-11-23",
      effectiveDate: "2026-12-01",
      needsCancel: true,
      pipeline: "Underwriting",
    }, now);
    expect(deal?.pipeline_status).toBe("Underwriting");
    const tasks = await sql.all<{ title: string }>("SELECT title FROM crm_tasks WHERE policy_id = ?", [deal?.id]);
    expect(tasks.map((task) => task.title)).toEqual([
      "Mark approved",
      "Confirm old policy is canceled",
      "Mark the policy issue paid",
      "Confirm welcome packet was received",
    ]);
    const approved = await updateDeal(sql, agent.id, deal!.id, { pipeline: "Approved" }, now);
    expect(approved?.pipeline_status).toBe("Approved");
    expect(approved?.approved_at).toBe(now);
    const issued = await updateDeal(sql, agent.id, deal!.id, { pipeline: "Issue Paid" }, now);
    expect(issued?.pipeline_status).toBe("Issue Paid");
    expect(issued?.issue_paid_at).toBe(now);
    expect(issued?.status).toBe("Active");
    await expect(updateDeal(sql, agent.id, deal!.id, { pipeline: "Underwriting" }, now)).rejects.toThrow(/cannot move back/);
    expect(applyPipelineChange({ pipeline: "Underwriting", approvedAt: null, issuePaidAt: null }, "Cancelled", now).pipeline).toBe("Cancelled");
  });

  it("upserts one KPI row per agent per day", async () => {
    const sql = createSql();
    const casey = await insertAgent(sql, { email: "casey@example.com", passwordHash: "x", name: "Casey", phone: "", agencyName: "", subscriptionStatus: "active", trialEndsAt: null, now });
    const jordan = await insertAgent(sql, { email: "jordan@example.com", passwordHash: "x", name: "Jordan", phone: "", agencyName: "", subscriptionStatus: "active", trialEndsAt: null, now });
    await upsertKpi(sql, casey.id, { day: "2026-11-23", dials: 10, answers: 4, presentations: 2, appointments: 1, leadSpend: 25, deposits: 0 }, now);
    await upsertKpi(sql, casey.id, { day: "2026-11-23", dials: 40, answers: 9, presentations: 3, appointments: 2, leadSpend: 0, deposits: 100 }, now);
    await upsertKpi(sql, jordan.id, { day: "2026-11-23", dials: 5, answers: 1, presentations: 0, appointments: 0, leadSpend: 0, deposits: 0 }, now);
    const rows = await sql.all<{ agent_id: string; dials: number; deposits: number }>("SELECT agent_id, dials, deposits FROM daily_kpis ORDER BY dials");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.agent_id === casey.id)).toMatchObject({ dials: 40, deposits: 100 });
  });

  it("treats Monday through Friday as selling days and picks the last complete day before 8pm ET", () => {
    expect(isSellingDay("2026-11-23")).toBe(true);
    expect(isSellingDay("2026-11-21")).toBe(false);
    expect(previousSellingDay("2026-11-23")).toBe("2026-11-20");
    expect(sellingDaysBetween("2026-11-16", "2026-11-22")).toBe(5);
    expect(endOfDayDefault(new Date("2026-11-23T20:00:00.000Z"))).toBe("2026-11-20");
    expect(endOfDayDefault(new Date("2026-11-24T02:00:00.000Z"))).toBe("2026-11-23");
    expect(endOfDayDefault(new Date("2026-11-21T15:00:00.000Z"))).toBe("2026-11-20");
  });
});
