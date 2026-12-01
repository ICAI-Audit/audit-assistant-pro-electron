import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseStoredJson } from '@/lib/storedJson';

const db = getSQLiteClient();

export interface CAROClause {
  id: string;
  clause_id: string;
  clause_title: string;
  clause_description: string | null;
  parent_clause_id: string | null;
  sort_order: number;
  applicability_conditions: any;
  applies_to_cfs: boolean;
  questions: any;
  follow_up_questions: any;
  required_tables: any;
  positive_wording: string | null;
  negative_wording: string | null;
  qualified_wording: string | null;
  na_wording: string | null;
  evidence_checklist: any;
  red_flags: any;
  reviewer_prompts: any;
  is_active: boolean;
}

const CLAUSE_JSON_FIELDS = [
  'applicability_conditions',
  'questions',
  'follow_up_questions',
  'required_tables',
  'evidence_checklist',
  'red_flags',
  'reviewer_prompts',
] as const;

/**
 * Rows as stored: JSON columns arrive as text. `is_active` and `sort_order` are honoured where a
 * database has them; otherwise every clause is active and clauses follow their number.
 */
export function prepareCAROClauses(rows: any[]): CAROClause[] {
  return rows
    .filter((row) => row.is_active === undefined || row.is_active === null || Boolean(row.is_active))
    .map((row) => {
      const clause = { ...row };
      for (const field of CLAUSE_JSON_FIELDS) {
        if (typeof clause[field] === 'string') clause[field] = parseStoredJson(clause[field], clause[field]);
      }
      return clause as CAROClause;
    })
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        String(a.clause_id).localeCompare(String(b.clause_id), 'en', { numeric: true })
    );
}

export function useCAROClauseLibrary() {
  const [clauses, setClauses] = useState<CAROClause[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchClauses = async () => {
    try {
      const { data, error } = await db
        .from('caro_clause_library')
        .select('*')
        .execute();

      if (error) throw error;
      setClauses(prepareCAROClauses(data || []));
    } catch (error) {
      console.error('Error fetching CARO clauses:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClauses();
  }, []);

  return {
    clauses,
    loading,
    refetch: fetchClauses,
  };
}
