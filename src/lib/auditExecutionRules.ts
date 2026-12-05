// Audit Execution: small decisions for step 2 of T-140 (locks, permission, the template sync's deletion rule,
// completion totals, moves on what the user sees, export columns). Pure, so they are tested without a window.

import { countOf, fileCount, lineItemCount } from './auditExecutionWording';

/** SQLite gives 1/0 for booleans; older rows or optimistic updates may hold true/false or '1'/'true'. */
export function isLockedValue(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * Who may delete in Audit Execution. The main process allows delete on the four audit_program tables only for
 * partners and admins (electron/sqlite-authorization.cjs, AUDIT_PROGRAM_TABLES: `action !== 'delete' ||
 * context.isPartner`, and isPartner includes admin). The screen reads the user's highest role.
 */
export function canDeleteInAuditExecution(role: string | null | undefined): boolean {
  return role === 'partner' || role === 'admin';
}

/**
 * Who may delete a review comment: review_notes is in MANAGER_DELETE_TABLES (electron/sqlite-authorization.cjs),
 * deleted only by managers and above (isManagerOrAbove: admin, partner or manager).
 */
export function canDeleteReviewNotes(role: string | null | undefined): boolean {
  return role === 'manager' || role === 'partner' || role === 'admin';
}

/**
 * Fix round 4 (8): who may unlock a box. Anyone on the team may lock one; only a Manager, Partner or Admin unlocks it,
 * so a reviewer's lock holds. (Who locked a box is not recorded, so "the person who locked it" cannot be told apart.)
 */
export function canUnlockBox(role: string | null | undefined): boolean {
  return role === 'manager' || role === 'partner' || role === 'admin';
}

export const UNLOCK_REFUSED = 'Only a Manager, Partner or Admin can unlock this box.';

/** Fix round 4 (4): the line items a bulk delete keeps, said truly (a line item may only hold a locked box). */
export function keptLineItemsText(kept: number): string {
  return kept === 1
    ? '1 line item that is locked or holds a locked box will be kept.'
    : `${kept} line items that are locked or hold a locked box will be kept.`;
}

/** Fix round 4 (5): one file-name rule for every export of this screen: letters and digits, joined by "_". */
export function exportFileName(parts: ReadonlyArray<string | null | undefined>, fallback = 'Audit_Execution'): string {
  const name = parts
    .map((part) => String(part ?? '').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, ''))
    .filter(Boolean)
    .join('_');
  return name || fallback;
}

type BoxText = { content?: unknown; header?: unknown };
const storedText = (value: unknown) => (value === null || value === undefined ? '' : String(value));

/**
 * Fix round 4 (1): whether a box was saved elsewhere (another window) since this window read it. Only the fields being
 * saved count: `loaded` is what this window read, `stored` what the database holds now.
 */
export function boxChangedElsewhere(loaded: BoxText, stored: BoxText, saving: BoxText): boolean {
  // A name is compared without outer spaces (it is saved trimmed).
  const text = (key: 'content' | 'header', value: unknown) => (key === 'header' ? storedText(value).trim() : storedText(value));
  return (['content', 'header'] as const).some(
    (key) => key in saving && saving[key] !== undefined && text(key, loaded[key]) !== text(key, stored[key])
  );
}

/**
 * Fix round 5 (review R4-I1): the answer to "This box was changed elsewhere." Only the two buttons do anything;
 * "Not now" (the focused default), Enter, Escape, closing the question and the box going away keep the text as it is
 * and save nothing.
 */
export function changedElsewhereAction(answer: boolean | 'alternative'): 'save-mine' | 'load-saved' | 'keep-draft' {
  if (answer === true) return 'save-mine';
  if (answer === 'alternative') return 'load-saved';
  return 'keep-draft';
}

/**
 * Fix round 4 (1): a re-read when the window comes back into focus. Boxes with unsaved text keep the row this window
 * read, so a later Save can still tell that the box was changed elsewhere; every other box shows what is stored.
 */
export function refreshKeepingDrafts<T extends { id: string }>(
  fresh: ReadonlyArray<T>,
  previous: ReadonlyArray<T>,
  hasDraft: (id: string) => boolean
): T[] {
  const before = new Map(previous.map((row) => [row.id, row]));
  // An unchanged row keeps its object, so the boxes that did not change are not drawn again.
  const same = (a: T, b: T) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>;
    return [...keys].every((key) => a[key] === b[key]);
  };
  return fresh.map((row) => {
    const old = before.get(row.id);
    if (!old) return row;
    return hasDraft(row.id) || same(old, row) ? old : row;
  });
}

