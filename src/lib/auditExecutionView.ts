/**
 * Audit Execution: the small pieces of on-screen text and figures for the page frame, the line-item rows and the
 * Attach evidence dialog. Pure, so they are tested without a window.
 */

import { fileCount } from './auditExecutionWording';

/** Whole per cent of boxes done; 0 when there are no boxes. */
export function percentDone(complete: number, total: number): number {
  return total > 0 ? Math.round((Math.min(complete, total) / total) * 100) : 0;
}

export type RowProgress =
  | { kind: 'not-applicable' }
  | { kind: 'done' }
  | { kind: 'count'; text: string; percent: number };

/**
 * What a line-item row shows on its right: "Not applicable" (no count), "Done" when every box is complete, otherwise
 * a small bar with "2 of 5". Null while the line item's counts are not known yet.
 */
export function rowProgress(
  metrics: { complete: number; total: number } | undefined,
  applicable: boolean
): RowProgress | null {
  if (!applicable) return { kind: 'not-applicable' };
  if (!metrics) return null;
  if (metrics.total > 0 && metrics.complete >= metrics.total) return { kind: 'done' };
  return { kind: 'count', text: `${metrics.complete} of ${metrics.total}`, percent: percentDone(metrics.complete, metrics.total) };
}

/** "512 B", "44 KB", "225.4 KB", "1.1 MB": one decimal, a trailing ".0" left out. */
export function fileSizeText(bytes: number | null | undefined): string {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${Math.round(size)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = size / 1024;
  let unit = 0;
  // Move up a unit when the rounded figure would read 1024 or more ("1024.0 KB" reads as "1 MB").
  while (Math.round(value * 10) / 10 >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return `${text} ${units[unit]}`;
}

/**
 * The file kinds the file pickers suggest (the dialog and the box's "Upload a file"). A suggestion only: "All files"
 * and a drop still bring any file, as everywhere else in the app (review I-1).
 */
export const EVIDENCE_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'png', 'jpg', 'jpeg'] as const;
export const EVIDENCE_ACCEPT = EVIDENCE_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const extensionOf = (name: string) => {
  // A short ending that starts with a letter, so "Ageing 31.03.2026" has none.
  const match = /\.([a-z][a-z0-9]{0,4})$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
};

/**
 * A plain type chip for a Vault file: "PDF", "Word", "Excel", "Picture", else its extension in capitals. Takes the
 * first of the names given that has an extension (a Vault file's display name may have none; its path does).
 */
export function fileTypeLabel(...names: (string | null | undefined)[]): string {
  const ext = names.map((name) => extensionOf(String(name ?? ''))).find(Boolean) ?? '';
  if (ext === 'pdf') return 'PDF';
  if (ext === 'doc' || ext === 'docx') return 'Word';
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return 'Excel';
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(ext)) return 'Picture';
  return ext ? ext.toUpperCase() : 'File';
}

/** The dialog's title names where the files go: 'Attach evidence to "Procedure"'. */
export function attachDialogTitle(targetName: string | null | undefined): string {
  const name = String(targetName ?? '').trim();
  return name ? `Attach evidence to “${name}”` : 'Attach evidence';
}

/** The primary button says what it will do: "Attach", "Attach 1 file", "Attach 3 files". */
export function attachButtonText(count: number): string {
  return count > 0 ? `Attach ${fileCount(count)}` : 'Attach';
}
