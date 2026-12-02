-- ============================================================================
-- Permanent File tables (DB-05)
-- Previously created only at runtime by electron/permanent-file/migration.cjs.
-- Declared here so the schema files describe the whole database. The runtime
-- upgrade remains for databases that predate this file and is a no-op once
-- these tables exist.
-- Existing databases receive the CHECK guards as triggers (electron/db-migrations.cjs).
-- ============================================================================
CREATE TABLE IF NOT EXISTS permanent_file_entities (
  client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE RESTRICT,
  trade_name TEXT,
  incorporation_date TEXT,
  incorporation_place TEXT,
  tan TEXT,
  branches_json TEXT NOT NULL DEFAULT '[]',
  group_details TEXT,
  audit_partner TEXT,
  key_personnel TEXT,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE IF NOT EXISTS permanent_file_people (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  subject_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('director', 'kmp', 'partner', 'shareholder', 'beneficial_owner', 'related_party', 'group_company', 'committee', 'authorized_signatory')),
  effective_from TEXT NOT NULL,
  effective_until TEXT,
  attributes_json TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);
CREATE INDEX IF NOT EXISTS idx_permanent_file_people_client ON permanent_file_people(client_id, kind, subject_id, effective_from);
CREATE TABLE IF NOT EXISTS permanent_file_documents (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  document_number INTEGER NOT NULL CHECK (document_number > 0),
  name TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (client_id, category, document_number)
);
CREATE INDEX IF NOT EXISTS idx_permanent_file_documents_client ON permanent_file_documents(client_id, category);
CREATE TABLE IF NOT EXISTS permanent_file_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES permanent_file_documents(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  file_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0 AND size_bytes <= 26214400),
  sha256 TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'rejected')),
  reviewed_date TEXT,
  expiry_date TEXT,
  document_year TEXT,
  keywords TEXT,
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (document_id, version)
);
CREATE TABLE IF NOT EXISTS permanent_file_engagements (
  document_id TEXT NOT NULL REFERENCES permanent_file_documents(id) ON DELETE RESTRICT,
  engagement_id TEXT NOT NULL REFERENCES engagements(id) ON DELETE RESTRICT,
  PRIMARY KEY (document_id, engagement_id)
);
