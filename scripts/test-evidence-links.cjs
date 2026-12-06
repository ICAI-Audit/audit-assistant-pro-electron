'use strict';

// Evidence Vault links (T-141, F-013), step 0 lane A: electron/evidence-links.cjs and the query-channel doors.
// Invented data in a temporary node:sqlite database built from the real schema files, the real
// getAuthorizationContext / canAccessTable, and a temporary evidence folder on disk.
//   node --test scripts/test-evidence-links.cjs

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const authorization = require('../electron/sqlite-authorization.cjs');
const links = require('../electron/evidence-links.cjs');
const { CLOSED_MESSAGE, FINAL_MESSAGE } = require('../electron/engagement-locks.cjs');

const { getAuthorizationContext, canAccessTable } = authorization;
const { createService, queryChannelRefusal, registerPlaceKind, register, MESSAGES, CHANNELS } = links;

const ROOT = path.join(__dirname, '..');
const SCHEMA_FILES = [
  '01_core_tables.sql', '02_audit_workflow_tables.sql', '03_audit_program_tables.sql',
  '04_audit_report_tables.sql', '05_trial_balance_tables.sql', '08_template_system_tables.sql',
  '09_tax_audit_tables.sql', '10_fsg_tables.sql', '11_caat_tables.sql',
  '12_permanent_file_tables.sql', '13_engagement_records.sql',
];
const FORM3CD = 'ITA_TAX_AUDIT_AY_2025_26_RULE_6G_NOTIF_23_2025';

/** The statements of one schema file, split as main.cjs initializeDatabaseSchema splits them. */
function statements(sql) {
  const out = [];
  let current = '';
  let depth = 0;
  for (const line of sql.split('\n')) {
    const t = line.trim();
    if (t.startsWith('--')) continue;
    current += `${line}\n`;
    if (/\bBEGIN\b/i.test(t)) depth += 1;
    if (/\bEND\b/i.test(t)) depth -= 1;
    if (t.endsWith(';') && depth === 0) { out.push(current); current = ''; }
  }
  return out;
}

