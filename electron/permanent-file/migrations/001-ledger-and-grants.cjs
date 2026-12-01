'use strict';

// Migration 001: the migration ledger and the grants table. Both are new; no
// existing row is touched. (The roadmap's "001" also lists audit events and
// revisions; they follow as migration 002 in step 1.4.)
module.exports = {
  version: 1,
  name: 'migration-ledger-and-grants',
  statements: [
    `CREATE TABLE IF NOT EXISTS paf_schema_migrations (
       version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, backup_ref TEXT)`,
    `CREATE TABLE IF NOT EXISTS paf_user_grants (
       id TEXT PRIMARY KEY,
       user_id TEXT NOT NULL,
       client_id TEXT REFERENCES clients(id),
       capability TEXT NOT NULL CHECK (capability IN ('verify','review','approve','reopen','link','sensitive',
         'export','legal_hold','dispose','assemble','configure')),
       basis TEXT NOT NULL,
       granted_by TEXT NOT NULL,
       granted_at TEXT NOT NULL,
       revoked_by TEXT,
       revoked_at TEXT)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_paf_grant_active
       ON paf_user_grants(user_id, ifnull(client_id,''), capability) WHERE revoked_at IS NULL`,
  ],
};
