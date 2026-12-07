export type ReportTone = 'neutral' | 'info' | 'warning' | 'success';

export function reportStatusMeta(
  status: string | null | undefined,
  locked: boolean,
): { label: string; tone: ReportTone; locked: boolean } {
  if (locked || status === 'finalized' || status === 'locked') {
    return { label: 'Finalised', tone: 'neutral', locked: true };
  }
  switch (status) {
    case null:
    case undefined:
    case '':
      return { label: 'Not started', tone: 'neutral', locked: false };
    case 'draft':
      return { label: 'Draft', tone: 'neutral', locked: false };
    case 'in_progress':
      return { label: 'In progress', tone: 'info', locked: false };
    // 'review' is the stored value (electron/db-migrations.cjs).
    case 'review':
      return { label: 'Under review', tone: 'warning', locked: false };
    default:
      return { label: 'Unknown', tone: 'neutral', locked: false };
  }
}

export function caroChipLabel(status: string | null | undefined): string | null {
  switch (status) {
    case 'applicable':
      return 'CARO applies';
    case 'cfs_only_xxi':
      return 'CARO: clause (xxi) only';
    case 'not_applicable':
      return 'CARO does not apply';
    default:
      return null;
  }
}