/** Runs every schema file the way start-up does: "already exists" is fine, anything else fails the test. */
function applySchema(db, readFile) {
  for (const file of SCHEMA_FILES) {
    for (const statement of statements(readFile(file))) {
      try { db.exec(statement); } catch (error) {
        if (!String(error.message).includes('already exists')) throw new Error(`${file}: ${error.message}`);
      }
    }
  }
}
const currentFile = (file) => fs.readFileSync(path.join(ROOT, 'sqlite', 'schema', file), 'utf8');
/** The schema text as it was before T-141: the evidence_file_links block (its comment to its last index) removed. */
function withoutLinkTable(sql) {
  const start = sql.indexOf('-- Evidence Vault file links (T-141)');
  if (start < 0) return sql;
  const lastIndex = sql.lastIndexOf('idx_evidence_file_links_');
  const end = sql.indexOf('\n', lastIndex);
  const out = sql.slice(0, start) + sql.slice(end + 1);
  if (out.includes('evidence_file_links')) throw new Error('the link table block was not removed whole');
  return out;
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-evlinks-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec('PRAGMA foreign_keys = ON');
  applySchema(db, currentFile);
  // As start-up's migration 5 (db-migrations.cjs, engagement-open-closed): a closed assignment has closed_at set.
  db.exec('ALTER TABLE engagements ADD COLUMN closed_at TEXT; ALTER TABLE engagements ADD COLUMN closed_by TEXT;');

  const storageRoot = path.join(dir, 'files', 'evidence');
  // The same rule as main.cjs resolveStoragePath (inside the bucket folder only).
  const resolveStoragePath = (bucket, relativePath) => {
    if (bucket !== 'evidence' || !relativePath) throw new Error('Bucket and path are required.');
    const resolved = path.resolve(storageRoot, String(relativePath));
    // As main.cjs: the root itself ('.') is allowed; anything outside it is not.
    if (!resolved.startsWith(path.resolve(storageRoot) + path.sep) && resolved !== path.resolve(storageRoot)) throw new Error('Invalid file path.');
    return { storageRoot, resolved };
  };
  const service = createService({ resolveStoragePath });

  const people = { admin: 'admin', partner: 'partner', manager: 'manager', staff: 'staff', stranger: 'staff' };
  for (const [id, role] of Object.entries(people)) {
    db.prepare('INSERT INTO profiles (user_id, full_name, email) VALUES (?, ?, ?)').run(`u-${id}`, `Invented ${id}`, `${id}@example.test`);
    db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(`u-${id}`, role);
  }
  db.exec(`
    INSERT INTO clients (id, name) VALUES ('c1', 'Invented Traders Ltd'), ('c2', 'Sample Mills LLP');
    INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES
      ('e1', 'Statutory audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25'),
      ('e2', 'Statutory audit 2024-25', 'c2', 'Sample Mills LLP', '2024-25');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES
      ('e1', 'u-staff', 'staff'), ('e1', 'u-manager', 'manager'), ('e2', 'u-manager', 'manager'), ('e2', 'u-stranger', 'staff');
    INSERT INTO audit_programs_new (id, engagement_id, name, created_by) VALUES ('p1', 'e1', 'Statutory audit programme', 'u-admin'),
      ('p2', 'e2', 'Other programme', 'u-admin');
    INSERT INTO audit_program_sections (id, audit_program_id, name, locked) VALUES ('s1', 'p1', 'Trade receivables', 0),
      ('s2', 'p1', 'Inventories', 1), ('s9', 'p2', 'Elsewhere', 0);
    INSERT INTO audit_program_boxes (id, section_id, header, locked, created_by) VALUES
      ('b1', 's1', 'Test of details', 0, 'u-admin'), ('b2', 's1', 'Confirmations', 1, 'u-admin'), ('b9', 's9', 'Other box', 0, 'u-admin');
    INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('ta1', 'e1', '${FORM3CD}');
    INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, locked, review_status) VALUES
      ('r1', 'ta1', 'clause_21a', '21(a)', 'Amounts debited', '${FORM3CD}', 0, 'draft'),
      ('r2', 'ta1', 'clause_31', '31', 'Loans', '${FORM3CD}', 0, 'approved'),
      ('r3', 'ta1', 'clause_44', '44', 'GST', '${FORM3CD}', 1, 'prepared');
    CREATE TABLE test_notes (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, title TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0);
    INSERT INTO test_notes VALUES ('n1', 'e1', 'Bank confirmation note', 0), ('n2', 'e1', 'Signed-off note', 1);
  `);

  const addFile = (id, engagementId, name, { bytes = true, uploader = 'u-staff', extra = {} } = {}) => {
    const filePath = `${engagementId}/${uploader}/1700000000000-${name}`;
    db.prepare(`INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, mime_type, file_size, uploaded_by, locked, approval_stage)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, engagementId, name, filePath, 'Working paper', 'application/pdf', 1234, uploader,
      extra.locked ?? 0, extra.approval_stage ?? 'draft');
    if (bytes) {
      const full = resolveStoragePath('evidence', filePath).resolved;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, 'invented bytes');
    }
    return { id, filePath, full: resolveStoragePath('evidence', filePath).resolved };
  };
  const ctx = (who) => getAuthorizationContext(db, `u-${who}`);
  const count = (sql, ...params) => db.prepare(sql).get(...params).n;
  return { db, dir, service, addFile, ctx, count, resolveStoragePath };
}

/** A kind stored in evidence_file_links, registered only in these tests. */
function registerTestKind(t) {
  const off = registerPlaceKind({
    kind: 'test-note',
    module: 'Test notes',
    lockedMessage: 'This note is locked.',
    resolve: (db, id) => {
      const row = db.prepare('SELECT id, engagement_id, title, locked FROM test_notes WHERE id = ?').get(id);
      return row ? { engagementId: row.engagement_id, label: row.title, route: `/test-notes?note=${row.id}`, locked: row.locked === 1 } : null;
    },
    exists: (db, id) => Boolean(db.prepare('SELECT 1 FROM test_notes WHERE id = ?').get(id)),
  });
  t.after(off);
}

const box = (id) => ({ kind: 'ae-box', id });
const keysOf = (uses) => uses.map((use) => `${use.kind}:${use.id}`);
// Where a test only checks a refusal that comes before the comparison of uses, the file is used nowhere.
const SHOWN = [];
const clause = (id) => ({ kind: 'tax-clause', id });

// ---------------------------------------------------------------------------

test('the table is made on a new database and on an existing one, with its indexes and foreign keys', (t) => {
  const { db } = fixture(t);
  const columns = db.prepare('PRAGMA table_info(evidence_file_links)').all().map((c) => c.name);
  assert.deepEqual(columns, ['id', 'engagement_id', 'evidence_file_id', 'place_kind', 'place_id', 'created_by', 'created_at']);
  const fks = db.prepare('PRAGMA foreign_key_list(evidence_file_links)').all();
  assert.equal(fks.find((fk) => fk.table === 'evidence_files').on_delete, 'RESTRICT');
  assert.equal(fks.find((fk) => fk.table === 'engagements').on_delete, 'CASCADE');
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'evidence_file_links'").all().map((r) => r.name);
  for (const name of ['ux_evidence_file_links_file_place', 'idx_evidence_file_links_place', 'idx_evidence_file_links_engagement_id']) {
    assert.ok(indexes.includes(name), name);
  }

  // An existing database: the current schema files without the link table (as before this step), holding data, then started again.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-evlinks-old-'));
  const old = new DatabaseSync(path.join(dir, 'old.db'));
  t.after(() => { old.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  old.exec('PRAGMA foreign_keys = ON');
  applySchema(old, (file) => withoutLinkTable(currentFile(file)));
  assert.equal(old.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'evidence_file_links'").get().n, 0, 'the old database has no link table');
  old.exec("INSERT INTO profiles (user_id, email) VALUES ('u1', 'u1@example.test'); INSERT INTO clients (id, name) VALUES ('c1', 'Old Ltd');");
  applySchema(old, currentFile);
  assert.equal(old.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'evidence_file_links'").get().n, 1);
  assert.equal(old.prepare('SELECT COUNT(*) AS n FROM clients').get().n, 1, 'existing rows kept');
});

test('a Vault file in use cannot be deleted by plain SQL; an engagement delete works once its links are gone', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  const f = addFile('f1', 'e1', 'ledger.pdf');
  assert.equal(service.add(db, ctx('staff'), { place: { kind: 'test-note', id: 'n1' }, fileIds: [f.id] }).added.length, 1);
  assert.throws(() => db.prepare('DELETE FROM evidence_files WHERE id = ?').run(f.id), /FOREIGN KEY/);
  // main.cjs engagement:permanent-delete removes evidence_file_links first, then the engagement cascades.
  db.prepare('DELETE FROM evidence_file_links WHERE engagement_id = ?').run('e1');
  db.prepare('DELETE FROM engagements WHERE id = ?').run('e1');
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE engagement_id = ?', 'e1'), 0);
});

test('Audit Execution: execution, line item and box links fill the attachment columns as the screen does', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const f = addFile('f1', 'e1', 'ageing.xlsx');
  const staff = ctx('staff');
  for (const place of [{ kind: 'ae-program', id: 'p1' }, { kind: 'ae-section', id: 's1' }, box('b1')]) {
    const result = service.add(db, staff, { place, fileIds: [f.id] });
    assert.deepEqual(result, { ok: true, added: ['f1'], already: [], refused: [] }, place.kind);
  }
  const rows = db.prepare('SELECT * FROM audit_program_attachments ORDER BY uploaded_at, rowid').all();
  assert.deepEqual(rows.map((r) => [r.audit_program_id, r.section_id, r.box_id]), [['p1', null, null], ['p1', 's1', null], ['p1', 's1', 'b1']]);
  for (const row of rows) {
    assert.equal(row.file_name, 'ageing.xlsx');
    assert.equal(row.file_path, f.filePath);
    assert.equal(row.file_type, 'Working paper');
    assert.equal(row.file_size, 1234);
    assert.equal(row.uploaded_by, 'u-staff');
    assert.equal(row.is_evidence, 1);
  }
  // Each level lists only its own links.
  for (const place of [{ kind: 'ae-program', id: 'p1' }, { kind: 'ae-section', id: 's1' }, box('b1')]) {
    const listed = service.list(db, staff, { place });
    assert.equal(listed.ok, true);
    assert.equal(listed.links.length, 1, place.kind);
    assert.deepEqual(listed.links[0], {
      fileId: 'f1', name: 'ageing.xlsx', fileType: 'Working paper', mimeType: 'application/pdf', fileSize: 1234,
      filePath: f.filePath, missing: false, addedBy: 'Invented staff', addedAt: listed.links[0].addedAt, canRemove: true,
    });
  }
  assert.deepEqual(service.remove(db, staff, { place: box('b1'), fileId: 'f1' }), { ok: true, removed: true });
  assert.deepEqual(service.remove(db, staff, { place: box('b1'), fileId: 'f1' }), { ok: true, removed: false });
  assert.equal(service.list(db, staff, { place: { kind: 'ae-section', id: 's1' } }).links.length, 1, 'line item link kept');
});

test('Tax Audit: clause links are stored in tax_audit_clause_evidence with the clause reference', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'tds.pdf');
  const result = service.add(db, ctx('staff'), { place: clause('r1'), fileIds: ['f1'] });
  assert.deepEqual(result.added, ['f1']);
  const row = db.prepare('SELECT * FROM tax_audit_clause_evidence').get();
  assert.equal(row.tax_audit_id, 'ta1');
  assert.equal(row.clause_response_id, 'r1');
  assert.equal(row.clause_key, 'clause_21a');
  assert.equal(row.workpaper_ref, 'TA-3CD-21(a)');
  assert.equal(row.linked_by, 'u-staff');
  assert.equal(service.list(db, ctx('staff'), { place: clause('r1') }).links[0].fileId, 'f1');
  assert.deepEqual(service.remove(db, ctx('staff'), { place: clause('r1'), fileId: 'f1' }), { ok: true, removed: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence').get().n, 0);
});

test('generic storage: a kind registered in a few lines uses evidence_file_links', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  addFile('f1', 'e1', 'bank.pdf');
  const place = { kind: 'test-note', id: 'n1' };
  assert.deepEqual(service.add(db, ctx('staff'), { place, fileIds: ['f1'] }).added, ['f1']);
  const row = db.prepare('SELECT * FROM evidence_file_links').get();
  assert.deepEqual([row.engagement_id, row.evidence_file_id, row.place_kind, row.place_id, row.created_by], ['e1', 'f1', 'test-note', 'n1', 'u-staff']);
  assert.equal(service.list(db, ctx('staff'), { place }).links[0].name, 'bank.pdf');
  assert.deepEqual(service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses,
    [{ kind: 'test-note', id: 'n1', module: 'Test notes', label: 'Bank confirmation note', route: '/test-notes?note=n1', locked: false }]);
  assert.deepEqual(service.add(db, ctx('staff'), { place: { kind: 'test-note', id: 'n2' }, fileIds: ['f1'] }),
    { ok: false, reason: 'locked', message: 'This note is locked.' });
  assert.equal(service.remove(db, ctx('staff'), { place, fileId: 'f1' }).removed, true);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 0);
});

test('duplicates are reported in already, never as an error; files of another assignment or gone are refused', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  addFile('fx', 'e2', 'other.pdf');
  const manager = ctx('manager');
  service.add(db, manager, { place: box('b1'), fileIds: ['f1'] });
  service.add(db, manager, { place: clause('r1'), fileIds: ['f1'] });
  for (const place of [box('b1'), clause('r1')]) {
    const result = service.add(db, manager, { place, fileIds: ['f1', 'f2', 'f2', 'fx', 'gone'] });
    assert.deepEqual(result, {
      ok: true, added: ['f2'], already: ['f1'],
      refused: [{ fileId: 'fx', message: 'This file belongs to another assignment.' }, { fileId: 'gone', message: 'This file is no longer in the Evidence Vault.' }],
    }, place.kind);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_program_attachments WHERE file_path LIKE 'e2/%'").get().n, 0);
});

test('a user without access to the assignment is refused everywhere', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] });
  const stranger = ctx('stranger');
  const refused = { ok: false, reason: 'no-access', message: 'You do not have permission to do this.' };
  assert.deepEqual(service.list(db, stranger, { place: box('b1') }), refused);
  assert.deepEqual(service.add(db, stranger, { place: box('b1'), fileIds: ['f1'] }), refused);
  assert.deepEqual(service.remove(db, stranger, { place: box('b1'), fileId: 'f1' }), refused);
  assert.deepEqual(service.usage(db, stranger, { engagementId: 'e1' }), refused);
  assert.deepEqual(service.usageOf(db, stranger, { fileId: 'f1' }), refused);
  assert.deepEqual(service.deleteFile(db, stranger, { fileId: 'f1', shownUses: SHOWN }), refused);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_program_attachments').get().n, 1);
});

test('locked places: add and remove are refused, canRemove is false; unknown kinds and missing places are refused', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  // Links that existed before the place was locked.
  db.prepare("INSERT INTO audit_program_attachments (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) SELECT 'p1', 's1', 'b2', name, file_path, file_type, file_size, 'u-staff' FROM evidence_files WHERE id = 'f1'").run();
  db.prepare("INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES ('ta1', 'r2', 'clause_31', 'f1')").run();
  const admin = ctx('admin');
  const cases = [
    [box('b2'), 'This box is locked.'],
    [{ kind: 'ae-section', id: 's2' }, 'This line item is locked.'],
    [clause('r2'), 'This clause is locked.'], // approved
    [clause('r3'), 'This clause is locked.'], // locked flag
  ];
  for (const [place, message] of cases) {
    assert.deepEqual(service.add(db, admin, { place, fileIds: ['f1'] }), { ok: false, reason: 'locked', message }, place.id);
    assert.deepEqual(service.remove(db, admin, { place, fileId: 'f1' }), { ok: false, reason: 'locked', message }, place.id);
  }
  assert.equal(service.list(db, admin, { place: box('b2') }).links[0].canRemove, false);
  assert.equal(service.list(db, admin, { place: clause('r2') }).links[0].canRemove, false);
  assert.deepEqual(service.list(db, admin, { place: { kind: 'risk', id: 'x' } }), { ok: false, reason: 'unknown-kind', message: MESSAGES.unknownKind });
  assert.deepEqual(service.list(db, admin, { place: box('nope') }), { ok: false, reason: 'not-found', message: MESSAGES.placeGone });
  assert.deepEqual(service.add(db, admin, { place: null, fileIds: ['f1'] }), { ok: false, reason: 'not-found', message: MESSAGES.placeGone });
});

test('missing: an attachment whose Vault row is gone, and a Vault row whose bytes are gone; both removable', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'no-bytes.pdf', { bytes: false });
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] });
  db.prepare("INSERT INTO audit_program_attachments (id, audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by, uploaded_at) VALUES ('a-old', 'p1', 's1', 'b1', 'deleted.pdf', 'e1/u-staff/old.pdf', 'Other', 1, 'u-staff', '2999-01-01T00:00:00.000Z')").run();
  const listed = service.list(db, ctx('staff'), { place: box('b1') }).links;
  assert.deepEqual(listed.map((l) => [l.fileId, l.name, l.missing]), [['f1', 'no-bytes.pdf', true], ['missing:a-old', 'deleted.pdf', true]]);
  assert.equal(listed[1].filePath, '');
  assert.deepEqual(service.remove(db, ctx('staff'), { place: box('b1'), fileId: 'missing:a-old' }), { ok: true, removed: true });
  // A missing link of another place cannot be removed through this one.
  db.prepare("INSERT INTO audit_program_attachments (id, audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) VALUES ('a-other', 'p1', 's1', NULL, 'x.pdf', 'e1/u-staff/x.pdf', 'Other', 1, 'u-staff')").run();
  assert.deepEqual(service.remove(db, ctx('staff'), { place: box('b1'), fileId: 'missing:a-other' }), { ok: true, removed: false });
});

test('usage and usageOf name the exact place, the module and the route; places that are gone are shown as such', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  registerTestKind(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: box('b1'), fileIds: ['f1'] });
  service.add(db, staff, { place: { kind: 'ae-program', id: 'p1' }, fileIds: ['f1'] });
  service.add(db, staff, { place: clause('r1'), fileIds: ['f1', 'f2'] });
  service.add(db, staff, { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f2'] });
  const expectedF1 = [
    { kind: 'ae-program', id: 'p1', module: 'Audit Execution', label: 'Statutory audit programme', route: '/audit-execution?program=p1', locked: false },
    { kind: 'ae-box', id: 'b1', module: 'Audit Execution', label: 'Trade receivables · Test of details', route: '/audit-execution?program=p1&section=s1&box=b1', locked: false },
    { kind: 'tax-clause', id: 'r1', module: 'Tax Audit', label: 'Clause 21(a)', route: '/tax-audit?clause=clause_21a', locked: false },
  ];
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }), { ok: true, uses: expectedF1 });
  const usage = service.usage(db, staff, { engagementId: 'e1' });
  assert.deepEqual(Object.keys(usage.uses).sort(), ['f1', 'f2']);
  assert.deepEqual(usage.uses.f1, expectedF1);
  assert.deepEqual(usage.uses.f2.map((u) => u.kind), ['tax-clause', 'test-note']);
  // A note that is deleted leaves its link behind; it is shown as a record that no longer exists (delete removes it).
  db.prepare("DELETE FROM test_notes WHERE id = 'n1'").run();
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f2' }).uses.map((u) => [u.kind, u.label]),
    [['test-note', 'A record that no longer exists'], ['tax-clause', 'Clause 21(a)']]);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'gone' }), { ok: false, reason: 'not-found', message: MESSAGES.fileGone });
});

test('a clause of a form the screen does not show for that year opens the Tax Audit front page', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('staff'), { place: clause('r1'), fileIds: ['f1'] });
  db.exec(`UPDATE engagements SET financial_year = '2026-27' WHERE id = 'e1'`);
  const [use] = service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses;
  assert.equal(use.route, '/tax-audit');
  // The Form 3CD draft of a Form No. 26 year is the kept draft (fix round 5, I-8): named so in "Used in", not locked.
  assert.equal(use.label, 'Clause 21(a) (Form 3CD draft, converted to Form No. 26)');
  assert.equal(use.locked, false);
});

test('deleteFile: role, not found, in use with the places, then links in all three storages, the row and the bytes together', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] });
  service.add(db, ctx('staff'), { place: clause('r1'), fileIds: ['f1'] });
  service.add(db, ctx('staff'), { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f1'] });
  assert.deepEqual(service.deleteFile(db, ctx('staff'), { fileId: 'f1', shownUses: SHOWN }), { ok: false, reason: 'role', message: MESSAGES.noPermission });
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'nope', shownUses: SHOWN }), { ok: false, reason: 'not-found', message: MESSAGES.fileGone });
  const asked = service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] });
  assert.equal(asked.ok, false);
  assert.equal(asked.reason, 'in-use');
  assert.deepEqual(asked.uses.map((u) => u.label), ['Trade receivables · Test of details', 'Clause 21(a)', 'Bank confirmation note']);
  assert.deepEqual(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }), { ok: true, uses: asked.uses });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1, 'nothing changed while asking');
  assert.ok(fs.existsSync(f.full));

  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: keysOf(asked.uses) }), { ok: true, deleted: true });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM audit_program_attachments'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 0);
  assert.equal(fs.existsSync(f.full), false);
  assert.deepEqual(fs.readdirSync(path.dirname(f.full)), [], 'no parked copy left');
});

test('deleteFile: an unused file is deleted when shown as used nowhere; a file whose bytes are already gone is still deleted', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf', { bytes: false });
  assert.deepEqual(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }), { ok: true, uses: [] });
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] }), { ok: true, deleted: true });
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f2', shownUses: [] }), { ok: true, deleted: true });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 0);
});

test('deleteCheck and deleteFile: refused when any use is locked or approved, even when shown', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('manager'), { place: box('b1'), fileIds: ['f1'] });
  db.prepare("INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES ('ta1', 'r2', 'clause_31', 'f1')").run();
  const result = service.deleteFile(db, ctx('admin'), { fileId: 'f1', shownUses: ['ae-box:b1', 'tax-clause:r2'] });
  assert.equal(result.reason, 'locked-use');
  assert.equal(service.deleteCheck(db, ctx('admin'), { fileId: 'f1' }).reason, 'locked-use');
  // Re-check of the final wave: the refusal names each blocking place with its kind's own reason.
  assert.equal(result.message, 'This file cannot be deleted yet. Tax Audit · Clause 31: this clause is locked.');
  assert.deepEqual(result.uses.filter((u) => u.locked).map((u) => u.label), ['Clause 31']);
  assert.equal(count('SELECT COUNT(*) AS n FROM audit_program_attachments'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
});

test('deleteFile: refused as sealed when the authorization module has isSealedEvidence (PR #167)', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf', { extra: { approval_stage: 'approved', locked: 1 } });
  // Before #167 the service's own rule (the same as #167's) refuses it; after it, #167's helper does.
  assert.equal(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: SHOWN }).reason, 'sealed');
  addFile('f2', 'e1', 'b.pdf', { extra: { approval_stage: 'approved', locked: 1 } });
  const had = Object.prototype.hasOwnProperty.call(authorization, 'isSealedEvidence');
  const before = authorization.isSealedEvidence;
  authorization.isSealedEvidence = (row) => Boolean(Number(row?.locked)) || row?.approval_stage === 'approved';
  t.after(() => { if (had) authorization.isSealedEvidence = before; else delete authorization.isSealedEvidence; });
  const result = service.deleteFile(db, ctx('manager'), { fileId: 'f2', shownUses: SHOWN });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'sealed');
  assert.ok(db.prepare("SELECT 1 FROM evidence_files WHERE id = 'f2'").get());
});

test('deleteFile: a failure inside the transaction restores the links, the row and the bytes', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('manager'), { place: box('b1'), fileIds: ['f1'] });
  service.add(db, ctx('manager'), { place: clause('r1'), fileIds: ['f1'] });
  service.add(db, ctx('manager'), { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f1'] });
  db.exec("CREATE TRIGGER test_block_delete BEFORE DELETE ON evidence_files BEGIN SELECT RAISE(ABORT, 'blocked for the test'); END;");
  const shown = keysOf(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).uses);
  assert.throws(() => service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: shown }), /blocked for the test/);
  assert.equal(count('SELECT COUNT(*) AS n FROM audit_program_attachments'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
  assert.ok(fs.existsSync(f.full), 'bytes back in place');
  assert.deepEqual(fs.readdirSync(path.dirname(f.full)), [path.basename(f.full)]);
});

test('deleteFile: a Vault row whose path is not valid is refused and nothing changes', (t) => {
  const { db, service, ctx, count } = fixture(t);
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, file_size, uploaded_by) VALUES ('fbad', 'e1', 'x.pdf', 'e2/u-staff/x.pdf', 'Other', 1, 'u-staff')").run();
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'fbad', shownUses: SHOWN }), { ok: false, reason: 'failed', message: MESSAGES.badPath });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
});

// ---------------------------------------------------------------------------
// The general query channel
// ---------------------------------------------------------------------------

test('query channel: evidence_file_links and audit_program_attachments are read-only for everyone', () => {
  const staff = { isPartner: false, isManagerOrAbove: false, isAdmin: false };
  const partner = { isPartner: true, isManagerOrAbove: true, isAdmin: false };
  for (const action of ['insert', 'upsert', 'update', 'delete']) {
    assert.equal(canAccessTable(partner, 'evidence_file_links', action), false, action);
  }
  assert.equal(canAccessTable(staff, 'evidence_file_links', 'select'), true);
  // T-143 (lane A): Audit Execution's attachments are written only by the service now, as the other two link tables.
  const admin = { isPartner: true, isManagerOrAbove: true, isAdmin: true };
  for (const who of [staff, partner, admin]) {
    for (const action of ['insert', 'upsert', 'update', 'delete']) {
      assert.equal(canAccessTable(who, 'audit_program_attachments', action), false, action);
    }
    assert.equal(canAccessTable(who, 'audit_program_attachments', 'select'), true);
  }
});

test('a staff member: the query channel still refuses attachment delete; the service removes on an unlocked box, not on a locked one', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: box('b1'), fileIds: ['f1'] });
  db.prepare("INSERT INTO audit_program_attachments (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) SELECT 'p1', 's1', 'b2', name, file_path, file_type, file_size, 'u-staff' FROM evidence_files WHERE id = 'f1'").run();
  assert.equal(canAccessTable(staff, 'audit_program_attachments', 'delete'), false);
  assert.deepEqual(service.remove(db, staff, { place: box('b1'), fileId: 'f1' }), { ok: true, removed: true });
  assert.deepEqual(service.remove(db, staff, { place: box('b2'), fileId: 'f1' }), { ok: false, reason: 'locked', message: 'This box is locked.' });
});

test('query channel doors: link table writes, deleting a file in use, attachments and tax links', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  registerTestKind(t);
  const partner = ctx('partner');
  const door = (table, action, extra = {}) => queryChannelRefusal(db, partner, { table, action, ...extra });
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  addFile('f3', 'e1', 'c.pdf');
  const f4 = addFile('f4', 'e1', 'd.pdf');
  const fx = addFile('fx', 'e2', 'x.pdf');

  assert.equal(door('evidence_file_links', 'insert', { data: {} }), MESSAGES.noPermission);
  assert.equal(door('evidence_file_links', 'delete', where('x')), MESSAGES.noPermission);
  assert.equal(door('evidence_file_links', 'select'), null);

  // No Vault file is deleted through the channel, linked or not (fix round 3): only the service's deleteFile does it.
  service.add(db, partner, { place: box('b1'), fileIds: ['f1'] });
  service.add(db, partner, { place: clause('r1'), fileIds: ['f2'] });
  service.add(db, partner, { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f3'] });
  for (const id of ['f1', 'f2', 'f3', 'f4']) assert.equal(door('evidence_files', 'delete', where(id)), MESSAGES.deleteInVault, id);
  assert.equal(door('evidence_files', 'update', { data: { name: 'renamed.pdf' }, ...where('f1') }), null); // T-143: a name keeps its ending

  // Inserting an attachment: a real Vault file of the same assignment, a line item and box of that execution
  // (f4: f1 is already attached to b1, and a file is attached once per place, final fix wave M-1).
  const row = (over) => ({ audit_program_id: 'p1', section_id: 's1', box_id: 'b1', file_name: 'd.pdf', file_path: f4.filePath, file_type: 'x', file_size: 1, uploaded_by: 'u-partner', ...over });
  assert.equal(door('audit_program_attachments', 'insert', { data: row() }), null);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ file_path: 'e1/u-staff/not-in-vault.pdf' }) }), MESSAGES.fileGone);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ file_path: 'anything at all' }) }), MESSAGES.fileGone);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ file_path: fx.filePath }) }), MESSAGES.otherEngagement);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ section_id: 's9', box_id: null }) }), MESSAGES.wrongPlace);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ box_id: 'b9' }) }), MESSAGES.wrongPlace);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ section_id: null }) }), MESSAGES.wrongPlace);
  // An execution that does not exist is no row this user may write: main.cjs refuses it with its own access message.
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ audit_program_id: 'nope' }) }), null);
  assert.equal(authorization.rowIsAuthorized(db, partner, 'audit_program_attachments', row({ audit_program_id: 'nope' })), false);
  assert.equal(door('audit_program_attachments', 'insert', { data: row({ box_id: 'b2' }) }), 'This box is locked.');
  assert.equal(door('audit_program_attachments', 'insert', { data: [row(), row({ file_path: fx.filePath })] }), MESSAGES.otherEngagement);
  assert.equal(door('audit_program_attachments', 'upsert', { data: row({ file_path: fx.filePath }) }), MESSAGES.otherEngagement);

  // Moving an attachment through update is held to the same rules; other changes pass.
  const attachment = db.prepare("SELECT id FROM audit_program_attachments WHERE box_id = 'b1'").get().id;
  assert.equal(door('audit_program_attachments', 'update', { data: { box_id: 'b9' }, ...where(attachment) }), MESSAGES.wrongPlace);
  assert.equal(door('audit_program_attachments', 'update', { data: { file_path: fx.filePath }, ...where(attachment) }), MESSAGES.otherEngagement);
  assert.equal(door('audit_program_attachments', 'update', { data: { description: 'note' }, ...where(attachment) }), null);

  // Removing an attachment on a locked box, and a tax link on a locked clause, is refused (also for a Partner).
  assert.equal(door('audit_program_attachments', 'delete', where(attachment)), null);
  db.prepare("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b1'").run();
  assert.equal(door('audit_program_attachments', 'delete', where(attachment)), 'This box is locked.');
  const taxLink = db.prepare("SELECT id FROM tax_audit_clause_evidence WHERE clause_response_id = 'r1'").get().id;
  assert.equal(door('tax_audit_clause_evidence', 'delete', where(taxLink)), null);
  db.prepare("UPDATE tax_audit_clause_responses SET review_status = 'approved' WHERE id = 'r1'").run();
  assert.equal(door('tax_audit_clause_evidence', 'delete', where(taxLink)), 'This clause is locked.');

  // Tables the doors do not watch pass untouched.
  assert.equal(door('risks', 'delete', where('x')), null);
});

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

test('register exposes every channel; a signed-out caller and an unexpected failure get plain words', async (t) => {
  const { db, addFile, resolveStoragePath } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  let signedIn = true;
  const logged = [];
  register(ipcMain, {
    getDb: () => db,
    getContext: (database) => {
      if (!signedIn) throw new Error('Authentication required.');
      return getAuthorizationContext(database, 'u-staff');
    },
    resolveStoragePath,
    log: (...args) => logged.push(args),
  });
  assert.deepEqual([...handlers.keys()].sort(), Object.keys(CHANNELS).sort());
  const added = await handlers.get('evidence-links:add')({}, { place: box('b1'), fileIds: ['f1'] });
  assert.deepEqual(added.added, ['f1']);
  assert.equal((await handlers.get('evidence-links:list')({}, { place: box('b1') })).links.length, 1);
  assert.equal((await handlers.get('evidence-links:usage-of')({}, { fileId: 'f1' })).uses.length, 1);
  signedIn = false;
  assert.deepEqual(await handlers.get('evidence-links:list')({}, { place: box('b1') }), { ok: false, reason: 'no-access', message: 'Sign in first.' });
  signedIn = true;
  db.exec('DROP TABLE evidence_file_links');
  const broken = await handlers.get('evidence-links:usage')({}, { engagementId: 'e1' });
  assert.deepEqual(broken, { ok: false, reason: 'failed', message: MESSAGES.failed });
  assert.equal(logged.length, 1);
});

// ---------------------------------------------------------------------------
// Fix round 1: the delete contract, orphan rows, file-delete, tax link writes, access first
// ---------------------------------------------------------------------------

test('deleteFile: nothing is deleted when the uses changed after the question (added, removed, swapped) or shownUses is missing', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  const manager = ctx('manager');
  service.add(db, manager, { place: box('b1'), fileIds: ['f1'] });
  const shown = keysOf(service.deleteCheck(db, manager, { fileId: 'f1' }).uses);
  assert.deepEqual(shown, ['ae-box:b1']);
  const unchanged = () => {
    assert.equal(count("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'f1'"), 1);
    assert.ok(fs.existsSync(f.full));
    assert.ok(!fs.readdirSync(path.dirname(f.full)).some((name) => name.includes('.deleting-')), 'no parked copy');
  };

  // Added after the question.
  service.add(db, manager, { place: clause('r1'), fileIds: ['f1'] });
  let answer = service.deleteFile(db, manager, { fileId: 'f1', shownUses: shown });
  assert.equal(answer.reason, 'in-use');
  assert.equal(answer.message, MESSAGES.usesChanged);
  assert.deepEqual(keysOf(answer.uses), ['ae-box:b1', 'tax-clause:r1']);
  unchanged();
  // Removed after the question.
  service.remove(db, manager, { place: box('b1'), fileId: 'f1' });
  answer = service.deleteFile(db, manager, { fileId: 'f1', shownUses: ['ae-box:b1', 'tax-clause:r1'] });
  assert.deepEqual([answer.reason, keysOf(answer.uses)], ['in-use', ['tax-clause:r1']]);
  unchanged();
  // Swapped: as many places, other places.
  service.remove(db, manager, { place: clause('r1'), fileId: 'f1' });
  service.add(db, manager, { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f1'] });
  answer = service.deleteFile(db, manager, { fileId: 'f1', shownUses: ['tax-clause:r1'] });
  assert.deepEqual([answer.reason, keysOf(answer.uses)], ['in-use', ['test-note:n1']]);
  unchanged();
  // Shown as used nowhere, but used: refused. Duplicate or extra keys: refused.
  assert.equal(service.deleteFile(db, manager, { fileId: 'f1', shownUses: [] }).reason, 'in-use');
  assert.equal(service.deleteFile(db, manager, { fileId: 'f1', shownUses: ['test-note:n1', 'test-note:n1'] }).reason, 'in-use');
  // No shownUses array at all, also for a file used nowhere.
  for (const payload of [{ fileId: 'f1' }, { fileId: 'f1', shownUses: 'test-note:n1' }, { fileId: 'f1', confirmed: true }]) {
    assert.equal(service.deleteFile(db, manager, payload).reason, 'in-use', JSON.stringify(payload));
  }
  addFile('f2', 'e1', 'b.pdf');
  assert.equal(service.deleteFile(db, manager, { fileId: 'f2' }).reason, 'in-use');
  assert.equal(service.deleteFile(db, manager, { fileId: 'f2', confirmed: true }).reason, 'in-use');
  unchanged();
  assert.deepEqual(service.deleteFile(db, manager, { fileId: 'f1', shownUses: ['test-note:n1'] }), { ok: true, deleted: true });
});

test('orphan rows: a record gone by id and an unknown kind point nowhere and are freed; a use in another assignment blocks the delete', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  registerTestKind(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  const manager = ctx('manager');
  service.add(db, manager, { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f1'] });
  db.prepare("DELETE FROM test_notes WHERE id = 'n1'").run();
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f1', 'retired-kind', 'z1')").run();
  // A row of assignment e2 naming e1's path (possible before this step: nothing checked the path).
  db.prepare("INSERT INTO audit_program_attachments (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) VALUES ('p2', 's9', 'b9', 'a.pdf', ?, 'x', 1, 'u-admin')").run(f.filePath);
  const expected = [
    { kind: 'ae-box', id: 'b9', module: 'Audit Execution', label: 'Another assignment', route: '', locked: true },
    { kind: 'test-note', id: 'n1', module: 'Evidence Vault', label: 'A record that no longer exists', route: '', locked: false },
    { kind: 'retired-kind', id: 'z1', module: 'Evidence Vault', label: 'A record that no longer exists', route: '', locked: false },
  ];
  assert.deepEqual(service.usageOf(db, ctx('staff'), { fileId: 'f1' }), { ok: true, uses: expected });
  assert.deepEqual(service.usage(db, ctx('staff'), { engagementId: 'e1' }).uses, { f1: expected });
  // e2's box name ("Elsewhere · Other box") is never shown to e1's people.
  assert.ok(!JSON.stringify(expected).includes('Elsewhere'));
  // The uses that point nowhere are removable from "Used in" by a Manager or above only; the other assignment's never.
  assert.deepEqual(service.usage(db, manager, { engagementId: 'e1' }).removable, { f1: ['retired-kind:z1', 'test-note:n1'] });
  assert.deepEqual(service.usage(db, ctx('staff'), { engagementId: 'e1' }).removable, {});
  // The use in another assignment blocks the delete, named with its reason.
  for (const who of ['manager', 'admin']) {
    const check = service.deleteCheck(db, ctx(who), { fileId: 'f1' });
    assert.equal(check.reason, 'locked-use', who);
    assert.equal(check.message, `${MESSAGES.lockedUse} Audit Execution · Another assignment: this record is in another assignment, so its files stay.`, who);
    assert.equal(service.deleteFile(db, ctx(who), { fileId: 'f1', shownUses: keysOf(expected) }).reason, 'locked-use', who);
  }
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
  // e2's box does not take e1's file off from its own side either.
  assert.equal(service.remove(db, manager, { place: box('b9'), fileId: 'f1' }).message, MESSAGES.strayLink);
  // "Remove from here" on the uses that point nowhere: Staff no, a Manager yes.
  assert.equal(service.remove(db, ctx('staff'), { place: { kind: 'retired-kind', id: 'z1' }, fileId: 'f1' }).reason, 'role');
  assert.deepEqual(service.remove(db, manager, { place: { kind: 'retired-kind', id: 'z1' }, fileId: 'f1' }), { ok: true, removed: true });
  assert.deepEqual(service.remove(db, manager, { place: { kind: 'test-note', id: 'n1' }, fileId: 'f1' }), { ok: true, removed: true });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 0);
  // With the other assignment's row gone, the file deletes; a use that points nowhere would not have stopped it.
  db.prepare("DELETE FROM audit_program_attachments WHERE box_id = 'b9'").run();
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f1', 'retired-kind', 'z2')").run();
  assert.deepEqual(service.deleteFile(db, manager, { fileId: 'f1', shownUses: ['retired-kind:z2'] }), { ok: true, deleted: true });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 0);
});

test('re-check of the final wave: a use whose record is there but does not resolve stays locked; only a record gone by id is freed', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  // A kind whose record is there (n1) but which no longer resolves it, as a later code change to a fixed list could do.
  t.after(registerPlaceKind({ kind: 'test-strict', module: 'Test notes', resolve: () => null,
    exists: (db2, id) => Boolean(db2.prepare('SELECT 1 FROM test_notes WHERE id = ?').get(id)) }));
  addFile('f1', 'e1', 'a.pdf');
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f1', 'test-strict', 'n1')").run();
  const use = service.usageOf(db, ctx('manager'), { fileId: 'f1' }).uses[0];
  assert.deepEqual(use, { kind: 'test-strict', id: 'n1', module: 'Evidence Vault', label: 'A record not shown in this assignment', route: '', locked: true });
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'f1' });
  assert.equal(check.message, `${MESSAGES.lockedUse} Evidence Vault · A record not shown in this assignment: ${MESSAGES.strayUse[0].toLowerCase()}${MESSAGES.strayUse.slice(1)}`);
  assert.equal(service.remove(db, ctx('manager'), { place: { kind: 'test-strict', id: 'n1' }, fileId: 'f1' }).reason, 'not-found');
  assert.deepEqual(service.usage(db, ctx('manager'), { engagementId: 'e1' }).removable, {});
  // Once the record is truly gone, the use points nowhere: freed.
  db.prepare("DELETE FROM test_notes WHERE id = 'n1'").run();
  assert.equal(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).ok, true);
});

test('re-check of the final wave: an adjustment entry whose assignment year changes stays locked; its file is not freed; changing it back restores it', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  addFile('f1', 'e1', 'accrual-working.pdf');
  service.add(db, ctx('staff'), { place: placeB('fs-adjustment', 'e1:1'), fileIds: ['f1'] });
  db.exec('UPDATE entity_periods SET locked = 1 WHERE id = 1');
  // Staff may change the assignment's financial year (Edit engagement): the entry no longer matches.
  db.exec("UPDATE engagements SET financial_year = '2027-28' WHERE id = 'e1'");
  const use = service.usageOf(db, ctx('manager'), { fileId: 'f1' }).uses[0];
  assert.deepEqual(use, { kind: 'fs-adjustment', id: 'e1:1', module: 'Financial Statement Review', label: 'Adjustment entry (year or client changed)', route: '', locked: true });
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'f1' });
  assert.equal(check.reason, 'locked-use');
  assert.match(check.message, /Financial Statement Review · Adjustment entry \(year or client changed\): this adjustment entry is no longer of this assignment's client or year/);
  assert.equal(service.remove(db, ctx('manager'), { place: placeB('fs-adjustment', 'e1:1'), fileId: 'f1' }).reason, 'locked');
  assert.deepEqual(service.usage(db, ctx('manager'), { engagementId: 'e1' }).removable, {});
  // The client changed instead: the same.
  db.exec("UPDATE engagements SET financial_year = '2024-25', client_id = 'c2' WHERE id = 'e1'");
  assert.equal(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).reason, 'locked-use');
  // Put back: the place is named again, and locked by the year's own lock.
  db.exec("UPDATE engagements SET client_id = 'c1' WHERE id = 'e1'");
  assert.equal(service.usageOf(db, ctx('manager'), { fileId: 'f1' }).uses[0].label, 'Adjustment entry AJE-001 · Trial Balance 2024-25_v1');
  assert.equal(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).message, `${MESSAGES.lockedUse} Financial Statement Review · Adjustment entry AJE-001 · Trial Balance 2024-25_v1: ${FS_YEAR_MESSAGE[0].toLowerCase()}${FS_YEAR_MESSAGE.slice(1)}`);
  // The entry itself deleted (its links go by trigger); a forged leftover link would point nowhere and not block.
  db.exec('UPDATE entity_periods SET locked = 0 WHERE id = 1');
  db.exec('DELETE FROM tb_aje WHERE id = 1');
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f1', 'fs-adjustment', 'e1:1')").run();
  assert.equal(service.usageOf(db, ctx('manager'), { fileId: 'f1' }).uses[0].locked, false);
  assert.deepEqual(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).ok, true);
});

test('usage of one assignment never names places or files of another', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('fx', 'e2', 'x.pdf');
  service.add(db, ctx('manager'), { place: { kind: 'ae-section', id: 's9' }, fileIds: ['fx'] });
  service.add(db, ctx('manager'), { place: box('b1'), fileIds: ['f1'] });
  assert.deepEqual(Object.keys(service.usage(db, ctx('manager'), { engagementId: 'e1' }).uses), ['f1']);
  assert.deepEqual(Object.keys(service.usage(db, ctx('manager'), { engagementId: 'e2' }).uses), ['fx']);
});

test('deleteFile: when the transaction fails and the bytes cannot be put back, a plain message; after success no parked copy stays', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  db.exec("CREATE TRIGGER test_block_delete BEFORE DELETE ON evidence_files BEGIN SELECT RAISE(ABORT, 'blocked for the test'); END;");
  const realRename = fs.renameSync;
  let calls = 0;
  fs.renameSync = (...args) => { calls += 1; if (calls === 2) throw new Error('disk gone'); return realRename(...args); };
  const logged = [];
  const quietService = createService({ resolveStoragePath: (b, p) => ({ resolved: f.full.replace(f.filePath.split('/').join(path.sep), p.split('/').join(path.sep)) }), log: (...args) => logged.push(args) });
  try {
    assert.deepEqual(quietService.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] }),
      { ok: false, reason: 'failed', message: 'The file could not be deleted and may be damaged. Restore it from a backup.' });
  } finally {
    fs.renameSync = realRename;
  }
  assert.equal(logged.length, 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1, 'the row stays (rolled back)');
  db.exec('DROP TRIGGER test_block_delete');

  const parkedName = fs.readdirSync(path.dirname(f.full))[0];
  realRename(path.join(path.dirname(f.full), parkedName), f.full);
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] }), { ok: true, deleted: true });
  assert.deepEqual(fs.readdirSync(path.dirname(f.full)), []);
});

test('deleteFile: the moved-aside bytes are removed only after the commit; a failing removal is logged and the delete stands', (t) => {
  const { db, addFile, ctx, count, resolveStoragePath } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  const logged = [];
  const service = createService({ resolveStoragePath, log: (...args) => logged.push(args) });
  const realUnlink = fs.unlinkSync;
  let rowGoneAtUnlink = null;
  fs.unlinkSync = () => {
    // The commit has happened: another reader already sees the row gone.
    rowGoneAtUnlink = count("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'f1'") === 0 && !db.isTransaction;
    throw new Error('busy');
  };
  try {
    assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] }), { ok: true, deleted: true });
  } finally {
    fs.unlinkSync = realUnlink;
  }
  assert.equal(rowGoneAtUnlink, true, 'unlinked after the commit');
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 0);
  assert.equal(logged.length, 1);
  const kept = logged[0][1].kept;
  assert.ok(kept.startsWith(f.full) && fs.existsSync(kept), 'the moved-aside copy is named in the log');
});

test('deleteFile: a failing commit keeps the row and the links and puts the bytes back', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('manager'), { place: box('b1'), fileIds: ['f1'] });
  // A deferred foreign key is checked only at commit: deleting the row makes the commit itself fail.
  db.exec(`CREATE TABLE test_commit_guard (file_id TEXT REFERENCES evidence_files(id) DEFERRABLE INITIALLY DEFERRED);
    INSERT INTO test_commit_guard VALUES ('f1');`);
  const shown = keysOf(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).uses);
  assert.throws(() => service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: shown }), /FOREIGN KEY/);
  assert.equal(db.isTransaction, false, 'no transaction left open');
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM audit_program_attachments'), 1);
  assert.deepEqual(fs.readdirSync(path.dirname(f.full)), [path.basename(f.full)], 'bytes back in place, no moved-aside copy');
});

test('file-delete (bytes only, main.cjs): refused while the file is linked in any storage', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  registerTestKind(t);
  const files = ['f1', 'f2', 'f3', 'f4'].map((id) => addFile(id, 'e1', `${id}.pdf`));
  service.add(db, ctx('manager'), { place: box('b1'), fileIds: ['f1'] });
  service.add(db, ctx('manager'), { place: clause('r1'), fileIds: ['f2'] });
  service.add(db, ctx('manager'), { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f3'] });
  for (const file of files.slice(0, 3)) assert.equal(links.fileDeleteRefusal(db, 'evidence', file.filePath), MESSAGES.inUseHere, file.id);
  assert.equal(links.fileDeleteRefusal(db, 'evidence', files[3].filePath), null);
  assert.equal(links.fileDeleteRefusal(db, 'other', files[0].filePath), null);
});

test('query channel, tax links: insert, upsert and update are refused on a locked clause, a clause of another tax audit, or a file of another assignment', (t) => {
  const { db, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('fx', 'e2', 'x.pdf');
  db.exec(`INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('ta2', 'e2', '${FORM3CD}');
    INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version) VALUES ('r9', 'ta2', 'clause_21a', '21(a)', 'Other', '${FORM3CD}');`);
  const partner = ctx('partner');
  // The door's answer, or main.cjs's own access refusal for a row this user may not write.
  const refusal = (action, data, extra = {}) => queryChannelRefusal(db, partner, { table: 'tax_audit_clause_evidence', action, data, ...extra })
    || ([data].flat().every((row) => action !== 'insert' || authorization.rowIsAuthorized(db, partner, 'tax_audit_clause_evidence', row)) ? null : 'access');
  const link = (over) => ({ tax_audit_id: 'ta1', clause_response_id: 'r1', clause_key: 'clause_21a', evidence_file_id: 'f1', ...over });
  assert.equal(refusal('insert', link()), null);
  assert.equal(refusal('insert', link({ clause_response_id: 'r2', clause_key: 'clause_31' })), MESSAGES.clauseLocked);
  assert.equal(refusal('insert', link({ clause_response_id: 'r3', clause_key: 'clause_44' })), MESSAGES.clauseLocked);
  assert.equal(refusal('insert', link({ clause_response_id: 'r9' })), MESSAGES.wrongClause);
  assert.equal(refusal('insert', link({ clause_key: 'clause_44' })), MESSAGES.wrongClause);
  assert.equal(refusal('insert', link({ evidence_file_id: 'fx' })), 'access');
  assert.equal(refusal('insert', link({ tax_audit_id: 'ta2', clause_response_id: 'r9' })), 'access');
  assert.equal(refusal('upsert', link({ clause_response_id: 'r2', clause_key: 'clause_31' }), { onConflict: 'clause_response_id,evidence_file_id' }), MESSAGES.clauseLocked);
  assert.equal(refusal('upsert', link(), { onConflict: 'clause_response_id,evidence_file_id' }), null);

  db.prepare("INSERT INTO tax_audit_clause_evidence (id, tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES ('l1', 'ta1', 'r1', 'clause_21a', 'f1'), ('l2', 'ta1', 'r2', 'clause_31', 'f1')").run();
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  assert.equal(refusal('update', { workpaper_ref: 'WP-1' }, where('l1')), null);
  assert.equal(refusal('update', { clause_response_id: 'r2', clause_key: 'clause_31' }, where('l1')), MESSAGES.clauseLocked, 'onto a locked clause');
  assert.equal(refusal('update', { clause_response_id: 'r1', clause_key: 'clause_21a' }, where('l2')), MESSAGES.clauseLocked, 'off a locked clause');
  assert.equal(refusal('update', { workpaper_ref: 'WP-2' }, where('l2')), MESSAGES.clauseLocked, 'any change on a locked clause');
  // The access rule alone checks only the tax audit and the file; the door also checks the clause belongs to that tax audit.
  assert.equal(refusal('update', { clause_response_id: 'r9' }, where('l1')), MESSAGES.wrongClause);
});

test('query channel: nothing about a row of another assignment is told before main.cjs refuses access', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('fx', 'e2', 'x.pdf');
  service.add(db, ctx('manager'), { place: { kind: 'ae-section', id: 's9' }, fileIds: ['fx'] });
  db.prepare("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b9'").run();
  const staff = ctx('staff'); // assigned to e1 only
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const attachment = db.prepare("SELECT id FROM audit_program_attachments WHERE section_id = 's9'").get().id;
  // A Vault row is never deleted here; the words are the same for every row, so they tell nothing.
  assert.equal(queryChannelRefusal(db, staff, { table: 'evidence_files', action: 'delete', ...where('fx') }), MESSAGES.deleteInVault);
  assert.equal(queryChannelRefusal(db, staff, { table: 'audit_program_attachments', action: 'delete', ...where(attachment) }), null);
  assert.equal(queryChannelRefusal(db, staff, { table: 'audit_program_attachments', action: 'insert',
    data: { audit_program_id: 'p2', section_id: 's9', box_id: 'b9', file_name: 'x', file_path: 'e2/u-staff/1700000000000-x.pdf', file_type: 'x', file_size: 1, uploaded_by: 'u-staff' } }), null);
  // The same requests by someone with access get the door's answer.
  assert.equal(queryChannelRefusal(db, ctx('manager'), { table: 'audit_program_attachments', action: 'insert',
    data: { audit_program_id: 'p2', section_id: 's9', box_id: 'b9', file_name: 'x', file_path: 'e2/u-staff/1700000000000-x.pdf', file_type: 'x', file_size: 1, uploaded_by: 'u-staff' } }), MESSAGES.boxLocked);
});

test('addedBy never names the hidden support account, except to itself', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  db.exec("INSERT INTO profiles (user_id, full_name, email, is_hidden) VALUES ('u-support', 'Support person', 'support@example.test', 1); INSERT INTO user_roles (user_id, role) VALUES ('u-support', 'admin');");
  addFile('f1', 'e1', 'a.pdf');
  assert.deepEqual(service.add(db, ctx('support'), { place: box('b1'), fileIds: ['f1'] }).added, ['f1']);
  assert.equal(service.list(db, ctx('staff'), { place: box('b1') }).links[0].addedBy, null);
  assert.equal(service.list(db, ctx('support'), { place: box('b1') }).links[0].addedBy, 'Support person');
});

// ---------------------------------------------------------------------------
// Step 1: opening a file (the eye button and every chip), usage in one pass
// ---------------------------------------------------------------------------

/**
 * A service whose system "open" is a stub that records the paths it was given; viewing copies go to `tempDir`
 * (default: "open-copies" in the fixture folder). `platform` stands in for process.platform (the mark of the web).
 */
function openingService(resolveStoragePath, answer = '', { tempDir = null, platform = process.platform } = {}) {
  const opened = [];
  const logged = [];
  const copies = tempDir || path.join(path.dirname(resolveStoragePath('evidence', 'x/y').storageRoot), '..', 'open-copies');
  const service = createService({
    resolveStoragePath,
    log: (...args) => logged.push(args),
    openPath: async (fullPath) => { opened.push(fullPath); return typeof answer === 'function' ? answer(fullPath) : answer; },
    tempDir: copies,
    platform,
  });
  return { service, opened, logged, tempDir: path.resolve(copies) };
}

test('openFile: safe types open in the system application, from a copy in the open-copies folder, never the Vault file', async (t) => {
  const { db, dir, addFile, ctx, resolveStoragePath } = fixture(t);
  const { service, opened, tempDir } = openingService(resolveStoragePath);
  const root = path.resolve(dir, 'files', 'evidence') + path.sep;
  const names = ['a.pdf', 'b.PNG', 'c.jpeg', 'd.docx', 'e.xls', 'f.pptx', 'g.txt', 'h.csv'];
  names.forEach((name, i) => addFile(`f${i}`, 'e1', name));
  for (let i = 0; i < names.length; i += 1) {
    assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: `f${i}` }), { ok: true, opened: true }, names[i]);
  }
  assert.equal(opened.length, names.length);
  for (const full of opened) {
    assert.ok(!full.startsWith(root), `never the Vault file: ${full}`);
    assert.ok(full.startsWith(tempDir + path.sep), full);
  }
  // The viewer shows the Vault name (no time stamp); one sub-folder per open, so equal names never collide.
  assert.equal(path.basename(opened[0]), 'a.pdf');
  assert.equal(new Set(opened.map((full) => path.dirname(full))).size, names.length);
});

test('openFile: executables, scripts, shortcuts, macro documents and unknown types are not opened (the screen downloads them)', async (t) => {
  const { db, addFile, ctx, resolveStoragePath } = fixture(t);
  const { service, opened } = openingService(resolveStoragePath);
  const names = ['tool.exe', 'run.bat', 'run.cmd', 'script.ps1', 'script.js', 'page.vbs', 'link.lnk', 'site.url', 'macro.docm', 'macro.xlsm',
    'help.chm', 'app.msi', 'page.html', 'noextension', 'archive.zip', 'pdf.exe', 'a.pdf.exe', 'mail.msg', 'mail.eml'];
  names.forEach((name, i) => addFile(`x${i}`, 'e1', name));
  for (let i = 0; i < names.length; i += 1) {
    assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: `x${i}` }),
      { ok: false, reason: 'not-openable', message: MESSAGES.notOpenable }, names[i]);
  }
  assert.deepEqual(opened, []);
  for (const ext of ['.exe', '.bat', '.lnk', '.js', '.docm']) assert.ok(!links.OPENABLE_EXTENSIONS.has(ext), ext);
});

test('openFile: a missing row or missing bytes say the file is gone; another assignment is refused; a path outside the root never opens', async (t) => {
  const { db, addFile, ctx, resolveStoragePath } = fixture(t);
  const { service, opened } = openingService(resolveStoragePath);
  addFile('f1', 'e1', 'gone.pdf', { bytes: false });
  addFile('fx', 'e2', 'other.pdf');
  const gone = { ok: false, reason: 'not-found', message: MESSAGES.fileGone };
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'f1' }), gone, 'bytes gone');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'nope' }), gone, 'row gone');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: '' }), gone, 'no id');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'fx' }), { ok: false, reason: 'no-access', message: MESSAGES.noPermission });
  // Rows whose stored path is not a valid Vault path (outside the root, another assignment's folder) are never opened.
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, file_size, uploaded_by) VALUES ('fup', 'e1', 'up.pdf', 'e1/../../outside.pdf', 'Other', 1, 'u-staff')").run();
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, file_size, uploaded_by) VALUES ('fe2', 'e1', 'x.pdf', 'e2/u-staff/1700000000000-other.pdf', 'Other', 1, 'u-staff')").run();
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'fup' }), gone);
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'fe2' }), gone);
  // Names the path rule refuses (trailing dot or space, an alternate data stream) are never opened either.
  const bad = ['e1/u-staff/1-a.pdf.', 'e1/u-staff/1-a.pdf ', 'e1/u-staff/1-a.exe:x.pdf'];
  bad.forEach((filePath, i) => db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, file_size, uploaded_by) VALUES (?, 'e1', 'a.pdf', ?, 'Other', 1, 'u-staff')").run(`fbad${i}`, filePath));
  for (let i = 0; i < bad.length; i += 1) assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: `fbad${i}` }), gone, bad[i]);
  assert.deepEqual(opened, []);
});

test('openFile: a failing system open gives plain words and is logged; without the system call nothing opens', async (t) => {
  const { db, addFile, ctx, resolveStoragePath } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  const failing = openingService(resolveStoragePath, 'No application is associated with C:\\secret\\a.pdf');
  assert.deepEqual(await failing.service.openFile(db, ctx('staff'), { fileId: 'f1' }), { ok: false, reason: 'open-failed', message: MESSAGES.openFailed });
  assert.equal(failing.logged.length, 1);
  const throwing = openingService(resolveStoragePath, () => { throw new Error('shell gone'); });
  assert.equal((await throwing.service.openFile(db, ctx('staff'), { fileId: 'f1' })).reason, 'open-failed');
  const without = createService({ resolveStoragePath });
  assert.equal((await without.openFile(db, ctx('staff'), { fileId: 'f1' })).reason, 'not-openable');
});

test('openFile through IPC: the open-file channel opens a copy of the checked file, never a path from the screen', async (t) => {
  const { db, dir, addFile, resolveStoragePath } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  const handlers = new Map();
  const opened = [];
  const tempDir = path.join(dir, 'open-copies');
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, {
    getDb: () => db,
    getContext: (database) => getAuthorizationContext(database, 'u-staff'),
    resolveStoragePath,
    openPath: async (full) => { opened.push(full); return ''; },
    tempDir,
    log: () => {},
  });
  assert.deepEqual(await handlers.get('evidence-links:open-file')({}, { fileId: 'f1', path: 'C:/Windows/notepad.exe' }), { ok: true, opened: true });
  assert.equal(opened.length, 1);
  assert.notEqual(opened[0], f.full);
  assert.ok(opened[0].startsWith(path.resolve(tempDir) + path.sep));
  assert.equal(fs.readFileSync(opened[0], 'utf8'), fs.readFileSync(f.full, 'utf8'));
});

test('usage (one query per storage) gives the same lists as usageOf for every file', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  registerTestKind(t);
  for (const id of ['f1', 'f2', 'f3', 'f4']) addFile(id, 'e1', `${id}.pdf`);
  const manager = ctx('manager');
  service.add(db, manager, { place: box('b1'), fileIds: ['f1', 'f2'] });
  service.add(db, manager, { place: { kind: 'ae-section', id: 's1' }, fileIds: ['f1'] });
  service.add(db, manager, { place: clause('r1'), fileIds: ['f1', 'f3'] });
  service.add(db, manager, { place: { kind: 'test-note', id: 'n1' }, fileIds: ['f2', 'f3'] });
  // Orphans too: a deleted place, a kind no longer registered, an attachment of another assignment naming f4's path.
  service.add(db, manager, { place: { kind: 'test-note', id: 'n2' }, fileIds: ['f4'] });
  db.prepare("DELETE FROM test_notes WHERE id = 'n2'").run();
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f4', 'retired-kind', 'z1')").run();
  db.prepare("INSERT INTO audit_program_attachments (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) VALUES ('p2', 's9', 'b9', 'f4.pdf', ?, 'x', 1, 'u-admin')")
    .run(db.prepare("SELECT file_path FROM evidence_files WHERE id = 'f4'").get().file_path);
  const all = service.usage(db, ctx('staff'), { engagementId: 'e1' }).uses;
  assert.deepEqual(Object.keys(all).sort(), ['f1', 'f2', 'f3', 'f4']);
  for (const id of ['f1', 'f2', 'f3', 'f4']) assert.deepEqual(all[id], service.usageOf(db, ctx('staff'), { fileId: id }).uses, id);
  assert.equal(all.f1.length, 3);
  assert.equal(all.f4.length, 2, "the deleted note is not a use; the retired kind and the other assignment's attachment are");
});

// ---------------------------------------------------------------------------
// Step 1, fix round 1: viewing copies, the seal rule, the activity log, upload limits, interrupted deletes
// ---------------------------------------------------------------------------

const isReadOnly = (file) => {
  try { fs.accessSync(file, fs.constants.W_OK); return false; } catch { return true; }
};

test('openFile: the copy is read-only and marked as from the internet; writing to it never changes the Vault file', { skip: process.platform !== 'win32' && 'the mark of the web is a Windows stream' }, async (t) => {
  const { db, addFile, ctx, resolveStoragePath } = fixture(t);
  const { service, opened } = openingService(resolveStoragePath);
  const f = addFile('f1', 'e1', 'Ledger March.docx');
  const before = fs.readFileSync(f.full, 'utf8');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'f1' }), { ok: true, opened: true });
  const copy = opened[0];
  assert.equal(path.basename(copy), 'Ledger March.docx');
  assert.ok(isReadOnly(copy), 'the copy is read-only');
  assert.match(fs.readFileSync(`${copy}:Zone.Identifier`, 'utf8'), /\[ZoneTransfer\]\r\nZoneId=3/);
  assert.throws(() => fs.writeFileSync(copy, 'edited'), /EPERM|EACCES/);
  assert.equal(fs.readFileSync(f.full, 'utf8'), before, 'the Vault bytes are unchanged');
  assert.ok(!isReadOnly(f.full), 'the Vault file itself is left as it was');
});

test('openFile: where the mark cannot be written, Office types and CSV are downloaded instead; a PDF still opens', async (t) => {
  const { db, addFile, ctx, resolveStoragePath } = fixture(t);
  const { service, opened, tempDir } = openingService(resolveStoragePath, '', { platform: 'linux' });
  ['a.doc', 'b.xlsx', 'c.ppt', 'd.csv'].forEach((name, i) => addFile(`o${i}`, 'e1', name));
  addFile('p1', 'e1', 'e.pdf');
  for (let i = 0; i < 4; i += 1) {
    assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: `o${i}` }), { ok: false, reason: 'not-openable', message: MESSAGES.notOpenable });
  }
  assert.deepEqual(opened, []);
  assert.deepEqual(fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [], [], 'nothing left behind for a refused open');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'p1' }), { ok: true, opened: true });
  assert.ok(isReadOnly(opened[0]));
});

test('open copies: old ones are swept when a new one is made; the folder is emptied at start and at quit', async (t) => {
  const { db, dir, addFile, ctx, resolveStoragePath } = fixture(t);
  const tempDir = path.join(dir, 'open-copies');
  const { service, opened } = openingService(resolveStoragePath, '', { tempDir });
  addFile('f1', 'e1', 'a.pdf');
  const old = path.join(tempDir, 'old-open');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'x.pdf'), 'old');
  fs.chmodSync(path.join(old, 'x.pdf'), 0o444);
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(old, twoHoursAgo, twoHoursAgo);
  const recent = path.join(tempDir, 'recent-open');
  fs.mkdirSync(recent);
  await service.openFile(db, ctx('staff'), { fileId: 'f1' });
  assert.ok(!fs.existsSync(old), 'an old copy is swept, read-only or not');
  assert.ok(fs.existsSync(recent), 'a recent copy (maybe still open) stays');
  assert.ok(fs.existsSync(opened[0]));

  // register empties the folder at once and again on the app's will-quit.
  const quitHandlers = [];
  register({ handle: () => {} }, { getDb: () => db, getContext: () => ctx('staff'), resolveStoragePath, tempDir, log: () => {},
    app: { on: (name, fn) => { if (name === 'will-quit') quitHandlers.push(fn); } } });
  assert.deepEqual(fs.readdirSync(tempDir), []);
  fs.mkdirSync(path.join(tempDir, 'later'));
  assert.equal(quitHandlers.length, 1);
  quitHandlers[0]();
  assert.deepEqual(fs.readdirSync(tempDir), []);
});

test('seal rule: without #167 the local rule refuses a locked or approved file; with #167 its helper decides', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('fl', 'e1', 'locked.pdf', { extra: { locked: 1 } });
  addFile('fa', 'e1', 'approved.pdf', { extra: { approval_stage: 'approved' } });
  addFile('fr', 'e1', 'reviewed.pdf', { extra: { approval_stage: 'reviewed' } });
  const manager = ctx('manager');
  const original = authorization.isSealedEvidence;
  delete authorization.isSealedEvidence;
  try {
    for (const id of ['fl', 'fa']) {
      assert.deepEqual(service.deleteCheck(db, manager, { fileId: id }), { ok: false, reason: 'sealed', message: MESSAGES.sealed }, id);
      assert.equal(service.deleteFile(db, manager, { fileId: id, shownUses: [] }).reason, 'sealed', id);
      const filePath = db.prepare('SELECT file_path FROM evidence_files WHERE id = ?').get(id).file_path;
      assert.equal(links.fileDeleteRefusal(db, 'evidence', filePath), MESSAGES.sealed, `file-delete ${id}`);
    }
    assert.deepEqual(service.deleteCheck(db, manager, { fileId: 'fr' }), { ok: true, uses: [] });
    // With the helper (PR #167), it decides: here it says nothing is sealed, so the locked file may go.
    authorization.isSealedEvidence = () => false;
    assert.deepEqual(service.deleteCheck(db, manager, { fileId: 'fl' }), { ok: true, uses: [] });
    authorization.isSealedEvidence = (row) => row.id === 'fr';
    assert.equal(service.deleteCheck(db, manager, { fileId: 'fr' }).reason, 'sealed');
  } finally {
    if (original) authorization.isSealedEvidence = original;
    else delete authorization.isSealedEvidence;
  }
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 3);
});

test('a Vault delete writes one "Deleted" activity log row with the delete; a refused or failed delete writes none', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'ledger.pdf');
  addFile('f2', 'e1', 'other.pdf');
  const logs = () => db.prepare('SELECT user_id, user_name, action, entity, entity_id, engagement_id, details FROM activity_logs ORDER BY created_at').all();
  assert.equal(service.deleteFile(db, ctx('staff'), { fileId: 'f1', shownUses: [] }).reason, 'role');
  assert.deepEqual(logs(), []);
  db.exec("CREATE TRIGGER test_block_delete BEFORE DELETE ON evidence_files WHEN OLD.id = 'f2' BEGIN SELECT RAISE(ABORT, 'blocked for the test'); END;");
  assert.throws(() => service.deleteFile(db, ctx('manager'), { fileId: 'f2', shownUses: [] }), /blocked/);
  assert.deepEqual(logs(), []);
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: [] }), { ok: true, deleted: true });
  assert.deepEqual(logs().map((row) => ({ ...row })), [{
    user_id: 'u-manager', user_name: 'Invented manager', action: 'Deleted', entity: 'Evidence', entity_id: 'f1', engagement_id: 'e1', details: 'Deleted file: ledger.pdf',
  }]);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files'), 1);
});

test('query channel: a new Vault row over 50 MB or of a type not allowed is refused; updates are untouched', (t) => {
  const { db, ctx } = fixture(t);
  const partner = ctx('partner');
  const row = (name, size = 1000) => ({ id: `n-${name}`, engagement_id: 'e1', name, file_path: `e1/u-partner/1-${name}`, file_type: 'document', file_size: size, uploaded_by: 'u-partner' });
  const refusal = (action, data, extra = {}) => queryChannelRefusal(db, partner, { table: 'evidence_files', action, data, ...extra });
  assert.equal(refusal('insert', row('a.pdf', 50 * 1024 * 1024)), null);
  assert.equal(refusal('insert', row('a.pdf', 50 * 1024 * 1024 + 1)), MESSAGES.tooLarge);
  assert.equal(refusal('upsert', row('a.pdf', 51 * 1024 * 1024)), MESSAGES.tooLarge);
  for (const name of ['x.exe', 'x.pdf.js', 'x.html', 'x.svg', 'x.lnk', 'noextension']) assert.equal(refusal('insert', row(name)), MESSAGES.typeRefused, name);
  for (const name of ['x.msg', 'x.EML', 'x.zip', 'x.xlsm', 'x.pptx', 'x.csv']) assert.equal(refusal('insert', row(name)), null, name);
  assert.equal(refusal('insert', [row('a.pdf'), row('b.exe')]), MESSAGES.typeRefused, 'every row of a batch');
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, file_type, file_size, uploaded_by) VALUES ('old', 'e1', 'old.bin', 'e1/u-partner/1-old.bin', 'other', 99999999999, 'u-partner')").run();
  assert.equal(refusal('update', { name: 'Renamed.bin' }, { whereSql: ' WHERE "id" = ?', params: ['old'] }), null); // T-143: a name keeps its ending
});

test('the main process and the screens allow exactly the same upload types', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'evidenceLinks.ts'), 'utf8');
  const block = /export const ALLOWED_UPLOAD_EXTENSIONS = \[([\s\S]*?)\] as const;/.exec(source);
  assert.ok(block, 'the renderer list was found');
  const screen = [...block[1].matchAll(/'(\.[a-z0-9]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(screen, [...links.UPLOAD_EXTENSIONS].sort());
  assert.equal(links.MAX_UPLOAD_BYTES, 50 * 1024 * 1024);
  for (const ext of links.OPENABLE_EXTENSIONS) assert.ok(links.UPLOAD_EXTENSIONS.has(ext), `${ext} can be uploaded`);
  for (const ext of ['.msg', '.eml', '.zip', '.xlsm']) assert.ok(!links.OPENABLE_EXTENSIONS.has(ext), `${ext} is download only`);
});

test('interrupted deletes: moved-aside bytes are put back when the row still exists, removed when it does not', (t) => {
  const { db, dir, addFile, resolveStoragePath } = fixture(t);
  const kept = addFile('f1', 'e1', 'kept.pdf');
  const gone = addFile('f2', 'e1', 'gone.pdf');
  fs.renameSync(kept.full, `${kept.full}.deleting-123-1700000000000`);
  fs.renameSync(gone.full, `${gone.full}.deleting-123-1700000000001`);
  db.prepare("DELETE FROM evidence_files WHERE id = 'f2'").run();
  const root = path.join(dir, 'files', 'evidence');
  assert.deepEqual(links.recoverParkedDeletes(db, root), { restored: [kept.filePath], removed: [gone.filePath] });
  assert.equal(fs.readFileSync(kept.full, 'utf8'), 'invented bytes');
  assert.deepEqual(fs.readdirSync(path.dirname(kept.full)).sort(), [path.basename(kept.full)]);
  // The service does it once, at its first call.
  fs.renameSync(kept.full, `${kept.full}.deleting-9-1`);
  const handlers = new Map();
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, {
    getDb: () => db, getContext: (database) => getAuthorizationContext(database, 'u-staff'), log: () => {},
    resolveStoragePath,
  });
  return handlers.get('evidence-links:usage')({}, { engagementId: 'e1' }).then(() => {
    assert.ok(fs.existsSync(kept.full));
  });
});

test('other windows hear of a successful add, remove or delete, and of nothing else (fix round 2)', async (t) => {
  const { db, addFile, resolveStoragePath } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  const windowOf = (name) => { const sent = []; return { name, sent, isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (channel, change) => sent.push([channel, change]) } }; };
  const here = windowOf('here');
  const there = windowOf('there');
  const closed = { ...windowOf('closed'), isDestroyed: () => true };
  const handlers = new Map();
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, {
    getDb: () => db, getContext: (database) => getAuthorizationContext(database, 'u-manager'), resolveStoragePath, log: () => {},
    getWindows: () => [here, there, closed],
  });
  const call = (channel, payload) => handlers.get(channel)({ sender: here.webContents }, payload);
  await call('evidence-links:add', { place: box('b1'), fileIds: ['f1'] });
  await call('evidence-links:add', { place: box('b1'), fileIds: ['f1'] }); // already there: nothing changed
  await call('evidence-links:list', { place: box('b1') });
  await call('evidence-links:remove', { place: box('b1'), fileId: 'f1' });
  await call('evidence-links:delete-file', { fileId: 'f2', shownUses: [] });
  assert.deepEqual(there.sent, [
    [links.CHANGED_CHANNEL, { links: true, files: false }],
    [links.CHANGED_CHANNEL, { links: true, files: false }],
    [links.CHANGED_CHANNEL, { links: true, files: true }],
  ]);
  assert.deepEqual(here.sent, [], 'the window that made the change has told itself');
  assert.deepEqual(closed.sent, []);
  assert.equal(links.changeOf('add', { ok: false, reason: 'locked' }), null);
  assert.equal(links.broadcastChange(null, null, { links: true }), 0);
});

// ---------------------------------------------------------------------------
// Step 1, fix round 3: no Vault delete through the general channel; viewing copies really removed; uploads heard
// ---------------------------------------------------------------------------

test('query channel: no one deletes a Vault row through it, approved or not, linked or not; the Vault delete still works', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('fa', 'e1', 'approved.pdf', { extra: { approval_stage: 'approved', locked: 1 } });
  addFile('fd', 'e1', 'draft.pdf');
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  for (const role of ['manager', 'partner', 'admin', 'staff']) {
    for (const id of ['fa', 'fd']) {
      assert.equal(queryChannelRefusal(db, ctx(role), { table: 'evidence_files', action: 'delete', ...where(id) }), MESSAGES.deleteInVault, `${role} ${id}`);
    }
    assert.equal(queryChannelRefusal(db, ctx(role), { table: 'evidence_files', action: 'delete', whereSql: '', params: [] }), MESSAGES.deleteInVault, `${role} all`);
  }
  assert.equal(MESSAGES.deleteInVault, 'Delete this file from the Evidence Vault.');
  // Reads, uploads and ordinary updates are not this door's business (approval and unlock are #167's evidenceWrite).
  assert.equal(queryChannelRefusal(db, ctx('manager'), { table: 'evidence_files', action: 'select' }), null);
  assert.equal(queryChannelRefusal(db, ctx('manager'), { table: 'evidence_files', action: 'update', data: { workpaper_ref: 'A.1' }, ...where('fd') }), null);
  // The one way: the service, with its own rules (an approved file is sealed, a draft one goes, with its log row).
  assert.equal(service.deleteFile(db, ctx('manager'), { fileId: 'fa', shownUses: [] }).reason, 'sealed');
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'fd', shownUses: [] }), { ok: true, deleted: true });
  assert.equal(count("SELECT COUNT(*) AS n FROM activity_logs WHERE action = 'Deleted'"), 1);
});

test('viewing copies: read-only copies really are removed, at start, at quit and by the sweep; a failure is logged', async (t) => {
  const { dir } = fixture(t);
  const tempDir = path.join(dir, 'open-copies');
  const make = (name) => {
    const sub = path.join(tempDir, name);
    fs.mkdirSync(sub, { recursive: true });
    const file = path.join(sub, 'Ledger.docx');
    fs.writeFileSync(file, 'copy');
    if (process.platform === 'win32') fs.writeFileSync(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    fs.chmodSync(file, 0o444);
    assert.ok(isReadOnly(file));
    return sub;
  };
  make('a');
  make('b');
  const logged = [];
  assert.deepEqual(links.clearOpenCopies(tempDir, { log: (...args) => logged.push(args) }), []);
  assert.deepEqual(fs.readdirSync(tempDir), [], 'every read-only copy and its folder is gone');
  assert.deepEqual(logged, []);
  // A folder that cannot be removed is logged, not swallowed, and named in the answer.
  make('c');
  const realRm = fs.rmSync;
  fs.rmSync = () => { const error = new Error('busy'); error.code = 'EBUSY'; throw error; };
  try {
    assert.deepEqual(links.clearOpenCopies(tempDir, { log: (...args) => logged.push(args) }), ['c']);
  } finally {
    fs.rmSync = realRm;
  }
  assert.equal(logged.length, 1);
  assert.match(String(logged[0][0]), /could not be removed/);
  assert.equal(logged[0][1], 'EBUSY');
  // Start and quit (register) remove it once it is free.
  const quit = [];
  register({ handle: () => {} }, { getDb: () => null, getContext: () => null, resolveStoragePath: () => ({}), tempDir, log: () => {},
    app: { on: (name, fn) => quit.push(fn) } });
  assert.deepEqual(fs.readdirSync(tempDir), []);
  make('d');
  quit[0]();
  assert.deepEqual(fs.readdirSync(tempDir), []);
});

test('openFile: a copy that cannot be made read-only is removed, and the file is downloaded instead', async (t) => {
  const { db, addFile, ctx, resolveStoragePath, dir } = fixture(t);
  const tempDir = path.join(dir, 'open-copies');
  const opened = [];
  const service = links.createService({ resolveStoragePath, log: () => {}, tempDir, openPath: async (p) => { opened.push(p); return ''; },
    makeReadOnly: () => { throw new Error('EPERM'); } });
  addFile('f1', 'e1', 'a.pdf');
  assert.deepEqual(await service.openFile(db, ctx('staff'), { fileId: 'f1' }), { ok: false, reason: 'not-openable', message: MESSAGES.notOpenable });
  assert.deepEqual(opened, []);
  assert.deepEqual(fs.readdirSync(tempDir), [], 'no writable copy is left behind');
});

test('an upload in one window is heard in the others, with no assignment data', async (t) => {
  const { db, resolveStoragePath } = fixture(t);
  const sent = [];
  const other = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...args) => sent.push(args) } };
  const handlers = new Map();
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, {
    getDb: () => db, getContext: (database) => getAuthorizationContext(database, 'u-staff'), resolveStoragePath, log: () => {},
    getWindows: () => [other],
  });
  assert.deepEqual(await handlers.get('evidence-links:files-added')({ sender: {} }, {}), { ok: true, announced: true });
  assert.deepEqual(sent, [[links.CHANGED_CHANNEL, { links: false, files: true }]]);
  // Signed out: refused, and nothing is sent.
  const signedOut = new Map();
  register({ handle: (channel, fn) => signedOut.set(channel, fn) }, {
    getDb: () => db, getContext: () => { throw new Error('Authentication required.'); }, resolveStoragePath, log: () => {}, getWindows: () => [other],
  });
  assert.equal((await signedOut.get('evidence-links:files-added')({ sender: {} }, {})).reason, 'no-access');
  assert.equal(sent.length, 1);
});

test('query channel (fix round 4, I-7): only a Manager or above un-seals a Vault file; no one moves a sealed one', (t) => {
  const { db, addFile, ctx } = fixture(t);
  const sealed = authorization.SEALED_EVIDENCE_MESSAGE || MESSAGES.sealedChange;
  addFile('fl', 'e1', 'locked.pdf', { extra: { locked: 1, approval_stage: 'approved' } });
  addFile('fk', 'e1', 'only-locked.pdf', { extra: { locked: 1 } });
  addFile('fd', 'e1', 'draft.pdf');
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const door = (role, action, data, id) => queryChannelRefusal(db, ctx(role), { table: 'evidence_files', action, data, ...(action === 'update' ? where(id) : {}) });
  const row = (id) => db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(id);
  // The screen's own unlock (useEvidenceFiles.unlockFile): Staff refused, by update and by upsert; Manager and above allowed.
  const unlock = { locked: 0, approval_stage: 'reviewed', unlock_reason: 'Invented correction' };
  assert.equal(door('staff', 'update', unlock, 'fl'), sealed);
  assert.equal(door('staff', 'upsert', { ...row('fl'), ...unlock }), sealed);
  assert.equal(door('staff', 'update', { locked: 0 }, 'fk'), sealed);
  // Staff moving an approved file's stage back (Mark prepared on it) is un-sealing too.
  assert.equal(door('staff', 'update', { approval_stage: 'prepared', locked: 0 }, 'fl'), sealed);
  for (const role of ['manager', 'partner', 'admin']) {
    assert.equal(door(role, 'update', unlock, 'fl'), null, role);
    assert.equal(door(role, 'upsert', { ...row('fl'), ...unlock }), null, role);
  }
  // Still sealed afterwards: not this door's business (the name, a working paper reference).
  assert.equal(door('staff', 'update', { workpaper_ref: 'A.1.1' }, 'fl'), null);
  assert.equal(door('staff', 'update', { name: 'Renamed.pdf' }, 'fl'), null);
  // A sealed file never moves to another assignment or path here, whoever asks (Staff cannot see e2: main.cjs refuses that first).
  for (const role of ['manager', 'partner', 'admin']) {
    assert.equal(door(role, 'update', { engagement_id: 'e2' }, 'fl'), sealed, role);
    assert.equal(door(role, 'upsert', { ...row('fl'), file_path: 'e1/u-staff/1-other.pdf' }), sealed, role);
  }
  for (const role of ['staff']) {
    assert.equal(door(role, 'update', { engagement_id: 'e2' }, 'fl'), null, `${role}: left to main.cjs's access refusal`);
    assert.equal(door(role, 'upsert', { ...row('fl'), file_path: 'e1/u-staff/1-other.pdf' }), sealed, role);
  }
  // An unsealed file: Staff's ordinary edits and the screen's steps are as before (the screen limits review and approval).
  assert.equal(door('staff', 'update', { approval_stage: 'prepared' }, 'fd'), null);
  assert.equal(door('staff', 'update', { workpaper_ref: 'B.2' }, 'fd'), null);
  assert.equal(door('staff', 'update', { approval_stage: 'approved', locked: 1 }, 'fd'), null, 'sealing is ruled by the screen and #167, not here');
  assert.equal(door('manager', 'update', { approval_stage: 'approved' }, 'fd'), null);
  // A new upload is unchanged.
  assert.equal(door('staff', 'insert', { id: 'n1', engagement_id: 'e1', name: 'n.pdf', file_path: 'e1/u-staff/1-n.pdf', file_type: 'document', file_size: 10, uploaded_by: 'u-staff' }), null);
});

