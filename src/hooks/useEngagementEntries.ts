import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseJsonValue } from '@/integrations/sqlite/values';
import { saveEngagementRecord } from '@/hooks/useEngagementRecord';
import { useAuth } from '@/contexts/AuthContext';

export type EngagementEntryType = 'misstatement' | 'completion_item';

interface StoredRow {
  id: string;
  record_key: string;
  content_json: unknown;
  updated_by: string | null;
  updated_at: string | null;
}

export interface EngagementEntry<T> {
  /** T-141: the row's id, the stable place Evidence Vault files are linked to (its upsert keeps it). */
  id: string;
  key: string;
  value: T;
  /** Set by the main process from the signed-in session. */
  updatedBy: string | null;
  updatedAt: string | null;
}

/**
 * Many records of one kind for one engagement (engagement_records, one row each). Mount it under a key of the
 * engagement, so that nothing loaded for one engagement is ever shown or saved under another.
 */
export function useEngagementEntries<T>(engagementId: string, recordType: EngagementEntryType) {
  const [entries, setEntries] = useState<EngagementEntry<T>[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { user, profile } = useAuth();

  const log = async (action: string, details: string) => {
    if (!user) return;
    await getSQLiteClient().from('activity_logs').insert({
      user_id: user.id,
      user_name: profile?.full_name || user.email,
      action,
      entity: recordType === 'misstatement' ? 'Misstatement' : 'Completion Checklist',
      engagement_id: engagementId,
      details,
    }).execute();
  };

  const load = useCallback(async () => {
    const { data, error } = await getSQLiteClient()
      .from('engagement_records')
      .select('*')
      .eq('engagement_id', engagementId)
      .eq('record_type', recordType)
      .order('created_at', { ascending: true })
      .execute();
    setFailed(Boolean(error));
    if (error) toast.error(error.message || 'Could not load the saved records');
    else {
      setEntries(((data || []) as unknown as StoredRow[]).map((row) => ({
        id: String(row.id),
        key: row.record_key,
        value: parseJsonValue<T>(row.content_json, {} as T),
        updatedBy: row.updated_by,
        updatedAt: row.updated_at,
      })));
    }
    setLoading(false);
  }, [engagementId, recordType]);

  useEffect(() => { void load(); }, [load]);

  /** Returns false, after saying why, when the save is refused. */
  const save = async (key: string, value: T, summary: string) => {
    const { error } = await saveEngagementRecord({ engagementId, recordType, recordKey: key }, value);
    if (error) toast.error(error.message);
    else {
      await log('Saved', summary);
      await load();
    }
    return !error;
  };

  const remove = async (key: string, summary: string) => {
    const { error } = await getSQLiteClient()
      .from('engagement_records')
      .delete()
      .eq('engagement_id', engagementId)
      .eq('record_type', recordType)
      .eq('record_key', key)
      .execute();
    if (error) toast.error(error.message || 'Could not delete');
    else {
      await log('Deleted', summary);
      await load();
    }
    return !error;
  };

  return { entries, loading, failed, save, remove };
}
