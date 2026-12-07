import { Lock } from 'lucide-react';
import { Chip } from '@/components/vera/layout';
import { caroChipLabel, reportStatusMeta } from '@/lib/auditReportStatus';

/** The report status as a small pill, in the same tones Audit Execution uses. */
export function StatusChip({ status, locked }: { status: string | null | undefined; locked: boolean }) {
  const meta = reportStatusMeta(status, locked);
  return (
    <Chip tone={meta.tone}>
      {meta.locked && <Lock className="h-3 w-3" aria-hidden="true" />}
      {meta.label}
    </Chip>
  );
}

/** Whether CARO applies, as a small pill. Nothing is shown while the answer is still pending. */
export function CaroChip({ status }: { status: string | null | undefined }) {
  const label = caroChipLabel(status);
  if (!label) return null;
  return <Chip tone={status === 'not_applicable' ? 'neutral' : 'info'}>{label}</Chip>;
}
