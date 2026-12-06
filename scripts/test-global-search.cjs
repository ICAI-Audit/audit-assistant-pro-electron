'use strict';

// Global Search (T-139, F-035) task 1: access rules and matching of electron/global-search.cjs.
// Invented data, a temporary node:sqlite database, minimal tables with the production column
// names, and the real getAuthorizationContext.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const textTools = require('../electron/global-search-text.cjs');
const { createGlobalSearchHandler, searchAll, LIMIT, MIN_LENGTH, NOTE_SCAN_CAP, TEXT_CACHE_MAX, clearNoteTextCache, textCacheStats, setTextCacheCharLimit } = require('../electron/global-search.cjs');
const { getAuthorizationContext } = require('../electron/sqlite-authorization.cjs');
const { can } = require('../electron/permanent-file/actions.cjs');

const EMPTY_RESULT = { files: [], filesMore: false, assignments: [], assignmentsMore: false, notes: [], notesMore: false };
const ROLES = { admin: 'admin', partner: 'partner', manager: 'manager', staff: 'staff', stranger: 'staff' };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-gs-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true }); });
  db.exec(`
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1, is_hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, name TEXT NOT NULL, client_id TEXT, client_name TEXT NOT NULL,
      financial_year TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT);
    CREATE TABLE engagement_assignments (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff');
    CREATE TABLE evidence_files (id TEXT PRIMARY KEY, engagement_id TEXT, name TEXT NOT NULL, file_path TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE audit_programs_new (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, name TEXT NOT NULL);
    CREATE TABLE audit_program_attachments (id TEXT PRIMARY KEY, audit_program_id TEXT NOT NULL, file_name TEXT NOT NULL, file_path TEXT NOT NULL, uploaded_at TEXT);
    CREATE TABLE caat_source_files (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, file_name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE entity_periods (id INTEGER PRIMARY KEY, engagement_id TEXT);
    CREATE TABLE trial_balances (id INTEGER PRIMARY KEY, filename TEXT, uploaded_at TEXT, entity_period_id INTEGER);
    CREATE TABLE permanent_file_documents (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, category TEXT NOT NULL, document_number INTEGER NOT NULL,
      name TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE permanent_file_versions (id TEXT PRIMARY KEY, document_id TEXT NOT NULL, version INTEGER NOT NULL, file_name TEXT NOT NULL,
      uploaded_by TEXT NOT NULL, uploaded_at TEXT NOT NULL);
    CREATE TABLE paf_document_flags (document_id TEXT PRIMARY KEY, sensitivity TEXT NOT NULL, reason TEXT, set_by TEXT NOT NULL, set_at TEXT NOT NULL);
    CREATE TABLE paf_version_flags (version_id TEXT PRIMARY KEY, effective_from TEXT, disposed_at TEXT);
    CREATE TABLE review_notes (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, response TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE risks (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, risk_area TEXT NOT NULL, description TEXT NOT NULL, key_controls TEXT,
      audit_response TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE audit_program_sections (id TEXT PRIMARY KEY, audit_program_id TEXT NOT NULL, name TEXT NOT NULL, is_applicable INTEGER DEFAULT 1);
    CREATE TABLE audit_program_boxes (id TEXT PRIMARY KEY, section_id TEXT NOT NULL, header TEXT NOT NULL, content TEXT DEFAULT '',
      created_at TEXT, updated_at TEXT);
    CREATE TABLE tax_audit_engagements (id TEXT PRIMARY KEY, engagement_id TEXT NOT NULL, statutory_version TEXT NOT NULL);
    CREATE TABLE tax_audit_clause_responses (id TEXT PRIMARY KEY, tax_audit_id TEXT NOT NULL, clause_key TEXT NOT NULL, clause_no TEXT NOT NULL,
      clause_title TEXT NOT NULL, statutory_version TEXT NOT NULL, response_html TEXT, auditor_remarks_html TEXT, qualification_text_html TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE paf_user_grants (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, client_id TEXT, capability TEXT NOT NULL, basis TEXT NOT NULL,
      granted_by TEXT NOT NULL, granted_at TEXT NOT NULL, revoked_by TEXT, revoked_at TEXT);
  `);
  for (const [user, role] of Object.entries(ROLES)) {
    db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(user);
    db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(user, role);
  }
  db.exec(`
    INSERT INTO clients (id, name) VALUES ('C1', 'Bankim Traders'), ('C2', 'Zeta Mills');
    INSERT INTO engagements (id, name, client_id, client_name, financial_year, created_at, deleted_at) VALUES
      ('E1', 'Statutory audit', 'C1', 'Bankim Traders', '2025-26', '2026-01-01T00:00:00Z', NULL),
      ('E2', 'Tax audit', 'C2', 'Zeta Mills', '2025-26', '2026-02-01T00:00:00Z', NULL),
      ('E3', 'Old audit', 'C1', 'Bankim Traders', '2024-25', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z');
    INSERT INTO engagement_assignments (id, engagement_id, user_id) VALUES
      ('a1', 'E1', 'manager'), ('a2', 'E1', 'staff'), ('a3', 'E3', 'staff');
    INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES
      ('ev1', 'E1', 'Bank statement Mar.pdf', 'files/e1/mar.pdf', '2026-03-10T00:00:00Z'),
      ('ev2', 'E2', 'Bank statement Apr.pdf', 'files/e2/apr.pdf', '2026-04-10T00:00:00Z'),
      ('ev3', 'E3', 'Bank old.pdf', 'files/e3/old.pdf', '2026-01-10T00:00:00Z'),
      ('ev4', NULL, 'Bank unlinked.pdf', 'files/none.pdf', '2026-01-10T00:00:00Z');
    INSERT INTO audit_programs_new (id, engagement_id, name) VALUES ('p1', 'E1', 'Programme one');
    INSERT INTO audit_program_attachments (id, audit_program_id, file_name, file_path, uploaded_at) VALUES
      ('at1', 'p1', 'Bank statement Mar.pdf', 'files/e1/mar.pdf', '2026-03-11T00:00:00Z'),
      ('at2', 'p1', 'Bank recon.xlsx', 'files/e1/recon.xlsx', '2026-03-12T00:00:00Z');
    INSERT INTO caat_source_files (id, engagement_id, file_name, created_at) VALUES ('ca1', 'E1', 'bank_ledger.csv', '2026-03-13T00:00:00Z');
    INSERT INTO permanent_file_documents (id, client_id, category, document_number, name, created_by, created_at) VALUES
      ('d1', 'C1', 'PF-02', 1, 'Bank mandate', 'staff', '2026-01-05T00:00:00Z'),
      ('d2', 'C1', 'PF-02', 2, 'Bank KYC', 'staff', '2026-01-06T00:00:00Z'),
      ('d3', 'C2', 'PF-02', 1, 'Bank letter Zeta', 'staff', '2026-01-07T00:00:00Z');
    INSERT INTO permanent_file_versions (id, document_id, version, file_name, uploaded_by, uploaded_at) VALUES
      ('v1', 'd1', 1, 'mandate-scan.pdf', 'staff', '2026-01-05T00:00:00Z'),
      ('v2', 'd1', 2, 'old-bank.pdf', 'staff', '2026-01-05T01:00:00Z');
    INSERT INTO paf_document_flags (document_id, sensitivity, set_by, set_at) VALUES ('d2', 'restricted', 'partner', '2026-01-07T00:00:00Z');
    INSERT INTO paf_version_flags (version_id, disposed_at) VALUES ('v2', '2026-02-01T00:00:00Z');
    INSERT INTO entity_periods (id, engagement_id) VALUES (1, 'E1'), (2, NULL);
    INSERT INTO trial_balances (id, filename, uploaded_at, entity_period_id) VALUES
      (1, 'bank_tb.xlsx', '2026-03-14T00:00:00Z', 1), (2, 'orphan_bank.xlsx', '2026-03-15T00:00:00Z', 2);
  `);
  const run = (user, text) => searchAll(db, getAuthorizationContext(db, user), text);
  const names = (hits) => hits.map((h) => h.name);
  return { db, dir, run, names };
}

