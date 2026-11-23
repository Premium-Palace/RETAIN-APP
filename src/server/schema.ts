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

export const ASSISTANT_SQL = `
CREATE TABLE assistant_threads (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'New chat',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_assistant_threads_agent ON assistant_threads(agent_id, updated_at);

CREATE TABLE assistant_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_assistant_messages_thread ON assistant_messages(agent_id, thread_id, created_at);

CREATE TABLE assistant_actions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  summary TEXT NOT NULL,
  args_json TEXT NOT NULL,
  status TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX idx_assistant_actions_agent ON assistant_actions(agent_id, status);
`.trim();

export const TEAMS_SQL = `
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  app_name TEXT NOT NULL,
  agency_label TEXT NOT NULL,
  logo_mime TEXT,
  logo_data TEXT,
  primary_color TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  support_email TEXT NOT NULL DEFAULT '',
  support_phone TEXT NOT NULL DEFAULT '',
  powered_by INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE team_members (
  team_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (team_id, agent_id)
);

CREATE UNIQUE INDEX idx_team_members_agent ON team_members(agent_id);
CREATE INDEX idx_team_members_team ON team_members(team_id);

CREATE TABLE team_invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_team_invites_team ON team_invites(team_id);
`.trim();

export const COMP_SQL = `
CREATE TABLE comp_access (
  agent_id TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT
);

CREATE TABLE admin_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_admin_audit_created ON admin_audit(created_at);
`.trim();

export const SIGN_IN_SQL = `
CREATE TABLE agent_sign_ins (
  agent_id TEXT PRIMARY KEY,
  signed_in_at TEXT NOT NULL
);
`.trim();

export const ACCOUNT_CONTROL_SQL = `
ALTER TABLE agents ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0;

CREATE TABLE agent_sessions (
  token TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_agent_sessions_agent ON agent_sessions(agent_id);

CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
`.trim();

export const DOCUMENTS_SQL = `
ALTER TABLE policies ADD COLUMN prior_carrier TEXT NOT NULL DEFAULT '';
ALTER TABLE policies ADD COLUMN prior_policy_number TEXT NOT NULL DEFAULT '';
ALTER TABLE policies ADD COLUMN prior_insured TEXT NOT NULL DEFAULT '';
ALTER TABLE policies ADD COLUMN prior_owner TEXT NOT NULL DEFAULT '';
ALTER TABLE policies ADD COLUMN prior_face_amount TEXT NOT NULL DEFAULT '';

CREATE TABLE client_documents (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  storage_key TEXT NOT NULL DEFAULT '',
  inline_data TEXT,
  body TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_client_documents_policy ON client_documents(agent_id, policy_id, created_at);

CREATE TABLE document_links (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  downloaded_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_document_links_agent ON document_links(agent_id, created_at);

CREATE TABLE document_sends (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  document_id TEXT,
  link_id TEXT,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  to_address TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_document_sends_agent ON document_sends(agent_id, created_at);
`.trim();

export const CARRIERS_SQL = `
ALTER TABLE policies ADD COLUMN past_due_flag TEXT NOT NULL DEFAULT '';

CREATE TABLE agent_carriers (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  writing_number TEXT NOT NULL DEFAULT '',
  appointment_status TEXT NOT NULL DEFAULT 'Appointed',
  portal_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  last_import_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_agent_carriers_name ON agent_carriers(agent_id, name COLLATE NOCASE);

CREATE TABLE import_presets (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  signature TEXT NOT NULL DEFAULT '',
  mapping_json TEXT NOT NULL,
  status_map_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_import_presets_name ON import_presets(agent_id, name COLLATE NOCASE);

CREATE TABLE import_changes (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT,
  carrier TEXT NOT NULL DEFAULT '',
  policy_number TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL DEFAULT '',
  change_text TEXT NOT NULL,
  alerted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_import_changes_agent ON import_changes(agent_id, alerted_at, created_at);

CREATE TABLE report_reminders (
  agent_id TEXT PRIMARY KEY,
  last_sent_at TEXT NOT NULL
);
`.trim();

export const OWNER_INVITES_SQL = `
ALTER TABLE teams ADD COLUMN parent_team_id TEXT;

CREATE INDEX idx_teams_parent ON teams(parent_team_id);

CREATE TABLE owner_invites (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  role TEXT NOT NULL,
  upline_agent_id TEXT NOT NULL,
  comp_kind TEXT NOT NULL DEFAULT 'none',
  comp_until TEXT,
  max_uses INTEGER,
  expires_at TEXT,
  revoked_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_owner_invites_created ON owner_invites(created_at);

CREATE TABLE owner_invite_uses (
  id TEXT PRIMARY KEY,
  invite_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_owner_invite_uses_once ON owner_invite_uses(invite_id, agent_id);
CREATE INDEX idx_owner_invite_uses_invite ON owner_invite_uses(invite_id, created_at);
`.trim();