// ---------------------------------------------------------------------------
// Integration with main e3feb65: main's locks (closed assignment, finalised report) and the kept Form 3CD draft
// ---------------------------------------------------------------------------

test('a closed assignment is read only for links and Vault deletes, as main.cjs keeps it for every other write', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  const manager = ctx('manager');
  service.add(db, manager, { place: box('b1'), fileIds: ['f1'] });
  db.exec("UPDATE engagements SET closed_at = '2026-12-01T00:00:00.000Z', closed_by = 'u-manager' WHERE id = 'e1'");
  const closed = { ok: false, reason: 'locked', message: CLOSED_MESSAGE };
  assert.deepEqual(service.add(db, manager, { place: box('b1'), fileIds: ['f2'] }), closed);
  assert.deepEqual(service.remove(db, manager, { place: box('b1'), fileId: 'f1' }), closed);
  assert.deepEqual(service.deleteCheck(db, manager, { fileId: 'f2' }), closed);
  assert.deepEqual(service.deleteFile(db, manager, { fileId: 'f2', shownUses: [] }), closed);
  const listed = service.list(db, manager, { place: box('b1') });
  assert.deepEqual(listed.links.map((l) => [l.fileId, l.canRemove]), [['f1', false]]);
  assert.equal(service.usageOf(db, manager, { fileId: 'f1' }).uses[0].locked, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE engagement_id = 'e1'").get().n, 2);
  // Reopened: as before.
  db.exec("UPDATE engagements SET closed_at = NULL WHERE id = 'e1'");
  assert.deepEqual(service.add(db, manager, { place: box('b1'), fileIds: ['f2'] }).added, ['f2']);
  assert.deepEqual(service.deleteCheck(db, manager, { fileId: 'f2' }).ok, true);
});

test('CARO: a report finalised by status (main\'s rule) locks its working papers even with locked = 0', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  db.exec(`INSERT INTO audit_report_setup (id, engagement_id, created_by, locked, report_status) VALUES ('ars9', 'e1', 'u-admin', 0, 'finalized');
    INSERT INTO caro_clause_responses (id, engagement_id, clause_id, created_by) VALUES ('crx', 'e1', '3(ii)', 'u-admin');`);
  addFile('f1', 'e1', 'a.pdf');
  assert.equal(service.add(db, ctx('manager'), { place: { kind: 'caro-clause', id: 'crx' }, fileIds: ['f1'] }).reason, 'locked');
  db.exec("UPDATE audit_report_setup SET report_status = 'in_progress' WHERE id = 'ars9'");
  assert.deepEqual(service.add(db, ctx('manager'), { place: { kind: 'caro-clause', id: 'crx' }, fileIds: ['f1'] }).added, ['f1']);
});

