import { useCallback, useEffect, useRef, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { caroResponseFromRow, caroRowForSave, type CaroResponse } from '@/lib/caroReport';

const db = getSQLiteClient();

/** T-132: the CARO answers of one engagement, saved by themselves shortly after each change. */
export function useCaroReport(engagementId: string) {
  const { user } = useAuth();
  const userId = user?.id;
  const [responses, setResponses] = useState<Record<string, CaroResponse>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const pending = useRef(new Map<string, CaroResponse>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!pending.current.size || !userId) return;
    const batch = [...pending.current];
    pending.current.clear();
    const { error } = await db.from('caro_clause_responses').upsert(
      batch.map(([rowId, r]) => ({ engagement_id: engagementId, clause_id: rowId, created_by: userId, ...caroRowForSave(r) })),
      { onConflict: 'engagement_id,clause_id' },
    ).execute();
    if (error) {
      // Kept for the next attempt, unless the row was changed again meanwhile.
      batch.forEach(([id, r]) => { if (!pending.current.has(id)) pending.current.set(id, r); });
      setSaveState('error');
      console.error('CARO answers could not be saved', error);
    } else if (!pending.current.size) setSaveState('saved');
  }, [engagementId, userId]);

  useEffect(() => {
    let cancelled = false;
    const queue = pending.current;
    setLoading(true);
    setLoadError('');
    void (async () => {
      const { data, error } = await db.from('caro_clause_responses').select('*').eq('engagement_id', engagementId).execute();
      if (cancelled) return;
      if (error) setLoadError(error.message || 'The CARO answers could not be read.');
      else setResponses(Object.fromEntries(((data || []) as ({ clause_id: string } & Parameters<typeof caroResponseFromRow>[0])[]).map((row) => [row.clause_id, caroResponseFromRow(row)])));
      setLoading(false);
    })();
    return () => { cancelled = true; void flush(); queue.clear(); };
  }, [engagementId, flush]);

  const update = useCallback((changes: Record<string, CaroResponse>) => {
    setResponses((prev) => ({ ...prev, ...changes }));
    Object.entries(changes).forEach(([id, r]) => pending.current.set(id, r));
    setSaveState('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }, [flush]);

  return { responses, loading, loadError, saveState, update, flush };
}
