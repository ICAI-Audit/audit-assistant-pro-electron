'use strict';

const CORE_TABLES = new Set([
  'firm_settings',
  'partners',
  'designation_master',
  'clients',
  'financial_years',
  'client_gstins',
  'client_branches',
]);

// Firm setup: everyone reads it, only an Admin writes it (Settings > Firm profile and Partners).
const ADMIN_WRITE_TABLES = new Set(['firm_settings', 'partners']);

const ENGAGEMENT_TABLES = new Set([
  'evidence_files',
  'risks',
  'review_notes',
  'compliance_applicability',
  'materiality_risk_assessment',
  'audit_report_setup',
  'audit_report_main_content',
  'audit_report_documents',
  'key_audit_matters',
  'caro_clause_responses',
  'trial_balance_lines',
  'ifc_report_content',
  'ifc_control_responses',
  'tax_audit_engagements',
  'tax_audit_clause_responses',
  'tax_audit_clause_evidence',
  'tax_audit_acceptance_checks',
  'caat_workspaces',
  'caro_tool_workspaces',
  'caat_source_files',
  'engagement_records',
  'evidence_file_links',
]);

const MANAGER_DELETE_TABLES = new Set([
  'evidence_files',
  'risks',
  'review_notes',
  'compliance_applicability',
  'materiality_risk_assessment',
]);

const AUDIT_PROGRAM_TABLES = new Set([
  'audit_programs_new',
  'audit_program_sections',
  'audit_program_boxes',
  'audit_program_attachments',
]);

const GLOBAL_MANAGER_TABLES = new Set([
  'caro_clause_library',
  'caro_standard_answers',
  'engagement_letter_templates',
  'ifc_clause_library',
]);

const GLOBAL_READ_TABLES = new Set([
  'notifications',
  'activity_logs',
  'audit_trail',
  'tax_audit_statutory_versions',
  'audit_log',
]);

// T-132: CARO default answers. A user's own rows are private to that user; an auditee's rows follow client access.
const CARO_DEFAULTS_TABLE = 'caro_default_answers';

const PARENT_RELATIONS = {
  audit_program_sections: ['audit_program_id', 'audit_programs_new'],
  audit_program_boxes: ['section_id', 'audit_program_sections'],
  audit_program_attachments: ['audit_program_id', 'audit_programs_new'],
  tax_audit_clause_responses: ['tax_audit_id', 'tax_audit_engagements'],
  tax_audit_acceptance_checks: ['tax_audit_id', 'tax_audit_engagements'],
};

const { can, loadOverrides, tableOverride } = require('./permissions.cjs');

const VALID_ROLES = new Set(['admin', 'partner', 'manager', 'senior', 'staff']);

function getTableColumns(db, table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
}

function getAuthorizationContext(db, userId) {
  const profile = db.prepare(
    'SELECT user_id, is_hidden FROM profiles WHERE user_id = ? AND is_active = 1'
  ).get(userId);
  if (!profile) {
    throw new Error('Your account has been deactivated. Ask an Admin to reactivate it.');
  }

  const roles = db.prepare(
    'SELECT role FROM user_roles WHERE user_id = ?'
  ).all(userId).map((row) => row.role);
  const supportedRoles = roles.filter((role) => VALID_ROLES.has(role));
  if (supportedRoles.length === 0) {
    throw new Error('This account has no supported application role.');
  }

  const roleSet = new Set(supportedRoles);
  const isAdmin = roleSet.has('admin');
  const isPartner = isAdmin || roleSet.has('partner');

  return {
    userId,
    roles: roleSet,
    overrides: loadOverrides(db, userId),
    isAdmin,
    isPartner,
    isManagerOrAbove: isPartner || roleSet.has('manager'),
    hasGlobalEngagementAccess: isPartner,
    // S-17: the hidden troubleshooting ("support") account.
    isSupport: profile.is_hidden === 1,
  };
}