test('Tax Audit: the Form 3CD draft kept after the conversion takes no new file, but its links can go and its file be deleted (fix round 5, I-8)', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  addFile('f3', 'e1', 'c.pdf');
  const manager = ctx('manager');
  service.add(db, manager, { place: clause('r1'), fileIds: ['f1', 'f3'] });
  // A live Form 3CD audit (a Form 3CD year): unchanged, files go on and come off as before.
  assert.equal(service.list(db, manager, { place: clause('r1') }).links.every((l) => l.canRemove), true);
  assert.equal(service.usageOf(db, manager, { fileId: 'f1' }).uses[0].label, 'Clause 21(a)');
  db.exec("UPDATE engagements SET financial_year = '2026-27' WHERE id = 'e1'");
  // Add refused, with the words of the ruling.
  assert.deepEqual(service.add(db, manager, { place: clause('r1'), fileIds: ['f2'] }),
    { ok: false, reason: 'not-addable', message: 'This Form 3CD draft was converted to Form No. 26. Attach files there.' });
  // Not locked: a link can be removed.
  assert.deepEqual(service.list(db, manager, { place: clause('r1') }).links.map((l) => [l.fileId, l.canRemove]).sort(), [['f1', true], ['f3', true]]);
  assert.equal(service.remove(db, manager, { place: clause('r1'), fileId: 'f1' }).ok, true);
  assert.equal(count("SELECT COUNT(*) AS n FROM tax_audit_clause_evidence WHERE evidence_file_id = 'f1'"), 0);
  // A Vault file used only there is deleted through the normal question, which lists the place in plain words.
  const asked = service.deleteCheck(db, manager, { fileId: 'f3' });
  assert.equal(asked.ok, true);
  assert.deepEqual(asked.uses.map((u) => [u.module, u.label, u.locked]), [['Tax Audit', 'Clause 21(a) (Form 3CD draft, converted to Form No. 26)', false]]);
  assert.equal(service.deleteFile(db, manager, { fileId: 'f3', shownUses: [] }).reason, 'in-use');
  assert.deepEqual(service.deleteFile(db, manager, { fileId: 'f3', shownUses: keysOf(asked.uses) }), { ok: true, deleted: true });
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'f3'"), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM tax_audit_clause_evidence WHERE evidence_file_id = 'f3'"), 0);
});

// ---------------------------------------------------------------------------
// T-141 step 4: CARO 2020 working papers (kind 'caro-clause', generic storage; id = caro_clause_responses.id)
// ---------------------------------------------------------------------------

/** An Audit Report setup for e1 (locked or not), and CARO answers of e1 and e2. */
function caroFixture(t, { locked = 0 } = {}) {
  const f = fixture(t);
  f.db.exec(`
    INSERT INTO audit_report_setup (id, engagement_id, created_by, locked, report_status) VALUES ('ars1', 'e1', 'u-admin', ${locked}, '${locked ? 'finalized' : 'draft'}');
    INSERT INTO caro_clause_responses (id, engagement_id, clause_id, answers, conclusion_text, created_by) VALUES
      ('cr1', 'e1', '3(i)(a)(A)', '{"answer":"yes","wp_refs":["old-id"]}', '<p>Records kept.</p>', 'u-staff'),
      ('cr2', 'e1', '3(xxi)', '{"answer":null}', '', 'u-staff'),
      ('cr9', 'e2', '3(ii)(a)', '{"answer":"no"}', '', 'u-admin');
  `);
  return f;
}
const caro = (id) => ({ kind: 'caro-clause', id });
const caroLinks = (count, id) => count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'caro-clause' AND place_id = ?", id);

test('CARO: a row links Vault files of its assignment; label, module and route as the Audit Report screen names them', (t) => {
  const { db, service, addFile, ctx } = caroFixture(t);
  addFile('f1', 'e1', 'fixed asset register.xlsx');
  addFile('f2', 'e1', 'title deeds.pdf');
  const staff = ctx('staff');
  assert.deepEqual(service.add(db, staff, { place: caro('cr1'), fileIds: ['f1', 'f2'] }), { ok: true, added: ['f1', 'f2'], already: [], refused: [] });
  assert.deepEqual(service.add(db, staff, { place: caro('cr1'), fileIds: ['f1'] }), { ok: true, added: [], already: ['f1'], refused: [] });
  const listed = service.list(db, staff, { place: caro('cr1') });
  assert.equal(listed.ok, true);
  // Both links are written in the same millisecond, so their order is not part of the check.
  assert.deepEqual(listed.links.map((l) => [l.fileId, l.name, l.canRemove, l.missing]).sort(),
    [['f1', 'fixed asset register.xlsx', true, false], ['f2', 'title deeds.pdf', true, false]]);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses,
    [{ kind: 'caro-clause', id: 'cr1', module: 'Audit Report', label: 'CARO 2020 · Clause 3(i)(a)(A)', route: '/audit-report?tab=caro', locked: false }]);
  // A row of another clause is another place.
  service.add(db, staff, { place: caro('cr2'), fileIds: ['f1'] });
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses.map((u) => u.label),
    ['CARO 2020 · Clause 3(i)(a)(A)', 'CARO 2020 · Clause 3(xxi)']);
  assert.deepEqual(service.remove(db, staff, { place: caro('cr2'), fileId: 'f1' }), { ok: true, removed: true });
  assert.equal(service.list(db, staff, { place: caro('cr2') }).links.length, 0);
  assert.equal(service.list(db, staff, { place: caro('cr1') }).links.length, 2, 'the other row keeps its files');
});

test('CARO: a file of another assignment, a person without access and a row that does not exist are refused', (t) => {
  const { db, service, addFile, ctx, count } = caroFixture(t);
  addFile('f1', 'e1', 'ok.pdf');
  addFile('f9', 'e2', 'elsewhere.pdf', { uploader: 'u-admin' });
  const answer = service.add(db, ctx('manager'), { place: caro('cr1'), fileIds: ['f9', 'f1'] });
  assert.deepEqual(answer.added, ['f1']);
  assert.deepEqual(answer.refused, [{ fileId: 'f9', message: MESSAGES.otherEngagement }]);
  // The stranger works on e2 only: the e1 row is refused; the e2 row cannot take an e1 file.
  assert.equal(service.list(db, ctx('stranger'), { place: caro('cr1') }).reason, 'no-access');
  assert.equal(service.add(db, ctx('stranger'), { place: caro('cr1'), fileIds: ['f9'] }).reason, 'no-access');
  assert.equal(service.add(db, ctx('manager'), { place: caro('cr9'), fileIds: ['f1'] }).refused[0].message, MESSAGES.otherEngagement);
  assert.equal(service.add(db, ctx('staff'), { place: caro('no-such-row'), fileIds: ['f1'] }).reason, 'not-found');
  assert.equal(service.list(db, ctx('staff'), { place: caro('') }).reason, 'not-found');
  assert.equal(caroLinks(count, 'cr9'), 0);
});

test('CARO: a finalised (locked) report shows its files read-only; nothing is added or removed; its files cannot be deleted', (t) => {
  const { db, service, addFile, ctx, count } = caroFixture(t);
  addFile('f1', 'e1', 'register.xlsx');
  addFile('f2', 'e1', 'later.pdf');
  assert.equal(service.add(db, ctx('staff'), { place: caro('cr1'), fileIds: ['f1'] }).added.length, 1);
  // "Finalize Report" (AuditReport.tsx finalizeReport) sets locked on the setup row.
  db.exec("UPDATE audit_report_setup SET locked = 1, report_status = 'finalized' WHERE engagement_id = 'e1'");
  const staff = ctx('staff');
  assert.deepEqual(service.add(db, staff, { place: caro('cr1'), fileIds: ['f2'] }),
    { ok: false, reason: 'locked', message: 'This audit report is locked.' });
  assert.equal(service.remove(db, staff, { place: caro('cr1'), fileId: 'f1' }).reason, 'locked');
  assert.deepEqual(service.list(db, staff, { place: caro('cr1') }).links.map((l) => [l.fileId, l.canRemove]), [['f1', false]]);
  assert.equal(service.usageOf(db, staff, { fileId: 'f1' }).uses[0].locked, true);
  assert.equal(service.deleteCheck(db, ctx('admin'), { fileId: 'f1' }).reason, 'locked-use');
  assert.equal(caroLinks(count, 'cr1'), 1);
  // Unlocked again ("Unlock / Undo Finalize"): editable.
  db.exec("UPDATE audit_report_setup SET locked = 0, report_status = 'in_progress' WHERE engagement_id = 'e1'");
  assert.deepEqual(service.remove(db, staff, { place: caro('cr1'), fileId: 'f1' }), { ok: true, removed: true });
});

test('CARO: no Audit Report setup row means not locked', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  db.exec("INSERT INTO caro_clause_responses (id, engagement_id, clause_id, created_by) VALUES ('cr1', 'e1', '3(iv)', 'u-staff')");
  addFile('f1', 'e1', 'loans.pdf');
  assert.deepEqual(service.add(db, ctx('staff'), { place: caro('cr1'), fileIds: ['f1'] }).added, ['f1']);
  assert.equal(service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses[0].locked, false);
});

test('CARO: saving an answer again keeps the row and its links; deleting the row or the engagement removes the links, never the file', (t) => {
  const { db, service, addFile, ctx, count } = caroFixture(t);
  const f1 = addFile('f1', 'e1', 'register.xlsx');
  addFile('f2', 'e1', 'deeds.pdf');
  service.add(db, ctx('staff'), { place: caro('cr1'), fileIds: ['f1', 'f2'] });
  service.add(db, ctx('staff'), { place: caro('cr2'), fileIds: ['f1'] });
  // The screen saves an answer with an upsert on (engagement_id, clause_id), which main.cjs runs as
  // INSERT ... ON CONFLICT DO UPDATE (never REPLACE): the row id, and so the links, stay.
  db.prepare(`INSERT INTO caro_clause_responses (engagement_id, clause_id, answers, conclusion_text, status, created_by) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(engagement_id, clause_id) DO UPDATE SET answers = excluded.answers, conclusion_text = excluded.conclusion_text, status = excluded.status`)
    .run('e1', '3(i)(a)(A)', '{"answer":"no"}', '<p>Changed.</p>', 'completed', 'u-staff');
  assert.equal(db.prepare("SELECT id FROM caro_clause_responses WHERE engagement_id = 'e1' AND clause_id = '3(i)(a)(A)'").get().id, 'cr1');
  assert.equal(caroLinks(count, 'cr1'), 2);

  db.prepare('DELETE FROM caro_clause_responses WHERE id = ?').run('cr1');
  assert.equal(caroLinks(count, 'cr1'), 0, 'links of the deleted row are gone');
  assert.equal(caroLinks(count, 'cr2'), 1, 'other rows keep theirs');
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE id IN (?, ?)', 'f1', 'f2'), 2, 'the Vault rows stay');
  assert.ok(fs.existsSync(f1.full), 'the bytes stay');
  assert.deepEqual(service.usageOf(db, ctx('staff'), { fileId: 'f2' }).uses, []);

  // The whole report goes with its engagement (main.cjs permanent delete removes links first; the cascade alone is enough here too).
  db.prepare('DELETE FROM caro_clause_responses WHERE engagement_id = ?').run('e1');
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'caro-clause'"), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE engagement_id = ?', 'e1'), 2);
});

test('CARO: the link-removing trigger is made on a new database and on an existing one', (t) => {
  const { db } = fixture(t);
  const trigger = "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name = 'caro_clause_responses_remove_evidence_links'";
  assert.equal(db.prepare(trigger).get().n, 1);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-evlinks-caro-'));
  const old = new DatabaseSync(path.join(dir, 'old.db'));
  t.after(() => { old.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const before = (sql) => withoutLinkTable(sql).replace(/-- T-141: a deleted CARO answer[\s\S]*?END;\r?\n/, '');
  applySchema(old, (file) => before(currentFile(file)));
  assert.equal(old.prepare(trigger).get().n, 0, 'the old database has no trigger');
  applySchema(old, currentFile);
  assert.equal(old.prepare(trigger).get().n, 1);
});

// ---------------------------------------------------------------------------
// T-141 step 3: Tax Audit (Form 3CD and Form No. 26) on the service
// ---------------------------------------------------------------------------

const FORM26_VERSION_KEY = 'ITA_2025_FORM_26_RULE_47_NOTIF_22_2026';

/** An assignment of tax year 2026-27 with a Form No. 26 audit (the screen shows Form No. 26 from that year). */
function addForm26Audit(db) {
  db.exec(`
    INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES ('e26', 'Tax audit 2026-27', 'c1', 'Invented Traders Ltd', '2026-27');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES ('e26', 'u-staff', 'staff');
    INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('ta26', 'e26', '${FORM26_VERSION_KEY}');
    INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, locked, review_status, workpaper_ref) VALUES
      ('f14', 'ta26', 'f26_c14', '14', 'Books maintained', '${FORM26_VERSION_KEY}', 0, 'draft', 'TA-F26-14'),
      ('fpa', 'ta26', 'f26_part_a', 'Part A', 'Part A', '${FORM26_VERSION_KEY}', 0, 'draft', 'TA-F26-PartA'),
      ('f28', 'ta26', 'f26_c28', '28', 'Penalty', '${FORM26_VERSION_KEY}', 0, 'approved', 'TA-F26-28');
  `);
}

test('Tax Audit, step 3: a Form No. 26 clause is labelled and routed as the screen opens it, and keeps its own working-paper reference', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addForm26Audit(db);
  addFile('g1', 'e26', 'books-list.pdf');
  const staff = ctx('staff');
  assert.deepEqual(service.add(db, staff, { place: clause('f14'), fileIds: ['g1'] }), { ok: true, added: ['g1'], already: [], refused: [] });
  assert.deepEqual(service.add(db, staff, { place: clause('fpa'), fileIds: ['g1'] }).added, ['g1']);
  const rows = db.prepare('SELECT clause_response_id, clause_key, tax_audit_id, workpaper_ref, linked_by FROM tax_audit_clause_evidence ORDER BY clause_key').all();
  assert.deepEqual(rows.map((row) => ({ ...row })), [
    { clause_response_id: 'f14', clause_key: 'f26_c14', tax_audit_id: 'ta26', workpaper_ref: 'TA-F26-14', linked_by: 'u-staff' },
    { clause_response_id: 'fpa', clause_key: 'f26_part_a', tax_audit_id: 'ta26', workpaper_ref: 'TA-F26-PartA', linked_by: 'u-staff' },
  ]);
  const uses = service.usageOf(db, staff, { fileId: 'g1' }).uses;
  assert.deepEqual(uses.map(({ module, label, route, locked }) => ({ module, label, route, locked })), [
    { module: 'Tax Audit', label: 'Clause 14', route: '/tax-audit?clause=f26_c14', locked: false },
    { module: 'Tax Audit', label: 'Clause Part A', route: '/tax-audit?clause=f26_part_a', locked: false },
  ]);
  // The screen's own read: one usage call for the assignment, filtered to its clause rows.
  assert.deepEqual(service.usage(db, staff, { engagementId: 'e26' }).uses.g1.map((use) => `${use.kind}:${use.id}`), ['tax-clause:f14', 'tax-clause:fpa']);
});

test('Tax Audit, step 3: another assignment, a locked or approved clause (read-only, its links kept), and a deleted clause response takes its links but never the file', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addForm26Audit(db);
  addFile('f1', 'e1', 'ledger.pdf');
  addFile('fx', 'e2', 'other.pdf');
  addFile('g1', 'e26', 'penalty-order.pdf');
  const staff = ctx('staff');

  // Another assignment: a member of e2 only cannot see or change e1's clause; a file of e2 is refused on e1's clause.
  assert.equal(service.list(db, ctx('stranger'), { place: clause('r1') }).reason, 'no-access');
  assert.equal(service.add(db, ctx('stranger'), { place: clause('r1'), fileIds: ['fx'] }).reason, 'no-access');
  const crossed = service.add(db, ctx('manager'), { place: clause('r1'), fileIds: ['fx'] });
  assert.deepEqual(crossed.refused, [{ fileId: 'fx', message: MESSAGES.otherEngagement }]);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 0);

  // Locked: approved (Form No. 26 clause 28), or the lock flag (r3): nothing added or removed, links listed read-only.
  db.prepare("INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id, workpaper_ref) VALUES ('ta26', 'f28', 'f26_c28', 'g1', 'TA-F26-28')").run();
  for (const place of [clause('f28'), clause('r3')]) {
    assert.deepEqual(service.add(db, staff, { place, fileIds: [place.id === 'f28' ? 'g1' : 'f1'] }), { ok: false, reason: 'locked', message: 'This clause is locked.' });
  }
  assert.deepEqual(service.remove(db, staff, { place: clause('f28'), fileId: 'g1' }), { ok: false, reason: 'locked', message: 'This clause is locked.' });
  const lockedList = service.list(db, staff, { place: clause('f28') });
  assert.deepEqual(lockedList.links.map((link) => [link.fileId, link.canRemove]), [['g1', false]]);
  assert.equal(service.usageOf(db, staff, { fileId: 'g1' }).uses[0].locked, true);
  // Unlocking for edit (the screen's "Edit" sets locked 0 and a state before approval) makes it editable again.
  db.prepare("UPDATE tax_audit_clause_responses SET review_status = 'reviewed', locked = 0 WHERE id = 'f28'").run();
  assert.equal(service.list(db, staff, { place: clause('f28') }).links[0].canRemove, true);

  // A deleted clause response: its links go with it (ON DELETE CASCADE); the Vault file stays.
  assert.deepEqual(service.add(db, staff, { place: clause('r1'), fileIds: ['f1'] }).added, ['f1']);
  db.prepare("DELETE FROM tax_audit_clause_responses WHERE id = 'r1'").run();
  assert.equal(count("SELECT COUNT(*) AS n FROM tax_audit_clause_evidence WHERE clause_response_id = 'r1'"), 0);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses, []);
  assert.equal(service.list(db, staff, { place: clause('r1') }).reason, 'not-found');
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'f1'"), 1);
  assert.deepEqual(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }), { ok: true, uses: [] });
});

test('Tax Audit, step 3: the query channel refuses deleting a locked or approved clause response (its links would go too); others are left as before', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'ledger.pdf');
  db.prepare("INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES ('ta1', 'r2', 'clause_31', 'f1')").run();
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const door = (who, id, action = 'delete') => queryChannelRefusal(db, ctx(who), { table: 'tax_audit_clause_responses', action, ...where(id) });
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    assert.equal(door(who, 'r2'), 'This clause is locked.', `${who}: approved`);
    assert.equal(door(who, 'r3'), 'This clause is locked.', `${who}: lock flag`);
    assert.equal(door(who, 'r1'), null, `${who}: a draft clause is left to the channel's own rules`);
  }
  // A whole tax audit's clauses at once: refused while any of them is locked.
  assert.equal(queryChannelRefusal(db, ctx('partner'), { table: 'tax_audit_clause_responses', action: 'delete', whereSql: ' WHERE "tax_audit_id" = ?', params: ['ta1'] }), 'This clause is locked.');
  // Updates (the screen's review states and unlock) and selects are not this door's business.
  assert.equal(door('staff', 'r2', 'update'), null);
  assert.equal(door('staff', 'r2', 'select'), null);
  // A user of another assignment is told nothing here; main.cjs refuses access with its own words.
  assert.equal(door('stranger', 'r2'), null);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 1);
  assert.equal(service.list(db, ctx('staff'), { place: clause('r2') }).links.length, 1);
});

// ---------------------------------------------------------------------------
// T-141 step 5: Appointment document slots ('appointment-doc', id "<engagementId>:<slot>") and the signed Form 3CA
// ('form-3ca-doc', id = engagement id).

/** The slots the screen uses, read from src/lib/appointmentEvidence.ts, so both sides keep one list. */
function screenAppointmentSlots() {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'appointmentEvidence.ts'), 'utf8');
  const block = source.slice(source.indexOf('APPOINTMENT_SLOT_TEXT'), source.indexOf('FORM_3CA_TEXT'));
  return [...block.matchAll(/^\s{2}([a-z0-9_]+): \{ label:/gm)].map((m) => m[1]);
}
const apptDoc = (engagementId, slot) => ({ kind: 'appointment-doc', id: `${engagementId}:${slot}` });
const apptLinks = (count, engagementId) => count('SELECT COUNT(*) AS n FROM evidence_file_links WHERE engagement_id = ?', engagementId);

test('Appointment: every slot the screen uses links, lists, names its tab and removes; never locked', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const slots = screenAppointmentSlots();
  assert.deepEqual(slots, ['eligibility_certificate', 'engagement_acceptance_checklist_signed', 'appointment_letter', 'adt1', 'challan',
    'previous_auditor_communication', 'independence_confirmation', 'confidentiality_undertaking']);
  const expected = {
    eligibility_certificate: ['Eligibility Cert', 'eligibility'],
    engagement_acceptance_checklist_signed: ['Acceptance / Continuation Checklist', 'decision'],
    appointment_letter: ['Appointment Letter', 'appointment'],
    adt1: ['ADT-1', 'appointment'],
    challan: ['Challan', 'appointment'],
    previous_auditor_communication: ['Communication with Previous Auditor', 'appointment'],
    independence_confirmation: ['Independence Declaration', 'declaration'],
    confidentiality_undertaking: ['Confidentiality Declaration', 'declaration'],
  };
  const staff = ctx('staff');
  slots.forEach((slot, index) => {
    const f = addFile(`fa${index}`, 'e1', `${slot}.pdf`);
    const place = apptDoc('e1', slot);
    assert.deepEqual(service.add(db, staff, { place, fileIds: [f.id] }), { ok: true, added: [f.id], already: [], refused: [] }, slot);
    assert.deepEqual(service.add(db, staff, { place, fileIds: [f.id] }).already, [f.id], `${slot}: no duplicate`);
    const listed = service.list(db, staff, { place });
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.links.map((l) => [l.fileId, l.canRemove, l.missing]), [[f.id, true, false]], slot);
    const [label, tab] = expected[slot];
    assert.deepEqual(service.usageOf(db, staff, { fileId: f.id }).uses,
      [{ kind: 'appointment-doc', id: `e1:${slot}`, module: 'Appointment & Engagement', label, route: `/appointment?tab=${tab}`, locked: false }], slot);
    assert.deepEqual(service.remove(db, staff, { place, fileId: f.id }), { ok: true, removed: true }, slot);
    assert.deepEqual(service.list(db, staff, { place }).links, [], `${slot}: removed`);
    assert.equal(count0(db, 'SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', f.id), 1, `${slot}: the Vault file stays`);
  });
});

/** COUNT(*) AS n with parameters. */
function count0(db, sql, ...params) {
  return db.prepare(sql).get(...params).n;
}

test('Appointment: an unknown slot, an unknown assignment or a malformed id is not a place', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  const gone = { ok: false, reason: 'not-found', message: MESSAGES.placeGone };
  for (const id of ['e1:form_3cb', 'e1:', 'nope:adt1', 'adt1', ':adt1', 'e1:adt1:x', 'e1:__proto__', 'e1:toString']) {
    assert.deepEqual(service.add(db, ctx('admin'), { place: { kind: 'appointment-doc', id }, fileIds: [f.id] }), gone, id);
    assert.deepEqual(service.list(db, ctx('admin'), { place: { kind: 'appointment-doc', id } }), gone, id);
  }
});

test('Appointment: a file of another assignment and a person without access are refused', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addFile('f1', 'e1', 'adt1.pdf');
  addFile('fx', 'e2', 'other.pdf');
  const result = service.add(db, ctx('manager'), { place: apptDoc('e1', 'adt1'), fileIds: ['fx', 'f1'] });
  assert.deepEqual(result, { ok: true, added: ['f1'], already: [], refused: [{ fileId: 'fx', message: MESSAGES.otherEngagement }] });
  const noAccess = { ok: false, reason: 'no-access', message: MESSAGES.noPermission };
  assert.deepEqual(service.list(db, ctx('stranger'), { place: apptDoc('e1', 'adt1') }), noAccess);
  assert.deepEqual(service.add(db, ctx('stranger'), { place: apptDoc('e1', 'adt1'), fileIds: ['fx'] }), noAccess);
  assert.deepEqual(service.remove(db, ctx('stranger'), { place: apptDoc('e1', 'adt1'), fileId: 'f1' }), noAccess);
  assert.equal(apptLinks(count, 'e1'), 1);
});

test('Appointment: deleting the Vault file asks with the slot named; deleting the assignment removes the slot links', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  const f = addFile('f1', 'e1', 'letter.pdf');
  addFile('f2', 'e1', 'challan.pdf');
  service.add(db, ctx('staff'), { place: apptDoc('e1', 'appointment_letter'), fileIds: ['f1'] });
  service.add(db, ctx('staff'), { place: apptDoc('e1', 'challan'), fileIds: ['f2'] });
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'f1' });
  assert.deepEqual(check.uses.map((u) => [u.module, u.label, u.locked]), [['Appointment & Engagement', 'Appointment Letter', false]]);
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: keysOf(check.uses) }), { ok: true, deleted: true });
  assert.equal(fs.existsSync(f.full), false);
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'appointment-doc' AND evidence_file_id = 'f1'"), 0);
  // main.cjs engagement:permanent-delete: links first, then the engagement (its Vault rows cascade).
  db.prepare('DELETE FROM evidence_file_links WHERE engagement_id = ?').run('e1');
  db.prepare('DELETE FROM engagements WHERE id = ?').run('e1');
  assert.equal(apptLinks(count, 'e1'), 0);
  assert.deepEqual(service.list(db, ctx('admin'), { place: apptDoc('e1', 'challan') }), { ok: false, reason: 'not-found', message: MESSAGES.placeGone });
});

test('Form 3CA: the signed certificate links in Tax Audit; another assignment and an unknown one are refused', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'form3ca-signed.pdf');
  addFile('fx', 'e2', 'other.pdf');
  const place = { kind: 'form-3ca-doc', id: 'e1' };
  assert.deepEqual(service.add(db, ctx('staff'), { place, fileIds: ['f1', 'fx'] }),
    { ok: true, added: ['f1'], already: [], refused: [{ fileId: 'fx', message: MESSAGES.otherEngagement }] });
  assert.deepEqual(service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses,
    [{ kind: 'form-3ca-doc', id: 'e1', module: 'Tax Audit', label: 'Form 3CA', route: '/tax-audit', locked: false }]);
  assert.equal(service.list(db, ctx('staff'), { place }).links[0].canRemove, true);
  assert.deepEqual(service.list(db, ctx('stranger'), { place }), { ok: false, reason: 'no-access', message: MESSAGES.noPermission });
  assert.deepEqual(service.list(db, ctx('admin'), { place: { kind: 'form-3ca-doc', id: 'nope' } }), { ok: false, reason: 'not-found', message: MESSAGES.placeGone });
  assert.deepEqual(service.remove(db, ctx('staff'), { place, fileId: 'f1' }), { ok: true, removed: true });
});

// ---------------------------------------------------------------------------
// T-141 step 4, fix round 1: re-saving a CARO row (review C-1) and the CARO / report-lock doors (review I-4, I-5)
// ---------------------------------------------------------------------------

test('CARO C-1: re-saving an existing row through the upsert shape main.cjs builds fails without created_by and works with the stored one', (t) => {
  // The upsert path lives inside main.cjs's sqlite-query handler (Electron only), so the statement it builds is run
  // here on the real table: INSERT (columns of the row) ... ON CONFLICT(engagement_id, clause_id) DO UPDATE SET (the rest).
  const { db, service, addFile, ctx, count } = caroFixture(t);
  addFile('f1', 'e1', 'register.xlsx');
  service.add(db, ctx('staff'), { place: caro('cr2'), fileIds: ['f1'] });
  const upsert = (row) => {
    const keys = Object.keys(row);
    const update = keys.filter((k) => !['engagement_id', 'clause_id'].includes(k));
    db.prepare(`INSERT INTO caro_clause_responses (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})
      ON CONFLICT(engagement_id, clause_id) DO UPDATE SET ${update.map((k) => `${k} = excluded.${k}`).join(', ')}`).run(...keys.map((k) => row[k]));
  };
  // cr2 is the row "Attach" made on a never-answered clause; then the user's first answer is saved (useCaroReport flush).
  const answer = { engagement_id: 'e1', clause_id: '3(xxi)', is_applicable: 1, conclusion_text: '<p>Not a group.</p>', answers: '{"answer":"yes"}', status: 'completed' };
  assert.throws(() => upsert(answer), /NOT NULL constraint failed: caro_clause_responses.created_by/, 'before the fix');
  // The fix: main.cjs keeps the stored created_by for an existing row of a table whose created_by is required.
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8');
  assert.match(main, /if \(existingRow && existingRow\.created_by != null && createdByRequired\) cleanRow\.created_by = existingRow\.created_by;\r?\n\s*const keys = Object\.keys\(cleanRow\);/);
  // createdByRequired is read once per query (M-11), from the table's own NOT NULL on created_by.
  assert.match(main, /const tableInfo = db\.prepare\(`PRAGMA table_info\(\$\{safeTable\}\)`\)\.all\(\);/);
  assert.match(main, /const createdByRequired = tableInfo\.some\(\(c\) => c\.name === 'created_by' && c\.notnull\);/);
  const existing = db.prepare("SELECT * FROM caro_clause_responses WHERE engagement_id = 'e1' AND clause_id = '3(xxi)'").get();
  upsert({ ...answer, created_by: existing.created_by });
  upsert({ ...answer, conclusion_text: '<p>Changed again.</p>', created_by: existing.created_by });
  const after = db.prepare("SELECT * FROM caro_clause_responses WHERE engagement_id = 'e1' AND clause_id = '3(xxi)'").get();
  assert.equal(after.id, 'cr2');
  assert.equal(after.created_by, 'u-staff', 'the creator is kept');
  assert.equal(after.conclusion_text, '<p>Changed again.</p>');
  assert.equal(caroLinks(count, 'cr2'), 1, 'its working papers stay');
});

