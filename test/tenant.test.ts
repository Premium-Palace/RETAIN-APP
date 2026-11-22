import { describe, expect, it } from "vitest";
import { planImport, parseCsv, suggestMapping } from "../src/domain/csv";
import { applyImport, createPolicy, deletePolicy, getPolicy, insertAgent, listPolicies, updatePolicy } from "../src/server/repo";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";

async function agent(sql: ReturnType<typeof createSql>, email: string) {
  return insertAgent(sql, {
    email,
    passwordHash: "pbkdf2$test",
    name: email,
    phone: "+1 555-010-0199",
    agencyName: "Northwind Life",
    subscriptionStatus: "active",
    trialEndsAt: null,
    now,
  });
}

describe("tenant isolation", () => {
  it("keeps each agent's book, edits, deletes, and imports separate", async () => {
    const sql = createSql();
    const casey = await agent(sql, "casey@example.com");
    const jordan = await agent(sql, "jordan@example.com");
    const policy = await createPolicy(
      sql,
      casey.id,
      {
        clientName: "Elena Voss",
        phone: "+1 555-010-0101",
        carrier: "Northstar Life",
        policyNumber: "NS-44021",
        writingAgent: "Casey Mora",
        status: "Active",
        monthlyPremium: 48,
      },
      now,
    );

    expect(await listPolicies(sql, jordan.id, {})).toEqual([]);
    expect(await getPolicy(sql, jordan.id, policy.id)).toBeUndefined();
    expect(
      await updatePolicy(sql, jordan.id, policy.id, { ...baseInput(), clientName: "Stolen Name", monthlyPremium: 1 }, now),
    ).toBeUndefined();
    expect(await deletePolicy(sql, jordan.id, policy.id)).toBe(false);
    expect((await getPolicy(sql, casey.id, policy.id))?.client_name).toBe("Elena Voss");
    expect((await getPolicy(sql, casey.id, policy.id))?.monthly_premium).toBe(48);

    const csv = [
      "Client name,Phone,Carrier,Policy #,Writing agent,Status,Monthly premium",
      "Elena Voss,+1 555-010-0101,Northstar Life,NS-44021,Casey Mora,Active,52",
      "Willa Hart,+1 555-010-0120,Harbor and Pine,HP-88001,Riley Chen,Active,40",
    ].join("\n");
    const parsed = parseCsv(csv);
    const mapping = suggestMapping(parsed.headers);
    const jordanPlan = planImport({
      headers: parsed.headers,
      rows: parsed.rows,
      mapping,
      statusMap: {},
      existingKeys: new Set(),
    });
    expect(jordanPlan.creates).toHaveLength(2);
    expect(jordanPlan.updates).toHaveLength(0);
    await applyImport(sql, jordan.id, jordanPlan.creates, "create", now);
    const jordanUpdate = planImport({
      headers: parsed.headers,
      rows: [["Elena Voss", "+1 555-010-0101", "Northstar Life", "NS-44021", "Casey Mora", "Active", "52"]],
      mapping,
      statusMap: {},
      existingKeys: new Set([jordanPlan.creates[0].dedupeKey]),
    });
    expect(jordanUpdate.updates).toHaveLength(1);
    await applyImport(sql, jordan.id, jordanUpdate.updates, "update", now);

    const caseyBook = await listPolicies(sql, casey.id, {});
    const jordanBook = await listPolicies(sql, jordan.id, {});
    expect(caseyBook).toHaveLength(1);
    expect(jordanBook.map((row) => row.client_name).sort()).toEqual(["Elena Voss", "Willa Hart"]);
    expect(caseyBook[0].monthly_premium).toBe(48);
    expect(jordanBook.find((row) => row.client_name === "Elena Voss")?.monthly_premium).toBe(52);
    expect(jordanBook.find((row) => row.client_name === "Willa Hart")?.agent_id).toBe(jordan.id);
  });
});

function baseInput() {
  return {
    clientName: "Elena Voss",
    carrier: "Northstar Life",
    policyNumber: "NS-44021",
    writingAgent: "Casey Mora",
    status: "Active" as const,
  };
}
