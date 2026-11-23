export interface Env {
  DB: D1Database;
  SESSIONS: KVNamespace;
  ASSETS?: Fetcher;
  FILES?: R2Bucket;
  ALLOW_FREE_TRIAL?: string;
  FREE_TRIAL_DAYS?: string;
  BILLING_MODE?: string;
  GRACE_WARNING_DAYS?: string;
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_ID?: string;
  APP_URL?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM_NUMBER?: string;
  TWILIO_WEBHOOK_URL?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  SEED_ENABLED?: string;
  SEED_ON_BOOT?: string;
  OWNER_EMAILS?: string;
}

export type AppConfig = {
  allowFreeTrial: boolean;
  freeTrialDays: number;
  billingMode: "preview" | "stripe";
  graceWarningDays: number;
  seedEnabled: boolean;
  seedOnBoot: boolean;
  stripeKey: string;
  stripeWebhookSecret: string;
  stripePriceId: string;
  appUrl: string;
  llmProvider: string;
  llmModel: string;
  llmApiKey: string;
  llmBaseUrl: string;
  emailProvider: string;
  emailApiKey: string;
  emailFrom: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioFromNumber: string;
  twilioWebhookUrl: string;
  tokenEncryptionKey: string;
  ownerEmails: string[];
};

export function readConfig(env: Env, requestUrl?: string): AppConfig {
  const origin = requestUrl ? new URL(requestUrl).origin : "";
  return {
    allowFreeTrial: env.ALLOW_FREE_TRIAL !== "false",
    freeTrialDays: positiveInt(env.FREE_TRIAL_DAYS, 14),
    billingMode: env.BILLING_MODE === "preview" ? "preview" : "stripe",
    graceWarningDays: positiveInt(env.GRACE_WARNING_DAYS, 7),
    seedEnabled: env.SEED_ENABLED === "true",
    seedOnBoot: env.SEED_ON_BOOT === "true",
    stripeKey: env.STRIPE_SECRET_KEY?.trim() ?? "",
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() ?? "",
    stripePriceId: env.STRIPE_PRICE_ID?.trim() ?? "",
    appUrl: (env.APP_URL?.trim() || origin).replace(/\/$/, ""),
    llmProvider: (env.LLM_PROVIDER?.trim() || "openai").toLowerCase(),
    llmModel: env.LLM_MODEL?.trim() || "gpt-4o-mini",
    llmApiKey: env.LLM_API_KEY?.trim() ?? "",
    llmBaseUrl: env.LLM_BASE_URL?.trim() || "https://api.openai.com",
    emailProvider: (env.EMAIL_PROVIDER?.trim() || "resend").toLowerCase(),
    emailApiKey: env.EMAIL_API_KEY?.trim() ?? "",
    emailFrom: env.EMAIL_FROM?.trim() ?? "",
    twilioAccountSid: env.TWILIO_ACCOUNT_SID?.trim() ?? "",
    twilioAuthToken: env.TWILIO_AUTH_TOKEN?.trim() ?? "",
    twilioFromNumber: env.TWILIO_FROM_NUMBER?.trim() ?? "",
    twilioWebhookUrl: env.TWILIO_WEBHOOK_URL?.trim() ?? "",
    tokenEncryptionKey: env.TOKEN_ENCRYPTION_KEY?.trim() ?? "",
    ownerEmails: parseOwnerEmails(env.OWNER_EMAILS),
  };
}

export function parseOwnerEmails(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean))];
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function stripeState(config: AppConfig): "off" | "test" | "refused" {
  if (!config.stripeKey) return "off";
  return config.stripeKey.startsWith("sk_test_") ? "test" : "refused";
}

export function publicConfig(config: AppConfig) {
  const stripe = stripeState(config);
  return {
    allowFreeTrial: config.allowFreeTrial,
    freeTrialDays: config.freeTrialDays,
    billingMode: config.billingMode,
    priceLabel: "$20/month",
    stripe: stripe,
    llmConfigured: Boolean(config.llmApiKey) && config.llmProvider !== "template",
    llmProvider: config.llmApiKey ? config.llmProvider : "template",
    emailConfigured: Boolean(config.emailApiKey && config.emailFrom),
    platformTwilio: Boolean(config.twilioAccountSid && config.twilioAuthToken && config.twilioFromNumber),
    seedEnabled: config.seedEnabled,
  };
}
