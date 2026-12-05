// T-141 batch A: Review Notes, Risk Register, Materiality, Misstatements and Compliance Applicability as places of the
// evidence-links service. The main process holds the same kinds and the same compliance item list
// (electron/evidence-links.cjs); scripts/test-evidence-links.cjs checks that the two lists agree.

export const REVIEW_NOTE_KIND = 'review-note';
export const RISK_KIND = 'audit-risk';
export const MATERIALITY_KIND = 'materiality';
export const MISSTATEMENT_KIND = 'misstatement';
export const COMPLIANCE_ITEM_KIND = 'compliance-item';

/** The checks Compliance Applicability evaluates (the first entry of each result row), in the screen's order. */
export const COMPLIANCE_ITEMS = [
  'Small Company',
  'CARO Applicability',
  'Auditor Rotation',
  'CSR Applicability',
  'Tax Audit Applicability',
  'Cash Flow Statement',
  'IFC Reporting',
  'AOC-2 (RPT)',
] as const;

export interface RecordPlace {
  kind: string;
  id: string;
}

const placeOf = (kind: string, id: string | null | undefined): RecordPlace | null => (id ? { kind, id: String(id) } : null);

/** A review note (review_notes.id). */
export const reviewNotePlace = (noteId: string | null | undefined) => placeOf(REVIEW_NOTE_KIND, noteId);
/** A risk of the register (risks.id). */
export const riskPlace = (riskId: string | null | undefined) => placeOf(RISK_KIND, riskId);
/** The assignment's materiality record (materiality_risk_assessment.id); none until it is saved. */
export const materialityPlace = (recordId: string | null | undefined) => placeOf(MATERIALITY_KIND, recordId);
/** A misstatement (engagement_records.id of its row). */
export const misstatementPlace = (rowId: string | null | undefined) => placeOf(MISSTATEMENT_KIND, rowId);

/**
 * One check of Compliance Applicability: "<compliance_applicability.id>:<check>". None until the record is saved, and
 * none for a check the screen does not know.
 */
export function complianceItemPlace(recordId: string | null | undefined, item: string): RecordPlace | null {
  if (!recordId || !(COMPLIANCE_ITEMS as readonly string[]).includes(item)) return null;
  return { kind: COMPLIANCE_ITEM_KIND, id: `${recordId}:${item}` };
}

/** review_notes.status: a note is cleared when it is 'resolved' (or the older 'cleared'), as useReviewNotes reads it. */
const isCleared = (status: string | null | undefined) => status === 'resolved' || status === 'cleared';

/**
 * Whether a review note's files may be changed, and why not, as the screen decides it. `locked` (after approval) is the
 * note's only lock. A cleared note is finished, not locked: its files stay as they are while it is cleared and can be
 * changed again once it is reopened. A locked note's reason is already on the screen ("locked after approval"), so only
 * a cleared note gets one here. A closed assignment's reason is given by the evidence field itself.
 */
export function reviewNoteEvidenceLock(
  note: { locked?: boolean | number | null; status?: string | null },
  assignmentClosed: boolean,
): { readOnly: boolean; reason: string | null } {
  const locked = Boolean(Number(note.locked ?? 0));
  const cleared = isCleared(note.status);
  return {
    readOnly: assignmentClosed || locked || cleared,
    reason: !assignmentClosed && !locked && cleared ? 'This note is cleared. Its files can be changed again once it is reopened.' : null,
  };
}

/** A label for a small paperclip button: the start of a long text, whole words where possible. */
export function shortText(value: string, max = 60): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