export const PERMISSION_MESSAGE = 'You do not have permission to do this.';

/** True for the main process's refusals, which name a table ("Access denied for delete on audit_programs_new."). */
export function isPermissionError(error: unknown): boolean {
  const message = typeof error === 'string' ? error : (error as { message?: unknown } | null)?.message;
  return (
    typeof message === 'string' &&
    /access denied|permission denied|not allowed|inaccessible row|outside the authenticated user|must be (created|uploaded) by the authenticated user/i.test(
      message
    )
  );
}

/** The rows of `ordered` whose saved place differs from their new position (fix round 1, A4). */
export function orderChanges(ordered: ReadonlyArray<{ id: string; order: number }>): { id: string; from: number; to: number }[] {
  return ordered.flatMap((row, index) => (row.order === index ? [] : [{ id: row.id, from: row.order, to: index }]));
}

/** The part of the database client that saveOrder uses (a fake one in tests). */
export interface OrderWriter {
  from(table: string): {
    update(values: { order: number }): {
      eq(column: 'id', value: string): { execute(): Promise<{ error?: unknown } | null | undefined> };
    };
  };
}

/** How a reorder ended: all saved; nothing saved (the old order is back); or not known (the put-back failed too). */
export type OrderOutcome = 'saved' | 'reverted' | 'unknown';

/**
 * Saves a new order all or nothing (fix rounds 1-2, A4 and review I-1). The bridge has no transaction across separate
 * updates, so the places are written one by one and, when one fails, those already written are put back. A write
 * counts as failed when it throws or returns `{ error }`, both forward and when putting back; if any put-back fails the
 * outcome is 'unknown' and the caller must read the order again from the database.
 */
export async function saveOrder(
  db: OrderWriter,
  table: 'audit_program_boxes' | 'audit_program_sections',
  changes: readonly { id: string; from: number; to: number }[]
): Promise<OrderOutcome> {
  const write = async (id: string, order: number) => {
    const result = await db.from(table).update({ order }).eq('id', id).execute();
    if (result?.error) throw result.error;
  };
  const written: { id: string; from: number; to: number }[] = [];
  try {
    for (const change of changes) {
      await write(change.id, change.to);
      written.push(change);
    }
    return 'saved';
  } catch (error) {
    console.error(`Error saving the order of ${table}:`, error);
  }
  let undone = true;
  for (const change of written.reverse()) {
    try {
      await write(change.id, change.from);
    } catch (undoError) {
      undone = false;
      console.error('Error putting the old order back:', undoError);
    }
  }
  return undone ? 'reverted' : 'unknown';
}

/**
 * A line-item rename that failed after its field had closed (review R2-I1): its field opens again with the typed name
 * only when no rename is open now; otherwise the open one, and what is typed in it, is left alone ('tell': the typed
 * name is shown in a message instead).
 */
export function failedRenameAction(openRenameId: string | null): 'reopen' | 'tell' {
  return openRenameId === null ? 'reopen' : 'tell';
}

export const BUSY_MESSAGE = 'The database is busy. Please try again in a moment.';
export const GENERIC_FAILURE_MESSAGE = 'Something went wrong. Please try again.';
/** Fix round 4 (7): a closed assignment, in plain words (main process: engagement-locks.cjs CLOSED_MESSAGE). */
export const CLOSED_MESSAGE = 'This assignment is closed. Nothing can be changed.';

/** Fix round 6: raised when a write was refused because the assignment was closed meanwhile; the screen reads again. */
export const ASSIGNMENT_CLOSED_EVENT = 'audit-execution-assignment-closed';

/** True for the main process's refusal of any write to a closed assignment. */
export function isClosedAssignmentError(error: unknown): boolean {
  return /assignment is closed/i.test(messageOf(error));
}

const BUSY_TEXT = /SQLITE_BUSY|SQLITE_LOCKED|database is (locked|busy)/i;
// Wording that belongs to the database, never to a person (fix round 1, A3).
const RAW_DATABASE_TEXT = /SQLITE_|sqlite|database is|constraint failed|no such (table|column)|syntax error|audit_program|_id\b/i;

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : '';
}

