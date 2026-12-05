import { useEffect, useRef, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { getUserFriendlyError as baseFriendlyError } from '@/utils/errorMessages';
import { boxDrafts } from '@/components/audit/boxDrafts';
import { BOX_GONE_MESSAGE, draftTextForCopy, updateOutcome } from '@/lib/auditExecutionDrafts';
import { exportText } from '@/lib/auditExecutionImport';
import {
  ASSIGNMENT_CLOSED_EVENT,
  CLOSED_MESSAGE,
  PERMISSION_MESSAGE,
  UNLOCK_REFUSED,
  auditExecutionErrorText,
  canUnlockBox,
  isClosedAssignmentError,
  isApplicable,
  isLockedValue,
  isPermissionError,
  orderChanges,
  refreshKeepingDrafts,
  saveOrder,
  swapInOrder,
  type OrderWriter,
} from '@/lib/auditExecutionRules';
import {
  AuditExecutionAttachment,
  AuditExecutionBox,
  AuditExecutionProgram,
  AuditExecutionSection,
  BoxStatus,
  DEFAULT_BOX_HEADERS,
  DEFAULT_SECTION_NAMES,
} from '@/types/auditExecution';

const db = getSQLiteClient();
// T-140 (finding 6): a refusal from the main process ("Access denied for delete on audit_programs_new.") is shown as
// "You do not have permission to do this." and never names a table.
// Fix round 6: a refusal because the assignment was closed meanwhile also makes the screen read the closed state again.
const noticeClosed = (error: unknown) => {
  if (isClosedAssignmentError(error)) window.dispatchEvent(new CustomEvent(ASSIGNMENT_CLOSED_EVENT));
};
const getUserFriendlyError = (error: unknown) => {
  noticeClosed(error);
  return auditExecutionErrorText(error, baseFriendlyError);
};
const REORDER_FAILED = 'The new order could not be saved. The old order is shown again.';
// Fix round 2 (I-1): the old order could not be put back either, so the screen shows what the database now holds.
const REORDER_UNKNOWN = 'The new order could not be saved.';
const orderWriter = db as unknown as OrderWriter;

export function useAuditExecution(engagementId?: string | null) {
  const [programs, setPrograms] = useState<AuditExecutionProgram[]>([]);
  const [loading, setLoading] = useState(true);
  // Fix round 1 (A3): a failed read shows "Could not load. Try again.", never "No executions yet".
  const [loadFailed, setLoadFailed] = useState(false);
  const { user } = useAuth();
  // T-140: the skeleton shows only on a list's first load; a refetch keeps what is on screen.
  const loadedFor = useRef<string | null>(null);
  // T-140 (finding 25): a late answer for a previous assignment is dropped.
  const wanted = useRef(engagementId);
  wanted.current = engagementId;

  const fetchPrograms = async () => {
    if (!engagementId) {
      setPrograms([]);
      setLoadFailed(false);
      setLoading(false);
      return;
    }

    const isStale = () => wanted.current !== engagementId;
    if (loadedFor.current !== engagementId) {
      setLoading(true);
      setLoadFailed(false);
    }
    try {
      const { data, error } = await db
        .from('audit_programs_new')
        .select('*')
        .eq('engagement_id', engagementId)
        .order('created_at', { ascending: false })
        .execute();

      if (isStale()) return;
      if (error) throw error;
      setPrograms((data || []) as AuditExecutionProgram[]);
      setLoadFailed(false);
      loadedFor.current = engagementId;
    } catch (error: any) {
      console.error('Error fetching audit executions:', error);
      if (isStale()) return;
      // Only the first read of an assignment fails to the "Could not load" state; a failed refetch keeps the list.
      if (loadedFor.current !== engagementId) setLoadFailed(true);
      else toast.error(getUserFriendlyError(error));
    } finally {
      if (!isStale()) setLoading(false);
    }
  };

  // T-140: financial_years is never seeded and nothing reads an execution's financial_year_id (the screen shows the
  // engagement's year), so a missing or unreadable year is saved as null instead of stopping the creation.
  const resolveFinancialYearId = async (financialYear: string) => {
    try {
      const { data, error } = await db
        .from('financial_years')
        .select('id, year_code, display_name')
        .eq('is_active', 1)
        .execute();

      if (error) throw error;

      const match = (data || []).find(
        (year) =>
          year.year_code === financialYear || year.display_name === financialYear
      );

      return match?.id || null;
    } catch (error) {
      console.error('Error reading financial years:', error);
      return null;
    }
  };

  const createProgram = async (
    name: string,
    description?: string,
    workpaperReference?: string
  ) => {
    if (!user || !engagementId) {
      toast.error('Select an assignment first.');
      return null;
    }

    try {
      const { data: engagement, error: engagementError } = await db
        .from('engagements')
        .select('client_id, financial_year')
        .eq('id', engagementId)
        .single();

      if (engagementError) throw engagementError;
      if (!engagement?.client_id) {
        toast.error('Engagement is missing a client. Please update the engagement.');
        return null;
      }

      const yearId = await resolveFinancialYearId(engagement.financial_year);

      const { data, error } = await db
        .from('audit_programs_new')
        .insert({
          engagement_id: engagementId,
          client_id: engagement.client_id,
          financial_year_id: yearId,
          name: name.trim(),
          description: description || null,
          workpaper_reference: workpaperReference || null,
          created_by: user.id,
        })
        .execute();
      
      if (error) throw error;
      const program = Array.isArray(data) ? data[0] : data;
      if (!program) throw new Error('The execution could not be created.');

      if (error) throw error;

      const sectionsToInsert = DEFAULT_SECTION_NAMES.map((sectionName, index) => ({
        audit_program_id: program.id,
        name: sectionName,
        order: index,
        is_expanded: false,
        is_applicable: true,
        locked: false,
        status: 'not-commenced',
      }));

      const { data: sectionsData, error: sectionsError } = await db
        .from('audit_program_sections')
        .insert(sectionsToInsert)
        .execute();

      if (sectionsError) throw sectionsError;
      const sections = sectionsData || [];

      const boxesToInsert = (sections || []).flatMap((section, sectionIndex) =>
        DEFAULT_BOX_HEADERS.map((header, orderIndex) => ({
          section_id: section.id,
          header,
          content: '',
          order: orderIndex,
          status: 'not-commenced',
          locked: false,
          created_by: user.id,
        }))
      );

      const { error: boxesError } = await db
        .from('audit_program_boxes')
        .insert(boxesToInsert)
        .execute();

      if (boxesError) throw boxesError;

      toast.success('Execution created.', { id: 'execution-created' });
      await fetchPrograms();
      return program.id;
    } catch (error: any) {
      console.error('Error creating audit execution:', error);
      const friendlyMessage = getUserFriendlyError(error);
      toast.error(friendlyMessage);
      return null;
    }
  };

  const updateProgram = async (id: string, updates: Partial<AuditExecutionProgram>) => {
    try {
      const { error } = await db
        .from('audit_programs_new')
        .update(updates)
        .eq('id', id)
        .execute();

      if (error) throw error;

      toast.success('Execution updated.');
      await fetchPrograms();
      return true;
    } catch (error: any) {
      console.error('Error updating audit execution:', error);
      const friendlyMessage = getUserFriendlyError(error);
      toast.error(friendlyMessage);
      return false;
    }
  };

  const deleteProgram = async (id: string) => {
    try {
      const { error } = await db
        .from('audit_programs_new')
        .delete()
        .eq('id', id)
        .execute();

      if (error) throw error;

      // Its boxes are gone, so is their unsaved text (the delete confirmation covered it).
      boxDrafts.clearWhere((draft) => draft.programId === id);
      toast.success('Execution deleted.');
      await fetchPrograms();
      return true;
    } catch (error: any) {
      console.error('Error deleting audit execution:', error);
      const friendlyMessage = getUserFriendlyError(error);
      toast.error(friendlyMessage);
      return false;
    }
  };

  useEffect(() => {
    fetchPrograms();
  }, [engagementId]);

  return {
    programs,
    loading,
    loadFailed,
    createProgram,
    updateProgram,
    deleteProgram,
    refetch: fetchPrograms,
  };
}

export function useAuditExecutionSections(programId?: string | null) {
  const [sections, setSections] = useState<AuditExecutionSection[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  // T-140: the skeleton shows only on a list's first load; a refetch keeps the open line items mounted.
  const loadedFor = useRef<string | null>(null);
  // T-140 (finding 25): a late answer for a previous execution is dropped.
  const wanted = useRef(programId);
  wanted.current = programId;
  // T-140 (round 2, C): the execution whose line items `sections` holds after a read that succeeded. After a failed
  // read it is not the open execution, so an empty or old list is never taken as this execution's line items.
  const [sectionsFor, setSectionsFor] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const fetchSections = async () => {
    if (!programId) {
      setSections([]);
      setSectionsFor(null);
      setLoadFailed(false);
      setLoading(false);
      return;
    }

    const isStale = () => wanted.current !== programId;
    if (loadedFor.current !== programId) {
      setLoading(true);
      setLoadFailed(false);
    }
    try {
      const { data, error } = await db
        .from('audit_program_sections')
        .select('*')
        .eq('audit_program_id', programId)
        .order('order', { ascending: true });

      if (isStale()) return;
      if (error) throw error;
      setSections((data || []) as AuditExecutionSection[]);
      setSectionsFor(programId);
      setLoadFailed(false);
      loadedFor.current = programId;
    } catch (error) {
      console.error('Error fetching audit execution sections:', error);
      if (isStale()) return;
      if (loadedFor.current !== programId) setLoadFailed(true);
      else toast.error('The line items could not be loaded. Please try again.');
    } finally {
      if (!isStale()) setLoading(false);
    }
  };

  const updateSectionStatus = async (sectionId: string, status: BoxStatus) => {
    setSections((prev) =>
      prev.map((section) =>
        section.id === sectionId ? { ...section, status } : section
      )
    );

    try {
      const { error } = await db
        .from('audit_program_sections')
        .update({ status })
        .eq('id', sectionId)
        .execute();

      if (error) throw error;
    } catch (error: any) {
      console.error('Error updating section status:', error);
      toast.error(getUserFriendlyError(error));
      await fetchSections();
    }
  };

  const toggleSectionLock = async (sectionId: string) => {
    const section = sections.find((s) => s.id === sectionId);
    if (!section) return;
    const nextLocked = !isLockedValue(section.locked);

    setSections((prev) =>
      prev.map((item) =>
        item.id === sectionId ? { ...item, locked: nextLocked } : item
      )
    );

    try {
      const { error } = await db
        .from('audit_program_sections')
        .update({ locked: nextLocked })
        .eq('id', sectionId)
        .execute();

      if (error) throw error;
    } catch (error: any) {
      console.error('Error toggling section lock:', error);
      toast.error(getUserFriendlyError(error));
      await fetchSections();
    }
  };

  const updateSectionName = async (sectionId: string, newName: string) => {
    const oldName = sections.find((section) => section.id === sectionId)?.name;
    setSections((prev) =>
      prev.map((section) =>
        section.id === sectionId ? { ...section, name: newName } : section
      )
    );

    try {
      const { error } = await db
        .from('audit_program_sections')
        .update({ name: newName })
        .eq('id', sectionId)
        .execute();

      if (error) throw error;
    } catch (error: any) {
      console.error('Error updating section name:', error);
      // Fix round 1 (A3): the old name comes back on screen without a reload, so a failing read cannot empty the list.
      if (oldName !== undefined) {
        setSections((prev) =>
          prev.map((section) => (section.id === sectionId && section.name === newName ? { ...section, name: oldName } : section))
        );
      }
      // Fix round 2 (m-1): the caller opens the name field again with the typed name in it.
      toast.error(getUserFriendlyError(error));
      return false;
    }
    return true;
  };

  const toggleSectionApplicability = async (sectionId: string) => {
    const section = sections.find((s) => s.id === sectionId);
    if (!section) return;
    const nextApplicable = !isApplicable(section.is_applicable);

    setSections((prev) =>
      prev.map((item) =>
        item.id === sectionId ? { ...item, is_applicable: nextApplicable } : item
      )
    );

    try {
      const { error } = await db
        .from('audit_program_sections')
        .update({ is_applicable: nextApplicable })
        .eq('id', sectionId)
        .execute();

      if (error) throw error;
    } catch (error: any) {
      console.error('Error toggling section applicability:', error);
      toast.error(getUserFriendlyError(error));
      await fetchSections();
    }
  };

  const swapSectionOrder = async (firstId: string, secondId: string) => {
    if (firstId === secondId) return;
    const first = sections.find((section) => section.id === firstId);
    const second = sections.find((section) => section.id === secondId);
    if (!first || !second) return;

    const previous = sections;
    setSections((prev) => {
      const next = prev.map((section) => {
        if (section.id === firstId) return { ...section, order: second.order };
        if (section.id === secondId) return { ...section, order: first.order };
        return section;
      });
      return [...next].sort((a, b) => a.order - b.order);
    });

    // Fix rounds 1-2 (A4, I-1): both places are saved, or neither; when the old order could not be put back either,
    // the line items are read again so the screen shows what the database holds.
    const outcome = await saveOrder(orderWriter, 'audit_program_sections', [
      { id: firstId, from: first.order, to: second.order },
      { id: secondId, from: second.order, to: first.order },
    ]);
    if (outcome === 'reverted') {
      setSections(previous);
      toast.error(REORDER_FAILED);
    } else if (outcome === 'unknown') {
      toast.error(REORDER_UNKNOWN);
      await fetchSections();
    }
  };

  const moveSectionUp = async (sectionId: string) => {
    const ordered = [...sections].sort((a, b) => a.order - b.order);
    const index = ordered.findIndex((section) => section.id === sectionId);
    if (index <= 0) return;
    await swapSectionOrder(sectionId, ordered[index - 1].id);
  };

  const moveSectionDown = async (sectionId: string) => {
    const ordered = [...sections].sort((a, b) => a.order - b.order);
    const index = ordered.findIndex((section) => section.id === sectionId);
    if (index < 0 || index >= ordered.length - 1) return;
    await swapSectionOrder(sectionId, ordered[index + 1].id);
  };

  /** `order` is given by a caller that adds several line items at once (the import), so each gets its own place. */
  const createSection = async (name: string, order?: number) => {
    if (!programId || !user) {
      toast.error('Please sign in and choose an execution.');
      return null;
    }

    const nextOrder =
      order ?? (sections.length > 0 ? Math.max(...sections.map((section) => section.order)) + 1 : 0);

    try {
      const { data: newSection, error } = await db
        .from('audit_program_sections')
        .insert({
          audit_program_id: programId,
          name: name.trim(),
          order: nextOrder,
          is_expanded: false,
          is_applicable: true,
          locked: false,
          status: 'not-commenced',
        })
        .select('id')
        .single();

      if (error) throw error;

      const boxesToInsert = DEFAULT_BOX_HEADERS.map((header, orderIndex) => ({
        section_id: newSection.id,
        header,
        content: '',
        order: orderIndex,
        status: 'not-commenced',
        locked: false,
        created_by: user.id,
      }));

      const { error: boxesError } = await db
        .from('audit_program_boxes')
        .insert(boxesToInsert)
        .execute();

      if (boxesError) throw boxesError;

      await fetchSections();
      return newSection.id;
    } catch (error: any) {
      console.error('Error creating section:', error);
      toast.error(getUserFriendlyError(error));
      return null;
    }
  };

  const deleteSection = async (sectionId: string) => {
    try {
      const { data: boxes, error: boxFetchError } = await db
        .from('audit_program_boxes')
        .select('id')
        .eq('section_id', sectionId);

      if (boxFetchError) throw boxFetchError;

      const boxIds = (boxes || []).map((box) => box.id);

      if (boxIds.length > 0) {
        const { error: boxAttachmentError } = await db
          .from('audit_program_attachments')
          .delete()
          .in('box_id', boxIds);
        if (boxAttachmentError) throw boxAttachmentError;
      }

      const { error: sectionAttachmentError } = await db
        .from('audit_program_attachments')
        .delete()
        .eq('section_id', sectionId);
      if (sectionAttachmentError) throw sectionAttachmentError;

      const { error: boxDeleteError } = await db
        .from('audit_program_boxes')
        .delete()
        .eq('section_id', sectionId);
      if (boxDeleteError) throw boxDeleteError;

      const { error: sectionDeleteError } = await db
        .from('audit_program_sections')
        .delete()
        .eq('id', sectionId);
      if (sectionDeleteError) throw sectionDeleteError;

      // Its boxes are gone, so is their unsaved text (the delete confirmation covered it).
      boxDrafts.clearWhere((draft) => draft.sectionId === sectionId);
      await fetchSections();
    } catch (error: any) {
      console.error('Error deleting section:', error);
      toast.error(getUserFriendlyError(error));
    }
  };

  useEffect(() => {
    fetchSections();
  }, [programId]);

  return {
    sections,
    sectionsFor,
    loading,
    loadFailed,
    updateSectionStatus,
    toggleSectionLock,
    updateSectionName,
    toggleSectionApplicability,
    swapSectionOrder,
    moveSectionUp,
    moveSectionDown,
    createSection,
    deleteSection,
    refetch: fetchSections,
  };
}

export function useWorkingSectionBoxes(sectionId?: string | null) {
  const [boxes, setBoxes] = useState<AuditExecutionBox[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, role } = useAuth();
  // T-140: the skeleton shows only on a list's first load; a refetch keeps the boxes mounted.
  const loadedFor = useRef<string | null>(null);
  // T-140 (finding 25): a late answer for a previous line item is dropped.
  const wanted = useRef(sectionId);
  wanted.current = sectionId;
  const [loadFailed, setLoadFailed] = useState(false);

  const fetchBoxes = async () => {
    if (!sectionId) {
      setBoxes([]);
      setLoadFailed(false);
      setLoading(false);
      return;
    }

    const isStale = () => wanted.current !== sectionId;
    if (loadedFor.current !== sectionId) {
      setLoading(true);
      setLoadFailed(false);
    }
    try {
      const { data, error } = await db
        .from('audit_program_boxes')
        .select('*')
        .eq('section_id', sectionId)
        .order('order', { ascending: true });

      if (isStale()) return;
      if (error) throw error;
      setBoxes((data || []) as AuditExecutionBox[]);
      setLoadFailed(false);
      loadedFor.current = sectionId;
    } catch (error) {
      console.error('Error fetching section boxes:', error);
      if (isStale()) return;
      if (loadedFor.current !== sectionId) setLoadFailed(true);
      else toast.error('The boxes could not be loaded. Please try again.');
    } finally {
      if (!isStale()) setLoading(false);
    }
  };

  /** Resolves true when the box was added. */
  const createBox = async (header: string) => {
    if (!user || !sectionId) return false;
    const name = header.trim();
    if (!name) return false;

    const nextOrder = boxes.length;

    try {
      const { error } = await db
        .from('audit_program_boxes')
        .insert({
          section_id: sectionId,
          header: name,
          content: '',
          order: nextOrder,
          status: 'not-commenced',
          locked: false,
          created_by: user.id,
        });

      if (error) throw error;
      await fetchBoxes();
      return true;
    } catch (error: any) {
      console.error('Error creating box:', error);
      toast.error(getUserFriendlyError(error));
      return false;
    }
  };

  /** Resolves true when saved. `failureMessage` replaces the generic error toast (the box's Save says the text is kept). */
  const updateBox = async (boxId: string, updates: Partial<AuditExecutionBox>, failureMessage?: string) => {
    const before = boxes.find((box) => box.id === boxId);
    setBoxes((prev) =>
      prev.map((box) => (box.id === boxId ? { ...box, ...updates } : box))
    );

    try {
      const result = await db
        .from('audit_program_boxes')
        .update(updates)
        .eq('id', boxId);

      if (result.error) throw result.error;
      // An update that changed no row did not save anything (the box no longer exists). The box stays on screen,
      // so its text can still be copied; the list is not reloaded here.
      if (updateOutcome(result) !== 'saved') {
        // "Copy your text" only when text was being saved; a status or lock change just says the box is gone.
        const savingText = 'content' in updates || 'header' in updates;
        toast.error(savingText ? BOX_GONE_MESSAGE : 'This box no longer exists.');
        if (!savingText) await fetchBoxes();
        return false;
      }
      return true;
    } catch (error: any) {
      console.error('Error updating box:', error);
      if (isClosedAssignmentError(error)) {
        noticeClosed(error);
        // The text typed is kept to copy (the screen turns read only).
        const draft = boxDrafts.get(boxId);
        const copy = draft ? draftTextForCopy(draft, exportText) : '';
        toast.error(CLOSED_MESSAGE, copy ? { description: copy, duration: Infinity, closeButton: true } : undefined);
      } else {
        toast.error(isPermissionError(error) ? PERMISSION_MESSAGE : failureMessage ?? getUserFriendlyError(error));
      }
      // Fix round 1 (A3): the box shows what was saved before, without a reload, so a refused or failing read never
      // empties the line item; the unsaved text stays in the box's draft.
      if (before) {
        const restore: Partial<AuditExecutionBox> = {};
        for (const key of Object.keys(updates) as (keyof AuditExecutionBox)[]) {
          (restore as Record<string, unknown>)[key] = before[key];
        }
        setBoxes((prev) => prev.map((box) => (box.id === boxId ? { ...box, ...restore } : box)));
      }
      return false;
    }
  };

  const updateBoxStatus = async (boxId: string, status: BoxStatus) => {
    await updateBox(boxId, { status });
  };

  const toggleBoxLock = async (boxId: string) => {
    const box = boxes.find((b) => b.id === boxId);
    if (!box) return;
    // Fix round 4 (8): anyone may lock; only a Manager, Partner or Admin unlocks (the screen offers no control
    // otherwise; this stops any other way in).
    if (isLockedValue(box.locked) && !canUnlockBox(role)) {
      toast.error(UNLOCK_REFUSED);
      return;
    }
    await updateBox(boxId, { locked: !isLockedValue(box.locked) });
  };

  /**
   * Fix round 4 (1): the box's text and name as the database holds them now, to tell before a save whether another
   * window saved this box meanwhile. null when it cannot be read (the save then goes ahead as before).
   */
  const readStoredBox = async (boxId: string): Promise<{ content: unknown; header: unknown } | null> => {
    try {
      const { data, error } = await db.from('audit_program_boxes').select('content,header').eq('id', boxId);
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row ? { content: row.content, header: row.header } : null;
    } catch (error) {
      console.error('Error reading box before save:', error);
      return null;
    }
  };

  /** Fix round 4 (1): reads the boxes again (the window came back into focus); boxes with unsaved text are kept. */
  // orceId: a box that must show what is stored ("Load the saved text"), even while its text has focus.
  const refreshKeepingUnsaved = async (forceId?: string) => {
    if (!sectionId || loadedFor.current !== sectionId) return;
    try {
      const { data, error } = await db
        .from('audit_program_boxes')
        .select('*')
        .eq('section_id', sectionId)
        .order('order', { ascending: true });
      if (error || wanted.current !== sectionId) return;
      // A box being written in keeps its row too, so its caret, selection and scroll stay put (review R4-m3).
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const focusedBoxId = active instanceof HTMLElement ? active.closest('[data-box-id]')?.getAttribute('data-box-id') : null;
      setBoxes((prev) =>
        refreshKeepingDrafts(
          (data || []) as AuditExecutionBox[],
          prev,
          (id) => id !== forceId && (boxDrafts.get(id) !== undefined || id === focusedBoxId)
        )
      );
    } catch (error) {
      // Quiet: the boxes on screen stay as they are, and a later Save still checks the stored text.
      console.error('Error refreshing boxes:', error);
    }
  };

  /** Resolves true when the box was deleted. */
  const deleteBox = async (boxId: string) => {
    try {
      const { error } = await db
        .from('audit_program_boxes')
        .delete()
        .eq('id', boxId);

      if (error) throw error;
      boxDrafts.clearBox(boxId);
      await fetchBoxes();
      return true;
    } catch (error: any) {
      console.error('Error deleting box:', error);
      toast.error(getUserFriendlyError(error));
      return false;
    }
  };

  // T-140 (finding 19): a failed save puts the old order back and says so.
  // Fix round 1 (A4): only the boxes that moved are written, all or nothing (saveOrder); never a half-moved order.
  const persistOrder = async (orderedBoxes: AuditExecutionBox[]) => {
    const previous = boxes;
    const changes = orderChanges(orderedBoxes);
    setBoxes(orderedBoxes.map((box, index) => (box.order === index ? box : { ...box, order: index })));
    if (changes.length === 0) return;
    const outcome = await saveOrder(orderWriter, 'audit_program_boxes', changes);
    if (outcome === 'reverted') {
      setBoxes(previous);
      toast.error(REORDER_FAILED);
    } else if (outcome === 'unknown') {
      // Fix round 2 (I-1): the put-back failed too, so the boxes are read again from the database.
      toast.error(REORDER_UNKNOWN);
      await fetchBoxes();
    }
  };

  /** Move up / Move down among the boxes the user sees: swaps the two, hidden boxes keep their places. */
  const swapBoxes = async (firstId: string, secondId: string) => {
    if (firstId === secondId) return;
    await persistOrder(swapInOrder(boxes, firstId, secondId));
  };

  const reorderBoxes = async (fromId: string, toId: string) => {
    const fromIndex = boxes.findIndex((b) => b.id === fromId);
    const toIndex = boxes.findIndex((b) => b.id === toId);
    if (fromIndex < 0 || toIndex < 0) return;

    const reordered = [...boxes];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    await persistOrder(reordered);
  };

  const moveBoxUp = async (boxId: string) => {
    const index = boxes.findIndex((b) => b.id === boxId);
    if (index <= 0) return;
    const reordered = [...boxes];
    [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
    await persistOrder(reordered);
  };

  const moveBoxDown = async (boxId: string) => {
    const index = boxes.findIndex((b) => b.id === boxId);
    if (index < 0 || index >= boxes.length - 1) return;
    const reordered = [...boxes];
    [reordered[index + 1], reordered[index]] = [reordered[index], reordered[index + 1]];
    await persistOrder(reordered);
  };

  useEffect(() => {
    fetchBoxes();
  }, [sectionId]);

  return {
    boxes,
    loading,
    loadFailed,
    createBox,
    updateBox,
    deleteBox,
    updateBoxStatus,
    toggleBoxLock,
    reorderBoxes,
    moveBoxUp,
    moveBoxDown,
    swapBoxes,
    readStoredBox,
    refreshKeepingUnsaved,
    refetch: fetchBoxes,
  };
}

export function useAuditExecutionAttachments(programId?: string | null) {
  const [attachments, setAttachments] = useState<AuditExecutionAttachment[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAttachments = async () => {
    if (!programId) {
      setAttachments([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await db
        .from('audit_program_attachments')
        .select('*')
        .eq('audit_program_id', programId)
        .order('uploaded_at', { ascending: false });

      if (error) throw error;
      setAttachments((data || []) as AuditExecutionAttachment[]);
    } catch (error) {
      console.error('Error fetching audit execution attachments:', error);
      toast.error('The attachments could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const createAttachment = async (
    attachment: Omit<AuditExecutionAttachment, 'id' | 'uploaded_at'>,
    /** `quiet`: the caller reports the outcome of several attachments in one message. */
    options: { quiet?: boolean } = {}
  ) => {
    try {
      const { data, error } = await db
        .from('audit_program_attachments')
        .insert(attachment)
        .select()
        .single();

      if (error) throw error;
      await fetchAttachments();
      return data;
    } catch (error: any) {
      console.error('Error creating attachment:', error);
      if (!options.quiet) toast.error(getUserFriendlyError(error));
      return null;
    }
  };

  const deleteAttachment = async (attachmentId: string) => {
    try {
      const { error } = await db
        .from('audit_program_attachments')
        .delete()
        .eq('id', attachmentId);

      if (error) throw error;
      await fetchAttachments();
    } catch (error: any) {
      console.error('Error deleting attachment:', error);
      toast.error(getUserFriendlyError(error));
    }
  };

  useEffect(() => {
    fetchAttachments();
  }, [programId]);

  return {
    attachments,
    loading,
    createAttachment,
    deleteAttachment,
    refetch: fetchAttachments,
  };
}
