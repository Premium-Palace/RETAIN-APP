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