function canAccessTable(context, table, action) {
  if (!['select', 'insert', 'upsert', 'update', 'delete'].includes(action)) {
    return false;
  }
  if (action === 'upsert') {
    return canAccessTable(context, table, 'insert')
      && canAccessTable(context, table, 'update');
  }

  // An Admin's decision for this person comes before the role rule.
  const decided = tableOverride(context, table, action);
  if (decided !== undefined) return decided;

  if (table === 'user_roles') {
    return action === 'select' || context.isAdmin;
  }
  if (table === 'profiles') {
    return action === 'select' || action === 'update';
  }
  if (ADMIN_WRITE_TABLES.has(table)) return action === 'select' || context.isAdmin;
  if (CORE_TABLES.has(table)) {
    if (action === 'select') return true;
    if (action === 'insert' || action === 'update') return context.isManagerOrAbove;
    return context.isPartner;
  }
  if (table === 'engagements') {
    // S-04: only Managers, Partners and Admins open engagements. Delete is the
    // Admin-only permanent delete of an archived engagement (DB-12).
    if (action === 'select' || action === 'update') return true;
    if (action === 'insert') return context.isManagerOrAbove;
    return context.isAdmin;
  }
  if (table === 'engagement_assignments') {
    return action === 'select' || context.isManagerOrAbove;
  }
  if (table === CARO_DEFAULTS_TABLE) return true;
  // T-141: Evidence Vault links are written only by electron/evidence-links.cjs.
  if (table === 'evidence_file_links' || table === 'tax_audit_clause_evidence') return action === 'select';
  // T-143 (lane A): Audit Execution's attachments too; the audit file export and Global Search still read them.
  if (table === 'audit_program_attachments') return action === 'select';
  if (ENGAGEMENT_TABLES.has(table)) {
    if (action === 'delete' && MANAGER_DELETE_TABLES.has(table)) {
      return context.isManagerOrAbove;
    }
    return true;
  }
  if (AUDIT_PROGRAM_TABLES.has(table)) {
    return action !== 'delete' || context.isPartner;
  }
  if (GLOBAL_MANAGER_TABLES.has(table)) {
    if (table === 'engagement_letter_templates') {
      return action === 'select' || context.isPartner;
    }
    return action === 'select' || context.isManagerOrAbove;
  }
  if (GLOBAL_READ_TABLES.has(table)) {
    if (table === 'notifications') {
      return ['select', 'insert', 'update', 'delete'].includes(action);
    }
    if (table === 'activity_logs' || table === 'audit_trail') {
      return action === 'select' || action === 'insert';
    }
    if (table === 'audit_log') {
      return action === 'select' && context.isManagerOrAbove;
    }
    if (table === 'feedback_reports' || table === 'feedback_attachments') {
      if (action === 'select' || action === 'insert') return true;
      if (action === 'update') return context.isPartner;
      return false;
    }
    if (table === 'fs_templates' || table === 'tally_bridge_sessions' || table === 'tally_bridge_requests') {
      return true;
    }
    return action === 'select';
  }
  return false;
}

function hasEngagementAccess(db, context, engagementId) {
  if (context.hasGlobalEngagementAccess) return true;
  if (!engagementId) return false;
  return Boolean(db.prepare(`
    SELECT 1
    FROM engagement_assignments
    WHERE user_id = ? AND engagement_id = ?
  `).get(context.userId, engagementId));
}

function getRecordEngagementIds(db, table, row, visited = new Set()) {
  if (!row || visited.has(table)) return [];
  visited.add(table);

  if (table === 'tax_audit_clause_evidence') {
    const audit = db.prepare(
      'SELECT engagement_id FROM tax_audit_engagements WHERE id = ?'
    ).get(row.tax_audit_id);
    const evidence = db.prepare(
      'SELECT engagement_id FROM evidence_files WHERE id = ?'
    ).get(row.evidence_file_id);
    if (!audit?.engagement_id || audit.engagement_id !== evidence?.engagement_id) {
      return [];
    }
    return [audit.engagement_id];
  }

  if (table === 'engagements') {
    return row.id ? [row.id] : [];
  }

  if (Object.prototype.hasOwnProperty.call(row, 'engagement_id')) {
    return row.engagement_id ? [row.engagement_id] : [];
  }

  const relation = PARENT_RELATIONS[table];
  if (relation) {
    const [foreignKey, parentTable] = relation;
    const parent = db.prepare(
      `SELECT * FROM "${parentTable}" WHERE id = ?`
    ).get(row[foreignKey]);
    return getRecordEngagementIds(db, parentTable, parent, visited);
  }

  return null;
}

