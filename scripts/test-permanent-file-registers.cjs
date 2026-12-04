'use strict';

// PAF steps 2.1 to 4 (T-136): permissions, review independence, legal holds, restricted
// documents, registers, ownership, observations, completeness and the idle limit.
// Synthetic data, a temporary database, the real authorization context.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { getAuthorizationContext } = require('../electron/sqlite-authorization.cjs');
const { verifyChain } = require('../electron/permanent-file/audit.cjs');
const session = require('../electron/permanent-file/session.cjs');

const ROLES = { admin: 'admin', partner: 'partner', partner2: 'partner', manager: 'manager', senior: 'senior', staff: 'staff' };

function build(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-reg-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1, is_hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT, created_at TEXT, deleted_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    CREATE TABLE entity_periods (engagement_id TEXT, is_final INTEGER);
    INSERT INTO clients (id,name,constitution,pan) VALUES ('client-a','Sample A','private_limited_company',NULL), ('client-b','Sample B','partnership','AAAFB1234C');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name,created_at) VALUES
      ('eng-a','client-a','Audit A 24-25','2024-25','Sample A','2024-04-01'), ('eng-b','client-b','Audit B','2024-25','Sample B','2024-04-01');
  `);
  for (const [user, role] of Object.entries(ROLES)) {
    db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(user);
    db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(user, role);
  }
  for (const user of ['partner', 'partner2', 'manager', 'senior', 'staff']) db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', ?)").run(user);
  const handler = createPermanentFileHandler({
    getDb: () => db,
    getContext: (database, event) => getAuthorizationContext(database, event.user),
    backupDir: path.join(dir, 'backup'), storageDir: path.join(dir, 'files'), openDb: (file) => new DatabaseSync(file, { readOnly: true }),
  });
  const call = (user, action, over = {}) => handler({ user }, { action, clientId: 'client-a', ...over });
  const ok = async (user, action, over) => {
    const result = await call(user, action, over);
    assert.equal(result.success, true, `${action}: ${result.error}`);
    return result.data;
  };
  const upload = (user, over = {}) => ok(user, 'upload', { category: 'PF-02', name: 'Charter', fileName: 'charter.pdf', bytes: new Uint8Array([1, 2, 3]), engagementIds: [], ...over });
  const save = (user, recordType, data, over = {}) => ok(user, 'record.save', { recordType, data, ...over });
  const list = async (user, recordType) => (await ok(user, 'record.list', { recordType })).records;
  return { db, call, ok, upload, save, list };
}

test('every register accepts a record, keeps a revision and requires a reason to amend', async (t) => {
  const { db, call, upload, save, list, ok } = build(t);
  const doc = await upload('senior');
  const cls = await save('partner', 'shareClass', { name: 'Equity', type: 'equity' });
  const property = await save('partner', 'property', { description: 'Office', type: 'Building' });
  for (const kind of ['shareholder', 'director', 'partner', 'kmp']) {
    await ok('partner', 'addHistory', { entry: { kind, subjectId: `s-${kind}`, effectiveFrom: '2024-04-01', effectiveUntil: null, attributes: { name: `Person ${kind}`, details: 'synthetic' } } });
  }
  const person = (kind) => db.prepare('SELECT id FROM permanent_file_people WHERE kind = ?').get(kind).id;
  const records = {
    entityProfile: { natureOfBusiness: 'Trading', regulated: false },
    location: { type: 'registered', address: '1 Sample Road' },
    contact: { name: 'Sample Contact' },
    shareCapital: { classId: cls.id, outstanding: 1000, effectiveFrom: '2024-04-01' },
    shareholdingDetail: { personId: person('shareholder'), holderType: 'individual', classId: cls.id, shares: 250 },
    directorDetail: { personId: person('director'), din: '01234567' },
    kmpDetail: { personId: person('kmp'), designation: 'CFO' },
    partnerDetail: { personId: person('partner'), agreedCapitalMinor: '1000.50' },
    registration: { type: 'tan', number: 'abcd12345e' },
    auditReport: { type: 'statutory', financialYear: '2023-24', versionId: doc.versionId },
    relationship: { relatedName: 'Sample Holding', type: 'holding' },
    observation: { title: 'Reconciliation', description: 'Pending', sourceEngagementId: 'eng-a' },
    appointment: { auditorName: 'Sample & Co', auditType: 'statutory', periodStart: '2024-04-01', periodEnd: '2025-03-31' },
    propertyDocument: { propertyId: property.id, versionId: doc.versionId },
    lease: { propertyId: property.id, lessor: 'Sample Lessor' },
    valuation: { propertyId: property.id, amountMinor: '500000', versionId: doc.versionId },
  };
  for (const [type, data] of Object.entries(records)) {
    await save('partner', type, data);
    const rows = await list('partner', type);
    assert.equal(rows.length, 1, type);
    assert.equal(rows[0].revisionNo, 1, type);
  }
  const [row] = await list('partner', 'location');
  const amend = (over) => call('partner', 'record.save', { recordType: 'location', id: row.id, data: { type: 'branch', address: '2 Sample Road' }, expectedRevision: 1, reason: 'Moved to a branch', ...over });
  assert.equal((await amend({ reason: 'x' })).code, 'INVALID');
  assert.equal((await amend()).success, true);
  assert.equal((await amend()).code, 'CONFLICT', 'a stale revision is refused');
  assert.equal((await call('partner', 'record.save', { recordType: 'appointment', data: records.appointment })).code, 'CONFLICT');
  assert.equal((await call('partner', 'record.save', { recordType: 'registration', data: { type: 'pan', number: 'bad' } })).code, 'INVALID');
  assert.equal((await call('partner', 'record.save', { clientId: 'client-b', recordType: 'auditReport', data: records.auditReport })).code, 'NOT_FOUND', 'a document of another client');
  assert.equal(verifyChain(db).ok, true);

  const [holder] = (await ok('partner', 'ownership.asOf', { date: '2025-01-01' })).classes[0].holders;
  assert.equal(holder.percentage, '25.0000');
  const ratio = (lines, complete = true) => call('partner', 'ratio.save', { effectiveFrom: '2024-04-01', complete, lines });
  assert.equal((await ratio([{ subjectId: 's-partner', profit: '1/3', loss: '1/3' }])).code, 'INVALID', 'a complete set totals 1');
  assert.equal((await ratio([{ subjectId: 's-partner', profit: '100%', loss: '1/1' }])).success, true);
  assert.equal((await ok('partner', 'ratio.list')).sets[0].state, 'complete');

  const [registration] = await list('partner', 'registration');
  assert.equal(registration.number, 'ABCD12345E');
  await ok('partner', 'registration.renew', { registrationId: registration.id, validFrom: '2024-04-01', validUntil: '2025-03-31' });
  assert.equal((await list('partner', 'registration'))[0].periods.length, 1);
});

test('contacts and shareholdings need the sensitive permission', async (t) => {
  const { call, ok } = build(t);
  assert.equal((await call('staff', 'record.save', { recordType: 'contact', data: { name: 'X' } })).code, 'DENIED');
  assert.equal((await call('staff', 'record.list', { recordType: 'contact' })).code, 'DENIED');
  assert.equal((await call('staff', 'ownership.asOf', { date: '2025-01-01' })).code, 'DENIED');
  const schema = await ok('staff', 'record.schema');
  assert.equal(schema.types.some((type) => type.sensitive), false);
  assert.equal(schema.choices.user, undefined, 'the list of people needs configure');
  assert.ok((await ok('partner', 'record.schema')).choices.user.length > 0);
});

test('a restricted document is hidden and refused without the sensitive permission', async (t) => {
  const { call, ok, upload } = build(t);
  const doc = await upload('senior');
  assert.equal((await call('staff', 'classify.document', { documentId: doc.documentId, sensitivity: 'restricted' })).code, 'DENIED');
  await ok('partner', 'classify.document', { documentId: doc.documentId, sensitivity: 'restricted' });
  assert.equal((await ok('staff', 'list')).documents.length, 0);
  assert.equal((await ok('partner', 'list')).documents.length, 1);
  assert.equal((await call('staff', 'download', { versionId: doc.versionId, purpose: 'preview' })).code, 'DENIED');
  await ok('partner', 'download', { versionId: doc.versionId, purpose: 'preview' });
  assert.equal((await ok('partner', 'dashboard.client')).recent.length, 1);
});

test('review: no professional review of your own work; queries must be resolved', async (t) => {
  const { call, ok, upload } = build(t);
  const doc = await upload('partner');
  const { reviewId } = await ok('partner', 'review.submit', { versionId: doc.versionId });
  assert.equal((await call('partner', 'review.submit', { versionId: doc.versionId })).code, 'CONFLICT');
  assert.equal((await call('staff', 'review.start', { reviewId })).code, 'DENIED');
  await ok('partner', 'review.start', { reviewId });
  const complete = { reviewId, completedOn: '2025-05-01', extent: 'Read in full', conclusion: 'Agrees', approval: 'approved' };
  assert.equal((await call('partner', 'review.complete', complete)).code, 'DENIED', 'the preparer');
  const { queryId } = await ok('partner2', 'query.raise', { reviewId, body: 'Which version?' });
  assert.equal((await call('partner2', 'review.complete', complete)).code, 'CONFLICT');
  await ok('senior', 'query.respond', { queryId, body: 'The first' });
  await ok('partner2', 'query.resolve', { queryId });
  await ok('partner2', 'review.complete', complete);
  await ok('partner2', 'review.reopen', { reviewId, comments: 'A later amendment arrived' });
  const [review] = (await ok('partner', 'review.list')).reviews;
  assert.equal(review.state, 'reopened');
  await ok('staff', 'review.resubmit', { reviewId });
  await ok('senior', 'verification.record', { versionId: doc.versionId, outcome: 'verified', verifiedOn: '2025-05-01' });
});

test('a legal hold is released by a second person; disposal stays off', async (t) => {
  const { call, ok, upload } = build(t);
  const doc = await upload('senior');
  const { id: holdId } = await ok('partner', 'hold.impose', { documentIds: [doc.documentId], reason: 'Synthetic dispute notice' });
  assert.equal((await call('partner', 'hold.release', { holdId, reason: 'The dispute has ended' })).code, 'DENIED');
  const before = await ok('partner', 'retention.overview');
  assert.equal(before.documents[0].eligible, false);
  assert.ok(before.documents[0].blockers.includes('Under legal hold'));
  await ok('partner2', 'hold.release', { holdId, reason: 'The dispute has ended' });
  await ok('partner', 'retention.extend', { documentId: doc.documentId, retainUntil: '2040-01-01', reason: 'Client request on record' });
  assert.equal((await ok('partner', 'retention.overview')).documents[0].retainUntil, '2040-01-01');
  assert.equal((await call('partner', 'disposal.execute', { documentId: doc.documentId })).success, false);
});

test('observations carry forward once; completeness counts linked documents', async (t) => {
  const { db, ok, upload, save, list } = build(t);
  await save('partner', 'observation', { title: 'Open point', description: 'Pending', sourceEngagementId: 'eng-a' });
  db.prepare("INSERT INTO engagements (id,client_id,name,financial_year,created_at) VALUES ('eng-next','client-a','Next','2025-26','2099-04-01')").run();
  await list('partner', 'observation');
  const [row] = await list('partner', 'observation');
  assert.deepEqual(row.engagements.map((e) => e.engagementId), ['eng-next']);
  await ok('partner', 'observation.respond', { observationId: row.id, text: 'Noted' });
  await ok('partner', 'observation.considerForEngagement', { observationId: row.id, engagementId: 'eng-next' });
  await ok('partner', 'observation.setStatus', { observationId: row.id, status: 'resolved', text: 'Cleared in the new year' });

  const before = await ok('partner', 'dashboard.client');
  assert.equal(before.satisfied, 0);
  assert.match(before.draftNote, /not confirmed/);
  const doc = await upload('senior');
  await ok('partner', 'requirement.linkDocument', { code: 'CO-MOA', documentId: doc.documentId });
  assert.equal((await ok('partner', 'dashboard.client')).satisfied, 1);
  const past = await ok('partner', 'requirement.list', { financialYear: '2020-21' });
  assert.equal(past.items.find((i) => i.code === 'CO-MOA').dateUnknown, true);
  await ok('partner', 'requirement.setApplicability', { code: 'ALL-GST', applicability: 'not_applicable', reason: 'Not registered' });
  assert.equal((await ok('partner', 'dashboard.portfolio')).clients.length, 1);
  assert.equal((await ok('admin', 'dashboard.portfolio')).clients.length, 0, 'assigned clients only');
});

test('a PAN held by another client needs an exception from a second person', async (t) => {
  const { call, ok } = build(t);
  const master = { name: 'Sample A', industry: '', constitution: 'partnership', cin: '', pan: 'AAAFB1234C', address: '', state: '', pin: '' };
  assert.equal((await call('partner', 'saveClientMaster', { master })).code, 'CONFLICT');
  await ok('partner', 'pan.exception.approve', { value: master.pan, reason: 'Same firm kept twice for the test' });
  assert.equal((await call('partner', 'saveClientMaster', { master })).code, 'CONFLICT', 'not by the person saving');
  await ok('partner2', 'saveClientMaster', { master });
});

test('after 30 idle minutes changes need a new sign-in; reading goes on', () => {
  const start = Date.now();
  assert.equal(session.touch('idle-user', true, start), true);
  assert.equal(session.touch('idle-user', true, start + session.IDLE_MS + 1), false);
  assert.equal(session.touch('idle-user', false, start + session.IDLE_MS + 2), true);
  assert.equal(session.touch('idle-user', true, start + session.IDLE_MS + 3), false);
  session.markSignedIn('idle-user');
  assert.equal(session.touch('idle-user', true), true);
  assert.equal(session.isProtected({ action: 'record.list' }), false);
  assert.equal(session.isProtected({ action: 'record.save' }), true);
  assert.equal(session.isProtected({ action: 'download', purpose: 'export' }), true);
  assert.equal(session.isProtected({ action: 'review.list' }), false);
});