/**
 * Every failure in plain words (fix round 1, A3): a refusal says so, a busy database says to try again, and no other
 * database wording (SQLITE_..., table names) ever reaches a message; anything else goes to `fallback`.
 */
export function auditExecutionErrorText(error: unknown, fallback: (error: unknown) => string): string {
  if (isClosedAssignmentError(error)) return CLOSED_MESSAGE;
  if (isPermissionError(error)) return PERMISSION_MESSAGE;
  if (BUSY_TEXT.test(messageOf(error))) return BUSY_MESSAGE;
  const text = fallback(error);
  return RAW_DATABASE_TEXT.test(text) ? GENERIC_FAILURE_MESSAGE : text;
}

export interface SyncBox {
  id: string;
  section_id: string;
  content: string | null;
  locked?: unknown;
  status?: string | null;
  header?: string | null;
}

export interface SyncAttachment {
  section_id: string | null;
  box_id: string | null;
}

/**
 * The line items the template sync may remove (an extra one, or a duplicate of a template line item). A line item is
 * kept when any box has text (anything a person would see, judged by `hasContent`), any box is locked, the line item
 * or any of its boxes has an attachment, or any of its boxes holds unsaved typed text. Also kept: a line item
 * marked not applicable, and one with a box whose status was changed, that has a review comment, or that the user
 * added or renamed (a header that is not one of `standardHeaders`). Without permission to delete, nothing is
 * removed. When the facts could not be read, nothing is removed.
 */
export function sectionsSafeToRemove(args: {
  candidateSectionIds: readonly string[];
  boxes: readonly SyncBox[];
  attachments: readonly SyncAttachment[];
  draftSectionIds: ReadonlySet<string>;
  draftBoxIds: ReadonlySet<string>;
  lockedSectionIds?: ReadonlySet<string>;
  notApplicableSectionIds?: ReadonlySet<string>;
  commentedBoxIds?: ReadonlySet<string>;
  /** With `normalize`: a box whose header is not one of these was added or renamed by the user. */
  standardHeaders?: readonly string[];
  normalize?: (header: string) => string;
  canDelete: boolean;
  hasContent: (html: string | null) => boolean;
}): Set<string> {
  const normalize = args.normalize ?? ((header: string) => header.trim());
  const standard = args.standardHeaders ? new Set(args.standardHeaders.map((header) => header.trim().toLowerCase())) : null;
  const userWork = (box: SyncBox) =>
    (box.status !== undefined && box.status !== null && box.status !== '' && box.status !== 'not-commenced') ||
    Boolean(args.commentedBoxIds?.has(box.id)) ||
    (standard !== null && !standard.has(normalize(String(box.header ?? '')).trim().toLowerCase()));
  const safe = new Set<string>();
  if (!args.canDelete) return safe;
  const boxesBySection = new Map<string, SyncBox[]>();
  args.boxes.forEach((box) => {
    const list = boxesBySection.get(box.section_id) ?? [];
    list.push(box);
    boxesBySection.set(box.section_id, list);
  });
  const attachedSections = new Set(args.attachments.map((item) => item.section_id).filter(Boolean) as string[]);
  const attachedBoxes = new Set(args.attachments.map((item) => item.box_id).filter(Boolean) as string[]);

  args.candidateSectionIds.forEach((sectionId) => {
    if (args.draftSectionIds.has(sectionId) || attachedSections.has(sectionId)) return;
    if (args.lockedSectionIds?.has(sectionId) || args.notApplicableSectionIds?.has(sectionId)) return;
    const boxes = boxesBySection.get(sectionId) ?? [];
    const keep = boxes.some(
      (box) =>
        args.hasContent(box.content) ||
        isLockedValue(box.locked) ||
        attachedBoxes.has(box.id) ||
        args.draftBoxIds.has(box.id) ||
        userWork(box)
    );
    if (!keep) safe.add(sectionId);
  });
  return safe;
}

export interface SectionMetrics {
  total: number;
  complete: number;
  statusCounts: Record<string, number>;
  filteredCount: number;
}

/**
 * M9: one rule for whether a line item applies, used by its row and by every total. Only an explicit "no" (SQLite 0;
 * older rows false, '0' or 'false') marks it not applicable; a missing value takes the column's default, applicable.
 */
