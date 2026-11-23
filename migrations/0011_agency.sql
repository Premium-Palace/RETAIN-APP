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