function rowIsAuthorized(db, context, table, row) {
  if (table === 'notifications' && row.user_id !== context.userId) {
    return false;
  }

  if (table === CARO_DEFAULTS_TABLE) {
    if (row.scope === 'user') return row.owner_id === context.userId;
    if (row.scope !== 'client' || !row.owner_id) return false;
    if (context.hasGlobalEngagementAccess) return Boolean(db.prepare('SELECT 1 FROM clients WHERE id = ?').get(row.owner_id));
    return Boolean(db.prepare(`
      SELECT 1 FROM engagement_assignments a JOIN engagements e ON e.id = a.engagement_id
      WHERE a.user_id = ? AND e.client_id = ?
    `).get(context.userId, row.owner_id));
  }

  const engagementIds = getRecordEngagementIds(db, table, row);
  if (engagementIds === null) {
    return !ENGAGEMENT_TABLES.has(table) && !AUDIT_PROGRAM_TABLES.has(table);
  }
  return engagementIds.length > 0
    && engagementIds.every((engagementId) => hasEngagementAccess(db, context, engagementId));
}

function buildEngagementScope(db, context, table, sourceAlias = table, visited = new Set()) {
  if (visited.has(table)) return null;
  visited.add(table);

  if (table === 'tax_audit_clause_evidence') {
    const assignedClause = context.hasGlobalEngagementAccess
      ? ''
      : 'AND a.engagement_id IN (SELECT engagement_id FROM engagement_assignments WHERE user_id = ?)';
    return {
      sql: `EXISTS (
        SELECT 1
        FROM tax_audit_engagements a
        JOIN evidence_files e ON e.id = "${sourceAlias}"."evidence_file_id"
        WHERE a.id = "${sourceAlias}"."tax_audit_id"
          AND a.engagement_id = e.engagement_id
          ${assignedClause}
      )`,
      params: context.hasGlobalEngagementAccess ? [] : [context.userId],
    };
  }

  if (table === 'engagements') {
    return context.hasGlobalEngagementAccess
      ? null
      : {
        sql: `"${sourceAlias}"."id" IN (
          SELECT engagement_id FROM engagement_assignments WHERE user_id = ?
        )`,
        params: [context.userId],
      };
  }

  if (table === 'engagement_assignments') {
    return context.hasGlobalEngagementAccess
      ? null
      : {
        sql: `"${sourceAlias}"."engagement_id" IN (
          SELECT engagement_id FROM engagement_assignments WHERE user_id = ?
        )`,
        params: [context.userId],
      };
  }

  if (table === CARO_DEFAULTS_TABLE) {
    const own = `("${sourceAlias}"."scope" = 'user' AND "${sourceAlias}"."owner_id" = ?)`;
    if (context.hasGlobalEngagementAccess) {
      return { sql: `(${own} OR "${sourceAlias}"."scope" = 'client')`, params: [context.userId] };
    }
    return {
      sql: `(${own} OR ("${sourceAlias}"."scope" = 'client' AND "${sourceAlias}"."owner_id" IN (
        SELECT e.client_id FROM engagement_assignments a JOIN engagements e ON e.id = a.engagement_id WHERE a.user_id = ?
      )))`,
      params: [context.userId, context.userId],
    };
  }

  // Entries without an engagement are admin actions: Partners see every engagement's activity, but not those.
  if (table === 'activity_logs' && context.hasGlobalEngagementAccess && !context.isAdmin) {
    return { sql: `"${sourceAlias}"."engagement_id" IS NOT NULL`, params: [] };
  }

  const columns = getTableColumns(db, table);
  if (columns.includes('engagement_id')) {
    return context.hasGlobalEngagementAccess
      ? null
      : {
        sql: `"${sourceAlias}"."engagement_id" IN (
          SELECT engagement_id FROM engagement_assignments WHERE user_id = ?
        )`,
        params: [context.userId],
      };
  }

  const relation = PARENT_RELATIONS[table];
  if (relation) {
    const [foreignKey, parentTable] = relation;
    const parentScope = buildEngagementScope(db, context, parentTable, parentTable, visited);
    if (!parentScope && !context.hasGlobalEngagementAccess) return { sql: '1 = 0', params: [] };
    const parentWhere = parentScope ? ` WHERE ${parentScope.sql}` : '';
    return {
      sql: `"${sourceAlias}"."${foreignKey}" IN (
        SELECT "${parentTable}"."id" FROM "${parentTable}"${parentWhere}
      )`,
      params: parentScope?.params || [],
    };
  }

  if (table === 'notifications') {
    return {
      sql: `"${sourceAlias}"."user_id" = ?`,
      params: [context.userId],
    };
  }

  return ENGAGEMENT_TABLES.has(table) || AUDIT_PROGRAM_TABLES.has(table)
    ? { sql: '1 = 0', params: [] }
    : null;
}

