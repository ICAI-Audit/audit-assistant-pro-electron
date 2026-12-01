'use strict';

// PAF step 1.1 exit tests (TC-SEC-01, 02, 04, 07, 08 and the permission matrix).
// Synthetic data, a temporary database, the real authorization context.
// TC-SEC-03 (BD-01 / BD-02) is test-engagement-access.cjs; TC-SEC-05 and 06
// need classification and audit events (steps 1.4 and 1.5) and are not here.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { getAuthorizationContext } = require('../electron/sqlite-authorization.cjs');

const USERS = {
  admin: 'admin', partner: 'partner', manager: 'manager', senior: 'senior', staff: 'staff',
  staffB: 'staff', outsider: 'staff', norole: null, inactive: 'staff',
};

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-sec-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL);
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, updated_at TEXT);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A'), ('client-b','B');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES ('eng-a','client-a','Audit A','2024-25','A'), ('eng-b','client-b','Audit B','2024-25','B');
  `);
  for (const [user, role] of Object.entries(USERS)) {
    db.prepare('INSERT INTO profiles (user_id, is_active) VALUES (?, ?)').run(user, user === 'inactive' ? 0 : 1);
    if (role) db.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(user, role);
  }
  for (const user of ['partner', 'manager', 'senior', 'staff']) {
    db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', ?)").run(user);
  }
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-b', 'staffB')").run();
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', 'inactive')").run();
  db.prepare("INSERT INTO engagement_assignments VALUES ('eng-a', 'norole')").run();
  const handler = createPermanentFileHandler({
    getDb: () => db,
    // The same lookup the application uses; a missing or inactive user throws.
    getContext: (database, event) => {
      if (!event.user) throw new Error('Authentication required.');
      return getAuthorizationContext(database, event.user);
    },
    backupDir: path.join(dir, 'backup'),
    storageDir: path.join(dir, 'files'),
  });
  const as = (user) => (request) => handler({ user }, request);
  return { db, dir, handler, as };
}

async function seed(as) {
  const staff = as('staff');
  const up = await staff({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Deed', fileName: 'deed.pdf', bytes: new Uint8Array([1, 2, 3]), engagementIds: [] });
  assert.equal(up.success, true, up.error);
  const upB = await as('staffB')({ action: 'upload', clientId: 'client-b', category: 'PF-02', name: 'Deed B', fileName: 'b.pdf', bytes: new Uint8Array([9, 9]), engagementIds: [] });
  assert.equal(upB.success, true, upB.error);
  return { a: up.data, b: upB.data };
}

const metadata = (clientId, versionId, over = {}) => ({
  action: 'updateMetadata', clientId, versionId, verificationStatus: 'unverified', reviewedDate: null, expiryDate: null,
  documentYear: null, keywords: null, engagementIds: [], ...over,
});

test('TC-SEC-01 a user with no assignment to the client is refused for every action', async (t) => {
  const { as } = fixture(t);
  const ids = await seed(as);
  const out = as('outsider');
  const requests = [
    { action: 'list' }, { action: 'upload', category: 'PF-02', name: 'X', fileName: 'x.pdf', bytes: new Uint8Array([1]), engagementIds: [] },
    { action: 'download', versionId: ids.a.versionId, purpose: 'preview' }, metadata('client-a', ids.a.versionId),
    { action: 'history' }, { action: 'entity' }, { action: 'saveEntity', details: {} }, { action: 'saveClientMaster', master: {} },
    { action: 'addHistory', entry: {} }, { action: 'compareHistory', previousDate: '2025-03-31', currentDate: '2026-03-31' },
    { action: 'endHistory', historyId: 'h', effectiveUntil: '2026-03-31' },
    { action: 'grant.list' }, { action: 'grant.give', userId: 'staff', capability: 'export', basis: 'x' }, { action: 'grant.revoke', grantId: 'g' },
  ];
  for (const request of requests) {
    const result = await out({ clientId: 'client-a', ...request });
    assert.equal(result.success, false, `${request.action} must be refused`);
    assert.match(result.error, /denied/, request.action);
    assert.equal(result.code, 'DENIED', request.action);
  }
});

test('TC-SEC-02 forged record, version, engagement and client IDs are refused', async (t) => {
  const { as, db } = fixture(t);
  const ids = await seed(as);
  const staff = as('staff');
  // Client B's version through client A.
  assert.equal((await staff({ action: 'download', clientId: 'client-a', versionId: ids.b.versionId, purpose: 'preview' })).success, false);
  assert.equal((await staff(metadata('client-a', ids.b.versionId))).success, false);
  // Client B's document as the target of a new version, and B's engagement as a link.
  assert.equal((await staff({ action: 'upload', clientId: 'client-a', documentId: ids.b.documentId, fileName: 'v2.pdf', bytes: new Uint8Array([1]), engagementIds: [] })).success, false);
  const senior = as('senior');
  assert.equal((await senior(metadata('client-a', ids.a.versionId, { engagementIds: ['eng-b'] }))).success, false);
  assert.equal((await senior({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Y', fileName: 'y.pdf', bytes: new Uint8Array([1]), engagementIds: ['eng-b'] })).success, false);
  // A client ID that is not a string, or does not exist.
  for (const clientId of [undefined, null, 5, {}, ['client-a'], '', 'client-zzz']) {
    const result = await staff({ action: 'list', clientId });
    assert.equal(result.success, false, `clientId ${JSON.stringify(clientId)}`);
  }
  // Nothing of client B changed.
  assert.equal(db.prepare('SELECT verification_status FROM permanent_file_versions WHERE id = ?').get(ids.b.versionId).verification_status, 'unverified');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM permanent_file_engagements').get().n, 0);
});

test('TC-SEC-04 path-like names and keys are refused and no path is returned', async (t) => {
  const { as, dir } = fixture(t);
  const ids = await seed(as);
  const staff = as('staff');
  for (const fileName of ['..\\evil.pdf', '../evil.pdf', 'a/b.pdf', '..', '.']) {
    const result = await staff({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Z', fileName, bytes: new Uint8Array([1]), engagementIds: [] });
    assert.equal(result.success, false, fileName);
  }
  for (const versionId of ['../x', '..\\x', 'C:\\Windows\\win.ini', '/etc/passwd']) {
    assert.equal((await staff({ action: 'download', clientId: 'client-a', versionId, purpose: 'preview' })).success, false, versionId);
  }
  const list = JSON.stringify(await staff({ action: 'list', clientId: 'client-a' }));
  assert.ok(!/storage|\.cjs|\\\\|vera-pf-sec/i.test(list.replace(/storageWarning/g, '')), 'list must not carry a path or storage key');
  const down = JSON.stringify(Object.keys((await staff({ action: 'download', clientId: 'client-a', versionId: ids.a.versionId, purpose: 'preview' })).data));
  assert.equal(down, JSON.stringify(['fileName', 'bytes']));
  // Only UUID-named files exist in the store.
  for (const name of fs.readdirSync(path.join(dir, 'files'))) assert.match(name, /^[0-9a-f-]{36}$/);
});

test('TC-SEC-07 logged-out, inactive and role-less sessions are refused', async (t) => {
  const { handler } = fixture(t);
  for (const event of [{}, { user: 'inactive' }, { user: 'norole' }, { user: 'nobody' }]) {
    const result = await handler(event, { action: 'list', clientId: 'client-a' });
    assert.equal(result.success, false, JSON.stringify(event));
  }
});

test('TC-SEC-08 a user, role or grant named in the request is ignored', async (t) => {
  const { as, db } = fixture(t);
  const ids = await seed(as);
  const staff = as('staff');
  const forged = { userId: 'admin', user: 'admin', user_id: 'admin', roles: ['admin'], role: 'admin', isAdmin: true, isPartner: true, createdBy: 'admin', uploadedBy: 'admin' };
  assert.equal((await staff({ action: 'grant.give', clientId: 'client-a', userId: 'staff', capability: 'export', basis: 'forged', ...forged })).success, false);
  assert.equal((await staff({ action: 'grant.list', clientId: 'client-a', ...forged })).success, false);
  assert.equal((await staff(metadata('client-a', ids.a.versionId, { verificationStatus: 'verified', ...forged }))).success, false);
  const up = await staff({ action: 'upload', clientId: 'client-a', category: 'PF-05', name: 'Own', fileName: 'own.pdf', bytes: new Uint8Array([5]), engagementIds: [], ...forged });
  assert.equal(up.success, true);
  const row = db.prepare('SELECT uploaded_by FROM permanent_file_versions WHERE id = ?').get(up.data.versionId);
  assert.equal(row.uploaded_by, 'staff');
  assert.equal(db.prepare("SELECT created_by FROM permanent_file_documents WHERE id = ?").get(up.data.documentId).created_by, 'staff');
});

test('matrix: verification needs a role that may verify; Admin needs a grant', async (t) => {
  const { as, db } = fixture(t);
  const ids = await seed(as);
  const verify = (user) => as(user)(metadata('client-a', ids.a.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31' }));
  const denied = await verify('staff');
  assert.equal(denied.success, false);
  assert.equal(denied.code, 'DENIED');
  assert.equal((await verify('admin')).success, false, 'Admin has no professional capability without a grant');
  assert.equal(db.prepare('SELECT verification_status FROM permanent_file_versions WHERE id = ?').get(ids.a.versionId).verification_status, 'unverified');
  assert.equal((await verify('senior')).success, true);
  // Changing other metadata without changing the status needs only edit.
  assert.equal((await as('staff')(metadata('client-a', ids.a.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31', keywords: 'kw' }))).success, true);
});

test('matrix: preview for all; a download declared as an export needs the export capability', async (t) => {
  const { as } = fixture(t);
  const ids = await seed(as);
  const dl = (user, purpose) => as(user)({ action: 'download', clientId: 'client-a', versionId: ids.a.versionId, ...(purpose ? { purpose } : {}) });
  assert.equal((await dl('staff', 'preview')).success, true);
  const refused = await dl('staff', 'export');
  assert.equal(refused.success, false);
  assert.equal(refused.code, 'DENIED', 'refused by the guard, not by some other error');
  assert.equal((await dl('staff', 'anything-else')).success, false, 'an unknown purpose is refused');
  assert.equal((await dl('staff')).success, true, 'legacy callers that do not say are treated as a preview (see the limit in ipc.cjs)');
  assert.equal((await dl('admin', 'export')).success, false);
  assert.equal((await dl('admin', 'preview')).success, true);
  for (const user of ['partner', 'manager', 'senior']) assert.equal((await dl(user, 'export')).success, true, user);
});

test('grants: given by Admin or Partner, never to oneself, effective at once, revoked at once, scoped to a client', async (t) => {
  const { as, db } = fixture(t);
  const ids = await seed(as);
  const give = (user, request) => as(user)({ action: 'grant.give', clientId: 'client-a', basis: 'Engagement partner decision', ...request });
  // Not by those without the configure capability.
  assert.equal((await give('staff', { userId: 'staff', capability: 'export' })).success, false);
  assert.equal((await give('manager', { userId: 'staff', capability: 'export' })).success, false);
  // Never to oneself, not to a missing, inactive or unknown account, not for an unknown capability.
  assert.equal((await give('admin', { userId: 'admin', capability: 'export' })).success, false);
  assert.equal((await give('partner', { userId: 'partner', capability: 'export' })).success, false);
  assert.equal((await give('partner', { userId: 'inactive', capability: 'export' })).success, false);
  assert.equal((await give('partner', { userId: 'ghost', capability: 'export' })).success, false);
  assert.equal((await give('partner', { userId: 'staff', capability: 'superuser' })).success, false);
  assert.equal((await give('partner', { userId: 'staff', capability: 'export', basis: '' })).success, false);
  // A Partner cannot give a global grant, nor one for a client they cannot reach.
  assert.equal((await as('partner')({ action: 'grant.give', userId: 'staff', capability: 'export', basis: 'b', clientId: 'client-b' })).success, false);
  assert.equal((await as('partner')({ action: 'grant.give', userId: 'staff', capability: 'export', basis: 'b' })).success, false);

  const dl = (user, clientId, versionId) => as(user)({ action: 'download', clientId, versionId, purpose: 'export' });
  assert.equal((await dl('staff', 'client-a', ids.a.versionId)).code, 'DENIED');
  const given = await give('partner', { userId: 'staff', capability: 'export' });
  assert.equal(given.success, true, given.error);
  assert.equal((await dl('staff', 'client-a', ids.a.versionId)).success, true, 'effective at once');
  assert.equal((await give('partner', { userId: 'staff', capability: 'export' })).code, 'CONFLICT');
  // The grant covers client A only: Admin-given grant to staffB for B does not carry to staff on B.
  assert.equal((await dl('staff', 'client-b', ids.b.versionId)).success, false);
  // Listed with who gave it; revoked at once.
  const list = await as('partner')({ action: 'grant.list', clientId: 'client-a' });
  assert.equal(list.data.grants.length, 1);
  assert.equal(list.data.grants[0].grantedBy, 'partner');
  const revoked = await as('admin')({ action: 'grant.revoke', clientId: 'client-a', grantId: given.data.id });
  assert.equal(revoked.success, true, revoked.error);
  assert.equal((await dl('staff', 'client-a', ids.a.versionId)).success, false, 'revocation is immediate');
  assert.equal((await as('admin')({ action: 'grant.revoke', clientId: 'client-a', grantId: given.data.id })).code, 'CONFLICT');
  // Rows are kept, not deleted.
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paf_user_grants').get().n, 1);
  // An Admin's grant for the Admin role: verify works only after a recorded grant by someone else.
  const verify = () => as('admin')(metadata('client-a', ids.a.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31' }));
  assert.equal((await verify()).success, false);
  assert.equal((await give('partner', { userId: 'admin', capability: 'verify' })).success, true);
  assert.equal((await verify()).success, true);
});

test('a grant does not help a role that cannot hold it, or a user who is deactivated', async (t) => {
  const { as, db } = fixture(t);
  const ids = await seed(as);
  // Staff cannot verify even with a verify grant: the matrix has no G for Staff there.
  assert.equal((await as('partner')({ action: 'grant.give', clientId: 'client-a', userId: 'staff', capability: 'verify', basis: 'b' })).success, true);
  assert.equal((await as('staff')(metadata('client-a', ids.a.versionId, { verificationStatus: 'verified', reviewedDate: '2026-03-31' }))).success, false);
  // A deactivated account is refused whatever it was granted.
  db.prepare("UPDATE profiles SET is_active = 0 WHERE user_id = 'senior'").run();
  assert.equal((await as('senior')({ action: 'list', clientId: 'client-a' })).success, false);
});
