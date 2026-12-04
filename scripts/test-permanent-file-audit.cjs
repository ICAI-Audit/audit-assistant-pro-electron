'use strict';

// PAF step 1.4 exit tests: TC-AUD-01 to 04 and TC-SEC-06 (access and export recorded).
// Synthetic data, temporary database, the real authorization context.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { verifyChain } = require('../electron/permanent-file/audit.cjs');
const { getAuthorizationContext, canAccessTable } = require('../electron/sqlite-authorization.cjs');

const ROLES = { admin: 'admin', partner: 'partner', manager: 'manager', senior: 'senior', staff: 'staff', otherManager: 'manager' };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-aud-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1, is_hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE entity_periods (engagement_id TEXT, is_final INTEGER);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A'), ('client-b','B');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES ('eng-a','client-a','Audit A','2024-25','A'), ('eng-b','client-b','Audit B','2024-25','B');
  `);
  for (const [user, role] of Object.entries(ROLES)) {
    db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(user);
    db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(user, role);
  }
  for (const user of ['partner', 'manager', 'senior', 'staff']) db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', ?)").run(user);
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-b', 'otherManager')").run();
  const hooks = { dataRoot: path.join(dir, 'datafiles'), protectedDirs: [dir], next: [], chooseDirectory: async () => hooks.next.shift() ?? null };
  const handler = createPermanentFileHandler({
    getDb: () => db,
    getContext: (database, event) => {
      if (!event.user) throw new Error('Authentication required.');
      return getAuthorizationContext(database, event.user);
    },
    backupDir: path.join(dir, 'backup'), storageDir: path.join(dir, 'files'),
    openDb: (file) => new DatabaseSync(file, { readOnly: true }), backupHooks: hooks,
  });
  const as = (user) => (request) => handler({ user }, request);
  return { db, dir, as, hooks };
}

const events = (db, where = '1=1', ...params) => db.prepare(`SELECT * FROM paf_audit_events WHERE ${where} ORDER BY seq`).all(...params).map((r) => ({ ...r }));

async function upload(as, user = 'staff', over = {}) {
  const result = await as(user)({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Charter', fileName: 'charter.pdf', bytes: new Uint8Array([1, 2, 3]), engagementIds: [], ...over });
  assert.equal(result.success, true, result.error);
  return result.data;
}

const meta = (versionId, over = {}) => ({ action: 'updateMetadata', clientId: 'client-a', versionId, verificationStatus: 'unverified',
  reviewedDate: null, expiryDate: null, documentYear: null, keywords: null, engagementIds: [], ...over });

test('TC-AUD-01 each change records who, what, the old value and the new value', async (t) => {
  const { db, as } = fixture(t);
  const up = await upload(as);
  const created = events(db, "action IN ('document.created','version.created')");
  assert.deepEqual(created.map((e) => e.action), ['document.created', 'version.created']);
  assert.equal(JSON.parse(created[1].revised_json).sha256.length, 64);
  assert.equal(created[1].user_id, 'staff');
  assert.equal(created[1].client_id, 'client-a');

  assert.equal((await as('staff')(meta(up.versionId, { keywords: 'deed', expiryDate: '2030-01-01' }))).success, true);
  const amended = events(db, "action = 'version.metadata_amended'").at(-1);
  assert.deepEqual(JSON.parse(amended.previous_json), { reviewedDate: null, expiryDate: null, documentYear: null, keywords: null });
  assert.deepEqual(JSON.parse(amended.revised_json), { reviewedDate: null, expiryDate: '2030-01-01', documentYear: null, keywords: 'deed' });
  // Nothing changed, nothing recorded.
  const count = events(db).length;
  assert.equal((await as('staff')(meta(up.versionId, { keywords: 'deed', expiryDate: '2030-01-01' }))).success, true);
  assert.equal(events(db).length, count);

  // Entity details: first save creates, second amends; revisions are numbered and immutable.
  const details = { tradeName: 'T', incorporationDate: '2020-01-01', incorporationPlace: 'Delhi', tan: 'TAN', branches: ['B1'], groupDetails: '', auditPartner: '', keyPersonnel: '' };
  assert.equal((await as('staff')({ action: 'saveEntity', clientId: 'client-a', details })).success, true);
  assert.equal((await as('staff')({ action: 'saveEntity', clientId: 'client-a', details: { ...details, tradeName: 'T2', branches: ['B1', 'B2'] } })).success, true);
  const entity = events(db, "record_type = 'entity_details'");
  assert.deepEqual(entity.map((e) => e.action), ['entity.created', 'entity.amended']);
  assert.equal(JSON.parse(entity[1].previous_json).tradeName, 'T');
  assert.deepEqual(JSON.parse(entity[1].revised_json).branches, ['B1', 'B2']);
  const revisions = db.prepare("SELECT revision_no, snapshot_json FROM paf_record_revisions WHERE record_type = 'entity_details' ORDER BY revision_no").all();
  assert.deepEqual(revisions.map((r) => r.revision_no), [1, 2]);

  // Client master: the row existed before revisions, so its earlier state becomes revision 1.
  const master = { name: 'A Ltd', industry: 'Services', constitution: 'company', cin: '', pan: 'AAACA1234A', address: '', state: '', pin: '' };
  assert.equal((await as('manager')({ action: 'saveClientMaster', clientId: 'client-a', master })).success, true);
  const m = events(db, "action = 'client.master_amended'")[0];
  assert.equal(JSON.parse(m.previous_json).name, 'A');
  assert.equal(JSON.parse(m.revised_json).name, 'A Ltd');
  const mr = db.prepare("SELECT revision_no, snapshot_json FROM paf_record_revisions WHERE record_type = 'client_master' ORDER BY revision_no").all();
  assert.equal(mr.length, 2);
  assert.match(JSON.parse(mr[0].snapshot_json)._note, /before the first recorded revision/);
  assert.equal(JSON.parse(mr[1].snapshot_json).name, 'A Ltd');

  // Ownership history: creation, then a successor that ends its predecessor, then ending.
  const entry = { kind: 'director', subjectId: 'p1', effectiveFrom: '2020-04-01', effectiveUntil: null, attributes: { name: 'D', details: 'Director' } };
  const first = await as('staff')({ action: 'addHistory', clientId: 'client-a', entry });
  const second = await as('staff')({ action: 'addHistory', clientId: 'client-a', entry: { ...entry, predecessorId: first.data.historyId, effectiveFrom: '2022-04-01' } });
  assert.equal(second.success, true, second.error);
  const ended = await as('staff')({ action: 'endHistory', clientId: 'client-a', historyId: second.data.historyId, effectiveUntil: '2024-04-01' });
  assert.equal(ended.success, true, ended.error);
  const history = events(db, "record_type = 'ownership_history'").map((e) => e.action);
  assert.deepEqual(history, ['history.created', 'history.ended', 'history.created', 'history.ended']);
  const predecessor = events(db, "action = 'history.ended' AND record_id = ?", first.data.historyId)[0];
  assert.equal(JSON.parse(predecessor.previous_json).effectiveUntil, null);
  assert.equal(JSON.parse(predecessor.revised_json).effectiveUntil, '2022-04-01');
  assert.deepEqual(db.prepare('SELECT revision_no FROM paf_record_revisions WHERE record_id = ? ORDER BY revision_no').all(first.data.historyId).map((r) => r.revision_no), [1, 2]);
});

test('TC-AUD-02 verification and grants carry the real signed-in user, never one named in the request', async (t) => {
  const { db, as } = fixture(t);
  const up = await upload(as);
  const forged = { userId: 'partner', user_id: 'partner', verifiedBy: 'partner', actor: 'partner' };
  assert.equal((await as('senior')(meta(up.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31', reason: 'Agreed to the register', ...forged }))).success, true);
  const v = events(db, "action = 'version.verified'");
  assert.equal(v.length, 1);
  assert.equal(v[0].user_id, 'senior');
  assert.deepEqual(JSON.parse(v[0].previous_json), { verificationStatus: 'unverified' });
  assert.equal(v[0].reason, 'Agreed to the register');
  assert.ok(v[0].correlation_id && v[0].occurred_at.endsWith('Z'));
  assert.equal((await as('manager')(meta(up.versionId, { verificationStatus: 'rejected', reviewedDate: '2026-03-31' }))).success, true);
  assert.equal(events(db, "action = 'version.rejected'")[0].user_id, 'manager');
  // Grants: given by and to the right people.
  const given = await as('partner')({ action: 'grant.give', clientId: 'client-a', userId: 'staff', capability: 'export', basis: 'Needs copies for the file', actor: 'admin' });
  assert.equal(given.success, true, given.error);
  assert.equal((await as('admin')({ action: 'grant.revoke', clientId: 'client-a', grantId: given.data.id })).success, true);
  const g = events(db, "record_type = 'grant'");
  assert.deepEqual(g.map((e) => [e.action, e.user_id]), [['grant.given', 'partner'], ['grant.revoked', 'admin']]);
  assert.equal(JSON.parse(g[0].revised_json).userId, 'staff');
});

test('TC-AUD-03 a failed, refused or rolled-back operation leaves no success event, and an event that cannot be written stops the change', async (t) => {
  const { db, dir, as } = fixture(t);
  const up = await upload(as);
  const before = events(db).length;
  const filesBefore = fs.readdirSync(path.join(dir, 'files')).length;
  // Fails inside the operation: engagement of another client.
  assert.equal((await as('senior')({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'X', fileName: 'x.pdf', bytes: new Uint8Array([1]), engagementIds: ['eng-b'] })).success, false);
  assert.equal((await as('staff')(meta(up.versionId, { expiryDate: '2026-02-30' }))).success, false);
  assert.equal((await as('staff')({ action: 'addHistory', clientId: 'client-a', entry: { kind: 'director', subjectId: 'p', effectiveFrom: 'bad', effectiveUntil: null, attributes: { name: 'x' } } })).success, false);
  assert.equal(events(db).length, before, 'no event for operations that failed');
  assert.equal(fs.readdirSync(path.join(dir, 'files')).length, filesBefore);

  // The audit write itself fails: the change is rolled back with it.
  db.exec("CREATE TRIGGER sim_fail BEFORE INSERT ON paf_audit_events WHEN NEW.action = 'version.created' BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END");
  const versions = db.prepare('SELECT COUNT(*) AS n FROM permanent_file_versions').get().n;
  const failed = await as('staff')({ action: 'upload', clientId: 'client-a', category: 'PF-05', name: 'Y', fileName: 'y.pdf', bytes: new Uint8Array([2]), engagementIds: [] });
  assert.equal(failed.success, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM permanent_file_versions').get().n, versions);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM permanent_file_documents').get().n, 1);
  assert.equal(fs.readdirSync(path.join(dir, 'files')).length, filesBefore, 'the stored file is removed too');
  db.exec('DROP TRIGGER sim_fail');

  db.exec("CREATE TRIGGER sim_fail2 BEFORE INSERT ON paf_audit_events WHEN NEW.action IN ('version.verified','grant.given','version.previewed','history.created') BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END");
  assert.equal((await as('senior')(meta(up.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31' }))).success, false);
  assert.equal(db.prepare('SELECT verification_status FROM permanent_file_versions WHERE id = ?').get(up.versionId).verification_status, 'unverified');
  assert.equal((await as('partner')({ action: 'grant.give', clientId: 'client-a', userId: 'staff', capability: 'export', basis: 'b' })).success, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_user_grants').get().n, 0);
  const released = await as('staff')({ action: 'download', clientId: 'client-a', versionId: up.versionId, purpose: 'preview' });
  assert.equal(released.success, false, 'a document is not released if its access cannot be recorded');
  assert.equal((await as('staff')({ action: 'addHistory', clientId: 'client-a', entry: { kind: 'director', subjectId: 'p', effectiveFrom: '2020-01-01', effectiveUntil: null, attributes: { name: 'x' } } })).success, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM permanent_file_people').get().n, 0);
  assert.equal(events(db, "action IN ('version.verified','grant.given','version.previewed','history.created')").length, 0);
});

test('TC-AUD-04 events and revisions cannot be changed or deleted, the renderer cannot write them, and tampering is detected', async (t) => {
  const { db, as } = fixture(t);
  const up = await upload(as);
  await as('staff')(meta(up.versionId, { keywords: 'one' }));
  await as('staff')(meta(up.versionId, { keywords: 'two' }));
  await as('staff')({ action: 'saveEntity', clientId: 'client-a', details: { tradeName: 'T', incorporationDate: '', incorporationPlace: '', tan: '', branches: [], groupDetails: '', auditPartner: '', keyPersonnel: '' } });
  assert.throws(() => db.exec("UPDATE paf_audit_events SET user_id = 'admin'"), /append-only/);
  assert.throws(() => db.exec('DELETE FROM paf_audit_events'), /append-only/);
  assert.throws(() => db.exec("UPDATE paf_record_revisions SET snapshot_json = '{}'"), /immutable/);
  assert.throws(() => db.exec('DELETE FROM paf_record_revisions'), /immutable/);
  // The generic data channel refuses every PAF table, even for an Admin.
  const admin = { userId: 'a', roles: new Set(['admin']), isAdmin: true, isPartner: true, isManagerOrAbove: true, hasGlobalEngagementAccess: true };
  for (const table of ['paf_audit_events', 'paf_record_revisions', 'paf_user_grants', 'paf_schema_migrations']) {
    for (const action of ['select', 'insert', 'update', 'delete']) assert.equal(canAccessTable(admin, table, action), false, `${table} ${action}`);
  }
  // The chain is whole until someone with the file open changes it.
  const intact = verifyChain(db);
  assert.equal(intact.ok, true);
  assert.ok(intact.checked >= 5);
  db.exec('DROP TRIGGER paf_audit_no_update');
  const target = events(db)[2];
  db.prepare("UPDATE paf_audit_events SET revised_json = '{\"keywords\":\"forged\"}' WHERE seq = ?").run(target.seq);
  assert.deepEqual(verifyChain(db), { ok: false, checked: 2, brokenAtSeq: Number(target.seq) });
  db.prepare('UPDATE paf_audit_events SET revised_json = ? WHERE seq = ?').run(target.revised_json, target.seq);
  assert.equal(verifyChain(db).ok, true, 'restoring the value restores the chain');
  db.exec('DROP TRIGGER paf_audit_no_delete');
  db.prepare('DELETE FROM paf_audit_events WHERE seq = ?').run(target.seq);
  assert.equal(verifyChain(db).ok, false, 'a removed event is detected');
});

test('TC-SEC-06 previews, exports and refusals are recorded', async (t) => {
  const { db, as } = fixture(t);
  const up = await upload(as);
  assert.equal((await as('staff')({ action: 'download', clientId: 'client-a', versionId: up.versionId, purpose: 'preview' })).success, true);
  assert.equal((await as('senior')({ action: 'download', clientId: 'client-a', versionId: up.versionId, purpose: 'export' })).success, true);
  assert.deepEqual(events(db, "record_type = 'version' AND action LIKE 'version.%ed' AND action NOT IN ('version.created','version.verified','version.rejected')").map((e) => [e.action, e.user_id, e.result]),
    [['version.previewed', 'staff', 'success'], ['version.exported', 'senior', 'success']]);
  // A refused export (Staff has no export grant) and a refused outsider are recorded as denied, by the real user.
  assert.equal((await as('staff')({ action: 'download', clientId: 'client-a', versionId: up.versionId, purpose: 'export' })).code, 'DENIED');
  assert.equal((await as('otherManager')({ action: 'list', clientId: 'client-a' })).code, 'DENIED');
  const denied = events(db, "result = 'denied'");
  assert.deepEqual(denied.map((e) => [e.action, e.user_id, e.client_id]), [['download.denied', 'staff', 'client-a'], ['list.denied', 'otherManager', 'client-a']]);
  assert.equal(verifyChain(db).ok, true);
  // Not signed in: nothing to attribute, nothing written, still refused.
  const count = events(db).length;
  assert.equal((await as(undefined)({ action: 'list', clientId: 'client-a' })).success, false);
  assert.equal(events(db).length, count);
});

test('audit.list: Admin, Partner and Manager with access to the client; paged, filtered, never another client\'s events', async (t) => {
  const { db, as } = fixture(t);
  const up = await upload(as);
  await as('otherManager')({ action: 'upload', clientId: 'client-b', category: 'PF-02', name: 'B', fileName: 'b.pdf', bytes: new Uint8Array([9]), engagementIds: [] });
  for (let i = 0; i < 4; i += 1) await as('staff')(meta(up.versionId, { keywords: `k${i}` }));
  for (const user of ['admin', 'partner', 'manager']) {
    const result = await as(user)({ action: 'audit.list', clientId: 'client-a', limit: 3 });
    assert.equal(result.success, true, `${user}: ${result.error}`);
    assert.equal(result.data.events.length, 3);
    assert.ok(result.data.events.every((e) => !('clientId' in e) || e.clientId === 'client-a'));
  }
  for (const user of ['senior', 'staff']) assert.equal((await as(user)({ action: 'audit.list', clientId: 'client-a' })).code, 'DENIED', user);
  assert.equal((await as('otherManager')({ action: 'audit.list', clientId: 'client-a' })).code, 'DENIED');
  const all = (await as('partner')({ action: 'audit.list', clientId: 'client-a', limit: 200 })).data.events;
  assert.ok(all.every((e) => e.recordId !== undefined));
  assert.equal(all.filter((e) => e.action === 'version.metadata_amended').length, 4);
  assert.ok(!JSON.stringify(all).includes('b.pdf'), 'no event of client B');
  const page2 = (await as('partner')({ action: 'audit.list', clientId: 'client-a', limit: 3, offset: 3 })).data.events;
  assert.equal(page2[0].seq, all[3].seq);
  const only = (await as('partner')({ action: 'audit.list', clientId: 'client-a', recordType: 'document' })).data.events;
  assert.ok(only.length > 0 && only.every((e) => e.recordType === 'document'));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paf_audit_events WHERE action = 'audit.list'").get().n, 0, 'reading the list is not itself an event');
});

test('backup actions are recorded without a client', async (t) => {
  const { db, dir, as, hooks } = fixture(t);
  await upload(as);
  hooks.next = [path.join(dir, 'out')];
  const made = await as('admin')({ action: 'backup.create' });
  assert.equal(made.success, true, made.error);
  hooks.next = [path.join(dir, 'out', made.data.name)];
  assert.equal((await as('admin')({ action: 'backup.verify' })).data.ok, true);
  const rows = events(db, "record_type = 'backup'");
  assert.deepEqual(rows.map((e) => [e.action, e.user_id, e.client_id]), [['backup.created', 'admin', null], ['backup.verified', 'admin', null]]);
  assert.equal(verifyChain(db).ok, true);
});
