// T-143: "Edit details" of a Vault file (name, type, reference). Pure: no React, no bridge. The same rules are kept in
// the main process (electron/evidence-links.cjs fileDetailsError; sqlite-authorization.cjs evidenceWrite for the seal and
// reviewed evidence; engagement-locks.cjs for a closed assignment), so the screen only says them early.
import { isUsableFileName } from '@/lib/evidenceLinks';
import type { EvidencePlaceReason, EvidenceUse } from '@/components/evidence/evidenceLinksApi';

/** The Vault's own types, as its upload dialog lists them. */
export const VAULT_FILE_TYPES: readonly { value: string; label: string }[] = [
  { value: 'document', label: 'Document' },
  { value: 'screenshot', label: 'Screenshot' },
  { value: 'confirmation', label: 'Confirmation' },
  { value: 'analysis', label: 'Analysis' },
  { value: 'other', label: 'Other' },
];

/**
 * Fix round 1 (concern 4): only a file of one of the Vault's five types (or with none) changes type, among the five; a
 * type a module gave the file stays (the main process refuses it too).
 */
export function isVaultFileType(type: string | null | undefined): boolean {
  const own = (type ?? '').trim();
  return !own || VAULT_FILE_TYPES.some((t) => t.value === own);
}

/** "Bank letter.pdf" → { base: "Bank letter", ending: ".pdf" }. The ending is kept as it is; only the base is edited. */
export function splitFileName(name: string): { base: string; ending: string } {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { base: name.slice(0, dot), ending: name.slice(dot) } : { base: name, ending: '' };
}

/** The same words as the main process (electron/evidence-links.cjs MESSAGES). */
export const DETAILS_MESSAGES = {
  nameEmpty: 'Give the file a name.',
  nameUnusable: 'This name cannot be used. Leave out \\ / : * ? " < > | and do not end it with a dot or a space.',
  sealed: 'This file is approved or locked. A Manager, Partner or Admin must unlock it before its details can be changed.',
  reviewed: 'Only a Manager, Partner or Admin can change reviewed evidence.',
  failed: 'The details could not be saved. Try again.',
  // Fix round 1 (I-4, concern 4).
  lockedUseDetails: 'The details of this file cannot be changed now.',
  placeLockedPlain: 'This place takes no change now.',
  typeFixed: 'The type of this file was set where it was added, so it stays as it is.',
} as const;

/** "This box is locked." -> "this box is locked." (a reason after a place's name, as the main process words it). */
const lowerFirst = (value: string) => (/^[A-Z][a-z]/.test(value) ? value[0].toLowerCase() + value.slice(1) : value);

/** Why this person cannot edit this file's details now, in plain words; null when they can. */
export function editDetailsBlock(
  file: { locked?: unknown; approval_stage?: string | null },
  who: {
    managerOrAbove: boolean;
    closedMessage?: string | null;
    /** Fix round 1 (I-4): the file's uses and the reasons of the locked ones (the Vault's usage answer). */
    uses?: readonly EvidenceUse[];
    reasons?: Record<string, EvidencePlaceReason>;
  },
): string | null {
  if (who.closedMessage) return who.closedMessage;
  if (Boolean(Number(file.locked)) || file.locked === true || file.approval_stage === 'approved') return DETAILS_MESSAGES.sealed;
  if (file.approval_stage === 'reviewed' && !who.managerOrAbove) return DETAILS_MESSAGES.reviewed;
  // A file used in a locked or approved place keeps its details, as its delete is refused: each place with its reason.
  const locked = (who.uses ?? []).filter((use) => use.locked);
  if (locked.length > 0) {
    const lines = locked.map((use) => `${use.module} · ${use.label}: ${lowerFirst(who.reasons?.[`${use.kind}:${use.id}`]?.text || DETAILS_MESSAGES.placeLockedPlain)}`);
    return `${DETAILS_MESSAGES.lockedUseDetails} ${lines.join(' ')}`;
  }
  return null;
}

export interface DetailsForm {
  /** The name without its ending. */
  base: string;
  fileType: string;
  reference: string;
}

/** A problem with the typed name, or null. */
export function nameProblem(base: string, ending: string): string | null {
  if (!base.trim()) return DETAILS_MESSAGES.nameEmpty;
  return isUsableFileName(`${base.trim()}${ending}`) ? null : DETAILS_MESSAGES.nameUnusable;
}

/** Only what changed, ready for updateFile; null when nothing did. The name keeps its ending. */
export function detailsChanges(
  file: { name: string; file_type: string | null; workpaper_ref: string | null },
  form: DetailsForm,
): { name?: string; file_type?: string; workpaper_ref?: string | null } | null {
  const { ending } = splitFileName(file.name);
  const out: { name?: string; file_type?: string; workpaper_ref?: string | null } = {};
  const name = `${form.base.trim()}${ending}`;
  if (name !== file.name) out.name = name;
  if (form.fileType && form.fileType !== (file.file_type ?? '')) out.file_type = form.fileType;
  const reference = form.reference.trim();
  if (reference !== (file.workpaper_ref ?? '').trim()) out.workpaper_ref = reference || null;
  return Object.keys(out).length > 0 ? out : null;
}

const PLAIN_REFUSALS = [
  /Give the file a name\./,
  /This name cannot be used\.[^\n]*?space\./,
  /The name must keep its ending[^\n]*?before\./,
  /A file in the Evidence Vault is never replaced\.[^\n]*?file\./,
  /This assignment is closed\.[^\n]*?changed\./,
  /Only a Manager, Partner or Admin can change reviewed evidence\./,
  // Fix round 1 (I-4, concern 4).
  /The details of this file cannot be changed now\.[^\n]*/,
  /The type of this file was set where it was added, so it stays as it is\./,
  /Choose one of the Evidence Vault types:[^\n]*?Other\./,
];

/** A refused save in plain words: the main process's own sentence when it is one of these, never raw database text. */
export function detailsFailureText(error: unknown): string {
  const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message
    : String(error ?? '');
  if (/approved or locked/i.test(message)) return DETAILS_MESSAGES.sealed;
  for (const pattern of PLAIN_REFUSALS) {
    const found = pattern.exec(message);
    if (found) return found[0];
  }
  if (/protected or inaccessible|permission|Authentication required/i.test(message)) return 'You cannot change this file.';
  return DETAILS_MESSAGES.failed;
}
