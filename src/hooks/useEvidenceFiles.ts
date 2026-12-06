import { useState, useEffect, useMemo, useRef } from 'react';
import { getSQLiteClient, storage } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { toast } from 'sonner';
import { checkUpload, filesOfAssignment, uploadFailureText } from '@/lib/evidenceLinks';
import { detailsFailureText } from '@/lib/evidenceDetails';
import { EVIDENCE_FILES_CHANGED_EVENT, EVIDENCE_LINKS_CHANGED_EVENT, evidenceLinksApi } from '@/components/evidence/evidenceLinksApi';

const db = getSQLiteClient();

/** Raised after an upload or delete, so every file list on screen (e.g. the Appointment tab colours) refreshes. */
const EVIDENCE_CHANGED_EVENT = EVIDENCE_FILES_CHANGED_EVENT;

export interface EvidenceFile {
  id: string;
  name: string;
  file_path: string;
  file_size: number;
  file_type: string;
  mime_type: string | null;
  linked_procedure: string | null;
  workpaper_ref: string | null;
  uploaded_by: string;
  engagement_id: string | null;
  created_at: string;
  uploader_name?: string;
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

export interface UploadMetadata {
  name: string;
  file_type: string;
  linked_procedure?: string;
  workpaper_ref?: string;
}

/** The new Vault row, as the insert returns it. */
export type UploadedEvidence = Record<string, unknown> & { id: string };

/** With `{ quiet: true }`: what happened, in plain words (never a disk path), and no toast. */
export type UploadOutcome = { ok: true; file: UploadedEvidence } | { ok: false; message: string };

export interface UploadFileFn {
  /** As before T-141: toasts, and the new row (untyped, as the callers have always had it) or null. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (file: File, metadata: UploadMetadata, options?: { quiet?: false }): Promise<any>;
  (file: File, metadata: UploadMetadata, options: { quiet: true }): Promise<UploadOutcome>;
}

/** Shown in place of the list when it could not be read (not "no files"). */
export const EVIDENCE_LOAD_ERROR = 'The Evidence Vault could not be loaded. Try again.';

export function useEvidenceFiles(engagementId?: string) {
  const [files, setFiles] = useState<EvidenceFile[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, profile, role } = useAuth();
  const signsOff = role === 'admin' || role === 'partner' || role === 'manager';
  const { currentEngagement } = useEngagement();

  const effectiveEngagementId = engagementId || currentEngagement?.id;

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

  // T-141: a list that failed to load is told apart from an empty one.
  const [error, setError] = useState<string | null>(null);
  // T-141 (review I-3): the assignment the rows in `files` were read for, and the newest request; an answer for an
  // assignment no longer on screen is dropped, and rows of another assignment are never returned.
  const [filesFor, setFilesFor] = useState<string | null>(null);
  const latestFetch = useRef(0);
  const setFilesState = setFiles;
  const visibleFiles = useMemo(
    () => filesOfAssignment(files, filesFor, effectiveEngagementId),
    [files, filesFor, effectiveEngagementId],
  );

  const fetchFiles = async () => {
    const askedFor = effectiveEngagementId ?? null;
    const ticket = ++latestFetch.current;
    const isLatest = () => ticket === latestFetch.current;
    // Every write of the list below goes through this guard (the same name on purpose: the lines that set the list
    // stay as they were).
    const setFiles = (rows: EvidenceFile[]) => {
      if (!isLatest()) return;
      setFilesState(rows);
      setFilesFor(askedFor);
    };
    if (!effectiveEngagementId) {
      setFiles([]);
      setError(null);
      setLoading(false);
      return;
    }

    setError(null);
    try {
      const { data, error } = await db
        .from('evidence_files')
        .select('*')
        .eq('engagement_id', effectiveEngagementId)
        .order('created_at', { ascending: false })
        .execute();

      if (error) throw error;

      // Fetch uploader names
      const uploaderIds = [...new Set(data?.map(f => f.uploaded_by) || [])];
      
      // Fetch all profiles and filter - SQLite doesn't have .in() yet
      let profileMap = new Map<string, string>();
      
      if (uploaderIds.length > 0) {
        const { data: allProfiles } = await db
          .from('profiles')
          .select('user_id, full_name')
          .execute();
        
        // Filter to only the uploader IDs we need
        const profiles = allProfiles?.filter(p => uploaderIds.includes(p.user_id)) || [];
        profileMap = new Map(profiles.map(p => [p.user_id, p.full_name]));
      }
      
      const filesWithNames = data?.map(f => ({
        ...f,
        // Approved evidence is sealed whether or not the older lock flag was set.
        locked: Boolean(f.locked) || f.approval_stage === 'approved',
        uploader_name: profileMap.get(f.uploaded_by) || 'Unknown'
      })) || [];

      setFiles(filesWithNames as EvidenceFile[]);
    } catch (error) {
      console.error('Error fetching evidence files:', error);
      if (isLatest()) {
        // Shown in place by the screen (no toast as well). Rows of another assignment never stay on screen.
        setError(EVIDENCE_LOAD_ERROR);
        if (filesFor !== askedFor) setFiles([]);
      }
    } finally {
      if (isLatest()) setLoading(false);
    }
  };

  /**
   * Puts one file into the Evidence Vault. Every upload of every module comes here, so the limits are kept here
   * (checkUpload: type, 50 MB, a usable file name). Without options: toasts and the new row or null, as before.
   * With `{ quiet: true }`: no toast; `{ ok, file }` or `{ ok: false, message }` in plain words.
   */
  const uploadFile = (async (file: File, metadata: UploadMetadata, options?: { quiet?: boolean }) => {
    const outcome = await uploadOne(file, metadata);
    if (options?.quiet) return outcome;
    if ('message' in outcome) {
      toast.error(outcome.message);
      return null;
    }
    toast.success('File uploaded successfully');
    return outcome.file;
  }) as UploadFileFn;

  const uploadOne = async (file: File, metadata: UploadMetadata): Promise<UploadOutcome> => {
    if (!user) return { ok: false, message: 'Sign in first, then add files.' };
    if (!effectiveEngagementId) return { ok: false, message: 'Open an assignment first, then add files.' };
    const refusal = checkUpload(file);
    if (refusal) return { ok: false, message: refusal };

    try {
      const filePath = `${effectiveEngagementId}/${user.id}/${Date.now()}-${file.name}`;

      const { data, error: dbError } = await db
        .from('evidence_files')
        .insert({
          name: metadata.name || file.name,
          file_path: filePath,
          file_size: file.size,
          file_type: metadata.file_type,
          mime_type: file.type,
          linked_procedure: metadata.linked_procedure || null,
          workpaper_ref: metadata.workpaper_ref || null,
          uploaded_by: user.id,
          engagement_id: effectiveEngagementId,
        })
        .execute();

      if (dbError) throw dbError;

      const newFile = Array.isArray(data) ? data[0] : data;
      if (!newFile) {
        throw new Error('Failed to save file metadata');
      }

      try {
        const { error: uploadError } = await storage
          .from('evidence')
          .upload(filePath, file);

        if (uploadError) throw uploadError;
      } catch (uploadError) {
        try {
          const rollback = (window as unknown as {
            electronAPI?: { rollbackEvidenceUpload?: (evidenceId: string) => Promise<boolean> };
          }).electronAPI?.rollbackEvidenceUpload;
          if (!rollback) {
            throw new Error('rollback is unavailable');
          }
          await rollback(newFile.id);
        } catch (cleanupError) {
          const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
          throw new Error(`Evidence upload failed and its metadata could not be removed: ${detail}`);
        }
        throw uploadError;
      }

      // Log activity
      await logActivity('Uploaded', 'Evidence', `Uploaded file: ${metadata.name || file.name}`, newFile.id, effectiveEngagementId);

      await fetchFiles();
      window.dispatchEvent(new CustomEvent(EVIDENCE_CHANGED_EVENT));
      void evidenceLinksApi.filesAdded(); // the app's other windows refresh their lists too
      return { ok: true, file: newFile as UploadedEvidence };
    } catch (error: any) {
      // The technical detail (it may name a disk path) goes to the console only.
      console.error('Error uploading file:', error);
      return { ok: false, message: uploadFailureText(error) };
    }
  };

  /**
   * T-143: changes a file's details (the Vault's "Edit details": name, type, reference). The main process decides what
   * may change (seal, reviewed evidence, closed assignment, the name's ending; never the bytes, path, assignment or
   * uploader). A success toasts and refreshes every list; a refusal comes back in plain words, with no toast, for the
   * dialog to show where it is.
   */
  const updateFile = async (
    id: string,
    updates: Pick<Partial<EvidenceFile>, 'name' | 'file_type' | 'workpaper_ref'>,
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    try {
      const { error } = await db
        .from('evidence_files')
        .update(updates)
        .eq('id', id)
        .execute();

      if (error) throw error;

      // The activity entry (with the old name on a rename) is written by the main process in the same transaction as
      // the change, for every path (closing wave item 17: electron/evidence-links.cjs logDetailsChange).
      toast.success('Details saved');
      await fetchFiles();
      // Its type may now belong to another screen's slot (Appointment): every list here and in other windows reads again.
      window.dispatchEvent(new CustomEvent(EVIDENCE_CHANGED_EVENT));
      void evidenceLinksApi.filesAdded();
      return { ok: true };
    } catch (error: unknown) {
      // The technical detail goes to the console only.
      console.error('Error updating file:', error);
      return { ok: false, message: detailsFailureText(error) };
    }
  };

  const downloadFile = async (file: EvidenceFile) => {
    try {
      const { data, error } = await storage
        .from('evidence')
        .download(file.file_path);

      if (error) throw error;

      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error: any) {
      console.error('Error downloading file:', error);
      toast.error(error.message || 'Failed to download file');
    }
  };

  /** After a write: every list in this window and in the app's other windows reads again (re-check item f). */
  const announceFilesChanged = () => {
    window.dispatchEvent(new CustomEvent(EVIDENCE_CHANGED_EVENT));
    void evidenceLinksApi.filesAdded();
  };

  // Approval workflow actions
  const markPrepared = async (id: string) => {
    const file = files.find(f => f.id === id);
    if (!file) return;

    try {
      const { error } = await db
        .from('evidence_files')
        .update({ approval_stage: 'prepared' })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('evidence_file', id, 'marked_prepared', file.approval_stage, 'prepared');
      await logActivity('Prepared', 'Evidence', `Marked file as prepared: ${file.name}`, id, file.engagement_id || undefined);
      
      toast.success('File marked as prepared');
      await fetchFiles();
      announceFilesChanged();
    } catch (error: any) {
      console.error('Error marking prepared:', error);
      toast.error(error.message || 'Failed to mark as prepared');
    }
  };

  const markReviewed = async (id: string) => {
    const file = files.find(f => f.id === id);
    if (!file) return;

    if (!signsOff) {
      toast.error('Only an Admin, Partner or Manager can mark as reviewed');
      return;
    }

    try {
      const { error } = await db
        .from('evidence_files')
        .update({ approval_stage: 'reviewed' })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('evidence_file', id, 'marked_reviewed', file.approval_stage, 'reviewed');
      await logActivity('Reviewed', 'Evidence', `Marked file as reviewed: ${file.name}`, id, file.engagement_id || undefined);
      
      toast.success('File marked as reviewed');
      await fetchFiles();
      announceFilesChanged();
    } catch (error: any) {
      console.error('Error marking reviewed:', error);
      toast.error(error.message || 'Failed to mark as reviewed');
    }
  };

  const approveFile = async (id: string) => {
    const file = files.find(f => f.id === id);
    if (!file) return;

    if (!signsOff) {
      toast.error('Only an Admin, Partner or Manager can approve');
      return;
    }

    try {
      const { error } = await db
        .from('evidence_files')
        .update({ approval_stage: 'approved' })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('evidence_file', id, 'approved', file.approval_stage, 'approved');
      await logActivity('Approved', 'Evidence', `Approved file: ${file.name}`, id, file.engagement_id || undefined);
      
      toast.success('File approved and locked');
      await fetchFiles();
      announceFilesChanged();
    } catch (error: any) {
      console.error('Error approving:', error);
      toast.error(error.message || 'Failed to approve');
    }
  };

  const unlockFile = async (id: string, reason: string) => {
    const file = files.find(f => f.id === id);
    if (!file) return;

    if (!signsOff) {
      toast.error('Only an Admin, Partner or Manager can unlock');
      return;
    }

    if (!reason.trim()) {
      toast.error('Unlock reason is required');
      return;
    }

    try {
      const { error } = await db
        .from('evidence_files')
        .update({ 
          locked: 0, 
          unlock_reason: reason,
          approval_stage: 'reviewed'
        })
        .eq('id', id)
        .execute();

      if (error) throw error;

      await logAuditTrail('evidence_file', id, 'unlocked', 'locked', 'unlocked', reason);
      await logActivity('Unlocked', 'Evidence', `Unlocked file: ${file.name}. Reason: ${reason}`, id, file.engagement_id || undefined);
      
      toast.success('File unlocked');
      await fetchFiles();
      announceFilesChanged();
    } catch (error: any) {
      console.error('Error unlocking:', error);
      toast.error(error.message || 'Failed to unlock');
    }
  };

  useEffect(() => {
    fetchFiles();
  }, [effectiveEngagementId]);

  useEffect(() => {
    const onChanged = () => { void fetchFiles(); };
    window.addEventListener(EVIDENCE_CHANGED_EVENT, onChanged);
    // A link added or removed can change what a screen offers from this list (Appointment's "not attached here").
    window.addEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(EVIDENCE_CHANGED_EVENT, onChanged);
      window.removeEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onChanged);
    };
  }, [effectiveEngagementId]);

  return {
    // Only rows read for the assignment asked about now; until they arrive, loading (review I-3).
    files: visibleFiles,
    loading: loading || filesFor !== (effectiveEngagementId ?? null),
    error,
    uploadFile,
    updateFile,
    downloadFile,
    markPrepared,
    markReviewed,
    approveFile,
    unlockFile,
    refetch: fetchFiles,
    canReview: signsOff,
    canApprove: signsOff,
    canUnlock: signsOff,
  };
}
