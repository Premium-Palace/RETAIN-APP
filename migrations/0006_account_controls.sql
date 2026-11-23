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
