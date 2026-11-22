import { describe, expect, it } from "vitest";
import { evaluateAlert } from "../src/domain/alerts";
import { runDailyAlerts } from "../src/server/job";
import { createPolicy, insertAgent } from "../src/server/repo";
import { createSql } from "./helpers";

describe("daily lapse alerts", () => {
  it("flags newly past-due active policies and skips agents without access", async () => {
    const sql = createSql();
    const now = new Date("2026-11-22T14:00:00.000Z");
    const stamp = now.toISOString();
    const casey = await insertAgent(sql, {
      email: "casey@example.com",
      passwordHash: "x",
      name: "Casey Mora",
      phone: "+1 555-010-0140",
      agencyName: "Northwind Life",
      subscriptionStatus: "active",
      trialEndsAt: null,
      now: stamp,
    });
    const jordan = await insertAgent(sql, {
      email: "jordan@example.com",
      passwordHash: "x",
      name: "Jordan Pike",
      phone: "+1 555-010-0141",
      agencyName: "Northwind Life",
      subscriptionStatus: "inactive",
      trialEndsAt: null,
      now: stamp,
    });
    await createPolicy(
      sql,
      casey.id,
      {
        clientName: "Elena Voss",
        carrier: "Northstar Life",
        policyNumber: "NS-1",
        writingAgent: "Casey Mora",
        status: "Active",
        paidToDate: "2026-11-19",
        graceEnd: "2026-11-26",
      },
      stamp,
    );
    await createPolicy(
      sql,
      casey.id,
      {
        clientName: "Helen Cho",
        carrier: "Northstar Life",
        policyNumber: "NS-2",
        writingAgent: "Casey Mora",
        status: "Active",
        paidToDate: "2026-12-01",
        graceEnd: "2026-12-20",
      },
      stamp,
    );
    await createPolicy(
      sql,
      jordan.id,
      {
        clientName: "Marcus Hale",
        carrier: "Harbor and Pine",
        policyNumber: "HP-1",
        writingAgent: "Jordan Pike",
        status: "Active",
        paidToDate: "2026-11-01",
        graceEnd: "2026-11-10",
      },
      stamp,
    );

    const summaries = await runDailyAlerts(sql, {
      now,
      graceWarningDays: 7,
      deliver: async () => "logged",
    });
    expect(summaries).toHaveLength(1);
    expect(summaries[0].agent.id).toBe(casey.id);
    expect(summaries[0].flagged.map((item) => item.clientName)).toEqual(["Elena Voss"]);
    expect(summaries[0].body).toContain("newly flagged");

    const elena = await sql.get<{ potential_lapse: number }>(
      "SELECT potential_lapse FROM policies WHERE policy_number = 'NS-1'",
    );
    const helen = await sql.get<{ potential_lapse: number }>(
      "SELECT potential_lapse FROM policies WHERE policy_number = 'NS-2'",
    );
    const marcus = await sql.get<{ potential_lapse: number }>(
      "SELECT potential_lapse FROM policies WHERE policy_number = 'HP-1'",
    );
    expect(elena?.potential_lapse).toBe(1);
    expect(helen?.potential_lapse).toBe(0);
    expect(marcus?.potential_lapse).toBe(0);

    const second = await runDailyAlerts(sql, { now, graceWarningDays: 7, deliver: async () => "logged" });
    expect(second).toHaveLength(0);
    const outbox = await sql.all("SELECT agent_id, status FROM email_outbox");
    expect(outbox).toEqual([{ agent_id: casey.id, status: "logged" }]);
  });

  it("describes grace windows and clears a flag once the policy is current", () => {
    expect(
      evaluateAlert(
        { id: "1", status: "Active", paidToDate: "2026-12-01", graceEnd: "2026-11-24", potentialLapse: false },
        "2026-11-22",
        7,
      ).reason,
    ).toBe("Grace period ends in 2 days");
    expect(
      evaluateAlert(
        { id: "1", status: "Active", paidToDate: "2026-12-01", graceEnd: "2026-12-20", potentialLapse: true },
        "2026-11-22",
        7,
      ).clear,
    ).toBe(true);
    expect(
      evaluateAlert(
        { id: "1", status: "Lapsed", paidToDate: "2026-10-01", graceEnd: "2026-10-15", potentialLapse: true },
        "2026-11-22",
        7,
      ).clear,
    ).toBe(true);
  });
});
