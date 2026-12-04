'use strict';

// PAF step 1.3 exit tests: TC-BKP-01 to 04 and the Admin-only backup actions.
// (TC-BKP-05, recovery with encryption, is blocked: encryption is deferred, OD-02.)
// Synthetic data, temporary folders; the "live profile" is a temporary folder.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { upgradePermanentFile } = require('../electron/permanent-file/migration.cjs');
const { uploadVersion } = require('../electron/permanent-file/documents.cjs');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { createBackup, restoreToFolder, verifyBackup, sha256File } = require('../electron/backup/backup-service.cjs');

const openDb = (file) => new DatabaseSync(file, { readOnly: true });

function treeDigest(root) {
  const hash = crypto.createHash('sha256');
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else hash.update(`${path.relative(root, full)}:${sha256File(full)}\n`);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return hash.digest('hex');
}

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-bkp-'));
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const db = new DatabaseSync(path.join(live, 'audit_assistant.db'));
  t.after(() => { try { db.close(); } catch { /* closed */ } fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    CREATE TABLE evidence_files (id TEXT PRIMARY KEY, path TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES ('eng-a','client-a','Audit A','2024-25','A');
    INSERT INTO engagement_assignments VALUES ('eng-a','user-a');
    INSERT INTO evidence_files VALUES ('e1', 'evidence/E1/ev.pdf');
  `);
  const filesRoot = path.join(live, 'files');
  const pfRoot = path.join(filesRoot, 'permanent-file');
  upgradePermanentFile(db, path.join(live, 'backups'));
  const up = uploadVersion({ db, root: pfRoot, context: { userId: 'user-a', isAdmin: false }, clientId: 'client-a', category: 'PF-02',
    name: 'Charter', fileName: 'charter.pdf', bytes: Buffer.from([1, 2, 3]), engagementIds: ['eng-a'] });
  db.prepare(`INSERT INTO permanent_file_people (id, client_id, subject_id, kind, effective_from, attributes_json, recorded_by)
    VALUES ('h1','client-a','p1','director','2020-04-01','{"name":"D"}','user-a')`).run();
  fs.mkdirSync(path.join(filesRoot, 'evidence', 'E1'), { recursive: true });
  fs.writeFileSync(path.join(filesRoot, 'evidence', 'E1', 'ev.pdf'), 'evidence bytes');
  return { dir, live, db, filesRoot, up, dest: path.join(dir, 'out') };
}

const make = (p) => createBackup({ db: p.db, filesRoot: p.filesRoot, destRoot: p.dest, openDb, appVersion: 'test', migrationVersion: 1 });

test('TC-BKP-01 a backup holds the database, every module\'s files and the history records, with a manifest', (t) => {
  const p = profile(t);
  const made = make(p);
  const manifest = JSON.parse(fs.readFileSync(path.join(made.backupDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.scope, 'all');
  assert.equal(manifest.database.tables.permanent_file_people, 1);
  assert.equal(manifest.database.tables.permanent_file_versions, 1);
  assert.equal(manifest.database.tables.evidence_files, 1);
  const paths = manifest.files.map((f) => f.path);
  assert.ok(paths.includes('files/evidence/E1/ev.pdf'));
  assert.ok(paths.some((f) => f.startsWith('files/permanent-file/')));
  assert.ok(manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256) && f.size > 0));
  const copy = new DatabaseSync(path.join(made.backupDir, 'database', 'audit_assistant.db'), { readOnly: true });
  try {
    assert.equal(copy.prepare("SELECT attributes_json FROM permanent_file_people WHERE id = 'h1'").get().attributes_json, '{"name":"D"}');
  } finally {
    copy.close();
  }
  assert.equal(verifyBackup({ backupDir: made.backupDir, openDb }).ok, true);
});

test('TC-BKP-02 a missing, altered or extra file, or a changed database, is reported', (t) => {
  const p = profile(t);
  const dir = make(p).backupDir;
  const stored = fs.readdirSync(path.join(dir, 'files', 'permanent-file'))[0];
  const target = path.join(dir, 'files', 'permanent-file', stored);
  fs.appendFileSync(target, 'x');
  let result = verifyBackup({ backupDir: dir, openDb });
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems.map((x) => x.type), ['mismatch']);
  fs.rmSync(target);
  result = verifyBackup({ backupDir: dir, openDb });
  assert.deepEqual(result.problems.map((x) => x.type), ['missing']);
  assert.equal(result.problems[0].path, `files/permanent-file/${stored}`);
  fs.writeFileSync(path.join(dir, 'files', 'stray.txt'), 'extra');
  assert.ok(verifyBackup({ backupDir: dir, openDb }).problems.some((x) => x.type === 'unexpected' && x.path === 'files/stray.txt'));
  // A changed database copy is caught by its checksum.
  const q = profile(t);
  const other = make(q).backupDir;
  fs.appendFileSync(path.join(other, 'database', 'audit_assistant.db'), Buffer.alloc(16));
  assert.ok(verifyBackup({ backupDir: other, openDb }).problems.some((x) => x.type === 'mismatch' && x.path === 'database/audit_assistant.db'));
  // No manifest, bad manifest.
  fs.rmSync(path.join(other, 'manifest.json'));
  assert.equal(verifyBackup({ backupDir: other, openDb }).problems[0].type, 'no_manifest');
  fs.writeFileSync(path.join(other, 'manifest.json'), '{"format":1,"files":[{"path":"../x","size":1,"sha256":"0"}],"database":{}}');
  assert.ok(verifyBackup({ backupDir: other, openDb }).problems.some((x) => x.type === 'bad_manifest'));
});

test('TC-BKP-03 restore into an empty folder keeps relationships and checksums', (t) => {
  const p = profile(t);
  const { backupDir } = make(p);
  const target = path.join(p.dir, 'restore');
  const restored = restoreToFolder({ backupDir, targetDir: target, openDb, protectedDirs: [p.live] });
  assert.equal(restored.ok, true, JSON.stringify(restored.problems));
  const db = new DatabaseSync(path.join(target, 'audit_assistant.db'), { readOnly: true });
  try {
    const row = db.prepare(`SELECT v.storage_key, v.sha256, d.client_id, e.engagement_id FROM permanent_file_versions v
      JOIN permanent_file_documents d ON d.id = v.document_id JOIN permanent_file_engagements e ON e.document_id = d.id`).get();
    assert.equal(row.client_id, 'client-a');
    assert.equal(row.engagement_id, 'eng-a');
    assert.equal(sha256File(path.join(target, 'files', 'permanent-file', row.storage_key)), row.sha256);
  } finally {
    db.close();
  }
  assert.equal(fs.readFileSync(path.join(target, 'files', 'evidence', 'E1', 'ev.pdf'), 'utf8'), 'evidence bytes');
  // Not into a folder that is not empty, the live profile, inside it, over it, or into the backup.
  fs.mkdirSync(path.join(p.dir, 'busy'));
  fs.writeFileSync(path.join(p.dir, 'busy', 'f.txt'), 'x');
  for (const bad of [path.join(p.dir, 'busy'), p.live, path.join(p.live, 'new'), p.dir, path.join(backupDir, 'inside')]) {
    assert.throws(() => restoreToFolder({ backupDir, targetDir: bad, openDb, protectedDirs: [p.live] }), (e) => e.code === 'INVALID', bad);
  }
  // A backup that fails verification is not restored at all.
  fs.appendFileSync(path.join(backupDir, 'database', 'audit_assistant.db'), Buffer.alloc(8));
  assert.throws(() => restoreToFolder({ backupDir, targetDir: path.join(p.dir, 'second'), openDb, protectedDirs: [] }), (e) => e.code === 'VERIFY');
  assert.equal(fs.existsSync(path.join(p.dir, 'second')), false);
});

test('TC-BKP-04 creating, checking and restoring leave the live profile unchanged', (t) => {
  const p = profile(t);
  const rows = () => JSON.stringify(['clients', 'permanent_file_versions', 'permanent_file_people', 'evidence_files']
    .map((name) => p.db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()));
  const beforeFiles = treeDigest(p.filesRoot);
  const beforeRows = rows();
  const { backupDir } = make(p);
  verifyBackup({ backupDir, openDb });
  restoreToFolder({ backupDir, targetDir: path.join(p.dir, 'r'), openDb, protectedDirs: [p.live] });
  assert.equal(treeDigest(p.filesRoot), beforeFiles);
  assert.equal(rows(), beforeRows);
  assert.deepEqual(fs.readdirSync(p.live).sort(), ['audit_assistant.db', 'backups', 'files'].concat(fs.readdirSync(p.live).filter((n) => n.startsWith('audit_assistant.db-'))).sort());
  // A failed backup leaves nothing behind.
  const broken = { ...p, filesRoot: p.filesRoot };
  assert.throws(() => createBackup({ db: broken.db, filesRoot: broken.filesRoot, destRoot: p.dest, openDb: () => { throw new Error('no'); } }));
  assert.equal(fs.readdirSync(p.dest).length, 1, 'only the good backup remains');
});

function handlerFor(p, role, hooks) {
  return createPermanentFileHandler({
    getDb: () => p.db,
    getContext: () => ({ userId: 'u', isAdmin: role === 'admin', isManagerOrAbove: role !== 'staff', roles: new Set([role]) }),
    backupDir: path.join(p.live, 'backups'), storageDir: path.join(p.filesRoot, 'permanent-file'), openDb, appVersion: 'test',
    backupHooks: hooks,
  });
}

test('backup actions: Admin only, folders chosen in the main process, no path in a response', async (t) => {
  const p = profile(t);
  const asked = [];
  const hooks = { dataRoot: p.filesRoot, protectedDirs: [p.live], chooseDirectory: async (purpose) => { asked.push(purpose); return hooks.next.shift() ?? null; }, next: [] };
  for (const role of ['partner', 'manager', 'senior', 'staff']) {
    for (const action of ['backup.create', 'backup.verify', 'backup.restoreToFolder']) {
      const result = await handlerFor(p, role, hooks)({}, { action });
      assert.equal(result.success, false, `${role} ${action}`);
      assert.equal(result.code, 'DENIED');
    }
  }
  assert.deepEqual(asked, [], 'no dialog is opened for a refused user');
  const admin = handlerFor(p, 'admin', hooks);
  assert.equal((await admin({}, { action: 'backup.create' })).code, 'CANCELLED');
  hooks.next = [p.dest];
  const created = await admin({}, { action: 'backup.create', destination: 'C:\\Windows' });
  assert.equal(created.success, true, created.error);
  assert.deepEqual(Object.keys(created.data).sort(), ['createdAt', 'fileCount', 'name', 'tableCount']);
  assert.ok(!JSON.stringify(created).includes(p.dest.replaceAll('\\', '\\\\')));
  // Not into the application's own data folder (it would copy itself).
  hooks.next = [path.join(p.filesRoot, 'permanent-file')];
  const refused = await admin({}, { action: 'backup.create' });
  assert.equal(refused.success, false);
  assert.equal(refused.code, 'INVALID');
  // Verify and restore through the dialogs.
  const backupDir = path.join(p.dest, created.data.name);
  hooks.next = [backupDir];
  const verified = await admin({}, { action: 'backup.verify' });
  assert.deepEqual({ ok: verified.data.ok, problems: verified.data.problems }, { ok: true, problems: [] });
  hooks.next = [backupDir, path.join(p.dir, 'restored-by-ipc')];
  const restored = await admin({}, { action: 'backup.restoreToFolder' });
  assert.equal(restored.data.ok, true);
  assert.ok(fs.existsSync(path.join(p.dir, 'restored-by-ipc', 'audit_assistant.db')));
  hooks.next = [backupDir, p.live];
  const live = await admin({}, { action: 'backup.restoreToFolder' });
  assert.equal(live.success, false);
  assert.equal(live.code, 'INVALID');
  // A backup problem is reported by relative name only.
  fs.rmSync(path.join(backupDir, 'files', 'evidence', 'E1', 'ev.pdf'));
  hooks.next = [backupDir];
  const damaged = await admin({}, { action: 'backup.verify' });
  assert.equal(damaged.data.ok, false);
  assert.deepEqual(damaged.data.problems, [{ type: 'missing', path: 'files/evidence/E1/ev.pdf' }]);
  assert.equal((await handlerFor(p, 'admin', null)({}, { action: 'backup.create' })).success, false);
});
