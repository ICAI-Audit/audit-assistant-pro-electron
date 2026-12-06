import { useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { normalizeTaxAuditComplianceTracker } from '@/lib/taxAuditComplianceTracker';

const db = getSQLiteClient();

/**
 * T-146: the UDIN typed in Tax Audit > Specified Date, Filing and UDIN Tracker, so Form 3CA / 3CB can start from it
 * instead of asking for it again. '' when there is none.
 */
export function useTaxAuditUdin(engagementId: string | null | undefined) {
  const [udin, setUdin] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!engagementId) {
      setUdin('');
      return;
    }
    (async () => {
      const { data, error } = await db
        .from('tax_audit_engagements')
        .select('setup_json')
        .eq('engagement_id', engagementId)
        .execute();
      if (cancelled || error) return;
      const row = ((data as { setup_json?: string | null }[] | null) || [])[0];
      let json: Record<string, unknown> = {};
      try {
        json = row?.setup_json ? JSON.parse(row.setup_json) : {};
      } catch {
        json = {};
      }
      const tracker = normalizeTaxAuditComplianceTracker(json.complianceTracker);
      setUdin(tracker.udin_number.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 18));
    })();
    return () => {
      cancelled = true;
    };
  }, [engagementId]);

  return udin;
}
