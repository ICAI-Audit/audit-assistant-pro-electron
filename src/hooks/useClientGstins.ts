import { useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';

const db = getSQLiteClient();

/** The GSTINs saved on a client's form (table client_gstins), oldest first. T-146. */
export function useClientGstins(clientId: string | null | undefined) {
  const [gstins, setGstins] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!clientId) {
      setGstins([]);
      return;
    }
    (async () => {
      const { data, error } = await db
        .from('client_gstins')
        .select('gstin')
        .eq('client_id', clientId)
        .order('created_at', { ascending: true })
        .execute();
      if (cancelled) return;
      if (error) {
        console.warn('Could not read the client GSTINs', error);
        setGstins([]);
        return;
      }
      setGstins(((data as { gstin: string }[] | null) || []).map((r) => r.gstin).filter(Boolean));
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  return gstins;
}
