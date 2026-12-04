'use strict';

// Engagement and client access rules, exercised through the real main-process handlers in a new
// temporary profile with synthetic data. Run: npm run test:engagement-access

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-engagement-access-'));
app.setPath('userData', profile);
if (path.resolve(app.getPath('userData')) !== path.resolve(profile)) throw new Error('Test profile is not isolated.');

const handlers = new Map();
const register = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => { handlers.set(channel, handler); return register(channel, handler); };
require('../electron/main.cjs');

const event = { sender: { isDestroyed: () => false } };
const call = (channel, payload) => handlers.get(channel)(event, payload);
const query = (payload) => call('sqlite-query', payload);
const permanentFile = (payload) => call('permanent-file:request', payload);
const PASSWORD = 'synthetic-pass-1';
const users = {};

async function login(name) {
  await call('sqlite-auth', { action: 'logout' });
  const result = await call('sqlite-auth', { action: 'login', email: `${name}@example.test`, password: PASSWORD });
  assert.equal(result.error, null, `login ${name}`);
}

async function addUser(name, role) {
  const result = await call('sqlite-auth', { action: 'admin_create_user', email: `${name}@example.test`, password: PASSWORD, role });
  assert.equal(result.error, null, `create ${name}`);
  users[name] = result.data.user_id;
}

async function addClient(name) {
  const result = await query({ table: 'clients', action: 'insert', data: { name, created_by: users.admin } });
  assert.equal(result.error, null, `client ${name}`);
  return result.data[0].id;
}

const engagementRow = (id, clientId, user) => ({
  id, name: id, client_id: clientId, client_name: 'Synthetic', financial_year: `FY ${id}`, created_by: users[user],
});
const insertEngagement = (id, clientId, user, extra = {}) => query({ table: 'engagements', action: 'insert', data: { ...engagementRow(id, clientId, user), ...extra } });
const updateEngagement = (id, data) => query({ table: 'engagements', action: 'update', data, filters: [{ column: 'id', value: id }] });
const upsertEngagement = (data, onConflict = 'id') => query({ table: 'engagements', action: 'upsert', data, onConflict });

async function engagementRecord(id) {
  await login('admin');
  const result = await query({ table: 'engagements', action: 'select', filters: [{ column: 'id', value: id }] });
  return result.data[0];
}

const canOpen = async (clientId) => (await permanentFile({ action: 'list', clientId })).success;
const refused = (result, label) => assert.ok(result.error, `${label}: expected refusal`);
const allowed = (result, label) => assert.equal(result.error, null, `${label}: ${result.error?.message}`);

const cases = [];
const check = (name, body) => cases.push({ name, body });
let target; let other; let fresh; let documentVersion;

check('setup', async () => {
  const admin = await call('sqlite-auth', { action: 'signup', email: 'admin@example.test', password: PASSWORD });
  users.admin = admin.data.user_id;
  await addUser('partner', 'partner');
  await addUser('manager', 'manager');
  await addUser('staff', 'staff');
  await addUser('stranger', 'staff');
  target = await addClient('Target with documents');
  other = await addClient('Other client');
  fresh = await addClient('New client');
  const upload = await permanentFile({ action: 'upload', clientId: target, category: 'PF-01', name: 'Synthetic', fileName: 's.txt', bytes: new Uint8Array([1]), engagementIds: [] });
  assert.equal(upload.success, true, upload.error);
  documentVersion = upload.data.versionId;
  allowed(await insertEngagement('eng-other', other, 'admin'), 'admin creates');
  allowed(await query({ table: 'engagement_assignments', action: 'insert', data: { engagement_id: 'eng-other', user_id: users.staff, role: 'staff' } }), 'assign staff');
});

const signUp = (name) => call('sqlite-auth', { action: 'signup', email: `${name}@example.test`, password: PASSWORD });
const signIn = (name) => call('sqlite-auth', { action: 'login', email: `${name}@example.test`, password: PASSWORD });
const setRole = (userId, role) => call('sqlite-auth', { action: 'admin_set_role', userId, role });
const rolesOf = async (userId) => {
  await login('admin');
  const result = await query({ table: 'user_roles', action: 'select', filters: [{ column: 'user_id', value: userId }] });
  return result.data.map((row) => row.role);
};

// main closed public sign-up after the first account (S-05). An account without a usable role
// ('viewer') can still exist, and must not get a session.
check('sign-up is closed, and an account without a usable role cannot sign in', async () => {
  await call('sqlite-auth', { action: 'logout' });
  const closed = await signUp('intruder');
  refused(closed, 'second sign-up');
  assert.match(closed.error.message, /Sign-up is closed/);
  await login('admin');
  await addUser('outsider', 'staff');
  allowed(await setRole(users.outsider, 'viewer'), 'take the role away');
  await call('sqlite-auth', { action: 'logout' });
  const attempt = await signIn('outsider');
  refused(attempt, 'sign in');
  assert.match(attempt.error.message, /waiting for an Admin/);
  assert.equal(await call('sqlite-get-current-user'), null);
  refused(await query({ table: 'clients', action: 'select' }), 'read clients');
  assert.equal(await canOpen(target), false);
  const wrong = await call('sqlite-auth', { action: 'login', email: 'outsider@example.test', password: 'wrong-password' });
  assert.equal(wrong.error.message, 'Invalid login credentials');
  assert.deepEqual(await rolesOf(users.outsider), ['viewer']);
});

