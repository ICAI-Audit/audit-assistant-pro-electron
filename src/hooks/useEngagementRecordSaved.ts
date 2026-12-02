import { useEffect } from 'react';
import { ENGAGEMENT_RECORD_SAVED_EVENT, useEngagementRecord, type EngagementRecordType } from '@/hooks/useEngagementRecord';

/** True once the engagement has a saved record of this type; follows saves made elsewhere on the screen. */
export function useEngagementRecordSaved(engagementId: string | null | undefined, recordType: EngagementRecordType): boolean {
  const record = useEngagementRecord<unknown>(engagementId, recordType);
  const { reload } = record;

  useEffect(() => {
    if (!engagementId) return undefined;
    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ engagementId?: string; recordType?: string }>).detail;
      if (detail?.engagementId === engagementId && detail?.recordType === recordType) void reload();
    };
    window.addEventListener(ENGAGEMENT_RECORD_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(ENGAGEMENT_RECORD_SAVED_EVENT, onSaved);
  }, [engagementId, recordType, reload]);

  return record.loaded && record.value !== null && record.value !== undefined;
}
