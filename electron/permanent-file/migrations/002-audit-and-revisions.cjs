'use strict';

// Migration 002 (PAF step 1.4): append-only audit events with a hash chain and
// immutable record revisions. Both tables start empty; no existing row changes.
module.exports = {
  version: 2,
  name: 'audit-events-and-revisions',
  statements: [
    `CREATE TABLE paf_audit_events (
       seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, client_id TEXT, engagement_id TEXT,
       record_type TEXT NOT NULL, record_id TEXT, version_id TEXT, action TEXT NOT NULL,
       previous_json TEXT, revised_json TEXT, reason TEXT, user_id TEXT, occurred_at TEXT NOT NULL,
       result TEXT NOT NULL CHECK (result IN ('success','denied')), correlation_id TEXT NOT NULL,
       sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0,1)), prev_hash TEXT, hash TEXT NOT NULL)`,
    'CREATE INDEX ix_paf_audit_client ON paf_audit_events(client_id, occurred_at)',
    'CREATE INDEX ix_paf_audit_record ON paf_audit_events(record_type, record_id)',
    "CREATE TRIGGER paf_audit_no_update BEFORE UPDATE ON paf_audit_events BEGIN SELECT RAISE(ABORT,'audit events are append-only'); END",
    "CREATE TRIGGER paf_audit_no_delete BEFORE DELETE ON paf_audit_events BEGIN SELECT RAISE(ABORT,'audit events are append-only'); END",
    `CREATE TABLE paf_record_revisions (
       id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), record_type TEXT NOT NULL, record_id TEXT NOT NULL,
       revision_no INTEGER NOT NULL CHECK (revision_no > 0), snapshot_json TEXT NOT NULL, sha256 TEXT NOT NULL,
       created_by TEXT NOT NULL, created_at TEXT NOT NULL,
       UNIQUE (record_type, record_id, revision_no), UNIQUE (id, client_id))`,
    "CREATE TRIGGER paf_revision_no_update BEFORE UPDATE ON paf_record_revisions BEGIN SELECT RAISE(ABORT,'revisions are immutable'); END",
    "CREATE TRIGGER paf_revision_no_delete BEFORE DELETE ON paf_record_revisions BEGIN SELECT RAISE(ABORT,'revisions are immutable'); END",
  ],
};