test('not signed in is refused', async (t) => {
  const { db } = fixture(t);
  const handler = createGlobalSearchHandler({
    getDb: () => db,
    getContext: () => { throw new Error('Authentication required.'); },
  });
  assert.deepEqual(await handler({}, { text: 'bank' }), { success: false, error: 'Authentication required.' });
});

test('the handler returns the search result for a signed-in user', async (t) => {
  const { db } = fixture(t);
  const handler = createGlobalSearchHandler({ getDb: () => db, getContext: (database, event) => getAuthorizationContext(database, event.user) });
  const out = await handler({ user: 'staff' }, { text: 'bank mandate' });
  assert.equal(out.success, true);
  assert.deepEqual(out.data.files.map((h) => h.name), ['Bank mandate']);
  assert.equal(out.data.filesMore, false);
  assert.equal((await handler({ user: 'staff' }, null)).success, true);
});

test('exports its constants', () => {
  assert.equal(LIMIT, 8);
  assert.equal(MIN_LENGTH, 2);
});

test('one letter returns nothing', (t) => {
  const { run } = fixture(t);
  assert.deepEqual(run('admin', 'b'), EMPTY_RESULT);
  assert.deepEqual(run('admin', '  b '), EMPTY_RESULT);
});

test('admin and partner see files of every live assignment', (t) => {
  const { run, names } = fixture(t);
  for (const user of ['admin', 'partner']) {
    const files = names(run(user, 'bank').files);
    assert.ok(files.includes('Bank statement Mar.pdf'), user);
    assert.ok(files.includes('Bank statement Apr.pdf'), user);
    assert.ok(!files.includes('Bank old.pdf'), user);
    assert.ok(!files.includes('Bank unlinked.pdf'), user);
  }
});

test('staff sees only assigned, live assignments', (t) => {
  const { run, names } = fixture(t);
  const out = run('staff', 'bank');
  const files = names(out.files);
  assert.ok(files.includes('Bank statement Mar.pdf'));
  assert.ok(files.includes('Bank recon.xlsx'));
  assert.ok(files.includes('bank_ledger.csv'));
  assert.ok(files.includes('bank_tb.xlsx'));
  assert.ok(!files.includes('Bank statement Apr.pdf'));
  assert.ok(!files.includes('Bank old.pdf'));
  assert.equal(out.filesMore, false);
  for (const hit of out.files) assert.equal(hit.engagementId, 'E1');
});

test('stranger sees nothing', (t) => {
  const { run } = fixture(t);
  for (const text of ['bank', 'audit', 'Bankim']) {
    assert.deepEqual(run('stranger', text), EMPTY_RESULT, text);
  }
});

test('an attachment that is also a vault file is shown once', (t) => {
  const { run } = fixture(t);
  const files = run('manager', 'bank').files;
  const mar = files.filter((h) => h.name === 'Bank statement Mar.pdf');
  assert.equal(mar.length, 1);
  assert.equal(mar[0].source, 'evidence');
  assert.equal(files.find((h) => h.name === 'Bank recon.xlsx').source, 'programme');
  assert.equal(files.find((h) => h.name === 'bank_ledger.csv').source, 'caat');
  assert.equal(files.find((h) => h.name === 'bank_tb.xlsx').source, 'trial-balance');
});

test('a client name finds its assignments', (t) => {
  const { run } = fixture(t);
  const out = run('manager', 'bankim');
  assert.equal(out.assignments.length, 1);
  assert.deepEqual(out.assignments[0], {
    kind: 'assignment', id: 'E1', name: 'Statutory audit', source: null, clientId: 'C1', clientName: 'Bankim Traders',
    engagementId: 'E1', engagementName: 'Statutory audit', financialYear: '2025-26',
    snippet: '', programId: null, clauseKey: null,
  });
  assert.ok(!run('manager', 'bankim').assignments.some((h) => h.id === 'E3'));
  assert.deepEqual(run('partner', '2025-26').assignments.map((h) => h.id).sort(), ['E1', 'E2']);
  assert.deepEqual(run('manager', 'tax').assignments, []);
});

test('words in any order', (t) => {
  const { run, names } = fixture(t);
  assert.ok(names(run('staff', 'stat bank').files).includes('Bank statement Mar.pdf'));
  assert.ok(names(run('staff', 'MAR  statement').files).includes('Bank statement Mar.pdf'));
  assert.deepEqual(names(run('staff', 'bank zzzz').files), []);
});