function evidencePathError(db, row, selfId = null, { checkUnique = true } = {}) {
  const filePath = row?.file_path;
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\\') || filePath.includes('\0')
    || filePath.startsWith('/') || /^[A-Za-z]:/.test(filePath)) {
    return 'Evidence file_path must be a relative forward-slash path.';
  }
  const segments = filePath.split('/');
  if (segments.length < 2 || segments.some((segment) => (
    !segment || segment === '.' || segment === '..' || /[:*?"<>|]/.test(segment) || /[. ]$/.test(segment)
  ))) {
    return 'Evidence file_path contains an unsafe segment.';
  }
  if (!row.engagement_id || segments[0] !== row.engagement_id) {
    return 'Evidence file_path must be inside its own engagement folder.';
  }
  if (checkUnique && db.prepare(
    'SELECT 1 FROM evidence_files WHERE lower(file_path) = lower(?) AND id IS NOT ?'
  ).get(filePath, selfId)) {
    return 'Evidence file_path is already registered.';
  }
  return null;
}

function findCanonicalEvidenceFile(db, filePath) {
  if (typeof filePath !== 'string' || !filePath) return null;
  const rows = db.prepare(
    'SELECT * FROM evidence_files WHERE lower(file_path) = lower(?)'
  ).all(filePath);
  if (rows.length !== 1 || rows[0].file_path !== filePath) return null;
  return evidencePathError(db, rows[0], rows[0].id, { checkUnique: false }) ? null : rows[0];
}

// Approved or locked evidence is sealed: nothing about it, or its file, changes until it is unlocked.
function isSealedEvidence(row) {
  return Boolean(Number(row?.locked)) || row?.approval_stage === 'approved';
}

const SEALED_EVIDENCE_MESSAGE = 'This evidence is approved or locked. A Manager, Partner or Admin must unlock it, with a reason, before it can be changed.';

// Who signed off and when is set here from the session, never taken from the screen.
const EVIDENCE_STAMPS = [
  'prepared_by', 'prepared_at', 'reviewed_by', 'reviewed_at', 'approved_by', 'approved_at',
  'locked_by', 'locked_at', 'unlocked_by', 'unlocked_at',
];

