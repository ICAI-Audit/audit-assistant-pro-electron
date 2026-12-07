import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { assignmentSaveMessage } from '@/lib/engagementErrors';

const db = getSQLiteClient();

export interface Engagement {
  id: string;
  name: string;
  client_id: string | null;
  client_name: string;
  engagement_type: string;
  status: string;
  /** Set when the assignment is closed (Open / Closed status); null while open. */
  closed_at?: string | null;
  closed_by?: string | null;
  financial_year: string;
  start_date: string | null;
  end_date: string | null;
  partner_id: string | null;
  /** The signing partner (partners.id), chosen on the New or Edit Engagement screen. Optional. */
  signing_partner_id?: string | null;
  manager_id: string | null;
  materiality_amount: number | null;
  performance_materiality: number | null;
  trivial_threshold: number | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Set when the engagement is archived (DB-12); archived engagements are hidden from lists by default. */
  deleted_at?: string | null;
  deleted_by?: string | null;
  partner?: { full_name: string } | null;
  manager?: { full_name: string } | null;
}

export function useEngagements() {
  const [engagements, setEngagements] = useState<Engagement[]>([]);
  const [archivedEngagements, setArchivedEngagements] = useState<Engagement[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, profile } = useAuth();

  const logActivity = async (action: string, entity: string, details: string, entityId?: string, logEngagementId?: string) => {
    if (!user || !profile) return;
    await db.from('activity_logs').insert({
      user_id: user.id,
      user_name: profile.full_name,
      action,
      entity,
      entity_id: entityId || null,
      engagement_id: logEngagementId || null,
      details,
    }).execute();
  };

  const fetchEngagements = async () => {
    try {
      const { data, error } = await db
        .from('engagements')
        .select('*')
        .order('created_at', { ascending: false })
        .execute();

      if (error) throw error;
      const rows: Engagement[] = data || [];
      // Archived engagements (deleted_at set) are kept apart from the default list.
      setEngagements(rows.filter((row) => !row.deleted_at));
      setArchivedEngagements(rows.filter((row) => Boolean(row.deleted_at)));
    } catch (error) {
      console.error('Error fetching engagements:', error);
      toast.error('Failed to load engagements');
    } finally {
      setLoading(false);
    }
  };

  const createEngagement = async (engagement: Omit<Engagement, 'id' | 'created_at' | 'updated_at' | 'created_by' | 'partner' | 'manager'>) => {
    if (!user) return null;

    try {
      const { data, error } = await db
        .from('engagements')
        .insert({ ...engagement, created_by: user.id })
        .execute();

      if (error) throw error;
      
      // Get the first inserted record
      const newEngagement = Array.isArray(data) ? data[0] : data;
      
      if (!newEngagement) {
        throw new Error('Failed to create engagement (no data returned)');
      }
      
      // Log activity
      await logActivity('Created', 'Engagement', `Created engagement: ${engagement.name}`, newEngagement.id, newEngagement.id);
      
      toast.success('Engagement created successfully');
      await fetchEngagements();
      return newEngagement;
    } catch (error: any) {
      console.error('Error creating engagement:', error);
      toast.error(assignmentSaveMessage(error, engagement.engagement_type, 'Failed to create engagement'));
      return null;
    }
  };

  const updateEngagement = async (id: string, updates: Partial<Engagement>) => {
    try {
      const { error } = await db
        .from('engagements')
        .update(updates)
        .eq('id', id)
        .execute();

      if (error) throw error;
      
      // Log activity
      await logActivity('Updated', 'Engagement', `Updated engagement`, id, id);
      
      toast.success('Engagement updated');
      await fetchEngagements();
    } catch (error: any) {
      console.error('Error updating engagement:', error);
      const type = updates.engagement_type ?? engagements.find((e) => e.id === id)?.engagement_type;
      toast.error(assignmentSaveMessage(error, type, 'Failed to update engagement'));
    }
  };

  /** Close or reopen an assignment: manager, partner or admin. The main process sets closed_by and enforces the role. */
  const setEngagementClosed = async (id: string, closed: boolean) => {
    const engagement = engagements.find(e => e.id === id);
    try {
      const { error } = await db
        .from('engagements')
        .update({ closed_at: closed ? new Date().toISOString() : null })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logActivity(closed ? 'Closed' : 'Reopened', 'Engagement', `${closed ? 'Closed' : 'Reopened'} assignment: ${engagement?.name || 'Unknown'}`, id, id);

      toast.success(closed ? 'Assignment closed' : 'Assignment reopened');
      await fetchEngagements();
      return true;
    } catch (error: unknown) {
      console.error('Error changing assignment status:', error);
      toast.error((error as { message?: string })?.message || 'Failed to change the assignment status');
      return false;
    }
  };

  /** Archive (soft delete): manager, partner or admin. The main process sets deleted_by and enforces the role. */
  const archiveEngagement = async (id: string) => {
    const engagement = engagements.find(e => e.id === id);
    try {
      const { error } = await db
        .from('engagements')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logActivity('Archived', 'Engagement', `Archived engagement: ${engagement?.name || 'Unknown'}`, id, id);

      toast.success('Engagement archived');
      await fetchEngagements();
      return true;
    } catch (error: any) {
      console.error('Error archiving engagement:', error);
      toast.error(error.message || 'Failed to archive engagement');
      return false;
    }
  };

  const restoreEngagement = async (id: string) => {
    const engagement = archivedEngagements.find(e => e.id === id);
    try {
      const { error } = await db
        .from('engagements')
        .update({ deleted_at: null })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logActivity('Restored', 'Engagement', `Restored engagement: ${engagement?.name || 'Unknown'}`, id, id);

      toast.success('Engagement restored');
      await fetchEngagements();
      return true;
    } catch (error: any) {
      console.error('Error restoring engagement:', error);
      toast.error(error.message || 'Failed to restore engagement');
      return false;
    }
  };

  /**
   * Permanent delete (admin only, archived engagements only). Goes through the dedicated main-process API, which
   * removes the engagement, every cascaded child row and its evidence files folder. It cannot be undone.
   */
  const permanentlyDeleteEngagement = async (id: string) => {
    const engagement = archivedEngagements.find(e => e.id === id);
    try {
      const api = window.electronAPI?.engagementPermanentDelete;
      if (!api) throw new Error('Permanent delete is not available in this version');
      const result = await api(id);
      if (!result?.ok) throw new Error(result?.error || 'Failed to permanently delete engagement');

      await logActivity('Permanently deleted', 'Engagement', `Permanently deleted engagement: ${engagement?.name || 'Unknown'}`, id);

      toast.success('Engagement permanently deleted');
      await fetchEngagements();
      return true;
    } catch (error: any) {
      console.error('Error permanently deleting engagement:', error);
      toast.error(error.message || 'Failed to permanently delete engagement');
      return false;
    }
  };

  useEffect(() => {
    fetchEngagements();

    // Note: Real-time subscriptions not available in SQLite
    // Use polling if real-time updates are needed
    // const interval = setInterval(fetchEngagements, 30000); // Poll every 30s
    // return () => clearInterval(interval);
  }, []);

  return {
    engagements,
    archivedEngagements,
    loading,
    createEngagement,
    updateEngagement,
    setEngagementClosed,
    archiveEngagement,
    restoreEngagement,
    permanentlyDeleteEngagement,
    refetch: fetchEngagements,
  };
}
