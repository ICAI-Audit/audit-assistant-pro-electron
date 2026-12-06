// T-141: the wording and rules every module uses when it links Evidence Vault files to a place
// (a box, a clause, a risk, ...). Pure: no React, no bridge. The screen pieces are in src/components/evidence/.
import { evidenceFileKind, evidenceTypeLabel } from '@/lib/evidenceSource';

// ---------------------------------------------------------------------------------------------------------------
// Sizes

const KB = 1024;
const MB = 1024 * 1024;

/** One rule everywhere: bytes below 1 KB, KB below 1 MB, MB from 1 MB, one decimal. An unknown size gives ''. */
export function evidenceFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < KB) return `${Math.round(bytes)} ${Math.round(bytes) === 1 ? 'byte' : 'bytes'}`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------------------------------------------
// Upload limits: one rule for every upload into the Evidence Vault (useEvidenceFiles.uploadFile applies it, so the
// picker, drag-and-drop and every module are held to it).

export const MAX_UPLOAD_BYTES = 50 * MB;

/**
 * The file types that may go into the Evidence Vault. The Vault's own list (PDF, Word, Excel, PNG, JPG), widened in
 * T-141 step 1 for what modules send through the same upload: the other images PDF Tools reads and saves (GIF, BMP,
 * TIFF, WebP), and the common working-paper exports CSV, text and PowerPoint (Tax Audit and CARO took any type).
 * Coordinator's ruling (fix round 1): e-mail (.msg, .eml), zip and macro workbooks (.xlsm) are evidence too; they are
 * never opened, only downloaded. The main process holds the same list (electron/evidence-links.cjs UPLOAD_EXTENSIONS;
 * a test keeps them equal).
 */
export const ALLOWED_UPLOAD_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg',
  '.gif', '.bmp', '.tif', '.tiff', '.webp', '.csv', '.txt', '.ppt', '.pptx',
  '.msg', '.eml', '.zip', '.xlsm',
] as const;

/** For the `accept` attribute of a file input. */
export const UPLOAD_ACCEPT = ALLOWED_UPLOAD_EXTENSIONS.join(',');

/** The same list in plain words, for hints under an upload button. */
export const UPLOAD_LIMITS_TEXT = 'PDF, Word, Excel, PowerPoint, CSV, text, image, e-mail or zip files, up to 50 MB each.';

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

/** What the user is told when a file name cannot be stored (the Vault's path rule would refuse it). */
export const FILE_NAME_MESSAGE = 'This file name cannot be used. Rename the file and try again.';

/** Longest name kept: the stored name also carries a time stamp, and Windows allows 255 characters per name. */
export const MAX_FILE_NAME_LENGTH = 200;

/**
 * True when the name can be stored as the last part of a Vault path. The same rule as the main process
 * (electron/sqlite-authorization.cjs evidencePathError): no slash or backslash, none of : * ? " < > |, no control
 * character, not ending in a dot or a space, not "." or "..".
 */
export function isUsableFileName(name: string): boolean {
  if (!name || name === '.' || name === '..' || name.length > MAX_FILE_NAME_LENGTH) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\\/:*?"<>|\x00-\x1f]/.test(name)) return false;
  return !/[. ]$/.test(name);
}

/**
 * Whether a file may be uploaded: null when it may, else a plain message naming the file. Used for the file
 * picker and for drag-and-drop alike (a drop is not filtered by the picker's `accept`), and by uploadFile itself.
 */
