import { useCallback, useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { EMPTY_CARO_DEFAULT, type CaroAnswer, type CaroDefault, type CaroDefaults } from '@/lib/caroReport';

const db = getSQLiteClient();
export type CaroDefaultScope = 'user' | 'client';
interface Row { scope: string; owner_id: string; row_id: string; usual_answer: CaroAnswer | null; yes_text: string | null; no_text: string | null; na_text: string | null }

/** T-132: the CA's own default answers, for the signed-in user and for this auditee (client). */
export function useCaroDefaults(clientId: string | null | undefined) {
  const { user } = useAuth();
  const userId = user?.id;
  const [userDefaults, setUserDefaults] = useState<CaroDefaults>({});
  const [clientDefaults, setClientDefaults] = useState<CaroDefaults>({});
  const [loading, setLoading] = useState(true);

  const read = useCallback(async (scope: CaroDefaultScope, owner: string | null | undefined): Promise<CaroDefaults> => {
    if (!owner) return {};
    const { data, error } = await db.from('caro_default_answers').select('*').eq('scope', scope).eq('owner_id', owner).execute();
    if (error) throw new Error(error.message);
    return Object.fromEntries(((data || []) as Row[]).map((r) => [r.row_id, { usual: r.usual_answer, yes: r.yes_text || '', no: r.no_text || '', na: r.na_text || '' }]));
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, theirs] = await Promise.all([read('user', userId), read('client', clientId)]);
      setUserDefaults(mine);
      setClientDefaults(theirs);
    } catch (e) {
      console.error('CARO defaults could not be read', e);
    } finally {
      setLoading(false);
    }
  }, [read, userId, clientId]);
  useEffect(() => { void refresh(); }, [refresh]);

  const ownerOf = (scope: CaroDefaultScope) => (scope === 'user' ? userId : clientId);

  /** Filled fields are saved; blank ones leave what is already saved. */
  const save = async (scope: CaroDefaultScope, changes: CaroDefaults) => {
    const owner = ownerOf(scope);
    if (!owner) throw new Error(scope === 'client' ? 'This engagement is not linked to a client.' : 'Sign in again.');
    const saved = await read(scope, owner);
    const rows = Object.entries(changes).map(([rowId, next]) => {
      const old = saved[rowId] ?? EMPTY_CARO_DEFAULT;
      const d: CaroDefault = { usual: next.usual || old.usual, yes: next.yes || old.yes, no: next.no || old.no, na: next.na || old.na };
      return {
        scope, owner_id: owner, row_id: rowId, usual_answer: d.usual, yes_text: d.yes || null, no_text: d.no || null, na_text: d.na || null,
        created_by: userId, updated_at: new Date().toISOString(),
      };
    });
    const { error } = await db.from('caro_default_answers').upsert(rows, { onConflict: 'scope,owner_id,row_id' }).execute();
    if (error) throw new Error(error.message);
    await refresh();
  };

  const clear = async (scope: CaroDefaultScope) => {
    const owner = ownerOf(scope);
    if (!owner) return;
    const { error } = await db.from('caro_default_answers').delete().eq('scope', scope).eq('owner_id', owner).execute();
    if (error) throw new Error(error.message);
    await refresh();
  };

  return { userDefaults, clientDefaults, loading, save, clear };
}
