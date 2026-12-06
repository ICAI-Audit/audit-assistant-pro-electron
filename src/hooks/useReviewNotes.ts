import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { createNotification } from '@/hooks/useNotifications';
import { auditExecutionErrorText } from '@/lib/auditExecutionRules';
import { LEGACY_BOX_HEADER_MAP } from '@/types/auditExecution';
import { boxIdOfNoteTitle, boxNoteRoute, noteDisplayTitle, placeName, positionsByParent } from '@/lib/auditExecutionPlaces';

const db = getSQLiteClient();

/**
 * Audit Execution fix round 4 (9): a box's comment is stored with the title "Box: <id>". For the list, the box's line
 * item and name are read and shown instead of the id. The title itself is unchanged (the screen and Global Search
 * find the box's comments by it). A failed read leaves the notes as they are. T-143: the note also gets the route
 * that opens that box in Audit Execution (box_route), the same route as the Evidence Vault's "Used in".
 */
/**
 * Closing wave (D-5): the 1-based place of each unnamed box among its line item's boxes, and of each unnamed line item
 * among its execution's, in the screen's order ("order", then id, as the service counts). Read only when one is unnamed.
 */
async function positionsOf(
  boxes: { id: unknown; header?: unknown; section_id: unknown }[],
  sections: { id: unknown; name?: unknown; audit_program_id?: unknown }[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const rank = (rows: Record<string, unknown>[], parent: string) => {
    positionsByParent(rows, parent).forEach((place, id) => out.set(id, place));
  };
  const unnamedBoxes = boxes.filter((box) => !String(box.header ?? '').trim());
  if (unnamedBoxes.length) {
    const { data } = await db.from('audit_program_boxes').select('*').in('section_id', [...new Set(unnamedBoxes.map((box) => box.section_id))]).execute();
    rank((data || []) as Record<string, unknown>[], 'section_id');
  }
  const unnamedSections = sections.filter((section) => !String(section.name ?? '').trim());
  if (unnamedSections.length) {
    const { data } = await db.from('audit_program_sections').select('*').in('audit_program_id', [...new Set(unnamedSections.map((section) => section.audit_program_id))]).execute();
    rank((data || []) as Record<string, unknown>[], 'audit_program_id');
  }
  return out;
}

async function withBoxLabels(notes: ReviewNote[]): Promise<ReviewNote[]> {
  const ids = [...new Set(notes.map((note) => boxIdOfNoteTitle(note.title)).filter(Boolean) as string[])];
  if (ids.length === 0) return notes;
  try {
    const { data: boxes, error } = await db.from('audit_program_boxes').select('id,header,section_id').in('id', ids).execute();
    if (error || !boxes?.length) return notes;
    const sectionIds = [...new Set(boxes.map((box) => box.section_id).filter(Boolean))];
    const { data: sections } = await db.from('audit_program_sections').select('id,name,audit_program_id').in('id', sectionIds).execute();
    // Closing wave (D-5): a box or line item with no name is named by its place ("Box 3"), as the service names it.
    const position = await positionsOf(boxes, sections || []);
    const sectionName = new Map((sections || []).map((section) => [section.id, placeName(section.name, 'Line item', position.get(String(section.id)) ?? 1)]));
    const label = new Map<string, string>(
      boxes.map((box) => {
        const header = String(box.header ?? '').trim();
        const name = placeName(LEGACY_BOX_HEADER_MAP[header] ?? header, 'Box', position.get(String(box.id)) ?? 1);
        const lineItem = sectionName.get(box.section_id);
        return [String(box.id), lineItem ? `${lineItem} › ${name}` : name] as [string, string];
      })
    );
    return notes.map((note) => {
      const id = boxIdOfNoteTitle(note.title);
      if (!id || !label.has(id)) return note;
      return { ...note, box_label: label.get(id), box_route: boxNoteRoute(note.title, boxes, sections || []) ?? undefined };
    });
  } catch (error) {
    console.error('Error reading box names for review notes:', error);
    return notes;
  }
}

/**
 * review_notes.status allows only 'open' | 'responded' | 'resolved' (schema CHECK). The UI calls a resolved note
 * "cleared"; a note is written as 'resolved', and a legacy 'cleared' value is still read as cleared.
 */
export const REVIEW_NOTE_CLEARED_STATUS = 'resolved';
export const isReviewNoteCleared = (status: string | null | undefined) => status === 'resolved' || status === 'cleared';

export interface ReviewNote {
  id: string;
  procedure_id: string | null;
  engagement_id: string;
  created_by: string;
  assigned_to: string | null;
  title: string;
  content: string;
  status: string;
  priority: string;
  response: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
  engagement?: { name: string; client_name: string } | null;
  /** A comment on an Audit Execution box (title "Box: <id>"): "Line item › Box", read for display only. */
  box_label?: string;
  /** T-143: opens that box in Audit Execution; absent when its execution could not be read. */
  box_route?: string;
  // Approval workflow fields
  approval_stage: 'draft' | 'prepared' | 'reviewed' | 'approved';
  prepared_by: string | null;
  prepared_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  locked: boolean;
  locked_at: string | null;
  locked_by: string | null;
  unlocked_at: string | null;
  unlocked_by: string | null;
  unlock_reason: string | null;
}

export function useReviewNotes(engagementId?: string) {
  const [notes, setNotes] = useState<ReviewNote[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, profile, role } = useAuth();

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

  const logAuditTrail = async (
    entityType: string,
    entityId: string,
    action: string,
    oldValue?: string,
    newValue?: string,
    reason?: string
  ) => {
    if (!user) return;
    await db.from('audit_trail').insert({
      entity_type: entityType,
      entity_id: entityId,
      action,
      old_value: oldValue || null,
      new_value: newValue || null,
      reason: reason || null,
      performed_by: user.id,
    }).execute();
  };

  const fetchNotes = async () => {
    try {
      let query = db
        .from('review_notes')
        .select('*')
        .order('created_at', { ascending: false });

      if (engagementId) {
        query = query.eq('engagement_id', engagementId);
      }

      const { data, error } = await query.execute();
      if (error) throw error;
      setNotes(await withBoxLabels((data || []) as ReviewNote[]));
    } catch (error) {
      console.error('Error fetching review notes:', error);
      toast.error('Failed to load review notes');
    } finally {
      setLoading(false);
    }
  };

  const createNote = async (note: {
    engagement_id: string;
    assigned_to?: string | null;
    title: string;
    content: string;
    priority?: string;
  }, options?: { successMessage?: string }) => {
    if (!user || !profile) return null;

    try {
      const { data, error } = await db
        .from('review_notes')
        .insert({ 
          ...note, 
          created_by: user.id,
          status: 'open',
          priority: note.priority || 'medium'
        })
        .execute();

      if (error) throw error;
      
      const newNote = Array.isArray(data) ? data[0] : data;
      if (!newNote) {
        throw new Error('Failed to create review note');
      }
      
      // T-143 last fixes: a box's comment is named by its line item and box, as the other entries are.
      const [named] = await withBoxLabels([note as unknown as ReviewNote]);
      await logActivity('Created', 'Review Note', `Raised review note: ${noteDisplayTitle(named ?? note)}`, newNote.id, note.engagement_id);
      
      // Send notification to assigned user
      if (note.assigned_to && note.assigned_to !== user.id) {
        await createNotification(
          note.assigned_to,
          'review_note_assigned',
          'New Review Note Assigned',
          `${profile.full_name} assigned you a review note: "${noteDisplayTitle(named ?? note)}"`,
          '/review-notes'
        );
      }
      
      // A box's comment says "Comment added." (Audit Execution, fix round 4); a review note keeps its words.
      toast.success(options?.successMessage ?? 'Review note raised.');
      await fetchNotes();
      return newNote;
    } catch (error: any) {
      console.error('Error creating review note:', error);
      // Plain words only, never the database's own text (Audit Execution fix round 1, A3).
      toast.error(auditExecutionErrorText(error, () => 'The review note could not be saved. Please try again.'));
      return null;
    }
  };

  const updateNote = async (id: string, updates: Partial<ReviewNote>) => {
    try {
      const { error } = await db
        .from('review_notes')
        .update(updates)
        .eq('id', id)
        .execute();

      if (error) throw error;
      
      const action = isReviewNoteCleared(updates.status) 
        ? 'Cleared' 
        : updates.response 
          ? 'Responded' 
          : 'Updated';
      const note = notes.find(n => n.id === id);
      await logActivity(action, 'Review Note', `${action} review note`, id, note?.engagement_id);
      
      toast.success(`Review note ${action.toLowerCase()}`);
      await fetchNotes();
    } catch (error: any) {
      console.error('Error updating review note:', error);
      toast.error(error.message || 'Failed to update review note');
    }
  };

  const respondToNote = async (id: string, response: string) => {
    if (!user || !profile) return;
    
    // Get the note to find who created it
    const note = notes.find(n => n.id === id);
    
    await updateNote(id, {
      response,
      status: 'responded'
    });
    
    // Notify the note creator
    if (note && note.created_by !== user.id) {
      await createNotification(
        note.created_by,
        'review_note_responded',
        'Review Note Response',
        `${profile.full_name} responded to your review note: "${noteDisplayTitle(note)}"`,
        '/review-notes'
      );
    }
  };

  const clearNote = async (id: string) => {
    if (!user) return;
    
    await updateNote(id, {
      status: REVIEW_NOTE_CLEARED_STATUS,
      resolved_at: new Date().toISOString(),
      resolved_by: user.id
    });
  };

  const reopenNote = async (id: string) => {
    await updateNote(id, {
      status: 'open',
      response: null,
      resolved_at: null,
      resolved_by: null
    });
  };

  const deleteNote = async (id: string) => {
    const note = notes.find(n => n.id === id);
    try {
      const { error } = await db
        .from('review_notes')
        .delete()
        .eq('id', id)
        .execute();

      if (error) throw error;
      
      await logActivity('Deleted', 'Review Note', `Deleted review note: ${note ? noteDisplayTitle(note) : 'Unknown'}`, id, note?.engagement_id);
      toast.success('Review note deleted');
      await fetchNotes();
    } catch (error: any) {
      console.error('Error deleting review note:', error);
      toast.error(error.message || 'Failed to delete review note');
    }
  };

  // Approval workflow actions
  const markPrepared = async (id: string) => {
    const note = notes.find(n => n.id === id);
    if (!note) return;

    try {
      const { error } = await db
        .from('review_notes')
        .update({ approval_stage: 'prepared' })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('review_note', id, 'marked_prepared', note.approval_stage, 'prepared');
      await logActivity('Prepared', 'Review Note', `Marked note as prepared: ${noteDisplayTitle(note)}`, id, note.engagement_id);
      
      toast.success('Note marked as prepared');
      await fetchNotes();
    } catch (error: any) {
      console.error('Error marking prepared:', error);
      toast.error(error.message || 'Failed to mark as prepared');
    }
  };

  const markReviewed = async (id: string) => {
    const note = notes.find(n => n.id === id);
    if (!note) return;

    if (role !== 'partner' && role !== 'manager' && role !== 'admin') {
      toast.error('Only a Manager, Partner or Admin can mark as reviewed');
      return;
    }

    try {
      const { error } = await db
        .from('review_notes')
        .update({ approval_stage: 'reviewed' })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('review_note', id, 'marked_reviewed', note.approval_stage, 'reviewed');
      await logActivity('Reviewed', 'Review Note', `Marked note as reviewed: ${noteDisplayTitle(note)}`, id, note.engagement_id);
      
      toast.success('Note marked as reviewed');
      await fetchNotes();
    } catch (error: any) {
      console.error('Error marking reviewed:', error);
      toast.error(error.message || 'Failed to mark as reviewed');
    }
  };

  const approveNote = async (id: string) => {
    const note = notes.find(n => n.id === id);
    if (!note) return;

    if (role !== 'partner' && role !== 'manager' && role !== 'admin') {
      toast.error('Only a Manager, Partner or Admin can approve');
      return;
    }

    try {
      const { error } = await db
        .from('review_notes')
        // Approval locks the note (T-143): the screen goes read only on `locked`, and so do the note's files.
        .update({ approval_stage: 'approved', locked: 1 })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('review_note', id, 'approved', note.approval_stage, 'approved');
      await logActivity('Approved', 'Review Note', `Approved note: ${noteDisplayTitle(note)}`, id, note.engagement_id);
      
      toast.success('Note approved and locked');
      await fetchNotes();
    } catch (error: any) {
      console.error('Error approving:', error);
      toast.error(error.message || 'Failed to approve');
    }
  };

  const unlockNote = async (id: string, reason: string) => {
    const note = notes.find(n => n.id === id);
    if (!note) return;

    if (role !== 'partner' && role !== 'manager' && role !== 'admin') {
      toast.error('Only a Manager, Partner or Admin can unlock');
      return;
    }

    if (!reason.trim()) {
      toast.error('Unlock reason is required');
      return;
    }

    try {
      const { error } = await db
        .from('review_notes')
        .update({ 
          locked: 0, 
          unlock_reason: reason,
          approval_stage: 'reviewed'
        })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('review_note', id, 'unlocked', 'locked', 'unlocked', reason);
      await logActivity('Unlocked', 'Review Note', `Unlocked note: ${noteDisplayTitle(note)}. Reason: ${reason}`, id, note.engagement_id);
      
      toast.success('Note unlocked');
      await fetchNotes();
    } catch (error: any) {
      console.error('Error unlocking:', error);
      toast.error(error.message || 'Failed to unlock');
    }
  };

  useEffect(() => {
    fetchNotes();

    // Real-time subscriptions not available in SQLite
    // Use polling if real-time updates are needed
    // const interval = setInterval(fetchNotes, 30000);
    // return () => clearInterval(interval);
  }, [engagementId]);

  return {
    notes,
    loading,
    createNote,
    updateNote,
    respondToNote,
    clearNote,
    reopenNote,
    deleteNote,
    markPrepared,
    markReviewed,
    approveNote,
    unlockNote,
    refetch: fetchNotes,
    canReview: role === 'partner' || role === 'manager' || role === 'admin',
    canApprove: role === 'partner' || role === 'manager' || role === 'admin',
    canUnlock: role === 'partner' || role === 'manager' || role === 'admin',
  };
}