export function checkUpload(file: { name: string; size: number }): string | null {
  const name = file.name.trim() || 'This file';
  if (!(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(extensionOf(file.name.trim()))) {
    return `${name} cannot be added. Only PDF, Word, Excel, PowerPoint, CSV, text, image, e-mail and zip files can be added.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) return `${name} is larger than 50 MB and cannot be added.`;
  if (file.size <= 0) return `${name} is empty and cannot be added.`;
  if (!isUsableFileName(file.name)) return `${name}: ${FILE_NAME_MESSAGE}`;
  return null;
}

/** The plain message for a failed upload; never a disk path or the main process's technical wording. */
export function uploadFailureText(error: unknown): string {
  // The query client answers with a plain { message } object as well as an Error.
  const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message
    : String(error ?? '');
  if (/unsafe segment|relative forward-slash path|own engagement folder|already registered/i.test(message)) return FILE_NAME_MESSAGE;
  // The main process's own plain refusals (size, type, a closed assignment: fix round 6) are shown as they are.
  const plain = /This file is larger than 50 MB and cannot be added\.|This type of file cannot be added to the Evidence Vault\.|This assignment is closed\.[^\n]*?changed\./.exec(message);
  if (plain) return plain[0];
  if (/Authentication required|outside the authenticated user|Only the evidence uploader|permission/i.test(message)) {
    return 'You do not have permission to add files to this assignment.';
  }
  return 'The file could not be uploaded. Try again.';
}

/**
 * The Vault rows a screen may show: only those read for the assignment on screen now (`loadedFor` is the assignment
 * the list was read for), and of those only the rows of that assignment. Anything else gives [] (review I-3).
 */
export function filesOfAssignment<F extends { engagement_id: string | null }>(
  files: readonly F[],
  loadedFor: string | null,
  current: string | null | undefined,
): F[] {
  if (!current || loadedFor !== current) return [];
  return files.filter((file) => file.engagement_id === current);
}

// ---------------------------------------------------------------------------------------------------------------
// The Evidence Vault's "Used in" column

export type VaultUsedIn<U> =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  /** The exact places from the service. */
  | { kind: 'uses'; uses: U[] }
  /**
   * Used nowhere. (Fix round 6, user test J6: no longer the screen its type is uploaded on; every module now links
   * its files, so a replaced file used nowhere said "Appointment & Engagement" and misled. The Type column still
   * links to that screen.)
   */
  | { kind: 'none' };

/** What the "Used in" cell shows for one file. Loading and failure are never shown as "Not used". */
export function vaultUsedIn<U>(
  usage: { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; uses: Record<string, U[]> },
  file: { id: string; file_type: string | null },
): VaultUsedIn<U> {
  if (usage.status === 'loading') return { kind: 'loading' };
  if (usage.status === 'failed') return { kind: 'failed', message: usage.message };
  const uses = usage.uses[file.id];
  if (uses && uses.length > 0) return { kind: 'uses', uses };
  return { kind: 'none' };
}

// ---------------------------------------------------------------------------------------------------------------
// Deleting a Vault file

/** "This file is used in 2 places. Delete it from the Evidence Vault." */
export const usedElsewhereText = (places: number) =>
  `This file is used in ${places === 1 ? '1 place' : `${places} places`}. Delete it from the Evidence Vault.`;

/** The roles that may delete a Vault file (main process: isManagerOrAbove, electron/sqlite-authorization.cjs). */
const DELETING_ROLES = new Set(['admin', 'partner', 'manager']);

/**
 * Whether the Delete button is shown for a Vault file: Manager and above, and not for a locked or approved file
 * (the main process refuses both anyway; the button is not offered where it can only be refused).
 */
export function canDeleteVaultFile(
  role: string | null | undefined,
  file: { locked?: boolean | number | null; approval_stage?: string | null },
): boolean {
  if (!role || !DELETING_ROLES.has(role)) return false;
  return !file.locked && file.approval_stage !== 'approved';
}

// ---------------------------------------------------------------------------------------------------------------
// Counting words

/** "1 file", "2 files". */
export const fileCountText = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

const withStop = (text: string) => {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

// ---------------------------------------------------------------------------------------------------------------
// Result of an "add"

export interface AddResultCounts {
  added: readonly string[];
  already: readonly string[];
  refused: readonly { fileId: string; message: string }[];
}

/**
 * One line for the result of attaching files: "2 files attached.", "1 file attached. 1 was already attached.",
 * "1 file could not be attached: ‹message›". Messages that repeat are given once.
 */
export function addResultSummary(result: AddResultCounts): string {
  const added = result.added.length;
  const already = result.already.length;
  const refused = result.refused.length;
  const parts: string[] = [];

  if (added > 0) parts.push(`${fileCountText(added)} attached.`);
  if (already > 0) {
    if (added > 0) parts.push(`${already} ${already === 1 ? 'was' : 'were'} already attached.`);
    else parts.push(`${fileCountText(already)} ${already === 1 ? 'was' : 'were'} already attached.`);
  }
  if (refused > 0) {
    const messages = [...new Set(result.refused.map((r) => (r.message ?? '').trim()).filter(Boolean).map(withStop))];
    const head = `${fileCountText(refused)} could not be attached`;
    parts.push(messages.length > 0 ? `${head}: ${messages.join(' ')}` : `${head}.`);
  }
  return parts.length > 0 ? parts.join(' ') : 'No files were attached.';
}

/** True when nothing was refused: the attach dialog may close. */
export const addFullySucceeded = (result: AddResultCounts) => result.refused.length === 0;

/**
 * T-143 closing wave (D-3): what "Remove from here" says, before and after. A file no longer in the Evidence Vault does
 * not "stay" there: only its mention here goes.
 */
export function removeQuestionText(link: { name: string; missing?: boolean } | null): string {
  if (!link) return 'The file stays in the Evidence Vault.';
  return link.missing ? `${link.name} is no longer in the Evidence Vault. Only its mention here is removed.` : `${link.name} stays in the Evidence Vault.`;
}

export function removedText(missing: boolean): string {
  return missing ? 'Removed from here.' : 'Removed from here. The file stays in the Evidence Vault.';
}

// ---------------------------------------------------------------------------------------------------------------
// Where a file is used

export interface EvidenceUseLike {
  module: string;
  label: string;
}

/** "Audit Execution · Trade receivables · Test of details". */
export function placeText(use: EvidenceUseLike): string {
  const label = use.label.trim();
  return label ? `${use.module} · ${label}` : use.module;
}

/**
 * How many files are used in a module, from `usage`'s answer (uses by file id), by the module name the service gives
 * its places ("Appointment & Engagement"). Counted by links, never by file type (fix round 8: the Dashboard).
 */
export function filesUsedInModule(uses: Readonly<Record<string, readonly { module: string }[]>>, module: string): number {
  return Object.values(uses).filter((list) => list.some((use) => use.module === module)).length;
}

/** "This file is used in 3 places: A; B; C." ('' when it is used nowhere). */
export function usedInText(uses: readonly EvidenceUseLike[]): string {
  if (uses.length === 0) return '';
  const count = uses.length === 1 ? '1 place' : `${uses.length} places`;
  return `This file is used in ${count}: ${uses.map(placeText).join('; ')}.`;
}

/** The delete question for a file in use, in one line: "It is used in: A; B. It will be removed from these places." */
export function deleteInUseText(uses: readonly EvidenceUseLike[]): string {
  if (uses.length === 0) return '';
  return `It is used in: ${uses.map(placeText).join('; ')}. It will be removed from ${uses.length === 1 ? 'this place' : 'these places'}.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Pick list of the attach dialog

export interface PickableFile {
  id: string;
  name: string;
  file_type: string | null;
  mime_type: string | null;
  file_size: number | null;
}

export interface PickRow<F extends PickableFile = PickableFile> {
  file: F;
  /** "PDF", "Word", ... */
  kind: string;
  size: string;
  attached: boolean;
}

const byName = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });

/**
 * The rows of the pick list: every word of the search must appear in the name, the kind ("PDF") or the
 * Vault type ("Confirmation"), in any order, ignoring case. Sorted by name; files already attached here go last.
 */
export function pickListRows<F extends PickableFile>(
  files: readonly F[],
  attachedIds: ReadonlySet<string>,
  query: string,
): PickRow<F>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows: PickRow<F>[] = [];
  for (const file of files) {
    const kind = evidenceFileKind(file.name, file.mime_type);
    if (words.length > 0) {
      const haystack = `${file.name} ${kind} ${evidenceTypeLabel(file.file_type ?? '')}`.toLowerCase();
      if (!words.every((w) => haystack.includes(w))) continue;
    }
    rows.push({ file, kind, size: evidenceFileSize(file.file_size), attached: attachedIds.has(file.id) });
  }
  return rows.sort((a, b) => {
    if (a.attached !== b.attached) return a.attached ? 1 : -1;
    return byName.compare(a.file.name, b.file.name) || a.file.id.localeCompare(b.file.id);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Opening a file

export type OpenFailure = 'missing' | 'refused' | 'failed' | 'unavailable';

export const OPEN_MESSAGES: Record<OpenFailure, string> = {
  missing: 'This file is no longer in the Evidence Vault.',
  refused: 'You do not have permission to open this file.',
  failed: 'This file could not be opened. Please try again.',
  unavailable: 'Files can only be opened in the VERA desktop application.',
};

/** Refusals from the main process (electron/main.cjs resolveEvidenceFile and the sign-in check). */
const REFUSALS = [/outside the authenticated user/i, /Only registered evidence files/i, /Authentication required/i];

/**
 * What went wrong when the Vault's download channel refused a file, from its error text. Mirrors the checks of
 * src/components/pdf-tools/vaultBytes.ts. A system error may name a local path, so it is never shown.
 */
export function classifyOpenError(error: unknown): OpenFailure {
  const message = (error instanceof Error ? error.message : String(error ?? '')).trim();
  if (/^File not found$/i.test(message)) return 'missing';
  if (REFUSALS.some((pattern) => pattern.test(message))) return 'refused';
  return 'failed';
}
