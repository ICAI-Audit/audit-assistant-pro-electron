'use strict';

// PAF step 1.5 exit tests: TC-EVD-01 to 06, TC-MIG-06, assembly protection and
// the legacy-link reconciliation (OD-03, OD-07). Synthetic data, a temporary
// database, the real authorization context.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { upgradePermanentFile } = require('../electron/permanent-file/migration.cjs');
const { uploadVersion } = require('../electron/permanent-file/documents.cjs');
const { getAuthorizationContext, engagementClientChangeError } = require('../electron/sqlite-authorization.cjs');
const { verifyChain } = require('../electron/permanent-file/audit.cjs');

const ROLES = { admin: 'admin', partner: 'partner', partner2: 'partner', manager: 'manager', senior: 'senior',
  staff: 'staff', seniorOther: 'senior', managerB: 'manager' };

function build(t, { legacy = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-evd-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1, is_hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A'), ('client-b','B');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES
      ('eng-a','client-a','Audit A 24-25','2024-25','A'), ('eng-a2','client-a','Audit A 25-26','2025-26','A'), ('eng-b','client-b','Audit B','2024-25','B');
  `);
  for (const [user, role] of Object.entries(ROLES)) {
    db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(user);
    db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(user, role);
  }
  for (const user of ['partner', 'partner2', 'manager', 'senior', 'staff']) db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', ?)").run(user);
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a2', 'seniorOther')").run();
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-b', 'managerB')").run();
  const storageDir = path.join(dir, 'files');
  const handler = createPermanentFileHandler({
    getDb: () => db,
    getContext: (database, event) => {
      if (!event.user) throw new Error('Authentication required.');
      return getAuthorizationContext(database, event.user);
    },
    backupDir: path.join(dir, 'backup'), storageDir, openDb: (file) => new DatabaseSync(file, { readOnly: true }),
  });
  const as = (user) => (request) => handler({ user }, request);
  const old = { documents: [] };
  if (legacy) {
    // The database as the previous build left it: five tables, document-level links, no PAF tables.
    upgradePermanentFile(db, path.join(dir, 'backup-old'));
    const put = (userId, clientId, category, name, bytes, engagementIds, documentId) => uploadVersion({
      db, root: storageDir, context: { userId, isAdmin: false }, clientId, category, name, documentId, fileName: 'x.pdf',
      bytes: Buffer.from(bytes), engagementIds });
    const one = put('senior', 'client-a', 'PF-02', 'Charter', [1, 1], ['eng-a', 'eng-a2']);
    const multi = put('senior', 'client-a', 'PF-07', 'Licence', [2, 2], ['eng-a']);
    const multi2 = put('senior', 'client-a', 'PF-07', undefined, [3, 3], [], multi.documentId);
    const other = put('managerB', 'client-b', 'PF-02', 'B deed', [4, 4], ['eng-b']);
    old.documents = { one, multi, multi2, other };
    // A cross-client legacy link, as the previous build could have stored (BD-02).
    db.exec('PRAGMA foreign_keys=OFF');
    db.prepare('INSERT INTO permanent_file_engagements (document_id, engagement_id) VALUES (?, ?)').run(other.documentId, 'eng-a');
    db.exec('PRAGMA foreign_keys=ON');
  }
  return { db, dir, as, storageDir, old };
}

async function up(as, user, over = {}) {
  const result = await as(user)({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Charter', fileName: 'charter.pdf',
    bytes: new Uint8Array([1, 2, 3]), engagementIds: [], ...over });
  assert.equal(result.success, true, result.error);
  return result.data;
}

const link = (as, user, versionId, engagementId = 'eng-a', over = {}) => as(user)({ action: 'evidence.link', clientId: 'client-a', engagementId, versionId, ...over });
const evidenceRows = (db) => db.prepare('SELECT * FROM paf_engagement_evidence ORDER BY linked_at, id').all().map((r) => ({ ...r }));

async function assembled(as, engagementId = 'eng-a', reportDate = '2026-01-15') {
  assert.equal((await as('partner')({ action: 'assembly.setReportDate', clientId: 'client-a', engagementId, reportDate })).success, true);
  const done = await as('partner')({ action: 'assembly.assemble', clientId: 'client-a', engagementId, assembledOn: '2026-02-10' });
  assert.equal(done.success, true, done.error);
  return done.data.assembly;
}

test('TC-EVD-01 an exact version is linked to an engagement, by someone who may link and is on that engagement', async (t) => {
  const { as, db } = build(t);
  const doc = await up(as, 'staff');
  assert.equal((await link(as, 'staff', doc.versionId)).code, 'DENIED', 'Staff may not link');
  assert.equal((await link(as, 'admin', doc.versionId)).code, 'DENIED', 'Admin needs a grant');
  assert.equal((await link(as, 'seniorOther', doc.versionId)).code, 'DENIED', 'on the client, but not on this engagement');
  const linked = await link(as, 'senior', doc.versionId);
  assert.equal(linked.success, true, linked.error);
  assert.equal(linked.data.created, true);
  assert.equal((await link(as, 'senior', doc.versionId)).data.created, false, 'linking twice is one link');
  assert.equal((await link(as, 'partner', doc.versionId, 'eng-a2')).success, true, 'a Partner needs no assignment to the engagement');
  const list = await as('senior')({ action: 'evidence.list', clientId: 'client-a', engagementId: 'eng-a' });
  assert.deepEqual(list.data.evidence.map((e) => [e.versionId, e.status, e.integrity, e.linkedBy]), [[doc.versionId, 'active', 'ok', 'senior']]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_engagement_evidence').get().n, 2);
  // Unlinking needs a reason and keeps the row.
  const id = list.data.evidence[0].id;
  assert.equal((await as('senior')({ action: 'evidence.unlink', clientId: 'client-a', evidenceId: id, reason: 'short' })).code, 'INVALID');
  assert.equal((await as('senior')({ action: 'evidence.unlink', clientId: 'client-a', evidenceId: id, reason: 'Linked to the wrong year' })).success, true);
  assert.equal(db.prepare('SELECT status FROM paf_engagement_evidence WHERE id = ?').get(id).status, 'unlinked');
  assert.equal((await link(as, 'senior', doc.versionId)).data.created, true, 'it can be linked again');
  const events = db.prepare("SELECT action, user_id FROM paf_audit_events WHERE record_type = 'evidence' ORDER BY seq").all().map((e) => [e.action, e.user_id]);
  assert.deepEqual(events, [['evidence.linked', 'senior'], ['evidence.linked', 'partner'], ['evidence.unlinked', 'senior'], ['evidence.linked', 'senior']]);
});

test('TC-EVD-02 another client\'s version or engagement is refused at the IPC and by the database', async (t) => {
  const { as, db } = build(t);
  const a = await up(as, 'staff');
  const b = (await as('managerB')({ action: 'upload', clientId: 'client-b', category: 'PF-02', name: 'B', fileName: 'b.pdf', bytes: new Uint8Array([9]), engagementIds: ['eng-b'] })).data;
  assert.equal((await link(as, 'senior', b.versionId)).code, 'NOT_FOUND');
  assert.equal((await link(as, 'senior', a.versionId, 'eng-b')).code, 'NOT_FOUND');
  assert.equal((await as('senior')({ action: 'evidence.link', clientId: 'client-a', engagementId: 'eng-a', versionId: a.versionId, revisionId: 'x' })).code, 'INVALID');
  assert.equal((await as('senior')({ action: 'evidence.link', clientId: 'client-a', engagementId: 'eng-a' })).code, 'INVALID');
  assert.equal((await as('staff')({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'X', fileName: 'x.pdf', bytes: new Uint8Array([1]), engagementIds: ['eng-b'] })).success, false);
  assert.equal((await as('senior')({ action: 'updateMetadata', clientId: 'client-a', versionId: b.versionId, verificationStatus: 'unverified', reviewedDate: null, expiryDate: null, documentYear: null, keywords: null, engagementIds: [] })).success, false);
  // The database refuses what the application would have refused.
  const insert = (clientId, engagementId, documentId, versionId) => db.prepare(`INSERT INTO paf_engagement_evidence
    (id, client_id, engagement_id, document_id, version_id, linked_by, linked_at) VALUES (?, ?, ?, ?, ?, 'x', '2026-01-01')`)
    .run(`id-${Math.random()}`, clientId, engagementId, documentId, versionId);
  assert.throws(() => insert('client-a', 'eng-b', a.documentId, a.versionId), /FOREIGN KEY/);
  assert.throws(() => insert('client-a', 'eng-a', b.documentId, b.versionId), /FOREIGN KEY/);
  assert.throws(() => insert('client-a', 'eng-a', a.documentId, b.versionId), /FOREIGN KEY/, 'version of another document');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_engagement_evidence WHERE client_id = 'client-a'").get().n, 0);
});

test('TC-EVD-03 a new version leaves what past engagements relied on untouched', async (t) => {
  const { as, db } = build(t);
  const v1 = await up(as, 'senior', { engagementIds: ['eng-a'] });
  const v2 = await up(as, 'staff', { documentId: v1.documentId, fileName: 'charter-v2.pdf', bytes: new Uint8Array([4, 5, 6]) });
  const rows = (await as('staff')({ action: 'list', clientId: 'client-a' })).data.documents;
  assert.deepEqual(rows.map((r) => [r.version, r.engagementIds]), [[2, []], [1, ['eng-a']]]);
  assert.equal((await link(as, 'seniorOther', v2.versionId, 'eng-a2')).success, true);
  const after = (await as('staff')({ action: 'list', clientId: 'client-a' })).data.documents;
  assert.deepEqual(after.map((r) => [r.version, r.engagementIds]), [[2, ['eng-a2']], [1, ['eng-a']]]);
  const e = (await as('senior')({ action: 'evidence.list', clientId: 'client-a', engagementId: 'eng-a' })).data.evidence;
  assert.deepEqual(e.map((x) => x.versionId), [v1.versionId]);
  // Unlinking the old one through the document screen's metadata path touches only that version.
  const meta = (versionId, engagementIds, reason) => as('senior')({ action: 'updateMetadata', clientId: 'client-a', versionId, verificationStatus: 'unverified', reviewedDate: null, expiryDate: null, documentYear: null, keywords: null, engagementIds, ...(reason ? { reason } : {}) });
  assert.equal((await meta(v1.versionId, [])).success, false, 'removing a link needs a reason');
  assert.equal((await meta(v1.versionId, [], 'Relied on the later version')).success, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_engagement_evidence WHERE status = 'active'").get().n, 1);
  assert.equal(db.prepare("SELECT version_id FROM paf_engagement_evidence WHERE status = 'active'").get().version_id, v2.versionId);
});

test('TC-EVD-04 once assembled, the evidence cannot be replaced, unlinked or changed, only amended', async (t) => {
  const { as, db } = build(t);
  const v1 = await up(as, 'senior', { engagementIds: ['eng-a'] });
  const v2 = await up(as, 'senior', { name: 'Other', category: 'PF-05' });
  // Only a Partner (or an Admin with a grant) assembles; the report date comes first; no future dates.
  const set = (user, reportDate) => as(user)({ action: 'assembly.setReportDate', clientId: 'client-a', engagementId: 'eng-a', reportDate });
  assert.equal((await set('manager', '2026-01-15')).code, 'DENIED');
  assert.equal((await set('admin', '2026-01-15')).code, 'DENIED');
  assert.equal((await set('partner', '2099-01-01')).success, false);
  assert.equal((await as('partner')({ action: 'assembly.assemble', clientId: 'client-a', engagementId: 'eng-a' })).code, 'INVALID', 'no report date yet');
  assert.equal((await set('partner', '2026-01-15')).success, true);
  assert.equal((await set('partner', '2026-01-20')).success, true, 'the date can still be corrected before assembly');
  const early = await as('partner')({ action: 'assembly.assemble', clientId: 'client-a', engagementId: 'eng-a', assembledOn: '2026-01-19' });
  assert.equal(early.code, 'INVALID', 'not before the report date');
  const before = evidenceRows(db);
  const made = await as('partner')({ action: 'assembly.assemble', clientId: 'client-a', engagementId: 'eng-a', assembledOn: '2026-02-10' });
  assert.equal(made.success, true, made.error);
  assert.equal(made.data.assembly.assembledBy, 'partner');
  assert.equal(made.data.assembly.dueDate, null, 'the 60-day period is not calculated (OD-17)');
  assert.match(made.data.assembly.note, /no new audit procedure/);
  assert.equal((await as('partner')({ action: 'assembly.assemble', clientId: 'client-a', engagementId: 'eng-a' })).code, 'CONFLICT');
  assert.equal((await set('partner', '2026-03-01')).code, 'LOCKED');
  // Link, unlink, replace through metadata: refused as locked, nothing changes.
  assert.equal((await link(as, 'senior', v2.versionId)).code, 'LOCKED');
  assert.equal((await as('senior')({ action: 'evidence.unlink', clientId: 'client-a', evidenceId: before[0].id, reason: 'Wrong document chosen' })).code, 'LOCKED');
  const meta = (engagementIds, reason) => as('senior')({ action: 'updateMetadata', clientId: 'client-a', versionId: v1.versionId, verificationStatus: 'unverified', reviewedDate: null, expiryDate: null, documentYear: null, keywords: null, engagementIds, ...(reason ? { reason } : {}) });
  assert.equal((await meta([], 'Trying to take it out')).code, 'LOCKED');
  const other = await as('partner')({ action: 'updateMetadata', clientId: 'client-a', versionId: v1.versionId, verificationStatus: 'unverified', reviewedDate: null, expiryDate: null, documentYear: null, keywords: null, engagementIds: ['eng-a', 'eng-a2'] });
  assert.equal(other.success, true, other.error);
  assert.deepEqual(evidenceRows(db).filter((r) => r.engagement_id === 'eng-a'), before, 'the assembled engagement\'s evidence is exactly as it was');
  // Even a caller that skips the application is stopped by the database.
  assert.throws(() => db.prepare("UPDATE paf_engagement_evidence SET status = 'unlinked' WHERE engagement_id = 'eng-a'").run(), /assembled/);
  assert.throws(() => db.prepare("UPDATE paf_engagement_evidence SET reason = 'x' WHERE engagement_id = 'eng-a'").run(), /assembled/);
  assert.throws(() => db.prepare(`INSERT INTO paf_engagement_evidence (id, client_id, engagement_id, document_id, version_id, linked_by, linked_at)
    SELECT 'late', 'client-a', 'eng-a', document_id, id, 'x', '2026-03-01' FROM permanent_file_versions WHERE id = ?`).run(v2.versionId), /assembled/);
  assert.throws(() => db.prepare('DELETE FROM paf_engagement_evidence').run(), /retained/);
  assert.throws(() => db.prepare("UPDATE paf_engagement_assembly SET assembled_on = NULL WHERE engagement_id = 'eng-a'").run(), /cannot be reopened/);
  assert.throws(() => db.prepare('DELETE FROM paf_engagement_assembly').run(), /retained/);
  // Assembly protects this file only: another engagement of the same client stays editable, and the client of an assembled engagement cannot be changed.
  assert.equal((await link(as, 'partner', v2.versionId, 'eng-a2')).success, true);
  const admin = getAuthorizationContext(db, 'admin');
  assert.match(engagementClientChangeError(db, admin, { client_id: 'client-b' }, [{ id: 'eng-a', client_id: 'client-a' }]), /cannot be changed/);
  assert.equal(engagementClientChangeError(db, admin, { client_id: 'client-b' }, [{ id: 'eng-zzz', client_id: 'client-a' }]), null);
  // Events.
  assert.deepEqual(db.prepare("SELECT action, user_id FROM paf_audit_events WHERE record_type = 'assembly' ORDER BY seq").all().map((e) => [e.action, e.user_id]),
    [['assembly.report_date_set', 'partner'], ['assembly.report_date_set', 'partner'], ['engagement.assembled', 'partner']]);
  assert.equal(verifyChain(db).ok, true);
});

test('TC-EVD-05 an amendment keeps the original, needs a reason, and is reviewed by someone else when they act', async (t) => {
  const { as, db } = build(t);
  const v1 = await up(as, 'senior', { engagementIds: ['eng-a'] });
  const v2 = await up(as, 'senior', { name: 'Replacement', category: 'PF-05' });
  const amend = (user, over) => as(user)({ action: 'evidence.amend', clientId: 'client-a', engagementId: 'eng-a', ...over });
  assert.equal((await amend('partner', { kind: 'add', versionId: v2.versionId, reason: 'Not yet assembled, so no amendment' })).code, 'CONFLICT');
  await assembled(as);
  const original = evidenceRows(db)[0];
  assert.equal((await amend('senior', { kind: 'add', versionId: v2.versionId, reason: 'A long enough reason' })).code, 'DENIED');
  assert.equal((await amend('partner', { kind: 'add', versionId: v2.versionId, reason: 'too short' })).code, 'INVALID');
  assert.equal((await amend('partner', { kind: 'add', versionId: v2.versionId })).code, 'INVALID');
  const added = await amend('partner', { kind: 'add', versionId: v2.versionId, reason: 'Late-found board resolution' });
  assert.equal(added.success, true, added.error);
  const replaced = await amend('partner', { kind: 'replace', evidenceId: original.id, versionId: v2.versionId, reason: 'Superseded by the corrected deed' });
  assert.equal(replaced.success, true, replaced.error);
  const withdrawn = await amend('partner', { kind: 'withdraw', evidenceId: added.data.evidenceId, reason: 'Added by mistake, withdrawing' });
  assert.equal(withdrawn.success, true, withdrawn.error);
  assert.equal((await amend('partner', { kind: 'withdraw', evidenceId: original.id, reason: 'Already replaced above' })).code, 'CONFLICT');
  assert.deepEqual(evidenceRows(db)[0], original, 'the original row is never edited');
  const list = (await as('senior')({ action: 'evidence.list', clientId: 'client-a', engagementId: 'eng-a' })).data.evidence;
  const byId = Object.fromEntries(list.map((e) => [e.id, e]));
  assert.equal(byId[original.id].status, 'superseded');
  assert.equal(byId[added.data.evidenceId].status, 'superseded');
  assert.equal(byId[replaced.data.evidenceId].status, 'active');
  assert.equal(byId[withdrawn.data.evidenceId].status, 'unlinked');
  assert.ok(list.filter((e) => e.afterAssembly).every((e) => e.reason && e.linkedBy === 'partner' && e.reviews.length === 0), 'awaiting review: nothing pre-filled');
  // Review: not the amender; needs the approve capability; recorded when they act; once each.
  const review = (user, evidenceId, over = {}) => as(user)({ action: 'evidence.amendment.review', clientId: 'client-a', evidenceId, outcome: 'accepted', ...over });
  assert.equal((await review('partner', replaced.data.evidenceId)).code, 'DENIED', 'not the person who made it');
  assert.equal((await review('manager', replaced.data.evidenceId)).code, 'DENIED', 'no approve grant');
  assert.equal((await review('partner2', original.id)).code, 'NOT_FOUND', 'only amendments are reviewed');
  assert.equal((await review('partner2', replaced.data.evidenceId, { outcome: 'maybe' })).code, 'INVALID');
  const done = await review('partner2', replaced.data.evidenceId, { comments: 'Agreed to the corrected deed' });
  assert.equal(done.success, true, done.error);
  assert.equal((await review('partner2', replaced.data.evidenceId)).code, 'CONFLICT');
  const reviewed = (await as('senior')({ action: 'evidence.list', clientId: 'client-a', engagementId: 'eng-a' })).data.evidence.find((e) => e.id === replaced.data.evidenceId);
  assert.deepEqual(reviewed.reviews.map((r) => [r.reviewerId, r.outcome]), [['partner2', 'accepted']]);
  assert.throws(() => db.prepare("UPDATE paf_amendment_reviews SET outcome = 'not_accepted'").run(), /append-only/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_audit_events WHERE action IN ('evidence.amended','evidence.amendment_reviewed')").get().n, 4);
});

test('TC-EVD-06 an altered or missing stored file is detected', async (t) => {
  const { as, storageDir } = build(t);
  const v1 = await up(as, 'senior', { engagementIds: ['eng-a'] });
  const v2 = await up(as, 'senior', { name: 'Second', category: 'PF-05', engagementIds: ['eng-a'] });
  const status = async () => Object.fromEntries((await as('senior')({ action: 'evidence.list', clientId: 'client-a', engagementId: 'eng-a' })).data.evidence.map((e) => [e.versionId, e.integrity]));
  assert.deepEqual(await status(), { [v1.versionId]: 'ok', [v2.versionId]: 'ok' });
  const [first, second] = fs.readdirSync(storageDir).sort();
  fs.appendFileSync(path.join(storageDir, first), 'x');
  fs.rmSync(path.join(storageDir, second));
  const seen = Object.values(await status()).sort();
  assert.deepEqual(seen, ['mismatch', 'missing']);
  for (const row of (await as('senior')({ action: 'list', clientId: 'client-a' })).data.documents) {
    assert.equal((await as('senior')({ action: 'download', clientId: 'client-a', versionId: row.versionId, purpose: 'preview' })).success, false, 'the altered file is not released');
  }
});

test('TC-MIG-06 existing links all start unresolved; nothing is linked until an authorised person decides', async (t) => {
  const { as, db, old } = build(t, { legacy: true });
  const before = db.prepare('SELECT COUNT(*) AS n FROM permanent_file_engagements').get().n;
  assert.equal(before, 5);
  // First use upgrades the database.
  const list = await as('senior')({ action: 'list', clientId: 'client-a' });
  assert.equal(list.success, true, list.error);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_legacy_links').get().n, before);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_legacy_links WHERE status = 'unresolved'").get().n, before);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_engagement_evidence').get().n, 0, 'none auto-linked');
  assert.ok(list.data.documents.every((d) => d.engagementIds.length === 0), 'the document list no longer shows unverified links as evidence');
  assert.equal(list.data.legacyLinks.length, 3, 'client A has three links to resolve');
  const row = (id) => list.data.legacyLinks.find((l) => l.documentId === id && l.engagementId === 'eng-a');
  assert.equal(row(old.documents.one.documentId).suggestedVersionId, old.documents.one.versionId, 'single version: suggested');
  assert.equal(row(old.documents.multi.documentId).suggestedVersionId, null, 'two versions: the person must choose');
  // The old table is now read-only.
  assert.throws(() => db.prepare("INSERT INTO permanent_file_engagements VALUES (?, 'eng-a2')").run(old.documents.multi.documentId), /read-only/);
  assert.throws(() => db.prepare('DELETE FROM permanent_file_engagements').run(), /read-only/);

  const resolve = (user, items) => as(user)({ action: 'evidence.legacy.resolve', clientId: 'client-a', items });
  const one = { documentId: old.documents.one.documentId, engagementId: 'eng-a' };
  assert.equal((await resolve('staff', [{ ...one, outcome: 'confirmed', acceptSuggestion: true }])).code, 'DENIED');
  assert.equal((await resolve('senior', [{ ...one, outcome: 'confirmed', acceptSuggestion: true }])).code, 'DENIED', 'Manager or above');
  assert.equal((await resolve('admin', [{ ...one, outcome: 'confirmed', acceptSuggestion: true }])).code, 'DENIED', 'Admin has no capability without a grant');
  assert.equal((await resolve('manager', [{ ...one, outcome: 'confirmed' }])).code, 'INVALID', 'the version must be named or the suggestion accepted');
  const multi = { documentId: old.documents.multi.documentId, engagementId: 'eng-a' };
  assert.equal((await resolve('manager', [{ ...multi, outcome: 'confirmed', acceptSuggestion: true }])).code, 'INVALID', 'several versions: a suggestion cannot be accepted');
  assert.equal((await resolve('manager', [{ ...multi, outcome: 'confirmed', versionId: old.documents.other.versionId }])).code, 'NOT_FOUND', 'a version of another client');
  assert.equal((await resolve('manager', [{ ...multi, outcome: 'not_established', reason: 'x' }])).code, 'INVALID');
  // The cross-client link (a document of B on engagement of A) cannot be confirmed from either side.
  assert.equal((await as('manager')({ action: 'evidence.legacy.resolve', clientId: 'client-b', items: [{ documentId: old.documents.other.documentId, engagementId: 'eng-a', outcome: 'confirmed', acceptSuggestion: true }] })).code, 'DENIED');
  // All or nothing: a bad item in a bulk call leaves the good one unresolved.
  assert.equal((await resolve('manager', [{ ...one, outcome: 'confirmed', acceptSuggestion: true }, { ...multi, outcome: 'confirmed', acceptSuggestion: true }])).code, 'INVALID');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_legacy_links WHERE status <> 'unresolved'").get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_engagement_evidence').get().n, 0);
  // The authorised decisions.
  const ok = await resolve('manager', [
    { ...one, outcome: 'confirmed', acceptSuggestion: true },
    { ...multi, outcome: 'confirmed', versionId: old.documents.multi2.versionId, reason: 'The 2025 licence was the one on file' },
  ]);
  assert.equal(ok.success, true, ok.error);
  // A Manager who is not on eng-a2 cannot decide its link; the Partner can.
  const third = { documentId: old.documents.one.documentId, engagementId: 'eng-a2', outcome: 'not_established', reason: 'No sign it was used in that audit' };
  assert.equal((await resolve('manager', [third])).code, 'DENIED');
  assert.equal((await resolve('partner', [third])).success, true);
  assert.equal((await resolve('manager', [{ ...one, outcome: 'not_established', reason: 'Changed my mind later' }])).code, 'CONFLICT');
  const rows = db.prepare('SELECT document_id, engagement_id, status, resolved_by FROM paf_legacy_links ORDER BY rowid').all().map((r) => ({ ...r }));
  assert.equal(rows.filter((r) => r.status === 'confirmed').length, 2);
  assert.equal(rows.filter((r) => r.status === 'not_established').length, 1);
  assert.deepEqual(rows.filter((r) => r.status !== 'unresolved').map((r) => r.resolved_by).sort(), ['manager', 'manager', 'partner']);
  const evidence = db.prepare('SELECT version_id, engagement_id, linked_by FROM paf_engagement_evidence ORDER BY linked_at').all().map((r) => ({ ...r }));
  assert.deepEqual(evidence.map((e) => [e.version_id, e.engagement_id, e.linked_by]),
    [[old.documents.one.versionId, 'eng-a', 'manager'], [old.documents.multi2.versionId, 'eng-a', 'manager']]);
  const after = await as('senior')({ action: 'list', clientId: 'client-a' });
  assert.equal(after.data.legacyLinks.length, 0, 'all three links of client A are resolved');
  const crossClient = (await as('managerB')({ action: 'evidence.legacy.list', clientId: 'client-b' })).data.legacyLinks.find((l) => l.engagementId === 'eng-a');
  assert.equal(crossClient.crossClient, true);
  assert.equal(crossClient.suggestedVersionId, null, 'a link across clients is never suggested');
  const refused = await as('managerB')({ action: 'evidence.legacy.resolve', clientId: 'client-b', items: [{ documentId: old.documents.other.documentId, engagementId: 'eng-a', outcome: 'confirmed', versionId: old.documents.other.versionId }] });
  assert.equal(refused.code, 'INVALID');
  assert.equal(db.prepare("SELECT status FROM paf_legacy_links WHERE engagement_id = 'eng-a' AND document_id = ?").get(old.documents.other.documentId).status, 'unresolved');
});

test('versions are never changed or deleted, and a new version keeps the old one\'s record', async (t) => {
  const { as, db } = build(t);
  const v1 = await up(as, 'senior');
  assert.throws(() => db.prepare("UPDATE permanent_file_versions SET sha256 = 'x' WHERE id = ?").run(v1.versionId), /immutable/);
  assert.throws(() => db.prepare("UPDATE permanent_file_versions SET storage_key = 'x' WHERE id = ?").run(v1.versionId), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM permanent_file_versions WHERE id = ?').run(v1.versionId), /retained/);
  assert.equal((await as('senior')({ action: 'updateMetadata', clientId: 'client-a', versionId: v1.versionId, verificationStatus: 'verified', reviewedDate: '2026-03-31', expiryDate: '2030-01-01', documentYear: '2025-26', keywords: 'k', engagementIds: [] })).success, true,
    'verification and descriptive metadata still change');
});
