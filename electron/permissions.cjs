'use strict';

// Per-user permissions. The general rule is the role; an Admin may allow or refuse one ability for one person.
// Only the main process writes user_permissions. An Admin always has every ability, so nobody can lock the firm out.

/** Roles (besides Admin) that have each ability by the general rule. Mirrored in src/lib/permissions.ts. */
const DEFAULT_ROLES = {
  firm_setup: [],
  team_accounts: ['partner', 'manager'],
  designations: ['partner', 'manager'],
  clients: ['partner', 'manager'],
  clients_delete: ['partner'],
  financial_years: ['partner', 'manager'],
  letter_templates: ['partner'],
  caro_wording: ['partner', 'manager'],
};

const WRITES = ['insert', 'update', 'delete'];

/** Which ability governs a write to which table. */
const TABLE_PERMISSIONS = {
  firm_settings: { actions: WRITES, key: () => 'firm_setup' },
  partners: { actions: WRITES, key: () => 'firm_setup' },
  designation_master: { actions: WRITES, key: () => 'designations' },
  clients: { actions: WRITES, key: (action) => (action === 'delete' ? 'clients_delete' : 'clients') },
  client_gstins: { actions: WRITES, key: () => 'clients' },
  client_branches: { actions: WRITES, key: () => 'clients' },
  financial_years: { actions: WRITES, key: () => 'financial_years' },
  engagement_letter_templates: { actions: WRITES, key: () => 'letter_templates' },
  caro_standard_answers: { actions: WRITES, key: () => 'caro_wording' },
};

function loadOverrides(db, userId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_permissions'").get()) return {};
  return Object.fromEntries(db.prepare('SELECT permission, allowed FROM user_permissions WHERE user_id = ?').all(userId)
    .filter((row) => Object.hasOwn(DEFAULT_ROLES, row.permission))
    .map((row) => [row.permission, row.allowed === 1]));
}

/** true or false when an Admin has decided for this person; undefined when the general rule applies. */
function tableOverride(context, table, action) {
  if (context.isAdmin) return undefined;
  const rule = Object.hasOwn(TABLE_PERMISSIONS, table) ? TABLE_PERMISSIONS[table] : null;
  return rule && rule.actions.includes(action) ? context.overrides?.[rule.key(action)] : undefined;
}

function can(context, key) {
  if (context.isAdmin) return true;
  const decided = context.overrides?.[key];
  if (decided !== undefined) return decided;
  if (DEFAULT_ROLES[key].includes('manager')) return context.isManagerOrAbove === true;
  if (DEFAULT_ROLES[key].includes('partner')) return context.isPartner === true;
  return false;
}

/** Admin: allow (true), refuse (false) or return to the general rule (null). */
function setPermission(db, context, { userId, permission, value }) {
  if (!context.isAdmin) return { error: 'Only an Admin can change permissions.' };
  if (!Object.hasOwn(DEFAULT_ROLES, permission)) return { error: 'Unknown permission.' };
  if (value !== true && value !== false && value !== null) return { error: 'Choose allow, do not allow, or the role default.' };
  const target = db.prepare('SELECT user_id, full_name, email FROM profiles WHERE user_id = ? AND is_hidden = 0').get(userId);
  if (!target) return { error: 'User account not found.' };
  if (db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role = 'admin'").get(userId)) {
    return { error: 'An Admin always has every permission.' };
  }
  return { target };
}

function writePermission(db, context, { userId, permission, value }) {
  if (value === null) {
    db.prepare('DELETE FROM user_permissions WHERE user_id = ? AND permission = ?').run(userId, permission);
    return;
  }
  db.prepare(`
    INSERT INTO user_permissions (user_id, permission, allowed, granted_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, permission) DO UPDATE SET allowed = excluded.allowed, granted_by = excluded.granted_by,
      granted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  `).run(userId, permission, value ? 1 : 0, context.userId);
}

module.exports = { DEFAULT_ROLES, can, loadOverrides, setPermission, tableOverride, writePermission };
