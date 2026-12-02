import { useEffect } from 'react';
import { useEngagementRecord } from '@/hooks/useEngagementRecord';

export type AcceptanceDecision = 'accept' | 'reject' | '';

/** Raised after the Acceptance / Continuation Checklist is saved, so other screens re-read the decision. */
export const ACCEPTANCE_DECISION_EVENT = 'vera:acceptance-decision-saved';

export const announceAcceptanceDecisionSaved = (engagementId: string) => {
  window.dispatchEvent(new CustomEvent(ACCEPTANCE_DECISION_EVENT, { detail: { engagementId } }));
};

export const normalizeAcceptanceDecision = (value?: string | null): AcceptanceDecision => {
  if (!value) return '';
  const text = value.toLowerCase();
  if (text.includes('reject') || text.includes('not accept')) return 'reject';
  if (text.includes('accept')) return 'accept';
  return '';
};

/** The saved Accept / Reject decision of the engagement's Acceptance / Continuation Checklist ('' when none is saved). */
export function useAcceptanceDecision(engagementId?: string | null): AcceptanceDecision {
  const record = useEngagementRecord<{ decision?: string }>(engagementId, 'acceptance_checklist');
  const { reload } = record;

  useEffect(() => {
    if (!engagementId) return undefined;
    const onSaved = (event: Event) => {
      const savedFor = (event as CustomEvent<{ engagementId?: string }>).detail?.engagementId;
      if (!savedFor || savedFor === engagementId) void reload();
    };
    window.addEventListener(ACCEPTANCE_DECISION_EVENT, onSaved);
    return () => window.removeEventListener(ACCEPTANCE_DECISION_EVENT, onSaved);
  }, [engagementId, reload]);

  return record.loaded ? normalizeAcceptanceDecision(record.value?.decision) : '';
}
