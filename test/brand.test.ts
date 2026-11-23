import { describe, expect, it } from "vitest";
import { DEFAULT_ACCENT, DEFAULT_AGENCY_LABEL, DEFAULT_APP_NAME, DEFAULT_PRIMARY, ON_ACCENT, contrastRatio, defaultBrand, validateBrandInput, validateLogo } from "../src/domain/brand";
import { fillTemplate } from "../src/domain/messaging";
import { DEMO_LOGO_BASE64 } from "../src/server/demo-logo";
import { createPolicy, insertAgent } from "../src/server/repo";
import { createInvite, createTeam, joinTeam, removeMember, teamOverview, updateTeamBrand } from "../src/server/teams";
import type { Sql } from "../src/server/sql";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";

async function person(sql: Sql, email: string) {
  return insertAgent(sql, {
    email,
    passwordHash: "pbkdf2$test",
    name: email,
    phone: "",
    agencyName: "Northwind Life",
    subscriptionStatus: "active",
    trialEndsAt: null,
    now,
  });
}

const valid = {
  appName: "Palace Desk",
  agencyLabel: "Premium Palace",
  primaryColor: "#1b3a4b",
  accentColor: "#0e6e68",
  supportEmail: "desk@premiumpalace.example",
  supportPhone: "+1 555-010-0140",
  slug: "premium-palace",
  poweredBy: true,
};

describe("brand input", () => {
  it("uses a black and gold Palace Desk default with readable gold text", () => {
    expect(defaultBrand()).toMatchObject({
      appName: DEFAULT_APP_NAME,
      agencyLabel: DEFAULT_AGENCY_LABEL,
      primaryColor: DEFAULT_PRIMARY,
      accentColor: DEFAULT_ACCENT,
    });
    expect(DEFAULT_APP_NAME).toBe("Palace Desk");
    expect(DEFAULT_AGENCY_LABEL).toBe("Premium Palace");
    expect(DEFAULT_PRIMARY).toBe("#0a0a0a");
    expect(DEFAULT_ACCENT).toBe("#d4af37");
    expect(contrastRatio(ON_ACCENT, DEFAULT_ACCENT)).toBeGreaterThanOrEqual(4.5);
    expect(validateBrandInput({ ...valid, primaryColor: DEFAULT_PRIMARY, accentColor: DEFAULT_ACCENT }).ok).toBe(true);
  });

  it("rejects bad colors, reserved links, and unsafe logos", () => {
    expect(validateBrandInput({ ...valid, primaryColor: "blue" }).ok).toBe(false);
    expect(validateBrandInput({ ...valid, primaryColor: "#eeeeee" }).ok).toBe(false);
    expect(validateBrandInput({ ...valid, accentColor: "#ffffff" }).ok).toBe(false);
    expect(validateBrandInput({ ...valid, slug: "login" }).ok).toBe(false);
    expect(validateBrandInput({ ...valid, supportEmail: "not-an-email" }).ok).toBe(false);
    expect(validateBrandInput(valid).ok).toBe(true);
    const png = Uint8Array.from(atob(DEMO_LOGO_BASE64), (char) => char.charCodeAt(0));
    expect(validateLogo(png, "image/png").ok).toBe(true);
    expect(validateLogo(png, "image/svg+xml").ok).toBe(false);
    expect(validateLogo(new Uint8Array(512 * 1024 + 1), "image/png").ok).toBe(false);
    expect(fillTemplate("Hi from {AgencyName}.", { ...blankFacts(), agencyName: "Premium Palace" })).toContain("Premium Palace");
  });
});

describe("branding permissions", () => {
  it("lets only that team's manager edit branding, and stats hide client names", async () => {
    const sql = createSql();
    const casey = await person(sql, "casey@example.com");
    const jordan = await person(sql, "jordan@example.com");
    const other = await person(sql, "other@example.com");
    const palace = await createTeam(sql, casey.id, "Premium Palace", now);
    const otherTeam = await createTeam(sql, other.id, "Other Desk", now);
    expect(palace.role).toBe("manager");

    await expect(updateTeamBrand(sql, casey.id, otherTeam.team!.id, valid, now)).rejects.toThrow(/another team/);
    await expect(updateTeamBrand(sql, jordan.id, palace.team!.id, valid, now)).rejects.toThrow(/another team/);
    const saved = await updateTeamBrand(sql, casey.id, palace.team!.id, valid, now);
    expect(saved.brand.appName).toBe("Palace Desk");

    const invite = await createInvite(sql, casey.id, now);
    await joinTeam(sql, jordan.id, invite.code, now);
    await expect(updateTeamBrand(sql, jordan.id, palace.team!.id, valid, now)).rejects.toThrow(/manager/);
    const agentView = await teamOverview(sql, jordan.id);
    expect(agentView.members).toBeNull();
    expect(agentView.stats).toBeNull();

    await createPolicy(
      sql,
      casey.id,
      { clientName: "Elena Voss", carrier: "Northstar Life", policyNumber: "NS-1", status: "Lapsed", writingAgent: "Casey" },
      now,
    );
    const managerView = await teamOverview(sql, casey.id);
    expect(JSON.stringify(managerView.stats)).not.toContain("Elena");
    expect(managerView.stats).toMatchObject({ policies: 1, lapsed: 1, atRisk: 1, members: 2 });

    await removeMember(sql, casey.id, jordan.id);
    expect((await teamOverview(sql, jordan.id)).team).toBeNull();
    const kept = await sql.get<{ client_name: string }>("SELECT client_name FROM policies WHERE agent_id = ?", [casey.id]);
    expect(kept?.client_name).toBe("Elena Voss");
  });
});

function blankFacts() {
  return { firstName: "Elena", agentName: "Casey", carrier: "Northstar", phone: "555", graceDate: "Nov 30" };
}