test('CARO I-4: a CARO row of a locked report is not deleted through the query channel', (t) => {
  const { db, ctx } = caroFixture(t, { locked: 1 });
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const refusal = (who, id) => queryChannelRefusal(db, ctx(who), { table: 'caro_clause_responses', action: 'delete', ...where(id) });
  assert.equal(refusal('staff', 'cr1'), 'This audit report is locked.');
  assert.equal(refusal('admin', 'cr1'), 'This audit report is locked.');
  assert.equal(queryChannelRefusal(db, ctx('manager'), { table: 'caro_clause_responses', action: 'delete', whereSql: ' WHERE "engagement_id" = ?', params: ['e1'] }),
    'This audit report is locked.');
  assert.equal(refusal('manager', 'cr9'), null, 'e2 has no locked report');
  assert.equal(refusal('stranger', 'cr1'), null, 'not visible: left to main.cjs');
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table: 'caro_clause_responses', action: 'update', data: { conclusion_text: 'x' }, ...where('cr1') }), null,
    'only the delete is held here');
  // Unlocked as the screen does it (AuditReport.unlockReport): locked 0 and the status back to in progress. Main's rule
  // (engagement-locks.cjs) also counts a 'finalized' status as final, so locked = 0 alone no longer unlocks.
  db.exec("UPDATE audit_report_setup SET locked = 0 WHERE engagement_id = 'e1'");
  assert.equal(refusal('staff', 'cr1'), 'This audit report is locked.', 'still finalized');
  db.exec("UPDATE audit_report_setup SET report_status = 'in_progress' WHERE engagement_id = 'e1'");
  assert.equal(refusal('staff', 'cr1'), null, 'unlocked: as before');
});

test('CARO I-5: the report lock is lifted only by Manager and above, and a locked setup row is not deleted or moved', (t) => {
  const { db, ctx } = caroFixture(t, { locked: 1 });
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const door = (who, action, data, extra = where('ars1')) => queryChannelRefusal(db, ctx(who), { table: 'audit_report_setup', action, data, ...extra });
  const unlock = { locked: false, report_status: 'in_progress', unlock_reason: 'Typo in the CARO annexure' };
  // Fix round 6: main's own words (the report is finalised; a Manager, Partner or Admin must unlock it, with a reason).
  assert.equal(door('staff', 'update', unlock), FINAL_MESSAGE);
  assert.match(FINAL_MESSAGE, /finalised/i, 'what T-003 expects of a Staff unlock');
  assert.equal(door('staff', 'update', { locked: 0 }), FINAL_MESSAGE);
  assert.equal(door('staff', 'upsert', { engagement_id: 'e1', locked: 0, created_by: 'u-staff' }, { onConflict: 'engagement_id' }), FINAL_MESSAGE);
  for (const who of ['manager', 'partner', 'admin']) assert.equal(door(who, 'update', unlock), null, who);
  // Every other setup write the screens make still passes for any member (they never send locked except Finalize / Unlock).
  assert.equal(door('staff', 'update', { report_city: 'Pune', udin: '26000000AAAAAA0000' }), null);
  assert.equal(door('staff', 'update', { locked: true, report_status: 'finalized' }), null, 'locking again is not lifting');
  // Deleting or moving a locked setup row would unlock every CARO row: refused for everyone.
  for (const who of ['staff', 'manager', 'admin']) assert.equal(door(who, 'delete'), 'The audit report is locked. Unlock it first.', who);
  assert.equal(door('manager', 'update', { engagement_id: 'e2' }), 'The audit report is locked. Unlock it first.');
  assert.equal(door('stranger', 'update', unlock), null, 'not visible: left to main.cjs');
  // An unlocked report: as before.
  db.exec("UPDATE audit_report_setup SET locked = 0 WHERE id = 'ars1'");
  assert.equal(door('staff', 'update', { locked: 0 }), null);
  assert.equal(door('staff', 'delete'), null);
  assert.equal(door('staff', 'insert', { engagement_id: 'e2', created_by: 'u-staff' }, {}), null);
});

test('Tax Audit, fix round 1 (review I-1): the query channel refuses deleting a tax audit while any of its clauses is locked or approved', (t) => {
  const { db, addFile, ctx, count } = fixture(t);
  addForm26Audit(db);
  addFile('f1', 'e1', 'ledger.pdf');
  db.prepare("INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES ('ta1', 'r2', 'clause_31', 'f1')").run();
  const door = (who, id, action = 'delete') => queryChannelRefusal(db, ctx(who), { table: 'tax_audit_engagements', action, whereSql: ' WHERE "id" = ?', params: [id] });
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    assert.equal(door(who, 'ta1'), 'This clause is locked.', `${who}: r2 approved, r3 locked`);
  }
  // Form No. 26 clause 28 is approved; once it is back in review nothing is locked and the door stands aside.
  assert.equal(door('staff', 'ta26'), 'This clause is locked.');
  db.prepare("UPDATE tax_audit_clause_responses SET review_status = 'reviewed' WHERE id = 'f28'").run();
  assert.equal(door('staff', 'ta26'), null);
  // Without a filter every row this user can see is checked; ta1 still holds locked clauses.
  assert.equal(queryChannelRefusal(db, ctx('admin'), { table: 'tax_audit_engagements', action: 'delete' }), 'This clause is locked.');
  // Updates are not this door's business; a user of another assignment is told nothing here.
  assert.equal(door('staff', 'ta1', 'update'), null);
  assert.equal(door('stranger', 'ta1'), null);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 1);
});

test('Tax Audit, fix round 1 (review I-3): files are added only to a clause of the audit\'s own form; stray links are still listed and removable', (t) => {
  const { db, service, addFile, ctx, count } = fixture(t);
  addForm26Audit(db);
  addFile('f1', 'e1', 'ledger.pdf');
  addFile('g1', 'e26', 'schedule.pdf');
  db.exec(`
    INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, locked, review_status) VALUES
      ('ft', 'ta26', 'f26_t_c14_books', 'S14', 'Books table', '${FORM26_VERSION_KEY}', 0, 'draft'),
      ('rv', 'ta1', 'f26_c14', '14', 'Kept from another version', '${FORM26_VERSION_KEY}', 0, 'draft');
  `);
  const staff = ctx('staff');
  const clauseOnly = { ok: false, reason: 'not-addable', message: 'Files can be attached only to a clause.' };
  // A Form No. 26 table's own row, and a row of another statutory version than its audit's.
  assert.deepEqual(service.add(db, staff, { place: clause('ft'), fileIds: ['g1'] }), clauseOnly);
  assert.deepEqual(service.add(db, staff, { place: clause('rv'), fileIds: ['f1'] }), clauseOnly);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 0);
  // A file of another audit (another assignment) on a Form No. 26 clause is refused as before.
  assert.deepEqual(service.add(db, staff, { place: clause('f14'), fileIds: ['f1'] }).refused, [{ fileId: 'f1', message: MESSAGES.otherEngagement }]);
  // Clauses of the audit's own form still take files: Form 3CD in ta1, Form No. 26 in ta26.
  assert.deepEqual(service.add(db, staff, { place: clause('r1'), fileIds: ['f1'] }).added, ['f1']);
  assert.deepEqual(service.add(db, staff, { place: clause('f14'), fileIds: ['g1'] }).added, ['g1']);
  // Stray links written before this rule: listed, removable, and gone once removed.
  db.exec(`INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id) VALUES
    ('ta26', 'ft', 'f26_t_c14_books', 'g1'), ('ta1', 'rv', 'f26_c14', 'f1')`);
  for (const [id, fileId] of [['ft', 'g1'], ['rv', 'f1']]) {
    assert.deepEqual(service.list(db, staff, { place: clause(id) }).links.map((link) => [link.fileId, link.canRemove]), [[fileId, true]]);
    assert.deepEqual(service.remove(db, staff, { place: clause(id), fileId }), { ok: true, removed: true });
  }
  assert.equal(count("SELECT COUNT(*) AS n FROM tax_audit_clause_evidence WHERE clause_response_id IN ('ft', 'rv')"), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM tax_audit_clause_evidence'), 2);
});

// ---------------------------------------------------------------------------
// T-141 batch A: Review Notes ('review-note'), Risk Register ('audit-risk'), Materiality ('materiality'), Misstatements
// ('misstatement') and Compliance Applicability ('compliance-item'); generic storage.
// ---------------------------------------------------------------------------

/** A review note, a risk, the materiality record, the compliance record and a misstatement of e1 (and some of e2). */
function batchAFixture(t) {
  const f = fixture(t);
  f.db.exec(`
    INSERT INTO review_notes (id, engagement_id, title, content, status, locked, created_by) VALUES
      ('rn1', 'e1', 'Bank reconciliation not on file', 'Please attach the March reconciliation.', 'open', 0, 'u-manager'),
      ('rn2', 'e1', 'Fixed asset additions', 'Vouch the two largest additions.', 'responded', 0, 'u-manager'),
      ('rn9', 'e2', 'Other assignment note', 'Invented.', 'open', 0, 'u-manager');
    INSERT INTO risks (id, engagement_id, risk_area, description, created_by) VALUES
      ('rk1', 'e1', 'Revenue', 'Risk of revenue overstatement at year end', 'u-staff'),
      ('rk2', 'e1', 'Inventory', 'Risk of obsolete stock', 'u-staff'),
      ('rk9', 'e2', 'Cash', 'Elsewhere', 'u-manager');
    INSERT INTO materiality_risk_assessment (id, engagement_id) VALUES ('ma1', 'e1'), ('ma9', 'e2');
    INSERT INTO compliance_applicability (id, engagement_id) VALUES ('ca1', 'e1'), ('ca9', 'e2');
    INSERT INTO engagement_records (id, engagement_id, record_type, record_key, content_json) VALUES
      ('ms1', 'e1', 'misstatement', 'k1', '{"description":"Cut-off error on sales invoices","fsArea":"Revenue","type":"factual","amount":120000,"adjusted":false}'),
      ('ms2', 'e1', 'misstatement', 'k2', '{"description":"Depreciation rate","fsArea":"Fixed Assets","type":"judgmental","amount":5000,"adjusted":true}'),
      ('ci1', 'e1', 'completion_item', 'k1', '{"done":true}'),
      ('ms9', 'e2', 'misstatement', 'k9', '{"description":"Elsewhere","fsArea":"Cash","amount":1}');
  `);
  return f;
}
const placeA = (kind, id) => ({ kind, id });
const linksAt = (count, kind, id) => count('SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = ? AND place_id = ?', kind, id);

const BATCH_A_PLACES = [
  { place: placeA('review-note', 'rn1'), module: 'Review Notes', label: 'Bank reconciliation not on file',
    route: '/review-notes?search=Bank%20reconciliation%20not%20on%20file' },
  { place: placeA('audit-risk', 'rk1'), module: 'Risk Register', label: 'Revenue · Risk of revenue overstatement at year end',
    route: '/risks?search=Risk%20of%20revenue%20overstatement%20at%20year%20end' },
  { place: placeA('materiality', 'ma1'), module: 'Materiality & Risk Assessment', label: 'Materiality', route: '/materiality' },
  { place: placeA('misstatement', 'ms1'), module: 'Misstatements', label: 'Revenue · Cut-off error on sales invoices', route: '/misstatements' },
  { place: placeA('compliance-item', 'ca1:CARO Applicability'), module: 'Compliance Applicability', label: 'CARO Applicability',
    route: '/compliance-applicability' },
];

test('batch A: each record links Vault files of its assignment; module, label and route as the screen names them', (t) => {
  const { db, service, addFile, ctx, count } = batchAFixture(t);
  addFile('f1', 'e1', 'support.pdf');
  const staff = ctx('staff');
  for (const { place, module, label, route } of BATCH_A_PLACES) {
    assert.deepEqual(service.add(db, staff, { place, fileIds: ['f1'] }), { ok: true, added: ['f1'], already: [], refused: [] }, place.kind);
    assert.deepEqual(service.add(db, staff, { place, fileIds: ['f1'] }).already, ['f1'], place.kind);
    const listed = service.list(db, staff, { place });
    assert.deepEqual(listed.links.map((l) => [l.fileId, l.name, l.canRemove, l.missing]), [['f1', 'support.pdf', true, false]], place.kind);
    const use = service.usageOf(db, staff, { fileId: 'f1' }).uses.find((u) => u.kind === place.kind);
    assert.deepEqual(use, { kind: place.kind, id: place.id, module, label, route, locked: false }, place.kind);
    assert.equal(linksAt(count, place.kind, place.id), 1, place.kind);
  }
  // The Vault's "Used in" lists all five; each place lists only its own file.
  assert.equal(service.usageOf(db, staff, { fileId: 'f1' }).uses.length, 5);
  for (const { place } of BATCH_A_PLACES) {
    assert.deepEqual(service.remove(db, staff, { place, fileId: 'f1' }), { ok: true, removed: true }, place.kind);
    assert.equal(service.list(db, staff, { place }).links.length, 0, place.kind);
  }
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', 'f1'), 1, 'the Vault file stays');
});

test('batch A, third window re-check: a long title or description is whole in the label (the screens cut it, with a tooltip) and in the route', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  const long = 'Confirm the balances of all the trade receivables above the clearly trivial threshold with the customers directly';
  db.prepare('UPDATE review_notes SET title = ? WHERE id = ?').run(long, 'rn1');
  addFile('f1', 'e1', 'confirmations.pdf');
  service.add(db, ctx('staff'), { place: placeA('review-note', 'rn1'), fileIds: ['f1'] });
  const use = service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses[0];
  assert.equal(use.label, long);
  assert.equal(use.route, `/review-notes?search=${encodeURIComponent(long)}`);
});

test('batch A: a file of another assignment, a person without access and a place that does not exist are refused', (t) => {
  const { db, service, addFile, ctx, count } = batchAFixture(t);
  addFile('f1', 'e1', 'ok.pdf');
  addFile('f9', 'e2', 'elsewhere.pdf', { uploader: 'u-manager' });
  for (const { place } of BATCH_A_PLACES) {
    const answer = service.add(db, ctx('manager'), { place, fileIds: ['f9', 'f1'] });
    assert.deepEqual(answer.added, ['f1'], place.kind);
    assert.deepEqual(answer.refused, [{ fileId: 'f9', message: MESSAGES.otherEngagement }], place.kind);
    // The stranger works on e2 only.
    assert.equal(service.list(db, ctx('stranger'), { place }).reason, 'no-access', place.kind);
    assert.equal(service.add(db, ctx('stranger'), { place, fileIds: ['f9'] }).reason, 'no-access', place.kind);
    assert.equal(service.remove(db, ctx('stranger'), { place, fileId: 'f1' }).reason, 'no-access', place.kind);
  }
  // Places of e2 take no e1 file.
  for (const place of [placeA('review-note', 'rn9'), placeA('audit-risk', 'rk9'), placeA('materiality', 'ma9'),
    placeA('misstatement', 'ms9'), placeA('compliance-item', 'ca9:IFC Reporting')]) {
    assert.equal(service.add(db, ctx('manager'), { place, fileIds: ['f1'] }).refused[0].message, MESSAGES.otherEngagement, place.kind);
  }
  const missing = [
    placeA('review-note', 'no-such-note'), placeA('audit-risk', 'no-such-risk'), placeA('materiality', 'no-such-record'),
    placeA('misstatement', 'no-such-row'),
    // An engagement record of another type is not a misstatement.
    placeA('misstatement', 'ci1'),
    // A check the screen does not evaluate, a record that does not exist, and ids that are not "<record>:<check>".
    placeA('compliance-item', 'ca1:Something else'), placeA('compliance-item', 'nope:CARO Applicability'),
    placeA('compliance-item', 'ca1'), placeA('compliance-item', ':CARO Applicability'), placeA('compliance-item', 'ca1:'),
    placeA('compliance-item', 'ca1:__proto__'),
  ];
  for (const place of missing) {
    assert.equal(service.add(db, ctx('staff'), { place, fileIds: ['f1'] }).reason, 'not-found', `${place.kind} ${place.id}`);
    assert.equal(service.list(db, ctx('staff'), { place }).reason, 'not-found', `${place.kind} ${place.id}`);
  }
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_id IN ('rn9', 'rk9', 'ma9', 'ms9', 'ca9:IFC Reporting')"), 0);
});

test('batch A: a locked or cleared review note shows its files read-only; nothing is added or removed; its files cannot be deleted', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'reconciliation.pdf');
  addFile('f2', 'e1', 'later.pdf');
  const staff = ctx('staff');
  const note = placeA('review-note', 'rn1');
  assert.deepEqual(service.add(db, staff, { place: note, fileIds: ['f1'] }).added, ['f1']);
  for (const [change, message] of [
    ['locked = 1', 'This review note is locked after approval.'],
    ["status = 'resolved'", 'This review note is cleared. Its files can be changed again once it is reopened.'],
  ]) {
    db.exec(`UPDATE review_notes SET ${change} WHERE id = 'rn1'`);
    assert.deepEqual(service.add(db, staff, { place: note, fileIds: ['f2'] }), { ok: false, reason: 'locked', message }, change);
    assert.deepEqual(service.remove(db, staff, { place: note, fileId: 'f1' }), { ok: false, reason: 'locked', message }, change);
    assert.deepEqual(service.list(db, staff, { place: note }).links.map((l) => [l.fileId, l.canRemove]), [['f1', false]], change);
    assert.equal(service.usageOf(db, staff, { fileId: 'f1' }).uses[0].locked, true, change);
    assert.equal(service.deleteCheck(db, ctx('admin'), { fileId: 'f1' }).reason, 'locked-use', change);
    db.exec("UPDATE review_notes SET locked = 0, status = 'open' WHERE id = 'rn1'");
  }
  // Approved but not locked: the screen still lets the note be changed, so its files can be too.
  db.exec("UPDATE review_notes SET approval_stage = 'approved' WHERE id = 'rn1'");
  assert.deepEqual(service.remove(db, staff, { place: note, fileId: 'f1' }), { ok: true, removed: true });
});

test('T-143 lane C: every refusal for a file used in a cleared review note says "cleared", never "locked"', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'reconciliation.pdf');
  addFile('f2', 'e1', 'later.pdf');
  const staff = ctx('staff');
  const note = placeA('review-note', 'rn1');
  service.add(db, staff, { place: note, fileIds: ['f1'] });
  db.exec("UPDATE review_notes SET status = 'resolved' WHERE id = 'rn1'");
  const messages = [
    service.add(db, staff, { place: note, fileIds: ['f2'] }),
    service.remove(db, staff, { place: note, fileId: 'f1' }),
    service.deleteCheck(db, ctx('admin'), { fileId: 'f1' }),
    service.deleteFile(db, ctx('admin'), { fileId: 'f1', shownUses: ['review-note:rn1'] }),
  ];
  for (const answer of messages) {
    assert.equal(answer.ok, false);
    assert.match(answer.message, /cleared/);
    assert.doesNotMatch(answer.message, /lock/i, answer.message);
  }
  assert.equal(messages[2].message, 'This file cannot be deleted yet. Review Notes · Bank reconciliation not on file: this review note is cleared. Its files can be changed again once it is reopened.');
  // The reason the Vault shows beside the use is the same words, and marks the use finished.
  const reasons = service.usage(db, staff, { engagementId: 'e1' }).reasons;
  assert.doesNotMatch(JSON.stringify(reasons), /lock/i);
  assert.equal(reasons.f1['review-note:rn1'].finished, true);
});

test('T-143 lane C: approving a review note (stage approved, locked 1) locks its files, with a plain reason, until a Manager unlocks it', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'reconciliation.pdf');
  addFile('f2', 'e1', 'later.pdf');
  const staff = ctx('staff');
  const note = placeA('review-note', 'rn1');
  service.add(db, staff, { place: note, fileIds: ['f1'] });
  // The write approveNote makes (useReviewNotes.ts), through the query channel, by a Manager.
  const write = (who, data) => queryChannelRefusal(db, ctx(who), { table: 'review_notes', action: 'update', data, whereSql: ' WHERE "id" = ?', params: ['rn1'] });
  const approval = { approval_stage: 'approved', locked: 1 };
  assert.equal(write('manager', approval), null, 'the approver may write it');
  db.prepare("UPDATE review_notes SET approval_stage = 'approved', locked = 1 WHERE id = 'rn1'").run();
  const message = 'This review note is locked after approval.';
  assert.deepEqual(service.add(db, staff, { place: note, fileIds: ['f2'] }), { ok: false, reason: 'locked', message });
  assert.deepEqual(service.remove(db, staff, { place: note, fileId: 'f1' }), { ok: false, reason: 'locked', message });
  const check = service.deleteCheck(db, ctx('admin'), { fileId: 'f1' });
  assert.equal(check.reason, 'locked-use');
  assert.equal(check.message, 'This file cannot be deleted yet. Review Notes · Bank reconciliation not on file: this review note is locked after approval.');
  assert.equal(service.usage(db, staff, { engagementId: 'e1' }).reasons.f1['review-note:rn1'].finished, false);
  // Unlocking (the screen's unlockNote: locked 0, stage back to reviewed) is for a Manager and above only.
  const unlock = { locked: 0, unlock_reason: 'Reopened', approval_stage: 'reviewed' };
  assert.equal(write('staff', unlock), 'Only a Manager, Partner or Admin can unlock this review note.');
  assert.equal(write('manager', unlock), null);
  db.prepare("UPDATE review_notes SET approval_stage = 'reviewed', locked = 0 WHERE id = 'rn1'").run();
  assert.deepEqual(service.remove(db, staff, { place: note, fileId: 'f1' }), { ok: true, removed: true });
});

test('batch A: a closed assignment locks every one of these places until it is reopened', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'support.pdf');
  addFile('f2', 'e1', 'more.pdf');
  const staff = ctx('staff');
  for (const { place } of BATCH_A_PLACES) service.add(db, staff, { place, fileIds: ['f1'] });
  db.exec("UPDATE engagements SET closed_at = '2026-12-01T00:00:00.000Z', closed_by = 'u-manager' WHERE id = 'e1'");
  for (const { place } of BATCH_A_PLACES) {
    assert.deepEqual(service.add(db, staff, { place, fileIds: ['f2'] }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE }, place.kind);
    assert.deepEqual(service.remove(db, staff, { place, fileId: 'f1' }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE }, place.kind);
    assert.equal(service.list(db, staff, { place }).links[0].canRemove, false, place.kind);
  }
  assert.ok(service.usageOf(db, staff, { fileId: 'f1' }).uses.every((use) => use.locked));
  db.exec("UPDATE engagements SET closed_at = NULL, closed_by = NULL WHERE id = 'e1'");
  for (const { place } of BATCH_A_PLACES) {
    assert.deepEqual(service.remove(db, staff, { place, fileId: 'f1' }), { ok: true, removed: true }, place.kind);
  }
});

test('batch A: a Vault delete lists these places; deleting with the shown places removes their links, row and bytes', (t) => {
  const { db, service, addFile, ctx, count } = batchAFixture(t);
  const f1 = addFile('f1', 'e1', 'support.pdf');
  for (const { place } of BATCH_A_PLACES) service.add(db, ctx('staff'), { place, fileIds: ['f1'] });
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'f1' });
  assert.equal(check.ok, true);
  assert.deepEqual(check.uses.map((use) => `${use.module} · ${use.label}`).sort(), BATCH_A_PLACES.map((p) => `${p.module} · ${p.label}`).sort());
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: keysOf(check.uses) }), { ok: true, deleted: true });
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_file_links'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', 'f1'), 0);
  assert.equal(fs.existsSync(f1.full), false);
});

test('batch A: deleting a record removes its links (trigger), never the Vault file; other records keep theirs', (t) => {
  const { db, service, addFile, ctx, count } = batchAFixture(t);
  const f1 = addFile('f1', 'e1', 'support.pdf');
  const staff = ctx('staff');
  const others = [placeA('review-note', 'rn2'), placeA('audit-risk', 'rk2'), placeA('misstatement', 'ms2'), placeA('compliance-item', 'ca1:IFC Reporting')];
  for (const { place } of BATCH_A_PLACES) service.add(db, staff, { place, fileIds: ['f1'] });
  for (const place of others) service.add(db, staff, { place, fileIds: ['f1'] });

  // As the screens delete them (useReviewNotes deleteNote, useEngagementEntries remove) and as the query channel would.
  db.prepare('DELETE FROM review_notes WHERE id = ?').run('rn1');
  db.prepare('DELETE FROM risks WHERE id = ?').run('rk1');
  db.prepare("DELETE FROM engagement_records WHERE engagement_id = 'e1' AND record_type = 'misstatement' AND record_key = 'k1'").run();
  db.prepare('DELETE FROM materiality_risk_assessment WHERE id = ?').run('ma1');
  for (const { place } of BATCH_A_PLACES.filter((p) => p.place.kind !== 'compliance-item')) {
    assert.equal(linksAt(count, place.kind, place.id), 0, `${place.kind} links gone`);
    assert.equal(service.list(db, staff, { place }).reason, 'not-found', place.kind);
  }
  for (const place of others) assert.equal(linksAt(count, place.kind, place.id), 1, `${place.kind} ${place.id} kept`);
  // A completion item of the same table and key is not a misstatement: deleting it touches no misstatement link.
  db.prepare('DELETE FROM engagement_records WHERE id = ?').run('ci1');
  assert.equal(linksAt(count, 'misstatement', 'ms2'), 1);

  // The compliance record takes every check's links with it, and no other record's.
  db.exec(`INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES ('e3', 'Tax audit 2024-25', 'c2', 'Sample Mills LLP', '2023-24');
    INSERT INTO compliance_applicability (id, engagement_id) VALUES ('ca10', 'e3');`);
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e1', 'f1', 'compliance-item', 'ca10:CSR Applicability')").run();
  db.prepare('DELETE FROM compliance_applicability WHERE id = ?').run('ca1');
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'compliance-item' AND place_id LIKE 'ca1:%'"), 0);
  assert.equal(linksAt(count, 'compliance-item', 'ca10:CSR Applicability'), 1, 'ca10 is not ca1');

  assert.equal(count('SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', 'f1'), 1, 'the Vault row stays');
  assert.ok(fs.existsSync(f1.full), 'the bytes stay');
  // Saving a misstatement again (the screen's upsert keeps the row id) keeps its links.
  db.prepare(`INSERT INTO engagement_records (engagement_id, record_type, record_key, content_json) VALUES ('e1', 'misstatement', 'k2', '{"description":"Changed"}')
    ON CONFLICT(engagement_id, record_type, record_key) DO UPDATE SET content_json = excluded.content_json`).run();
  assert.equal(linksAt(count, 'misstatement', 'ms2'), 1);
  assert.equal(service.usageOf(db, staff, { fileId: 'f1' }).uses.find((u) => u.id === 'ms2').label, 'Changed');
  // The whole assignment: main.cjs removes its links first; the cascade of each record's delete is enough too.
  db.prepare('DELETE FROM review_notes WHERE engagement_id = ?').run('e1');
  db.prepare('DELETE FROM risks WHERE engagement_id = ?').run('e1');
  db.prepare('DELETE FROM engagement_records WHERE engagement_id = ?').run('e1');
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind IN ('review-note', 'audit-risk', 'misstatement')"), 0);
});

test('batch A: the link-removing triggers are made on a new database and on an existing one', (t) => {
  const { db } = fixture(t);
  const names = ['review_notes_remove_evidence_links', 'risks_remove_evidence_links', 'materiality_risk_assessment_remove_evidence_links',
    'compliance_applicability_remove_evidence_links', 'misstatements_remove_evidence_links'];
  const has = (database) => names.filter((name) => database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name));
  assert.deepEqual(has(db), names);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-evlinks-batch-a-'));
  const old = new DatabaseSync(path.join(dir, 'old.db'));
  t.after(() => { old.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const before = (sql) => sql.replace(/-- T-141 batch A:[\s\S]*?misstatements_remove_evidence_links[\s\S]*?END;\r?\n/, '');
  applySchema(old, (file) => before(currentFile(file)));
  assert.deepEqual(has(old), [], 'the old database has none');
  old.exec("INSERT INTO profiles (user_id, email) VALUES ('u1', 'u1@example.test')");
  applySchema(old, currentFile);
  assert.deepEqual(has(old), names);
  assert.equal(old.prepare('SELECT COUNT(*) AS n FROM profiles').get().n, 1, 'existing rows kept');
});

test('batch A: the kinds and compliance checks of src/lib/recordEvidence.ts are the service\'s and the screen\'s', () => {
  const lib = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'recordEvidence.ts'), 'utf8');
  const listText = /export const COMPLIANCE_ITEMS = \[([\s\S]*?)\] as const;/.exec(lib)[1];
  const items = [...listText.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.equal(items.length, 8);
  const screen = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'ComplianceApplicability.tsx'), 'utf8');
  for (const item of items) assert.ok(screen.includes(`"${item}"`), `the screen evaluates ${item}`);
  const kinds = [...lib.matchAll(/export const \w+_KIND = '([^']+)';/g)].map((m) => m[1]).sort();
  assert.deepEqual(kinds, ['audit-risk', 'compliance-item', 'materiality', 'misstatement', 'review-note']);
});

test('batch A: every compliance check of the screen is a place of the service', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'turnover.pdf');
  const lib = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'recordEvidence.ts'), 'utf8');
  const items = [.../export const COMPLIANCE_ITEMS = \[([\s\S]*?)\] as const;/.exec(lib)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const item of items) {
    assert.deepEqual(service.add(db, ctx('staff'), { place: placeA('compliance-item', `ca1:${item}`), fileIds: ['f1'] }).added, ['f1'], item);
  }
  assert.deepEqual(service.usageOf(db, ctx('staff'), { fileId: 'f1' }).uses.map((u) => u.label).sort(), [...items].sort());
});

// ---------------------------------------------------------------------------
// T-141 batch B: key audit matters ('key-audit-matter', id = key_audit_matters.id), the signed audit report
// ('audit-report', id = engagement id), Completion items ('completion-item', id "<engagementId>:<item>"), the signed
// engagement letter ('engagement-letter', id = engagement id) and Financial Statement Review adjustments
// ('fs-adjustment', id "<engagementId>:<tb_aje.id>").

const placeB = (kind, id) => ({ kind, id });
const linksAtB = (db, kind, id) => db.prepare('SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = ? AND place_id = ?').get(kind, id).n;
const FINAL_REPORT_MESSAGE = 'This audit report is locked.';
const FS_YEAR_MESSAGE = 'This financial year is locked or final in Financial Statement Review. A Manager, Partner or Admin can unlock it in Config, under Financial periods.';

