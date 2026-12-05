import type { BoxStatus } from '@/types/auditExecution';

/**
 * T-140 step 3: a box status's words and colours, from the theme's tokens (no fixed colours), sentence case. Shared by
 * the box (its status pill) and the page's summary strip, so both read the same.
 */
export const BOX_STATUS_META: Record<BoxStatus, { label: string; triggerClass: string; dotClass: string }> = {
  'not-commenced': {
    label: 'Not commenced',
    triggerClass: 'border-border bg-neutral-soft text-neutral-ink',
    dotClass: 'bg-muted-foreground',
  },
  'in-progress': {
    label: 'In progress',
    triggerClass: 'border-warning/30 bg-warning-soft text-warning-ink',
    dotClass: 'bg-warning',
  },
  review: {
    label: 'Under review',
    triggerClass: 'border-info/25 bg-info-soft text-info-ink',
    dotClass: 'bg-info',
  },
  complete: {
    label: 'Complete',
    triggerClass: 'border-success/25 bg-success-soft text-success-ink',
    dotClass: 'bg-success',
  },
};
