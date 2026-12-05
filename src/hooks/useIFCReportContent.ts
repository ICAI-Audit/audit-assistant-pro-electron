import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseJsonArray, parseJsonValue, toBoolean } from '@/integrations/sqlite/values';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';

const db = getSQLiteClient();

const IFC_REPORT_CONTENT_SECTION = 'audit_report_ifc_content';
const IFC_REPORT_CONTENT_TITLE = 'IFC Report Content';

export interface MaterialWeakness {
  id: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
}

export interface SignificantDeficiency {
  id: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
}

export interface IFCReportContent {
  id: string;
  engagement_id: string;
  opinion_type: string;
  opinion_paragraph: string | null;
  basis_for_opinion: string | null;
  management_responsibility_section: string | null;
  auditor_responsibility_section: string | null;
  ifc_meaning_section: string | null;
  inherent_limitations_section: string | null;
  has_material_weaknesses: boolean;
  material_weaknesses: MaterialWeakness[];
  has_significant_deficiencies: boolean;
  significant_deficiencies: SignificantDeficiency[];
  additional_sections: any[];
  report_status: string;
  version_number: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function useIFCReportContent(engagementId: string | undefined) {
  const [content, setContent] = useState<IFCReportContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [useDocumentStorage, setUseDocumentStorage] = useState(false);
  const { user } = useAuth();

  const shouldFallbackToDocuments = (err: any) => {
    if (!err) return false;
    const message = String(err.message || '').toLowerCase();
    return (
      err.code === '42P01' ||
      err.code === 'PGRST204' ||
      err.code === 'PGRST301' ||
      (message.includes('ifc_report_content') &&
        (message.includes('unknown table') ||
          message.includes('no such table') ||
          message.includes('does not exist') ||
          message.includes('schema cache') ||
          message.includes('permission denied') ||
          message.includes('row-level security') ||
          message.includes('not authorized')))
    );
  };

  const normalizeContent = (data: Partial<IFCReportContent> = {}): IFCReportContent => ({
    id: data.id || crypto.randomUUID(),
    engagement_id: engagementId || data.engagement_id || '',
    opinion_type: data.opinion_type || 'unmodified',
    opinion_paragraph: data.opinion_paragraph ?? '',
    basis_for_opinion: data.basis_for_opinion ?? null,
    management_responsibility_section: data.management_responsibility_section ?? '',
    auditor_responsibility_section: data.auditor_responsibility_section ?? '',
    ifc_meaning_section: data.ifc_meaning_section ?? '',
    inherent_limitations_section: data.inherent_limitations_section ?? '',
    // SQLite returns JSON columns as text and booleans as 0/1.
    has_material_weaknesses: toBoolean(data.has_material_weaknesses),
    material_weaknesses: parseJsonArray<MaterialWeakness>(data.material_weaknesses),
    has_significant_deficiencies: toBoolean(data.has_significant_deficiencies),
    significant_deficiencies: parseJsonArray<SignificantDeficiency>(data.significant_deficiencies),
    additional_sections: parseJsonArray(data.additional_sections),
    report_status: data.report_status || 'draft',
    version_number: data.version_number ?? 1,
    created_by: data.created_by || user?.id || '',
    created_at: data.created_at || new Date().toISOString(),
    updated_at: data.updated_at || new Date().toISOString(),
  });

  const fetchDocumentContent = async () => {
    if (!engagementId) return null;
    const { data, error } = await db
      .from('audit_report_documents')
      .select('*')
      .eq('engagement_id', engagementId)
      .eq('section_name', IFC_REPORT_CONTENT_SECTION)
      .maybeSingle();

    if (error) throw error;
    if (!data?.content_json) return null;
    const raw = parseJsonValue<Partial<IFCReportContent>>(data.content_json, {});
    return normalizeContent({
      ...raw,
      id: data.id,
      engagement_id: data.engagement_id,
      updated_at: data.updated_at,
      created_at: data.created_at,
    });
  };

  const saveDocumentContent = async (nextContent: IFCReportContent) => {
    if (!engagementId) return false;
    // audit_report_documents has no unique key on (engagement_id, section_name), so an upsert is
    // rejected by SQLite: look for the row, then update or insert it.
    const row = {
      engagement_id: engagementId,
      section_name: IFC_REPORT_CONTENT_SECTION,
      section_title: IFC_REPORT_CONTENT_TITLE,
      content_json: nextContent,
      changed_by: user?.id || null,
    };
    const existing = await db
      .from('audit_report_documents')
      .select('id')
      .eq('engagement_id', engagementId)
      .eq('section_name', IFC_REPORT_CONTENT_SECTION)
      .limit(1);
    if (existing.error) throw existing.error;
    const existingId = existing.data?.[0]?.id;
    const { error } = existingId
      ? await db.from('audit_report_documents').update(row).eq('id', existingId)
      : await db.from('audit_report_documents').insert(row);

    if (error) throw error;
    setContent(nextContent);
    return true;
  };

  /** Columns written to ifc_report_content (id and created_at are left to the table / existing row). */
  const toTableRow = (next: IFCReportContent) => ({
    engagement_id: engagementId,
    opinion_type: next.opinion_type,
    opinion_paragraph: next.opinion_paragraph,
    basis_for_opinion: next.basis_for_opinion,
    management_responsibility_section: next.management_responsibility_section,
    auditor_responsibility_section: next.auditor_responsibility_section,
    ifc_meaning_section: next.ifc_meaning_section,
    inherent_limitations_section: next.inherent_limitations_section,
    has_material_weaknesses: next.has_material_weaknesses,
    material_weaknesses: next.material_weaknesses,
    has_significant_deficiencies: next.has_significant_deficiencies,
    significant_deficiencies: next.significant_deficiencies,
    additional_sections: next.additional_sections,
    report_status: next.report_status,
    version_number: next.version_number,
    created_by: next.created_by || user?.id || null,
    updated_at: new Date().toISOString(),
  });

  const upsertTableContent = async (next: IFCReportContent) => {
    const { data, error } = await db
      .from('ifc_report_content')
      .upsert(toTableRow(next), { onConflict: 'engagement_id' })
      .execute();
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return row ? normalizeContent(row) : next;
  };

  useEffect(() => {
    if (engagementId) {
      fetchContent();
    }
  }, [engagementId]);

  const fetchContent = async () => {
    if (!engagementId) return;

    try {
      setLoading(true);
      if (!useDocumentStorage) {
        const { data, error } = await db
          .from('ifc_report_content')
          .select('*')
          .eq('engagement_id', engagementId)
          .maybeSingle();

        if (error) {
          if (shouldFallbackToDocuments(error)) {
            setUseDocumentStorage(true);
            const docContent = await fetchDocumentContent();
            setContent(docContent);
            setError(null);
            return;
          }
          throw error;
        }

        if (data) {
          setContent(normalizeContent(data));
          setError(null);
          return;
        }

        // Migrate on read: content saved earlier in audit_report_documents moves to ifc_report_content once.
        const legacy = await fetchDocumentContent();
        if (legacy) {
          try {
            setContent(await upsertTableContent(legacy));
          } catch (migrateError) {
            console.warn('IFC report content could not be moved to ifc_report_content; using the stored document', migrateError);
            setUseDocumentStorage(true);
            setContent(legacy);
          }
        } else {
          setContent(null);
        }
        setError(null);
        return;
      }

      const docContent = await fetchDocumentContent();
      setContent(docContent);
      setError(null);
    } catch (err: any) {
      if (shouldFallbackToDocuments(err)) {
        setUseDocumentStorage(true);
        const docContent = await fetchDocumentContent();
        setContent(docContent);
        setError(null);
        return;
      }
      console.error('Error fetching IFC report content:', err);
      setError(err.message);
      toast.error('Failed to load IFC report content');
    } finally {
      setLoading(false);
    }
  };

  const saveContent = async (updates: Partial<IFCReportContent>) => {
    if (!engagementId) return false;

    const baseContent = normalizeContent(content || {});
    const nextContent = normalizeContent({
      ...baseContent,
      ...updates,
      material_weaknesses: updates.material_weaknesses ?? baseContent.material_weaknesses,
      significant_deficiencies: updates.significant_deficiencies ?? baseContent.significant_deficiencies,
      has_material_weaknesses: updates.has_material_weaknesses ?? baseContent.has_material_weaknesses,
      has_significant_deficiencies: updates.has_significant_deficiencies ?? baseContent.has_significant_deficiencies,
      updated_at: new Date().toISOString(),
    });

    try {
      if (useDocumentStorage) {
        await saveDocumentContent(nextContent);
        toast.success('IFC report content saved');
        return true;
      }

      // One row per engagement: upsert on engagement_id, so a row is created or updated as needed.
      setContent(await upsertTableContent(nextContent));
      toast.success('IFC report content saved');
      return true;
    } catch (err: any) {
      if (shouldFallbackToDocuments(err)) {
        setUseDocumentStorage(true);
        await saveDocumentContent(nextContent);
        toast.success('IFC report content saved');
        return true;
      }
      console.error('Error saving IFC report content:', err);
      toast.error(`Failed to save IFC report content: ${err.message || 'Unknown storage error'}`);
      return false;
    }
  };

  const addMaterialWeakness = async (weakness: Omit<MaterialWeakness, 'id'>) => {
    const baseContent = normalizeContent(content || {});
    const newWeakness: MaterialWeakness = {
      id: crypto.randomUUID(),
      ...weakness,
    };

    return await saveContent({
      has_material_weaknesses: true,
      material_weaknesses: [...(baseContent.material_weaknesses || []), newWeakness],
    });
  };

  const removeMaterialWeakness = async (id: string) => {
    if (!content) return false;

    const updatedWeaknesses = content.material_weaknesses.filter(w => w.id !== id);
    return await saveContent({
      material_weaknesses: updatedWeaknesses,
      has_material_weaknesses: updatedWeaknesses.length > 0,
    });
  };

  const addSignificantDeficiency = async (deficiency: Omit<SignificantDeficiency, 'id'>) => {
    const baseContent = normalizeContent(content || {});
    const newDeficiency: SignificantDeficiency = {
      id: crypto.randomUUID(),
      ...deficiency,
    };

    return await saveContent({
      has_significant_deficiencies: true,
      significant_deficiencies: [...(baseContent.significant_deficiencies || []), newDeficiency],
    });
  };

  const removeSignificantDeficiency = async (id: string) => {
    if (!content) return false;

    const updatedDeficiencies = content.significant_deficiencies.filter(d => d.id !== id);
    return await saveContent({
      significant_deficiencies: updatedDeficiencies,
      has_significant_deficiencies: updatedDeficiencies.length > 0,
    });
  };

  return {
    content,
    loading,
    error,
    saveContent,
    addMaterialWeakness,
    removeMaterialWeakness,
    addSignificantDeficiency,
    removeSignificantDeficiency,
    refetch: fetchContent,
  };
}