test('wildcards are literal', (t) => {
  const { db, run, names } = fixture(t);
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES ('ev9', 'E1', '100% final_v2.pdf', 'files/e1/x.pdf', '2026-05-01T00:00:00Z')").run();
  assert.deepEqual(names(run('staff', '0%').files), ['100% final_v2.pdf']);
  assert.deepEqual(names(run('staff', '_v').files), ['100% final_v2.pdf']);
  assert.deepEqual(names(run('staff', '%%').files), []);
  assert.doesNotThrow(() => run('staff', "'"));
  assert.doesNotThrow(() => run('staff', '\\'));
  assert.doesNotThrow(() => run('staff', "x'; DROP TABLE evidence_files; --"));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM evidence_files').get().n, 5);
});

test('restricted Permanent File document needs the capability', (t) => {
  const { db, run, names } = fixture(t);
  assert.ok(!names(run('staff', 'kyc').files).includes('Bank KYC'));
  assert.ok(!names(run('manager', 'kyc').files).includes('Bank KYC'));
  assert.ok(names(run('staff', 'mandate').files).includes('Bank mandate'));
  // The Partner holds 'sensitive' by role (the module's own rule).
  assert.equal(can(db, getAuthorizationContext(db, 'partner'), 'C1', 'sensitive'), true);
  assert.ok(names(run('partner', 'kyc').files).includes('Bank KYC'));
  // Admin and Manager need a recorded grant.
  assert.ok(!names(run('admin', 'kyc').files).includes('Bank KYC'));
  db.prepare("INSERT INTO paf_user_grants (id, user_id, client_id, capability, basis, granted_by, granted_at) VALUES ('g1', 'manager', 'C1', 'sensitive', 'test', 'admin', '2026-01-01T00:00:00Z')").run();
  assert.ok(names(run('manager', 'kyc').files).includes('Bank KYC'));
  db.prepare("UPDATE paf_user_grants SET revoked_at = '2026-02-01T00:00:00Z'").run();
  assert.ok(!names(run('manager', 'kyc').files).includes('Bank KYC'));
});

test('a version file name finds its document once', (t) => {
  const { run } = fixture(t);
  const hits = run('staff', 'mandate').files;
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, 'Bank mandate');
  assert.equal(hits[0].source, 'permanent-file');
  assert.equal(hits[0].id, 'd1');
  // Both the name and the version match: still one hit.
  assert.equal(run('staff', 'bank mandate').files.length, 1);
});

test('a disposed version does not match', (t) => {
  const { run, names } = fixture(t);
  assert.ok(!names(run('staff', 'old-bank').files).includes('Bank mandate'));
  assert.deepEqual(names(run('staff', 'old-bank').files), []);
});

test('a Permanent File hit carries a live assignment of that client', (t) => {
  const { db, run } = fixture(t);
  const hit = run('staff', 'mandate').files[0];
  assert.equal(hit.engagementId, 'E1');
  assert.equal(hit.clientId, 'C1');
  assert.equal(hit.clientName, 'Bankim Traders');
  assert.equal(hit.financialYear, '2025-26');
  // The partner gets the client's most recently created live assignment; E3 is archived.
  db.prepare("INSERT INTO engagements (id, name, client_id, client_name, financial_year, created_at) VALUES ('E4', 'Review', 'C1', 'Bankim Traders', '2026-27', '2026-05-01T00:00:00Z')").run();
  assert.equal(run('partner', 'mandate').files[0].engagementId, 'E4');
  // The staff user is not assigned to E4, so still E1.
  assert.equal(run('staff', 'mandate').files[0].engagementId, 'E1');
  // Only archived assignments left: no hit.
  db.exec("UPDATE engagements SET deleted_at = '2026-06-01T00:00:00Z' WHERE client_id = 'C1'");
  assert.deepEqual(run('partner', 'mandate').files, []);
  assert.deepEqual(run('staff', 'mandate').files, []);
});

test('a client with no assignment of the user gives no Permanent File hit', (t) => {
  const { run, names } = fixture(t);
  assert.ok(!names(run('staff', 'zeta').files).includes('Bank letter Zeta'));
  assert.ok(names(run('partner', 'zeta').files).includes('Bank letter Zeta'));
});

test('a trial balance needs a linked assignment', (t) => {
  const { run, names } = fixture(t);
  assert.ok(names(run('admin', 'bank_tb').files).includes('bank_tb.xlsx'));
  assert.deepEqual(names(run('admin', 'orphan').files), []);
});

test('missing tables are skipped', (t) => {
  const { db, run, names } = fixture(t);
  db.exec(`DROP TABLE paf_document_flags; DROP TABLE paf_version_flags; DROP TABLE paf_user_grants;
    DROP TABLE permanent_file_versions; DROP TABLE permanent_file_documents; DROP TABLE trial_balances;`);
  const files = names(run('staff', 'bank').files);
  assert.ok(files.includes('Bank statement Mar.pdf'));
  assert.ok(!files.includes('bank_tb.xlsx'));
  // Without the flag tables nothing is restricted or disposed.
  const t2 = fixture(t);
  t2.db.exec('DROP TABLE paf_document_flags; DROP TABLE paf_version_flags;');
  assert.ok(t2.names(t2.run('staff', 'kyc').files).includes('Bank KYC'));
  assert.ok(t2.names(t2.run('staff', 'old-bank').files).includes('Bank mandate'));
});

