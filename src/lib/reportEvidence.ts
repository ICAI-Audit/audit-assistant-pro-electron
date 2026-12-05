// T-141 batch B: the places of the evidence-links service on the Audit Report (key audit matters, the main report),
// Completion, the signed engagement letter (Appointment & Engagement) and Financial Statement Review adjustments.
// The main process holds the same kinds and Completion items (electron/evidence-links.cjs, "T-141 batch B");
// scripts/test-evidence-links.cjs checks that both lists agree.

export interface Place {
  kind: string;
  id: string;
}

export const KEY_AUDIT_MATTER_KIND = 'key-audit-matter';
export const AUDIT_REPORT_KIND = 'audit-report';
export const COMPLETION_ITEM_KIND = 'completion-item';
export const ENGAGEMENT_LETTER_KIND = 'engagement-letter';
export const FS_ADJUSTMENT_KIND = 'fs-adjustment';

/** The Vault file type given to a signed engagement letter uploaded on the Engagement Letter tab. */
export const ENGAGEMENT_LETTER_FILE_TYPE = 'engagement_letter_signed';
/** The field on the Engagement Letter tab. */
export const ENGAGEMENT_LETTER_TEXT = { label: 'Signed engagement letter', dialogTitle: 'Attach the signed engagement letter' };

/** One key audit matter (key_audit_matters.id). */
export function keyAuditMatterPlace(kamId: string | null | undefined): Place | null {
  return kamId ? { kind: KEY_AUDIT_MATTER_KIND, id: kamId } : null;
}

/** The audit report of the assignment: the signed report and its support (Audit Report, Export tab). */
export function auditReportPlace(engagementId: string | null | undefined): Place | null {
  return engagementId ? { kind: AUDIT_REPORT_KIND, id: engagementId } : null;
}

/**
 * The Completion items whose evidence is a document. Sign-offs take no files (the sign-off is the record), and the
 * items whose evidence lives in another module (procedures, review notes, the misstatement total) take none here.
 */
export const COMPLETION_EVIDENCE_ITEMS: readonly string[] = [
  'summary_memo',
  'representation_letter',
  'going_concern',
  'subsequent_events',
  'misstatements_reviewed',
  'eqr',
];

/** The place of one Completion item of the assignment, or null when the item takes no files. */
export function completionItemPlace(engagementId: string | null | undefined, itemId: string): Place | null {
  return engagementId && COMPLETION_EVIDENCE_ITEMS.includes(itemId)
    ? { kind: COMPLETION_ITEM_KIND, id: `${engagementId}:${itemId}` }
    : null;
}

/** The signed engagement letter of the assignment. */
export function engagementLetterPlace(engagementId: string | null | undefined): Place | null {
  return engagementId ? { kind: ENGAGEMENT_LETTER_KIND, id: engagementId } : null;
}

/**
 * One adjustment entry, in the Vault of the open assignment (the statements are shared by the client's assignments
 * of the year; the Vault is not). Null for an entry not saved yet.
 */
export function fsAdjustmentPlace(engagementId: string | null | undefined, ajeId: number | string | null | undefined): Place | null {
  if (!engagementId || ajeId === null || ajeId === undefined || ajeId === '') return null;
  return { kind: FS_ADJUSTMENT_KIND, id: `${engagementId}:${ajeId}` };
}

const yearStartOf = (value: string | null | undefined): number | null => {
  const m = String(value || '').match(/(\d{4})\s*-\s*(\d{2,4})/);
  return m ? Number(m[1]) : null;
};

/**
 * The assignment whose Vault an adjustment entry's files use: the open one, only when it is of the entity's client and
 * of the entry's year or the following one (the service's own rule, resolveFsAdjustment). Otherwise null, and the
 * dialog asks for this client's assignment instead of failing.
 */
export function fsAdjustmentEngagementId(
  engagement: { id?: string | null; client_id?: string | null; financial_year?: string | null } | null | undefined,
  entityClientId: string | null | undefined,
  yearLabel: string | null | undefined,
): string | null {
  if (!engagement?.id || !engagement.client_id || !entityClientId || engagement.client_id !== entityClientId) return null;
  const year = yearStartOf(yearLabel);
  const own = yearStartOf(engagement.financial_year);
  return year !== null && (own === year || own === year + 1) ? engagement.id : null;
}

/**
 * "Earlier reference: support.pdf" for an adjustment saved before T-141 with a path on someone's disk. Only the file
 * name is shown; the path is never shown or opened. Null when there is none.
 */
export function earlierReferenceText(attachment: { name?: string | null; path?: string | null } | null | undefined): string | null {
  const name = (attachment?.name || attachment?.path?.split(/[\\/]/).pop() || '').trim();
  return name ? `Earlier reference: ${name}` : null;
}

/** The Audit Report screen's tabs, as ?tab= names them. */
export const AUDIT_REPORT_TABS = ['setup', 'main-report', 'caro', 'ifc', 'export'] as const;
export type AuditReportTab = (typeof AUDIT_REPORT_TABS)[number];

/** The tab a link asks for (?tab=main-report), or null. */
export function requestedAuditReportTab(value: string | null | undefined): AuditReportTab | null {
  return (AUDIT_REPORT_TABS as readonly string[]).includes(value || '') ? (value as AuditReportTab) : null;
}
