export const MIGRATION_SQL = `
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  agency_name TEXT NOT NULL DEFAULT '',
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  subscription_status TEXT NOT NULL DEFAULT 'inactive',
  trial_ends_at TEXT,
  twilio_account_sid TEXT,
  twilio_auth_token_enc TEXT,
  twilio_from_number TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE policies (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  phone_digits TEXT NOT NULL DEFAULT '',
  carrier TEXT NOT NULL DEFAULT '',
  policy_number TEXT NOT NULL,
  product TEXT NOT NULL DEFAULT '',
  face_amount REAL,
  monthly_premium REAL,
  draft_day INTEGER,
  effective_date TEXT,
  writing_agent TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  lapse_reason TEXT NOT NULL DEFAULT '',
  date_flagged TEXT,
  paid_to_date TEXT,
  grace_end TEXT,
  potential_lapse INTEGER NOT NULL DEFAULT 0,
  sms_consent INTEGER NOT NULL DEFAULT 0,
  sms_consent_at TEXT,
  sms_opted_out INTEGER NOT NULL DEFAULT 0,
  sms_opted_out_at TEXT,
  dedupe_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_policies_dedupe ON policies(agent_id, dedupe_key);
CREATE INDEX idx_policies_agent_status ON policies(agent_id, status);
CREATE INDEX idx_policies_agent_phone ON policies(agent_id, phone_digits);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT,
  direction TEXT NOT NULL,
  body TEXT NOT NULL,
  tone TEXT,
  status TEXT NOT NULL,
  to_number TEXT,
  from_number TEXT,
  twilio_sid TEXT,
  error TEXT,
  source TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_messages_agent ON messages(agent_id, created_at);

CREATE TABLE consent_events (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  consented INTEGER NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_consent_agent ON consent_events(agent_id, created_at);

CREATE TABLE email_outbox (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE stripe_events (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL
);

CREATE TABLE app_flags (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`.trim();
