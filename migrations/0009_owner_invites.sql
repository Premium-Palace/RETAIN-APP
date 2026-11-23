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
