import type { PublicBrand } from "../domain/brand";

export type Brand = PublicBrand;

export type Agent = {
  id: string;
  email: string;
  name: string;
  phone: string;
  agencyName: string;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  twilioConnected: boolean;
  twilioFromNumber: string | null;
  twilioReady: boolean;
  twilioSource: string;
  access: boolean;
  brand: Brand;
  teamRole: "manager" | "agent" | null;
  teamId: string | null;
  platformOwner: boolean;
  comp: { note: string; expiresAt: string | null } | null;
};

export type PublicConfig = {
  allowFreeTrial: boolean;
  freeTrialDays: number;
  billingMode: "preview" | "stripe";
  priceLabel: string;
  stripe: "off" | "test" | "refused";
  llmConfigured: boolean;
  llmProvider: string;
  emailConfigured: boolean;
  platformTwilio: boolean;
  seedEnabled: boolean;
};

export type Policy = {
  id: string;
  clientName: string;
  phone: string;
  carrier: string;
  policyNumber: string;
  product: string;
  faceAmount: number | null;
  monthlyPremium: number | null;
  draftDay: number | null;
  effectiveDate: string | null;
  writingAgent: string;
  status: string;
  notes: string;
  lapseReason: string;
  dateFlagged: string | null;
  paidToDate: string | null;
  graceEnd: string | null;
  potentialLapse: boolean;
  pastDueFlag?: string;
  smsConsent: boolean;
  smsConsentAt: string | null;
  smsOptedOut: boolean;
  smsOptedOutAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Kpis = {
  persistency: number | null;
  lapseRate: number | null;
  atRisk: number;
  saves: number;
  inForce: number;
  lapsed: number;
  pendingIssuance: number;
  total: number;
};

export type Message = {
  id: string;
  policy_id: string | null;
  direction: string;
  body: string;
  tone: string | null;
  status: string;
  to_number: string | null;
  from_number: string | null;
  error: string | null;
  source: string | null;
  approved_at: string | null;
  created_at: string;
};

export type AlertItem = {
  id: string;
  subject: string;
  body: string;
  status: string;
  created_at: string;
};
