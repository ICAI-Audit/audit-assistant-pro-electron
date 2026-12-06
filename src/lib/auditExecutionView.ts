/**
 * Audit Execution: the small pieces of on-screen text and figures for the page frame, the line-item rows and the
 * Attach evidence dialog title. Pure, so they are tested without a window.
 */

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

/** The dialog's title names where the files go: 'Attach evidence to "Procedure"'. */
export function attachDialogTitle(targetName: string | null | undefined): string {
  const name = String(targetName ?? '').trim();
  return name ? `Attach evidence to “${name}”` : 'Attach evidence';
}
