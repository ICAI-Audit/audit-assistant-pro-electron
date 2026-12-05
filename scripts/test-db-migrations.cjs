'use strict';

// Regression test for electron/db-migrations.cjs (fix register, 2 Dec 2026).
// Run with Electron's Node so better-sqlite3 matches its ABI:
//   npm run test:db-migrations
// Builds (a) an "old" database from the schema files at git HEAD~ (the baseline
// before the fix branch) with sample data and (b) a fresh database, applies the
// current start-up path (schema files -> migrateDatabase -> retry) and checks the result.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Database = require('better-sqlite3');
const { migrateDatabase, setSessionUser, LATEST_VERSION, roundMoney } = require('../electron/db-migrations.cjs');
const { upgradePermanentFile } = require('../electron/permanent-file/migration.cjs');
const { uploadVersion } = require('../electron/permanent-file/documents.cjs');
const { runMigrations: runPermanentFileMigrations } = require('../electron/permanent-file/migrations/index.cjs');

const ROOT = path.join(__dirname, '..');
const SCHEMA_DIR = path.join(ROOT, 'sqlite', 'schema');
const CURRENT_FILES = [
  '01_core_tables.sql', '02_audit_workflow_tables.sql', '03_audit_program_tables.sql',
  '04_audit_report_tables.sql', '05_trial_balance_tables.sql', '08_template_system_tables.sql',
  '09_tax_audit_tables.sql', '10_fsg_tables.sql', '11_caat_tables.sql',
  '12_permanent_file_tables.sql', '13_engagement_records.sql',
];
// Last commit before T-118 (schema with the unused tables and the old timestamp format).
const BASELINE_REF = process.env.DB_MIGRATION_BASELINE || '0091162';
const BASELINE_FILES = [
  '01_core_tables.sql', '02_audit_workflow_tables.sql', '03_audit_program_tables.sql',
  '04_audit_report_tables.sql', '05_trial_balance_tables.sql', '06_going_concern_tables.sql',
  '07_rule_engine_tables.sql', '08_template_system_tables.sql', '09_tax_audit_tables.sql',
  '10_fsg_tables.sql', '11_caat_tables.sql',
];

