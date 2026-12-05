'use strict';

// Admin-only account actions behind Settings > Team and access. Each runs in one transaction in the main process and writes
// its own activity entry, so the renderer cannot half-complete an action or forge its record.

class AccountRejection extends Error {}

/** Columns that name a user in a record. Any such row means the account is part of the audit history. */
const USER_COLUMNS = new Set([
  'user_id', 'actor_user_id', 'created_by', 'updated_by', 'uploaded_by', 'prepared_by', 'reviewed_by', 'approved_by',
  'locked_by', 'unlocked_by', 'performed_by', 'changed_by', 'resolved_by', 'assigned_by', 'assigned_to', 'linked_by',
  'finalized_by', 'recorded_by', 'passed_by', 'reversed_by', 'deleted_by', 'closed_by', 'partner_id', 'manager_id', 'owner_id',
]);
/** Rows that belong to the account itself rather than to the audit history. */
const OWN_TABLES = new Set(['profiles', 'user_roles', 'user_permissions', 'app_session', 'notifications']);
/** activity_logs.entity of account entries: written here and in main.cjs only. */
const ADMIN_LOG_ENTITY = 'user';

const KEEP_MESSAGE = 'This account cannot be deleted because the audit records must be kept. Deactivate it instead. Nothing was changed.';

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;

/** One atomic unit (SAVEPOINT also nests inside an open transaction, and works with node:sqlite in tests). */
function atomically(db, work) {
  db.exec('SAVEPOINT admin_account');
  try {
    const result = work();
    db.exec('RELEASE admin_account');
    return result;
  } catch (error) {
    db.exec('ROLLBACK TO admin_account');
    db.exec('RELEASE admin_account');
    throw error;
  }
}

/** An admin action with no engagement. Only Admins can read such rows (sqlite-authorization.cjs). */
function recordAdminActivity(db, actorId, { action, targetId, details, metadata }) {
  const actor = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(actorId);
  db.prepare(`
    INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, engagement_id, details, metadata)
    VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(actorId, actor?.full_name || actor?.email || 'Unknown', action, ADMIN_LOG_ENTITY, targetId, details, JSON.stringify(metadata || {}));
}

function requireTarget(db, context, userId) {
  if (!context.isAdmin) throw new AccountRejection('Only an Admin can change or delete user accounts.');
  const target = typeof userId === 'string'
    ? db.prepare('SELECT user_id, full_name, email, is_active FROM profiles WHERE user_id = ? AND is_hidden = 0').get(userId)
    : null;
  if (!target) throw new AccountRejection('User account not found.');
  return target;
}

function isLastActiveAdmin(db, userId) {
  const admins = db.prepare(`
    SELECT DISTINCT p.user_id FROM profiles p JOIN user_roles r ON r.user_id = p.user_id
    WHERE r.role = 'admin' AND p.is_active = 1 AND p.is_hidden = 0
  `).all().map((row) => row.user_id);
  return admins.length === 1 && admins[0] === userId;
}

function isReferenced(db, userId) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  return tables.some(({ name }) => {
    if (OWN_TABLES.has(name)) return false;
    const columns = new Set(db.prepare(`PRAGMA table_info(${quote(name)})`).all()
      .map((column) => column.name).filter((column) => USER_COLUMNS.has(column)));
    for (const key of db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all()) {
      if (key.table === 'profiles') columns.add(key.from);
    }
    return [...columns].some((column) => db.prepare(`SELECT 1 FROM ${quote(name)} WHERE ${quote(column)} = ? LIMIT 1`).get(userId));
  });
}

function setUserActive(db, context, userId, active) {
  const target = requireTarget(db, context, userId);
  if (typeof active !== 'boolean') throw new AccountRejection('Choose activate or deactivate.');
  if (!active && target.user_id === context.userId) throw new AccountRejection('You cannot deactivate your own account.');
  if (!active && isLastActiveAdmin(db, target.user_id)) throw new AccountRejection('The last active Admin cannot be deactivated.');
  atomically(db, () => {
    db.prepare('UPDATE profiles SET is_active = ? WHERE user_id = ?').run(active ? 1 : 0, target.user_id);
    recordAdminActivity(db, context.userId, {
      action: active ? 'user_activated' : 'user_deactivated',
      targetId: target.user_id,
      details: `${active ? 'Activated' : 'Deactivated'} user ${target.full_name} (${target.email})`,
      metadata: { target_email: target.email },
    });
  });
}

function deleteUser(db, context, userId) {
  const target = requireTarget(db, context, userId);
  if (target.user_id === context.userId) throw new AccountRejection('You cannot delete your own account.');
  if (isLastActiveAdmin(db, target.user_id)) throw new AccountRejection('The last active Admin cannot be deleted.');
  try {
    atomically(db, () => {
      if (isReferenced(db, target.user_id)) throw new AccountRejection(KEEP_MESSAGE);
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(target.user_id);
      db.prepare('DELETE FROM profiles WHERE user_id = ?').run(target.user_id);
      recordAdminActivity(db, context.userId, {
        action: 'user_deleted',
        targetId: target.user_id,
        details: `Deleted user ${target.full_name} (${target.email})`,
        metadata: { deleted_email: target.email },
      });
    });
  } catch (error) {
    // DB-11: the database keeps every profile (guard_profiles_no_delete); the role delete above is rolled back with it.
    if (/cannot be deleted; deactivate/i.test(error.message || '')) throw new AccountRejection(KEEP_MESSAGE);
    throw error;
  }
}

module.exports = { ADMIN_LOG_ENTITY, AccountRejection, deleteUser, recordAdminActivity, setUserActive };