export function isApplicable(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0' || value === 'false');
}

/** The line items marked not applicable. */
function notApplicableIds(sections: readonly { id: string; is_applicable?: unknown }[]): Set<string> {
  return new Set(sections.filter((section) => !isApplicable(section.is_applicable)).map((section) => section.id));
}

/** Boxes, completed and percentage over the line items that apply; a line item marked N/A is left out. */
export function completionTotals(
  metricsBySection: Readonly<Record<string, SectionMetrics>>,
  sections: readonly { id: string; is_applicable?: unknown }[]
): { total: number; complete: number; percentage: number } {
  const notApplicable = notApplicableIds(sections);
  let total = 0;
  let complete = 0;
  Object.entries(metricsBySection).forEach(([sectionId, metrics]) => {
    if (notApplicable.has(sectionId)) return;
    total += metrics.total;
    complete += metrics.complete;
  });
  return { total, complete, percentage: total > 0 ? Math.round((complete / total) * 100) : 0 };
}

export type BoxStatusKey = 'not-commenced' | 'in-progress' | 'review' | 'complete';
export const BOX_STATUS_KEYS: readonly BoxStatusKey[] = ['not-commenced', 'in-progress', 'review', 'complete'];

/**
 * Boxes per status for the summary strip, over the same line items as `completionTotals` (N/A left out), so the four
 * counts add up to its total. A status the screen does not know is counted as not commenced, as the boxes show it.
 */
export function statusTotals(
  metricsBySection: Readonly<Record<string, SectionMetrics>>,
  sections: readonly { id: string; is_applicable?: unknown }[]
): Record<BoxStatusKey, number> {
  const notApplicable = notApplicableIds(sections);
  const totals: Record<BoxStatusKey, number> = { 'not-commenced': 0, 'in-progress': 0, review: 0, complete: 0 };
  Object.entries(metricsBySection).forEach(([sectionId, metrics]) => {
    if (notApplicable.has(sectionId)) return;
    Object.entries(metrics.statusCounts).forEach(([status, count]) => {
      const key = (BOX_STATUS_KEYS as readonly string[]).includes(status) ? (status as BoxStatusKey) : 'not-commenced';
      totals[key] += count || 0;
    });
  });
  return totals;
}

/** Whether two line items' counts are the same, so the screen is not redrawn for nothing. */
export function sameMetrics(a: SectionMetrics | undefined, b: SectionMetrics): boolean {
  if (!a) return false;
  if (a.total !== b.total || a.complete !== b.complete || a.filteredCount !== b.filteredCount) return false;
  const keys = new Set([...Object.keys(a.statusCounts), ...Object.keys(b.statusCounts)]);
  for (const key of keys) {
    if ((a.statusCounts[key] ?? 0) !== (b.statusCounts[key] ?? 0)) return false;
  }
  return true;
}

/** The neighbour a box swaps with on Move up or Move down, among the boxes the user sees. */
export function visibleNeighbour(visibleIds: readonly string[], id: string, direction: 'up' | 'down'): string | null {
  const index = visibleIds.indexOf(id);
  if (index < 0) return null;
  const target = direction === 'up' ? index - 1 : index + 1;
  return target >= 0 && target < visibleIds.length ? visibleIds[target] : null;
}

/** The full order with two items swapped (hidden items keep their places). */
export function swapInOrder<T extends { id: string }>(items: readonly T[], firstId: string, secondId: string): T[] {
  const first = items.findIndex((item) => item.id === firstId);
  const second = items.findIndex((item) => item.id === secondId);
  if (first < 0 || second < 0 || first === second) return [...items];
  const next = [...items];
  [next[first], next[second]] = [next[second], next[first]];
  return next;
}


/** The import message's note about locked boxes and line items that were left alone. */
export function lockedSkipNote(boxes: number, sections = 0): string {
  const parts: string[] = [];
  if (boxes > 0) parts.push(countOf(boxes, 'locked box', 'locked boxes'));
  if (sections > 0) parts.push(countOf(sections, 'locked line item'));
  return parts.length > 0 ? `${parts.join(' and ')} skipped.` : '';
}

export interface DeleteQuestion {
  title: string;
  description: string;
  confirm: string;
  cancel: string;
  destructive: true;
}

