export type SubscriptionStatus =
  | "inactive"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled";

export type CompAccess = {
  expiresAt: string | null;
  revokedAt: string | null;
};

export type AccessInput = {
  subscriptionStatus: string;
  trialEndsAt: string | null;
  now: string;
  comp?: CompAccess | null;
  disabled?: boolean;
};

export function compIsActive(comp: CompAccess | null | undefined, now: string): boolean {
  if (!comp || comp.revokedAt) return false;
  if (comp.expiresAt && comp.expiresAt <= now) return false;
  return true;
}

export function hasProductAccess(input: AccessInput): boolean {
  if (input.disabled) return false;
  if (compIsActive(input.comp, input.now)) return true;
  if (input.subscriptionStatus === "active") return true;
  if (input.subscriptionStatus === "trialing" && input.trialEndsAt && input.trialEndsAt > input.now) {
    return true;
  }
  return false;
}

export type PlanKind = "standard" | "complimentary" | "trial" | "preview" | "none";

export function planKind(input: AccessInput & { billingMode: "preview" | "stripe" }): PlanKind {
  if (compIsActive(input.comp, input.now)) return "complimentary";
  if (input.subscriptionStatus === "trialing" && input.trialEndsAt && input.trialEndsAt > input.now) return "trial";
  if (input.subscriptionStatus === "active" && input.billingMode === "stripe") return "standard";
  if (input.subscriptionStatus === "active") return "preview";
  return "none";
}

export function signInRefusal(agent: { disabled?: number | boolean | null }): string | null {
  return agent.disabled ? "This account is disabled. Ask the platform owner to turn it back on." : null;
}

export function accessReason(input: AccessInput): "active" | "trial" | "comp" | "subscription_required" {
  if (input.disabled) return "subscription_required";
  if (compIsActive(input.comp, input.now)) return "comp";
  if (input.subscriptionStatus === "active") return "active";
  if (hasProductAccess(input)) return "trial";
  return "subscription_required";
}

export function assertStripeTestKey(secretKey: string): void {
  if (!secretKey.startsWith("sk_test_")) {
    throw new Error("Stripe must stay in test mode. Use a key that starts with sk_test_. Live keys are refused.");
  }
}

export type StripePlan =
  | { action: "ignore" }
  | {
      action: "update";
      agentId?: string;
      customerId?: string;
      subscriptionId?: string;
      status: SubscriptionStatus;
      trialEndsAt?: string | null;
    };

type StripeObject = Record<string, unknown>;

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function mapStripeStatus(status: string | undefined): SubscriptionStatus {
  switch (status) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
    case "unpaid":
    case "incomplete":
    case "paused":
      return "past_due";
    case "canceled":
    case "cancelled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "inactive";
  }
}

function trialEndIso(trialEnd: unknown): string | null {
  if (typeof trialEnd !== "number") return null;
  return new Date(trialEnd * 1000).toISOString();
}

export function planStripeEvent(event: { id?: string; type?: string; data?: { object?: StripeObject } }): StripePlan {
  const type = event.type ?? "";
  const object = event.data?.object ?? {};
  if (type === "checkout.session.completed") {
    const agentId = asString(object.client_reference_id) ?? asString((object.metadata as StripeObject | undefined)?.agent_id);
    const customerId = asString(object.customer);
    const subscriptionId = asString(object.subscription);
    if (!agentId && !customerId) return { action: "ignore" };
    return {
      action: "update",
      agentId,
      customerId,
      subscriptionId,
      status: "active",
    };
  }
  if (type === "customer.subscription.updated" || type === "customer.subscription.created") {
    return {
      action: "update",
      customerId: asString(object.customer),
      subscriptionId: asString(object.id),
      status: mapStripeStatus(asString(object.status)),
      trialEndsAt: trialEndIso(object.trial_end),
    };
  }
  if (type === "customer.subscription.deleted") {
    return {
      action: "update",
      customerId: asString(object.customer),
      subscriptionId: asString(object.id),
      status: "canceled",
      trialEndsAt: null,
    };
  }
  if (type === "invoice.payment_failed") {
    return {
      action: "update",
      customerId: asString(object.customer),
      subscriptionId: asString(object.subscription),
      status: "past_due",
    };
  }
  return { action: "ignore" };
}

export async function verifyStripeSignature(
  payload: string,
  header: string | null | undefined,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, value] = part.split("=");
      return [key, value];
    }),
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!timestamp || !signature) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(expected, signature);
}

export function timingSafeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  const length = Math.max(a.length, b.length);
  let mismatch = a.length === b.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return mismatch === 0;
}
