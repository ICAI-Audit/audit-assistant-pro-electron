import { useCallback, useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';

const db = getSQLiteClient();

export interface ClientBranchRow {
  id: string;
  name: string;
  address: string | null;
  audited_by: 'us' | 'branch_auditor';
  branch_auditor: string | null;
}

/** T-146: the client's branch list, typed once on the client form (table client_branches). */
export function useClientBranches(clientId: string | null | undefined) {
  const [branches, setBranches] = useState<ClientBranchRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!clientId) {
      setBranches([]);
      setLoaded(true);
      return;
    }
    const { data, error } = await db
      .from('client_branches')
      .select('id, name, address, audited_by, branch_auditor, sort_order')
      .eq('client_id', clientId)
      .order('sort_order', { ascending: true })
      .execute();
    if (error) {
      console.warn('Could not read the client branches', error);
      setBranches([]);
    } else {
      const rows = ((data || []) as (ClientBranchRow & { sort_order?: number })[])
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
      setBranches(rows);
    }
    setLoaded(true);
  }, [clientId]);

  useEffect(() => {
    setLoaded(false);
    load();
  }, [load]);

  return { branches, loaded, reload: load };
}

/** One line per branch for a report: "Delhi, Karol Bagh" or "Delhi". */
export const branchLine = (b: Pick<ClientBranchRow, 'name' | 'address'>) => (b.address?.trim() ? `${b.name}, ${b.address.trim()}` : b.name);