function baselineSql(file) {
  for (const ref of [BASELINE_REF]) {
    try {
      return execFileSync('git', ['show', `${ref}:sqlite/schema/${file}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { /* try next */ }
  }
  throw new Error(`Cannot read baseline ${file}`);
}

/** Mimics initializeDatabaseSchema: run statements one by one, collect failures. */
function applyCurrentSchema(db) {
  const failed = [];
  for (const file of CURRENT_FILES) {
    const full = path.join(SCHEMA_DIR, file);
    if (!fs.existsSync(full)) continue; // 13 is added by the renderer work
    const sql = fs.readFileSync(full, 'utf8');
    const statements = [];
    let current = '';
    let depth = 0;
    for (const line of sql.split('\n')) {
      const t = line.trim();
      if (t.startsWith('--')) continue;
      current += `${line}\n`;
      if (/\bBEGIN\b/i.test(t)) depth += 1;
      if (/\bEND\b/i.test(t)) depth -= 1;
      if (t.endsWith(';') && depth === 0) { statements.push(current); current = ''; }
    }
    for (const statement of statements) {
      try { db.exec(statement); } catch (error) {
        if (!String(error.message).includes('already exists')) failed.push({ statement, message: error.message });
      }
    }
  }
  return failed;
}

function startUp(db, backupDir) {
  const failed = applyCurrentSchema(db);
  const result = migrateDatabase(db, { backupDir, log: () => {} });
  const still = [];
  for (const f of failed) {
    try { db.exec(f.statement); } catch (error) {
      if (!String(error.message).includes('already exists')) still.push(`${error.message}: ${f.statement.slice(0, 90)}`);
    }
  }
  assert.deepEqual(still, [], 'schema statements still failing after migrations');
  return result;
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vera-mig-'));
}

function openDb(dir) {
  const db = new Database(path.join(dir, 'audit_assistant.db'));
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  return db;
}

const tableExists = (db, t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));
const colExists = (db, t, c) => db.prepare(`PRAGMA table_info("${t}")`).all().some((x) => x.name === c);

function buildOldDatabase(dir) {
  const db = openDb(dir);
  for (const f of BASELINE_FILES) db.exec(baselineSql(f));
  const ts = '2025-04-01 10:11:12';
  db.prepare(`INSERT INTO profiles (id, user_id, full_name, email, password_hash, is_active, created_at, updated_at) VALUES ('p1','u1','Admin','a@x.in','h',1,?,?)`).run(ts, ts);
  db.prepare(`INSERT INTO profiles (id, user_id, full_name, email, password_hash, is_active) VALUES ('p2','u2','Staff','s@x.in','h',1)`).run();
  db.prepare(`INSERT INTO user_roles (id, user_id, role) VALUES ('r1','u1','admin'), ('r2','u2','staff')`).run();
  db.prepare(`INSERT INTO clients (id, name, pan) VALUES ('c1','Alpha Ltd','AAAPA1234A'), ('c2','Beta Ltd','aaapa1234a ')`).run();
  db.prepare(`INSERT INTO engagements (id, name, client_id, client_name, financial_year, materiality_amount, created_by, created_at) VALUES ('e1','Audit FY25','c1','Alpha Ltd','FY 2024-25', 1234.5678, 'u1', ?)`).run(ts);
  db.prepare(`INSERT INTO review_notes (id, engagement_id, title, content, created_by) VALUES ('n1','e1','t','c','u1')`).run();
  db.prepare(`INSERT INTO trial_balance_lines (engagement_id, account_code, account_name, opening_balance, debit, credit, closing_balance, period_type, created_by) VALUES ('e1','A1','Cash', 1.005, 2.675, 0, 3.68, 'current', 'u1')`).run();
  // Unused table that holds data must be kept and reported.
  db.prepare(`INSERT INTO going_concern_workpapers (engagement_id, created_by) VALUES ('e1','u1')`).run();
  // Unused column with data must be kept and reported; one without data is dropped.
  db.prepare(`INSERT INTO activity_logs (user_id, user_name, action, entity, ip_address) VALUES ('u1','Admin','x','y','10.0.0.1')`).run();
  db.close();
}

test('old database upgrades: versions, orphans, rounding, timestamps', () => {
  const dir = tmpDir();
  buildOldDatabase(dir);
  const db = openDb(dir);
  const result = startUp(db, path.join(dir, 'backups'));

  assert.equal(db.pragma('user_version', { simple: true }), LATEST_VERSION);
  assert.ok(result.backupPath && fs.existsSync(result.backupPath), 'pre-migration backup written');

  // Orphan tables: empty ones dropped, the one with data kept and reported.
  for (const t of ['evidence_links', 'procedure_checklist_items', 'aile_rule_sets', 'tax_audit_exports', 'gc_annexure_ratios']) {
    assert.equal(tableExists(db, t), false, `${t} dropped`);
  }
  // going_concern_workpapers holds a row; it references audit_procedures, which
  // references standard_procedures: the whole chain must stay.
  for (const t of ['going_concern_workpapers', 'audit_procedures', 'standard_procedures', 'standard_programs']) {
    assert.equal(tableExists(db, t), true, `${t} kept`);
  }
  const codes = result.issues.map((i) => i.code);
  for (const t of ['going_concern_workpapers', 'audit_procedures', 'standard_procedures', 'standard_programs']) {
    assert.ok(codes.includes(`orphan_table_kept:${t}`), `${t} reported`);
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

  // Orphan columns.
  assert.equal(colExists(db, 'audit_report_main_content', 'rule_11_a'), false);
  assert.equal(colExists(db, 'engagement_letter_templates', 'admin_notes'), false);
  assert.equal(colExists(db, 'activity_logs', 'ip_address'), true, 'column with data kept');
  assert.ok(codes.includes('orphan_column_has_data:activity_logs.ip_address'));

  // review_notes no longer references audit_procedures and still accepts rows.
  assert.equal(db.prepare('PRAGMA foreign_key_list(review_notes)').all().some((fk) => fk.table === 'audit_procedures'), false);
  db.prepare(`INSERT INTO review_notes (id, engagement_id, title, content, created_by, unlock_reason) VALUES ('n2','e1','t','c','u1','why')`).run();
  assert.equal(colExists(db, 'caro_clause_responses', 'version_number'), true);

  // DB-21 rounding and DB-22 ISO timestamps.
  assert.equal(db.prepare("SELECT materiality_amount FROM engagements WHERE id='e1'").get().materiality_amount, 1234.57);
  const tb = db.prepare("SELECT opening_balance, debit FROM trial_balance_lines").get();
  assert.equal(tb.opening_balance, 1.01);
  assert.equal(tb.debit, 2.68);
  assert.equal(db.prepare("SELECT created_at FROM profiles WHERE id='p1'").get().created_at, '2025-04-01T10:11:12.000Z');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND sql LIKE '%datetime(''now'')%'").get().n, 0);

  // DB-18: duplicate PAN (case/space-insensitive) is reported, not enforced yet.
  assert.ok(codes.includes('unique:ux_clients_pan'));
  db.close();
});

test('guards: delete protection, archive, audit log, enums, references', () => {
  const dir = tmpDir();
  buildOldDatabase(dir);
  const db = openDb(dir);
  startUp(db, path.join(dir, 'backups'));
  setSessionUser(db, 'u1');

  assert.throws(() => db.prepare("DELETE FROM profiles WHERE id='p2'").run(), /deactivate/);
  assert.throws(() => db.prepare("DELETE FROM clients WHERE id='c1'").run(), /has engagements/);
  assert.throws(() => db.prepare("DELETE FROM engagements WHERE id='e1'").run(), /Archive the engagement/);
  assert.throws(() => db.prepare("UPDATE engagements SET client_id = NULL WHERE id='e1'").run(), /keep its client/);

  db.prepare("UPDATE engagements SET deleted_at = '2026-12-02T00:00:00.000Z', deleted_by = 'u1' WHERE id='e1'").run();
  const log = db.prepare("SELECT * FROM audit_log WHERE table_name='engagements' AND action='UPDATE' ORDER BY id DESC").get();
  assert.equal(log.actor_user_id, 'u1');
  assert.equal(JSON.parse(log.new_values).deleted_at, '2026-12-02T00:00:00.000Z');
  assert.throws(() => db.prepare('DELETE FROM audit_log').run(), /cannot be changed/);
  assert.throws(() => db.prepare("UPDATE audit_log SET actor_user_id='x'").run(), /cannot be changed/);

  // Enum and user-reference guards.
  assert.throws(() => db.prepare("INSERT INTO engagements (id, name, client_id, client_name, financial_year, engagement_type) VALUES ('e9','x','c1','Alpha','FY 2025-26','bogus')").run(), /Invalid value/);
  assert.throws(() => db.prepare("UPDATE review_notes SET resolved_by = 'nobody' WHERE id='n1'").run(), /existing user/);
  db.prepare("UPDATE review_notes SET resolved_by = 'u2' WHERE id='n1'").run();

  // Archived engagement can be permanently deleted (cascades to children).
  db.prepare("DELETE FROM engagements WHERE id='e1'").run();
  assert.equal(db.prepare("SELECT COUNT(*) n FROM review_notes").get().n, 0);
  db.close();
});

test('fresh database: clean start, guards installed, idempotent restart', () => {
  const dir = tmpDir();
  let db = openDb(dir);
  const first = startUp(db, path.join(dir, 'backups'));
  assert.equal(db.pragma('user_version', { simple: true }), LATEST_VERSION);
  assert.equal(first.backupPath, null, 'no backup for an empty database');
  assert.deepEqual(first.issues, []);
  for (const idx of ['ux_clients_pan', 'ux_engagements_client_year_type', 'ux_financial_years_year_code']) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(idx), `${idx} created`);
  }
  for (const t of ['going_concern_workpapers', 'audit_procedures', 'fs_snapshots']) assert.equal(tableExists(db, t), false);
  db.close();

  db = openDb(dir);
  const second = startUp(db, path.join(dir, 'backups'));
  assert.equal(second.from, LATEST_VERSION);
  assert.deepEqual(second.issues, []);
  db.prepare(`INSERT INTO clients (id, name, pan) VALUES ('c1','A','ABCDE1234F')`).run();
  assert.throws(() => db.prepare(`INSERT INTO clients (id, name, pan) VALUES ('c2','B','abcde1234f')`).run(), /UNIQUE/);
  db.close();
});

// T-141 final fix wave (whole-branch review I-3): start-up itself installs the guard that keeps an adjustment entry,
// and its Trial Balance, while a closed assignment holds Evidence Vault files for it; once, on a new and an upgraded database.
test('closed-assignment guard on adjustment entries: installed by start-up once, blocks the delete, lifts on reopen', () => {
  const guardCount = (db) => db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name = 'guard_tb_aje_closed_assignment_links'").get().n;
  const oldDir = tmpDir();
  buildOldDatabase(oldDir);
  let old = openDb(oldDir);
  startUp(old, path.join(oldDir, 'backups'));
  assert.equal(guardCount(old), 1, 'an upgraded database gets it');
  old.close();

  const dir = tmpDir();
  let db = openDb(dir);
  startUp(db, path.join(dir, 'backups'));
  db.close();
  db = openDb(dir);
  startUp(db, path.join(dir, 'backups'));
  assert.equal(guardCount(db), 1, 'a new database gets it once, also after a restart');
  db.exec(`
    INSERT INTO profiles (id, user_id, full_name, email, password_hash, is_active) VALUES ('p1', 'u1', 'Invented Admin', 'a@example.test', 'h', 1);
    INSERT INTO clients (id, name) VALUES ('c1', 'Invented Traders Ltd');
    INSERT INTO engagements (id, name, client_id, client_name, financial_year, created_by) VALUES ('e1', 'Statutory audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25', 'u1');
    INSERT INTO entities (id, client_id, name, constitution, constitution_display) VALUES (1, 'c1', 'Invented Traders Ltd', 1, 'Company');
    INSERT INTO financial_periods (id, year_label, date_from, date_till) VALUES (1, '2024-25', '2024-04-01', '2025-03-31');
    INSERT INTO entity_periods (id, entity_id, financial_period_id, engagement_id) VALUES (1, 1, 1, 'e1');
    INSERT INTO trial_balances (id, entity_id, entity_period_id, tb_version) VALUES (1, 1, 1, 1);
    INSERT INTO tb_aje (id, tb_id, seq, aje_no, status) VALUES (1, 1, 1, 'AJE-001', 'draft');
    INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, mime_type, file_size, uploaded_by)
      VALUES ('f1', 'e1', 'accrual.pdf', 'e1/u1/1700000000000-accrual.pdf', 'Working paper', 'application/pdf', 10, 'u1');
    INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id, created_by) VALUES ('e1', 'f1', 'fs-adjustment', 'e1:1', 'u1');
  `);
  db.prepare("UPDATE engagements SET closed_at = '2026-12-05T10:00:00.000Z' WHERE id = 'e1'").run();
  const words = /A closed assignment holds files for this adjustment entry/;
  assert.throws(() => db.prepare('DELETE FROM tb_aje WHERE id = 1').run(), words);
  assert.throws(() => db.prepare('DELETE FROM trial_balances WHERE id = 1').run(), words);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'fs-adjustment'").get().n, 1);
  db.prepare("UPDATE engagements SET closed_at = NULL WHERE id = 'e1'").run();
  db.prepare('DELETE FROM tb_aje WHERE id = 1').run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'fs-adjustment'").get().n, 0, 'reopened: the links go with the entry');
  db.close();
});

test('a database already protected by the Permanent File upgrade still converts its timestamps', () => {
  const dir = tmpDir();
  buildOldDatabase(dir);
  const db = openDb(dir);
  const filesRoot = path.join(dir, 'permanent-file');
  const ts = '2025-04-01 10:11:12';

  // The state a development build left behind: Permanent File tables upgraded (versions
  // immutable) while the core database was still below the timestamp step.
  upgradePermanentFile(db, path.join(dir, 'backups'));
  const { versionId } = uploadVersion({ db, root: filesRoot, context: { userId: 'u1', isAdmin: true }, clientId: 'c1',
    category: 'PF-02', name: 'Charter', fileName: 'charter.pdf', bytes: Buffer.from([1, 2, 3]), engagementIds: [] });
  db.prepare('UPDATE permanent_file_versions SET uploaded_at = ? WHERE id = ?').run(ts, versionId);
  runPermanentFileMigrations(db, { backupDir: path.join(dir, 'backups'), filesRoot,
    openDb: (file) => new Database(file, { readonly: true }), appVersion: 'test' });
  const guard = () => db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='paf_version_content_fixed'").get()?.sql;
  const before = guard();
  assert.ok(before, 'version immutability trigger installed');
  const row = () => db.prepare('SELECT * FROM permanent_file_versions WHERE id = ?').get(versionId);
  const stored = row();

  startUp(db, path.join(dir, 'backups'));

  assert.equal(db.pragma('user_version', { simple: true }), LATEST_VERSION);
  assert.deepEqual(row(), { ...stored, uploaded_at: '2025-04-01T10:11:12.000Z' }, 'only the timestamp format changes');
  assert.equal(guard(), before, 'trigger restored unchanged');
  assert.throws(() => db.prepare("UPDATE permanent_file_versions SET uploaded_at = '2030-01-01T00:00:00.000Z' WHERE id = ?").run(versionId), /immutable/);
  assert.throws(() => db.prepare("UPDATE permanent_file_versions SET sha256 = 'x' WHERE id = ?").run(versionId), /immutable/);
  db.close();
});

test('roundMoney avoids binary artefacts', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(-2.675), -2.67);
  assert.equal(roundMoney('10.499'), 10.5);
  assert.equal(roundMoney(null), null);
});
