'use strict';

// PAF step 1.3 exit tests: TC-MIG-01 to 05 and 07 (06 needs legacy links, step 1.5).
// An "old-version" fixture: a database that has only the five existing tables,
// filled with synthetic documents and history, before the runner has run.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { upgradePermanentFile, TABLES } = require('../electron/permanent-file/migration.cjs');
const { uploadVersion } = require('../electron/permanent-file/documents.cjs');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { runMigrations, baseline, appliedVersion, LATEST, MIGRATIONS } = require('../electron/permanent-file/migrations/index.cjs');
const { restoreToFolder, verifyBackup, sha256File } = require('../electron/backup/backup-service.cjs');

const openDb = (file) => new DatabaseSync(file, { readOnly: true });

function oldVersion(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-mig-'));
  const db = new DatabaseSync(path.join(dir, 'live.db'));
  t.after(() => { try { db.close(); } catch { /* already closed */ } fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A'), ('client-b','B');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES ('eng-a','client-a','Audit A','2024-25','A'), ('eng-b','client-b','Audit B','2024-25','B');
    INSERT INTO engagement_assignments VALUES ('eng-a','user-a'), ('eng-b','user-b');
  `);
  const filesRoot = path.join(dir, 'files');
  const pfRoot = path.join(filesRoot, 'permanent-file');
  upgradePermanentFile(db, path.join(dir, 'backups-old'));
  const context = { userId: 'user-a', isAdmin: false };
  const ids = [];
  const docs = [
    ['client-a', 'PF-02', 'Charter', 'charter.pdf', [1, 2, 3, 4], ['eng-a']],
    ['client-a', 'PF-07', 'GST certificate', 'gst.pdf', [9, 9], []],
    ['client-b', 'PF-02', 'B deed', 'b.pdf', [7], ['eng-b']],
  ];
  // An old-version database has document-level links only; uploadVersion writes them that way until the upgrade.
  for (const [clientId, category, name, fileName, bytes, engagementIds] of docs) {
    ids.push(uploadVersion({ db, root: pfRoot, context: { ...context, userId: clientId === 'client-a' ? 'user-a' : 'user-b' },
      clientId, category, name, fileName, bytes: Buffer.from(bytes), engagementIds }));
  }
  // a second version of the first document, and a history record
  uploadVersion({ db, root: pfRoot, context, clientId: 'client-a', documentId: ids[0].documentId, fileName: 'charter-v2.pdf', bytes: Buffer.from([4, 3, 2, 1]), engagementIds: [] });
  db.prepare(`INSERT INTO permanent_file_people (id, client_id, subject_id, kind, effective_from, attributes_json, recorded_by)
    VALUES ('h1','client-a','p1','director','2020-04-01', '{"name":"D"}', 'user-a')`).run();
  // a file of another module in the wider file store
  fs.mkdirSync(path.join(filesRoot, 'evidence', 'E1'), { recursive: true });
  fs.writeFileSync(path.join(filesRoot, 'evidence', 'E1', 'ev.pdf'), 'evidence bytes');
  const options = { backupDir: path.join(dir, 'backups'), filesRoot: pfRoot, openDb, appVersion: 'test' };
  return { db, dir, filesRoot, pfRoot, options, ids };
}

const snapshot = (db) => ({
  digests: baseline(db),
  references: db.prepare(`SELECT d.client_id, d.category, d.document_number, v.version, v.id AS vid, v.storage_key, v.sha256
    FROM permanent_file_documents d JOIN permanent_file_versions v ON v.document_id = d.id ORDER BY d.id, v.version`).all().map((r) => ({ ...r })),
  links: db.prepare('SELECT * FROM permanent_file_engagements ORDER BY document_id, engagement_id').all().map((r) => ({ ...r })),
});

test('TC-MIG-01, 02, 04 an old-version database upgrades; ids, numbers, references, counts and digests are identical', (t) => {
  const { db, options } = oldVersion(t);
  const before = snapshot(db);
  assert.equal(appliedVersion(db), 0);
  const result = runMigrations(db, options);
  assert.deepEqual(result.applied, MIGRATIONS.map((m) => m.version));
  assert.equal(appliedVersion(db), LATEST);
  assert.deepEqual(snapshot(db), before);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  const rows = db.prepare('SELECT * FROM paf_schema_migrations ORDER BY version').all();
  assert.deepEqual(rows.map((r) => r.version), MIGRATIONS.map((m) => m.version));
  assert.ok(rows.every((r) => r.backup_ref === result.backupName));
  // Running again does nothing and takes no second backup.
  assert.deepEqual(runMigrations(db, options).applied, []);
  assert.equal(fs.readdirSync(options.backupDir).length, 1);
  for (const table of TABLES) assert.ok(before.digests[table].count >= 0);
  assert.equal(before.digests.permanent_file_versions.count, 4);
});

test('TC-MIG-03 every existing document still downloads with its checksum', async (t) => {
  const { db, dir, pfRoot, options } = oldVersion(t);
  runMigrations(db, options);
  const handler = createPermanentFileHandler({
    getDb: () => db,
    getContext: (_db, event) => ({ userId: event.user, isAdmin: true, isManagerOrAbove: true, roles: new Set(['admin']) }),
    backupDir: path.join(dir, 'backups'), storageDir: pfRoot, openDb,
  });
  const versions = db.prepare(`SELECT v.id, d.client_id, v.sha256 FROM permanent_file_versions v JOIN permanent_file_documents d ON d.id = v.document_id`).all();
  assert.equal(versions.length, 4);
  for (const version of versions) {
    const result = await handler({ user: 'admin' }, { action: 'download', clientId: version.client_id, versionId: version.id, purpose: 'preview' });
    assert.equal(result.success, true, result.error);
    assert.equal(crypto.createHash('sha256').update(Buffer.from(result.data.bytes)).digest('hex'), version.sha256);
  }
});

test('TC-MIG-04 a migration that changes an existing row is rolled back as a whole', (t) => {
  const { db, options } = oldVersion(t);
  const before = snapshot(db);
  const bad = [{ version: 1, name: 'bad', statements: ['CREATE TABLE paf_schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, backup_ref TEXT)',
    "UPDATE permanent_file_versions SET sha256 = 'tampered' WHERE version = 1"] }];
  assert.throws(() => runMigrations(db, { ...options, migrations: bad }), (error) => error.code === 'MAINTENANCE' && !/tampered|sha256/.test(error.message));
  assert.deepEqual(snapshot(db), before);
  assert.equal(appliedVersion(db), 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'paf_schema_migrations'").get().n, 0);
});

test('TC-MIG-05 an interruption after any statement leaves no partial state, and a restart completes', (t) => {
  const { db, options } = oldVersion(t);
  const before = snapshot(db);
  let attempts = 0;
  for (const migration of MIGRATIONS) {
    assert.ok(migration.statements.length >= 3);
    for (let stop = 0; stop < migration.statements.length; stop += 1) {
      const hook = (version, index) => { if (version === migration.version && index === stop) throw new Error('simulated stop'); };
      assert.throws(() => runMigrations(db, { ...options, afterStatement: hook }), /rolled back/);
      attempts += 1;
      // Earlier migrations are complete and recorded; the interrupted one left nothing at all.
      assert.equal(appliedVersion(db), migration.version - 1, `migration ${migration.version} after statement ${stop}`);
      const names = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%paf_%' OR name LIKE 'ux_pf_%' OR name LIKE 'ux_engagements%'").all().map((r) => r.name);
      for (const later of MIGRATIONS.filter((m) => m.version >= migration.version)) {
        for (const statement of later.statements) {
          const match = /(?:TABLE|INDEX|TRIGGER)(?: IF NOT EXISTS)? (\w+)/.exec(statement);
          if (match && /paf_|ux_pf_|ux_engagements/.test(match[1])) assert.ok(!names.includes(match[1]), `${match[1]} must not exist after an interruption`);
        }
      }
      assert.deepEqual(snapshot(db), before);
    }
    // Restart: pending migrations complete from the recorded version. Reset by
    // rolling the fixture forward only up to this migration.
    runMigrations(db, { ...options, migrations: MIGRATIONS.filter((m) => m.version <= migration.version) });
    assert.equal(appliedVersion(db), migration.version);
  }
  assert.ok(attempts >= 6);
  assert.deepEqual(runMigrations(db, options).applied, []);
  assert.deepEqual(snapshot(db), before);
});

test('no verified backup, no migration; a failed pre-flight changes nothing', (t) => {
  const { db, options } = oldVersion(t);
  const before = snapshot(db);
  assert.throws(() => runMigrations(db, { ...options, openDb: () => { throw new Error('cannot open'); } }), (e) => e.code === 'MAINTENANCE');
  assert.equal(appliedVersion(db), 0);
  assert.deepEqual(fs.existsSync(options.backupDir) ? fs.readdirSync(options.backupDir) : [], [], 'the unverified backup is discarded');
  // Broken references among the existing Permanent File tables stop the upgrade before anything is written.
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec("INSERT INTO permanent_file_versions (id, document_id, version, file_name, storage_key, size_bytes, sha256, uploaded_by) VALUES ('orphan','no-such-doc',1,'x.pdf','11111111-1111-4111-8111-111111111111',1,'00','u')");
  db.exec('PRAGMA foreign_keys=ON');
  assert.throws(() => runMigrations(db, options), (e) => e.code === 'MAINTENANCE' && /broken references/.test(e.message));
  assert.equal(appliedVersion(db), 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'paf_%'").get().n, 0);
  assert.equal(fs.existsSync(options.backupDir) ? fs.readdirSync(options.backupDir).length : 0, 0);
  assert.equal(snapshot(db).digests.permanent_file_versions.count, before.digests.permanent_file_versions.count + 1);
});

test('TC-MIG-07 the pre-migration backup restores the previous state and checksums', (t) => {
  const { db, dir, options } = oldVersion(t);
  const before = snapshot(db);
  const { backupName } = runMigrations(db, options);
  const backupDir = path.join(options.backupDir, backupName);
  assert.equal(verifyBackup({ backupDir, openDb }).ok, true);
  const target = path.join(dir, 'restored');
  const restored = restoreToFolder({ backupDir, targetDir: target, openDb, protectedDirs: [] });
  assert.equal(restored.ok, true, JSON.stringify(restored.problems));
  const old = new DatabaseSync(path.join(target, 'audit_assistant.db'), { readOnly: true });
  try {
    assert.deepEqual(baseline(old), before.digests);
    assert.equal(old.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'paf_%'").get().n, 0, 'the previous build\'s schema: no PAF tables');
  } finally {
    old.close();
  }
  for (const reference of before.references) {
    assert.equal(sha256File(path.join(target, 'files', reference.storage_key)), reference.sha256);
  }
});