check('only an Admin can give a role, to another account, and one role at a time', async () => {
  await call('sqlite-auth', { action: 'logout' });
  refused(await setRole(users.outsider, 'admin'), 'signed out');
  for (const name of ['staff', 'manager', 'partner']) {
    await login(name);
    refused(await setRole(users.outsider, 'staff'), name);
  }
  await login('admin');
  refused(await setRole(users.admin, 'staff'), 'own role');
  refused(await setRole(users.outsider, 'owner'), 'unknown role');
  refused(await setRole('missing-user', 'staff'), 'unknown user');
  allowed(await setRole(users.outsider, 'staff'), 'give role');
  allowed(await setRole(users.outsider, 'senior'), 'change role');
  assert.deepEqual(await rolesOf(users.outsider), ['senior']);
  await login('outsider');
  assert.equal(await canOpen(target), false, 'a role alone opens no client');
});

check('differently cased column names do not avoid the rule', async () => {
  await login('stranger');
  const { client_id: omitted, ...row } = engagementRow('eng-cased', target, 'stranger');
  refused(await query({ table: 'engagements', action: 'insert', data: { ...row, CLIENT_ID: target } }), 'insert');
  refused(await upsertEngagement({ ...row, Client_Id: target }), 'upsert');
  assert.equal(await canOpen(target), false);
});

check('a team member cannot create an engagement for an unassigned client', async () => {
  await login('staff');
  refused(await insertEngagement('eng-staff-target', target, 'staff'), 'client with documents');
  refused(await insertEngagement('eng-staff-fresh', fresh, 'staff'), 'new client');
  assert.equal(await canOpen(target), false);
});

// main lets only Managers and above open engagements (S-04); Staff are assigned to them.
check('permitted creation still works', async () => {
  await login('staff');
  refused(await insertEngagement('eng-staff-own', other, 'staff'), 'staff, assigned client');
  await login('admin');
  allowed(await insertEngagement('eng-staff-again', other, 'admin'), 'for the staff tests');
  allowed(await query({ table: 'engagement_assignments', action: 'insert', data: { engagement_id: 'eng-staff-again', user_id: users.staff, role: 'staff' } }), 'assign staff');
  allowed(await insertEngagement('eng-staff-unlinked', null, 'admin'), 'no client');
  await login('manager');
  allowed(await insertEngagement('eng-manager-first', fresh, 'manager'), 'first engagement of a new client');
  assert.equal(await canOpen(fresh), true);
  refused(await insertEngagement('eng-manager-other', other, 'manager'), 'manager, unassigned client with engagements');
  await login('partner');
  allowed(await insertEngagement('eng-partner', other, 'partner'), 'partner');
});

check('only an Admin can move an engagement to another client', async () => {
  for (const name of ['staff', 'manager', 'partner']) {
    await login(name);
    const id = { staff: 'eng-staff-again', manager: 'eng-manager-first', partner: 'eng-partner' }[name];
    const before = (await engagementRecord(id)).client_id;
    await login(name);
    refused(await updateEngagement(id, { client_id: target }), `${name} update`);
    refused(await updateEngagement(id, { CLIENT_ID: target }), `${name} cased update`);
    refused(await upsertEngagement({ ...engagementRow(id, target, name) }), `${name} upsert`);
    refused(await upsertEngagement({ ...engagementRow(id, target, name) }, 'ID'), `${name} cased conflict column`);
    // S-04: Partners and Admins have organisation-wide access.
    assert.equal(await canOpen(target), name === 'partner', `${name} can open target`);
    assert.equal((await engagementRecord(id)).client_id, before, `${name} client changed`);
  }
});

check('editing an engagement without changing its client still works', async () => {
  await login('staff');
  allowed(await updateEngagement('eng-staff-again', { name: 'Renamed', client_id: other }), 'same client');
  assert.equal((await engagementRecord('eng-staff-again')).name, 'Renamed');
});

check('an Admin can move an engagement, but not one linked to Permanent File documents', async () => {
  await login('admin');
  allowed(await updateEngagement('eng-staff-unlinked', { client_id: other }), 'link an unlinked engagement');
  allowed(await insertEngagement('eng-linked', target, 'admin'), 'create');
  const upload = await permanentFile({ action: 'upload', clientId: target, category: 'PF-01', name: 'Linked', fileName: 'l.txt', bytes: new Uint8Array([2]), engagementIds: ['eng-linked'] });
  assert.equal(upload.success, true, upload.error);
  const result = await updateEngagement('eng-linked', { client_id: other });
  refused(result, 'linked engagement');
  assert.match(result.error.message, /Permanent File/);
  assert.equal((await engagementRecord('eng-linked')).client_id, target);
});

check('a manager cannot assign themselves through a differently cased column', async () => {
  await login('manager');
  const result = await query({ table: 'engagement_assignments', action: 'insert', data: { Engagement_ID: 'eng-linked', user_id: users.manager, role: 'manager' } });
  refused(result, 'cased assignment');
  assert.equal(await canOpen(target), false);
});

app.whenReady().then(async () => {
  // The window opens only after start-up has finished using the database.
  for (let i = 0; i < 600 && BrowserWindow.getAllWindows().length === 0; i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.ok(BrowserWindow.getAllWindows().length, 'Application start-up did not finish.');
  let failed = 0;
  for (const { name, body } of cases) {
    try {
      await body();
      console.log(`ok - ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`not ok - ${name}: ${error.message}`);
    }
  }
  console.log(`engagement access: ${cases.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
}).catch((error) => { console.error(error); app.exit(1); });
