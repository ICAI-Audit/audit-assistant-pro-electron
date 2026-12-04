import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { toast } from 'sonner';
import { parseJsonArray, toBoolean } from '@/integrations/sqlite/values';

const db = getSQLiteClient();

export interface IFCClause {
  id: string;
  clause_id: string;
  clause_title: string;
  clause_description: string | null;
  parent_clause_id: string | null;
  sort_order: number;
  category: string | null;
  control_objective: string | null;
  key_controls: any[];
  testing_procedures: any[];
  positive_wording: string | null;
  negative_wording: string | null;
  qualified_wording: string | null;
  limitation_wording: string | null;
  evidence_checklist: any[];
  red_flags: any[];
  reviewer_prompts: any[];
  is_active: boolean;
}

const toClause = (row: any): IFCClause => ({
  ...row,
  key_controls: parseJsonArray(row.key_controls),
  testing_procedures: parseJsonArray(row.testing_procedures),
  evidence_checklist: parseJsonArray(row.evidence_checklist),
  red_flags: parseJsonArray(row.red_flags),
  reviewer_prompts: parseJsonArray(row.reviewer_prompts),
  is_active: toBoolean(row.is_active),
});

export function useIFCClauseLibrary() {
  const [clauses, setClauses] = useState<IFCClause[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchClauses();
  }, []);

  const fetchClauses = async () => {
    try {
      setLoading(true);
      const { data, error } = await db
        .from('ifc_clause_library')
        .select('*')
        .eq('is_active', 1)
        .order('sort_order', { ascending: true })
        .execute();

      if (error) throw error;
      setClauses((data || []).map(toClause));
    } catch (err: any) {
      console.error('Error fetching IFC clauses:', err);
      setError(err.message);
      toast.error('Failed to load IFC clause library');
    } finally {
      setLoading(false);
    }
  };

  return { clauses, loading, error, refetch: fetchClauses };
}
