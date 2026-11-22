import { describe, expect, it } from "vitest";
import { accessReason, assertStripeTestKey, hasProductAccess, planStripeEvent, verifyStripeSignature } from "../src/domain/billing";

const now = "2026-11-22T15:00:00.000Z";

describe("subscription gating", () => {
  it("allows active subscriptions and unexpired trials only", () => {
    expect(hasProductAccess({ subscriptionStatus: "active", trialEndsAt: null, now })).toBe(true);
    expect(
      hasProductAccess({
        subscriptionStatus: "trialing",
        trialEndsAt: "2026-12-01T00:00:00.000Z",
        now,
      }),
    ).toBe(true);
    expect(
      hasProductAccess({
        subscriptionStatus: "trialing",
        trialEndsAt: "2026-11-01T00:00:00.000Z",
        now,
      }),
    ).toBe(false);
    for (const status of ["inactive", "past_due", "canceled"]) {
      expect(hasProductAccess({ subscriptionStatus: status, trialEndsAt: null, now })).toBe(false);
      expect(accessReason({ subscriptionStatus: status, trialEndsAt: null, now })).toBe("subscription_required");
    }
  });

  it("refuses live Stripe keys and maps webhook events", () => {
    expect(() => assertStripeTestKey("sk_live_123")).toThrow(/test mode/);
    expect(() => assertStripeTestKey("sk_test_123")).not.toThrow();
    const checkout = planStripeEvent({
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "agent-1", customer: "cus_123", subscription: "sub_123" } },
    });
    expect(checkout).toMatchObject({ action: "update", agentId: "agent-1", status: "active", customerId: "cus_123" });
    const pastDue = planStripeEvent({
      type: "invoice.payment_failed",
      data: { object: { customer: "cus_123", subscription: "sub_123" } },
    });
    expect(pastDue).toMatchObject({ status: "past_due" });
    const deleted = planStripeEvent({
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_123", customer: "cus_123", status: "canceled" } },
    });
    expect(deleted).toMatchObject({ status: "canceled", trialEndsAt: null });
    expect(planStripeEvent({ type: "charge.succeeded", data: { object: {} } })).toEqual({ action: "ignore" });
  });

  it("checks Stripe signatures and rejects stale ones", async () => {
    const payload = JSON.stringify({ id: "evt_1" });
    const secret = "whsec_test";
    const timestamp = 1_700_000_000;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
    const hex = [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const header = `t=${timestamp},v1=${hex}`;
    expect(await verifyStripeSignature(payload, header, secret, timestamp)).toBe(true);
    expect(await verifyStripeSignature(payload, header, secret, timestamp + 10_000)).toBe(false);
    expect(await verifyStripeSignature(payload, header, "whsec_other", timestamp)).toBe(false);
  });
});