function addKams(db) {
  db.exec(`INSERT INTO key_audit_matters (id, engagement_id, title, description, audit_response, created_by) VALUES
    ('k1', 'e1', 'Revenue recognition', 'Invented description', 'Invented response', 'u-admin'),
    ('k2', 'e1', '   ', 'Untitled matter', 'Invented response', 'u-admin'),
    ('k9', 'e2', 'Inventory valuation', 'Invented description', 'Invented response', 'u-admin')`);
}

/** One FSG year of client c1 (2024-25) with a Trial Balance (version 1) and adjustment entries 1 and 11. */
function addAdjustments(db) {
  db.exec(`
    INSERT INTO entities (id, client_id, name, constitution, constitution_display) VALUES (1, 'c1', 'Invented Traders Ltd', 1, 'Company'),
      (2, 'c2', 'Sample Mills LLP', 2, 'LLP');
    INSERT INTO financial_periods (id, year_label, date_from, date_till) VALUES (1, '2024-25', '2024-04-01', '2025-03-31');
    INSERT INTO entity_periods (id, entity_id, financial_period_id, engagement_id) VALUES (1, 1, 1, 'e1'), (2, 2, 1, 'e2');
    INSERT INTO trial_balances (id, entity_id, entity_period_id, tb_version) VALUES (1, 1, 1, 1), (2, 2, 2, 1);
    INSERT INTO tb_aje (id, tb_id, seq, aje_no, status) VALUES (1, 1, 1, 'AJE-001', 'draft'), (11, 1, 11, 'AJE-011', 'posted'),
      (5, 2, 1, 'AJE-001', 'draft');
  `);
}

/** The Completion items the screen gives files to, read from src/lib/reportEvidence.ts; their words from the checklist. */
function screenCompletionItems() {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'reportEvidence.ts'), 'utf8');
  const block = source.slice(source.indexOf('COMPLETION_EVIDENCE_ITEMS'), source.indexOf('];', source.indexOf('COMPLETION_EVIDENCE_ITEMS')));
  const ids = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const checklist = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'completionChecklist.ts'), 'utf8');
  const words = new Map([...checklist.matchAll(/\{ id: '([a-z_]+)', category: '[^']*', item: '([^']*)'/g)].map((m) => [m[1], m[2]]));
  return ids.map((id) => ({ id, item: words.get(id) }));
}

test('batch B, key audit matter: links, lists, names the matter, removes; other assignment and no access refused', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addKams(db);
  addFile('f1', 'e1', 'revenue-testing.pdf');
  addFile('g1', 'e2', 'other.pdf');
  const staff = ctx('staff');
  const k1 = placeB('key-audit-matter', 'k1');
  assert.deepEqual(service.add(db, staff, { place: k1, fileIds: ['f1', 'g1'] }),
    { ok: true, added: ['f1'], already: [], refused: [{ fileId: 'g1', message: MESSAGES.otherEngagement }] });
  assert.deepEqual(service.add(db, staff, { place: k1, fileIds: ['f1'] }).already, ['f1']);
  assert.deepEqual(service.list(db, staff, { place: k1 }).links.map((l) => [l.fileId, l.canRemove, l.missing]), [['f1', true, false]]);
  assert.deepEqual(service.add(db, staff, { place: placeB('key-audit-matter', 'k2'), fileIds: ['f1'] }).added, ['f1']);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses, [
    { kind: 'key-audit-matter', id: 'k1', module: 'Audit Report', label: 'Key audit matter · Revenue recognition', route: '/audit-report?tab=main-report', locked: false },
    { kind: 'key-audit-matter', id: 'k2', module: 'Audit Report', label: 'Key audit matter · Untitled', route: '/audit-report?tab=main-report', locked: false },
  ]);
  // Another assignment's matter, and a person not on the assignment.
  assert.equal(service.add(db, staff, { place: placeB('key-audit-matter', 'k9'), fileIds: ['f1'] }).reason, 'no-access');
  assert.equal(service.list(db, ctx('stranger'), { place: k1 }).reason, 'no-access');
  assert.equal(service.remove(db, ctx('stranger'), { place: k1, fileId: 'f1' }).reason, 'no-access');
  assert.equal(service.list(db, staff, { place: placeB('key-audit-matter', 'nope') }).reason, 'not-found');
  assert.deepEqual(service.remove(db, staff, { place: k1, fileId: 'f1' }), { ok: true, removed: true });
  assert.deepEqual(service.list(db, staff, { place: k1 }).links, []);
  assert.equal(count0(db, 'SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', 'f1'), 1);
});

test('batch B, key audit matter: a finalised report and a closed assignment lock it; unlocking opens it again', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addKams(db);
  addFile('f1', 'e1', 'revenue-testing.pdf');
  addFile('f2', 'e1', 'cut-off.pdf');
  const staff = ctx('staff');
  const k1 = placeB('key-audit-matter', 'k1');
  assert.deepEqual(service.add(db, staff, { place: k1, fileIds: ['f1'] }).added, ['f1']);
  db.exec("INSERT INTO audit_report_setup (id, engagement_id, created_by, locked, report_status) VALUES ('ars1', 'e1', 'u-admin', 1, 'finalized')");
  assert.deepEqual(service.add(db, staff, { place: k1, fileIds: ['f2'] }), { ok: false, reason: 'locked', message: FINAL_REPORT_MESSAGE });
  assert.deepEqual(service.remove(db, staff, { place: k1, fileId: 'f1' }), { ok: false, reason: 'locked', message: FINAL_REPORT_MESSAGE });
  assert.equal(service.list(db, staff, { place: k1 }).links[0].canRemove, false);
  assert.equal(service.usageOf(db, staff, { fileId: 'f1' }).uses[0].locked, true);
  assert.equal(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).reason, 'locked-use');
  // Finalised by status alone (main's isFinalisedReport) is locked too.
  db.exec("UPDATE audit_report_setup SET locked = 0 WHERE id = 'ars1'");
  assert.equal(service.add(db, staff, { place: k1, fileIds: ['f2'] }).reason, 'locked');
  db.exec("UPDATE audit_report_setup SET report_status = 'in_progress' WHERE id = 'ars1'");
  assert.deepEqual(service.add(db, staff, { place: k1, fileIds: ['f2'] }).added, ['f2']);
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  assert.deepEqual(service.remove(db, staff, { place: k1, fileId: 'f2' }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE });
});

test('batch B, key audit matter: deleting the matter removes its links (trigger), never the Vault file; others keep theirs', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addKams(db);
  addFile('f1', 'e1', 'revenue-testing.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: placeB('key-audit-matter', 'k1'), fileIds: ['f1'] });
  service.add(db, staff, { place: placeB('key-audit-matter', 'k2'), fileIds: ['f1'] });
  db.exec("DELETE FROM key_audit_matters WHERE id = 'k1'");
  assert.equal(linksAtB(db, 'key-audit-matter', 'k1'), 0);
  assert.equal(linksAtB(db, 'key-audit-matter', 'k2'), 1);
  assert.equal(count0(db, 'SELECT COUNT(*) AS n FROM evidence_files WHERE id = ?', 'f1'), 1);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses.map((u) => u.id), ['k2']);
  assert.equal(service.list(db, staff, { place: placeB('key-audit-matter', 'k1') }).reason, 'not-found');
});

test('batch B, signed audit report: one place per assignment, not locked by finalising, locked by closing', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'signed-report.pdf');
  addFile('f2', 'e1', 'udin.pdf');
  addFile('g1', 'e2', 'other.pdf');
  const staff = ctx('staff');
  const report = placeB('audit-report', 'e1');
  assert.deepEqual(service.add(db, staff, { place: report, fileIds: ['f1', 'g1'] }),
    { ok: true, added: ['f1'], already: [], refused: [{ fileId: 'g1', message: MESSAGES.otherEngagement }] });
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses,
    [{ kind: 'audit-report', id: 'e1', module: 'Audit Report', label: 'Signed report and support', route: '/audit-report?tab=export', locked: false }]);
  // The report is signed after it is finalised: the signed copy can still be attached.
  db.exec("INSERT INTO audit_report_setup (id, engagement_id, created_by, locked, report_status) VALUES ('ars1', 'e1', 'u-admin', 1, 'finalized')");
  assert.deepEqual(service.add(db, staff, { place: report, fileIds: ['f2'] }).added, ['f2']);
  assert.equal(service.list(db, staff, { place: report }).links.every((l) => l.canRemove), true);
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  assert.deepEqual(service.remove(db, staff, { place: report, fileId: 'f2' }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE });
  assert.equal(service.list(db, staff, { place: placeB('audit-report', 'nope') }).reason, 'not-found');
  assert.equal(service.list(db, ctx('stranger'), { place: report }).reason, 'no-access');
});

test('batch B, Completion: every item the screen gives files to links under its checklist words; other items are not places', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const items = screenCompletionItems();
  assert.deepEqual(items.map((i) => i.id), ['summary_memo', 'representation_letter', 'going_concern', 'subsequent_events', 'misstatements_reviewed', 'eqr']);
  addFile('f1', 'e1', 'representation-letter.pdf');
  const staff = ctx('staff');
  for (const { id, item } of items) {
    const place = placeB('completion-item', `e1:${id}`);
    assert.ok(item, id);
    assert.deepEqual(service.add(db, staff, { place, fileIds: ['f1'] }).added, ['f1'], id);
    assert.deepEqual(service.list(db, staff, { place }).links.map((l) => [l.fileId, l.canRemove]), [['f1', true]], id);
  }
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses.map((u) => [u.module, u.label, u.route, u.locked]).sort(),
    items.map(({ item }) => ['Completion', item, '/completion', false]).sort());
  for (const id of ['e1:manager_signoff', 'e1:partner_signoff', 'e1:procedures_done', 'e1:', ':summary_memo', 'summary_memo', 'nope:summary_memo',
    'e1:__proto__', 'e1:toString']) {
    assert.equal(service.add(db, staff, { place: placeB('completion-item', id), fileIds: ['f1'] }).reason, 'not-found', id);
  }
  assert.equal(service.list(db, ctx('stranger'), { place: placeB('completion-item', 'e1:summary_memo') }).reason, 'no-access');
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  assert.deepEqual(service.remove(db, staff, { place: placeB('completion-item', 'e1:eqr'), fileId: 'f1' }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE });
  assert.equal(service.list(db, staff, { place: placeB('completion-item', 'e1:eqr') }).links[0].canRemove, false);
});

test('batch B, signed engagement letter: one place per assignment on the Engagement Letter tab', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'engagement-letter-signed.pdf');
  addFile('g1', 'e2', 'other.pdf');
  const staff = ctx('staff');
  const letter = placeB('engagement-letter', 'e1');
  assert.deepEqual(service.add(db, staff, { place: letter, fileIds: ['f1', 'g1'] }).refused, [{ fileId: 'g1', message: MESSAGES.otherEngagement }]);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses, [{ kind: 'engagement-letter', id: 'e1', module: 'Appointment & Engagement',
    label: 'Engagement Letter', route: '/appointment?tab=engagement-letter', locked: false }]);
  assert.equal(service.list(db, ctx('stranger'), { place: letter }).reason, 'no-access');
  assert.equal(service.list(db, staff, { place: placeB('engagement-letter', 'nope') }).reason, 'not-found');
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'f1' });
  assert.deepEqual(check.uses.map((u) => `${u.module} · ${u.label}`), ['Appointment & Engagement · Engagement Letter']);
  assert.deepEqual(service.deleteFile(db, ctx('manager'), { fileId: 'f1', shownUses: ['engagement-letter:e1'] }), { ok: true, deleted: true });
  assert.equal(linksAtB(db, 'engagement-letter', 'e1'), 0);
});

test('batch B, adjustment entry: links in the open assignment\'s Vault, names the entry and the Trial Balance; the client and year must match', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  db.exec(`INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES
    ('e3', 'Statutory audit 2025-26', 'c1', 'Invented Traders Ltd', '2025-26'),
    ('e4', 'Statutory audit 2026-27', 'c1', 'Invented Traders Ltd', '2026-27'),
    ('e5', 'Tax audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES ('e3', 'u-staff', 'staff'), ('e4', 'u-staff', 'staff'), ('e5', 'u-staff', 'staff')`);
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f5', 'e5', 'tax-working.pdf');
  addFile('g1', 'e2', 'other.pdf');
  const staff = ctx('staff');
  const a1 = placeB('fs-adjustment', 'e1:1');
  assert.deepEqual(service.add(db, staff, { place: a1, fileIds: ['f1', 'g1'] }),
    { ok: true, added: ['f1'], already: [], refused: [{ fileId: 'g1', message: MESSAGES.otherEngagement }] });
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f1' }).uses, [{ kind: 'fs-adjustment', id: 'e1:1', module: 'Financial Statement Review',
    label: 'Adjustment entry AJE-001 · Trial Balance 2024-25_v1', route: '/financial-statement-review', locked: false }]);
  // Another assignment of the same client and year keeps its own files on the same entry, in its own Vault.
  assert.deepEqual(service.add(db, staff, { place: placeB('fs-adjustment', 'e5:1'), fileIds: ['f5'] }).added, ['f5']);
  assert.deepEqual(service.list(db, staff, { place: a1 }).links.map((l) => l.fileId), ['f1']);
  // The following year's team prepares the comparatives, so its assignment is a place too; not two years on.
  assert.equal(service.list(db, staff, { place: placeB('fs-adjustment', 'e3:1') }).ok, true);
  // Re-check of the final wave: an entry that is there but not of this assignment's client or year is a locked place
  // (not "gone"), so nothing is added, and a file already linked there is not freed.
  const FS_MISMATCH = "This adjustment entry is no longer of this assignment's client or year, so its files stay. Change the assignment's year or client back to change them.";
  for (const id of ['e4:1', 'e1:5']) {
    assert.deepEqual(service.list(db, staff, { place: placeB('fs-adjustment', id) }), { ok: true, links: [], locked: true, lockedMessage: FS_MISMATCH }, id);
    assert.deepEqual(service.add(db, staff, { place: placeB('fs-adjustment', id), fileIds: ['f1'] }), { ok: false, reason: 'locked', message: FS_MISMATCH }, id);
  }
  // An unknown entry, malformed ids.
  // Fix round 7 (M-3): an id with a leading zero ('e1:01' would be entry 1, 'e1:05' entry 5) or too large to read back.
  for (const id of ['e1:99', 'e1:', ':1', '1', 'e1:x', 'nope:1', 'e1:1.5', 'e1:01', 'e1:05', 'e1:011', 'e1:0', 'e1:9007199254740993']) {
    assert.equal(service.add(db, staff, { place: placeB('fs-adjustment', id), fileIds: ['f1'] }).reason, 'not-found', id);
  }
  // A person not on the assignment; a posted entry still takes files (its figures do not change).
  assert.equal(service.list(db, ctx('stranger'), { place: a1 }).reason, 'no-access');
  assert.deepEqual(service.add(db, staff, { place: placeB('fs-adjustment', 'e1:11'), fileIds: ['f1'] }).added, ['f1']);
  assert.deepEqual(service.remove(db, staff, { place: a1, fileId: 'f1' }), { ok: true, removed: true });
});

test('batch B, adjustment entry: a locked or final year locks it; a closed assignment too', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f2', 'e1', 'provision.pdf');
  const staff = ctx('staff');
  const a1 = placeB('fs-adjustment', 'e1:1');
  service.add(db, staff, { place: a1, fileIds: ['f1'] });
  db.exec('UPDATE entity_periods SET locked = 1 WHERE id = 1');
  assert.deepEqual(service.add(db, staff, { place: a1, fileIds: ['f2'] }), { ok: false, reason: 'locked', message: FS_YEAR_MESSAGE });
  assert.deepEqual(service.remove(db, staff, { place: a1, fileId: 'f1' }), { ok: false, reason: 'locked', message: FS_YEAR_MESSAGE });
  assert.equal(service.list(db, staff, { place: a1 }).links[0].canRemove, false);
  assert.equal(service.deleteCheck(db, ctx('manager'), { fileId: 'f1' }).reason, 'locked-use');
  db.exec('UPDATE entity_periods SET locked = 0, is_final = 1 WHERE id = 1');
  assert.equal(service.add(db, staff, { place: a1, fileIds: ['f2'] }).reason, 'locked');
  db.exec('UPDATE entity_periods SET is_final = 0 WHERE id = 1');
  assert.deepEqual(service.add(db, staff, { place: a1, fileIds: ['f2'] }).added, ['f2']);
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  assert.deepEqual(service.remove(db, staff, { place: a1, fileId: 'f2' }), { ok: false, reason: 'locked', message: CLOSED_MESSAGE });
});

test('batch B, adjustment entry: deleting the entry or its Trial Balance removes its links in every assignment, only its own', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  db.exec(`INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES ('e5', 'Tax audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES ('e5', 'u-staff', 'staff')`);
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f5', 'e5', 'tax-working.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:1'), fileIds: ['f1'] });
  service.add(db, staff, { place: placeB('fs-adjustment', 'e5:1'), fileIds: ['f5'] });
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:11'), fileIds: ['f1'] });
  // Entry 1 deleted (a draft): its links in both assignments go; entry 11 (whose id ends in 1) keeps its own.
  db.exec('DELETE FROM tb_aje WHERE id = 1');
  assert.equal(linksAtB(db, 'fs-adjustment', 'e1:1'), 0);
  assert.equal(linksAtB(db, 'fs-adjustment', 'e5:1'), 0);
  assert.equal(linksAtB(db, 'fs-adjustment', 'e1:11'), 1);
  assert.equal(count0(db, "SELECT COUNT(*) AS n FROM evidence_files WHERE id IN ('f1', 'f5')"), 2);
  // The Trial Balance deleted: its entries go by cascade, and their links by the trigger.
  db.exec('DELETE FROM trial_balances WHERE id = 1');
  assert.equal(count0(db, "SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'fs-adjustment'"), 0);
  assert.equal(count0(db, "SELECT COUNT(*) AS n FROM evidence_files WHERE id IN ('f1', 'f5')"), 2);
});

test('batch B, adjustment entry: "Import and keep AJEs" copies the links of a carried entry, in each assignment, once', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  db.exec("INSERT INTO trial_balances (id, entity_id, entity_period_id, tb_version) VALUES (3, 1, 1, 2); INSERT INTO tb_aje (id, tb_id, seq, aje_no, status) VALUES (21, 3, 11, 'AJE-011', 'posted')");
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f2', 'e1', 'provision.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:11'), fileIds: ['f1', 'f2'] });
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:1'), fileIds: ['f1'] });
  assert.equal(links.carryFsAdjustmentLinks(db, 11, 21), 2);
  assert.equal(links.carryFsAdjustmentLinks(db, 11, 21), 0, 'no duplicates');
  assert.deepEqual(service.list(db, staff, { place: placeB('fs-adjustment', 'e1:21') }).links.map((l) => l.fileId).sort(), ['f1', 'f2']);
  assert.deepEqual(service.usageOf(db, staff, { fileId: 'f2' }).uses.map((u) => u.label).sort(),
    ['Adjustment entry AJE-011 · Trial Balance 2024-25_v1', 'Adjustment entry AJE-011 · Trial Balance 2024-25_v2']);
  // Entry 1's links are not taken by the copy of entry 11.
  assert.equal(linksAtB(db, 'fs-adjustment', 'e1:1'), 1);
  assert.equal(links.carryFsAdjustmentLinks(db, 'x', 21), 0);
});

test('batch B: the link-removing triggers are made on a new database and on an existing one', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-evlinks-b-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const triggers = ['key_audit_matters_remove_evidence_links', 'tb_aje_remove_evidence_links'];
  const has = (db) => triggers.map((name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name)));
  const fresh = new DatabaseSync(path.join(dir, 'new.db'));
  applySchema(fresh, currentFile);
  assert.deepEqual(has(fresh), [true, true]);
  fresh.close();
  const strip = (sql) => triggers.reduce((text, name) => {
    const start = text.indexOf(`CREATE TRIGGER IF NOT EXISTS ${name}`);
    return start < 0 ? text : text.slice(0, start) + text.slice(text.indexOf('END;', start) + 4);
  }, sql);
  const old = new DatabaseSync(path.join(dir, 'old.db'));
  applySchema(old, (file) => strip(currentFile(file)));
  assert.deepEqual(has(old), [false, false]);
  applySchema(old, currentFile);
  assert.deepEqual(has(old), [true, true]);
  old.close();
});

test('batch B: the kinds of src/lib/reportEvidence.ts are registered in the service', (t) => {
  const { db, service, ctx } = fixture(t);
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'reportEvidence.ts'), 'utf8');
  const kinds = [...source.matchAll(/export const [A-Z_]+_KIND = '([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(kinds, ['key-audit-matter', 'audit-report', 'completion-item', 'engagement-letter', 'fs-adjustment']);
  // A registered kind answers "not-found" for a place that does not exist; an unknown kind would answer "unknown-kind".
  for (const kind of kinds) assert.equal(service.list(db, ctx('staff'), { place: { kind, id: 'x' } }).reason, 'not-found', kind);
});

// ---------------------------------------------------------------------------
// Fix round 6 (user test of the merged state)
// ---------------------------------------------------------------------------

test('fix round 6: usage says where this user may take a file off (list\'s canRemove rule), and whether the assignment is closed', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: box('b1'), fileIds: ['f1'] });
  service.add(db, staff, { place: clause('r1'), fileIds: ['f1'] });
  service.add(db, staff, { place: { kind: 'ae-section', id: 's1' }, fileIds: ['f1'] });
  db.exec("UPDATE audit_program_sections SET locked = 1 WHERE id = 's1'");
  const answer = service.usage(db, staff, { engagementId: 'e1' });
  assert.equal(answer.closed, false);
  assert.equal(answer.closedMessage, null);
  // The line item locked since is listed but not removable; the open box and the draft clause are.
  assert.deepEqual(answer.uses.f1.map((u) => `${u.kind}:${u.id}`).sort(), ['ae-box:b1', 'ae-section:s1', 'tax-clause:r1']);
  assert.deepEqual(answer.removable.f1, ['ae-box:b1', 'tax-clause:r1']);
  // The same rule as list's chips, and a removable place really is removed.
  assert.equal(service.list(db, staff, { place: { kind: 'ae-section', id: 's1' } }).links[0].canRemove, false);
  assert.equal(service.remove(db, staff, { place: clause('r1'), fileId: 'f1' }).removed, true);
  // A closed assignment: nothing removable, and the words of main's rule for the Vault's upload.
  db.exec("UPDATE engagements SET closed_at = '2026-12-01T00:00:00.000Z' WHERE id = 'e1'");
  const closed = service.usage(db, staff, { engagementId: 'e1' });
  assert.equal(closed.closed, true);
  assert.equal(closed.closedMessage, CLOSED_MESSAGE);
  assert.deepEqual(closed.removable, {});
});

test('fix round 6: the converted Form 3CD draft\'s links are removable from the Vault\'s "Used in" (generic rule, nothing special to the draft)', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('manager'), { place: clause('r1'), fileIds: ['f1'] });
  db.exec("UPDATE engagements SET financial_year = '2026-27' WHERE id = 'e1'");
  const answer = service.usage(db, ctx('staff'), { engagementId: 'e1' });
  assert.equal(answer.uses.f1[0].label, 'Clause 21(a) (Form 3CD draft, converted to Form No. 26)');
  assert.deepEqual(answer.removable.f1, ['tax-clause:r1']);
  assert.equal(service.remove(db, ctx('staff'), { place: clause('r1'), fileId: 'f1' }).removed, true);
  assert.deepEqual(service.usage(db, ctx('staff'), { engagementId: 'e1' }).uses, {});
});

const pick = (answer, keys) => Object.fromEntries(keys.map((key) => [key, answer[key]]));

test('fix round 6: list says when a place takes no change now, in the words of the rule (own lock, closed assignment)', (t) => {
  const { db, service, ctx } = fixture(t);
  const staff = ctx('staff');
  assert.deepEqual(pick(service.list(db, staff, { place: box('b1') }), ['locked', 'lockedMessage']), { locked: false, lockedMessage: null });
  assert.deepEqual(pick(service.list(db, staff, { place: box('b2') }), ['locked', 'lockedMessage']), { locked: true, lockedMessage: 'This box is locked.' });
  db.exec("UPDATE engagements SET closed_at = '2026-12-01T00:00:00.000Z' WHERE id = 'e1'");
  assert.deepEqual(pick(service.list(db, staff, { place: box('b1') }), ['locked', 'lockedMessage']), { locked: true, lockedMessage: CLOSED_MESSAGE });
  assert.deepEqual(pick(service.list(db, staff, { place: clause('r1') }), ['locked', 'lockedMessage']), { locked: true, lockedMessage: CLOSED_MESSAGE });
});

test('fix round 6: a tax clause is approved, locked or unlocked only by a Manager, Partner or Admin through the query channel', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const SIGN_OFF = 'Only a Manager, Partner or Admin can approve, lock or unlock a clause.';
  const table = 'tax_audit_clause_responses';
  const where = (id) => ({ whereSql: ' WHERE "id" = ?', params: [id] });
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, ...where(id) });
  // Approving or locking (r1 is a draft).
  for (const data of [{ review_status: 'approved' }, { review_status: 'locked' }, { locked: 1 }, { review_status: 'approved', locked: 1 }]) {
    assert.equal(update('staff', 'r1', data), SIGN_OFF, JSON.stringify(data));
  }
  // Unlocking an approved clause (r2) or a lock flag (r3), as the screen's "Edit" sends it, and as the user test did.
  assert.equal(update('staff', 'r2', { review_status: 'reviewed', locked: 0, unlock_reason: 'x' }), SIGN_OFF);
  assert.equal(update('staff', 'r2', { review_status: 'draft', locked: 0 }), SIGN_OFF);
  assert.equal(update('staff', 'r3', { locked: 0 }), SIGN_OFF);
  // An insert or upsert that seals, or an upsert that unseals.
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: [{ id: 'r9', tax_audit_id: 'ta1', clause_key: 'clause_9', review_status: 'approved' }] }), SIGN_OFF);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'r2', review_status: 'draft', locked: 0 }, onConflict: 'id' }), SIGN_OFF);
  // What Staff does today still passes: prepared and reviewed, answers, a new draft row, a save that leaves the seal as it is.
  assert.equal(update('staff', 'r1', { review_status: 'prepared' }), null);
  assert.equal(update('staff', 'r1', { review_status: 'reviewed', response_json: '{}' }), null);
  assert.equal(update('staff', 'r2', { auditor_remarks_html: '<p>x</p>' }), null, 'not this door\'s business');
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: [{ id: 'r8', tax_audit_id: 'ta1', clause_key: 'clause_8', review_status: 'draft', locked: 0 }] }), null);
  // A Manager, Partner or Admin may approve and reopen.
  for (const who of ['manager', 'partner', 'admin']) {
    assert.equal(update(who, 'r1', { review_status: 'approved', locked: 1 }), null, who);
    assert.equal(update(who, 'r2', { review_status: 'reviewed', locked: 0, unlock_reason: 'x' }), null, who);
  }
  // A row this user may not see is left to main.cjs's own refusal.
  assert.equal(update('stranger', 'r2', { review_status: 'draft', locked: 0 }), null);
  // Deleting an approved or locked clause row: refused for everyone, a Manager included, until it is unlocked.
  addFile('f1', 'e1', 'a.pdf');
  const del = (who, id) => queryChannelRefusal(db, ctx(who), { table, action: 'delete', ...where(id) });
  for (const who of ['staff', 'manager']) assert.equal(del(who, 'r2'), 'This clause is locked.', who);
  db.exec("UPDATE tax_audit_clause_responses SET review_status = 'reviewed', locked = 0 WHERE id = 'r2'");
  assert.equal(del('manager', 'r2'), null, 'after the unlock');
  assert.equal(service.list(db, ctx('staff'), { place: clause('r2') }).ok, true);
});

// ---------------------------------------------------------------------------
// Fix round 7 (batches review I-1, M-5; the Audit Execution ruling on unlocking a box).
// ---------------------------------------------------------------------------

test('fix round 7 (I-1): a locked review note is not deleted through the query channel, by anyone; an unlocked one is', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  db.exec(`INSERT INTO review_notes (id, engagement_id, title, content, status, locked, created_by) VALUES
    ('rn3', 'e1', 'Approved note', 'Invented.', 'resolved', 1, 'u-manager'),
    ('rn4', 'e1', 'Cleared note', 'Invented.', 'resolved', 0, 'u-manager')`);
  addFile('f1', 'e1', 'bank-rec.pdf');
  db.prepare(`INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id, created_by)
    VALUES ('e1', 'f1', 'review-note', 'rn3', 'u-manager')`).run();
  const del = (who, whereSql, params) => queryChannelRefusal(db, ctx(who), { table: 'review_notes', action: 'delete', whereSql, params });
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    assert.equal(del(who, ' WHERE "id" = ?', ['rn3']), 'This review note is locked after approval.', who);
  }
  // A filter that takes a locked note with others is refused whole.
  assert.equal(del('manager', ' WHERE "engagement_id" = ?', ['e1']), 'This review note is locked after approval.');
  // An unlocked note, and a cleared one (the screen deletes those), are left to main.cjs.
  assert.equal(del('manager', ' WHERE "id" = ?', ['rn1']), null);
  assert.equal(del('manager', ' WHERE "id" = ?', ['rn4']), null);
  // A note this user may not see is left to main.cjs's own refusal.
  assert.equal(del('staff', ' WHERE "id" = ?', ['rn9']), null);
  // The locked note's link is still there.
  assert.equal(service.list(db, ctx('staff'), { place: placeA('review-note', 'rn3') }).links.length, 1);
});

