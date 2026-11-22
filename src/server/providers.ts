import { fillTemplate, templateFor, type DraftKind, type DraftTone, type TemplateFacts } from "../domain/messaging";
import { assertStripeTestKey } from "../domain/billing";

export async function draftWithLlm(options: {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  kind: DraftKind;
  tone: DraftTone;
  facts: TemplateFacts;
}): Promise<{ text: string; source: "llm" | "template" }> {
  const template = fillTemplate(templateFor(options.kind, options.tone), options.facts);
  if (!options.apiKey || options.provider === "template" || options.provider === "") {
    return { text: template, source: "template" };
  }
  try {
    const prompt = [
      "Draft one SMS for a life insurance agent.",
      "Use only the facts given. Do not invent amounts, dates, or policy numbers.",
      `Tone: ${options.tone}.`,
      "Return only the message text.",
      "End with this exact sentence: Reply STOP to opt out.",
      `Facts: ${JSON.stringify(options.facts)}`,
      `Starting point: ${template}`,
    ].join("\n");
    const text =
      options.provider === "anthropic"
        ? await anthropic(options, prompt)
        : await openaiCompatible(options, prompt);
    return { text: fillTemplate(text, options.facts), source: "llm" };
  } catch {
    return { text: template, source: "template" };
  }
}

async function openaiCompatible(
  options: { apiKey: string; model: string; baseUrl: string },
  prompt: string,
): Promise<string> {
  const base = (options.baseUrl || "https://api.openai.com").replace(/\/$/, "");
  const response = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: options.model || "gpt-4o-mini",
      temperature: 0.4,
      messages: [
        { role: "system", content: "You write short, plain SMS copy for licensed life insurance agents." },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!response.ok) throw new Error(`LLM request failed (${response.status})`);
  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("LLM returned an empty draft.");
  return text;
}

async function anthropic(options: { apiKey: string; model: string }, prompt: string): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": options.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: options.model || "claude-3-5-haiku-latest",
      max_tokens: 400,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!response.ok) throw new Error(`LLM request failed (${response.status})`);
  const payload = (await response.json()) as { content?: { text?: string }[] };
  const text = payload.content?.map((block) => block.text ?? "").join("").trim();
  if (!text) throw new Error("LLM returned an empty draft.");
  return text;
}

export async function createCheckoutSession(options: {
  secretKey: string;
  priceId: string;
  appUrl: string;
  agentId: string;
  email: string;
  customerId?: string | null;
}): Promise<string> {
  assertStripeTestKey(options.secretKey);
  if (!options.priceId) throw new Error("Set STRIPE_PRICE_ID to a $20/month test price.");
  const body = new URLSearchParams({
    mode: "subscription",
    success_url: `${options.appUrl}/billing?checkout=success`,
    cancel_url: `${options.appUrl}/billing?checkout=cancel`,
    client_reference_id: options.agentId,
    "metadata[agent_id]": options.agentId,
    "line_items[0][price]": options.priceId,
    "line_items[0][quantity]": "1",
    "subscription_data[metadata][agent_id]": options.agentId,
  });
  if (options.customerId) body.set("customer", options.customerId);
  else body.set("customer_email", options.email);
  const response = await stripeForm(options.secretKey, "/v1/checkout/sessions", body);
  const url = response.url;
  if (typeof url !== "string") throw new Error("Stripe did not return a Checkout URL.");
  return url;
}

export async function createPortalSession(options: {
  secretKey: string;
  appUrl: string;
  customerId: string;
}): Promise<string> {
  assertStripeTestKey(options.secretKey);
  const body = new URLSearchParams({
    customer: options.customerId,
    return_url: `${options.appUrl}/billing`,
  });
  const response = await stripeForm(options.secretKey, "/v1/billing_portal/sessions", body);
  const url = response.url;
  if (typeof url !== "string") throw new Error("Stripe did not return a Customer Portal URL.");
  return url;
}

async function stripeForm(secretKey: string, path: string, body: URLSearchParams): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.stripe.com${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      (payload.error as { message?: string } | undefined)?.message ?? `Stripe request failed (${response.status})`;
    throw new Error(message);
  }
  return payload;
}

export async function sendTwilioMessage(options: {
  accountSid: string;
  authToken: string;
  from: string;
  to: string;
  body: string;
}): Promise<{ sid: string }> {
  const auth = btoa(`${options.accountSid}:${options.authToken}`);
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(options.accountSid)}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: options.to, From: options.from, Body: options.body }),
    },
  );
  const payload = (await response.json()) as { sid?: string; message?: string };
  if (!response.ok || !payload.sid) {
    throw new Error(payload.message || `Twilio send failed (${response.status})`);
  }
  return { sid: payload.sid };
}

export async function twilioSignature(url: string, params: Record<string, string>, token: string): Promise<string> {
  const keys = Object.keys(params).sort();
  const payload = url + keys.map((key) => key + params[key]).join("");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(token),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  let binary = "";
  for (const byte of signed) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function sendEmail(options: {
  provider: string;
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
}): Promise<"sent" | "logged"> {
  if (options.provider !== "resend" || !options.apiKey || !options.from) return "logged";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: options.from,
      to: [options.to],
      subject: options.subject,
      text: options.text,
    }),
  });
  if (!response.ok) throw new Error(`Email send failed (${response.status})`);
  return "sent";
}