/** The approval and lock rules of an evidence write. row is null for a new record. Returns { error } or { data }. */
function evidenceWrite(context, data, row) {
  const out = { ...data };
  EVIDENCE_STAMPS.forEach((key) => delete out[key]);
  if (!row) {
    if ((out.approval_stage ?? 'draft') !== 'draft' || Number(out.locked || 0)) {
      return { error: 'New evidence starts as an unlocked draft.' };
    }
    return { data: out };
  }
  const changed = Object.keys(out).filter((key) => String(row[key] ?? '') !== String(out[key] ?? ''));
  if (changed.length === 0) return { data: out };
  const now = new Date().toISOString();
  const stage = changed.includes('approval_stage') ? out.approval_stage : null;
  if (isSealedEvidence(row)) {
    const unlocking = context.isManagerOrAbove
      && typeof out.unlock_reason === 'string' && out.unlock_reason.trim()
      && changed.every((key) => ['locked', 'approval_stage', 'unlock_reason'].includes(key))
      && !Number(out.locked ?? row.locked)
      && (out.approval_stage ?? row.approval_stage) !== 'approved';
    if (!unlocking) return { error: SEALED_EVIDENCE_MESSAGE };
    return { data: { ...out, locked: 0, unlocked_by: context.userId, unlocked_at: now, approved_by: null, approved_at: null } };
  }
  if (!context.isManagerOrAbove) {
    if (row.approval_stage === 'reviewed') return { error: 'Only a Manager, Partner or Admin can change reviewed evidence.' };
    if (stage === 'reviewed' || stage === 'approved' || changed.includes('locked')) {
      return { error: 'Only a Manager, Partner or Admin can review, approve or lock evidence.' };
    }
  }
  if (stage === 'prepared') Object.assign(out, { prepared_by: context.userId, prepared_at: now });
  if (stage === 'reviewed') Object.assign(out, { reviewed_by: context.userId, reviewed_at: now });
  if (stage === 'approved') Object.assign(out, { approved_by: context.userId, approved_at: now, locked: 1 });
  if (Number(out.locked || 0) && changed.concat(stage === 'approved' ? ['locked'] : []).includes('locked')) {
    Object.assign(out, { locked_by: context.userId, locked_at: now });
  }
  return { data: out };
}

function isProtectedUpdate(table, context, data, row) {
  const keys = Object.keys(data || {}).filter((key) => !(
    key in row && String(row[key] ?? '') === String(data[key] ?? '')
  ));
  if (keys.some((key) => key === 'id')) return true;
  if (table === 'evidence_files' && keys.includes('file_path')) return true;
  if (table === 'profiles') {
    const allowed = new Set(['full_name', 'avatar_url', 'phone', 'membership_number']);
    // A team member's designation is set by Managers and above (also for other people).
    if (keys.length > 0 && keys.every((key) => key === 'designation')) return !can(context, 'designations');
    // An Admin may correct another person's name (partner details); nothing else of theirs.
    const sent = Object.keys(data || {});
    if (context.isAdmin && sent.length > 0 && sent.every((key) => key === 'full_name')) return false;
    return row.user_id !== context.userId
      || keys.some((key) => !allowed.has(key));
  }
  if (table === 'user_roles') {
    return !context.isAdmin
      || row.user_id === context.userId
      || keys.some((key) => !['role'].includes(key))
      || (keys.includes('role') && !VALID_ROLES.has(data.role));
  }
  if (table === 'engagements' && keys.some((key) => ['created_by', 'id'].includes(key))) return true;
  // S-04: moving an engagement to another client is a Partner/Admin decision.
  if (table === 'engagements' && keys.includes('client_id') && !context.isPartner) return true;
  // DB-12: archiving and restoring is for Managers and above.
  if (table === 'engagements' && keys.some((key) => ['deleted_at', 'deleted_by'].includes(key)) && !context.isManagerOrAbove) return true;
  // Closing and reopening an assignment is for Managers and above.
  if (table === 'engagements' && keys.some((key) => ['closed_at', 'closed_by'].includes(key)) && !context.isManagerOrAbove) return true;
  if (table === 'engagement_records' && keys.some((key) => ['record_type', 'record_key'].includes(key))) return true;
  if (table === CARO_DEFAULTS_TABLE && keys.some((key) => ['scope', 'owner_id', 'row_id', 'created_by'].includes(key))) return true;
  if (table === 'engagement_assignments' && keys.some((key) => ['user_id', 'engagement_id', 'id'].includes(key))) return true;
  if (ENGAGEMENT_TABLES.has(table) && keys.some((key) => ['id', 'engagement_id', 'created_by', 'uploaded_by'].includes(key))) {
    return true;
  }
  // T-141 (whole-branch review C-1): a child row keeps its parent, and an execution its assignment, so a record that
  // holds evidence (a box, a line item, a clause) never moves, with its files, to another record or assignment. No
  // screen moves them; an attachment's box and line item within its own execution are checked by evidence-links.cjs.
  const parent = PARENT_RELATIONS[table];
  if (parent && keys.includes(parent[0])) return true;
  if (table === 'audit_programs_new' && keys.includes('engagement_id')) return true;
  return false;
}

