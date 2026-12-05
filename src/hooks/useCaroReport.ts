import { useCallback, useEffect, useRef, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { caroResponseFromRow, caroResponseIds, caroRowForSave, type CaroResponse } from '@/lib/caroReport';

const db = getSQLiteClient();

/** T-132: the CARO answers of one engagement, saved by themselves shortly after each change. */
export function useCaroReport(engagementId: string) {
  const { user } = useAuth();
  const userId = user?.id;
  const [responses, setResponses] = useState<Record<string, CaroResponse>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  /** T-141: clause_id → the id of its saved row, the place its working papers are linked to. */
  const [responseIds, setResponseIds] = useState<Record<string, string>>({});
  const idsRef = useRef<Record<string, string>>({});
  const shownEngagement = useRef(engagementId);
  shownEngagement.current = engagementId;
  // Only ids of the engagement on screen: a save of the one just left may still answer after a switch.
  const rememberIds = useCallback((ids: Record<string, string>, ofEngagement: string) => {
    if (ofEngagement !== shownEngagement.current || !Object.keys(ids).length) return;
    idsRef.current = { ...idsRef.current, ...ids };
    setResponseIds(idsRef.current);
  }, []);
  const pending = useRef(new Map<string, CaroResponse>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!pending.current.size || !userId) return;
    const batch = [...pending.current];
    pending.current.clear();
    const { data, error } = await db.from('caro_clause_responses').upsert(
      batch.map(([rowId, r]) => ({ engagement_id: engagementId, clause_id: rowId, created_by: userId, ...caroRowForSave(r) })),
      { onConflict: 'engagement_id,clause_id' },
    ).execute();
    if (!error) rememberIds(caroResponseIds(Array.isArray(data) ? data : [data]), engagementId);
    if (error) {
      // Kept for the next attempt, unless the row was changed again meanwhile.
      batch.forEach(([id, r]) => { if (!pending.current.has(id)) pending.current.set(id, r); });
      setSaveState('error');
      console.error('CARO answers could not be saved', error);
    } else if (!pending.current.size) setSaveState('saved');
  }, [engagementId, userId, rememberIds]);

  useEffect(() => {
    let cancelled = false;
    const queue = pending.current;
    setLoading(true);
    setLoadError('');
    idsRef.current = {};
    setResponseIds({});
    void (async () => {
      const { data, error } = await db.from('caro_clause_responses').select('*').eq('engagement_id', engagementId).execute();
      if (cancelled) return;
      if (error) setLoadError(error.message || 'The CARO answers could not be read.');
      else {
        const rows = (data || []) as ({ id: string; clause_id: string } & Parameters<typeof caroResponseFromRow>[0])[];
        setResponses(Object.fromEntries(rows.map((row) => [row.clause_id, caroResponseFromRow(row)])));
        rememberIds(caroResponseIds(rows), engagementId);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; void flush(); queue.clear(); };
  }, [engagementId, flush, rememberIds]);

  /**
   * The saved row of one clause, made now if it has none, so files can be linked before it is answered. A row saved
   * meanwhile (another window) is read, never changed; a new one is saved the way an answer is (the same upsert,
   * with only its keys, so nothing typed is touched). Returns its id, or null when it could not be saved.
   */
  const ensureResponseId = useCallback(async (clauseId: string): Promise<string | null> => {
    if (idsRef.current[clauseId]) return idsRef.current[clauseId];
    if (!userId) return null;
    const read = await db.from('caro_clause_responses').select('id, clause_id')
      .eq('engagement_id', engagementId).eq('clause_id', clauseId).execute();
    let ids = read.error ? {} : caroResponseIds(read.data as { id: string; clause_id: string }[]);
    if (!ids[clauseId]) {
      const made = await db.from('caro_clause_responses').upsert(
        { engagement_id: engagementId, clause_id: clauseId, created_by: userId },
        { onConflict: 'engagement_id,clause_id' },
      ).single();
      if (made.error) {
        console.error('The CARO row could not be saved', made.error);
        return null;
      }
      ids = caroResponseIds(made.data ? [made.data] : []);
    }
    rememberIds(ids, engagementId);
    return ids[clauseId] ?? null;
  }, [engagementId, userId, rememberIds]);

  const update = useCallback((changes: Record<string, CaroResponse>) => {
    setResponses((prev) => ({ ...prev, ...changes }));
    Object.entries(changes).forEach(([id, r]) => pending.current.set(id, r));
    setSaveState('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }, [flush]);

  return { responses, responseIds, loading, loadError, saveState, update, flush, ensureResponseId };
}
