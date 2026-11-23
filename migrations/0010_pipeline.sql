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
