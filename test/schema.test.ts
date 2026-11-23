import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCOUNT_CONTROL_SQL, AGENCY_SQL, ASSISTANT_SQL, CARRIERS_SQL, COMP_SQL, DOCUMENTS_SQL, MIGRATION_SQL, OWNER_INVITES_SQL, PIPELINE_SQL, SIGN_IN_SQL, TEAMS_SQL, WORKSPACE_SQL } from "../src/server/schema";

describe("schema", () => {
  it("keeps the Wrangler migration file identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(MIGRATION_SQL);
  });

  it("keeps the assistant migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0002_assistant.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(ASSISTANT_SQL);
  });

  it("keeps the teams migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0003_teams.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(TEAMS_SQL);
  });

  it("keeps the complimentary access migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0004_comp.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(COMP_SQL);
  });

  it("keeps the sign-in migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0005_sign_ins.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(SIGN_IN_SQL);
  });

  it("keeps the account control migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0006_account_controls.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(ACCOUNT_CONTROL_SQL);
  });

  it("keeps the documents migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0007_documents.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(DOCUMENTS_SQL);
  });

  it("keeps the carrier migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0008_carriers.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(CARRIERS_SQL);
  });

  it("keeps the owner invite migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0009_owner_invites.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(OWNER_INVITES_SQL);
  });

  it("keeps the pipeline migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0010_pipeline.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(PIPELINE_SQL);
  });

  it("keeps the agency migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0011_agency.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(AGENCY_SQL);
  });

  it("keeps the workspace migration identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0012_workspace.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(WORKSPACE_SQL);
  });
});