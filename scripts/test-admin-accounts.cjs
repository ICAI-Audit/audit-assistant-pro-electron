'use strict';
// Account rules of the Settings area (last-admin protection, atomic delete) on an in-memory SQLite database (node:sqlite), so no
// Electron build is needed. Run: node scripts/test-admin-accounts.cjs
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { deleteUser, setUserActive } = require('../electron/admin-accounts.cjs');

function open({ keepGuard = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE profiles (user_id TEXT PRIMARY KEY, full_name TEXT, email TEXT, is_active INTEGER NOT NULL DEFAULT 1, is_hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE user_roles (user_id TEXT REFERENCES profiles(user_id) ON DELETE CASCADE, role TEXT);
    CREATE TABLE activity_logs (id INTEGER PRIMARY KEY, user_id TEXT, user_name TEXT, action TEXT, entity TEXT, entity_id TEXT, engagement_id TEXT, details TEXT, metadata TEXT);
    CREATE TABLE risks (id TEXT, created_by TEXT);
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY, actor_user_id TEXT);
  `);
  if (keepGuard) db.exec("CREATE TRIGGER guard_profiles_no_delete BEFORE DELETE ON profiles BEGIN SELECT RAISE(ABORT, 'Users cannot be deleted; deactivate the account instead.'); END");
  const add = (id, role, hidden = 0) => {
    db.prepare('INSERT INTO profiles (user_id, full_name, email, is_hidden) VALUES (?, ?, ?, ?)').run(id, id, `${id}@example.invalid`, hidden);
    db.prepare('INSERT INTO user_roles VALUES (?, ?)').run(id, role);
  };
  add('support', 'admin', 1); add('admin', 'admin'); add('staff', 'staff');
  return { db, add };
}
const support = { userId: 'support', isAdmin: true };
const admin = { userId: 'admin', isAdmin: true };
const count = (db, table, id) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(id).n;
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('only an Admin may delete or deactivate', () => {
  const { db } = open();
  const manager = { userId: 'x', isAdmin: false };
  assert.throws(() => deleteUser(db, manager, 'staff'), /Only an Admin/);
  assert.throws(() => setUserActive(db, manager, 'staff', false), /Only an Admin/);
});
check('the last active Admin cannot be deactivated or deleted (the hidden support login does not count)', () => {
  const { db, add } = open();
  assert.throws(() => setUserActive(db, support, 'admin', false), /last active Admin/);
  assert.throws(() => deleteUser(db, support, 'admin'), /last active Admin/);
  add('second', 'admin');
  setUserActive(db, support, 'second', false);
  assert.throws(() => setUserActive(db, support, 'admin', false), /last active Admin/);
});
check('the hidden support account cannot be targeted', () => {
  const { db } = open();
  assert.throws(() => deleteUser(db, admin, 'support'), /not found/);
  assert.throws(() => setUserActive(db, admin, 'support', false), /not found/);
});
check('an account named in a record is kept', () => {
  const { db } = open();
  db.prepare('INSERT INTO risks VALUES (?, ?)').run('r1', 'staff');
  assert.throws(() => deleteUser(db, admin, 'staff'), /deactivate/i);
  assert.equal(count(db, 'profiles', 'staff'), 1);
  assert.equal(count(db, 'user_roles', 'staff'), 1);
});
check('an account that made changes recorded in the audit log is kept', () => {
  const { db } = open();
  db.prepare('INSERT INTO audit_log (actor_user_id) VALUES (?)').run('staff');
  assert.throws(() => deleteUser(db, admin, 'staff'), /deactivate/i);
});
check('when the database refuses the profile delete, the role is not lost', () => {
  const { db } = open({ keepGuard: true });
  assert.throws(() => deleteUser(db, admin, 'staff'), /deactivate/i);
  assert.equal(count(db, 'profiles', 'staff'), 1);
  assert.equal(count(db, 'user_roles', 'staff'), 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM activity_logs').get().n, 0);
});
check('where the database allows it, an unused account is removed with its role and the removal is recorded', () => {
  const { db } = open();
  deleteUser(db, admin, 'staff');
  assert.equal(count(db, 'profiles', 'staff'), 0);
  assert.equal(count(db, 'user_roles', 'staff'), 0);
  assert.equal(db.prepare('SELECT action, user_id, engagement_id FROM activity_logs').get().action, 'user_deleted');
});
console.log(`${passed} checks passed`);
