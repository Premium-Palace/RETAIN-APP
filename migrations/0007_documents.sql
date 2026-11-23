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
