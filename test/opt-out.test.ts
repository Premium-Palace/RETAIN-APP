import { describe, expect, it } from "vitest";
import { OPT_OUT_LINE, TEMPLATES, classifyInbound, decideSend, ensureOptOut, fillTemplate } from "../src/domain/messaging";
import { twilioSignature } from "../src/server/providers";
import { createPolicy, insertAgent, recordInbound } from "../src/server/repo";
import { createSql } from "./helpers";

describe("opt-out handling", () => {
  it("blocks future sends after STOP, keeps the other agent's book untouched, and logs the inbound text", async () => {
    const sql = createSql();
    const now = "2026-11-22T15:00:00.000Z";
    const casey = await insertAgent(sql, {
      email: "casey@example.com",
      passwordHash: "x",
      name: "Casey Mora",
      phone: "+1 555-010-0140",
      agencyName: "Northwind Life",
      subscriptionStatus: "active",
      trialEndsAt: null,
      now,
    });
    const jordan = await insertAgent(sql, {
      email: "jordan@example.com",
      passwordHash: "x",
      name: "Jordan Pike",
      phone: "+1 555-010-0141",
      agencyName: "Northwind Life",
      subscriptionStatus: "active",
      trialEndsAt: null,
      now,
    });
    const shared = {
      clientName: "Elena Voss",
      phone: "(555) 010-0101",
      carrier: "Northstar Life",
      policyNumber: "NS-44021",
      writingAgent: "Casey Mora",
      status: "Lapsed" as const,
      smsConsent: true,
    };
    const caseyPolicy = await createPolicy(sql, casey.id, shared, now);
    const jordanPolicy = await createPolicy(sql, jordan.id, { ...shared, policyNumber: "NS-99999" }, now);

    expect(classifyInbound(" stop ")).toBe("stop");
    expect(classifyInbound("STOPALL")).toBe("stop");
    expect(classifyInbound("please stop")).toBe("other");
    expect(classifyInbound("START")).toBe("start");

    const stopped = await recordInbound(sql, {
      agentId: casey.id,
      from: "+15550100101",
      to: "+15550100140",
      body: "STOP",
      now,
    });
    expect(stopped.classification).toBe("stop");
    expect(stopped.policyIds).toEqual([caseyPolicy.id]);

    const caseyAfter = await sql.get<{ sms_opted_out: number; sms_consent: number }>(
      "SELECT sms_opted_out, sms_consent FROM policies WHERE id = ?",
      [caseyPolicy.id],
    );
    const jordanAfter = await sql.get<{ sms_opted_out: number; sms_consent: number }>(
      "SELECT sms_opted_out, sms_consent FROM policies WHERE id = ?",
      [jordanPolicy.id],
    );
    expect(caseyAfter).toEqual({ sms_opted_out: 1, sms_consent: 0 });
    expect(jordanAfter).toEqual({ sms_opted_out: 0, sms_consent: 1 });

    const blocked = decideSend({
      body: `Hello. ${OPT_OUT_LINE}`,
      consent: false,
      optedOut: true,
      twilioReady: true,
      approved: true,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toMatch(/opted out/);

    const messages = await sql.all<{ direction: string; body: string; agent_id: string }>(
      "SELECT direction, body, agent_id FROM messages",
    );
    expect(messages).toEqual([{ direction: "inbound", body: "STOP", agent_id: casey.id }]);
    const consent = await sql.get<{ consented: number; source: string }>(
      "SELECT consented, source FROM consent_events WHERE agent_id = ? AND source = 'inbound_stop'",
      [casey.id],
    );
    expect(consent?.source).toBe("inbound_stop");
    expect(consent?.consented).toBe(0);

    await recordInbound(sql, { agentId: casey.id, from: "+1 555-010-0101", to: "+15550100140", body: "START", now });
    const resumed = await sql.get<{ sms_opted_out: number; sms_consent: number }>(
      "SELECT sms_opted_out, sms_consent FROM policies WHERE id = ?",
      [caseyPolicy.id],
    );
    expect(resumed).toEqual({ sms_opted_out: 0, sms_consent: 0 });
    const stillNeedsConsent = decideSend({
      body: `Hello again. ${OPT_OUT_LINE}`,
      consent: false,
      optedOut: false,
      twilioReady: true,
      approved: true,
    });
    expect(stillNeedsConsent.ok).toBe(false);
  });

  it("refuses unapproved sends and keeps the opt-out line on every template", () => {
    expect(
      decideSend({
        body: `Hi there. ${OPT_OUT_LINE}`,
        consent: true,
        optedOut: false,
        twilioReady: true,
        approved: false,
      }).ok,
    ).toBe(false);
    expect(
      decideSend({
        body: "Hi there.",
        consent: true,
        optedOut: false,
        twilioReady: true,
        approved: true,
      }).ok,
    ).toBe(false);
    expect(
      decideSend({
        body: `Hi there. ${OPT_OUT_LINE}`,
        consent: true,
        optedOut: false,
        twilioReady: false,
        approved: true,
      }).ok,
    ).toBe(false);
    const filled = fillTemplate(TEMPLATES.lapsed.friendly, {
      firstName: "Elena",
      agentName: "Casey Mora",
      carrier: "Northstar Life",
      phone: "+1 555-010-0140",
      graceDate: "Nov 30, 2026",
    });
    expect(filled.endsWith(OPT_OUT_LINE)).toBe(true);
    expect(filled.match(/Reply STOP to opt out\./g)).toHaveLength(1);
    expect(ensureOptOut("Call me today.")).toBe(`Call me today. ${OPT_OUT_LINE}`);
    expect(TEMPLATES.potential.friendly).toContain("{GraceDate}");
    expect(TEMPLATES.lapsed.friendly).toContain("reinstated");
  });

  it("builds a Twilio signature that matches the request", async () => {
    const params = { Body: "STOP", From: "+15550100101", To: "+15550100140" };
    const url = "https://retain.example/api/twilio/inbound";
    const token = "auth-token";
    const signature = await twilioSignature(url, params, token);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(token),
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    const payload = url + "BodySTOP" + "From+15550100101" + "To+15550100140";
    const expectedBytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
    let binary = "";
    for (const byte of expectedBytes) binary += String.fromCharCode(byte);
    expect(signature).toBe(btoa(binary));
  });
});
