'use strict';

// PAF guard (roadmap step 1.1): the one place that decides whether an
// authenticated user may do a named action on a client's Permanent File.
// Matrix: docs/project/paf/PAF_SECURITY_AND_PERMISSION_MATRIX.md.
// Roles come only from the main-process authorization context; nothing the
// renderer sends is used to decide. Grants are recorded, never inferred.

const crypto = require('node:crypto');
const { canAccessPermanentFile } = require('./authorization.cjs');

const DENIED_MESSAGE = 'Permanent-file access denied.';

class PafError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PafError';
    this.code = code;
  }
}

const ALL = ['admin', 'partner', 'manager', 'senior', 'staff'];

// role lists: `by` = Y in the matrix; `grant` = roles that need a recorded
// grant, named by `grantName` (the paf_user_grants capability).
const MATRIX = {
  view: { by: ALL },
  create: { by: ALL },
  edit: { by: ALL },
  upload: { by: ALL },
  preview: { by: ALL },
  verify: { by: ['partner', 'manager', 'senior'], grant: ['admin'], grantName: 'verify' },
  review: { by: ['partner'], grant: ['admin', 'manager'], grantName: 'review' },
  approve: { by: ['partner'], grant: ['admin', 'manager'], grantName: 'approve' },
  reopen: { by: ['partner'], grant: ['admin', 'manager'], grantName: 'reopen' },
  link: { by: ['partner', 'manager', 'senior'], grant: ['admin'], grantName: 'link' },
  sensitive: { by: ['partner'], grant: ['admin', 'manager', 'senior', 'staff'], grantName: 'sensitive' },
  export: { by: ['partner', 'manager', 'senior'], grant: ['admin', 'staff'], grantName: 'export' },
  legal_hold: { by: ['partner'], grant: ['admin', 'manager'], grantName: 'legal_hold' },
  dispose: { by: ['partner'], grant: ['admin'], grantName: 'dispose' },
  configure: { by: ['admin', 'partner'] },
  audit_view: { by: ['admin', 'partner', 'manager'] },
  assemble: { by: ['partner'], grant: ['admin'], grantName: 'assemble' },
  backup: { by: ['admin'] },
};

// Capabilities a grant may name (the `G` cells of the matrix, plus `configure`).
const GRANTABLE = Object.freeze(['verify', 'review', 'approve', 'reopen', 'link', 'sensitive',
  'export', 'legal_hold', 'dispose', 'assemble', 'configure']);

function rolesOf(context) {
  const roles = new Set();
  const source = context && context.roles;
  if (source && typeof source[Symbol.iterator] === 'function') {
    for (const role of source) if (ALL.includes(role)) roles.add(role);
  }
  if (context && context.isAdmin === true) roles.add('admin');
  return roles;
}

function ensureGrantStorage(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS paf_user_grants (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      client_id TEXT REFERENCES clients(id),
      capability TEXT NOT NULL CHECK (capability IN ('verify','review','approve','reopen','link','sensitive',
        'export','legal_hold','dispose','assemble','configure')),
      basis TEXT NOT NULL,
      granted_by TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      revoked_by TEXT,
      revoked_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_paf_grant_active
      ON paf_user_grants(user_id, ifnull(client_id,''), capability) WHERE revoked_at IS NULL;
  `);
}

function hasActiveGrant(db, userId, capability, clientId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM paf_user_grants
    WHERE user_id = ? AND capability = ? AND revoked_at IS NULL
      AND (client_id IS NULL OR client_id = ?)
    LIMIT 1
  `).get(userId, capability, clientId ?? null));
}

// Throws PafError DENIED unless the user is signed in (context), may reach the
// client at all, and holds the capability by role or by a recorded grant.
function requireCapability(db, context, capability, clientId) {
  const rule = MATRIX[capability];
  if (!rule) throw new TypeError(`Unknown permanent-file capability: ${capability}`);
  if (!canAccessPermanentFile(db, context, clientId)) throw new PafError(DENIED_MESSAGE, 'DENIED');
  const roles = rolesOf(context);
  if (rule.by.some((role) => roles.has(role))) return;
  if (rule.grant && rule.grant.some((role) => roles.has(role))
    && hasActiveGrant(db, context.userId, rule.grantName, clientId)) return;
  throw new PafError(DENIED_MESSAGE, 'DENIED');
}

function requireText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new PafError(`${label} must be between 1 and ${max} characters.`, 'INVALID');
  }
  return value.trim();
}

function giveGrant(db, context, request) {
  const userId = requireText(request.userId, 'User', 100);
  if (!GRANTABLE.includes(request.capability)) throw new PafError('Unknown capability.', 'INVALID');
  const basis = requireText(request.basis, 'Basis', 500);
  const clientId = request.clientId ?? null;
  if (clientId === null) {
    if (!context.isAdmin) throw new PafError(DENIED_MESSAGE, 'DENIED');
  } else if (!db.prepare('SELECT 1 FROM clients WHERE id = ?').get(clientId)) {
    throw new PafError('Client not found.', 'NOT_FOUND');
  }
  // A grant is a decision by someone else (OD-05): never to oneself.
  if (userId === context.userId) throw new PafError('A grant cannot be given to yourself.', 'DENIED');
  const profile = db.prepare('SELECT 1 FROM profiles WHERE user_id = ? AND is_active = 1').get(userId);
  if (!profile) throw new PafError('The user is not an active account.', 'NOT_FOUND');
  const id = crypto.randomUUID();
  try {
    db.prepare(`INSERT INTO paf_user_grants (id, user_id, client_id, capability, basis, granted_by, granted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, userId, clientId, request.capability, basis, context.userId, new Date().toISOString());
  } catch (error) {
    if (/UNIQUE/i.test(String(error.message))) throw new PafError('The user already holds this grant.', 'CONFLICT');
    throw error;
  }
  return { id };
}

function revokeGrant(db, context, request) {
  const id = requireText(request.grantId, 'Grant', 100);
  const grant = db.prepare('SELECT client_id, revoked_at FROM paf_user_grants WHERE id = ?').get(id);
  if (!grant) throw new PafError('Grant not found.', 'NOT_FOUND');
  if (grant.client_id === null && !context.isAdmin) throw new PafError(DENIED_MESSAGE, 'DENIED');
  if (grant.client_id !== null && !canAccessPermanentFile(db, context, grant.client_id)) {
    throw new PafError(DENIED_MESSAGE, 'DENIED');
  }
  if (grant.revoked_at) throw new PafError('The grant is already revoked.', 'CONFLICT');
  db.prepare('UPDATE paf_user_grants SET revoked_by = ?, revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .run(context.userId, new Date().toISOString(), id);
  return { revoked: true };
}

function listGrants(db, context, clientId) {
  return db.prepare(`
    SELECT id, user_id AS userId, client_id AS clientId, capability, basis,
           granted_by AS grantedBy, granted_at AS grantedAt, revoked_by AS revokedBy, revoked_at AS revokedAt
    FROM paf_user_grants
    WHERE client_id = ? OR (client_id IS NULL AND ? = 1)
    ORDER BY granted_at DESC, id
  `).all(clientId, context.isAdmin ? 1 : 0);
}

module.exports = {
  DENIED_MESSAGE, GRANTABLE, MATRIX, PafError, ensureGrantStorage, giveGrant,
  listGrants, requireCapability, revokeGrant, rolesOf,
};