test('limit and more flag', (t) => {
  const { db, run } = fixture(t);
  db.prepare("DELETE FROM evidence_files").run();
  for (let i = 1; i <= 9; i += 1) {
    db.prepare('INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(`m${i}`, 'E1', `Report ${i}.pdf`, `p${i}`, `2026-05-0${i}T00:00:00Z`);
  }
  db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES ('late', 'E1', 'Annual report.pdf', 'pl', '2026-06-01T00:00:00Z')").run();
  const out = run('admin', 'report');
  assert.equal(out.files.length, 8);
  assert.equal(out.filesMore, true);
  // Names starting with the text come first, newest first; "Annual report" is newer but only contains it.
  assert.deepEqual(out.files.slice(0, 8).map((h) => h.name), [
    'Report 9.pdf', 'Report 8.pdf', 'Report 7.pdf', 'Report 6.pdf', 'Report 5.pdf', 'Report 4.pdf', 'Report 3.pdf', 'Report 2.pdf',
  ]);
  db.prepare("DELETE FROM evidence_files WHERE id IN ('m1','late')").run();
  const exact = run('admin', 'report');
  assert.equal(exact.files.length, 8);
  assert.equal(exact.filesMore, false);
});

test('assignments are limited and flagged too', (t) => {
  const { db, run } = fixture(t);
  for (let i = 1; i <= 9; i += 1) {
    db.prepare('INSERT INTO engagements (id, name, client_id, client_name, financial_year, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`X${i}`, `Special ${i}`, 'C2', 'Zeta Mills', '2025-26', `2026-05-0${i}T00:00:00Z`);
  }
  const out = run('admin', 'special');
  assert.equal(out.assignments.length, 8);
  assert.equal(out.assignmentsMore, true);
});

test('long text is cut, not refused', (t) => {
  const { run } = fixture(t);
  assert.deepEqual(run('admin', 'b'.repeat(500)), EMPTY_RESULT);
  assert.deepEqual(run('admin', 'bank '.repeat(200)).filesMore, false);
});

test('the search module writes nothing', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'electron', 'global-search.cjs'), 'utf8');
  assert.doesNotMatch(source, /\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE)\b/);
});

test('an allowed Permanent File document is found behind many restricted ones', (t) => {
  const { db, run, names } = fixture(t);
  const doc = db.prepare("INSERT INTO permanent_file_documents (id, client_id, category, document_number, name, created_by, created_at) VALUES (?, 'C1', 'PF-03', ?, ?, 'staff', ?)");
  const flag = db.prepare("INSERT INTO paf_document_flags (document_id, sensitivity, set_by, set_at) VALUES (?, 'restricted', 'partner', '2026-01-01T00:00:00Z')");
  for (let i = 1; i <= 210; i += 1) {
    doc.run(`r${i}`, i, `Zbank secret ${i}`, '2026-06-01T00:00:00Z');
    flag.run(`r${i}`);
  }
  doc.run('older', 999, 'Zbank plain note', '2025-01-01T00:00:00Z');
  assert.deepEqual(names(run('staff', 'zbank').files), ['Zbank plain note']);
  assert.equal(run('partner', 'zbank').files.length, 8);
  assert.equal(run('partner', 'zbank').filesMore, true);
});

test('the handler hides the text of unexpected errors', async (t) => {
  const { db } = fixture(t);
  const failing = createGlobalSearchHandler({ getDb: () => { throw new Error('cannot open C:/Users/x/vera.db'); }, getContext: () => ({}) });
  assert.deepEqual(await failing({}, { text: 'bank' }), { success: false, error: 'Search could not be completed.' });
  const badContext = createGlobalSearchHandler({ getDb: () => db, getContext: () => { throw new Error('Authenticated account is inactive or unavailable.'); } });
  assert.deepEqual(await badContext({}, { text: 'bank' }), { success: false, error: 'Search could not be completed.' });
  const broken = createGlobalSearchHandler({ getDb: () => db, getContext: () => ({ userId: 'x', hasGlobalEngagementAccess: true }) });
  db.exec('DROP TABLE clients');
  assert.deepEqual(await broken({}, { text: 'bank' }), { success: false, error: 'Search could not be completed.' });
});

test('an attachment is hidden only when the matching vault row also matches', (t) => {
  const { db, run } = fixture(t);
  db.exec(`INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES ('ev7', 'E1', 'Reconciliation.xlsx', 'files/e1/shared.xlsx', '2026-03-20T00:00:00Z');
    INSERT INTO audit_program_attachments (id, audit_program_id, file_name, file_path, uploaded_at) VALUES ('at7', 'p1', 'Bank recon copy.xlsx', 'files/e1/shared.xlsx', '2026-03-21T00:00:00Z');`);
  const hit = run('manager', 'bank').files.find((h) => h.name === 'Bank recon copy.xlsx');
  assert.equal(hit.source, 'programme');
  assert.equal(run('manager', 'reconciliation').files.filter((h) => h.source === 'evidence').length, 1);
  assert.equal(run('manager', 'recon').files.filter((h) => h.name === 'Bank recon copy.xlsx').length, 0);
});

test('every typed word must be found, however many', (t) => {
  const { run } = fixture(t);
  assert.equal(run('staff', 'bank statement mar pdf bank mar statement').files.length, 1);
  assert.deepEqual(run('staff', 'bank statement mar pdf bank mar zzz').files, []);
});

test('hidden matches do not change the visible count or the more flag', (t) => {
  const { db, run } = fixture(t);
  const ins = db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES (?, 'E2', ?, ?, '2026-07-01T00:00:00Z')");
  for (let i = 1; i <= 20; i += 1) ins.run(`h${i}`, `Hidden ledger ${i}.pdf`, `h${i}`);
  const vis = db.prepare("INSERT INTO evidence_files (id, engagement_id, name, file_path, created_at) VALUES (?, 'E1', ?, ?, '2026-01-01T00:00:00Z')");
  for (let i = 1; i <= 3; i += 1) vis.run(`s${i}`, `Hidden ledger visible ${i}.pdf`, `s${i}`);
  const out = run('staff', 'hidden ledger');
  assert.equal(out.files.length, 3);
  assert.equal(out.filesMore, false);
});

// ---- Part 2: typed content (notes, risks, working papers, tax remarks) ----

const T0 = '2026-05-01T00:00:00Z';
const SECTIONS = { E1: 'sec1', E2: 'sec2', E3: 'sec3' };
const TAX_V = 'ITA_TAX_AUDIT_AY_2025_26_RULE_6G_NOTIF_23_2025';
const F26_V = 'ITA_2025_FORM_26_RULE_47_NOTIF_22_2026';