test('fix round 7 (M-5): only a Manager, Partner or Admin unlocks a review note through the query channel', (t) => {
  const { db, ctx } = batchAFixture(t);
  const UNLOCK = 'Only a Manager, Partner or Admin can unlock this review note.';
  db.exec(`INSERT INTO review_notes (id, engagement_id, title, content, status, locked, created_by) VALUES
    ('rn3', 'e1', 'Approved note', 'Invented.', 'responded', 1, 'u-staff'),
    ('rn4', 'e1', 'Cleared note', 'Invented.', 'resolved', 0, 'u-manager')`);
  const table = 'review_notes';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  // The screen's own unlock (useReviewNotes unlockNote), and a bare one; by Staff, even the note's author.
  assert.equal(update('staff', 'rn3', { locked: 0, unlock_reason: 'x', approval_stage: 'reviewed' }), UNLOCK);
  assert.equal(update('staff', 'rn3', { locked: false }), UNLOCK);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'rn3', locked: 0 }, onConflict: 'id' }), UNLOCK);
  for (const who of ['manager', 'partner', 'admin']) {
    assert.equal(update(who, 'rn3', { locked: 0, unlock_reason: 'x', approval_stage: 'reviewed' }), null, who);
  }
  // What the team does today still passes: respond, clear, reopen a cleared note (Audit Execution's comments), lock.
  assert.equal(update('staff', 'rn1', { response: 'Attached.', status: 'responded' }), null);
  assert.equal(update('staff', 'rn2', { status: 'resolved', resolved_by: 'u-staff' }), null);
  assert.equal(update('staff', 'rn4', { status: 'open', resolved_at: null, resolved_by: null }), null);
  // T-143 lane A follow-up: locking is approving (useReviewNotes approveNote), so Staff no longer lock (next test).
  assert.equal(update('manager', 'rn1', { locked: 1 }), null);
  // T-143 closing wave (D-4): a locked note takes no other change, from anyone.
  assert.equal(update('staff', 'rn3', { content: 'Edited.' }), 'This review note is locked after approval.');
  // A note this user may not see is left to main.cjs's own refusal.
  assert.equal(update('staff', 'rn9', { locked: 0 }), null);
});

test('T-143 lane A follow-up: only who the screen lets approve a review note (Manager, Partner or Admin) locks it through the query channel', (t) => {
  const { db, ctx, service } = batchAFixture(t);
  const LOCK = 'Only a Manager, Partner or Admin can approve and lock this review note.';
  db.exec(`INSERT INTO review_notes (id, engagement_id, title, content, status, locked, created_by) VALUES
    ('rn3', 'e1', 'Approved note', 'Invented.', 'responded', 1, 'u-staff')`);
  const table = 'review_notes';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  // The screen's approve (useReviewNotes approveNote), and a bare lock, by Staff: refused; insert or upsert likewise.
  assert.equal(update('staff', 'rn1', { approval_stage: 'approved', locked: 1 }), LOCK);
  assert.equal(update('staff', 'rn1', { locked: true }), LOCK);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'rn1', locked: 1 }, onConflict: 'id' }), LOCK);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: { id: 'rn8', engagement_id: 'e1', title: 'x', content: 'x', locked: 1 } }), LOCK);
  // T-143 fix round 1 (M-5): an Admin counts as a Partner, on screen (useReviewNotes canApprove) and here.
  assert.equal(update('manager', 'rn1', { approval_stage: 'approved', locked: 1 }), null);
  assert.equal(update('partner', 'rn1', { approval_stage: 'approved', locked: 1 }), null);
  assert.equal(update('admin', 'rn1', { approval_stage: 'approved', locked: 1 }), null);
  // Fix round 1 (M-1): any value the screen reads as locked (Boolean(Number(...))) is a lock here too.
  for (const locked of [2, -1, '2', 'true', true]) assert.equal(update('staff', 'rn1', { locked }), LOCK, String(locked));
  // Not a lock: a new unlocked note, other changes. (A locked note written again is refused: closing wave D-4.)
  assert.equal(update('staff', 'rn3', { content: 'Edited.' }), 'This review note is locked after approval.');
  assert.equal(update('staff', 'rn1', { response: 'Attached.', status: 'responded' }), null);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: { id: 'rn8', engagement_id: 'e1', title: 'x', content: 'x' } }), null);
  // Unlocking stays Manager and above, as before.
  assert.equal(update('staff', 'rn3', { locked: 0 }), 'Only a Manager, Partner or Admin can unlock this review note.');
  assert.equal(update('admin', 'rn3', { locked: 0 }), null);
  // Fix round 1 (M-1): a note stored with another non-zero value is locked: Staff do not unlock it, nor delete it, and
  // its files take no change.
  db.exec("UPDATE review_notes SET locked = 2 WHERE id = 'rn3'");
  assert.equal(update('staff', 'rn3', { locked: 0 }), 'Only a Manager, Partner or Admin can unlock this review note.');
  assert.equal(update('staff', 'rn3', { locked: '' }), 'Only a Manager, Partner or Admin can unlock this review note.');
  assert.equal(queryChannelRefusal(db, ctx('admin'), { table, action: 'delete', whereSql: ' WHERE "id" = ?', params: ['rn3'] }), 'This review note is locked after approval.');
  assert.equal(service.list(db, ctx('staff'), { place: { kind: 'review-note', id: 'rn3' } }).locked, true);
});

test('T-143 closing wave (D-4): a locked review note takes no change through the query channel but its unlock; review and approval are for an approver', (t) => {
  const { db, ctx } = batchAFixture(t);
  const LOCKED = 'This review note is locked after approval.';
  const APPROVE = 'Only a Manager, Partner or Admin can mark a review note as reviewed or approve it.';
  const UNLOCK = 'Only a Manager, Partner or Admin can unlock this review note.';
  db.exec(`INSERT INTO review_notes (id, engagement_id, title, content, status, locked, approval_stage, created_by) VALUES
    ('rn3', 'e1', 'Approved note', 'Invented.', 'responded', 1, 'approved', 'u-staff')`);
  const table = 'review_notes';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  // The user test's writes on an approved, locked note: refused for Staff, and for everyone else too.
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    for (const data of [{ approval_stage: 'draft' }, { status: 'resolved' }, { content: 'Changed through the channel.' },
      { response: 'x', status: 'responded' }, { approval_stage: 'approved', locked: 1 }, { title: 'Renamed' }]) {
      assert.equal(update(who, 'rn3', data), LOCKED, `${who} ${JSON.stringify(data)}`);
    }
    assert.equal(queryChannelRefusal(db, ctx(who), { table, action: 'upsert', data: { id: 'rn3', content: 'x' }, onConflict: 'id' }), LOCKED, who);
  }
  // A filter that takes the locked note with others is refused whole.
  assert.equal(queryChannelRefusal(db, ctx('manager'), { table, action: 'update', data: { priority: 'low' }, whereSql: ' WHERE "engagement_id" = ?', params: ['e1'] }), LOCKED);
  // The unlock itself (useReviewNotes unlockNote) by an approver passes; by Staff it is refused; an unlock that also
  // changes the note's text is not an unlock.
  const unlock = { locked: 0, unlock_reason: 'Reopened', approval_stage: 'reviewed' };
  assert.equal(update('staff', 'rn3', unlock), UNLOCK);
  for (const who of ['manager', 'partner', 'admin']) assert.equal(update(who, 'rn3', unlock), null, who);
  assert.equal(update('manager', 'rn3', { ...unlock, content: 'Changed while unlocking.' }), LOCKED);
  assert.equal(update('manager', 'rn3', { locked: 0, approval_stage: 'approved' }), LOCKED, 'an unlock leaves it unapproved');
  // Not locked: marking reviewed or approved is for an approver, as on screen (canReview, canApprove), by any write.
  assert.equal(update('staff', 'rn1', { approval_stage: 'approved' }), APPROVE);
  assert.equal(update('staff', 'rn1', { approval_stage: 'reviewed' }), APPROVE);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'rn1', approval_stage: 'approved' }, onConflict: 'id' }), APPROVE);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: { id: 'rn8', engagement_id: 'e1', title: 'x', content: 'x', approval_stage: 'approved' } }), APPROVE);
  for (const who of ['manager', 'partner', 'admin']) {
    assert.equal(update(who, 'rn1', { approval_stage: 'reviewed' }), null, who);
    assert.equal(update(who, 'rn1', { approval_stage: 'approved', locked: 1 }), null, who);
  }
  // What Staff does on screen to a note that is not locked still passes: prepare, respond, clear, reopen, edit.
  assert.equal(update('staff', 'rn1', { approval_stage: 'prepared' }), null);
  assert.equal(update('staff', 'rn1', { response: 'Attached.', status: 'responded' }), null);
  assert.equal(update('staff', 'rn1', { status: 'resolved', resolved_by: 'u-staff' }), null);
  assert.equal(update('staff', 'rn1', { status: 'open', response: null, resolved_at: null, resolved_by: null }), null);
  assert.equal(update('staff', 'rn1', { content: 'Edited.' }), null);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert', data: { id: 'rn8', engagement_id: 'e1', title: 'x', content: 'x' } }), null);
  // Staff writing the stage a note already has is not a new approval.
  db.exec("UPDATE review_notes SET approval_stage = 'reviewed' WHERE id = 'rn1'");
  assert.equal(update('staff', 'rn1', { approval_stage: 'reviewed', content: 'Edited.' }), null);
  // Delete of a locked note stays refused for everyone (fix round 7).
  for (const who of ['staff', 'admin']) {
    assert.equal(queryChannelRefusal(db, ctx(who), { table, action: 'delete', whereSql: ' WHERE "id" = ?', params: ['rn3'] }), LOCKED, who);
  }
});

test('T-143 closing wave (D-5): a box, a line item and a box\'s comment are named in words, never by an id', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'support.pdf');
  const manager = ctx('manager');
  // A comment raised from box b1 (title "Box: <id>", as Audit Execution stores it), approved and locked.
  db.exec(`INSERT INTO review_notes (id, engagement_id, title, content, status, locked, created_by) VALUES
    ('rnb', 'e1', 'Box: b1', 'Invented comment.', 'open', 0, 'u-manager'),
    ('rng', 'e1', 'Box: gone-box', 'Invented comment.', 'open', 0, 'u-manager')`);
  service.add(db, manager, { place: placeA('review-note', 'rnb'), fileIds: ['f1'] });
  service.add(db, manager, { place: placeA('review-note', 'rng'), fileIds: ['f1'] });
  const uses = () => service.usageOf(db, manager, { fileId: 'f1' }).uses;
  const noteUse = () => uses().find((use) => use.id === 'rnb');
  assert.equal(noteUse().label, 'Comment on Trade receivables › Test of details');
  assert.equal(noteUse().route, `/review-notes?search=${encodeURIComponent('Trade receivables › Test of details')}`);
  assert.equal(uses().find((use) => use.id === 'rng').label, 'Comment on a box that no longer exists');
  db.exec("UPDATE review_notes SET locked = 1 WHERE id = 'rnb'");
  const check = service.deleteCheck(db, ctx('admin'), { fileId: 'f1' });
  assert.equal(check.message, 'This file cannot be deleted yet. Review Notes · Comment on Trade receivables › Test of details: this review note is locked after approval.');
  // Nothing anywhere in these answers is a box's id.
  assert.doesNotMatch(JSON.stringify([uses().map((use) => use.label), check.message]), /b1|Box: /);
  // A box with an older title shows the screen's name for it; a box or line item with no name is named by its place.
  db.exec("UPDATE audit_program_boxes SET header = 'Working Paper Reference' WHERE id = 'b1'");
  assert.equal(noteUse().label, 'Comment on Trade receivables › Source of Working');
  db.exec("UPDATE audit_program_boxes SET header = '  ', locked = 0 WHERE id = 'b2'");
  db.exec("UPDATE audit_program_sections SET name = '' WHERE id = 's1'");
  service.add(db, manager, { place: { kind: 'ae-box', id: 'b2' }, fileIds: ['f1'] });
  service.add(db, manager, { place: { kind: 'ae-section', id: 's1' }, fileIds: ['f1'] });
  assert.equal(uses().find((use) => use.kind === 'ae-box' && use.id === 'b2')?.label, 'Line item 1 · Box 2');
  assert.equal(uses().find((use) => use.kind === 'ae-section')?.label, 'Line item 1');
  assert.equal(noteUse().label, 'Comment on Line item 1 › Source of Working');
});

test('T-143 closing wave (D-5): the service renames older box titles exactly as the screen does', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'types', 'auditExecution.ts'), 'utf8');
  const block = /LEGACY_BOX_HEADER_MAP[^{]*\{([^}]*)\}/.exec(source)?.[1] ?? '';
  const screen = Object.fromEntries([...block.matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
  const service = fs.readFileSync(path.join(__dirname, '..', 'electron', 'evidence-links.cjs'), 'utf8');
  const own = /const LEGACY_BOX_HEADERS = \{([^}]*)\}/.exec(service)?.[1] ?? '';
  const mine = Object.fromEntries([...own.matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
  assert.ok(Object.keys(screen).length >= 5);
  assert.deepEqual(mine, screen);
});

test('fix round 7 (Audit Execution ruling): only a Manager, Partner or Admin unlocks a box through the query channel', (t) => {
  const { db, ctx } = fixture(t);
  const UNLOCK = 'Only a Manager, Partner or Admin can unlock this box.';
  const table = 'audit_program_boxes';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  // useAuditExecution toggleBoxLock sends { locked: false } (b2 is locked).
  assert.equal(update('staff', 'b2', { locked: false }), UNLOCK);
  assert.equal(update('staff', 'b2', { locked: 0 }), UNLOCK);
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'b2', locked: 0 }, onConflict: 'id' }), UNLOCK);
  for (const who of ['manager', 'partner', 'admin']) assert.equal(update(who, 'b2', { locked: false }), null, who);
  // Every other writer of useAuditExecution.ts still passes for Staff: lock, status, text and header, order, new boxes.
  assert.equal(update('staff', 'b1', { locked: true }), null);
  assert.equal(update('staff', 'b1', { status: 'complete' }), null);
  assert.equal(update('staff', 'b1', { content: '<p>Done</p>', header: 'Test of details' }), null);
  assert.equal(update('staff', 'b2', { order: 3 }), null);
  assert.equal(update('staff', 'b2', { locked: true }), null, 'locking a locked box again');
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'insert',
    data: [{ section_id: 's1', header: 'New box', content: '', order: 2, status: 'not-commenced', locked: false, created_by: 'u-staff' }] }), null);
  // A filter that takes a locked box with others is refused whole; a box this user may not see is left to main.cjs.
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'update', data: { locked: false }, whereSql: ' WHERE "section_id" = ?', params: ['s1'] }), UNLOCK);
  assert.equal(update('staff', 'b9', { locked: false }), null);
});

// ---------------------------------------------------------------------------
// Fix round 8 (second user test) and plan step 15 (Global Search, labels).
// ---------------------------------------------------------------------------

test('fix round 8: below Manager no lock field of an approved or locked tax clause changes, even when it stays sealed', (t) => {
  const { db, ctx } = fixture(t);
  const SIGN_OFF = 'Only a Manager, Partner or Admin can approve, lock or unlock a clause.';
  const table = 'tax_audit_clause_responses';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  db.exec("UPDATE tax_audit_clause_responses SET locked = 1 WHERE id = 'r2'");
  // r2: approved and locked. `{ locked: 0 }` alone leaves it sealed by its status: still refused (the user test's case).
  for (const data of [{ locked: 0 }, { locked: false }, { review_status: 'locked' }, { approved_by: 'u-staff' }, { approved_at: '2026-12-05T00:00:00Z' },
    { locked_by: 'u-staff' }, { locked_at: '2026-12-05T00:00:00Z' }, { unlock_reason: 'x' }]) {
    assert.equal(update('staff', 'r2', data), SIGN_OFF, JSON.stringify(data));
  }
  assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id: 'r2', locked: 0 }, onConflict: 'id' }), SIGN_OFF);
  // r3: locked by its flag (status prepared): a status change is a lock field too.
  assert.equal(update('staff', 'r3', { review_status: 'reviewed' }), SIGN_OFF);
  // Saving the same values again, or another column, is not this door's business; nor a draft clause's own fields.
  assert.equal(update('staff', 'r2', { locked: 1, review_status: 'approved' }), null);
  assert.equal(update('staff', 'r2', { auditor_remarks_html: '<p>x</p>' }), null);
  assert.equal(update('staff', 'r1', { review_status: 'reviewed', unlock_reason: null }), null);
  for (const who of ['manager', 'partner', 'admin']) assert.equal(update(who, 'r2', { locked: 0 }), null, who);
});

test('fix round 8: a cleared review note is finished, not locked: its files wait while it is cleared and come back when it is reopened', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'reconciliation.pdf');
  addFile('f2', 'e1', 'later.pdf');
  const staff = ctx('staff');
  const note = placeA('review-note', 'rn1');
  service.add(db, staff, { place: note, fileIds: ['f1'] });
  db.exec("UPDATE review_notes SET status = 'resolved' WHERE id = 'rn1'");
  assert.deepEqual(service.add(db, staff, { place: note, fileIds: ['f2'] }),
    { ok: false, reason: 'locked', message: 'This review note is cleared. Its files can be changed again once it is reopened.' });
  // Reopening is the team's (Audit Execution's comments do it): the query channel lets Staff reopen it...
  assert.equal(queryChannelRefusal(db, staff, { table: 'review_notes', action: 'update', data: { status: 'open', resolved_at: null, resolved_by: null },
    whereSql: ' WHERE "id" = ?', params: ['rn1'] }), null);
  db.exec("UPDATE review_notes SET status = 'open' WHERE id = 'rn1'");
  // ...and its files can be changed again.
  assert.deepEqual(service.add(db, staff, { place: note, fileIds: ['f2'] }).added, ['f2']);
  // `locked` is the note's lock: Staff does not lift it.
  db.exec("UPDATE review_notes SET locked = 1 WHERE id = 'rn1'");
  assert.equal(queryChannelRefusal(db, staff, { table: 'review_notes', action: 'update', data: { locked: 0 }, whereSql: ' WHERE "id" = ?', params: ['rn1'] }),
    'Only a Manager, Partner or Admin can unlock this review note.');
});

/** Every place kind electron/evidence-links.cjs registers, read from its source (so a new kind must be added here). */
function registeredKinds() {
  const source = fs.readFileSync(path.join(ROOT, 'electron', 'evidence-links.cjs'), 'utf8');
  return [...source.matchAll(/^registerPlaceKind\(\{ kind: '([a-z0-9-]+)'/gm)].map((m) => m[1]).sort();
}

test('step 15: a file used in a place of every registered kind is found by Global Search with each place, in the service\'s words and routes', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  const { searchAll } = require('../electron/global-search.cjs');
  // As start-up's migrations: a deleted assignment has deleted_at set (Global Search skips it).
  if (!db.prepare('PRAGMA table_info(engagements)').all().some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE engagements ADD COLUMN deleted_at TEXT');
  db.exec(`
    INSERT INTO audit_report_setup (id, engagement_id, created_by, locked, report_status) VALUES ('ars1', 'e1', 'u-admin', 0, 'draft');
    INSERT INTO caro_clause_responses (id, engagement_id, clause_id, answers, conclusion_text, created_by) VALUES
      ('cr1', 'e1', '3(i)(a)(A)', '{"answer":"yes"}', '', 'u-staff');`);
  addKams(db);
  addAdjustments(db);
  addFile('f1', 'e1', 'Invented bank confirmation.pdf');
  const staff = ctx('staff');
  const places = [
    ['ae-program', 'p1'], ['ae-section', 's1'], ['ae-box', 'b1'], ['tax-clause', 'r1'], ['caro-clause', 'cr1'],
    ['appointment-doc', `e1:${screenAppointmentSlots()[0]}`], ['form-3ca-doc', 'e1'],
    ['review-note', 'rn1'], ['audit-risk', 'rk1'], ['materiality', 'ma1'], ['misstatement', 'ms1'], ['compliance-item', 'ca1:AOC-2 (RPT)'],
    ['key-audit-matter', 'k1'], ['audit-report', 'e1'], ['completion-item', 'e1:summary_memo'], ['engagement-letter', 'e1'], ['fs-adjustment', 'e1:1'],
  ];
  assert.deepEqual([...new Set(places.map(([kind]) => kind))].sort(), registeredKinds(), 'one place of every registered kind');
  for (const [kind, id] of places) assert.deepEqual(service.add(db, staff, { place: { kind, id }, fileIds: ['f1'] }).added, ['f1'], `${kind}:${id}`);

  const uses = service.usageOf(db, staff, { fileId: 'f1' }).uses;
  assert.equal(uses.length, places.length);
  // In words: a module and a place name, never the kind or the record's id; and a route that opens it.
  for (const use of uses) {
    assert.ok(use.module && use.label && use.route.startsWith('/'), `${use.kind}:${use.id}`);
    assert.ok(!use.label.includes(use.kind) && !use.label.includes(use.id), `${use.kind}: ${use.label}`);
  }
  // The CARO clause opens the Audit Report screen at its CARO tab (step 15).
  assert.match(uses.find((use) => use.kind === 'caro-clause').route, /^\/audit-report\?tab=caro\b/);

  const found = searchAll(db, staff, 'bank confirmation');
  const hit = found.files.find((file) => file.id === 'f1');
  assert.ok(hit, 'the file is found');
  assert.deepEqual(hit.uses, uses.map(({ kind, id, module, label, route }) => ({ kind, id, module, label, route })));
  // Someone who may not open the assignment finds neither the file nor its places.
  assert.equal(searchAll(db, ctx('stranger'), 'bank confirmation').files.some((file) => file.id === 'f1'), false);
  // A file used nowhere carries no places.
  addFile('f2', 'e1', 'Invented bank letter.pdf');
  assert.equal(searchAll(db, staff, 'bank letter').files.find((file) => file.id === 'f2').uses, undefined);
});

// ---------------------------------------------------------------------------
// Final fix wave (whole-branch review C-1): a record that holds evidence never moves, with its files, to another
// record or assignment through the query channel; a use elsewhere or unresolved blocks a Vault delete.
// ---------------------------------------------------------------------------

/** Staff (and a Manager) on two assignments, e1 and e3, each with a programme, a line item and a tax audit. */
function twoAssignmentFixture(t) {
  const fx = fixture(t);
  fx.db.exec(`
    INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES ('e3', 'Tax audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES ('e3', 'u-staff', 'staff'), ('e3', 'u-manager', 'manager');
    INSERT INTO audit_programs_new (id, engagement_id, name, created_by) VALUES ('p3', 'e3', 'Third programme', 'u-admin');
    INSERT INTO audit_program_sections (id, audit_program_id, name, locked) VALUES ('s3', 'p3', 'Cash', 0);
    INSERT INTO audit_program_boxes (id, section_id, header, locked, created_by) VALUES ('b3', 's3', 'Bank', 0, 'u-admin');
    INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('ta3', 'e3', '${FORM3CD}');
  `);
  /** main.cjs sqlite-query, update and upsert of an existing row: its checks in the same order. */
  const write = (who, table, action, id, data) => {
    const context = fx.ctx(who);
    if (!authorization.canAccessTable(context, table, 'update')) return 'access';
    const refusal = queryChannelRefusal(fx.db, context, action === 'upsert'
      ? { table, action, data: { id, ...data }, onConflict: 'id' }
      : { table, action, data, whereSql: ' WHERE "id" = ?', params: [id] });
    if (refusal) return refusal;
    const row = fx.db.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id);
    const clean = action === 'upsert' ? { id, ...data } : data;
    if (!authorization.rowIsAuthorized(fx.db, context, table, row) || authorization.isProtectedUpdate(table, context, clean, row)
      || !authorization.rowIsAuthorized(fx.db, context, table, { ...row, ...clean })) return 'protected';
    return null;
  };
  return { ...fx, write };
}

test('final fix wave (C-1 a): Staff on two assignments cannot move a box, a line item, a programme or a clause to the other one', (t) => {
  const { db, service, addFile, ctx, write } = twoAssignmentFixture(t);
  addFile('fA', 'e1', 'confirm.pdf');
  addFile('fB', 'e1', 'loan.pdf');
  assert.equal(service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['fA'] }).ok, true);
  assert.equal(service.add(db, ctx('staff'), { place: clause('r1'), fileIds: ['fB'] }).ok, true);
  // A Manager signs off: the box is locked and the clause approved (r2 already is).
  db.exec("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b1'; UPDATE tax_audit_clause_responses SET review_status = 'approved', locked = 1 WHERE id = 'r1'");
  const moves = [
    ['audit_program_boxes', 'b1', { section_id: 's3' }],
    ['audit_program_sections', 's1', { audit_program_id: 'p3' }],
    ['audit_programs_new', 'p1', { engagement_id: 'e3' }],
    ['tax_audit_clause_responses', 'r1', { tax_audit_id: 'ta3' }],
    ['audit_program_attachments', null, { audit_program_id: 'p3' }],
  ];
  const attachmentId = db.prepare("SELECT id FROM audit_program_attachments WHERE box_id = 'b1'").get().id;
  for (const [table, id, data] of moves) {
    for (const who of ['staff', 'manager', 'admin']) {
      for (const action of ['update', 'upsert']) {
        assert.notEqual(write(who, table, action, id ?? attachmentId, data), null, `${who} ${action} ${table} ${JSON.stringify(data)}`);
      }
    }
  }
  // Nothing moved; the files are still used in their locked places, so the Vault delete is still refused.
  assert.equal(db.prepare("SELECT section_id FROM audit_program_boxes WHERE id = 'b1'").get().section_id, 's1');
  for (const fileId of ['fA', 'fB']) assert.equal(service.deleteCheck(db, ctx('manager'), { fileId }).reason, 'locked-use', fileId);
  // What the screens do still passes: a box keeps its line item, a clause its tax audit, when they are sent unchanged.
  assert.equal(write('manager', 'audit_program_boxes', 'update', 'b9', { section_id: 's9', header: 'Other box (edited)' }), null);
  assert.equal(write('manager', 'tax_audit_clause_responses', 'update', 'r1', { tax_audit_id: 'ta1', auditor_remarks_html: '<p>x</p>' }), null);
});

// T-143 lane A: no attachment is written through the query channel any more, so no move at all (was: within its execution).
test('final fix wave (C-1 a): an attachment does not move through the query channel, within its execution or to another', (t) => {
  const { db, service, addFile, ctx, write } = twoAssignmentFixture(t);
  db.exec("INSERT INTO audit_program_boxes (id, section_id, header, locked, created_by) VALUES ('b4', 's1', 'Cut-off', 0, 'u-admin')");
  addFile('fA', 'e1', 'confirm.pdf');
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['fA'] });
  const attachmentId = db.prepare("SELECT id FROM audit_program_attachments WHERE box_id = 'b1'").get().id;
  assert.equal(write('staff', 'audit_program_attachments', 'update', attachmentId, { box_id: 'b4' }), 'access');
  assert.notEqual(write('staff', 'audit_program_attachments', 'update', attachmentId, { section_id: 's3', box_id: 'b3' }), null);});

test('final fix wave (C-1 b): the reviewer\'s path, a forged use in another assignment blocks the delete and is not removed from there', (t) => {
  const { db, service, addFile, ctx, count } = twoAssignmentFixture(t);
  addFile('fA', 'e1', 'confirm.pdf');
  // Rows as a move before this wave would have left them: e1's file linked to a box and a clause of e3.
  db.prepare("INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id) VALUES ('e3', 'fA', 'review-note', 'rnX')").run();
  db.prepare("INSERT INTO audit_program_attachments (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by) VALUES ('p3', 's3', 'b3', 'confirm.pdf', ?, 'x', 1, 'u-admin')")
    .run(db.prepare("SELECT file_path FROM evidence_files WHERE id = 'fA'").get().file_path);
  const check = service.deleteCheck(db, ctx('manager'), { fileId: 'fA' });
  assert.equal(check.reason, 'locked-use');
  // The review note rnX is absent by id: it points nowhere and is not locked; the other assignment's box blocks.
  assert.match(check.message, /Audit Execution · Another assignment: this record is in another assignment/);
  assert.ok(check.uses.filter((use) => use.kind === 'ae-box').every((use) => use.locked && !use.route));
  assert.equal(service.deleteFile(db, ctx('admin'), { fileId: 'fA', shownUses: keysOf(check.uses) }).reason, 'locked-use');
  assert.equal(service.remove(db, ctx('manager'), { place: box('b3'), fileId: 'fA' }).message, MESSAGES.strayLink);
  assert.equal(count("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'fA'"), 1);
  assert.equal(count('SELECT COUNT(*) AS n FROM audit_program_attachments'), 1);
});

