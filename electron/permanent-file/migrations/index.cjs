'use strict';

// Versioned migration runner for the Permanent Audit File (PAF step 1.3).
// Migration 0 is the existing five-table creation (migration.cjs). Each later
// migration is applied in order, in one BEGIN IMMEDIATE transaction that also
// records it. Before any migration runs there is a verified backup (database
// and Permanent File documents); without one nothing is migrated. Existing
// rows are never rewritten: counts and digests of the five existing tables
// are compared inside the transaction and a difference rolls it back.

const crypto = require('node:crypto');
const path = require('node:path');
const { TABLES } = require('../migration.cjs');
const { createBackup } = require('../../backup/backup-service.cjs');

const MIGRATIONS = [require('./001-ledger-and-grants.cjs'), require('./002-audit-and-revisions.cjs'),
  require('./003-evidence-and-assembly.cjs'), require('./004-review-registers-retention.cjs')];
const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;

class MigrationError extends Error {
  constructor(message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'MigrationError';
    this.code = 'MAINTENANCE';
  }
}

function hasTable(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function appliedVersion(db) {
  if (!hasTable(db, 'paf_schema_migrations')) return 0;
  return db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM paf_schema_migrations').get().v;
}

function tableDigest(db, table) {
  const hash = crypto.createHash('sha256');
  let count = 0;
  for (const row of db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate()) {
    hash.update(JSON.stringify(row));
    hash.update('\n');
    count += 1;
  }
  return { count, sha256: hash.digest('hex') };
}

// Counts and a content digest of each of the five existing tables.
function baseline(db) {
  return Object.fromEntries(TABLES.map((table) => [table, tableDigest(db, table)]));
}

function preflight(db) {
  const integrity = db.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]);
  if (integrity.length !== 1 || integrity[0] !== 'ok') throw new MigrationError('The database failed its integrity check; no upgrade was attempted.');
  for (const table of TABLES) {
    if (db.prepare(`PRAGMA foreign_key_check(${table})`).all().length > 0) {
      throw new MigrationError('Permanent File records have broken references; no upgrade was attempted.');
    }
  }
}

// options: backupDir (where pre-migration backups go), filesRoot (Permanent
// File documents), openDb(path) (read-only open for verifying the backup),
// appVersion, now, afterStatement(version, index) and migrations (test hooks:
// interrupt after a statement; replace the list).
function runMigrations(db, options) {
  const current = appliedVersion(db);
  const pending = (options?.migrations ?? MIGRATIONS).filter((m) => m.version > current);
  if (pending.length === 0) return { applied: [], backupName: null, version: current };
  if (!options || typeof options.backupDir !== 'string' || typeof options.filesRoot !== 'string' || typeof options.openDb !== 'function') {
    throw new MigrationError('Upgrade needs a backup location.');
  }
  try {
    preflight(db);
    const backup = createBackup({
      db, filesRoot: options.filesRoot, destRoot: options.backupDir, openDb: options.openDb,
      appVersion: options.appVersion ?? null, migrationVersion: current, scope: 'permanent-file',
      label: `pre-paf-migration-${pending[0].version}`, now: options.now,
    });
    const before = baseline(db);
    const applied = [];
    for (const migration of pending) {
      db.exec('BEGIN IMMEDIATE');
      try {
        migration.statements.forEach((statement, index) => {
          db.exec(statement);
          if (options.afterStatement) options.afterStatement(migration.version, index);
        });
        db.prepare('INSERT INTO paf_schema_migrations (version, name, applied_at, backup_ref) VALUES (?, ?, ?, ?)')
          .run(migration.version, migration.name, (options.now ?? new Date()).toISOString(), backup.name);
        const after = baseline(db);
        for (const table of TABLES) {
          if (after[table].count !== before[table].count || after[table].sha256 !== before[table].sha256) {
            throw new Error(`Existing records in ${table} changed during the upgrade.`);
          }
          if (db.prepare(`PRAGMA foreign_key_check(${table})`).all().length > 0) {
            throw new Error(`References in ${table} are broken after the upgrade.`);
          }
        }
        db.exec('COMMIT');
        applied.push(migration.version);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return { applied, backupName: backup.name, version: appliedVersion(db) };
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    // The reason stays in the log; the screen shows one plain sentence.
    throw new MigrationError('The Permanent File upgrade did not complete and was rolled back. Your data is unchanged.', error);
  }
}

module.exports = { LATEST, MIGRATIONS, MigrationError, appliedVersion, baseline, runMigrations };