function typed(t) {
  const f = fixture(t);
  const { db } = f;
  db.exec(`
    INSERT INTO audit_programs_new (id, engagement_id, name) VALUES ('p2', 'E2', 'Programme two'), ('p3', 'E3', 'Programme three');
    INSERT INTO audit_program_sections (id, audit_program_id, name) VALUES ('sec1', 'p1', 'Procedure planning'), ('sec2', 'p2', 'Procedure planning'), ('sec3', 'p3', 'Procedure planning');
    INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('ta1', 'E1', '${TAX_V}'), ('ta2', 'E2', '${TAX_V}'), ('ta3', 'E3', '${TAX_V}');
  `);
  const add = {
    note: (id, e, title, content, response = null, at = T0) => db.prepare('INSERT INTO review_notes (id, engagement_id, title, content, response, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, e, title, content, response, at, at),
    risk: (id, e, area, description, response = null, controls = null, at = T0) => db.prepare('INSERT INTO risks (id, engagement_id, risk_area, description, audit_response, key_controls, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, e, area, description, response, controls, at, at),
    box: (id, e, header, content, at = T0, section = SECTIONS[e]) => db.prepare('INSERT INTO audit_program_boxes (id, section_id, header, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, section, header, content, at, at),
    clause: (id, e, key, no, fields = {}, version = TAX_V, at = T0) => db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, response_html, auditor_remarks_html, qualification_text_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, `ta${e.slice(1)}`, key, no, `Title ${no}`, version, fields.response ?? null, fields.remarks ?? null, fields.qualification ?? null, at, at),
  };
  return { ...f, add };
}

const ids = (hits) => hits.map((h) => h.id).sort();

test('a review note is found by content, response and title, with a snippet', (t) => {
  const { add, run } = typed(t);
  add.note('n1', 'E1', 'Closing balance', 'Please confirm the closing balance with the bank confirmation letter and explain the variance in the ledger '.repeat(3), null);
  add.note('n2', 'E1', 'Cash count', 'Count done', 'Cashier explained the pettyvoucher backlog');
  add.note('n3', 'E1', 'Debtor ageing query', 'Nothing here');
  const byContent = run('staff', 'variance').notes;
  assert.deepEqual(ids(byContent), ['n1']);
  assert.equal(byContent[0].kind, 'note');
  assert.equal(byContent[0].source, 'review-note');
  assert.equal(byContent[0].name, 'Closing balance');
  assert.ok(byContent[0].snippet.toLowerCase().includes('variance'));
  assert.ok(byContent[0].snippet.length <= 120);
  assert.equal(byContent[0].programId, null);
  assert.equal(byContent[0].clauseKey, null);
  assert.equal(byContent[0].engagementId, 'E1');
  assert.equal(byContent[0].clientName, 'Bankim Traders');
  assert.equal(byContent[0].financialYear, '2025-26');
  const byResponse = run('staff', 'pettyvoucher').notes;
  assert.deepEqual(ids(byResponse), ['n2']);
  assert.ok(byResponse[0].snippet.includes('pettyvoucher'));
  const byTitle = run('staff', 'ageing').notes;
  assert.deepEqual(ids(byTitle), ['n3']);
  assert.ok(byTitle[0].snippet.toLowerCase().includes('ageing'));
  // words may come from different fields
  assert.deepEqual(ids(run('staff', 'cash pettyvoucher').notes), ['n2']);
  assert.deepEqual(run('staff', 'variance zzzz').notes, []);
});

test('a note on a working paper box is named as a comment on a working paper', (t) => {
  const { add, run } = typed(t);
  add.note('n1', 'E1', 'Box: 9f8e7d', 'Please attach the voucher');
  add.note('n2', 'E1', 'Box number two', 'Please attach the voucher');
  const hits = run('staff', 'voucher').notes;
  assert.equal(hits.find((h) => h.id === 'n1').name, 'Comment on a working paper');
  assert.equal(hits.find((h) => h.id === 'n2').name, 'Box number two');
});

test('a risk is found by description and by audit response and is named by its area', (t) => {
  const { add, run } = typed(t);
  add.risk('r1', 'E1', 'Revenue recognition', 'Cut-off errors near the year end', 'Test shipping documents', 'Daily reconciliation');
  const byDescription = run('staff', 'cut-off').notes;
  assert.deepEqual(ids(byDescription), ['r1']);
  assert.equal(byDescription[0].name, 'Revenue recognition');
  assert.equal(byDescription[0].source, 'risk');
  assert.ok(byDescription[0].snippet.includes('Cut-off'));
  const byResponse = run('staff', 'shipping').notes;
  assert.deepEqual(ids(byResponse), ['r1']);
  assert.ok(byResponse[0].snippet.includes('shipping'));
  assert.deepEqual(ids(run('staff', 'revenue').notes), ['r1']);
  assert.deepEqual(ids(run('staff', 'daily reconciliation').notes), ['r1']);
});

test('working paper text is searched as plain text, never the tags', (t) => {
  const { add, run } = typed(t);
  add.box('b1', 'E1', 'Bank balances', '<p>Checked <strong>bank</strong> reconciliation &amp; cut-off</p>');
  add.box('b2', 'E1', 'Split', '<p>Agreed recon<b>ciliation</b> of cash</p>');
  add.box('b3', 'E1', 'Procedure header', '<p>unrelated words only</p>');
  add.box('b5', 'E1', 'Empty one', '');
  add.box('b4', 'E1', 'Procedure zero', '0');
  const hits = run('staff', 'bank reconciliation').notes;
  assert.deepEqual(ids(hits), ['b1']);
  assert.equal(hits[0].source, 'working-paper');
  assert.equal(hits[0].name, 'Procedure planning · Bank balances');
  assert.equal(hits[0].programId, 'p1');
  assert.equal(hits[0].clauseKey, null);
  assert.ok(hits[0].snippet.includes('bank reconciliation'));
  assert.deepEqual(ids(run('staff', 'cut-off').notes), ['b1']);
  assert.deepEqual(ids(run('staff', 'reconciliation').notes), ['b1', 'b2']);
  assert.deepEqual(run('staff', 'strong').notes, []);
  assert.deepEqual(run('staff', 'p>').notes, []);
  assert.deepEqual(run('staff', 'procedure').notes, []);
  assert.deepEqual(run('staff', 'planning').notes, []);
  assert.deepEqual(run('staff', 'header').notes, []);
  assert.deepEqual(run('staff', 'bank &amp').notes, []);
});

test('a working paper box in a not-applicable section is still searched', (t) => {
  const { db, add, run } = typed(t);
  db.exec("UPDATE audit_program_sections SET is_applicable = 0 WHERE id = 'sec1'");
  add.box('b1', 'E1', 'Header', 'plain excel text galena');
  assert.deepEqual(ids(run('staff', 'galena').notes), ['b1']);
});

test('a tax remark is found in the auditor remarks and the qualification, not the response', (t) => {
  const { add, run } = typed(t);
  add.clause('c1', 'E1', 'clause_21', '21', { remarks: '<p>Penalty under <b>section</b> paid late</p>', response: '<p>prefilled alpaca</p>' });
  add.clause('c2', 'E1', 'clause_22', '22', { qualification: '<p>Qualified: interest <i>unverified</i></p>' });
  const remark = run('staff', 'penalty paid').notes;
  assert.deepEqual(ids(remark), ['c1']);
  assert.equal(remark[0].source, 'tax-remark');
  assert.equal(remark[0].name, 'Clause 21');
  assert.equal(remark[0].clauseKey, 'clause_21');
  assert.equal(remark[0].programId, null);
  assert.ok(remark[0].snippet.includes('Penalty'));
  const qual = run('staff', 'unverified').notes;
  assert.deepEqual(ids(qual), ['c2']);
  assert.equal(qual[0].clauseKey, 'clause_22');
  assert.deepEqual(run('staff', 'alpaca').notes, []);
  assert.deepEqual(run('staff', 'section').notes.map((h) => h.id), ['c1']);
  assert.deepEqual(run('staff', 'strong').notes, []);
});

test('a clause row of another statutory version than its tax audit is not returned', (t) => {
  const { add, run } = typed(t);
  add.clause('c1', 'E1', 'clause_21', '21', { remarks: '<p>llama current</p>' });
  add.clause('c2', 'E1', 'clause_22', '22', { remarks: '<p>llama old</p>' }, 'OTHER');
  assert.deepEqual(ids(run('staff', 'llama').notes), ['c1']);
});

test('every typed source respects access, archived assignments and strangers', (t) => {
  const { add, run } = typed(t);
  for (const e of ['E1', 'E2', 'E3']) {
    add.note(`n-${e}`, e, 'Note', 'quartz in a note');
    add.risk(`r-${e}`, e, 'Area', 'quartz in a risk');
    add.box(`b-${e}`, e, 'Header', '<p>quartz in a box</p>');
    add.clause(`c-${e}`, e, 'clause_1', '1', { remarks: '<p>quartz in a remark</p>' });
  }
  const expected = (list) => list.flatMap((e) => [`n-${e}`, `r-${e}`, `b-${e}`, `c-${e}`]).sort();
  assert.deepEqual(ids(run('staff', 'quartz').notes), expected(['E1']));
  assert.deepEqual(ids(run('manager', 'quartz').notes), expected(['E1']));
  assert.deepEqual(run('stranger', 'quartz').notes, []);
  assert.equal(run('stranger', 'quartz').notesMore, false);
  for (const user of ['admin', 'partner']) {
    assert.deepEqual(ids(run(user, 'quartz').notes), expected(['E1', 'E2']), user);
  }
  assert.equal(run('admin', 'quartz').notesMore, false);
});

test('notesMore: nine visible matches give eight and true', (t) => {
  const { add, run } = typed(t);
  for (let i = 1; i <= 9; i += 1) add.note(`n${i}`, 'E1', `Note ${i}`, 'topaz finding', null, `2026-05-0${i}T00:00:00Z`);
  const out = run('staff', 'topaz');
  assert.equal(out.notes.length, 8);
  assert.equal(out.notesMore, true);
  assert.deepEqual(out.notes.map((h) => h.id), ['n9', 'n8', 'n7', 'n6', 'n5', 'n4', 'n3', 'n2']);
  // spread over sources
  const t2 = typed(t);
  for (let i = 1; i <= 3; i += 1) {
    t2.add.note(`n${i}`, 'E1', 'N', 'opal');
    t2.add.risk(`r${i}`, 'E1', 'R', 'opal');
    t2.add.box(`b${i}`, 'E1', 'H', '<p>opal</p>');
  }
  const mixed = t2.run('staff', 'opal');
  assert.equal(mixed.notes.length, 8);
  assert.equal(mixed.notesMore, true);
});

test('notesMore ignores hidden matches', (t) => {
  const { add, run } = typed(t);
  for (let i = 1; i <= 20; i += 1) {
    add.note(`h${i}`, 'E2', `Hidden ${i}`, 'garnet');
    add.risk(`hr${i}`, 'E3', 'Hidden', 'garnet');
    add.box(`hb${i}`, 'E2', 'H', '<p>garnet</p>');
  }
  add.note('v1', 'E1', 'Visible', 'garnet');
  add.box('v2', 'E1', 'H', '<p>garnet</p>');
  const out = run('staff', 'garnet');
  assert.equal(out.notes.length, 2);
  assert.equal(out.notesMore, false);
});

test('notesMore ignores HTML rows that only match in the raw markup', (t) => {
  const { add, run } = typed(t);
  for (let i = 1; i <= 9; i += 1) add.box(`x${i}`, 'E1', 'H', `<p class="beryl">tag only ${i}</p>`, `2026-05-0${i}T00:00:00Z`);
  for (let i = 1; i <= 9; i += 1) add.clause(`y${i}`, 'E1', `clause_${i}`, `${i}`, { remarks: `<span style="beryl">tag only ${i}</span>` });
  add.box('real', 'E1', 'H', '<p>a real beryl here</p>', '2026-01-01T00:00:00Z');
  const out = run('staff', 'beryl');
  assert.deepEqual(ids(out.notes), ['real']);
  assert.equal(out.notesMore, false);
});

test('an HTML source is read up to the scan cap only', (t) => {
  assert.equal(NOTE_SCAN_CAP, 1000);
  const { db, add, run } = typed(t);
  add.box('target', 'E1', 'H', '<p>one agate</p>', '2026-01-01T00:00:00Z');
  const ins = db.prepare('INSERT INTO audit_program_boxes (id, section_id, header, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  for (let i = 0; i < 2100; i += 1) ins.run(`f${i}`, 'sec1', 'H', `<p>filler ${i}</p>`, '2026-06-01T00:00:00Z', '2026-06-01T00:00:00Z');
  db.exec('COMMIT');
  let out;
  assert.doesNotThrow(() => { out = run('staff', 'agate'); });
  assert.equal(out.notesMore, false);

  // count the box rows the search reads
  let rowsRead = 0;
  const counting = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      if (!/audit_program_boxes/.test(sql)) return stmt;
      return { all: (...args) => { const rows = stmt.all(...args); rowsRead += rows.length; return rows; }, get: (...args) => stmt.get(...args) };
    },
  };
  const context = getAuthorizationContext(db, 'staff');
  const small = searchAll(counting, context, 'agate', { noteScanCap: 50 });
  assert.ok(rowsRead <= 50, `read ${rowsRead}`);
  assert.deepEqual(small.notes, []);
  assert.equal(small.notesMore, false);
  rowsRead = 0;
  const wide = searchAll(counting, context, 'agate', { noteScanCap: 5000 });
  assert.deepEqual(wide.notes.map((h) => h.id), ['target']);
  assert.ok(rowsRead > NOTE_SCAN_CAP);
});

test('a missing typed table skips only that source', (t) => {
  const tables = {
    review_notes: 'n1', risks: 'r1', audit_program_boxes: 'b1', tax_audit_clause_responses: 'c1',
  };
  for (const [dropped] of Object.entries(tables)) {
    const { db, add, run } = typed(t);
    add.note('n1', 'E1', 'N', 'jasper');
    add.risk('r1', 'E1', 'R', 'jasper');
    add.box('b1', 'E1', 'H', '<p>jasper</p>');
    add.clause('c1', 'E1', 'clause_1', '1', { remarks: '<p>jasper</p>' });
    db.exec(`DROP TABLE ${dropped}`);
    let out;
    assert.doesNotThrow(() => { out = run('staff', 'jasper'); }, dropped);
    assert.deepEqual(ids(out.notes), Object.values(tables).filter((id) => id !== tables[dropped]).sort(), dropped);
    assert.deepEqual(run('staff', 'bank').files.length > 0, true);
  }
  const { db, run } = typed(t);
  db.exec('DROP TABLE tax_audit_engagements; DROP TABLE audit_program_sections');
  assert.doesNotThrow(() => run('staff', 'jasper'));
});

test('names starting with the typed text come first, then the newest', (t) => {
  const { add, run } = typed(t);
  add.note('old', 'E1', 'Plain note', 'sapphire inside', null, '2026-01-01T00:00:00Z');
  add.note('new', 'E1', 'Other note', 'sapphire inside', null, '2026-03-01T00:00:00Z');
  add.risk('first', 'E1', 'Sapphire exposure', 'text', null, null, '2025-01-01T00:00:00Z');
  assert.deepEqual(run('staff', 'sapphire').notes.map((h) => h.id), ['first', 'new', 'old']);
});

test('file and assignment hits have the one hit shape', (t) => {
  const { run } = fixture(t);
  const out = run('manager', 'bank');
  for (const hit of [...out.files, ...run('manager', 'bankim').assignments]) {
    assert.equal(hit.snippet, '');
    assert.equal(hit.programId, null);
    assert.equal(hit.clauseKey, null);
  }
  assert.deepEqual(out.notes, []);
  assert.equal(out.notesMore, false);
});

test('a Box: title takes no part in the match or the snippet', (t) => {
  const { add, run } = typed(t);
  add.note('n1', 'E1', 'Box: 9f8e7dxyz', 'Attach the voucher');
  assert.deepEqual(run('staff', 'box').notes, []);
  assert.deepEqual(run('staff', '9f8e7d').notes, []);
  assert.deepEqual(run('staff', 'comment').notes, []);
  const hit = run('staff', 'voucher').notes[0];
  assert.equal(hit.name, 'Comment on a working paper');
  assert.ok(!hit.snippet.includes('9f8e7d'));
  add.note('n2', 'E1', 'Box: 1a2b', 'nothing');
  add.note('n3', 'E1', 'Boxed goods', 'nothing');
  assert.deepEqual(run('staff', 'boxed').notes.map((h) => h.id), ['n3']);
});

function setYear(db, engagement, year) {
  db.prepare('UPDATE engagements SET financial_year = ? WHERE id = ?').run(year, engagement);
}

test('tax remarks follow the screen rule for the form of the financial year', (t) => {
  for (const [year, form, keep] of [
    ['2026-27', 'f26', 'f26_5'], ['FY 2027-28', 'f26', 'f26_5'], ['2026\u201327', 'f26', 'f26_5'], ['2026-2027', 'f26', 'f26_5'],
    ['2025-26', '3cd', 'clause_22'], ['2024-25', '3cd', 'clause_22'],
    ['2026-28', '3cd', 'clause_22'], ['soon', '3cd', 'clause_22'], ['', '3cd', 'clause_22'],
  ]) {
    const { db, add, run } = typed(t);
    setYear(db, 'E1', year);
    db.exec("UPDATE tax_audit_engagements SET statutory_version = 'x' WHERE 0");
    db.exec(`INSERT INTO tax_audit_engagements (id, engagement_id, statutory_version) VALUES ('taf', 'E1', '${F26_V}')`);
    add.clause('c3d', 'E1', 'clause_22', '22', { remarks: '<p>onyx remark</p>' });
    db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, auditor_remarks_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('c26', 'taf', 'f26_5', '5', 'T', F26_V, '<p>onyx remark</p>', T0, T0);
    // a 3CD key under the Form 26 audit and an f26 key under the 3CD audit never open
    db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, auditor_remarks_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('bad1', 'taf', 'clause_9', '9', 'T', F26_V, '<p>onyx remark</p>', T0, T0);
    db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, auditor_remarks_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('bad2', 'ta1', 'f26_9', '9', 'T', TAX_V, '<p>onyx remark</p>', T0, T0);
    const hits = run('staff', 'onyx').notes;
    assert.deepEqual(hits.map((h) => h.clauseKey), [keep], `${year} ${form}`);
    assert.equal(hits[0].source, 'tax-remark');
  }
});

test('a second identical search does not convert the HTML again, a changed row is read again', (t) => {
  clearNoteTextCache();
  const { db, add, run } = typed(t);
  add.box('b1', 'E1', 'H', '<p>one citrine</p>');
  add.clause('c1', 'E1', 'clause_1', '1', { remarks: '<p>citrine remark</p>' });
  const original = textTools.plainText;
  let calls = 0;
  textTools.plainText = (value) => { calls += 1; return original(value); };
  t.after(() => { textTools.plainText = original; });
  assert.deepEqual(ids(run('staff', 'citrine').notes), ['b1', 'c1']);
  const first = calls;
  assert.ok(first >= 2);
  assert.deepEqual(ids(run('staff', 'citrine').notes), ['b1', 'c1']);
  assert.equal(calls, first);
  // another word on the same rows still uses the cache
  assert.deepEqual(ids(run('staff', 'remark').notes), ['c1']);
  assert.equal(calls, first);
  // the row changes: read again
  db.prepare("UPDATE audit_program_boxes SET content = '<p>now peridot</p>', updated_at = '2026-09-09T00:00:00Z' WHERE id = 'b1'").run();
  assert.deepEqual(run('staff', 'citrine').notes.map((h) => h.id), ['c1']);
  assert.deepEqual(run('staff', 'peridot').notes.map((h) => h.id), ['b1']);
  assert.ok(calls > first);
  // access is still applied on a warm cache
  assert.deepEqual(run('stranger', 'peridot').notes, []);
  assert.equal(TEXT_CACHE_MAX, 5000);
});

test('measured: a no-match search over 1,000 boxes and 1,000 clauses of about 5 KB', (t) => {
  clearNoteTextCache();
  const { db, run } = typed(t);
  const body = `<p>${'Some <b>bold</b> working paper text &amp; figures. '.repeat(100)}</p>`;
  db.exec('BEGIN');
  const box = db.prepare('INSERT INTO audit_program_boxes (id, section_id, header, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  const clause = db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, auditor_remarks_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < 1000; i += 1) {
    box.run(`mb${i}`, 'sec1', 'H', body + i, T0, T0);
    clause.run(`mc${i}`, 'ta1', `clause_${i}`, String(i), 'T', TAX_V, body + i, T0, T0);
  }
  db.exec('COMMIT');
  const timed = () => { const start = process.hrtime.bigint(); const out = run('staff', 'zzzzqq'); return { ms: Number(process.hrtime.bigint() - start) / 1e6, out }; };
  const first = timed();
  const second = timed();
  console.log(`no-match search, 1000 boxes + 1000 clauses of ~5 KB: first ${first.ms.toFixed(0)} ms, second ${second.ms.toFixed(0)} ms`);
  assert.deepEqual(first.out.notes, []);
  assert.ok(second.ms < first.ms * 2 + 50);
});

test('a box is returned only when the Audit Execution page filter would find the words too', (t) => {
  const { add, run } = typed(t);
  add.box('e1', 'E1', 'H', '<p>Tom &amp; Jerry quarry</p>');
  add.box('e2', 'E1', 'H', 'start < hiddenword > tail quarry');
  add.box('e3', 'E1', 'H', '<p>Plain quarry text</p>');
  assert.deepEqual(ids(run('staff', 'quarry').notes), ['e1', 'e2', 'e3']);
  // reachable only through the entity (the page does not decode &amp;)
  add.box('e4', 'E1', 'H', '<p>Fee &#8377;500 &amp; quarry</p>');
  assert.deepEqual(run('staff', '₹500').notes, []);
  assert.deepEqual(run('staff', '& quarry').notes.map((h) => h.id).sort(), ['e1', 'e4']);
  assert.deepEqual(ids(run('staff', 'tom jerry').notes), ['e1']);
  // text between a stray < and > is removed by the page rule
  assert.deepEqual(run('staff', 'hiddenword').notes, []);
  assert.deepEqual(run('staff', 'hiddenword quarry').notes, []);
  assert.deepEqual(ids(run('staff', 'start tail').notes), ['e2']);
});

test('stray statutory versions and key kinds do not use up the scan cap', (t) => {
  const { db, add, run } = typed(t);
  setYear(db, 'E1', '2025-26');
  add.clause('good', 'E1', 'clause_1', '1', { remarks: '<p>amber remark</p>' }, TAX_V, '2026-01-01T00:00:00Z');
  const ins = db.prepare('INSERT INTO tax_audit_clause_responses (id, tax_audit_id, clause_key, clause_no, clause_title, statutory_version, auditor_remarks_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  for (let i = 0; i < 1200; i += 1) ins.run(`s${i}`, 'ta1', `f26_${i}`, String(i), 'T', TAX_V, '<p>amber stray</p>', '2026-06-01T00:00:00Z', '2026-06-01T00:00:00Z');
  db.exec('COMMIT');
  assert.deepEqual(ids(run('staff', 'amber').notes), ['good']);
});

test('the text cache is bounded by the characters it holds', (t) => {
  clearNoteTextCache();
  const { db, add, run } = typed(t);
  for (let i = 0; i < 20; i += 1) add.box(`k${i}`, 'E1', 'H', `<p>${'filler text '.repeat(10)} ${i}</p>`);
  t.after(() => setTextCacheCharLimit(0));
  setTextCacheCharLimit(1000);
  run('staff', 'zzzzqq');
  const stats = textCacheStats(db);
  assert.ok(stats.chars <= 1000, JSON.stringify(stats));
  assert.ok(stats.entries > 0 && stats.entries < 20, JSON.stringify(stats));
  setTextCacheCharLimit(0);
  clearNoteTextCache();
  run('staff', 'zzzzqq');
  assert.equal(textCacheStats(db).entries, 20);
});

// T-141 step 15: a Vault file's places come from the evidence-links service (scripts/test-evidence-links.cjs covers
// every registered kind on the full schema). Where the link tables cannot be read, the files are found as before.
test('a Vault file whose places cannot be read is still found, without places', (t) => {
  const { run } = fixture(t);
  const file = run('staff', 'bank statement').files.find((hit) => hit.id === 'ev1');
  assert.ok(file);
  assert.equal(file.uses, undefined);
});
