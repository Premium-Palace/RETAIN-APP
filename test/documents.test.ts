import { describe, expect, it } from "vitest";
import { IN_FORCE_WARNING, SURRENDER_DISCLAIMER, surrenderDisclaimer } from "../src/domain/surrender";
import {
  createLink,
  openLink,
  prepareSurrenderSend,
  previewSurrender,
  revokeLink,
  savePdf,
  updatePriorCoverage,
  type FileStore,
} from "../src/server/documents";
import { createPolicy, insertAgent } from "../src/server/repo";
import type { Sql } from "../src/server/sql";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";
const store: FileStore = {
  async put() {
    throw new Error("small files stay in the database");
  },
  async get() {
    return null;
  },
};

function pdf(text = "%PDF-1.4 test packet"): Uint8Array {
  return new TextEncoder().encode(text);
}

async function person(sql: Sql, email: string) {
  return insertAgent(sql, {
    email,
    passwordHash: "x",
    name: email,
    phone: "+1 555-010-0140",
    agencyName: "Premium Palace",
    subscriptionStatus: "active",
    trialEndsAt: null,
    now,
  });
}

describe("client documents", () => {
  it("keeps packets and links inside one agent's book", async () => {
    const sql = createSql();
    const casey = await person(sql, "casey@example.com");
    const jordan = await person(sql, "jordan@example.com");
    const policy = await createPolicy(sql, casey.id, {
      clientName: "Elena Voss",
      carrier: "Northstar Life",
      policyNumber: "NS-1",
      status: "Active",
      writingAgent: "Casey",
    }, now);
    const saved = await savePdf(sql, store, {
      agentId: casey.id,
      policyId: policy.id,
      kind: "packet",
      filename: "packet.pdf",
      bytes: pdf(),
      now,
    });
    await expect(savePdf(sql, store, { agentId: jordan.id, policyId: policy.id, kind: "packet", filename: "x.pdf", bytes: pdf(), now })).rejects.toThrow(/not found/);
    const link = await createLink(sql, casey.id, saved.id, now);
    await expect(revokeLink(sql, jordan.id, link.id, now)).rejects.toThrow(/not found/);
    const opened = await openLink(sql, link.token, now);
    expect("document" in opened).toBe(true);
  });

  it("expires and revokes download links", async () => {
    const sql = createSql();
    const casey = await person(sql, "casey@example.com");
    const policy = await createPolicy(sql, casey.id, {
      clientName: "Elena Voss",
      carrier: "Northstar Life",
      policyNumber: "NS-2",
      status: "Active",
      writingAgent: "Casey",
    }, now);
    const saved = await savePdf(sql, store, { agentId: casey.id, policyId: policy.id, kind: "packet", filename: "packet.pdf", bytes: pdf(), now });
    const link = await createLink(sql, casey.id, saved.id, now);
    await sql.run("UPDATE document_links SET expires_at = ? WHERE id = ?", ["2026-11-01T00:00:00.000Z", link.id]);
    expect(await openLink(sql, link.token, now)).toEqual({ error: "expired" });
    const fresh = await createLink(sql, casey.id, saved.id, now);
    await revokeLink(sql, casey.id, fresh.id, now);
    expect(await openLink(sql, fresh.token, now)).toEqual({ error: "expired" });
  });

  it("blocks a surrender send until the checks are confirmed and includes the disclaimer", async () => {
    const sql = createSql();
    const casey = await person(sql, "casey@example.com");
    const policy = await createPolicy(sql, casey.id, {
      clientName: "Owen Blake",
      carrier: "Kindling Mutual",
      policyNumber: "KM-1",
      status: "Pending issuance",
      writingAgent: "Casey",
    }, now);
    await updatePriorCoverage(sql, casey.id, policy.id, {
      priorCarrier: "New York Life",
      priorPolicyNumber: "OLD-1",
      priorInsured: "Owen Blake",
      priorOwner: "Owen Blake",
      priorFaceAmount: "100000",
    });
    const preview = await previewSurrender(sql, casey.id, policy.id, "Premium Palace");
    expect(preview.text).toContain(surrenderDisclaimer("New York Life"));
    expect(preview.text).toContain(SURRENDER_DISCLAIMER.split("{PriorCarrier}")[0]);
    expect(preview.warning).toBe(IN_FORCE_WARNING);
    expect(preview.text).toContain("Verify this phone number");
    await expect(prepareSurrenderSend(sql, {
      agentId: casey.id,
      policyId: policy.id,
      agencyName: "Premium Palace",
      confirmations: { issuedInForce: true, replacementForms: false, clientRequested: true },
      now,
    })).rejects.toThrow(/Confirm the replacement checks/);
    const sent = await prepareSurrenderSend(sql, {
      agentId: casey.id,
      policyId: policy.id,
      agencyName: "Premium Palace",
      confirmations: { issuedInForce: true, replacementForms: true, clientRequested: true },
      now,
    });
    expect(sent.guide.text).toContain("Do not cancel your existing policy until your new policy is approved and in force.");
  });
});
