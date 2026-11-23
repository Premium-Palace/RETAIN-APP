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
