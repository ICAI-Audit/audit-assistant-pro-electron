'use strict';

// Two locks, enforced here for every write the screens make:
//  - a closed assignment (engagements.closed_at) is read only until a Manager or above reopens it;
//  - a finalised audit report is read only until a Manager or above unlocks it with a reason.

const { getRecordEngagementIds } = require('./sqlite-authorization.cjs');

const CLOSED_MESSAGE = 'This assignment is closed. A Manager, Partner or Admin must reopen it before anything can be changed.';
const FINAL_MESSAGE = 'The audit report is finalised. A Manager, Partner or Admin must unlock it, with a reason, before it can be changed.';

// Everything that belongs to one engagement's audit file. Logs, notifications and team access stay writable.
const FILE_TABLES = new Set([
  'engagements', 'engagement_records', 'evidence_files', 'risks', 'review_notes', 'compliance_applicability',
  'materiality_risk_assessment', 'audit_report_setup', 'audit_report_main_content', 'audit_report_documents',
  'key_audit_matters', 'caro_clause_responses', 'trial_balance_lines', 'ifc_report_content', 'ifc_control_responses',
  'tax_audit_engagements', 'tax_audit_clause_responses', 'tax_audit_clause_evidence', 'tax_audit_acceptance_checks',
  'caat_workspaces', 'caat_source_files', 'caro_tool_workspaces', 'audit_programs_new', 'audit_program_sections', 'audit_program_boxes',
  'audit_program_attachments',
]);

const REPORT_TABLES = new Set([
  'audit_report_setup', 'audit_report_main_content', 'audit_report_documents', 'key_audit_matters',
  'caro_clause_responses', 'caro_tool_workspaces', 'ifc_report_content', 'ifc_control_responses',
]);

// Documents kept in audit_report_documents that are appointment or tax audit papers, not the audit report.
const OTHER_DOCUMENTS = new Set(['form_3ca', 'form_3cb', 'auditor_eligibility_certificate', 'previous_auditor_communication']);

// Closing, reopening, archiving and restoring are still possible on a closed assignment.
const STATUS_COLUMNS = new Set(['closed_at', 'closed_by', 'deleted_at', 'deleted_by']);

const LOCK_COLUMNS = new Set(['locked', 'report_status', 'unlock_reason', 'unlocked_at', 'unlocked_by', 'locked_at', 'locked_by']);
const FINAL_STATUSES = new Set(['finalized', 'locked']);

// Completion checklist sign-offs (src/lib/completionChecklist.ts): who may mark, change or remove each.
const SIGN_OFFS = {
  manager_signoff: { allowed: (context) => context.isManagerOrAbove, who: 'A Manager, Partner or Admin' },
  partner_signoff: { allowed: (context) => context.isPartner, who: 'A Partner or Admin' },
};

function signOffError(context, row, data) {
  const record = { ...row, ...data };
  if (record.record_type !== 'completion_item' || !Object.hasOwn(SIGN_OFFS, record.record_key)) return null;
  const rule = SIGN_OFFS[record.record_key];
  return rule.allowed(context) ? null : `${rule.who} must record this sign-off.`;
}

const stored = (value) => {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value && typeof value === 'object') return JSON.stringify(value);
  return String(value ?? '');
};

/** Columns this write would really change. A save that changes nothing is not refused. */
const changedColumns = (row, data) => Object.keys(data || {}).filter(
  (key) => !['updated_at', 'updated_by'].includes(key) && stored(data[key]) !== stored(row[key]),
);

const isFinalSetup = (row) => Boolean(Number(row?.locked || 0)) || FINAL_STATUSES.has(row?.report_status);

function isClosedEngagement(db, engagementId) {
  return Boolean(db.prepare('SELECT 1 FROM engagements WHERE id = ? AND closed_at IS NOT NULL').get(engagementId));
}

function isFinalisedReport(db, engagementId) {
  return isFinalSetup(db.prepare('SELECT * FROM audit_report_setup WHERE engagement_id = ?').get(engagementId));
}

const engagementIdsOf = (db, table, rows) => [...new Set(
  rows.filter(Boolean).flatMap((row) => getRecordEngagementIds(db, table, row) || []),
)];

/**
 * The lock rules for one write. row is the stored row (null for an insert); data is what is being written
 * (null for a delete). Returns { error } or { data }.
 */
function lockedWrite(db, context, table, row, data) {
  if (!FILE_TABLES.has(table)) return { data };
  const changed = row && data ? changedColumns(row, data) : null;
  if (changed && changed.length === 0) return { data };

  const ids = engagementIdsOf(db, table, [row, row ? { ...row, ...data } : data]);
  const statusChange = table === 'engagements' && changed && changed.every((key) => STATUS_COLUMNS.has(key));
  if (!statusChange && ids.some((id) => isClosedEngagement(db, id))) return { error: CLOSED_MESSAGE };

  if (table === 'engagement_records') {
    const refused = signOffError(context, row, data);
    if (refused) return { error: refused };
    // As with risks: anyone on the team records a misstatement, a Manager or above removes one.
    if (!data && row.record_type === 'misstatement' && !context.isManagerOrAbove) {
      return { error: 'A Manager, Partner or Admin must delete a misstatement.' };
    }
  }

  if (!REPORT_TABLES.has(table)) return { data };
  if (table === 'audit_report_documents' && OTHER_DOCUMENTS.has((row || data)?.section_name)
    && (!data?.section_name || OTHER_DOCUMENTS.has(data.section_name))) {
    return { data };
  }

  if (table === 'audit_report_setup') return reportSetupWrite(context, row, data, changed);
  return ids.some((id) => isFinalisedReport(db, id)) ? { error: FINAL_MESSAGE } : { data };
}

// Finalising and unlocking happen on the setup row itself. Who and when come from the session.
function reportSetupWrite(context, row, data, changed) {
  const now = new Date().toISOString();
  if (row && isFinalSetup(row)) {
    const next = { ...row, ...data };
    const unlocking = data && context.isManagerOrAbove
      && typeof data.unlock_reason === 'string' && data.unlock_reason.trim()
      && changed.every((key) => LOCK_COLUMNS.has(key))
      && !isFinalSetup(next);
    if (!unlocking) return { error: FINAL_MESSAGE };
    return { data: { ...data, unlocked_by: context.userId, unlocked_at: now, locked_by: null, locked_at: null } };
  }
  if (data && isFinalSetup({ ...row, ...data })) {
    return { data: { ...data, locked_by: context.userId, locked_at: now } };
  }
  return { data };
}

module.exports = { CLOSED_MESSAGE, FINAL_MESSAGE, isClosedEngagement, isFinalisedReport, lockedWrite };