const FILES_STAY = 'Files stay in the Evidence Vault.';
const unsavedNote = (unsaved: boolean) => (unsaved ? ' Its unsaved text will be lost.' : '');

/** The question asked before each delete in Audit Execution (finding 5): what is removed, in plain words. */
export function deleteQuestion(
  what: 'box' | 'section' | 'sections' | 'execution' | 'attachment',
  options: { unsaved?: boolean; count?: number; kept?: number } = {}
): DeleteQuestion {
  const base = { confirm: 'Delete', cancel: 'Cancel', destructive: true as const };
  const unsaved = options.unsaved ?? false;
  switch (what) {
    case 'box':
      return {
        ...base,
        title: 'Delete this box?',
        description: `Its text and its links to evidence will be removed. ${FILES_STAY}${unsavedNote(unsaved)}`,
      };
    case 'section':
      return {
        ...base,
        title: 'Delete this line item?',
        description: `All its boxes, their text and its links to evidence will be removed. ${FILES_STAY}${unsaved ? ' Unsaved text in its boxes will be lost.' : ''}`,
      };
    case 'sections':
      return {
        ...base,
        title: `Delete ${lineItemCount(options.count ?? 0)}?`,
        // One line item reads like the single delete ("its boxes"); several read "their boxes" (T-140 step 3).
        description: `${(options.count ?? 0) === 1
          ? 'All its boxes, their text and its links to evidence will be removed.'
          : "All their boxes, the boxes' text and their links to evidence will be removed."} ${FILES_STAY}${unsaved ? ((options.count ?? 0) === 1 ? ' Unsaved text in its boxes will be lost.' : ' Unsaved text in their boxes will be lost.') : ''}${(options.kept ?? 0) > 0 ? ` ${keptLineItemsText(options.kept ?? 0)}` : ''}`,
      };
    case 'execution':
      return {
        ...base,
        title: 'Delete this execution?',
        description: `All its line items, boxes and links to evidence will be removed. ${FILES_STAY}${unsaved ? ' Unsaved text in its boxes will be lost.' : ''}`,
      };
    case 'attachment':
      return {
        ...base,
        title: 'Remove this attachment?',
        description: 'The link to this file will be removed. The file stays in the Evidence Vault.',
        confirm: 'Remove',
      };
  }
}

/**
 * The Vault files already attached at one place (the execution, a line item or a box), by file path, so the same
 * file cannot be attached there twice (finding 20).
 */
export function attachedPathsAt(
  attachments: readonly { file_path: string; section_id?: string | null; box_id?: string | null }[],
  level: 'program' | 'section' | 'box',
  id: string | null
): Set<string> {
  return new Set(
    attachments
      .filter((item) => {
        if (level === 'box') return item.box_id === id;
        if (level === 'section') return item.section_id === id && !item.box_id;
        return !item.section_id && !item.box_id;
      })
      .map((item) => item.file_path)
  );
}

/** What the attach dialog says when not every file could be attached; null when all were. */
export function attachProblemMessage(result: { attached: number; failed: number }): string | null {
  if (result.failed === 0) return null;
  return result.attached > 0
    ? `${fileCount(result.attached)} attached; ${result.failed} could not be attached. Try ${result.failed === 1 ? 'that one' : 'those'} again.`
    : result.failed === 1 ? 'The file could not be attached. Try again.' : 'The files could not be attached. Try again.';
}

/**
 * Which selected line items a delete removes: a locked line item, or one holding a locked box, is kept (finding 4).
 */
export function splitLockedSections(
  selectedIds: readonly string[],
  sections: readonly { id: string; locked?: unknown }[],
  boxes: readonly { section_id: string; locked?: unknown }[]
): { toDelete: string[]; locked: string[] } {
  const locked = new Set<string>([
    ...sections.filter((section) => selectedIds.includes(section.id) && isLockedValue(section.locked)).map((section) => section.id),
    ...boxes.filter((box) => selectedIds.includes(box.section_id) && isLockedValue(box.locked)).map((box) => box.section_id),
  ]);
  return {
    toDelete: selectedIds.filter((id) => !locked.has(id)),
    locked: selectedIds.filter((id) => locked.has(id)),
  };
}

/** A name typed into a dialog: trimmed; null when blank. */
export function cleanName(value: string): string | null {
  const name = value.trim();
  return name ? name : null;
}