test('final fix wave (I-1, M-5): file-save never writes over a Vault file, a sealed or linked one, or over 50 MB', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const fresh = addFile('f1', 'e1', 'fresh.pdf', { bytes: false });
  const linked = addFile('f2', 'e1', 'linked.pdf', { bytes: false });
  const sealed = addFile('f3', 'e1', 'sealed.pdf', { bytes: false, extra: { locked: 1 } });
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f2'] });
  // The upload's own first write.
  assert.equal(links.fileSaveRefusal(db, 'evidence', fresh.filePath, { exists: false, size: 10 }), null);
  // Bytes already there: refused, draft and unlinked included (a new version is a new file).
  assert.equal(links.fileSaveRefusal(db, 'evidence', fresh.filePath, { exists: true, size: 10 }), MESSAGES.noReplace);
  assert.equal(links.fileSaveRefusal(db, 'evidence', linked.filePath, { exists: false, size: 10 }), MESSAGES.noReplace);
  assert.equal(links.fileSaveRefusal(db, 'evidence', sealed.filePath, { exists: false, size: 10 }), authorization.SEALED_EVIDENCE_MESSAGE || MESSAGES.sealedChange);
  assert.equal(links.fileSaveRefusal(db, 'evidence', fresh.filePath, { exists: false, size: 50 * 1024 * 1024 + 1 }), MESSAGES.tooLarge);
  // main.cjs: file-save asks this before it writes, and writes only a new file; file-delete refuses the Vault's bucket.
  const main = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8');
  const save = main.slice(main.indexOf("ipcMain.handle('file-save'"), main.indexOf("ipcMain.handle('app:exportFile'"));
  assert.match(save, /fileSaveRefusal\(/);
  assert.match(save, /writeFileSync\(resolved, bytes, \{ flag: 'wx' \}\)/);
  const del = main.slice(main.indexOf("ipcMain.handle('file-delete'"), main.indexOf("ipcMain.handle('evidence-upload-rollback'"));
  assert.match(del, /if \(bucket === 'evidence'\) throw new Error\(require\('\.\/evidence-links\.cjs'\)\.MESSAGES\.deleteInVault\)/);
  assert.ok(del.indexOf("bucket === 'evidence'") < del.indexOf('resolveEvidenceFile'), 'refused before anything is looked up');
});

test('final fix wave (M-1): through the query channel a file is attached once per place, and nothing changes in a locked box', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  const f = addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] });
  const row = (over = {}) => ({ audit_program_id: 'p1', section_id: 's1', box_id: 'b1', file_name: 'a.pdf', file_path: f.filePath, file_type: 'x', file_size: 1, uploaded_by: 'u-staff', ...over });
  const refusal = (action, data, extra = {}) => queryChannelRefusal(db, ctx('staff'), { table: 'audit_program_attachments', action, data, ...extra });
  assert.equal(refusal('insert', row()), MESSAGES.alreadyHere);
  db.exec("INSERT INTO audit_program_boxes (id, section_id, header, locked, created_by) VALUES ('b4', 's1', 'Cut-off', 0, 'u-admin')");
  assert.equal(refusal('insert', row({ box_id: 'b4' })), null, 'another box of the same line item');
  const id = db.prepare("SELECT id FROM audit_program_attachments WHERE box_id = 'b1'").get().id;
  const where = { whereSql: ' WHERE "id" = ?', params: [id] };
  assert.equal(refusal('update', { description: 'Signed copy' }, where), null, 'an open box');
  db.exec("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b1'");
  assert.equal(refusal('update', { description: 'Signed copy' }, where), lockedMessageOfBox());
  assert.equal(refusal('update', { file_name: 'renamed.pdf' }, where), lockedMessageOfBox());
  function lockedMessageOfBox() { return service.list(db, ctx('staff'), { place: box('b1') }).lockedMessage; }
});

test('final fix wave (I-3): an entry a closed assignment holds files for is not deleted, nor its Trial Balance; the carry adds nothing there', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  db.exec(require('../electron/db-migrations.cjs').CLOSED_ASSIGNMENT_AJE_GUARD);
  addAdjustments(db);
  db.exec(`INSERT INTO engagements (id, name, client_id, client_name, financial_year) VALUES ('e5', 'Tax audit 2024-25', 'c1', 'Invented Traders Ltd', '2024-25');
    INSERT INTO engagement_assignments (engagement_id, user_id, role) VALUES ('e5', 'u-staff', 'staff')`);
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f5', 'e5', 'tax-working.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:1'), fileIds: ['f1'] });
  service.add(db, staff, { place: placeB('fs-adjustment', 'e5:11'), fileIds: ['f5'] });
  service.add(db, staff, { place: placeB('fs-adjustment', 'e1:11'), fileIds: ['f1'] });
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  // The draft entry and the Trial Balance: refused while closed e1 links to them; every link stays.
  assert.throws(() => db.exec('DELETE FROM tb_aje WHERE id = 1'), /A closed assignment holds files for this adjustment entry/);
  assert.throws(() => db.exec('DELETE FROM trial_balances WHERE id = 1'), /A closed assignment holds files for this adjustment entry/);
  assert.equal(count0(db, "SELECT COUNT(*) AS n FROM evidence_file_links WHERE place_kind = 'fs-adjustment'"), 3);
  // "Import and keep AJEs": the open assignment's links are copied, the closed one's are not.
  db.exec("INSERT INTO trial_balances (id, entity_id, entity_period_id, tb_version) VALUES (3, 1, 1, 2); INSERT INTO tb_aje (id, tb_id, seq, aje_no, status) VALUES (21, 3, 11, 'AJE-011', 'posted')");
  assert.equal(links.carryFsAdjustmentLinks(db, 11, 21), 1);
  assert.equal(linksAtB(db, 'fs-adjustment', 'e5:21'), 1);
  assert.equal(linksAtB(db, 'fs-adjustment', 'e1:21'), 0);
  // Reopened: the entry is deleted as before, its links with it.
  db.exec("UPDATE engagements SET closed_at = NULL WHERE id = 'e1'");
  db.exec('DELETE FROM tb_aje WHERE id = 1');
  assert.equal(linksAtB(db, 'fs-adjustment', 'e1:1'), 0);
});

test('final fix wave (I-3): every other trigger that removes links is on a record main.cjs keeps read only on a closed assignment', (t) => {
  const { db, ctx } = fixture(t);
  const { lockedWrite } = require('../electron/engagement-locks.cjs');
  db.exec("UPDATE engagements SET closed_at = '2026-12-05T10:00:00Z' WHERE id = 'e1'");
  const schema = ['04_audit_report_tables.sql', '13_engagement_records.sql'].map(currentFile).join('\n');
  const tables = [...schema.matchAll(/CREATE TRIGGER IF NOT EXISTS \w+_remove_evidence_links\s+AFTER DELETE ON (\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...tables].sort(), ['caro_clause_responses', 'compliance_applicability', 'engagement_records', 'key_audit_matters',
    'materiality_risk_assessment', 'review_notes', 'risks']);
  // main.cjs's delete runs lockedWrite(row, null) on each row first: refused on a closed assignment, for everyone.
  for (const table of tables) {
    const row = { id: 'x1', engagement_id: 'e1', record_type: 'misstatement' };
    for (const who of ['staff', 'admin']) assert.equal(lockedWrite(db, ctx(who), table, row, null).error, CLOSED_MESSAGE, `${table} ${who}`);
  }
});

test('re-check of the final wave (Minor): below Manager, an approved or locked clause keeps its clause key and statutory version', (t) => {
  const { db, ctx } = fixture(t);
  const table = 'tax_audit_clause_responses';
  const update = (who, id, data) => queryChannelRefusal(db, ctx(who), { table, action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  for (const id of ['r2', 'r3']) {
    for (const data of [{ clause_key: 'clause_99' }, { statutory_version: 'ITA_OTHER' }]) {
      assert.equal(update('staff', id, data), MESSAGES.clauseLocked, `${id} ${JSON.stringify(data)}`);
    }
    assert.equal(queryChannelRefusal(db, ctx('staff'), { table, action: 'upsert', data: { id, clause_key: 'clause_99' }, onConflict: 'id' }), MESSAGES.clauseLocked, id);
    assert.equal(update('staff', id, { clause_key: id === 'r2' ? 'clause_31' : 'clause_44' }), null, 'the same value again');
  }
  // A draft clause, and a Manager, are left to main.cjs.
  assert.equal(update('staff', 'r1', { clause_key: 'clause_21b' }), null);
  assert.equal(update('manager', 'r2', { clause_key: 'clause_32' }), null);
});

test('final word: an adjustment entry (id 1, and id 10 or more) that is kept but no longer resolves is not freed: locked, the delete refused', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addAdjustments(db);
  addFile('f1', 'e1', 'accrual-working.pdf');
  addFile('f11', 'e1', 'provision.pdf');
  service.add(db, ctx('staff'), { place: placeB('fs-adjustment', 'e1:1'), fileIds: ['f1'] });
  service.add(db, ctx('staff'), { place: placeB('fs-adjustment', 'e1:11'), fileIds: ['f11'] });
  // The entries stay; their Trial Balance loses its period, so neither resolves any more.
  db.exec('UPDATE trial_balances SET entity_period_id = NULL WHERE id = 1');
  assert.equal(count0(db, 'SELECT COUNT(*) AS n FROM tb_aje WHERE id IN (1, 11)'), 2);
  for (const [fileId, placeId] of [['f1', 'e1:1'], ['f11', 'e1:11']]) {
    const use = service.usageOf(db, ctx('manager'), { fileId }).uses[0];
    assert.deepEqual(use, { kind: 'fs-adjustment', id: placeId, module: 'Evidence Vault', label: 'A record not shown in this assignment', route: '', locked: true }, placeId);
    const check = service.deleteCheck(db, ctx('manager'), { fileId });
    assert.equal(check.reason, 'locked-use', placeId);
    assert.equal(service.deleteFile(db, ctx('manager'), { fileId, shownUses: [`fs-adjustment:${placeId}`] }).reason, 'locked-use', placeId);
    assert.equal(service.remove(db, ctx('manager'), { place: placeB('fs-adjustment', placeId), fileId }).ok, false, placeId);
  }
  assert.deepEqual(service.usage(db, ctx('manager'), { engagementId: 'e1' }).removable, {});
  assert.equal(count0(db, "SELECT COUNT(*) AS n FROM evidence_files WHERE id IN ('f1', 'f11')"), 2);
});

test('closing round: usage gives each place that takes no change its own words; a cleared note is finished, not a lock', (t) => {
  const { db, service, addFile, ctx } = batchAFixture(t);
  addFile('f1', 'e1', 'reconciliation.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: placeA('review-note', 'rn1'), fileIds: ['f1'] });
  assert.deepEqual(service.usage(db, staff, { engagementId: 'e1' }).reasons, {});
  db.exec("UPDATE review_notes SET status = 'resolved' WHERE id = 'rn1'");
  assert.deepEqual(service.usage(db, staff, { engagementId: 'e1' }).reasons,
    { f1: { 'review-note:rn1': { text: 'This review note is cleared. Its files can be changed again once it is reopened.', finished: true } } });
  db.exec("UPDATE review_notes SET locked = 1 WHERE id = 'rn1'");
  assert.deepEqual(service.usage(db, staff, { engagementId: 'e1' }).reasons,
    { f1: { 'review-note:rn1': { text: 'This review note is locked after approval.', finished: false } } });
});

// ---------------------------------------------------------------------------
// T-143 lane A (Audit Execution onto the one mechanism)
// ---------------------------------------------------------------------------

test('T-143 lane A: "Used in" opens a line item and a box at their place (?section=, ?box=); the execution as before', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  const staff = ctx('staff');
  for (const place of [{ kind: 'ae-program', id: 'p1' }, { kind: 'ae-section', id: 's1' }, box('b1')]) {
    assert.equal(service.add(db, staff, { place, fileIds: ['f1'] }).ok, true, place.kind);
  }
  const routes = Object.fromEntries(service.usageOf(db, staff, { fileId: 'f1' }).uses.map((use) => [use.kind, use.route]));
  assert.deepEqual(routes, {
    'ae-program': '/audit-execution?program=p1',
    'ae-section': '/audit-execution?program=p1&section=s1',
    'ae-box': '/audit-execution?program=p1&section=s1&box=b1',
  });
});

test('T-143 lane A: the query channel refuses every attachment write before the service is asked; the service still links and removes', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    const context = ctx(who);
    for (const action of ['insert', 'upsert', 'update', 'delete']) {
      assert.equal(canAccessTable(context, 'audit_program_attachments', action), false, `${who} ${action}`);
    }
  }
  assert.equal(service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] }).ok, true);
  assert.deepEqual(service.remove(db, ctx('staff'), { place: box('b1'), fileId: 'f1' }), { ok: true, removed: true });
});

test('T-143 lane A: deleting a line item or a box takes its attachments with it (foreign keys), never the Vault file', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  service.add(db, ctx('staff'), { place: box('b1'), fileIds: ['f1'] });
  service.add(db, ctx('staff'), { place: { kind: 'ae-section', id: 's1' }, fileIds: ['f1'] });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_program_attachments WHERE section_id = 's1'").get().n, 2);
  db.prepare("DELETE FROM audit_program_boxes WHERE id = 'b1'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_program_attachments WHERE box_id = 'b1'").get().n, 0);
  db.prepare("DELETE FROM audit_program_sections WHERE id = 's1'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_program_attachments WHERE section_id = 's1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE id = 'f1'").get().n, 1);
});

test('T-143 lane A follow-up: one call gives the lists of the execution, every line item and every box, as list does', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('f1', 'e1', 'a.pdf');
  addFile('f2', 'e1', 'b.pdf');
  const staff = ctx('staff');
  service.add(db, staff, { place: { kind: 'ae-program', id: 'p1' }, fileIds: ['f1'] });
  service.add(db, staff, { place: { kind: 'ae-section', id: 's1' }, fileIds: ['f2'] });
  service.add(db, staff, { place: box('b1'), fileIds: ['f1', 'f2'] });
  // A link whose Vault file is gone is still listed (missing, removable by its own id).
  db.prepare("DELETE FROM evidence_files WHERE id = 'f2'").run();
  const answer = service.listExecution(db, staff, { programId: 'p1' });
  assert.equal(answer.ok, true);
  const places = [{ kind: 'ae-program', id: 'p1' }, { kind: 'ae-section', id: 's1' }, { kind: 'ae-section', id: 's2' }, box('b1'), box('b2')];
  assert.deepEqual(Object.keys(answer.lists).sort(), places.map((place) => `${place.kind}:${place.id}`).sort());
  for (const place of places) {
    const { ok, ...one } = service.list(db, staff, { place });
    assert.equal(ok, true);
    assert.deepEqual(answer.lists[`${place.kind}:${place.id}`], one, `${place.kind}:${place.id}`);
  }
  assert.equal(answer.lists['ae-box:b1'].links.find((link) => link.fileId.startsWith('missing:')).missing, true);
  assert.equal(answer.lists['ae-box:b2'].locked, true);
  // The other execution's places are never in it; a user without the assignment gets nothing.
  assert.equal(Object.keys(answer.lists).some((key) => key.endsWith('9')), false);
  assert.equal(service.listExecution(db, ctx('stranger'), { programId: 'p1' }).reason, 'no-access');
  assert.equal(service.listExecution(db, staff, { programId: 'nope' }).reason, 'not-found');
  assert.equal(CHANNELS['evidence-links:list-execution'], 'listExecution');
});

// ---------------------------------------------------------------------------
// T-143 lane B: "Edit details" in the Evidence Vault (name, type, reference) through the query channel
// ---------------------------------------------------------------------------

test('T-143 Edit details: a name stays usable and keeps its ending; size and kind of the bytes never change', (t) => {
  const { db, addFile, ctx } = fixture(t);
  addFile('fd', 'e1', 'draft.pdf');
  db.exec("UPDATE evidence_files SET file_type = 'document' WHERE id = 'fd'"); // fix round 1: one of the Vault's own types
  const where = { whereSql: ' WHERE "id" = ?', params: ['fd'] };
  const row = () => db.prepare("SELECT * FROM evidence_files WHERE id = 'fd'").get();
  const door = (data, role = 'staff', action = 'update') => queryChannelRefusal(db, ctx(role), {
    table: 'evidence_files', action, data: action === 'upsert' ? { ...row(), ...data } : data, ...(action === 'update' ? where : {}),
  });
  // What the dialog sends: name, type and reference.
  assert.equal(door({ name: 'Bank confirmation March.pdf', file_type: 'confirmation', workpaper_ref: 'B.2' }), null);
  assert.equal(door({ name: 'Upper case ending.PDF' }), null, 'the ending is compared without case');
  assert.equal(door({ workpaper_ref: '' }), null, 'no name sent: nothing to check');
  for (const action of ['update', 'upsert']) {
    assert.equal(door({ name: '' }, 'staff', action), MESSAGES.nameEmpty, action);
    assert.equal(door({ name: '   .pdf' }, 'staff', action), MESSAGES.nameEmpty, action);
    for (const name of ['a/b.pdf', 'a\b.pdf', 'what?.pdf', 'tab\there.pdf']) assert.equal(door({ name }, 'staff', action), MESSAGES.nameUnusable, name);
    for (const name of ['draft.exe', 'draft', 'draft.pdf.js', 'draft.docx']) assert.equal(door({ name }, 'manager', action), MESSAGES.keepEnding, name);
    assert.equal(door({ file_size: 1 }, 'partner', action), MESSAGES.noReplace, action);
    assert.equal(door({ mime_type: 'text/html' }, 'admin', action), MESSAGES.noReplace, action);
  }
});

test('T-143 Edit details: what main.cjs already enforces for the same update (seal, closed assignment, fixed fields, access)', (t) => {
  const { db, addFile, ctx } = fixture(t);
  const { evidenceWrite, isProtectedUpdate, rowIsAuthorized } = authorization;
  const { lockedWrite } = require('../electron/engagement-locks.cjs');
  addFile('fd', 'e1', 'draft.pdf');
  addFile('fl', 'e1', 'approved.pdf', { extra: { locked: 1, approval_stage: 'approved' } });
  addFile('fr', 'e1', 'reviewed.pdf', { extra: { approval_stage: 'reviewed' } });
  const row = (id) => db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(id);
  const details = { name: 'Renamed.pdf', file_type: 'analysis', workpaper_ref: 'C.1' };
  // A sealed (approved or locked) file: no detail changes, for anyone.
  for (const role of ['staff', 'manager', 'admin']) assert.ok(evidenceWrite(ctx(role), details, row('fl')).error, role);
  // Reviewed evidence: a Manager or above only (main's own rule).
  assert.ok(evidenceWrite(ctx('staff'), details, row('fr')).error);
  assert.equal(evidenceWrite(ctx('manager'), details, row('fr')).error, undefined);
  assert.equal(evidenceWrite(ctx('staff'), details, row('fd')).error, undefined);
  // The path, the assignment and the uploader never change through the channel.
  for (const change of [{ file_path: 'e1/u-staff/2-other.pdf' }, { engagement_id: 'e2' }, { uploaded_by: 'u-manager' }]) {
    assert.equal(isProtectedUpdate('evidence_files', ctx('admin'), change, row('fd')), true, Object.keys(change)[0]);
  }
  assert.equal(isProtectedUpdate('evidence_files', ctx('staff'), details, row('fd')), false);
  // Only someone with access to the assignment.
  assert.equal(rowIsAuthorized(db, ctx('stranger'), 'evidence_files', row('fd')), false);
  assert.equal(rowIsAuthorized(db, ctx('staff'), 'evidence_files', row('fd')), true);
  // A closed assignment: nothing changes.
  db.exec("UPDATE engagements SET closed_at = '2026-12-01T00:00:00.000Z' WHERE id = 'e1'");
  assert.equal(lockedWrite(db, ctx('admin'), 'evidence_files', row('fd'), details).error, CLOSED_MESSAGE);
});

test('T-143 fix round 1 (I-4): a file used in a locked place keeps its name, type and reference, for everyone; the refusal names the place', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('fd', 'e1', 'Bank confirmation.pdf');
  db.exec("UPDATE evidence_files SET file_type = 'confirmation' WHERE id = 'fd'");
  assert.equal(service.add(db, ctx('staff'), { place: { kind: 'ae-box', id: 'b1' }, fileIds: ['fd'] }).ok, true);
  const door = (data, who = 'staff', action = 'update') => queryChannelRefusal(db, ctx(who), {
    table: 'evidence_files', action, data: action === 'upsert' ? { ...db.prepare("SELECT * FROM evidence_files WHERE id = 'fd'").get(), ...data } : data,
    ...(action === 'update' ? { whereSql: ' WHERE "id" = ?', params: ['fd'] } : { onConflict: 'id' }),
  });
  // Open box: the details change as before.
  assert.equal(door({ name: 'Bank letter.pdf', file_type: 'other', workpaper_ref: 'B.1' }), null);
  // The box is locked: no name, type or reference change, by anyone, on either path.
  db.exec("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b1'");
  const refusal = door({ name: 'Ignore this.pdf' });
  assert.match(refusal, /^The details of this file cannot be changed now\. Audit Execution · .*Test of details.*: this box is locked\.$/);
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    for (const action of ['update', 'upsert']) {
      for (const change of [{ name: 'Ignore this.pdf' }, { file_type: 'other' }, { workpaper_ref: 'X' }]) {
        assert.equal(door(change, who, action), refusal, `${who} ${action} ${Object.keys(change)[0]}`);
      }
    }
  }
  // Other changes of the row are not this rule's business (sign-off, writing the same details again).
  assert.equal(door({ approval_stage: 'prepared' }), null);
  assert.equal(door({ name: 'Bank confirmation.pdf', file_type: 'confirmation' }), null);
  // The delete gives the same place and reason in its own words.
  const del = service.deleteCheck(db, ctx('manager'), { fileId: 'fd' });
  assert.equal(del.ok, false);
  assert.equal(del.message.replace(MESSAGES.lockedUse, ''), refusal.replace(MESSAGES.lockedUseDetails, ''));
});

test('T-143 fix round 1 (M-3): a locked box, or a line item that is locked or holds a locked box, is not deleted through the query channel', (t) => {
  const { db, ctx } = fixture(t);
  const del = (who, table, whereSql, params) => queryChannelRefusal(db, ctx(who), { table, action: 'delete', whereSql, params });
  for (const who of ['staff', 'manager', 'partner', 'admin']) {
    // b2 is locked (s1); s2 is locked.
    assert.equal(del(who, 'audit_program_boxes', ' WHERE "id" = ?', ['b2']), MESSAGES.boxLocked, who);
    assert.equal(del(who, 'audit_program_boxes', ' WHERE "section_id" = ?', ['s1']), MESSAGES.boxLocked, `${who} by line item`);
    assert.equal(del(who, 'audit_program_sections', ' WHERE "id" = ?', ['s1']), MESSAGES.lineItemHoldsLocked, `${who} holds a locked box`);
    assert.equal(del(who, 'audit_program_sections', ' WHERE "id" = ?', ['s2']), MESSAGES.lineItemHoldsLocked, `${who} locked line item`);
  }
  // What the screen deletes still goes: an open box, and a line item once nothing in it is locked.
  assert.equal(del('staff', 'audit_program_boxes', ' WHERE "id" = ?', ['b1']), null);
  db.exec("UPDATE audit_program_boxes SET locked = 0 WHERE id = 'b2'");
  assert.equal(del('staff', 'audit_program_sections', ' WHERE "id" = ?', ['s1']), null);
  assert.equal(del('staff', 'audit_program_boxes', ' WHERE "section_id" = ?', ['s1']), null);
  // Closing wave (Minor-3): a box locked with another value the box rule reads as locked ('true') holds its line item too.
  db.exec("UPDATE audit_program_boxes SET locked = 'true' WHERE id = 'b2'");
  assert.equal(del('staff', 'audit_program_boxes', ' WHERE "id" = ?', ['b2']), MESSAGES.boxLocked);
  assert.equal(del('staff', 'audit_program_sections', ' WHERE "id" = ?', ['s1']), MESSAGES.lineItemHoldsLocked);
  db.exec("UPDATE audit_program_boxes SET locked = 0 WHERE id = 'b2'");
  // A row this user may not see is left to main.cjs (nothing about it is told here).
  db.exec("UPDATE audit_program_boxes SET locked = 1 WHERE id = 'b9'");
  assert.equal(del('staff', 'audit_program_boxes', ' WHERE "id" = ?', ['b9']), null);
  // Closing wave (Minor-5): the screen deletes the line item only; its boxes go with it in the same statement.
  db.exec('PRAGMA foreign_keys = ON');
  db.prepare('DELETE FROM audit_program_sections WHERE id = ?').run('s1');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_program_boxes WHERE section_id = 's1'").get().n, 0);
  const hook = fs.readFileSync(path.join(__dirname, '..', 'src', 'hooks', 'useAuditExecution.ts'), 'utf8');
  const deleteSection = hook.slice(hook.indexOf('const deleteSection'), hook.indexOf('useEffect(', hook.indexOf('const deleteSection')));
  assert.doesNotMatch(deleteSection, /from\('audit_program_boxes'\)/, 'one delete, of the line item');
});

test('T-143 closing wave (item 17): a change of a Vault file\'s details is logged once by the main process, whatever path sent it', (t) => {
  const { db, addFile, ctx } = fixture(t);
  addFile('fd', 'e1', 'Bank confirmation.pdf');
  const old = db.prepare("SELECT * FROM evidence_files WHERE id = 'fd'").get();
  const entries = () => db.prepare("SELECT user_id, action, entity, entity_id, engagement_id, details FROM activity_logs WHERE entity_id = 'fd' ORDER BY rowid").all().map((row) => ({ ...row }));
  assert.equal(links.logDetailsChange(db, ctx('staff'), old, { name: 'Bank letter.pdf' }), true);
  assert.equal(links.logDetailsChange(db, ctx('staff'), old, { workpaper_ref: 'B.1' }), true);
  // Nothing about the details changed (another column, or the same values): no entry.
  assert.equal(links.logDetailsChange(db, ctx('staff'), old, { approval_stage: 'prepared' }), false);
  assert.equal(links.logDetailsChange(db, ctx('staff'), old, { name: 'Bank confirmation.pdf' }), false);
  assert.deepEqual(entries(), [
    { user_id: 'u-staff', action: 'Edited details', entity: 'Evidence', entity_id: 'fd', engagement_id: 'e1', details: 'Edited the details of file: Bank letter.pdf (renamed from Bank confirmation.pdf)' },
    { user_id: 'u-staff', action: 'Edited details', entity: 'Evidence', entity_id: 'fd', engagement_id: 'e1', details: 'Edited the details of file: Bank confirmation.pdf' },
  ]);
  // main.cjs calls it inside the update's transaction, and the screen no longer writes its own entry.
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8');
  assert.match(main, /renameCopiedNames\(db, targetRows\[0\], updateData\);[\s\S]{0,200}logDetailsChange\(db, context, targetRows\[0\], updateData\)/);
  const hook = fs.readFileSync(path.join(__dirname, '..', 'src', 'hooks', 'useEvidenceFiles.ts'), 'utf8');
  assert.doesNotMatch(hook, /logActivity\('Edited details'/);
});

test('T-143 fix round 1 (M-2): a Vault rename reaches the name Audit Execution keeps for its attachment; nothing else changes', (t) => {
  const { db, service, addFile, ctx } = fixture(t);
  addFile('fd', 'e1', 'Bank confirmation.pdf');
  assert.equal(service.add(db, ctx('staff'), { place: { kind: 'ae-box', id: 'b1' }, fileIds: ['fd'] }).ok, true);
  const names = () => db.prepare("SELECT file_name FROM audit_program_attachments WHERE box_id = 'b1'").all().map((r) => r.file_name);
  assert.deepEqual(names(), ['Bank confirmation.pdf']);
  const old = db.prepare("SELECT * FROM evidence_files WHERE id = 'fd'").get();
  assert.equal(links.renameCopiedNames(db, old, { workpaper_ref: 'B.1' }), 0, 'no name sent');
  assert.equal(links.renameCopiedNames(db, old, { name: 'Bank confirmation.pdf' }), 0, 'the same name');
  assert.equal(links.renameCopiedNames(db, old, { name: 'Bank letter.pdf' }), 1);
  assert.deepEqual(names(), ['Bank letter.pdf']);
  assert.equal(links.renameCopiedNames(db, { ...old, engagement_id: 'e2' }, { name: 'Other.pdf' }), 0, 'only its own assignment');
  assert.deepEqual(names(), ['Bank letter.pdf']);
});

test('T-143 fix round 1 (concern 4): a module\'s own file type stays; only the Vault\'s five types change, among themselves', (t) => {
  const { db, addFile, ctx } = fixture(t);
  addFile('fa', 'e1', 'ADT-1.pdf');
  addFile('fg', 'e1', 'General.pdf');
  addFile('fn', 'e1', 'No type.pdf');
  db.exec("UPDATE evidence_files SET file_type = 'adt1' WHERE id = 'fa'; UPDATE evidence_files SET file_type = 'document' WHERE id = 'fg'; UPDATE evidence_files SET file_type = '' WHERE id = 'fn'");
  const door = (id, data, who = 'staff') => queryChannelRefusal(db, ctx(who), { table: 'evidence_files', action: 'update', data, whereSql: ' WHERE "id" = ?', params: [id] });
  for (const who of ['staff', 'admin']) {
    assert.equal(door('fa', { file_type: 'document' }, who), MESSAGES.typeFixed, who);
    assert.equal(door('fg', { file_type: 'adt1' }, who), MESSAGES.typeGeneral, who);
  }
  // The module's file keeps its type but its name and reference can still change.
  assert.equal(door('fa', { name: 'ADT-1 filed.pdf', workpaper_ref: 'A.3' }), null);
  assert.equal(door('fa', { file_type: 'adt1', name: 'ADT-1 again.pdf' }), null, 'the same type written again');
  for (const type of ['screenshot', 'confirmation', 'analysis', 'other', 'document']) assert.equal(door('fg', { file_type: type }), null, type);
  assert.equal(door('fn', { file_type: 'document' }), null, 'a file with no type takes one of the five');
});

test('T-143 fix round 1 (concern 4): the main process and the Edit details screen know the same five Vault types', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'evidenceDetails.ts'), 'utf8');
  const block = /export const VAULT_FILE_TYPES[^=]*= \[([\s\S]*?)\];/.exec(source);
  assert.ok(block, 'the screen list was found');
  assert.deepEqual([...block[1].matchAll(/value: '([a-z_]+)'/g)].map((m) => m[1]).sort(), [...links.VAULT_FILE_TYPES].sort());
});