export const PIPELINE_SQL = `
ALTER TABLE policies ADD COLUMN pipeline_status TEXT NOT NULL DEFAULT '';
ALTER TABLE policies ADD COLUMN sold_date TEXT;
ALTER TABLE policies ADD COLUMN annual_premium REAL;
ALTER TABLE policies ADD COLUMN needs_cancel INTEGER NOT NULL DEFAULT 0;
ALTER TABLE policies ADD COLUMN approved_at TEXT;
ALTER TABLE policies ADD COLUMN issue_paid_at TEXT;

ALTER TABLE agents ADD COLUMN monthly_goal REAL NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN comp_level REAL NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN advance_percent REAL NOT NULL DEFAULT 75;
ALTER TABLE agents ADD COLUMN advance_months INTEGER NOT NULL DEFAULT 9;
ALTER TABLE agents ADD COLUMN npn TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN resident_state TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN license_numbers TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN timezone TEXT NOT NULL DEFAULT 'America/New_York';

CREATE TABLE daily_kpis (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  day TEXT NOT NULL,
  dials INTEGER NOT NULL DEFAULT 0,
  answers INTEGER NOT NULL DEFAULT 0,
  presentations INTEGER NOT NULL DEFAULT 0,
  appointments INTEGER NOT NULL DEFAULT 0,
  lead_spend REAL NOT NULL DEFAULT 0,
  deposits REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_daily_kpis_agent_day ON daily_kpis(agent_id, day);

CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  amount REAL NOT NULL,
  category TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  spent_on TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_expenses_agent ON expenses(agent_id, spent_on);

CREATE TABLE crm_tasks (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  policy_id TEXT,
  client_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  due_date TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_crm_tasks_agent ON crm_tasks(agent_id, done_at, due_date);

CREATE TABLE carrier_products (
  id TEXT PRIMARY KEY,
  team_id TEXT,
  carrier TEXT NOT NULL,
  product TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_carrier_products_carrier ON carrier_products(carrier);
`.trim();

export const AGENCY_SQL = `
CREATE TABLE recruits (
  id TEXT PRIMARY KEY,
  owner_agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL,
  comp_level REAL NOT NULL DEFAULT 0,
  exam_date TEXT,
  stage_changed_at TEXT NOT NULL,
  linked_agent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_recruits_owner ON recruits(owner_agent_id, stage);

CREATE TABLE recruit_steps (
  id TEXT PRIMARY KEY,
  recruit_id TEXT NOT NULL,
  title TEXT NOT NULL,
  done_at TEXT
);

CREATE INDEX idx_recruit_steps_recruit ON recruit_steps(recruit_id);
`.trim();

export const WORKSPACE_SQL = `
ALTER TABLE agent_carriers ADD COLUMN service_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_carriers ADD COLUMN service_hours TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_carriers ADD COLUMN service_email TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_carriers ADD COLUMN service_lines TEXT NOT NULL DEFAULT '';

CREATE TABLE crm_contacts (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_crm_contacts_agent ON crm_contacts(agent_id, stage);

CREATE TABLE carrier_directory (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  phones TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  emails TEXT NOT NULL DEFAULT '',
  lines TEXT NOT NULL DEFAULT '',
  last_verified TEXT,
  verify_note TEXT NOT NULL DEFAULT 'Please verify'
);

CREATE TABLE license_rows (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  regulator TEXT NOT NULL DEFAULT '',
  prelicensing TEXT NOT NULL DEFAULT '',
  exam TEXT NOT NULL DEFAULT '',
  application_fee TEXT NOT NULL DEFAULT '',
  renewal TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  last_verified TEXT,
  verify_note TEXT NOT NULL DEFAULT 'Please verify'
);

CREATE TABLE worksheets (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_worksheets_agent ON worksheets(agent_id, updated_at);
`.trim();

export const PLATFORM_SQL = `
ALTER TABLE agents ADD COLUMN email_needs_review INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN plan_label TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_audit ADD COLUMN old_value TEXT NOT NULL DEFAULT '';
ALTER TABLE admin_audit ADD COLUMN new_value TEXT NOT NULL DEFAULT '';

CREATE TABLE platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`.trim();
