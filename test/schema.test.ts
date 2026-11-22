import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MIGRATION_SQL } from "../src/server/schema";

describe("schema", () => {
  it("keeps the Wrangler migration file identical to the runtime schema", () => {
    const file = readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8").trim();
    expect(file).toBe(MIGRATION_SQL);
  });
});