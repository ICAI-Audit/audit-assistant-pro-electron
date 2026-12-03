import { useCallback, useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { toast } from 'sonner';

const db = getSQLiteClient();

export interface Designation {
  id: string;
  name: string;
  sort_order: number;
  is_active: number;
}

/** Master list of team designations (Partner, Manager, Audit Executive, Associate, Articled Assistant, plus any the firm adds). */
export function useDesignations() {
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('designation_master')
        .select('*')
        .order('sort_order', { ascending: true })
        .execute();
      if (error) throw error;
      setDesignations(data || []);
    } catch (err) {
      console.error('Error loading designations:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const addDesignation = async (name: string) => {
    const clean = name.trim();
    if (!clean) return false;
    if (designations.some((d) => d.name.toLowerCase() === clean.toLowerCase())) {
      toast.error('That designation already exists');
      return false;
    }
    const nextOrder = designations.reduce((max, d) => Math.max(max, d.sort_order), 0) + 1;
    const { error } = await db.from('designation_master').insert({ name: clean, sort_order: nextOrder }).execute();
    if (error) { toast.error(error.message || 'Could not add the designation'); return false; }
    await refetch();
    return true;
  };

  const renameDesignation = async (d: Designation, name: string) => {
    const clean = name.trim();
    if (!clean || clean === d.name) return true;
    if (designations.some((x) => x.id !== d.id && x.name.toLowerCase() === clean.toLowerCase())) {
      toast.error('That designation already exists');
      return false;
    }
    const { error } = await db.from('designation_master').update({ name: clean }).eq('id', d.id).execute();
    if (error) { toast.error(error.message || 'Could not rename the designation'); return false; }
    // Team members keep the designation they had under its new name.
    const { error: moveError } = await db.from('profiles').update({ designation: clean }).eq('designation', d.name).execute();
    if (moveError) toast.error('Renamed, but some team members still show the old name');
    await refetch();
    return true;
  };

  const setActive = async (d: Designation, active: boolean) => {
    const { error } = await db.from('designation_master').update({ is_active: active ? 1 : 0 }).eq('id', d.id).execute();
    if (error) { toast.error(error.message || 'Could not update the designation'); return false; }
    await refetch();
    return true;
  };

  return {
    designations,
    activeDesignations: designations.filter((d) => d.is_active === 1),
    loading,
    addDesignation,
    renameDesignation,
    setActive,
    refetch,
  };
}