// SQLite ignores the case of column names, but the access checks above compare them exactly.
// A name that differs only in case would reach the column without being checked, so refuse it.
function columnNameError(db, table, names) {
  const columns = getTableColumns(db, table);
  const folded = new Set(columns.map((column) => column.toLowerCase()));
  const wrong = names.find((name) => !columns.includes(name) && folded.has(String(name).toLowerCase()));
  return wrong === undefined ? null : `Column names must match exactly: ${wrong}.`;
}

// An assignment to any engagement of a client opens that client's records (including its
// Permanent File), and creating an engagement assigns its creator. So creation is limited.
function engagementCreateError(db, context, row) {
  const clientId = row?.client_id;
  if (clientId === undefined || clientId === null || clientId === '') return null;
  if (context.isPartner) return null;
  const assigned = db.prepare(`
    SELECT 1 FROM engagements e
    JOIN engagement_assignments a ON a.engagement_id = e.id
    WHERE e.client_id = ? AND a.user_id = ?
    LIMIT 1
  `).get(clientId, context.userId);
  if (assigned) return null;
  if (context.isManagerOrAbove
    && !db.prepare('SELECT 1 FROM engagements WHERE client_id = ? LIMIT 1').get(clientId)) {
    return null;
  }
  return 'You are not assigned to this client. Ask an Admin or Partner to create the engagement or to assign you.';
}

function engagementClientChangeError(db, context, data, rows) {
  if (!data || !Object.prototype.hasOwnProperty.call(data, 'client_id')) return null;
  const moved = rows.filter((row) => String(row.client_id ?? '') !== String(data.client_id ?? ''));
  if (moved.length === 0) return null;
  if (!context.isAdmin) return 'Only an Admin can change the client of an engagement.';
  // Legacy document links, version evidence and assembly records all pin an
  // engagement to its client.
  const pinned = [
    ['permanent_file_engagements', 'SELECT 1 FROM permanent_file_engagements WHERE engagement_id = ? LIMIT 1'],
    ['paf_engagement_evidence', 'SELECT 1 FROM paf_engagement_evidence WHERE engagement_id = ? LIMIT 1'],
    ['paf_engagement_assembly', 'SELECT 1 FROM paf_engagement_assembly WHERE engagement_id = ? LIMIT 1'],
  ].filter(([table]) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
  if (moved.some((row) => pinned.some(([, sql]) => db.prepare(sql).get(row.id)))) {
    return 'This engagement is linked to Permanent File documents, so its client cannot be changed.';
  }
  return null;
}

module.exports = {
  SEALED_EVIDENCE_MESSAGE,
  VALID_ROLES,
  evidenceWrite,
  isSealedEvidence,
  buildEngagementScope,
  canAccessTable,
  columnNameError,
  engagementClientChangeError,
  engagementCreateError,
  evidencePathError,
  findCanonicalEvidenceFile,
  getAuthorizationContext,
  getRecordEngagementIds,
  hasEngagementAccess,
  isProtectedUpdate,
  rowIsAuthorized,
};
