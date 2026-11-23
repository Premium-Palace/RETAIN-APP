import { describe, expect, it } from "vitest";
import { LICENSE_SEED } from "../src/domain/licensing-seed";
import { licenseTable, listDirectory } from "../src/server/workspace";
import { createSql } from "./helpers";

describe("reference tables", () => {
  it("seeds agent-service numbers and a please-verify note", async () => {
    const sql = createSql();
    const rows = await listDirectory(sql);
    const aflac = rows.find((row) => row.name === "Aflac");
    expect(aflac?.phones).toBe("(877) 772-3522");
    expect(aflac?.verify_note).toBe("Please verify");
    expect(rows.find((row) => row.name === "Aetna")?.phones).toBe("");
    expect(rows.find((row) => row.name === "Liberty")?.phones).toContain("(800) 731-4300");
  });

  it("seeds 50 states plus DC with a source and a verify note", async () => {
    expect(LICENSE_SEED).toHaveLength(51);
    const sql = createSql();
    const rows = await licenseTable(sql);
    expect(rows).toHaveLength(51);
    const texas = rows.find((row) => row.state === "Texas");
    expect(texas?.application_fee).toContain("$50");
    expect(texas?.verify_note).toBe("Please verify");
    expect(texas?.source_url).toContain("nipr.com");
    const indiana = rows.find((row) => row.state === "Indiana");
    expect(indiana?.exam).toContain("$69");
  });
});
