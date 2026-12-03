'use strict';
// Checks of the Add / Edit Client save (decision A1) and of the finalised-engagement protection (decision D1), on an in-memory
// SQLite database (node:sqlite), so no Electron build is needed. Run: node scripts/test-client-save.cjs
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { saveClient, saveClientMaster } = require('../electron/permanent-file/entities.cjs');

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE clients (id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))), name TEXT NOT NULL, industry TEXT, constitution TEXT DEFAULT 'company',
    cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, contact_person TEXT, contact_email TEXT, contact_phone TEXT,
    tally_access INTEGER NOT NULL DEFAULT 0, tally_company TEXT, notes TEXT, created_by TEXT, updated_at TEXT);
  CREATE TABLE client_gstins (id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))), client_id TEXT NOT NULL, gstin TEXT NOT NULL);
  CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT, client_name TEXT, closed_at TEXT, updated_at TEXT);
  CREATE TABLE entity_periods (id INTEGER PRIMARY KEY AUTOINCREMENT, engagement_id TEXT, is_final INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE engagement_assignments (engagement_id TEXT, user_id TEXT);
`);

const manager = { userId: 'u-manager', isAdmin: false, isPartner: false, isManagerOrAbove: true };
const admin = { userId: 'u-admin', isAdmin: true, isPartner: true, isManagerOrAbove: true };
const senior = { userId: 'u-senior', isAdmin: false, isPartner: false, isManagerOrAbove: false };
const base = { name: 'Alpha Traders', industry: 'Trader', constitution: 'proprietorship', cin: '', pan: 'ABCPE1234F', address: '1 Main Road', state: 'Karnataka', pin: '560001' };
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const throwsWith = (fn, pattern) => assert.throws(fn, (e) => pattern.test(e.message));

check('a manager adds a client with every field, in one call', () => {
  const id = saveClient(db, admin, null, { ...base, address_type: 'registered', contact_person: 'Asha', contact_email: 'asha@alpha.in', contact_phone: '+91 98765 43210', notes: 'n', tally_access: true, tally_company: 'Alpha' });
  const row = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  assert.equal(row.name, 'Alpha Traders'); assert.equal(row.address_type, 'registered'); assert.equal(row.contact_email, 'asha@alpha.in');
  assert.equal(row.tally_access, 1); assert.equal(row.tally_company, 'Alpha'); assert.equal(row.created_by, 'u-admin');
});
check('a senior cannot add or edit a client', () => {
  throwsWith(() => saveClient(db, senior, null, base), /Manager or above/);
  const id = saveClient(db, admin, null, { ...base, name: 'Beta' });
  throwsWith(() => saveClient(db, senior, id, base), /Manager or above/);
});
check('the PAN holder type must match the constitution', () => {
  throwsWith(() => saveClient(db, admin, null, { ...base, constitution: 'company', pan: 'ABCPE1234F' }), /does not match the PAN holder type/);
});
check('CIN is for companies, LLPIN for LLPs, a PIN has six digits, a contact email is checked', () => {
  throwsWith(() => saveClient(db, admin, null, { ...base, cin: 'L12345MH2020PLC123456' }), /CIN\/LLPIN applies only/);
  throwsWith(() => saveClient(db, admin, null, { ...base, constitution: 'llp', pan: 'ABCFE1234F', cin: 'X-1' }), /LLPIN must use/);
  throwsWith(() => saveClient(db, admin, null, { ...base, pin: '12' }), /PIN must contain six digits/);
  throwsWith(() => saveClient(db, admin, null, { ...base, contact_email: 'not-an-email' }), /valid contact email/);
});
check('an edit not given an optional field leaves it as it was', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Gamma', contact_person: 'Ravi', notes: 'keep' });
  saveClient(db, admin, id, { ...base, name: 'Gamma Traders' });
  const row = db.prepare('SELECT name, contact_person, notes FROM clients WHERE id = ?').get(id);
  assert.deepEqual({ ...row }, { name: 'Gamma Traders', contact_person: 'Ravi', notes: 'keep' });
});
check('an edit without access to the client is refused for a manager with no assignment', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Delta' });
  throwsWith(() => saveClient(db, manager, id, base), /access denied/);
  db.prepare('INSERT INTO engagements (id, client_id, client_name) VALUES (?, ?, ?)').run('e-delta', id, 'Delta');
  db.prepare('INSERT INTO engagement_assignments VALUES (?, ?)').run('e-delta', 'u-manager');
  saveClient(db, manager, id, { ...base, name: 'Delta' });
});
check('changing the PAN is refused while a registered GSTIN carries the old one', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Epsilon', pan: 'ABCPE1234F' });
  db.prepare('INSERT INTO client_gstins (client_id, gstin) VALUES (?, ?)').run(id, '29ABCPE1234F1Z5');
  throwsWith(() => saveClient(db, admin, id, { ...base, name: 'Epsilon', pan: 'DDQPK9324H' }), /Reconcile linked GSTINs/);
  assert.equal(db.prepare('SELECT pan FROM clients WHERE id = ?').get(id).pan, 'ABCPE1234F');
});
check('D1: a new name reaches open engagements, not closed or finalised ones', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Zeta Old' });
  const add = (eid, closed) => db.prepare('INSERT INTO engagements (id, client_id, client_name, closed_at) VALUES (?, ?, ?, ?)').run(eid, id, 'Zeta Old', closed);
  add('open', null); add('closed', '2026-03-31'); add('final', null);
  db.prepare('INSERT INTO entity_periods (engagement_id, is_final) VALUES (?, 1)').run('final');
  saveClient(db, admin, id, { ...base, name: 'Zeta New' });
  const names = Object.fromEntries(db.prepare('SELECT id, client_name FROM engagements WHERE client_id = ?').all(id).map((r) => [r.id, r.client_name]));
  assert.deepEqual(names, { open: 'Zeta New', closed: 'Zeta Old', final: 'Zeta Old' });
  // the Permanent File save follows the same rule
  saveClientMaster(db, admin, id, { ...base, name: 'Zeta Newer', address_type: '' });
  const again = Object.fromEntries(db.prepare('SELECT id, client_name FROM engagements WHERE client_id = ?').all(id).map((r) => [r.id, r.client_name]));
  assert.deepEqual(again, { open: 'Zeta Newer', closed: 'Zeta Old', final: 'Zeta Old' });
});
check('an edit does not re-check a saved number it did not change (T-116)', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Legacy' });
  db.prepare("UPDATE clients SET cin = 'OLD-CIN-FORMAT' WHERE id = ?").run(id);          // a value from before today's format rules
  saveClient(db, admin, id, { ...base, name: 'Legacy Renamed', cin: 'OLD-CIN-FORMAT' }); // the unchanged old value is left alone
  assert.equal(db.prepare('SELECT name FROM clients WHERE id = ?').get(id).name, 'Legacy Renamed');
  throwsWith(() => saveClient(db, admin, id, { ...base, name: 'Legacy Renamed', cin: 'OTHER' }), /CIN\/LLPIN applies only/);   // a changed one is checked
});
check('a failed save changes nothing', () => {
  const id = saveClient(db, admin, null, { ...base, name: 'Eta' });
  throwsWith(() => saveClient(db, admin, id, { ...base, name: 'Eta Changed', pin: 'bad' }), /PIN must/);
  assert.equal(db.prepare('SELECT name FROM clients WHERE id = ?').get(id).name, 'Eta');
});
console.log(`${passed} checks passed`);
