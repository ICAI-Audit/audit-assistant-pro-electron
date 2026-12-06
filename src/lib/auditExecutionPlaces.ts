// T-143 (lane A): the address of one place on the Audit Execution screen (an execution, a line item or a box), as the
// Evidence Vault's "Used in", Global Search and Review Notes open it. The service writes the same address
// (electron/evidence-links.cjs, executionRoute); scripts/test-evidence-links.cjs keeps the two equal.

import type { EvidenceLinkFailure, EvidenceListAnswer } from '@/components/evidence/evidenceLinksApi';
import type { SharedLinksList } from '@/components/evidence/useEvidenceLinks';

export interface ExecutionPlace {
  programId: string;
  /** The line item; for a box, the line item that holds it. */
  sectionId?: string | null;
  boxId?: string | null;
}

/** "/audit-execution?program=P", with "&section=S" for a line item and "&section=S&box=B" for a box. */
export function executionRoute({ programId, sectionId, boxId }: ExecutionPlace): string {
  const params = new URLSearchParams({ program: programId });
  if (sectionId) params.set('section', sectionId);
  if (sectionId && boxId) params.set('box', boxId);
  return `/audit-execution?${params.toString()}`;
}

/** The line item and box a link asks the screen to show, or null when it names none. `search` is `location.search`. */
export function placeFromSearch(search: string): { sectionId: string; boxId: string | null } | null {
  const params = new URLSearchParams(search);
  const sectionId = params.get('section')?.trim() ?? '';
  if (!sectionId) return null;
  const boxId = params.get('box')?.trim() || null;
  return { sectionId, boxId };
}

/** A box's comment is a review note titled "Box: <box id>" (Audit Execution's comment dialog). */
const BOX_NOTE_TITLE = /^Box: (\S+)$/;

/** The box a review note was raised from, or null for any other note. */
export function boxIdOfNoteTitle(title: string | null | undefined): string | null {
  return BOX_NOTE_TITLE.exec(String(title ?? ''))?.[1] ?? null;
}

/**
 * T-143 closing wave (D-5): a box's or a line item's name for labels, never its id. Its own name (already as the screen
 * shows it), or with none its place among its siblings: "Box 3", "Line item 2". The service names them the same way
 * (electron/evidence-links.cjs lineItemName, boxName).
 */
export function placeName(own: unknown, word: 'Box' | 'Line item', position: number): string {
  const name = String(own ?? '').trim();
  return name || `${word} ${position}`;
}

/** Each row's 1-based place among the rows with the same `parent`, by "order" and then id (as the service counts). */
export function positionsByParent(rows: readonly Record<string, unknown>[], parent: string): Map<string, number> {
  const out = new Map<string, number>();
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) groups.set(String(row[parent]), [...(groups.get(String(row[parent])) ?? []), row]);
  for (const list of groups.values()) {
    list.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
    list.forEach((row, index) => out.set(String(row.id), index + 1));
  }
  return out;
}

/**
 * How a review note is named on screen and in what it logs: a box's comment as "Comment on <line item> › <box>", or,
 * when that box could not be read, "Comment on a box"; any other note by its title. Never "Box: <id>".
 */
export function noteDisplayTitle(note: { title?: string | null; box_label?: string | null }): string {
  if (note.box_label) return `Comment on ${note.box_label}`;
  if (boxIdOfNoteTitle(note.title)) return 'Comment on a box';
  return String(note.title ?? '');
}

/** T-143 closing wave (D-6): a review note's status in plain words; a resolved note is "Cleared", as its tab says. */
export function noteStatusLabel(status: string | null | undefined): string {
  if (status === 'resolved' || status === 'cleared') return 'Cleared';
  if (status === 'responded') return 'Responded';
  if (status === 'open') return 'Open';
  return status ? status.charAt(0).toUpperCase() + status.slice(1) : '';
}

/** A review note's priority in plain words: "High priority". */
export function notePriorityLabel(priority: string | null | undefined): string {
  const value = String(priority ?? '').trim().toLowerCase();
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)} priority` : '';
}

/**
 * Where a note raised from a box opens: that box in its execution, by the same route as "Used in". Null for any other
 * note, or when the box or its line item's execution is not among the rows read.
 */
export function boxNoteRoute(
  title: string | null | undefined,
  boxes: readonly { id: unknown; section_id: unknown }[],
  sections: readonly { id: unknown; audit_program_id?: unknown }[]
): string | null {
  const boxId = boxIdOfNoteTitle(title);
  const box = boxId ? boxes.find((row) => String(row.id) === boxId) : undefined;
  const section = box ? sections.find((row) => String(row.id) === String(box.section_id)) : undefined;
  if (!boxId || !box || !section?.audit_program_id) return null;
  return executionRoute({ programId: String(section.audit_program_id), sectionId: String(section.id), boxId });
}

/**
 * T-143 follow-up: the line items and boxes that hold any link, from the service's lists of one execution
 * (listExecution, keyed "<kind>:<id>"). A link whose Vault file is gone counts too, so the template sync never removes
 * a line item holding one. Throws when a place could not be read: the sync then removes nothing.
 */
export function linkedPlacesOf(
  lists: Record<string, { links?: readonly unknown[] } | { ok: false; message?: string }>
): { section_id: string | null; box_id: string | null }[] {
  const out: { section_id: string | null; box_id: string | null }[] = [];
  for (const [key, entry] of Object.entries(lists)) {
    if ('ok' in entry && entry.ok === false) throw new Error(entry.message || 'The files could not be read.');
    const links = (entry as { links?: readonly unknown[] }).links ?? [];
    if (links.length === 0) continue;
    const at = key.indexOf(':');
    const kind = key.slice(0, at);
    const id = key.slice(at + 1);
    if (kind === 'ae-section') out.push({ section_id: id, box_id: null });
    else if (kind === 'ae-box') out.push({ section_id: null, box_id: id });
  }
  return out;
}

/** The selector of the element that holds one line item or one box (data attributes set by the screen). */
export const sectionSlotSelector = (sectionId: string) => `[data-section-slot="${cssId(sectionId)}"]`;
export const boxSlotSelector = (boxId: string) => `[data-box-slot="${cssId(boxId)}"]`;

/** Ids are hex today; anything else is escaped so it can never break the selector. */
function cssId(id: string): string {
  return String(id).replace(/["\\]/g, '\\$&');
}

/** The whole execution's lists, from one service call (T-143 follow-up); null lists while the first answer is awaited. */
export interface ExecutionLists {
  lists: Record<string, EvidenceListAnswer | EvidenceLinkFailure> | null;
  /** The call itself failed (plain words). */
  error: string | null;
}

/** One place's list out of the execution's answer, with the kit's lock words. A place added since reads as empty. */
export function placeListOf(state: ExecutionLists, key: string): Omit<SharedLinksList, 'refresh' | 'refreshing'> {
  if (state.error) return { links: [], loading: false, error: state.error, lockedMessage: null };
  if (!state.lists) return { links: [], loading: true, error: null, lockedMessage: null };
  const entry = state.lists[key];
  if (!entry) return { links: [], loading: false, error: null, lockedMessage: null };
  if ('ok' in entry && entry.ok === false) return { links: [], loading: false, error: entry.message, lockedMessage: null };
  const list = entry as EvidenceListAnswer;
  return {
    links: Array.isArray(list.links) ? list.links : [],
    loading: false,
    error: null,
    lockedMessage: list.locked ? (list.lockedMessage || 'This is locked.') : null,
  };
}
