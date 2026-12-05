import { memo, useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { formatDisplayDate } from '@/utils/displayDate.js';
import ExcelJS from 'exceljs';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
} from 'docx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  Plus,
  FileText,
  Upload,
  Download,
  Paperclip,
  Edit2,
  Trash2,
  Save,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Lock,
  MoreHorizontal,
  User,
  Loader2,
  MessageSquare,
  Search,
  Filter,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { PageHeader, Panel } from '@/components/vera/layout';
import { BOX_STATUS_META } from '@/components/audit/boxStatusMeta';
import { EvidenceDropArea } from '@/components/audit/EvidenceDropArea';
import {
  EVIDENCE_ACCEPT,
  attachButtonText,
  attachDialogTitle,
  fileSizeText,
  fileTypeLabel,
  rowProgress,
} from '@/lib/auditExecutionView';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { getSQLiteClient, storage } from '@/integrations/sqlite/client';

const db = getSQLiteClient();
import { useLocation, useNavigate } from 'react-router-dom';
import { bringIntoView, opensForSearch, paramFromLocation, searchFromLocation } from '@/components/global-search/landing';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { useClients } from '@/hooks/useClients';
import { useFinancialYears } from '@/hooks/useFinancialYears';
import { useTeamMembers } from '@/hooks/useTeamMembers';
import { isReviewNoteCleared, REVIEW_NOTE_CLEARED_STATUS, useReviewNotes } from '@/hooks/useReviewNotes';
import { loadEngagementRecord, saveEngagementRecord, useEngagementRecord, useRecordAutosave } from '@/hooks/useEngagementRecord';
import { 
  useAuditExecution, 
  useAuditExecutionSections, 
  useWorkingSectionBoxes,
  useAuditExecutionAttachments 
} from '@/hooks/useAuditExecution';
import { WorkingSectionBoxComponent } from '@/components/audit/WorkingSectionBox';
import { EvidenceChips } from '@/components/audit/EvidenceChips';
import { engagementTypeLabel } from '@/components/engagements/engagementOptions';
import { boxesDoneText, contextLine, fileCount, lineItemCount, sentenceCaseArea, yearLabel } from '@/lib/auditExecutionWording';
import { boxDrafts, useDraftSectionKey, useSectionDraftKey } from '@/components/audit/boxDrafts';
import { isSaveKey } from '@/lib/auditExecutionKeys';
import { useAskQuestion, useUnsavedTextGuard } from '@/components/audit/useUnsavedTextGuard';
import { ambiguousRowsMessage, importTargetFor, assignNewOrders, cellText, classifyImportWrite, exportText, htmlToPlainText, importResultMessage, isBlankHtml, isXlsxFileName, plainTextToHtml, replaceQuestion } from '@/lib/auditExecutionImport';
import { updateOutcome } from '@/lib/auditExecutionDrafts';
import { boxForColumn, boxNameProblem, exportLayout, importColumns } from '@/lib/auditExecutionColumns';
import {
  PERMISSION_MESSAGE,
  attachProblemMessage,
  attachedPathsAt,
  ASSIGNMENT_CLOSED_EVENT,
  auditExecutionErrorText,
  boxChangedElsewhere,
  canUnlockBox,
  exportFileName,
  failedRenameAction,
  canDeleteInAuditExecution,
  canDeleteReviewNotes,
  cleanName,
  completionTotals,
  deleteQuestion,
  isApplicable,
  isLockedValue,
  isClosedAssignmentError,
  isPermissionError,
  lockedSkipNote,
  splitLockedSections,
  sameMetrics,
  sectionsSafeToRemove,
  statusTotals,
  BOX_STATUS_KEYS,
  visibleNeighbour,
  type SyncAttachment,
  type SyncBox,
} from '@/lib/auditExecutionRules';
import { useEvidenceFiles, type EvidenceFile, type UploadMetadata } from '@/hooks/useEvidenceFiles';
import { AuditExecutionBox, AuditExecutionProgram, AuditExecutionSection, BoxStatus, DEFAULT_BOX_HEADERS, DEFAULT_SECTION_NAMES, LEGACY_BOX_HEADER_MAP, LEGACY_SECTION_NAME_MAP } from '@/types/auditExecution';
import { cn } from '@/lib/utils';

const normalizeHeader = (value: string) =>
  LEGACY_BOX_HEADER_MAP[value.trim()] ?? value.trim();
const normalizeSectionName = (value: string) =>
  LEGACY_SECTION_NAME_MAP[value.trim()] ?? value.trim();
// T-140: lines kept and entities decoded, so exported text reads as typed and imports back unchanged.
const stripHtml = (value: string) => htmlToPlainText(value);

type SectionBoxMetrics = {
  total: number;
  complete: number;
  statusCounts: Record<BoxStatus, number>;
  filteredCount: number;
};

const NO_SECTIONS: AuditExecutionSection[] = [];
const NO_PROGRAMS: AuditExecutionProgram[] = [];

/**
 * Fix round 1 (A6): an export is saved through the desktop app's own save window, titled with the file name, so the
 * screen knows whether it was saved ('saved'), or the window was closed ('cancelled'). Without the desktop app (a
 * plain browser) the file is handed to the browser's download, which cannot say when it is done ('started').
 */
async function saveExportFile(blob: Blob, filename: string, fileExtension: 'xlsx' | 'docx'): Promise<'saved' | 'cancelled' | 'started'> {
  const exportFile = window.electronAPI?.app?.exportFile;
  if (exportFile) {
    const savedPath = await exportFile({
      defaultFilename: filename,
      buffer: await blob.arrayBuffer(),
      mimeType: blob.type,
      showSaveDialog: true,
      fileExtension,
      title: filename,
    });
    return savedPath ? 'saved' : 'cancelled';
  }
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.URL.revokeObjectURL(url);
  return 'started';
}

/** The one message after an export: only a save known to have happened says so. */
function exportOutcomeToast(outcome: 'saved' | 'cancelled' | 'started', savedText: string) {
  if (outcome === 'saved') toast.success(savedText);
  else if (outcome === 'started') toast.success('Download started.');
}

const EMPTY_STATUS_COUNTS: Record<BoxStatus, number> = {
  'not-commenced': 0,
  'in-progress': 0,
  review: 0,
  complete: 0,
};

export default function AuditExecution() {
  const { user, role, profile } = useAuth();
  // T-140 (finding 6): only partners and admins may delete here (electron/sqlite-authorization.cjs).
  const canDelete = canDeleteInAuditExecution(role);
  // Review comments are deleted by managers and above (review_notes, MANAGER_DELETE_TABLES).
  const canDeleteComments = canDeleteReviewNotes(role);
  const { currentEngagement, refreshEngagements } = useEngagement();
  // Fix round 4 (7): a closed assignment is read only (the main process refuses every write; engagement-locks.cjs).
  // The app's own line at the top of every screen (ClosedAssignmentNotice) says so; here nothing offers a change.
  const closed = Boolean(currentEngagement?.closed_at);
  // Fix round 4 (8): unlocking a box is for a Manager, Partner or Admin.
  const canUnlock = canUnlockBox(role);
  const { clients } = useClients();
  const { financialYears } = useFinancialYears();
  const { members: teamMembers, loading: teamMembersLoading } = useTeamMembers(currentEngagement?.id);
  
  const {
    programs: loadedPrograms,
    loading: programsLoading,
    loadFailed: programsLoadFailed,
    createProgram,
    updateProgram,
    deleteProgram,
    refetch: refetchPrograms,
  } = useAuditExecution(currentEngagement?.id || null);
  // Fix round 1 (A5): after an assignment switch the hook still holds the previous assignment's executions until the
  // new read answers; they are never shown (nor their line items and boxes), the screen shows loading instead.
  const programsStale = loadedPrograms.length > 0 && loadedPrograms[0].engagement_id !== currentEngagement?.id;
  const programs = programsStale ? NO_PROGRAMS : loadedPrograms;

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [newProgramName, setNewProgramName] = useState('');
  const [newProgramDescription, setNewProgramDescription] = useState('');
  const [newWorkpaperRef, setNewWorkpaperRef] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [evidenceDialogOpen, setEvidenceDialogOpen] = useState(false);
  const [evidenceAttachmentLevel, setEvidenceAttachmentLevel] = useState<'program' | 'section' | 'box' | null>(null);
  const [evidenceAttachmentId, setEvidenceAttachmentId] = useState<string | null>(null);
  const [evidenceAttachmentSectionId, setEvidenceAttachmentSectionId] = useState<string | null>(null);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);
  const [editProgramDialogOpen, setEditProgramDialogOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);
  const [editProgramName, setEditProgramName] = useState('');
  const [editWorkpaperRef, setEditWorkpaperRef] = useState('');
  const [editProgramDescription, setEditProgramDescription] = useState('');
  const [editSelectedMemberIds, setEditSelectedMemberIds] = useState<string[]>([]);
  const [programAssignments, setProgramAssignments] = useState<Record<string, string[]>>({});
  const [commentDialogOpen, setCommentDialogOpen] = useState(false);
  const commentOpenerRef = useRef<HTMLElement | null>(null);
  const [selectedCommentBoxId, setSelectedCommentBoxId] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  // Fix round 1 (A2): the box keeps up with typing; the list is filtered a moment later, without holding up the keys.
  const deferredSearchQuery = useDeferredValue(searchQuery);
  // Global Search landing: ?program= and ?search= once per navigation, then the sections holding a match are opened.
  const location = useLocation();
  const landingProgramId = paramFromLocation(location.search, 'program');
  const landingApplied = useRef('');
  const [landingExpand, setLandingExpand] = useState<string | null>(null);
  const [landingProgram, setLandingProgram] = useState<string | null>(null);
  const [metricsQuery, setMetricsQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showProgramDetails, setShowProgramDetails] = useState(false);
  // T-140 step 3, fix round 1: the execution's "…" button, which its menu's dialogs give focus back to, and the place in
  // the sticky toolbar where the line items' multi-select bar is shown.
  const execMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const editFromMenuRef = useRef(false);
  const [selectionSlot, setSelectionSlot] = useState<HTMLDivElement | null>(null);
  // Whether any line item is open, so one toolbar button can say "Collapse all" or "Expand all".
  const [anyExpanded, setAnyExpanded] = useState(false);
  // The Attach evidence dialog's title names its target (the box or line item) and its line names where that sits.
  const [evidenceTarget, setEvidenceTarget] = useState<{ name: string; context: string } | null>(null);
  // P1-6: the sticky toolbar's height, as a CSS variable on the page, so the open line item's header sits just under it
  // and a Global Search landing leaves room for both. One observer for the page, no per-box work.
  const pageRef = useRef<HTMLDivElement | null>(null);
  const toolbarObserver = useRef<ResizeObserver | null>(null);
  const toolbarRef = useCallback((node: HTMLDivElement | null) => {
    toolbarObserver.current?.disconnect();
    toolbarObserver.current = null;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      pageRef.current?.style.setProperty('--ae-toolbar-h', `${node.offsetHeight}px`);
    });
    observer.observe(node);
    toolbarObserver.current = observer;
  }, []);
  const [importing, setImporting] = useState(false);
  const [evidenceUploadType, setEvidenceUploadType] = useState('document');
  const [evidenceUploadRef, setEvidenceUploadRef] = useState('');
  const [evidenceUploading, setEvidenceUploading] = useState(false);
  const [pendingEvidenceFiles, setPendingEvidenceFiles] = useState<File[]>([]);
  const [addSectionDialogOpen, setAddSectionDialogOpen] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [evidenceFilter, setEvidenceFilter] = useState('');
  // T-140 (findings 13, 14, 12): each button is disabled while its call runs, so nothing is created twice.
  const [creatingProgram, setCreatingProgram] = useState(false);
  const [savingProgram, setSavingProgram] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  const [savingComment, setSavingComment] = useState(false);
  const assignmentStorageKey = currentEngagement?.id
    ? `audit_execution_assignments_${currentEngagement.id}`
    : null;
  const syncInProgressRef = useRef(false);
  const templateSyncRanRef = useRef(new Set<string>());
  const openProgramRef = useRef<string | null>(null);
  openProgramRef.current = selectedProgramId;
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  const {
    sections: loadedSections,
    sectionsFor,
    loading: sectionsLoading,
    loadFailed: sectionsLoadFailed,
    updateSectionName,
    toggleSectionApplicability,
    swapSectionOrder,
    createSection,
    deleteSection,
    refetch: refetchSections,
  } = useAuditExecutionSections(selectedProgramId);
  // T-140 (round 2, C and minor 6): only line items read for the open execution are used; while another
  // execution's list is still held (loading, or a failed read), the screen and the sync see none.
  const sectionsReady = Boolean(selectedProgramId) && sectionsFor === selectedProgramId;
  const sections = sectionsReady ? loadedSections : NO_SECTIONS;

  // T-140: unsaved box text is held in boxDrafts; it belongs to this engagement and the open execution.
  useEffect(() => {
    if (currentEngagement?.id) boxDrafts.setEngagement(currentEngagement.id);
  }, [currentEngagement?.id]);
  useEffect(() => {
    boxDrafts.setActiveProgram(selectedProgramId);
  }, [selectedProgramId]);
  const unsavedText = useUnsavedTextGuard({
    saveBox: async (boxId, payload) => {
      // T-140 (finding 4): a locked box is never written; its draft is kept and the user is told.
      const { data: current, error: readError } = await db.from('audit_program_boxes').select('id,locked,section_id,content,header').eq('id', boxId);
      if (readError) {
        console.error('Error reading box before saving:', readError);
        return 'failed';
      }
      const row = Array.isArray(current) ? current[0] : current;
      if (!row) return 'missing';
      if (isLockedValue(row.locked)) return 'locked';
      // Fix round 5 (R4-I2): saved in another window since this text was begun: nothing is written, the text is kept.
      const loaded = boxDrafts.get(boxId)?.loaded;
      if (loaded && boxChangedElsewhere(loaded, row, payload)) return 'changed';
      // T-140 (I1): a new header that another box of the line item already has is not saved; the draft is kept.
      if (payload.header) {
        const { data: siblings, error: siblingsError } = await db
          .from('audit_program_boxes')
          .select('id,header')
          .eq('section_id', row.section_id);
        if (siblingsError) return 'failed';
        const others = (siblings || []).filter((sibling) => sibling.id !== boxId).map((sibling) => String(sibling.header || ''));
        if (boxNameProblem(payload.header, others, normalizeHeader)) return 'failed';
      }
      const result = await db.from('audit_program_boxes').update(payload).eq('id', boxId);
      if (result.error) console.error('Error saving box text:', result.error);
      // Fix round 6: closed meanwhile (by someone else): said so, and the screen reads the closed state again.
      if (result.error && isClosedAssignmentError(result.error)) {
        window.dispatchEvent(new CustomEvent(ASSIGNMENT_CLOSED_EVENT));
        return 'closed';
      }
      return updateOutcome(result);
    },
    describe: (draft) => {
      const section = sections.find((item) => item.id === draft.sectionId);
      const header = normalizeHeader(draft.label);
      return section ? `${normalizeSectionName(section.name)}: ${header}` : header;
    },
    onSaved: () => {
      window.dispatchEvent(new CustomEvent('refresh-audit-execution-boxes'));
      window.dispatchEvent(new CustomEvent('refresh-audit-execution-metrics'));
    },
  });
  const importQuestion = useAskQuestion();
  // T-140 (finding 5): every delete on this screen asks in the application's own dialog first.
  const deleteAsk = useAskQuestion();
  // Fix round 4 (2): when the switch asks the unsaved-text question, the closing list must not take focus back to the
  // switcher (behind the question); the question keeps it.
  const switchAskedRef = useRef(false);
  const selectProgram = (programId: string) => {
    if (programId === selectedProgramId) return;
    switchAskedRef.current = boxDrafts.count() > 0;
    unsavedText.requestLeave(() => setSelectedProgramId(programId));
  };

  const { notes: reviewNotes, createNote, updateNote, deleteNote } = useReviewNotes(currentEngagement?.id || undefined);
  const {
    files: evidenceFiles,
    loading: evidenceLoading,
    uploadFile,
    refetch: refetchEvidence,
  } = useEvidenceFiles(currentEngagement?.id);
  const { attachments, loading: attachmentsLoading, createAttachment, deleteAttachment } = useAuditExecutionAttachments(selectedProgramId);
  // Fix rounds 1-3 (13, 9, R2-I2): one message per attach. The Vault's upload is asked to stay quiet ({ quiet: true }:
  // no toast of its own) and says what happened; this screen sums up the whole attach in one message, and a failure's
  // reason, in plain words, goes into that message. No other toast is touched.
  const uploadForAttach = async (file: File, metadata: UploadMetadata) => {
    const outcome = await uploadFile(file, metadata, { quiet: true });
    if ('message' in outcome) {
      return { uploaded: null, reason: auditExecutionErrorText(outcome.message, () => outcome.message) };
    }
    return { uploaded: outcome.file as unknown as EvidenceFile, reason: null as string | null };
  };
  // DB-29: procedure assignments are kept in engagement_records (moved once from the old localStorage key).
  const assignmentsRecord = useEngagementRecord<Record<string, string[]>>(
    currentEngagement?.id,
    'procedure_assignments',
    { legacyStorageKey: assignmentStorageKey },
  );
  const [assignmentsHydratedFor, setAssignmentsHydratedFor] = useState<string | null>(null);
  const assignmentsHydratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!assignmentStorageKey || !assignmentsRecord.loaded) {
      assignmentsHydratedRef.current = null;
      setAssignmentsHydratedFor(null);
      return;
    }
    if (assignmentsHydratedRef.current === assignmentStorageKey) return;
    assignmentsHydratedRef.current = assignmentStorageKey;
    const stored = assignmentsRecord.value;
    setProgramAssignments(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {});
    setAssignmentsHydratedFor(assignmentStorageKey);
  }, [assignmentStorageKey, assignmentsRecord.loaded, assignmentsRecord.value]);

  useRecordAutosave(
    assignmentsRecord.save,
    programAssignments,
    assignmentsHydratedFor !== null && assignmentsHydratedFor === assignmentStorageKey,
    300,
  );

  // DB-29: which programs have had their sections synced to the ICAI template, per program in engagement_records.
  const TEMPLATE_SYNC_VERSION = 'v3';
  const [templateSync, setTemplateSync] = useState<{ programId: string; version: string | null } | null>(null);
  useEffect(() => {
    const engagementId = currentEngagement?.id;
    if (!selectedProgramId || !engagementId) {
      setTemplateSync(null);
      return;
    }
    let cancelled = false;
    setTemplateSync(null);
    loadEngagementRecord<{ version?: string }>(
      { engagementId, recordType: 'template_synced', recordKey: selectedProgramId },
      {
        legacyStorageKey: `audit_execution_template_synced_${selectedProgramId}`,
        fromLegacy: (raw) => ({ version: raw }),
      },
    )
      .then((value) => {
        if (!cancelled) setTemplateSync({ programId: selectedProgramId, version: value?.version ?? null });
      })
      .catch((error) => {
        console.error('Error loading template sync state:', error);
        if (!cancelled) setTemplateSync({ programId: selectedProgramId, version: null });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProgramId, currentEngagement?.id]);

  const markTemplateSynced = useCallback(async (programId: string) => {
    const engagementId = currentEngagement?.id;
    if (!engagementId) return;
    const { error } = await saveEngagementRecord(
      { engagementId, recordType: 'template_synced', recordKey: programId },
      { version: TEMPLATE_SYNC_VERSION },
    );
    if (error) {
      console.error('Error saving template sync state:', error);
      return;
    }
    setTemplateSync((current) =>
      current && current.programId === programId ? { programId, version: TEMPLATE_SYNC_VERSION } : current,
    );
  }, [currentEngagement?.id]);

  useEffect(() => {
    if (programs.length === 0) {
      setSelectedProgramId(null);
      return;
    }
    if (!selectedProgramId || !programs.some((program) => program.id === selectedProgramId)) {
      // Coming back to the screen opens the execution that holds unsaved text, if any; a Global Search landing on
      // another execution then asks first (the landing effect below). With nothing unsaved the landing is opened.
      const withDrafts = boxDrafts.programWithDrafts();
      setSelectedProgramId((programs.find((program) => program.id === withDrafts) ?? programs.find((program) => program.id === landingProgramId) ?? programs[0]).id);
    }
  }, [programs, selectedProgramId, landingProgramId]);

  // The programme list is not emptied on an assignment switch, so the first render after one still holds the old list:
  // a list is the current one when its programmes carry this engagement's id, or (empty) once its loading was seen for it.
  const loadingSeenFor = useRef<string | null>(null);
  useEffect(() => {
    if (programsLoading) loadingSeenFor.current = currentEngagement?.id ?? null;
  }, [programsLoading, currentEngagement?.id]);
  useEffect(() => {
    setLandingProgram(landingProgramId || null);
    setLandingExpand(null);
  }, [location.key, landingProgramId]);

  useEffect(() => {
    if (programsLoading || landingApplied.current === location.key) return;
    const listIsCurrent = programs.length > 0 ? programs[0].engagement_id === currentEngagement?.id : loadingSeenFor.current === (currentEngagement?.id ?? null);
    if (!listIsCurrent) return;
    const found = landingProgramId && programs.some((program) => program.id === landingProgramId);
    landingApplied.current = location.key;
    const land = () => {
      if (found) setSelectedProgramId(landingProgramId);
      setLandingProgram(found ? landingProgramId : null);
      const wanted = searchFromLocation(location.search);
      if (wanted) setSearchQuery(wanted);
      setLandingExpand(wanted.trim().toLowerCase() || null);
    };
    // Landing on another execution is a switch of execution, so the unsaved-text question is asked first, as the
    // switcher does; "Stay" leaves the screen exactly as it is.
    const open = selectedProgramId && programs.some((program) => program.id === selectedProgramId) ? selectedProgramId : boxDrafts.programWithDrafts();
    if (found && open && landingProgramId !== open) unsavedText.requestLeave(land, () => setLandingProgram(null));
    else land();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per navigation (landingApplied); requestLeave is stable
  }, [programs, programsLoading, currentEngagement?.id, location.key, location.search, landingProgramId]);

  useEffect(() => {
    setShowProgramDetails(false);
  }, [selectedProgramId]);

  useEffect(() => {
    // Fix round 5 (R4-I3): a closed assignment is never brought in line with the template (that writes).
    if (closed) return;
    if (!selectedProgramId || sectionsLoading) return;
    if (syncInProgressRef.current) return;
    // Wait until this program's template-sync state has been read.
    if (!templateSync || templateSync.programId !== selectedProgramId) return;
    const programId = selectedProgramId;
    // T-140 (round 2, C): only line items read successfully for this execution; never an old list, and never the
    // empty list a failed read leaves (that would add all 24 template line items again).
    if (sectionsFor !== programId) return;
    if (!sections.every((section) => section.audit_program_id === programId)) return;

    const templateNames = DEFAULT_SECTION_NAMES.map((name) => name.trim());
    const templateLookup = new Map(
      templateNames.map((name) => [name.toLowerCase(), name])
    );
    const groupedTemplates = new Map<string, (typeof sections)[number][]>();
    const extraSections: (typeof sections)[number][] = [];

    const isCleaned = templateSync.version === TEMPLATE_SYNC_VERSION;

    sections.forEach((section) => {
      const normalizedName = normalizeSectionName(section.name).trim();
      const templateName = templateLookup.get(normalizedName.toLowerCase());
      if (templateName) {
        const group = groupedTemplates.get(templateName) || [];
        group.push(section);
        groupedTemplates.set(templateName, group);
      } else {
        extraSections.push(section);
      }
    });

    const duplicateGroups = Array.from(groupedTemplates.entries()).filter(
      ([, list]) => list.length > 1
    );
    const missingTemplates = templateNames.filter(
      (name) => !groupedTemplates.has(name)
    );

    const shouldRun =
      duplicateGroups.length > 0 ||
      (!isCleaned && (missingTemplates.length > 0 || extraSections.length > 0));

    // T-140 (finding 17): the sync runs at most once per execution while the screen is open, so a marker that
    // could not be saved, or line items it had to keep, never make it run again and again.
    if (templateSyncRanRef.current.has(programId)) return;

    if (!shouldRun) {
      if (!isCleaned) {
        templateSyncRanRef.current.add(programId);
        void markTemplateSynced(programId);
      }
      return;
    }

    const syncTemplateSections = async () => {
      syncInProgressRef.current = true;
      templateSyncRanRef.current.add(programId);
      try {
        if (!user) {
          toast.error('Please sign in to update the line items.');
          return;
        }

        const primaryByTemplate = new Map<string, (typeof sections)[number]>();
        const sectionsToDelete: string[] = [];

        // T-140 (finding 17): a line item is removed (as an extra, or as a duplicate of a template line item) only
        // when it holds nothing of the user's: no box with text, no attachment, no lock, no unsaved text, and only
        // when the user may delete. When these facts cannot be read, nothing is removed.
        const candidateIds = [
          ...(isCleaned ? [] : extraSections.map((section) => section.id)),
          ...duplicateGroups.flatMap(([, list]) => list.map((section) => section.id)),
        ];
        // Also kept (round 2): a line item marked not applicable or locked, a box whose status was changed, that has a
        // review comment, or that the user added or renamed. The facts are read again just before each delete, so
        // text saved meanwhile is not lost.
        const readRemovable = async (ids: string[]): Promise<Set<string>> => {
          if (ids.length === 0 || !canDelete) return new Set();
          try {
            const { data: factSections, error: factSectionsError } = await db
              .from('audit_program_sections')
              .select('id,locked,is_applicable')
              .in('id', ids);
            if (factSectionsError) throw factSectionsError;
            const { data: factBoxes, error: factBoxesError } = await db
              .from('audit_program_boxes')
              .select('id,section_id,content,locked,status,header')
              .in('section_id', ids);
            if (factBoxesError) throw factBoxesError;
            const { data: factAttachments, error: factAttachmentsError } = await db
              .from('audit_program_attachments')
              .select('section_id,box_id')
              .eq('audit_program_id', programId);
            if (factAttachmentsError) throw factAttachmentsError;
            const boxIds = (factBoxes || []).map((box) => box.id as string);
            const commentedBoxIds = new Set<string>();
            if (boxIds.length > 0 && currentEngagement?.id) {
              const { data: notes, error: notesError } = await db
                .from('review_notes')
                .select('title')
                .eq('engagement_id', currentEngagement.id);
              if (notesError) throw notesError;
              const titles = (notes || []).map((note) => String(note.title || ''));
              boxIds.forEach((id) => {
                if (titles.some((title) => title.includes(id))) commentedBoxIds.add(id);
              });
            }
            const drafts = boxDrafts.list();
            return sectionsSafeToRemove({
              candidateSectionIds: ids,
              boxes: (factBoxes || []) as SyncBox[],
              attachments: (factAttachments || []) as SyncAttachment[],
              draftSectionIds: new Set(drafts.map((draft) => draft.sectionId).filter(Boolean) as string[]),
              draftBoxIds: new Set(drafts.map((draft) => draft.boxId)),
              lockedSectionIds: new Set((factSections || []).filter((section) => isLockedValue(section.locked)).map((section) => section.id as string)),
              notApplicableSectionIds: new Set(
                (factSections || [])
                  .filter((section) => !isApplicable(section.is_applicable))
                  .map((section) => section.id as string)
              ),
              commentedBoxIds,
              standardHeaders: DEFAULT_BOX_HEADERS,
              normalize: normalizeHeader,
              canDelete,
              hasContent: (content) => !isBlankHtml(content),
            });
          } catch (factsError) {
            console.error('Error reading line items before the template sync; none is removed:', factsError);
            return new Set();
          }
        };
        const removable = await readRemovable(candidateIds);

        const deleteSectionDirect = async (sectionId: string) => {
          // Checked again just before the delete (round 2, minor 3).
          if (!(await readRemovable([sectionId])).has(sectionId)) return;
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
        };

        if (duplicateGroups.length > 0) {
          const duplicateIds = duplicateGroups.flatMap(([, list]) =>
            list.map((section) => section.id)
          );
          const { data: boxes, error } = await db
            .from('audit_program_boxes')
            .select('*')
            .in('section_id', duplicateIds);

          if (error) throw error;

          const boxesBySection = new Map<string, any[]>();
          (boxes || []).forEach((box) => {
            const list = boxesBySection.get(box.section_id) || [];
            list.push(box);
            boxesBySection.set(box.section_id, list);
          });

          for (const [templateName, list] of duplicateGroups) {
            const scored = list.map((section) => {
              const sectionBoxes = boxesBySection.get(section.id) || [];
              const score = sectionBoxes.filter(
                (box) => String(box.content || '').trim() !== ''
              ).length;
              return { section, score };
            });

            scored.sort((a, b) => {
              if (b.score !== a.score) return b.score - a.score;
              return a.section.order - b.section.order;
            });

            const primary = scored[0].section;
            primaryByTemplate.set(templateName, primary);

            const primaryBoxes = boxesBySection.get(primary.id) || [];
            const primaryByHeader = new Map<string, any>();
            primaryBoxes.forEach((box) => {
              primaryByHeader.set(normalizeHeader(box.header), box);
            });

            // Only a duplicate that holds nothing of the user's is merged away; any other stays as it is.
            const duplicates = scored.slice(1).map((item) => item.section).filter((section) => removable.has(section.id));
            for (const duplicate of duplicates) {
              const duplicateBoxes = boxesBySection.get(duplicate.id) || [];
              for (const box of duplicateBoxes) {
                const normalizedHeader = normalizeHeader(box.header);
                const targetBox = primaryByHeader.get(normalizedHeader);
                const targetContent = String(targetBox?.content || '').trim();
                const sourceContent = String(box.content || '').trim();
                if (targetBox && !targetContent && sourceContent) {
                  const { error: updateError } = await db
                    .from('audit_program_boxes')
                    .update({ content: box.content })
                    .eq('id', targetBox.id);
                  if (updateError) throw updateError;
                }
              }
              sectionsToDelete.push(duplicate.id);
            }
          }
        }

        groupedTemplates.forEach((list, templateName) => {
          if (!primaryByTemplate.has(templateName)) {
            primaryByTemplate.set(templateName, list[0]);
          }
        });

        if (!isCleaned) {
          for (const section of extraSections) {
            if (removable.has(section.id)) await deleteSectionDirect(section.id);
          }
        }

        for (const sectionId of sectionsToDelete) {
          await deleteSectionDirect(sectionId);
        }

        if (!isCleaned) {
          let nextOrder =
            sections.length > 0
              ? Math.max(...sections.map((section) => section.order)) + 1
              : 0;

          for (const templateName of missingTemplates) {
            const order = isCleaned
              ? nextOrder++
              : DEFAULT_SECTION_NAMES.indexOf(templateName);

            const { data: newSection, error: sectionError } = await db
              .from('audit_program_sections')
              .insert({
                audit_program_id: selectedProgramId,
                name: templateName,
                order,
                is_expanded: false,
                is_applicable: true,
                locked: false,
                status: 'not-commenced',
              })
              .select('id')
              .single();

            if (sectionError) throw sectionError;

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
              .insert(boxesToInsert);
            if (boxesError) throw boxesError;
          }
        }

        for (let index = 0; index < DEFAULT_SECTION_NAMES.length; index += 1) {
          const templateName = DEFAULT_SECTION_NAMES[index];
          const existingSection = primaryByTemplate.get(templateName);
          if (!existingSection) continue;

          const updates: { name?: string; order?: number } = {};
          if (existingSection.name !== templateName) {
            updates.name = templateName;
          }
          if (!isCleaned && existingSection.order !== index) {
            updates.order = index;
          }

          if (Object.keys(updates).length > 0) {
            const { error: updateError } = await db
              .from('audit_program_sections')
              .update(updates)
              .eq('id', existingSection.id);
            if (updateError) throw updateError;
          }
        }

        await refetchSections();
        await markTemplateSynced(programId);
      } catch (error) {
        console.error('Error syncing audit execution sections:', error);
        toast.error('The line items could not be brought in line with the ICAI template.');
      } finally {
        syncInProgressRef.current = false;
      }
    };

    syncTemplateSections();
  }, [closed, selectedProgramId, sections, sectionsLoading, user, refetchSections, templateSync, markTemplateSynced, canDelete, sectionsFor, currentEngagement?.id]);

  const refreshSectionMetrics = useCallback(async () => {
    if (!selectedProgramId || sections.length === 0) {
      setBoxStatusMap({});
      return;
    }

    const sectionIds = sections.map((section) => section.id);
    const normalizedSearch = searchQuery.trim().toLowerCase();
    const askedFor = selectedProgramId;

    try {
      const { data, error } = await db
        .from('audit_program_boxes')
        .select('section_id,status,header,content')
        .in('section_id', sectionIds);

      // T-140 (finding 25): a late answer for an execution no longer open is dropped.
      if (openProgramRef.current !== askedFor) return;
      if (error) throw error;

      const nextMap: Record<string, SectionBoxMetrics> = {};
      sectionIds.forEach((sectionId) => {
        nextMap[sectionId] = {
          total: 0,
          complete: 0,
          statusCounts: { ...EMPTY_STATUS_COUNTS },
          filteredCount: 0,
        };
      });

      (data || []).forEach((box) => {
        const sectionId = box.section_id as string;
        const metrics = nextMap[sectionId];
        if (!metrics) return;

        const rawStatus = (box.status as BoxStatus) || 'not-commenced';
        const status = Object.prototype.hasOwnProperty.call(EMPTY_STATUS_COUNTS, rawStatus)
          ? rawStatus
          : 'not-commenced';
        metrics.total += 1;
        metrics.statusCounts[status] = (metrics.statusCounts[status] || 0) + 1;
        if (status === 'complete') {
          metrics.complete += 1;
        }

        const matchesStatus = statusFilter === 'all' || status === statusFilter;
        if (!matchesStatus) return;

        if (!normalizedSearch) {
          metrics.filteredCount += 1;
          return;
        }

        const headerMatch = normalizeHeader(String(box.header || ''))
          .toLowerCase()
          .includes(normalizedSearch);
        const contentMatch = stripHtml(String(box.content || ''))
          .toLowerCase()
          .includes(normalizedSearch);
        if (headerMatch || contentMatch) {
          metrics.filteredCount += 1;
        }
      });

      setBoxStatusMap(nextMap);
      setMetricsQuery(normalizedSearch);
    } catch (error) {
      console.error('Error refreshing section metrics:', error);
    }
  }, [selectedProgramId, sections, searchQuery, statusFilter]);

  useEffect(() => {
    if (!selectedProgramId) return;
    const delay = searchQuery.trim() ? 250 : 0;
    const timer = setTimeout(() => {
      refreshSectionMetrics();
    }, delay);
    return () => clearTimeout(timer);
  }, [selectedProgramId, sections.length, searchQuery, statusFilter, refreshSectionMetrics]);

  useEffect(() => {
    const handler = () => refreshSectionMetrics();
    window.addEventListener('refresh-audit-execution-metrics', handler);
    return () => window.removeEventListener('refresh-audit-execution-metrics', handler);
  }, [refreshSectionMetrics]);

  const handleCreateProgram = async () => {
    // Fix round 4 (10): a second click of a double click lands on the closing window (its name already cleared); it
    // does nothing rather than say "Please enter a name".
    if (creatingProgram || !createDialogOpen) return;
    const name = cleanName(newProgramName);
    if (!name) {
      toast.error('Please enter a name for the execution.');
      return;
    }

    setCreatingProgram(true);
    const programId = await createProgram(
      name,
      newProgramDescription,
      newWorkpaperRef
    ).finally(() => setCreatingProgram(false));

    if (programId) {
      // Save member assignments for this program
      if (selectedMemberIds.length > 0) {
        setProgramAssignments(prev => ({
          ...prev,
          [programId]: selectedMemberIds,
        }));
      }
      
      setCreateDialogOpen(false);
      setNewProgramName('');
      setNewProgramDescription('');
      setNewWorkpaperRef('');
      setSelectedMemberIds([]);
      unsavedText.requestLeave(
        () => setSelectedProgramId(programId),
        () => toast.success('Execution created. Choose it from the list next to the title.', { id: 'execution-created' })
      );
    }
  };

  const handleUpdateProgram = async () => {
    if (!editingProgramId || savingProgram) return;
    const name = cleanName(editProgramName);
    if (!name) {
      toast.error('Please enter a name for the execution.');
      return;
    }

    setSavingProgram(true);
    const saved = await updateProgram(editingProgramId, {
      name,
      workpaper_reference: editWorkpaperRef,
      description: editProgramDescription,
    }).finally(() => setSavingProgram(false));
    // T-140 (finding 14): on failure the dialog stays open with what was typed; updateProgram has said why.
    if (!saved) return;

    setProgramAssignments(prev => ({
      ...prev,
      [editingProgramId]: editSelectedMemberIds,
    }));

    setEditProgramDialogOpen(false);
    setEditingProgramId(null);
    setEditProgramDescription('');
    setEditSelectedMemberIds([]);
  };

  const openEditDialog = (programId: string) => {
    const program = programs.find(p => p.id === programId);
    if (program) {
      setEditingProgramId(programId);
      setEditProgramName(program.name);
      setEditWorkpaperRef(program.workpaper_reference || '');
      setEditProgramDescription(program.description || '');
      setEditSelectedMemberIds(programAssignments[programId] || []);
      setEditProgramDialogOpen(true);
    }
  };
  const openEvidenceDialog = (
    level: 'program' | 'section' | 'box',
    id: string,
    sectionId?: string,
    target?: { name: string; lineItem?: string }
  ) => {
    // P1-5: the title names the box, line item or execution; the line under it says where that sits.
    const programName = selectedProgram?.name ?? '';
    setEvidenceTarget(
      level === 'program'
        ? { name: programName, context: '' }
        : { name: target?.name ?? '', context: contextLine([target?.lineItem, programName]) }
    );
    setEvidenceAttachmentLevel(level);
    setEvidenceAttachmentId(id);
    setEvidenceAttachmentSectionId(
      level === 'box' ? sectionId ?? null : level === 'section' ? id : null
    );
    setSelectedEvidenceIds([]);
    setEvidenceUploadType('document');
    setEvidenceUploadRef(selectedProgram?.workpaper_reference || '');
    setPendingEvidenceFiles([]);
    setEvidenceFilter('');
    setEvidenceDialogOpen(true);
  };
  const handleAttachEvidence = async () => {
    if (!user || !selectedProgramId) {
      toast.error('Please sign in and choose an execution first.');
      return;
    }
    if (!evidenceAttachmentId || !evidenceAttachmentLevel) return;
    if (selectedEvidenceIds.length === 0 && pendingEvidenceFiles.length === 0) return;

    if (evidenceAttachmentLevel === 'box' && !evidenceAttachmentSectionId) {
      toast.error('The file could not be attached because the box was not found. Please try again.');
      return;
    }

    const attachmentTarget =
      evidenceAttachmentLevel === 'section'
        ? { section_id: evidenceAttachmentId, box_id: null }
        : evidenceAttachmentLevel === 'box'
          ? { section_id: evidenceAttachmentSectionId, box_id: evidenceAttachmentId }
          : { section_id: null, box_id: null };

    setEvidenceUploading(true);
    try {
      const uploadedEvidence: typeof evidenceFiles = [];
      const notUploaded: File[] = [];
      let uploadReason: string | null = null;
      for (const file of pendingEvidenceFiles) {
        const { uploaded, reason } = await uploadForAttach(file, {
          name: file.name,
          file_type: evidenceUploadType,
          workpaper_ref: evidenceUploadRef || undefined,
        });
        if (reason) uploadReason = reason;
        if (uploaded?.id) {
          uploadedEvidence.push(uploaded);
        } else {
          notUploaded.push(file);
        }
      }

      if (uploadedEvidence.length > 0) {
        await refetchEvidence();
      }

      // T-140 (finding 20): a file already attached here is not attached again.
      const alreadyHere = attachedPathsAt(attachments, evidenceAttachmentLevel, evidenceAttachmentId);
      const allEvidenceIds = Array.from(
        new Set([...selectedEvidenceIds, ...uploadedEvidence.map((item) => item.id)])
      );
      const evidenceLookup = new Map(
        [...evidenceFiles, ...uploadedEvidence].map((file) => [file.id, file])
      );
      const failedIds: string[] = [];
      const created = await Promise.all(
        allEvidenceIds.map(async (evidenceId) => {
          const evidence = evidenceLookup.get(evidenceId);
          if (!evidence) {
            failedIds.push(evidenceId);
            return null;
          }
          if (alreadyHere.has(evidence.file_path)) return null;
          const made = await createAttachment({
            audit_program_id: selectedProgramId,
            file_name: evidence.name,
            file_type: evidence.file_type,
            file_size: evidence.file_size,
            file_path: evidence.file_path,
            uploaded_by: user.id,
            is_evidence: true,
            ...attachmentTarget,
          }, { quiet: true });
          if (!made) failedIds.push(evidenceId);
          return made;
        })
      );

      const attachedCount = created.filter(Boolean).length;
      const problem = attachProblemMessage({ attached: attachedCount, failed: failedIds.length + notUploaded.length });
      if (problem) {
        // The dialog stays open with what is left to try again.
        toast.error(problem, uploadReason ? { description: uploadReason } : undefined);
        setSelectedEvidenceIds(failedIds);
        setPendingEvidenceFiles(notUploaded);
        return;
      }
      if (attachedCount > 0) {
        const target = evidenceAttachmentLevel === 'box' ? 'the box' : evidenceAttachmentLevel === 'section' ? 'the line item' : 'the execution';
        toast.success(`Attached ${fileCount(attachedCount)} to ${target}.`);
      }
      setEvidenceDialogOpen(false);
      setSelectedEvidenceIds([]);
      setPendingEvidenceFiles([]);
    } finally {
      setEvidenceUploading(false);
    }
  };

  // T-140 (audit finding 7): removing an attachment only removes this link. The file stays in the Evidence Vault,
  // where other screens may use it; deleting files is done in the Vault.
  const handleDeleteEvidence = async (attachment: { id: string; file_path: string }) => {
    if (!(await deleteAsk.ask(deleteQuestion('attachment')))) {
      return;
    }

    await deleteAttachment(attachment.id);
  };

  // T-140 (finding 8): the eye button gets the file from the Evidence Vault's storage and downloads it, as the
  // Vault's own Download does (useEvidenceFiles.downloadFile).
  const handleOpenAttachment = async (attachment: { file_path: string; file_name: string }) => {
    try {
      const { data, error } = await storage.from('evidence').download(attachment.file_path);
      if (error || !data) {
        toast.error('This file is no longer in the Evidence Vault.');
        return;
      }
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.file_name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error opening evidence file:', error);
      toast.error('This file is no longer in the Evidence Vault.');
    }
  };

  const handleQueueEvidence = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setPendingEvidenceFiles((prev) => [...prev, ...Array.from(files)]);
  };

  const handleQuickAttachBoxEvidence = async (
    boxId: string,
    sectionId: string,
    files: FileList | null
  ) => {
    if (!user || !selectedProgramId) {
      toast.error('Please sign in and choose an execution first.');
      return;
    }
    if (!files || files.length === 0) return;
    if (!sectionId) {
      toast.error('The file could not be attached because the box was not found. Please try again.');
      return;
    }

    const uploadFiles = Array.from(files);
    setEvidenceUploading(true);
    try {
      const uploadedEvidence = [];
      let uploadReason: string | null = null;
      for (const file of uploadFiles) {
        const { uploaded, reason } = await uploadForAttach(file, {
          name: file.name,
          file_type: 'document',
          workpaper_ref: selectedProgram?.workpaper_reference || undefined,
        });
        if (reason) uploadReason = reason;
        if (uploaded?.id) {
          uploadedEvidence.push(uploaded);
        }
      }

      const created = await Promise.all(
        uploadedEvidence.map((evidence) =>
          createAttachment({
            audit_program_id: selectedProgramId,
            section_id: sectionId,
            box_id: boxId,
            file_name: evidence.name,
            file_type: evidence.file_type,
            file_size: evidence.file_size,
            file_path: evidence.file_path,
            uploaded_by: user.id,
            is_evidence: true,
          }, { quiet: true })
        )
      );

      // T-140 (M6): one honest message for the whole upload, never a success next to a failure.
      const attachedCount = created.filter(Boolean).length;
      const problem = attachProblemMessage({ attached: attachedCount, failed: uploadFiles.length - attachedCount });
      if (problem) toast.error(problem, uploadReason ? { description: uploadReason } : undefined);
      else toast.success(`Attached ${fileCount(attachedCount)} to the box.`);
    } catch (error) {
      console.error('Error uploading evidence from box:', error);
      toast.error('The files could not be uploaded. Please try again.');
    } finally {
      setEvidenceUploading(false);
    }
  };

  const handleAddSection = async () => {
    const name = newSectionName.trim();
    if (!name) {
      toast.error('Please enter a line item name.');
      return;
    }

    const normalizedName = normalizeSectionName(name).trim().toLowerCase();
    const hasDuplicate = sections.some((section) => {
      const existing = normalizeSectionName(section.name).trim().toLowerCase();
      return existing === normalizedName;
    });

    if (hasDuplicate) {
      toast.error('A line item with this name already exists.');
      return;
    }

    if (addingSection) return;
    setAddingSection(true);
    const createdId = await createSection(name).finally(() => setAddingSection(false));
    if (createdId) {
      setAddSectionDialogOpen(false);
      setNewSectionName('');
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    // T-140 (round 2, minor 4): a locked line item, or one holding a locked box, is kept, as in bulk delete.
    const { data: lockBoxes, error: lockError } = await db
      .from('audit_program_boxes')
      .select('section_id,locked')
      .eq('section_id', sectionId);
    if (lockError) {
      toast.error(isPermissionError(lockError) ? PERMISSION_MESSAGE : 'The line item could not be deleted. Please try again.');
      return;
    }
    if (splitLockedSections([sectionId], sections, (lockBoxes || []) as { section_id: string; locked?: unknown }[]).locked.length > 0) {
      toast.error('This line item is locked or holds a locked box, so it was not deleted. Unlock it first.');
      return;
    }
    await deleteSection(sectionId);
  };

  const handleDeleteProgram = async (programId: string) => {
    const unsaved = boxDrafts.list().some((draft) => draft.programId === programId);
    const question = { ...deleteQuestion('execution', { unsaved }), returnFocus: () => execMenuTriggerRef.current };
    if (!(await deleteAsk.ask(question))) return;
    await deleteProgram(programId);
  };

  const bulkDeleteSections = useCallback(
    async (requestedIds: string[]) => {
      if (requestedIds.length === 0) return;

      try {
        const { data: allBoxes, error: boxFetchError } = await db
          .from('audit_program_boxes')
          .select('id,section_id,locked')
          .in('section_id', requestedIds);

        if (boxFetchError) throw boxFetchError;

        // T-140 (finding 4): a locked line item, or one holding a locked box, is left as it is.
        const lockedIds = new Set<string>([
          ...sections.filter((section) => requestedIds.includes(section.id) && isLockedValue(section.locked)).map((section) => section.id),
          ...(allBoxes || []).filter((box) => isLockedValue(box.locked)).map((box) => box.section_id as string),
        ]);
        const sectionIds = requestedIds.filter((id) => !lockedIds.has(id));
        const skippedNote = lockedIds.size > 0
          ? ` ${lineItemCount(lockedIds.size)} skipped because ${lockedIds.size === 1 ? 'it is locked or holds' : 'they are locked or hold'} a locked box.`
          : '';
        if (sectionIds.length === 0) {
          toast.error(`Nothing was deleted.${skippedNote}`);
          return;
        }
        const boxes = (allBoxes || []).filter((box) => sectionIds.includes(box.section_id as string));

        const boxIds = boxes.map((box) => box.id);

        const attachmentDeletes = [];
        if (boxIds.length > 0) {
          attachmentDeletes.push(
            db
              .from('audit_program_attachments')
              .delete()
              .in('box_id', boxIds)
          );
        }
        attachmentDeletes.push(
          db
            .from('audit_program_attachments')
            .delete()
            .in('section_id', sectionIds)
        );

        const attachmentResults = await Promise.all(attachmentDeletes);
        attachmentResults.forEach(({ error }) => {
          if (error) throw error;
        });

        const { error: boxDeleteError } = await db
          .from('audit_program_boxes')
          .delete()
          .in('section_id', sectionIds);
        if (boxDeleteError) throw boxDeleteError;

        const { error: sectionDeleteError } = await db
          .from('audit_program_sections')
          .delete()
          .in('id', sectionIds);
        if (sectionDeleteError) throw sectionDeleteError;

        boxDrafts.clearWhere((draft) => draft.sectionId !== null && sectionIds.includes(draft.sectionId));
        await refetchSections();
        toast.success(`Deleted ${lineItemCount(sectionIds.length)}.${skippedNote}`);
      } catch (error) {
        console.error('Error deleting selected line items:', error);
        toast.error(isPermissionError(error) ? PERMISSION_MESSAGE : 'The selected line items could not be deleted. Please try again.');
        await refetchSections();
      }
    },
    [refetchSections, sections]
  );

  const statusFilterLabels: Record<string, string> = {
    all: 'All statuses',
    'not-commenced': 'Not commenced',
    'in-progress': 'In progress',
    review: 'Under review',
    complete: 'Complete',
  };

  // T-140 (finding 18): an export that fails says so in plain words.
  const handleExportBox = async (
    box: AuditExecutionBox,
    sectionName: string,
    format: 'excel' | 'word'
  ) => {
    try {
      await exportBox(box, sectionName, format);
    } catch (error) {
      console.error('Error exporting box:', error);
      toast.error('The box could not be exported. Please try again.');
    }
  };

  const exportBox = async (
    box: AuditExecutionBox,
    sectionName: string,
    format: 'excel' | 'word'
  ) => {
    if (!selectedProgramId || !selectedProgram) {
      toast.error('Choose an execution to export.');
      return;
    }

    const clientName = selectedClient?.name || 'Client';
    const financialYear = selectedYear?.display_name || financialYearDisplay;
    const engagementType = sentenceCaseArea(engagementTypeLabel(currentEngagement?.engagement_type || '')) || 'Audit';
    const programName = selectedProgram.name;
    const workpaperRef = selectedProgram.workpaper_reference || '';
    const boxHeader = normalizeHeader(box.header);
    const contentText = exportText(String(box.content || ''));
    const contentValue = contentText || 'No content provided.';
    const statusLabel = statusFilterLabels[box.status] || box.status;
    // Fix round 4 (5): the same file-name rule as the execution's export.
    const fileSafeName = exportFileName([programName, sectionName, boxHeader]);

    if (format === 'excel') {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Box export');
      const totalColumns = 4;
      const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1F4E79' } } as const;

      worksheet.columns = [
        { width: 28 },
        { width: 28 },
        { width: 28 },
        { width: 28 },
      ];

      const addMergedRow = (rowIndex: number, text: string, font?: Partial<ExcelJS.Font>) => {
        worksheet.mergeCells(rowIndex, 1, rowIndex, totalColumns);
        const cell = worksheet.getCell(rowIndex, 1);
        cell.value = text;
        cell.font = font;
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      };

      addMergedRow(1, clientName, { bold: true, color: { argb: 'C00000' }, size: 12 });
      addMergedRow(2, `${engagementType} for FY ${financialYear}`, { bold: true, size: 11 });
      addMergedRow(3, `Execution: ${programName}`, { size: 10 });
      addMergedRow(4, `Line item: ${sectionName}`, { size: 10 });
      if (workpaperRef) {
        addMergedRow(5, `Workpaper reference: ${workpaperRef}`, { size: 10 });
      }
      addMergedRow(6, `Box status: ${statusLabel}`, { size: 10 });

      const startRow = workpaperRef ? 8 : 7;
      worksheet.mergeCells(startRow, 1, startRow, totalColumns);
      const headerCell = worksheet.getCell(startRow, 1);
      headerCell.value = boxHeader;
      headerCell.font = { bold: true, color: { argb: 'FFFFFF' }, size: 11 };
      headerCell.fill = headerFill;
      headerCell.alignment = { vertical: 'middle', horizontal: 'left' };
      headerCell.border = {
        top: { style: 'thin', color: { argb: '4B5563' } },
        left: { style: 'thin', color: { argb: '4B5563' } },
        bottom: { style: 'thin', color: { argb: '4B5563' } },
        right: { style: 'thin', color: { argb: '4B5563' } },
      };

      const contentRow = startRow + 1;
      worksheet.mergeCells(contentRow, 1, contentRow + 4, totalColumns);
      const contentCell = worksheet.getCell(contentRow, 1);
      contentCell.value = contentValue;
      contentCell.alignment = { vertical: 'top', wrapText: true };
      contentCell.border = {
        top: { style: 'thin', color: { argb: '4B5563' } },
        left: { style: 'thin', color: { argb: '4B5563' } },
        bottom: { style: 'thin', color: { argb: '4B5563' } },
        right: { style: 'thin', color: { argb: '4B5563' } },
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      exportOutcomeToast(await saveExportFile(blob, `${fileSafeName}_box_export.xlsx`, 'xlsx'), 'Box exported.');
      return;
    }

    const tableBorders = {
      top: { style: BorderStyle.SINGLE, size: 1, color: '4B5563' },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: '4B5563' },
      left: { style: BorderStyle.SINGLE, size: 1, color: '4B5563' },
      right: { style: BorderStyle.SINGLE, size: 1, color: '4B5563' },
    };

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: clientName,
                  bold: true,
                  color: 'C00000',
                  size: 24,
                }),
              ],
            }),
            new Paragraph(`${engagementType} for FY ${financialYear}`),
            new Paragraph(`Execution: ${programName}`),
            new Paragraph(`Line item: ${sectionName}`),
            ...(workpaperRef ? [new Paragraph(`Workpaper reference: ${workpaperRef}`)] : []),
            new Paragraph(`Box status: ${statusLabel}`),
            new Paragraph(''),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      borders: tableBorders,
                      shading: { type: ShadingType.SOLID, color: '1F4E79' },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: boxHeader,
                              color: 'FFFFFF',
                              bold: true,
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
                new TableRow({
                  children: [
                    new TableCell({
                      borders: tableBorders,
                      children: contentValue.split('\n').map((line) => new Paragraph(line)),
                    }),
                  ],
                }),
              ],
            }),
          ],
        },
      ],
    });

    const blob = await Packer.toBlob(doc);
    exportOutcomeToast(await saveExportFile(blob, `${fileSafeName}_box_export.docx`, 'docx'), 'Box exported.');
  };

  const handleExport = async () => {
    if (!selectedProgramId) {
      toast.error('Choose an execution to export.');
      return;
    }
    if (orderedSections.length === 0) {
      toast.error('No line items to export.');
      return;
    }

    try {
      const sectionIds = orderedSections.map((section) => section.id);
      const { data: boxes, error } = await db
        .from('audit_program_boxes')
        .select('*')
        .in('section_id', sectionIds)
        .order('order', { ascending: true });

      if (error) throw error;

      const normalizedSearch = searchQuery.trim().toLowerCase();
      const sectionsMatchingSearch = new Set<string>();
      if (normalizedSearch) {
        orderedSections.forEach((section) => {
          const displayName = DEFAULT_SECTION_NAMES.includes(
            normalizeSectionName(section.name)
          )
            ? normalizeSectionName(section.name)
            : section.name;
          if (displayName.toLowerCase().includes(normalizedSearch)) {
            sectionsMatchingSearch.add(section.id);
          }
        });
      }

      const exportedBoxIds = new Set<string>();
      const boxesBySection = new Map<string, AuditExecutionBox[]>();
      const filteredCountBySection = new Map<string, number>();
      (boxes || []).forEach((box) => {
        boxesBySection.set(box.section_id, [...(boxesBySection.get(box.section_id) || []), box as AuditExecutionBox]);
        if (statusFilter !== 'all' && box.status !== statusFilter) return;

        if (normalizedSearch && !sectionsMatchingSearch.has(box.section_id)) {
          const matchesHeader = normalizeHeader(box.header)
            .toLowerCase()
            .includes(normalizedSearch);
          const matchesContent = stripHtml(String(box.content || ''))
            .toLowerCase()
            .includes(normalizedSearch);
          if (!matchesHeader && !matchesContent) return;
        }

        exportedBoxIds.add(box.id);
        filteredCountBySection.set(
          box.section_id,
          (filteredCountBySection.get(box.section_id) || 0) + 1
        );
      });

      const sectionsToExport = orderedSections.filter((section) => {
        if (!normalizedSearch && statusFilter === 'all') return true;
        const count = filteredCountBySection.get(section.id) || 0;
        return count > 0;
      });

      if (sectionsToExport.length === 0) {
        toast.error('No line items match the current filters.');
        return;
      }

      // T-140 (findings 9, I1): every box has its own column (custom boxes after the standard ones; a second box
      // with the same name is "<name> (2)"). Labels are given over all boxes of a line item, so a filter does not
      // change them; a box the filter leaves out is exported blank (a blank cell never overwrites on import).
      const layout = exportLayout(
        DEFAULT_BOX_HEADERS,
        sectionsToExport.map((section) => ({ id: section.id, boxes: boxesBySection.get(section.id) || [] })),
        (box) => (exportedBoxIds.has(box.id) ? exportText(String(box.content || '')) : ''),
        normalizeHeader
      );
      const exportHeaders = layout.headers;

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Audit Execution');
      const columnCount = exportHeaders.length + 1;

      worksheet.mergeCells(1, 1, 1, columnCount);
      const titleCell = worksheet.getCell(1, 1);
      titleCell.value = 'Audit Execution export';
      titleCell.font = { bold: true, size: 14 };
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };

      const detailsRows: Array<[string, string]> = [
        ['Execution name', selectedProgram?.name || 'N/A'],
        ['Client', selectedClient?.name || 'N/A'],
        ['Financial year', selectedYear?.display_name || financialYearDisplay],
        ['Engagement', currentEngagement?.name || 'N/A'],
        ['Engagement type', sentenceCaseArea(engagementTypeLabel(currentEngagement?.engagement_type || '')) || 'N/A'],
        ['Workpaper reference', selectedProgram?.workpaper_reference || 'N/A'],
        ['Status filter', statusFilterLabels[statusFilter] || statusFilter],
        ['Search', searchQuery || ''],
      ];

      detailsRows.forEach(([label, value]) => {
        const row = worksheet.addRow([label, value]);
        row.getCell(1).font = { bold: true };
      });

      worksheet.addRow([]);

      const headerRow = worksheet.addRow(['Section', ...exportHeaders]);
      headerRow.font = { bold: true, color: { argb: 'FF1D4ED8' } };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE8F0FF' },
      };

      sectionsToExport.forEach((section) => {
        const exportSectionName = DEFAULT_SECTION_NAMES.includes(
          normalizeSectionName(section.name)
        )
          ? normalizeSectionName(section.name)
          : section.name;
        worksheet.addRow([
          exportSectionName,
          ...(layout.rows.get(section.id) || exportHeaders.map(() => '')),
        ]);
      });

      const tableStart = headerRow.number;
      const tableEnd = worksheet.rowCount;
      for (let rowIndex = tableStart; rowIndex <= tableEnd; rowIndex += 1) {
        const row = worksheet.getRow(rowIndex);
        row.eachCell({ includeEmpty: true }, (cell) => {
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
        });
      }

      worksheet.columns.forEach((column) => {
        let maxLength = 10;
        column.eachCell?.({ includeEmpty: false }, (cell) => {
          const cellValue = cell.value ? String(cell.value) : '';
          maxLength = Math.max(maxLength, cellValue.length);
          cell.alignment = { wrapText: true, vertical: 'top' };
        });
        column.width = Math.min(maxLength + 2, 60);
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const safeName = exportFileName([selectedProgram?.name]);
      const filename = `${safeName}_${format(new Date(), 'yyyy-MM-dd')}_export.xlsx`;
      exportOutcomeToast(await saveExportFile(blob, filename, 'xlsx'), 'Execution exported.');
    } catch (error) {
      console.error('Error exporting audit execution:', error);
      toast.error('The execution could not be exported. Please try again.');
    }
  };

  const handleDownloadImportTemplate = async () => {
    if (!selectedProgramId) {
      toast.error('Choose an execution to download a template.');
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Audit Execution');
      const columnCount = DEFAULT_BOX_HEADERS.length + 1;

      worksheet.mergeCells(1, 1, 1, columnCount);
      const titleCell = worksheet.getCell(1, 1);
      titleCell.value = 'Audit Execution template';
      titleCell.font = { bold: true, size: 14 };
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };

      const detailsRows: Array<[string, string]> = [
        ['Execution name', selectedProgram?.name || 'N/A'],
        ['Client', selectedClient?.name || 'N/A'],
        ['Financial year', selectedYear?.display_name || financialYearDisplay],
        ['Engagement', currentEngagement?.name || 'N/A'],
        ['Engagement type', sentenceCaseArea(engagementTypeLabel(currentEngagement?.engagement_type || '')) || 'N/A'],
        ['Workpaper reference', selectedProgram?.workpaper_reference || 'N/A'],
      ];

      detailsRows.forEach(([label, value]) => {
        const row = worksheet.addRow([label, value]);
        row.getCell(1).font = { bold: true };
      });

      worksheet.addRow([]);

      const headerRow = worksheet.addRow(['Section', ...DEFAULT_BOX_HEADERS]);
      headerRow.font = { bold: true, color: { argb: 'FF1D4ED8' } };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE8F0FF' },
      };

      orderedSections.forEach((section) => {
        const exportSectionName = DEFAULT_SECTION_NAMES.includes(
          normalizeSectionName(section.name)
        )
          ? normalizeSectionName(section.name)
          : section.name;
        worksheet.addRow([exportSectionName, ...DEFAULT_BOX_HEADERS.map(() => '')]);
      });

      const templateTableStart = headerRow.number;
      const templateTableEnd = worksheet.rowCount;
      for (let rowIndex = templateTableStart; rowIndex <= templateTableEnd; rowIndex += 1) {
        const row = worksheet.getRow(rowIndex);
        row.eachCell({ includeEmpty: true }, (cell) => {
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
        });
      }

      worksheet.columns.forEach((column) => {
        column.width = 32;
        column.alignment = { wrapText: true, vertical: 'top' };
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const safeName = exportFileName([selectedProgram?.name]);
      const filename = `${safeName}_${format(new Date(), 'yyyy-MM-dd')}_template.xlsx`;
      exportOutcomeToast(await saveExportFile(blob, filename, 'xlsx'), 'Template saved.');
    } catch (error) {
      console.error('Error creating import template:', error);
      toast.error('The template could not be created. Please try again.');
    }
  };

  const handleImportFile = async (file: File) => {
    if (!selectedProgramId) {
      toast.error('Choose an execution to import into.');
      return;
    }
    const userId = user?.id;
    if (!userId) {
      toast.error('Please sign in to import.');
      return;
    }
    if (!isXlsxFileName(file.name)) {
      toast.error('Only Excel .xlsx files can be imported. Download the template and try again.');
      return;
    }

    setImporting(true);
    try {
      const workbook = new ExcelJS.Workbook();
      const arrayBuffer = await file.arrayBuffer();
      await workbook.xlsx.load(arrayBuffer);
      const worksheet = workbook.worksheets[0];
      if (!worksheet) {
        toast.error('No worksheet found in the file.');
        return;
      }

      let headerRowIndex = 0;
      worksheet.eachRow((row, rowNumber) => {
        const firstCell = cellText(row.getCell(1).value).trim().toLowerCase();
        if (firstCell === 'section') {
          headerRowIndex = rowNumber;
        }
      });

      if (!headerRowIndex) {
        toast.error('Template header not found. Download the template and try again.');
        return;
      }

      const headerRow = worksheet.getRow(headerRowIndex);
      // T-140 (findings 9, I1, M1): the first "Section" column names the line item; every other column is a box, read
      // with the same labels the export writes ("<name> (2)" for a second box of that name). Columns differing only
      // in case are one column.
      const headerCells: { text: string; col: number }[] = [];
      headerRow.eachCell((cell, colNumber) => {
        headerCells.push({ text: cellText(cell.value), col: colNumber });
      });
      const { sectionCol, boxColumns } = importColumns(headerCells, DEFAULT_BOX_HEADERS, normalizeHeader);

      const columnLabels = new Set(boxColumns.map((column) => column.label.toLowerCase()));
      const missingHeaders = DEFAULT_BOX_HEADERS.filter(
        (header) => !columnLabels.has(header.toLowerCase())
      );
      if (sectionCol === null || missingHeaders.length > 0) {
        toast.error('The import file does not match the template format.');
        return;
      }

      // T-140 (round 2, A): a name that two or more line items share is ambiguous; those rows are skipped.
      const ambiguous = new Map<string, { name: string; rows: number; count: number }>();

      // T-140 (audit finding 11): the whole sheet is read before anything is written. A blank cell never overwrites
      // text, the user is asked once before text (or unsaved typed text) is replaced, and every write is checked.
      // Imported text is plain text: it is escaped, never run as HTML. A later row for the same line item adds to
      // an earlier one; it does not blank it.
      const entries = new Map<string, { sectionId: string | null; rawName: string; values: Record<string, string> }>();
      for (let rowIndex = headerRowIndex + 1; rowIndex <= worksheet.rowCount; rowIndex += 1) {
        const row = worksheet.getRow(rowIndex);
        const rawSectionName = cellText(row.getCell(sectionCol).value).trim();
        if (!rawSectionName) continue;

        const normalizedName = normalizeSectionName(rawSectionName).trim().toLowerCase();
        const target = importTargetFor(rawSectionName, orderedSections, normalizeSectionName);
        if (target.kind === 'ambiguous') {
          const skipped = ambiguous.get(normalizedName) ?? { name: normalizeSectionName(rawSectionName).trim(), rows: 0, count: target.count };
          skipped.rows += 1;
          ambiguous.set(normalizedName, skipped);
          continue;
        }
        const entry = entries.get(normalizedName) ?? {
          sectionId: target.kind === 'existing' ? target.sectionId : null,
          rawName: rawSectionName,
          values: {},
        };
        boxColumns.forEach(({ label, col }) => {
          const text = cellText(row.getCell(col).value).trim();
          if (text) entry.values[label] = text;
        });
        entries.set(normalizedName, entry);
      }

      const ambiguousNote = ambiguousRowsMessage([...ambiguous.values()]);
      if (entries.size === 0) {
        toast.error(ambiguousNote || 'No line items found to import.');
        return;
      }

      type ExistingBox = { id: string; header: string; order: number; content: string | null; locked: boolean };
      const boxesBySection = new Map<string, ExistingBox[]>();
      const findBox = (sectionId: string, label: string) =>
        boxForColumn(label, boxesBySection.get(sectionId) || [], DEFAULT_BOX_HEADERS, normalizeHeader);
      const sectionBoxCounts = new Map<string, number>();
      // T-140 (finding 4): locked line items and locked boxes are left as they are, and counted.
      const lockedSectionIds = new Set(sections.filter((section) => isLockedValue(section.locked)).map((section) => section.id));
      const loadBoxes = async (sectionIds: string[]) => {
        if (sectionIds.length === 0) return;
        const { data: existingBoxes, error: boxError } = await db
          .from('audit_program_boxes')
          .select('*')
          .in('section_id', sectionIds);
        if (boxError) throw boxError;
        (existingBoxes || []).forEach((box) => {
          boxesBySection.set(box.section_id, [
            ...(boxesBySection.get(box.section_id) || []),
            { id: box.id, header: box.header, order: box.order, content: box.content, locked: isLockedValue(box.locked) },
          ]);
          sectionBoxCounts.set(
            box.section_id,
            Math.max(sectionBoxCounts.get(box.section_id) || 0, box.order + 1)
          );
        });
      };
      const planFor = (existing: ExistingBox, text: string) =>
        classifyImportWrite({ savedContent: existing.content, importedText: text, hasDraft: Boolean(boxDrafts.get(existing.id)) });

      const allEntries = Array.from(entries.values());
      await loadBoxes(allEntries.flatMap((entry) => (entry.sectionId ? [entry.sectionId] : [])));

      const replaced = new Set<string>();
      allEntries.forEach((entry) => {
        if (!entry.sectionId || lockedSectionIds.has(entry.sectionId)) return;
        Object.entries(entry.values).forEach(([header, text]) => {
          const existing = findBox(entry.sectionId as string, header);
          if (existing && !existing.locked && planFor(existing, text) === 'replace') replaced.add(existing.id);
        });
      });
      if (replaced.size > 0) {
        const agreed = await importQuestion.ask({
          description: replaceQuestion(replaced.size),
          confirm: 'Replace',
          cancel: 'Cancel',
        });
        if (!agreed) {
          toast.info('Import cancelled. Nothing was changed.');
          return;
        }
      }

      // New line items, each in its own place after the existing ones.
      const newEntries = allEntries.filter((entry) => !entry.sectionId);
      const newOrders = assignNewOrders(sections.map((section) => section.order), newEntries.length);
      let sectionsFailed = 0;
      let sectionsAdded = 0;
      for (let index = 0; index < newEntries.length; index += 1) {
        const createdId = await createSection(newEntries[index].rawName, newOrders[index]);
        if (createdId) {
          newEntries[index].sectionId = createdId;
          sectionsAdded += 1;
        } else sectionsFailed += 1;
      }
      await loadBoxes(newEntries.flatMap((entry) => (entry.sectionId ? [entry.sectionId] : [])));

      const updates: Array<{ boxId: string; content: string }> = [];
      const createPayload: Array<Record<string, unknown>> = [];
      let lockedBoxesSkipped = 0;
      let lockedSectionsSkipped = 0;
      allEntries.forEach((entry) => {
        const sectionId = entry.sectionId;
        if (!sectionId) return;
        if (lockedSectionIds.has(sectionId)) {
          // Counted only when the file would have changed something in it (M4).
          const differs = Object.entries(entry.values).some(([label, text]) => {
            const existing = findBox(sectionId, label);
            return !existing || planFor(existing, text) !== 'same';
          });
          if (differs) lockedSectionsSkipped += 1;
          return;
        }
        Object.entries(entry.values).forEach(([header, text]) => {
          const existing = findBox(sectionId, header);
          if (existing?.locked) {
            if (planFor(existing, text) !== 'same') lockedBoxesSkipped += 1;
            return;
          }
          if (existing) {
            const plan = planFor(existing, text);
            if (plan === 'write' || plan === 'replace') updates.push({ boxId: existing.id, content: plainTextToHtml(text) });
            return;
          }
          const nextOrder = sectionBoxCounts.get(sectionId) || 0;
          sectionBoxCounts.set(sectionId, nextOrder + 1);
          createPayload.push({
            section_id: sectionId,
            header,
            content: plainTextToHtml(text),
            order: nextOrder,
            status: 'not-commenced',
            locked: false,
            created_by: userId,
          });
        });
      });

      let written = 0;
      let added = 0;
      let failed = 0;
      const results = await Promise.all(
        updates.map(async ({ boxId, content }) => {
          try {
            const result = await db.from('audit_program_boxes').update({ content }).eq('id', boxId);
            if (result.error) console.error('Error importing box text:', result.error);
            return { boxId, ok: updateOutcome(result) === 'saved' };
          } catch (error) {
            console.error('Error importing box text:', error);
            return { boxId, ok: false };
          }
        })
      );
      results.forEach(({ boxId, ok }) => {
        if (ok) {
          written += 1;
          boxDrafts.clearBox(boxId); // the user agreed to replace its unsaved text
        } else {
          failed += 1;
        }
      });
      if (createPayload.length > 0) {
        try {
          const { error: createError } = await db
            .from('audit_program_boxes')
            .insert(createPayload);
          if (createError) throw createError;
          added += createPayload.length;
        } catch (error) {
          console.error('Error importing new boxes:', error);
          failed += createPayload.length;
        }
      }

      await refetchSections();
      window.dispatchEvent(new CustomEvent('refresh-audit-execution-boxes'));
      window.dispatchEvent(new CustomEvent('refresh-audit-execution-metrics'));
      const outcome = importResultMessage({ written, failed, sectionsFailed, boxesAdded: added, sectionsAdded });
      const lockedNote = lockedSkipNote(lockedBoxesSkipped, lockedSectionsSkipped);
      const text = [outcome.text, lockedNote, ambiguousNote].filter(Boolean).join(' ');
      if (outcome.ok && !ambiguousNote) toast.success(text);
      else toast.error(text);
    } catch (error) {
      console.error('Error importing audit execution:', error);
      toast.error('The import stopped because of an error. Check the line items, then try again.');
    } finally {
      setImporting(false);
    }
  };

  // Comment handling
  const handleOpenCommentDialog = (boxId: string) => {
    // Fix round 4 (10): focus goes back to the box's Comment button when the window closes.
    commentOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedCommentBoxId(boxId);
    setNewCommentText('');
    setCommentDialogOpen(true);
  };

  const handleAddComment = async () => {
    if (!selectedCommentBoxId || !currentEngagement?.id || savingComment) return;
    const text = newCommentText.trim();
    if (!text) {
      toast.error('Please type a comment.');
      return;
    }

    // Create review note linked to this box via title reference (Global Search reads "Box: " titles).
    // T-140 (finding 12): useReviewNotes says whether it worked (one message); the dialog closes only on success.
    setSavingComment(true);
    const note = await createNote({
      engagement_id: currentEngagement.id,
      title: `Box: ${selectedCommentBoxId}`,
      content: text,
      priority: 'medium',
      assigned_to: null,
    }, { successMessage: 'Comment added.' }).finally(() => setSavingComment(false));
    if (!note) {
      // useReviewNotes returns null without a message when the profile is not loaded yet (M5).
      if (!user || !profile) toast.error('The comment could not be saved.');
      return;
    }

    setNewCommentText('');
    setCommentDialogOpen(false);
  };

  const handleToggleResolveComment = async (noteId: string) => {
    const note = reviewNotes.find(n => n.id === noteId);
    if (!note) return;
    
    const isCleared = isReviewNoteCleared(note.status);
    await updateNote(noteId, {
      status: isCleared ? 'open' : REVIEW_NOTE_CLEARED_STATUS,
      resolved_at: isCleared ? null : new Date().toISOString(),
      resolved_by: isCleared ? null : user?.id,
    });
    // useReviewNotes says whether it worked (T-140, finding 12: one message, not two).
  };

  const handleDeleteComment = async (noteId: string) => {
    // Never sent for a role the main process refuses, so its message (which names the table) cannot appear.
    if (!canDeleteComments) {
      toast.error(PERMISSION_MESSAGE);
      return;
    }
    const ok = await deleteAsk.ask({
      title: 'Delete this comment?',
      description: 'The comment will be removed from this box and from Review Notes.',
      confirm: 'Delete',
      cancel: 'Cancel',
      destructive: true,
    });
    if (!ok) return;
    await deleteNote(noteId);
  };

  // Box status tracking for overall completion
  const [boxStatusMap, setBoxStatusMap] = useState<Record<string, SectionBoxMetrics>>({});

  // Landing from Global Search: once the sections' counts were made for the typed text, open the sections that match it.
  useEffect(() => {
    const wanted = landingExpand;
    if (!wanted || sectionsLoading || sections.length === 0 || metricsQuery !== wanted) return;
    if (!sections.every((section) => boxStatusMap[section.id])) return;
    if (landingProgram && (selectedProgramId !== landingProgram || sections[0]?.audit_program_id !== landingProgram)) return;
    const sectionIds = sections
      .filter((section) => {
        const name = DEFAULT_SECTION_NAMES.includes(normalizeSectionName(section.name)) ? normalizeSectionName(section.name) : section.name;
        return opensForSearch(wanted, name.toLowerCase().includes(wanted) || boxStatusMap[section.id].filteredCount > 0);
      })
      .map((section) => section.id);
    if (sectionIds.length === 0) return; // nothing matches yet: wait for boxes that arrive later (still this navigation only)
    setLandingExpand(null);
    window.dispatchEvent(new CustomEvent('expand-all-sections', { detail: { sectionIds } }));
    // Boxes render after their section opens and grow while the editors settle: keep the first matching box at the top of its scroll area for about 2 s.
    bringIntoView(() => document.querySelector('[data-box-match]'));
    // Fix round 4 (10): keyboard focus lands on that box (its text, or its first control when the text is read only),
    // not on the sidebar the search was started from.
    let tries = 0;
    const focusBox = () => {
      const box = document.querySelector('[data-box-match]');
      if (!box) {
        if ((tries += 1) < 120) requestAnimationFrame(focusBox);
        return;
      }
      const textbox = box.querySelector<HTMLElement>('[role="textbox"]');
      textbox?.focus({ preventScroll: true });
      if (document.activeElement !== textbox) box.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    };
    requestAnimationFrame(focusBox);
  }, [landingExpand, landingProgram, selectedProgramId, sections, sectionsLoading, boxStatusMap, metricsQuery]);

  // T-140 (finding 16): a stable callback that leaves the map alone when nothing changed, so a line item reporting
  // the same counts does not redraw the whole screen (and report again).
  const updateBoxStatusForSection = useCallback((sectionId: string, metrics: SectionBoxMetrics) => {
    setBoxStatusMap(prev => (sameMetrics(prev[sectionId], metrics) ? prev : {
      ...prev,
      [sectionId]: metrics,
    }));
  }, []);

  // T-140 (finding 25): counts belong to one execution; they are cleared when another is opened.
  useEffect(() => {
    setBoxStatusMap({});
  }, [selectedProgramId]);

  // Overall completion; line items marked not applicable are left out (T-140, finding 15).
  const overallCompletion = completionTotals(boxStatusMap, sections);
  // P1-1: boxes per status for the summary strip, over the same line items (they add up to the progress total).
  const boxStatusTotals = statusTotals(boxStatusMap, sections);

  // Listen for comment dialog events
  useEffect(() => {
    const handler = (e: any) => {
      handleOpenCommentDialog(e.detail.boxId);
    };
    window.addEventListener('open-comment-dialog', handler);
    return () => window.removeEventListener('open-comment-dialog', handler);
  }, []);

  // Fix round 6: a write refused because the assignment was closed meanwhile: read the assignment again, so the
  // screen turns read only at once.
  const refreshEngagementsRef = useRef(refreshEngagements);
  refreshEngagementsRef.current = refreshEngagements;
  useEffect(() => {
    const onClosed = () => void refreshEngagementsRef.current();
    window.addEventListener(ASSIGNMENT_CLOSED_EVENT, onClosed);
    return () => window.removeEventListener(ASSIGNMENT_CLOSED_EVENT, onClosed);
  }, []);

  // Fix round 6: on this screen Ctrl+S means "save", never "open Settings" (the app's global shortcut,
  // useKeyboardShortcuts, skips a key whose default is already prevented). Marked here, in the capture phase, before
  // anything else sees it; the box whose text or name has the cursor still saves (its own handler), and anywhere else
  // (a button, a read-only or locked box, a dialog) the key does nothing.
  useEffect(() => {
    const keepSaveKeyHere = (event: KeyboardEvent) => {
      if (isSaveKey(event)) event.preventDefault();
    };
    window.addEventListener('keydown', keepSaveKeyHere, true);
    return () => window.removeEventListener('keydown', keepSaveKeyHere, true);
  }, []);


  const selectedProgram = programs.find(p => p.id === selectedProgramId);
  const selectedClient = clients.find(c => c.id === currentEngagement?.client_id);
  const selectedYear = financialYears.find(
    (year) =>
      year.year_code === currentEngagement?.financial_year ||
      year.display_name === currentEngagement?.financial_year
  );
  const financialYearDisplay = selectedYear?.display_name || currentEngagement?.financial_year || 'N/A';
  const programAttachments = attachments.filter(
    (attachment) => !attachment.section_id && !attachment.box_id
  );
  const attachmentPathsForTarget = useMemo(() => {
    if (!evidenceAttachmentLevel) {
      return new Set<string>();
    }
    if (evidenceAttachmentLevel !== 'program' && !evidenceAttachmentId) {
      return new Set<string>();
    }

    const scoped = attachments.filter((attachment) => {
      if (evidenceAttachmentLevel === 'program') {
        return !attachment.section_id && !attachment.box_id;
      }
      if (evidenceAttachmentLevel === 'section') {
        return attachment.section_id === evidenceAttachmentId && !attachment.box_id;
      }
      return attachment.box_id === evidenceAttachmentId;
    });

    return new Set(scoped.map((attachment) => attachment.file_path));
  }, [attachments, evidenceAttachmentId, evidenceAttachmentLevel]);
  const orderedSections = useMemo(() => {
    const sorted = [...sections].sort((a, b) => a.order - b.order);
    // T-140 (finding 17): the template sync now keeps a duplicate line item that holds the user's work, so every
    // line item is shown; hiding one by name would hide that work.
    return sorted;
  }, [sections]);


  if (!currentEngagement) {
    return (
      <div className="flex items-center justify-center h-[400px]">
        <div className="text-center space-y-4">
          <FileText className="h-16 w-16 text-muted-foreground mx-auto" />
          <h3 className="text-lg font-semibold">No engagement selected</h3>
          <p className="text-sm text-muted-foreground">
            Select an engagement to see its executions.
          </p>
        </div>
      </div>
    );
  }

  // T-140 step 3: client, year and area once, as one muted line under the header.
  const headerLine = contextLine([
    selectedClient?.name,
    yearLabel(selectedYear?.display_name || financialYearDisplay),
    sentenceCaseArea(engagementTypeLabel(currentEngagement.engagement_type || '')),
  ]);
  const programsPending = (programsLoading || programsStale) && !programsLoadFailed;
  const noExecutions = !programsPending && !programsLoadFailed && programs.length === 0;

  return (
    <div ref={pageRef} className="ae-page mx-auto w-full max-w-6xl space-y-4">
      {unsavedText.dialog}
      {importQuestion.dialog}
      {deleteAsk.dialog}
      {/* T-140 step 3: one header. The switcher replaces the Executions panel; the "…" menu holds the selected
          execution's own actions. Switching goes through the unsaved-text question (selectProgram).
          P1-1: the shared page header; the switcher, its menu and "New execution" are all 36 px tall. */}
      <div className="space-y-0.5">
        <PageHeader
          title="Audit Execution"
          actions={
            !noExecutions && !closed ? (
              <Button className="h-9" onClick={() => setCreateDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                New execution
              </Button>
            ) : undefined
          }
        >
          {programs.length > 0 && (
            <div className="flex min-w-0 items-center gap-1">
              <Select value={selectedProgramId ?? ''} onValueChange={selectProgram}>
                <SelectTrigger className="h-9 w-[22rem] max-w-full bg-card" aria-label="Execution" title={selectedProgram?.name}>
                  <SelectValue placeholder="Choose an execution" />
                </SelectTrigger>
                <SelectContent
                  className="max-h-72 w-[22rem]"
                  onCloseAutoFocus={(event) => {
                    if (switchAskedRef.current) {
                      switchAskedRef.current = false;
                      event.preventDefault();
                    }
                  }}
                >
                  {programs.map((program) => (
                    <SelectItem key={program.id} value={program.id}>
                      {/* The workpaper reference, when there is one, tells two similar names apart. */}
                      <span className="flex min-w-0 max-w-[19rem] items-baseline gap-2" title={program.name}>
                        <span className="min-w-0 truncate">{program.name}</span>
                        {program.workpaper_reference && (
                          <span className="shrink-0 text-xs text-muted-foreground">{program.workpaper_reference}</span>
                        )}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedProgram && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={execMenuTriggerRef}
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9"
                      aria-label="Execution actions"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {!closed && (
                    <DropdownMenuItem
                      onClick={() => {
                        editFromMenuRef.current = true;
                        openEditDialog(selectedProgram.id);
                      }}
                    >
                      <Edit2 className="h-4 w-4 mr-2" />
                      Edit execution
                    </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setShowProgramDetails((prev) => !prev)}>
                      <Info className="h-4 w-4 mr-2" />
                      {showProgramDetails ? 'Hide details' : 'Details'}
                    </DropdownMenuItem>
                    {!closed && (
                    <DropdownMenuItem onClick={() => openEvidenceDialog('program', selectedProgram.id)}>
                      <Paperclip className="h-4 w-4 mr-2" />
                      Attach evidence
                    </DropdownMenuItem>
                    )}
                    {canDelete && !closed && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => void handleDeleteProgram(selectedProgram.id)}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete execution
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </PageHeader>
        {headerLine && <p className="text-sm text-muted-foreground">{headerLine}</p>}
      </div>

      {programsLoadFailed && programs.length === 0 ? (
        <LoadFailed onRetry={() => void refetchPrograms()} />
      ) : programsPending && programs.length === 0 ? (
        <ExecutionSkeleton />
      ) : noExecutions ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">No executions yet for this assignment.</p>
            {!closed && (
            <Button onClick={() => setCreateDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              New execution
            </Button>
            )}
          </CardContent>
        </Card>
      ) : selectedProgramId && selectedProgram ? (
        <>
          {/* P1-1: the summary strip. Progress with a bar whose track shows, then the boxes per status in the
              theme's status colours. Line items marked not applicable are left out of every figure. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[1.6fr_repeat(4,minmax(0,1fr))]">
            <Panel className="col-span-2 px-4 py-3 sm:col-span-4 lg:col-span-1" data-testid="execution-progress">
              <p className="text-xs text-muted-foreground">Progress</p>
              <p className="mt-0.5 text-xl font-bold leading-7 tabular-nums text-foreground">
                {boxesDoneText(overallCompletion.complete, overallCompletion.total)}
                <span className="ml-1.5 text-sm font-medium text-muted-foreground">· {overallCompletion.percentage}%</span>
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border"
                role="progressbar"
                aria-label="Boxes done"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={overallCompletion.percentage}
              >
                <div
                  className="h-full rounded-full bg-success transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${overallCompletion.percentage}%` }}
                />
              </div>
            </Panel>
            {BOX_STATUS_KEYS.map((status) => (
              <Panel key={status} className="px-4 py-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', BOX_STATUS_META[status].dotClass)} aria-hidden="true" />
                  {BOX_STATUS_META[status].label}
                </p>
                <p className="mt-0.5 text-xl font-bold leading-7 tabular-nums text-foreground">{boxStatusTotals[status]}</p>
              </Panel>
            ))}
          </div>

          {showProgramDetails && (
            // T-140 step 3, fix round 1: compact label/value pairs.
            <Card>
              <CardContent className="p-3 text-sm">
                <div className="flex items-start gap-3">
                  <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5">
                    <dt className="text-xs text-muted-foreground">Description</dt>
                    <dd className="min-w-0">
                      {selectedProgram.description ? (
                        <span className="whitespace-pre-wrap">{selectedProgram.description}</span>
                      ) : (
                        <span className="text-muted-foreground">
                          No description.{closed ? null : ' '}
                          {!closed && (
                          <button
                            type="button"
                            className="font-medium text-primary underline-offset-4 hover:underline"
                            onClick={() => openEditDialog(selectedProgram.id)}
                          >
                            Edit
                          </button>
                          )}
                        </span>
                      )}
                    </dd>
                    {selectedProgram.workpaper_reference && (
                      <>
                        <dt className="text-xs text-muted-foreground">Workpaper reference</dt>
                        <dd className="min-w-0">{selectedProgram.workpaper_reference}</dd>
                      </>
                    )}
                    {programAssignments[selectedProgram.id]?.length > 0 && (
                      <>
                        <dt className="text-xs text-muted-foreground">Team</dt>
                        <dd className="flex min-w-0 flex-wrap gap-1">
                          {programAssignments[selectedProgram.id].map((memberId) => {
                            const member = teamMembers.find((m) => m.user_id === memberId);
                            return member ? (
                              <Badge key={member.user_id} variant="secondary" className="text-xs">
                                <User className="h-3 w-3 mr-1" />
                                {member.full_name}
                              </Badge>
                            ) : null;
                          })}
                        </dd>
                      </>
                    )}
                    <dt className="text-xs text-muted-foreground">Files</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-2">
                      {programAttachments.length === 0 && <span className="text-muted-foreground">None.</span>}
                      <EvidenceChips
                        attachments={programAttachments}
                        onOpen={handleOpenAttachment}
                        onRemove={canDelete && !closed ? handleDeleteEvidence : undefined}
                      />
                      {!closed && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => openEvidenceDialog('program', selectedProgram.id)}
                      >
                        <Paperclip className="h-3 w-3 mr-1" />
                        Attach evidence
                      </Button>
                      )}
                    </dd>
                  </dl>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => setShowProgramDetails(false)}
                    aria-label="Close details"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* T-140 step 3: the page scrolls as one; only this slim toolbar stays in view. "-top-6" because the
              screen's scroll area has 24 px padding, which a sticky element respects. P2-8: as wide as the content.
              Its height is read once per change (toolbarRef) for the open line item's sticky header below it. */}
          <div ref={toolbarRef} className="sticky -top-6 z-20 border-b border-border bg-background py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] max-w-sm flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search line items and boxes"
                  aria-label="Search line items and boxes"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setLandingExpand(null); }}
                  className="h-9 pl-9"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 w-[160px]" aria-label="Filter by status">
                  <Filter className="h-4 w-4 mr-2" />
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="not-commenced">Not commenced</SelectItem>
                  <SelectItem value="in-progress">In progress</SelectItem>
                  <SelectItem value="review">Under review</SelectItem>
                  <SelectItem value="complete">Complete</SelectItem>
                </SelectContent>
              </Select>
              {/* P2-8: one quiet toggle for the two (the same events as before). */}
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-9"
                onClick={() => {
                  if (anyExpanded) {
                    window.dispatchEvent(new CustomEvent('collapse-all-sections'));
                    return;
                  }
                  const allSectionIds = orderedSections.map((section) => section.id);
                  window.dispatchEvent(
                    new CustomEvent('expand-all-sections', { detail: { sectionIds: allSectionIds } })
                  );
                }}
              >
                {anyExpanded ? <ChevronsDownUp className="h-4 w-4 mr-2" /> : <ChevronsUpDown className="h-4 w-4 mr-2" />}
                {anyExpanded ? 'Collapse all' : 'Expand all'}
              </Button>
              {!closed && (
              <Button variant="outline" size="sm" className="h-9" onClick={() => setAddSectionDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Add line item
              </Button>
              )}
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9" disabled={importing}>
                    {importing ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 mr-2" />
                    )}
                    Excel
                    <ChevronDown className="h-4 w-4 ml-1 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void handleDownloadImportTemplate()} disabled={sectionsLoading}>
                    <FileText className="h-4 w-4 mr-2" />
                    Download template
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void handleExport()} disabled={sectionsLoading}>
                    <Download className="h-4 w-4 mr-2" />
                    Export
                  </DropdownMenuItem>
                  {!closed && (
                  <DropdownMenuItem onClick={() => importInputRef.current?.click()} disabled={importing}>
                    <Upload className="h-4 w-4 mr-2" />
                    Import
                  </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    handleImportFile(file);
                  }
                  event.target.value = '';
                }}
              />
            </div>
            {/* While line items are ticked, their bar is shown here (ProgramSections portals it) in place of the counts. */}
            {/* P1-1: the counts moved to the summary strip above (data-testid="execution-progress"). */}
            <div ref={setSelectionSlot} className="mt-1.5 empty:hidden" />
          </div>

          <ProgramSections
            programId={selectedProgramId}
            sections={orderedSections}
            loading={sectionsLoading}
            loadFailed={sectionsLoadFailed}
            onRetry={() => void refetchSections()}
            searchQuery={deferredSearchQuery}
            statusFilter={statusFilter}
            boxStatusMap={boxStatusMap}
            canDelete={canDelete}
            onAttachEvidence={openEvidenceDialog}
            onUploadBoxEvidence={handleQuickAttachBoxEvidence}
            attachments={attachments}
            onDeleteEvidence={handleDeleteEvidence}
            onOpenEvidence={handleOpenAttachment}
            onBoxStatusUpdate={updateBoxStatusForSection}
            onExportBox={handleExportBox}
            updateSectionName={updateSectionName}
            toggleSectionApplicability={toggleSectionApplicability}
            onSwapSectionOrder={swapSectionOrder}
            onDeleteSection={(sectionId) => handleDeleteSection(sectionId)}
            onBulkDeleteSections={bulkDeleteSections}
            reviewNotes={reviewNotes}
            selectionSlot={selectionSlot}
            onExpandedChange={setAnyExpanded}
            readOnly={closed}
            canUnlock={canUnlock}
          />
        </>
      ) : null}
      {/* Create Program Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="vera-page flex max-h-[92vh] max-w-2xl flex-col gap-3">
          <DialogHeader>
            <DialogTitle>New execution</DialogTitle>
            <DialogDescription>
              The execution starts with the standard line items, each with its boxes.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-3 overflow-y-auto scrollbar-thin px-0.5">
            {/* Show Engagement Info */}
            <div aria-label="Engagement Details" className="grid grid-cols-2 gap-3 rounded-[10px] border bg-muted/40 px-4 py-2.5 text-sm md:grid-cols-[1.4fr_1fr_1.4fr_0.8fr]">
              <div className="min-w-0">
                <span className="block text-[13px] text-muted-foreground">Client</span>
                <p className="break-words font-semibold">{selectedClient?.name || 'N/A'}</p>
              </div>
              <div className="min-w-0">
                <span className="block text-[13px] text-muted-foreground">Financial year</span>
                <p className="break-words font-semibold">{financialYearDisplay}</p>
              </div>
              <div className="min-w-0">
                <span className="block text-[13px] text-muted-foreground">Engagement</span>
                <p className="break-words font-semibold">{currentEngagement?.name || 'N/A'}</p>
              </div>
              <div className="min-w-0">
                <span className="block text-[13px] text-muted-foreground">Area</span>
                <p className="break-words font-semibold">{sentenceCaseArea(engagementTypeLabel(currentEngagement?.engagement_type || '')) || 'N/A'}</p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Execution name *</Label>
              <Input
                value={newProgramName}
                onChange={(e) => setNewProgramName(e.target.value)}
                placeholder="e.g. Year-end audit"
              />
            </div>
            <div>
              <Label>Workpaper reference</Label>
              <Input
                value={newWorkpaperRef}
                onChange={(e) => setNewWorkpaperRef(e.target.value)}
                placeholder="e.g. WP-001"
              />
            </div>
            </div>

            {/* Assign Team Members */}
            <div>
              <Label>Assign team members</Label>
              <span className="text-[13px] text-muted-foreground"> · Who will work on this execution</span>
              <div className="mt-1 max-h-[160px] divide-y overflow-y-auto scrollbar-thin rounded-[10px] border">
                {teamMembersLoading ? (
                  <div className="p-3 text-xs text-muted-foreground">Loading team members…</div>
                ) : teamMembers.length === 0 ? (
                  <div className="p-3 text-xs text-muted-foreground">
                    No team members assigned to this engagement yet.
                  </div>
                ) : (
                  teamMembers.map((member) => {
                    const isSelected = selectedMemberIds.includes(member.user_id);

                    return (
                      <div
                        key={member.user_id}
                        className="flex cursor-pointer items-center justify-between px-3 py-1.5 hover:bg-muted/50"
                        onClick={() => {
                          setSelectedMemberIds(prev =>
                            isSelected
                              ? prev.filter(id => id !== member.user_id)
                              : [...prev, member.user_id]
                          );
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-info-soft text-info-ink">
                            <User className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="text-sm font-medium">{member.full_name}</p>
                            <p className="text-xs text-muted-foreground">{member.email}</p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          readOnly
                          // Fix rounds 4-5 (10, R4-m9): the tick box is named after the person.
                          aria-label={member.full_name}
                          className="h-4 w-4 accent-primary"
                        />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                value={newProgramDescription}
                onChange={(e) => setNewProgramDescription(e.target.value)}
                placeholder="Optional description"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateDialogOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreateProgram} disabled={creatingProgram}>
              Create execution
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Program Dialog */}
      <Dialog open={editProgramDialogOpen} onOpenChange={setEditProgramDialogOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            // Opened from the execution's "…" menu: focus goes back to that button.
            const trigger = execMenuTriggerRef.current;
            if (editFromMenuRef.current && trigger?.isConnected) {
              event.preventDefault();
              trigger.focus();
            }
            editFromMenuRef.current = false;
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit execution</DialogTitle>
            <DialogDescription>Change the name, reference, description or team of this execution.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Execution name</Label>
              <Input
                value={editProgramName}
                onChange={(e) => setEditProgramName(e.target.value)}
              />
            </div>
            <div>
              <Label>Workpaper reference</Label>
              <Input
                value={editWorkpaperRef}
                onChange={(e) => setEditWorkpaperRef(e.target.value)}
                placeholder="e.g. WP-001"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                value={editProgramDescription}
                onChange={(e) => setEditProgramDescription(e.target.value)}
                placeholder="Optional description"
                rows={3}
              />
            </div>
            <div>
              <Label>Assign team members</Label>
              <p className="text-xs text-muted-foreground mb-2">
                Who will work on this execution
              </p>
              <div className="max-h-[200px] overflow-y-auto space-y-2 border rounded-lg p-3">
                {teamMembersLoading ? (
                  <div className="text-xs text-muted-foreground">Loading team members…</div>
                ) : teamMembers.length === 0 ? (
                  <div className="text-xs text-muted-foreground">
                    No team members assigned to this engagement yet.
                  </div>
                ) : (
                  teamMembers.map((member) => {
                    const isSelected = editSelectedMemberIds.includes(member.user_id);

                    return (
                      <div
                        key={member.user_id}
                        className="flex items-center justify-between p-2 hover:bg-muted/50 rounded cursor-pointer"
                        onClick={() => {
                          setEditSelectedMemberIds(prev =>
                            isSelected
                              ? prev.filter(id => id !== member.user_id)
                              : [...prev, member.user_id]
                          );
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <div className="h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center">
                            <User className="h-3 w-3" />
                          </div>
                          <div>
                            <p className="text-sm font-medium">{member.full_name}</p>
                            <p className="text-xs text-muted-foreground">{member.email}</p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          readOnly
                          aria-label={member.full_name}
                          className="h-4 w-4"
                        />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditProgramDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdateProgram} disabled={savingProgram}>
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Line Item Dialog */}
      <Dialog open={addSectionDialogOpen} onOpenChange={setAddSectionDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add line item</DialogTitle>
            <DialogDescription>
              The new line item is added after the others.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label>Line item name</Label>
            <Input
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              placeholder="e.g. Government grants"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddSection();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddSectionDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddSection} disabled={addingSection}>Add line item</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Evidence Attachment Dialog */}
      <Dialog
        open={evidenceDialogOpen}
        onOpenChange={(open) => {
          setEvidenceDialogOpen(open);
          if (!open) {
            setSelectedEvidenceIds([]);
            setPendingEvidenceFiles([]);
            setEvidenceAttachmentSectionId(null);
          }
        }}
      >
        {/* P1-5: the footer stays pinned (only the middle scrolls), so Attach is always in view, also at 1280 x 704. */}
        <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-4 overflow-hidden">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle className="leading-7">{attachDialogTitle(evidenceTarget?.name)}</DialogTitle>
            <DialogDescription>
              {evidenceTarget?.context ||
                `Choose files from the Evidence Vault, or add new files, to attach to this ${
                  evidenceAttachmentLevel === 'box' ? 'box' : evidenceAttachmentLevel === 'section' ? 'line item' : 'execution'
                }.`}
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-1">
            {/* Upload New Evidence: the app's own drop area and button, not the browser's file input. */}
            <div className="space-y-3">
              <EvidenceDropArea
                disabled={evidenceUploading}
                onFiles={handleQueueEvidence}
              />
              {/* Asked only once new files are chosen, so the first view has one decision. */}
              {pendingEvidenceFiles.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Evidence type</Label>
                    <Select value={evidenceUploadType} onValueChange={setEvidenceUploadType}>
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="document">Document</SelectItem>
                        <SelectItem value="screenshot">Screenshot</SelectItem>
                        <SelectItem value="confirmation">Confirmation</SelectItem>
                        <SelectItem value="analysis">Analysis</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Workpaper reference</Label>
                    <Input
                      value={evidenceUploadRef}
                      onChange={(e) => setEvidenceUploadRef(e.target.value)}
                      placeholder="e.g., WP-001"
                      className="h-8"
                    />
                  </div>
                </div>
              )}
                {pendingEvidenceFiles.length > 0 && (
                  <div className="rounded-[10px] border p-2 text-xs">
                    <div className="mb-1 px-1 text-muted-foreground">
                      {fileCount(pendingEvidenceFiles.length)} to upload when you attach
                    </div>
                    <div className="space-y-0.5">
                      {pendingEvidenceFiles.map((file, index) => (
                        <div key={`${file.name}-${index}`} className="flex items-center gap-2 px-1">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate">{file.name}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">{fileSizeText(file.size)}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            aria-label={`Remove ${file.name} from the list`}
                            onClick={() => {
                              setPendingEvidenceFiles((prev) =>
                                prev.filter((_, idx) => idx !== index)
                              );
                            }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {evidenceUploading && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    Uploading and attaching files…
                  </div>
                )}
            </div>
            {evidenceLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground motion-reduce:animate-none" />
              </div>
            ) : evidenceFiles.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <FileText className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>No files in the Evidence Vault yet.</p>
                <p className="text-sm mt-1">Add new files above, or upload them in the Evidence Vault.</p>
              </div>
            ) : (
              <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 text-xs font-semibold text-muted-foreground">From the Evidence Vault</p>
                {/* T-140 step 3: a small filter for a long Vault list. */}
                <div className="relative w-full sm:w-56">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    value={evidenceFilter}
                    onChange={(e) => setEvidenceFilter(e.target.value)}
                    placeholder="Filter files by name"
                    aria-label="Filter files by name"
                    className="h-8 pl-8"
                  />
                </div>
              </div>
              {/* One bordered list; each row is a label, so a click anywhere on it ticks its box (also by keyboard). */}
              <div className="divide-y overflow-hidden rounded-[10px] border">
                {evidenceFiles
                  .filter((file) => !evidenceFilter.trim() || file.name.toLowerCase().includes(evidenceFilter.trim().toLowerCase()))
                  .map((file) => {
                  const isSelected = selectedEvidenceIds.includes(file.id);
                  const alreadyAttached = attachmentPathsForTarget.has(file.file_path);
                  const checkboxId = `attach-evidence-${file.id}`;
                  return (
                    <label
                      key={file.id}
                      htmlFor={checkboxId}
                      className={cn(
                        'flex min-h-11 items-center gap-3 px-3 py-2 text-sm transition-colors duration-150 motion-reduce:transition-none',
                        alreadyAttached ? 'cursor-not-allowed' : isSelected ? 'cursor-pointer bg-accent/50' : 'cursor-pointer hover:bg-accent/40'
                      )}
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={isSelected || alreadyAttached}
                        disabled={alreadyAttached}
                        onCheckedChange={() => {
                          // T-140 (finding 20): a file already attached here cannot be attached again.
                          if (alreadyAttached) return;
                          setSelectedEvidenceIds(prev =>
                            isSelected
                              ? prev.filter(id => id !== file.id)
                              : [...prev, file.id]
                          );
                        }}
                      />
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate', alreadyAttached ? 'text-muted-foreground' : 'font-medium text-foreground')}>
                          {file.name}
                        </span>
                        {file.workpaper_ref && (
                          <span className="block text-xs text-muted-foreground">WP: {file.workpaper_ref}</span>
                        )}
                      </span>
                      {alreadyAttached ? (
                        <Badge variant="success" className="shrink-0 text-xs">Attached</Badge>
                      ) : (
                        <Badge variant="neutral" className="shrink-0 text-xs font-medium">
                          {fileTypeLabel(file.name, file.file_path)}
                        </Badge>
                      )}
                      <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        {fileSizeText(file.file_size)}
                      </span>
                    </label>
                  );
                })}
              </div>
              </div>
            )}
          </div>
          <DialogFooter className="-mx-6 shrink-0 border-t px-6 pt-4">
            <div className="flex w-full flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-muted-foreground">
                {fileCount(selectedEvidenceIds.length + pendingEvidenceFiles.length)} ready to attach
              </p>
              <Button
                variant="ghost"
                className="h-9 text-muted-foreground hover:text-foreground"
                onClick={() => navigate('/evidence')}
                disabled={evidenceUploading}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Open Evidence Vault
              </Button>
              <Button variant="outline" className="h-9" onClick={() => setEvidenceDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                className="h-9"
                onClick={handleAttachEvidence}
                disabled={(selectedEvidenceIds.length === 0 && pendingEvidenceFiles.length === 0) || evidenceUploading}
              >
                <Paperclip className="h-4 w-4 mr-2" />
                {attachButtonText(selectedEvidenceIds.length + pendingEvidenceFiles.length)}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Comment Dialog */}
      <Dialog open={commentDialogOpen} onOpenChange={setCommentDialogOpen}>
        <DialogContent
          className="max-w-2xl"
          onCloseAutoFocus={(event) => {
            const opener = commentOpenerRef.current;
            commentOpenerRef.current = null;
            if (opener?.isConnected) {
              event.preventDefault();
              opener.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Comments</DialogTitle>
            <DialogDescription>Comments on this box. They also appear in Review Notes.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Existing Comments */}
            {selectedCommentBoxId && reviewNotes.filter(note => note.title.includes(selectedCommentBoxId)).length > 0 && (
              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {reviewNotes
                  .filter(note => note.title.includes(selectedCommentBoxId))
                  .map(note => {
                    const authorName = teamMembers.find((member) => member.user_id === note.created_by)?.full_name || 'Unknown';
                    return (
                      <div key={note.id} className={cn("p-3 border rounded-lg", isReviewNoteCleared(note.status) && "opacity-60 bg-muted")}>
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="font-medium text-sm">{authorName}</span>
                              <span className="text-xs text-muted-foreground">{formatDisplayDate(note.created_at, { time: true })}</span>
                              {isReviewNoteCleared(note.status) && (
                                <Badge variant="outline" className="text-xs">Cleared</Badge>
                              )}
                              <Badge variant="outline" className="text-xs capitalize">{note.priority}</Badge>
                            </div>
                            <p className="text-sm">{note.content}</p>
                            {note.response && (
                              <div className="mt-2 p-2 bg-muted rounded text-sm">
                                <span className="font-medium">Response: </span>
                                {note.response}
                              </div>
                            )}
                          </div>
                          {!closed && (
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleResolveComment(note.id)}
                            >
                              {isReviewNoteCleared(note.status) ? 'Reopen' : 'Mark as cleared'}
                            </Button>
                            {canDeleteComments && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => handleDeleteComment(note.id)}
                            >
                              Delete
                            </Button>
                            )}
                          </div>
                          )}
                        </div>
                      </div>
                    );
                })}
              </div>
            )}
            
            {/* New Comment Input (none on a closed assignment: fix round 4, 7) */}
            {!closed && (
            <div className="space-y-2">
              <Label htmlFor="box-comment">Add a comment</Label>
              <Textarea
                id="box-comment"
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                placeholder="Type your comment"
                className="min-h-[100px]"
              />
            </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCommentDialogOpen(false)}>
              {closed ? 'Close' : 'Cancel'}
            </Button>
            {!closed && (
            <Button onClick={handleAddComment} disabled={!newCommentText.trim() || savingComment}>
              <MessageSquare className="h-4 w-4 mr-2" />
              Add comment
            </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Opens the Attach evidence dialog; `target` names the box or line item for its title (P1-5). */
type AttachEvidenceHandler = (
  level: 'program' | 'section' | 'box',
  id: string,
  sectionId?: string,
  target?: { name: string; lineItem?: string }
) => void;

// Program Sections Component
interface ProgramSectionsProps {
  programId: string;
  sections: any[];
  loading: boolean;
  searchQuery: string;
  statusFilter: string;
  boxStatusMap: Record<string, SectionBoxMetrics>;
  /** Whether the user may delete here (partners and admins); otherwise no delete control is shown. */
  canDelete: boolean;
  onAttachEvidence: AttachEvidenceHandler;
  onUploadBoxEvidence?: (boxId: string, sectionId: string, files: FileList | null) => void;
  attachments: any[];
  onDeleteEvidence: (attachment: { id: string; file_path: string }) => void;
  onOpenEvidence: (attachment: { file_path: string; file_name: string }) => void;
  onBoxStatusUpdate: (sectionId: string, metrics: SectionBoxMetrics) => void;
  onExportBox?: (box: AuditExecutionBox, sectionName: string, format: 'excel' | 'word') => void;
  /** Resolves false when the name was not saved. */
  updateSectionName: (sectionId: string, newName: string) => Promise<boolean> | void;
  toggleSectionApplicability: (sectionId: string) => void;
  onSwapSectionOrder: (firstSectionId: string, secondSectionId: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onBulkDeleteSections?: (sectionIds: string[]) => Promise<void>;
  reviewNotes: any[];
  /** Where the multi-select bar is shown (the page's sticky toolbar); without it the bar sits above the list. */
  selectionSlot?: HTMLElement | null;
  /** Told whether any line item is open, so the toolbar's one button can say "Collapse all" or "Expand all". */
  onExpandedChange?: (anyExpanded: boolean) => void;
  /** The line items could not be read: "Could not load. Try again." with this as the retry. */
  loadFailed?: boolean;
  onRetry?: () => void;
  /** Fix round 4 (7): the assignment is closed; nothing here can be changed. */
  readOnly?: boolean;
  /** Fix round 4 (8): whether this user may unlock a locked box. */
  canUnlock?: boolean;
}

function ProgramSections({ 
  programId, 
  sections, 
  loading,
  searchQuery,
  statusFilter,
  boxStatusMap,
  canDelete,
  onAttachEvidence,
  onUploadBoxEvidence,
  attachments,
  onDeleteEvidence,
  onOpenEvidence,
  onBoxStatusUpdate,
  onExportBox,
  updateSectionName,
  toggleSectionApplicability,
  onSwapSectionOrder,
  onDeleteSection,
  onBulkDeleteSections,
  reviewNotes,
  selectionSlot,
  onExpandedChange,
  loadFailed,
  onRetry,
  readOnly = false,
  canUnlock = false,
}: ProgramSectionsProps) {
  const deleteAsk = useAskQuestion();
  // Fix round 1 (A2): the page's handlers change on every page render; the line items get stable ones that call the
  // latest, so an open line item (memo) is not redrawn by unrelated changes.
  const latestHandlers = useRef({ onAttachEvidence, onUploadBoxEvidence, onDeleteEvidence, onOpenEvidence, onBoxStatusUpdate, onExportBox });
  latestHandlers.current = { onAttachEvidence, onUploadBoxEvidence, onDeleteEvidence, onOpenEvidence, onBoxStatusUpdate, onExportBox };
  const stable = useMemo(
    () => ({
      onAttachEvidence: ((...args: Parameters<AttachEvidenceHandler>) =>
        latestHandlers.current.onAttachEvidence(...args)) as AttachEvidenceHandler,
      onUploadBoxEvidence: (boxId: string, sectionId: string, files: FileList | null) =>
        latestHandlers.current.onUploadBoxEvidence?.(boxId, sectionId, files),
      onDeleteEvidence: (attachment: { id: string; file_path: string }) => latestHandlers.current.onDeleteEvidence(attachment),
      onOpenEvidence: (attachment: { file_path: string; file_name: string }) => latestHandlers.current.onOpenEvidence(attachment),
      onBoxStatusUpdate: (sectionId: string, metrics: SectionBoxMetrics) =>
        latestHandlers.current.onBoxStatusUpdate(sectionId, metrics),
      onExportBox: (box: AuditExecutionBox, sectionName: string, format: 'excel' | 'word') =>
        latestHandlers.current.onExportBox?.(box, sectionName, format),
    }),
    []
  );
  const [expandedSections, setExpandedSections] = useState<string[]>([]);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editedSectionName, setEditedSectionName] = useState('');
  // The rename open now, for a save that fails later (R2-I1).
  const editingSectionRef = useRef<string | null>(null);
  useEffect(() => {
    editingSectionRef.current = editingSectionId;
  }, [editingSectionId]);
  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
  const [pendingDeletionIds, setPendingDeletionIds] = useState<string[]>([]);
  const renamingRef = useRef(false);
  // Each row's "…" button, which the delete question gives focus back to (T-140 step 3, fix round 1).
  const rowMenuRefs = useRef(new Map<string, HTMLButtonElement>());
  // T-140: line items holding unsaved box text are marked, so they can be found when collapsed.
  const draftSectionKey = useDraftSectionKey();
  const draftSectionIds = useMemo(() => new Set(draftSectionKey ? draftSectionKey.split('|') : []), [draftSectionKey]);

  useEffect(() => {
    setSelectedSectionIds([]);
    setExpandedSections([]);
    setPendingDeletionIds([]);
  }, [programId]);

  // Listen for expand/collapse all events
  useEffect(() => {
    const handleExpandAll = (e: any) => {
      setExpandedSections(e.detail.sectionIds);
    };
    const handleCollapseAll = () => {
      setExpandedSections([]);
    };
    
    window.addEventListener('expand-all-sections', handleExpandAll);
    window.addEventListener('collapse-all-sections', handleCollapseAll);
    
    return () => {
      window.removeEventListener('expand-all-sections', handleExpandAll);
      window.removeEventListener('collapse-all-sections', handleCollapseAll);
    };
  }, []);

  const handleStartEdit = (section: any) => {
    setEditingSectionId(section.id);
    setEditedSectionName(normalizeSectionName(section.name));
  };

  const handleSaveEdit = (sectionId: string) => {
    const nextName = editedSectionName.trim();
    if (!nextName) {
      toast.error('Please enter a line item name.');
      return;
    }

    const normalizedNext = normalizeSectionName(nextName).trim().toLowerCase();
    const hasDuplicate = sections.some((section) => {
      if (section.id === sectionId) return false;
      return normalizeSectionName(section.name).trim().toLowerCase() === normalizedNext;
    });

    if (hasDuplicate) {
      toast.error('A line item with this name already exists.');
      return;
    }

    setEditingSectionId(null);
    // Fix rounds 2-3 (m-1, R2-I1): a save that fails opens the name field again with the typed name in it, but never
    // over a rename the user has started meanwhile; then the typed name is shown in a message that stays.
    void Promise.resolve(updateSectionName(sectionId, nextName)).then((saved) => {
      if (saved !== false) return;
      if (failedRenameAction(editingSectionRef.current) === 'reopen') {
        setEditedSectionName(nextName);
        setEditingSectionId(sectionId);
      } else {
        toast.error(`The new name "${nextName}" was not saved.`, {
          description: 'Rename the line item again when you have finished the one that is open.',
          duration: Infinity,
          closeButton: true,
        });
      }
    });
  };

  const handleCancelEdit = () => {
    setEditingSectionId(null);
    setEditedSectionName('');
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const pendingDeletionSet = useMemo(
    () => new Set(pendingDeletionIds),
    [pendingDeletionIds]
  );

  // Filter sections based on search query and box status
  const filteredSections = sections.filter((section) => {
    if (pendingDeletionSet.has(section.id)) {
      return false;
    }
    // Fix round 4 (3): a line item holding unsaved text stays in view (marked "Unsaved") while a search or filter is on.
    if (draftSectionIds.has(section.id)) {
      return true;
    }
    const displayName = DEFAULT_SECTION_NAMES.includes(
      normalizeSectionName(section.name)
    )
      ? normalizeSectionName(section.name)
      : section.name;
    const sectionMatchesSearch =
      normalizedSearch && displayName.toLowerCase().includes(normalizedSearch);

    if (!normalizedSearch && statusFilter === 'all') {
      return true;
    }

    const metrics = boxStatusMap[section.id];
    if (!metrics) {
      if (!normalizedSearch && statusFilter === 'all') {
        return true;
      }
      return false;
    }

    if (statusFilter !== 'all') {
      const count = metrics.statusCounts[statusFilter as BoxStatus] || 0;
      if (count === 0) return false;
    }

    if (normalizedSearch) {
      return sectionMatchesSearch || metrics.filteredCount > 0;
    }

    return metrics.filteredCount > 0;
  });

  const selecting = canDelete && !readOnly && selectedSectionIds.length > 0 && filteredSections.length > 0;
  // M10: only line items that are shown count as open, so the toolbar never says "Collapse all" with nothing open.
  const anyExpanded = filteredSections.some((section) => expandedSections.includes(section.id));
  useEffect(() => {
    onExpandedChange?.(anyExpanded);
  }, [anyExpanded, onExpandedChange]);
  useEffect(() => () => onExpandedChange?.(false), [onExpandedChange]);
  // Fix round 1 (13): a line item keeps its own number when a filter hides others.
  const positionOf = useMemo(() => new Map(sections.map((section, index) => [section.id, index + 1])), [sections]);

  if (loading) {
    return <LineItemsSkeleton />;
  }

  if (loadFailed) {
    return <LoadFailed onRetry={() => onRetry?.()} />;
  }

  const visibleSectionIds = filteredSections.map((section) => section.id);
  const allVisibleSelected =
    visibleSectionIds.length > 0 &&
    visibleSectionIds.every((id) => selectedSectionIds.includes(id));

  const toggleSectionSelection = (sectionId: string, checked: boolean | string) => {
    const isChecked = checked === true || checked === 'indeterminate';
    setSelectedSectionIds((prev) => {
      if (isChecked) {
        return prev.includes(sectionId) ? prev : [...prev, sectionId];
      }
      return prev.filter((id) => id !== sectionId);
    });
  };

  const handleToggleSelectAll = (checked: boolean | string) => {
    const isChecked = checked === true || checked === 'indeterminate';
    setSelectedSectionIds((prev) => {
      if (isChecked) {
        const merged = new Set([...prev, ...visibleSectionIds]);
        return Array.from(merged);
      }
      return prev.filter((id) => !visibleSectionIds.includes(id));
    });
  };

  const handleBulkDelete = async () => {
    if (selectedSectionIds.length === 0) return;
    // T-140 (round 2, minor 5): the question counts only what will be deleted; locked line items are kept.
    const { data: lockBoxes, error: lockError } = await db
      .from('audit_program_boxes')
      .select('section_id,locked')
      .in('section_id', selectedSectionIds);
    if (lockError) {
      toast.error(isPermissionError(lockError) ? PERMISSION_MESSAGE : 'The line items could not be deleted. Please try again.');
      return;
    }
    const { toDelete, locked } = splitLockedSections(
      selectedSectionIds,
      sections,
      (lockBoxes || []) as { section_id: string; locked?: unknown }[]
    );
    if (toDelete.length === 0) {
      toast.error('Nothing was deleted: the selected line items are locked or hold a locked box.');
      return;
    }
    const unsaved = toDelete.some((id) => draftSectionIds.has(id));
    const question = deleteQuestion('sections', { count: toDelete.length, unsaved, kept: locked.length });
    if (!(await deleteAsk.ask(question))) {
      return;
    }

    const idsToDelete = [...toDelete];
    setSelectedSectionIds([]);
    setExpandedSections((prev) => prev.filter((id) => !idsToDelete.includes(id)));
    setPendingDeletionIds((prev) => Array.from(new Set([...prev, ...idsToDelete])));

    try {
      if (onBulkDeleteSections) {
        await onBulkDeleteSections(idsToDelete);
      } else {
        for (const sectionId of idsToDelete) {
          await onDeleteSection(sectionId);
        }
      }
    } finally {
      setPendingDeletionIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));
    }
  };

  const askDeleteSection = async (sectionId: string) => {
    const ok = await deleteAsk.ask({
      ...deleteQuestion('section', { unsaved: draftSectionIds.has(sectionId) }),
      returnFocus: () => rowMenuRefs.current.get(sectionId),
    });
    if (ok) {
      setSelectedSectionIds((prev) => prev.filter((id) => id !== sectionId));
      onDeleteSection(sectionId);
    }
  };

  // T-140 step 3, fix round 1: the multi-select bar sits in the sticky toolbar (selectionSlot), in place of the counts.
  const selectionBar = selecting ? (
    <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="line-item-selection">
      <Checkbox
        checked={allVisibleSelected}
        onCheckedChange={handleToggleSelectAll}
        aria-label="Select all line items shown"
      />
      <span className="text-muted-foreground">{selectedSectionIds.length} selected</span>
      <Button size="sm" variant="outline" className="h-7" onClick={() => setSelectedSectionIds([])}>
        Clear
      </Button>
      <Button size="sm" variant="destructive" className="h-7" onClick={handleBulkDelete}>
        Delete selected ({selectedSectionIds.length})
      </Button>
    </div>
  ) : null;

  return (
    <div className="space-y-2">
      {deleteAsk.dialog}
      {selectionSlot ? selectionBar && createPortal(selectionBar, selectionSlot) : selectionBar}
      {/* P1-1: the list sits in a card. "overflow: clip" keeps the rows inside its rounded corners without making it a
          scroll area, so the open line item's header can still stick under the toolbar (P1-6). */}
      <Panel className="overflow-clip">
      <Accordion type="multiple" value={expandedSections} onValueChange={setExpandedSections}>
        {filteredSections.length === 0 ? (
          <div className="text-center py-6 text-sm text-muted-foreground">
            No line items match your filters.
          </div>
        ) : (
          filteredSections.map((section, index) => {
          // Check if section name matches search (if so, show all boxes)
          const isTemplateSection = DEFAULT_SECTION_NAMES.includes(
            normalizeSectionName(section.name)
          );
          const displayName = isTemplateSection ? normalizeSectionName(section.name) : section.name;
          const sectionMatchesSearch =
            !normalizedSearch || displayName.toLowerCase().includes(normalizedSearch);
          const isFirst = index === 0;
          const isLast = index === filteredSections.length - 1;
          const sectionAttachments = attachments.filter(
            (attachment) => attachment.section_id === section.id && !attachment.box_id
          );
          const metrics = boxStatusMap[section.id];
          const sectionLocked = isLockedValue(section.locked);
          // P1-2: a boolean, so a line item marked not applicable (SQLite gives 0) never renders a stray "0". M9: the
          // same rule as the totals (isApplicable).
          const applicable = isApplicable(section.is_applicable);
          const progress = rowProgress(metrics, applicable);
          const isOpen = expandedSections.includes(section.id);

          return (
            <AccordionItem
              key={section.id}
              value={section.id}
              className="border-b last:border-b-0"
            >
              {/* T-140 step 3: the tick box and the "…" menu sit beside the row's open/close button, not inside it,
                  so no button is nested in another and a menu choice never opens or closes the line item. Fix round 1: the
                  tick box shows on hover or focus of the row, and on every row once any line item is ticked.
                  P1-6: the open line item's header stays in view just under the toolbar while its boxes scroll. */}
              <div
                className={cn(
                  'group/row flex min-h-11 items-center gap-2 pl-3 pr-2 transition-colors duration-150 motion-reduce:transition-none',
                  // Fix round 1 (B11): a hover tint that shows in both themes.
                  isOpen ? 'sticky z-10 border-b bg-card' : 'hover:bg-accent/50'
                )}
                style={isOpen ? { top: 'calc(var(--ae-toolbar-h, 3.3125rem) - 1.5rem)' } : undefined}
              >
                {canDelete && !readOnly && (
                  <Checkbox
                    className={cn(
                      'transition-opacity duration-150 motion-reduce:transition-none',
                      selectedSectionIds.length > 0
                        ? 'opacity-100'
                        : 'opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100'
                    )}
                    checked={selectedSectionIds.includes(section.id)}
                    onCheckedChange={(checked) => toggleSectionSelection(section.id, checked)}
                    aria-label={`Select ${displayName}`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  {editingSectionId === section.id ? (
                    <div className="flex items-center gap-1 py-1.5">
                      <Input
                        value={editedSectionName}
                        onChange={(e) => setEditedSectionName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveEdit(section.id);
                          } else if (e.key === 'Escape') {
                            handleCancelEdit();
                          }
                        }}
                        className="h-7 text-sm flex-1"
                        aria-label="Line item name"
                        autoFocus
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => handleSaveEdit(section.id)}
                        aria-label="Save line item name"
                      >
                        <Save className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={handleCancelEdit}
                        aria-label="Cancel renaming"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <AccordionTrigger
                      className={cn(
                        // P1-2: a 44 px row; a 2 px focus ring inside the row; the chevron in muted ink.
                        'h-11 rounded-md py-0 text-[15px] leading-6 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&>svg]:text-muted-foreground',
                        isOpen ? 'font-semibold' : 'font-medium',
                        !applicable && "cursor-not-allowed"
                      )}
                      onClick={(e) => {
                        // A line item marked not applicable does not open.
                        if (!applicable) {
                          e.preventDefault();
                        }
                      }}
                    >
                      <div className="flex w-full min-w-0 items-center gap-3 pr-3">
                        {/* P1-2: a muted figure instead of the blue pill. */}
                        <span className="w-6 shrink-0 text-right text-[13px] font-normal tabular-nums text-muted-foreground">
                          {positionOf.get(section.id) ?? index + 1}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 truncate text-left",
                            !applicable && "font-normal text-muted-foreground"
                          )}
                        >
                          {displayName}
                        </span>
                        {sectionLocked && (
                          <Badge variant="neutral" className="flex-shrink-0 text-xs font-medium">
                            <Lock className="mr-1 h-3 w-3" />
                            Locked
                          </Badge>
                        )}
                        {draftSectionIds.has(section.id) && (
                          <Badge variant="warning" className="flex-shrink-0 text-xs font-medium" data-testid="line-item-unsaved">
                            Unsaved
                          </Badge>
                        )}
                        <span className="ml-auto flex flex-shrink-0 items-center gap-3 pl-2 text-xs font-normal text-muted-foreground">
                          {sectionAttachments.length > 0 && <span>{fileCount(sectionAttachments.length)} attached</span>}
                          {/* P1-2: "Not applicable" without a count; "Done" when complete; else a small bar and "2 of 5". */}
                          {progress?.kind === 'not-applicable' && (
                            <Badge variant="neutral" className="text-xs font-semibold">
                              Not applicable
                            </Badge>
                          )}
                          {progress?.kind === 'done' && (
                            <Badge variant="success" className="gap-1 text-xs font-semibold">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              Done
                            </Badge>
                          )}
                          {progress?.kind === 'count' && (
                            // Fix round 1 (A1): "relative", so the sr-only words below are placed inside this row and
                            // never make the page taller than the window (which moved the shell and closed menus).
                            <span className="relative flex items-center gap-2.5 tabular-nums">
                              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border" aria-hidden="true">
                                <span className="block h-full rounded-full bg-success" style={{ width: `${progress.percent}%` }} />
                              </span>
                              <span>
                                {progress.text}
                                <span className="sr-only"> boxes done</span>
                              </span>
                            </span>
                          )}
                        </span>
                      </div>
                    </AccordionTrigger>
                  )}
                </div>
                {!readOnly && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      ref={(node) => {
                        if (node) rowMenuRefs.current.set(section.id, node);
                        else rowMenuRefs.current.delete(section.id);
                      }}
                      // P1-2: shown on hover or keyboard focus of the row (and while its menu is open); always reachable by Tab.
                      className="h-8 w-8 flex-shrink-0 text-muted-foreground opacity-0 transition-opacity duration-150 hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 data-[state=open]:opacity-100 motion-reduce:transition-none"
                      aria-label={`Actions for ${displayName}`}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(event) => {
                      // Rename puts the cursor in the name field; the menu must not take it back.
                      if (renamingRef.current) {
                        event.preventDefault();
                        renamingRef.current = false;
                      }
                    }}
                  >
                    <DropdownMenuItem
                      onClick={() => {
                        renamingRef.current = true;
                        handleStartEdit(section);
                      }}
                    >
                      <Edit2 className="h-4 w-4 mr-2" />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => toggleSectionApplicability(section.id)}>
                      {applicable ? (
                        <><X className="h-4 w-4 mr-2" />Mark as not applicable</>
                      ) : (
                        <><Check className="h-4 w-4 mr-2" />Mark as applicable</>
                      )}
                    </DropdownMenuItem>
                    {applicable && (
                      <DropdownMenuItem onClick={() => onAttachEvidence('section', section.id, undefined, { name: displayName })}>
                        <Paperclip className="h-4 w-4 mr-2" />
                        Attach evidence
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={isFirst}
                      onClick={() => {
                        const above = filteredSections[index - 1];
                        if (above) onSwapSectionOrder(section.id, above.id);
                      }}
                    >
                      <ArrowUp className="h-4 w-4 mr-2" />
                      Move up
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isLast}
                      onClick={() => {
                        const below = filteredSections[index + 1];
                        if (below) onSwapSectionOrder(section.id, below.id);
                      }}
                    >
                      <ArrowDown className="h-4 w-4 mr-2" />
                      Move down
                    </DropdownMenuItem>
                    {canDelete && !sectionLocked && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => void askDeleteSection(section.id)}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete line item
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                )}
              </div>
            {/* P1-3: the boxes sit indented under their line item, on a faint tray. */}
            <AccordionContent className="bg-muted/40 pb-4 pl-12 pr-4 pt-3">
              <SectionContent
                sectionId={section.id}
                sectionName={displayName}
                canDelete={canDelete}
                onAttachEvidence={stable.onAttachEvidence}
                onUploadBoxEvidence={onUploadBoxEvidence ? stable.onUploadBoxEvidence : undefined}
                attachments={attachments}
                onDeleteEvidence={stable.onDeleteEvidence}
                onOpenEvidence={stable.onOpenEvidence}
                onBoxStatusUpdate={stable.onBoxStatusUpdate}
                onExportBox={onExportBox ? stable.onExportBox : undefined}
                searchQuery={searchQuery}
                statusFilter={statusFilter}
                sectionMatchesSearch={sectionMatchesSearch}
                reviewNotes={reviewNotes}
                expectedBoxes={metrics?.total}
                readOnly={readOnly}
                canUnlock={canUnlock}
              />
            </AccordionContent>
          </AccordionItem>
        );
        })
      )}
    </Accordion>
      </Panel>
    </div>
  );
}

interface SectionContentProps {
  sectionId: string;
  sectionName: string;
  canDelete: boolean;
  onAttachEvidence: AttachEvidenceHandler;
  onUploadBoxEvidence?: (boxId: string, sectionId: string, files: FileList | null) => void;
  attachments: any[];
  onDeleteEvidence: (attachment: { id: string; file_path: string }) => void;
  onOpenEvidence: (attachment: { file_path: string; file_name: string }) => void;
  onBoxStatusUpdate: (sectionId: string, metrics: SectionBoxMetrics) => void;
  onExportBox?: (box: AuditExecutionBox, sectionName: string, format: 'excel' | 'word') => void;
  searchQuery: string;
  statusFilter: string;
  sectionMatchesSearch: boolean;
  reviewNotes: any[];
  /** How many boxes the line item holds, when known: the loading placeholders match it. */
  expectedBoxes?: number;
  /** Fix round 4 (7): the assignment is closed; nothing here can be changed. */
  readOnly?: boolean;
  /** Fix round 4 (8): whether this user may unlock a locked box. */
  canUnlock?: boolean;
}

// Fix round 1 (A2): a line item redraws only when its own props change; the page passes it stable handlers.
const SectionContent = memo(function SectionContent({ sectionId, sectionName, canDelete, onAttachEvidence, onUploadBoxEvidence, attachments, onDeleteEvidence, onOpenEvidence, onBoxStatusUpdate, onExportBox, searchQuery, statusFilter, sectionMatchesSearch, reviewNotes, expectedBoxes, readOnly = false, canUnlock = false }: SectionContentProps) {
  const { boxes, loading, loadFailed, updateBox, deleteBox, createBox, updateBoxStatus, toggleBoxLock, reorderBoxes, swapBoxes, readStoredBox, refreshKeepingUnsaved, refetch } = useWorkingSectionBoxes(sectionId);
  // Fix round 4 (3): boxes with unsaved text stay in view while a search or filter is on (they show "Unsaved").
  const draftKey = useSectionDraftKey(sectionId);
  const [addingBox, setAddingBox] = useState(false);
  const [newHeader, setNewHeader] = useState('');
  const [savingBox, setSavingBox] = useState(false);
  const [draggingBoxId, setDraggingBoxId] = useState<string | null>(null);
  const normalizedSearch = searchQuery.trim().toLowerCase();

  // Each box keeps the same object while its row and its comment count are unchanged, so the boxes that did not
  // change are not redrawn (fix round 1, A2).
  const boxCache = useRef(new Map<string, { source: AuditExecutionBox; count: number; value: AuditExecutionBox & { comment_count: number } }>());
  const getMemoizedBox = useMemo(() => {
    const next = new Map<string, { source: AuditExecutionBox; count: number; value: AuditExecutionBox & { comment_count: number } }>();
    boxes.forEach((box) => {
      const count = reviewNotes.filter((note) => note.title.includes(box.id)).length;
      const cached = boxCache.current.get(box.id);
      next.set(
        box.id,
        cached && cached.source === box && cached.count === count ? cached : { source: box, count, value: { ...box, comment_count: count } }
      );
    });
    boxCache.current = next;
    return (boxId: string) => next.get(boxId)?.value;
  }, [boxes, reviewNotes]);

  // Fix rounds 4-5 (3, R4-m7): a box with unsaved text is shown even when it does not match; "matched" counts only
  // the boxes that really match, for the "No boxes … match" line.
  const { filteredBoxes, matchedCount } = useMemo(() => {
    const matches = (box: AuditExecutionBox) => {
      const normalizedStatus = Object.prototype.hasOwnProperty.call(EMPTY_STATUS_COUNTS, box.status)
        ? box.status
        : 'not-commenced';
      // Status filter (always apply)
      if (statusFilter !== 'all' && normalizedStatus !== statusFilter) {
        return false;
      }
      
      // Search filter - if section name matched, show ALL boxes (skip box-level search)
      if (normalizedSearch && !sectionMatchesSearch) {
        const matchesHeader = normalizeHeader(box.header).toLowerCase().includes(normalizedSearch);
        const matchesContent = stripHtml(String(box.content || '')).toLowerCase().includes(normalizedSearch);
        if (!matchesHeader && !matchesContent) {
          return false;
        }
      }
      
      return true;
    };
    let matched = 0;
    const shown = boxes.filter((box) => {
      const ok = matches(box);
      if (ok) matched += 1;
      return ok || boxDrafts.get(box.id) !== undefined;
    });
    return { filteredBoxes: shown, matchedCount: matched };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- draftKey: re-run when boxes gain or lose unsaved text
  }, [boxes, statusFilter, normalizedSearch, sectionMatchesSearch, draftKey]);

  // Update parent component whenever box statuses change
  useEffect(() => {
    if (loading) return;
    const statusCounts = { ...EMPTY_STATUS_COUNTS };
    boxes.forEach((box) => {
      const rawStatus = box.status || 'not-commenced';
      const normalizedStatus = Object.prototype.hasOwnProperty.call(EMPTY_STATUS_COUNTS, rawStatus)
        ? rawStatus
        : 'not-commenced';
      statusCounts[normalizedStatus] = (statusCounts[normalizedStatus] || 0) + 1;
    });
    onBoxStatusUpdate(sectionId, {
      total: boxes.length,
      complete: statusCounts.complete || 0,
      statusCounts,
      filteredCount: filteredBoxes.length,
    });
  }, [boxes, loading, sectionId, onBoxStatusUpdate, filteredBoxes.length]);

  useEffect(() => {
    const handler = () => refetch();
    window.addEventListener('refresh-audit-execution-boxes', handler);
    return () => window.removeEventListener('refresh-audit-execution-boxes', handler);
  }, [refetch]);

  // Fix round 4 (1): a window that comes back into focus shows what is stored now (another window may have saved);
  // boxes with unsaved text are left as they are, and their Save checks the stored text first.
  // Fix round 5 (R4-m3): at most once every 5 s, and not for a line item that holds unsaved text.
  const refreshRef = useRef(refreshKeepingUnsaved);
  refreshRef.current = refreshKeepingUnsaved;
  const lastRefresh = useRef(0);
  useEffect(() => {
    const onFocus = () => {
      const now = Date.now();
      if (now - lastRefresh.current < 5000) return;
      if (boxDrafts.list().some((draft) => draft.sectionId === sectionId)) return;
      lastRefresh.current = now;
      void refreshRef.current();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [sectionId]);

  // T-140 (findings 13, 21): Enter adds the box; a blank name is refused; on failure the form stays open (the hook
  // has said why).
  const handleAddBox = async () => {
    if (savingBox) return;
    const header = cleanName(newHeader);
    if (!header) {
      toast.error('Please enter a name for the box.');
      return;
    }
    // T-140 (I1): two boxes of one line item never share a name, so export and import cannot mix them up.
    const nameProblem = boxNameProblem(header, boxes.map((box) => box.header), normalizeHeader);
    if (nameProblem) {
      toast.error(nameProblem);
      return;
    }
    setSavingBox(true);
    const added = await createBox(header).finally(() => setSavingBox(false));
    if (!added) return;
    setNewHeader('');
    setAddingBox(false);
  };

  // T-140 (finding 19): Move up / Move down swap with the neighbour the user sees when a filter is on.
  const visibleBoxIds = filteredBoxes.map((box) => box.id);
  const moveVisible = (boxId: string, direction: 'up' | 'down') => {
    const neighbour = visibleNeighbour(visibleBoxIds, boxId, direction);
    if (neighbour) void swapBoxes(boxId, neighbour);
  };

  // Fix round 1 (A2): the same handler functions for every box and every render; each reads the latest values here.
  const latest = useRef({ boxes, updateBox, deleteBox, updateBoxStatus, toggleBoxLock, moveVisible, onAttachEvidence, onUploadBoxEvidence, onOpenEvidence, onDeleteEvidence, onExportBox, sectionId, sectionName, readStoredBox, refreshKeepingUnsaved });
  latest.current = { boxes, updateBox, deleteBox, updateBoxStatus, toggleBoxLock, moveVisible, onAttachEvidence, onUploadBoxEvidence, onOpenEvidence, onDeleteEvidence, onExportBox, sectionId, sectionName, readStoredBox, refreshKeepingUnsaved };
  const boxHandlers = useMemo(() => {
    const find = (boxId: string) => latest.current.boxes.find((item) => item.id === boxId);
    return {
      onUpdate: (boxId: string, updates: Partial<AuditExecutionBox>, failureMessage?: string) =>
        latest.current.updateBox(boxId, updates, failureMessage),
      nameProblem: (boxId: string, name: string) =>
        boxNameProblem(
          name,
          latest.current.boxes.filter((other) => other.id !== boxId).map((other) => other.header),
          normalizeHeader
        ),
      onDelete: (boxId: string) => void latest.current.deleteBox(boxId),
      onAttach: (boxId: string) =>
        latest.current.onAttachEvidence('box', boxId, latest.current.sectionId, {
          name: normalizeHeader(find(boxId)?.header || ''),
          lineItem: latest.current.sectionName,
        }),
      onUploadFiles: (boxId: string, files: FileList | null) =>
        latest.current.onUploadBoxEvidence?.(boxId, latest.current.sectionId, files),
      onStatusChange: (boxId: string, status: BoxStatus) => void latest.current.updateBoxStatus(boxId, status),
      onToggleLock: (boxId: string) => void latest.current.toggleBoxLock(boxId),
      onCommentClick: (boxId: string) =>
        window.dispatchEvent(new CustomEvent('open-comment-dialog', { detail: { boxId } })),
      onOpenAttachment: (attachment: { file_path: string; file_name: string }) => latest.current.onOpenEvidence(attachment),
      onRemoveAttachment: (attachment: { id: string; file_path: string }) => latest.current.onDeleteEvidence(attachment),
      onExport: (boxId: string, format: 'excel' | 'word') => {
        const box = find(boxId);
        if (box) latest.current.onExportBox?.(box, latest.current.sectionName, format);
      },
      onMoveUp: (boxId: string) => latest.current.moveVisible(boxId, 'up'),
      onMoveDown: (boxId: string) => latest.current.moveVisible(boxId, 'down'),
      readStored: (boxId: string) => latest.current.readStoredBox(boxId),
      onReload: (boxId: string) => void latest.current.refreshKeepingUnsaved(boxId),
    };
  }, []);

  if (loading) {
    // Fix round 1 (B12): box-shaped placeholders, as many as the line item holds (when known), so opening it does not
    // jump from one grey slab to the boxes.
    return (
      <BoxesSkeleton
        count={expectedBoxes}
        readOnly={readOnly}
        withFiles={attachments.some((attachment) => attachment.section_id === sectionId && !attachment.box_id)}
      />
    );
  }

  if (loadFailed) {
    return <LoadFailed onRetry={() => void refetch()} />;
  }

  const sectionAttachments = attachments.filter(
    (attachment) => attachment.section_id === sectionId && !attachment.box_id
  );

  return (
    // P1-3: 12 px between boxes (was 6 px), so they read as separate sheets.
    <div className="space-y-3">
      {/* Line-item files, inside the line item (T-140 step 3): the name downloads the file. */}
      {sectionAttachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
          <span className="text-xs font-medium text-muted-foreground">Line item files:</span>
          <EvidenceChips
            attachments={sectionAttachments}
            onOpen={onOpenEvidence}
            onRemove={canDelete && !readOnly ? onDeleteEvidence : undefined}
          />
          {!readOnly && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onAttachEvidence('section', sectionId, undefined, { name: sectionName })}
            className="ml-auto h-7 text-xs"
          >
            <Paperclip className="h-3 w-3 mr-1" />
            Attach more
          </Button>
          )}
        </div>
      )}

      {matchedCount === 0 && (statusFilter !== 'all' || normalizedSearch) && (
        <div className="text-center py-4 text-sm text-muted-foreground">
          No boxes in this line item match your filters.
          {filteredBoxes.length > 0 && ' Boxes with unsaved text are still shown.'}
        </div>
      )}

      {filteredBoxes.map((box, index) => {
        const boxAttachments = attachments.filter((attachment) => attachment.box_id === box.id);
        return (
          <div
            key={box.id}
            data-box-match={normalizedSearch && stripHtml(String(box.content || '')).toLowerCase().includes(normalizedSearch) ? 'true' : undefined}
            // A Global Search landing scrolls the matching box to the top: leave room for the sticky toolbar and, under
            // it, the open line item's sticky header (44 px) plus a small gap.
            style={{ scrollMarginTop: 'calc(var(--ae-toolbar-h, 3.3125rem) + 3.5rem)' }}
            onDragOver={(e) => {
              if (draggingBoxId && draggingBoxId !== box.id) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const fromId = draggingBoxId || e.dataTransfer.getData('text/plain');
              if (fromId && fromId !== box.id) {
                reorderBoxes(fromId, box.id);
              }
              setDraggingBoxId(null);
            }}
            className="group relative"
          >
            {!isLockedValue(box.locked) && !readOnly && (
              <div
                className="absolute -left-6 top-4 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab"
                draggable
                onDragStart={(e) => {
                  setDraggingBoxId(box.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', box.id);
                }}
                title="Drag to reorder"
              >
                <GripVertical className="h-4 w-4 text-muted-foreground" />
              </div>
            )}
            <WorkingSectionBoxComponent
              box={getMemoizedBox(box.id)}
              onUpdate={boxHandlers.onUpdate}
              nameProblem={boxHandlers.nameProblem}
              onDelete={canDelete && !readOnly ? boxHandlers.onDelete : undefined}
              onAttach={boxHandlers.onAttach}
              onUploadFiles={onUploadBoxEvidence ? boxHandlers.onUploadFiles : undefined}
              onStatusChange={boxHandlers.onStatusChange}
              onToggleLock={boxHandlers.onToggleLock}
              onCommentClick={boxHandlers.onCommentClick}
              attachments={boxAttachments}
              onOpenAttachment={boxHandlers.onOpenAttachment}
              onRemoveAttachment={canDelete && !readOnly ? boxHandlers.onRemoveAttachment : undefined}
              onExport={onExportBox ? boxHandlers.onExport : undefined}
              onMoveUp={boxHandlers.onMoveUp}
              onMoveDown={boxHandlers.onMoveDown}
              isFirst={index === 0}
              isLast={index === filteredBoxes.length - 1}
              readOnly={readOnly}
              canUnlock={canUnlock}
              readStored={boxHandlers.readStored}
              onReload={boxHandlers.onReload}
            />
          </div>
        );
      })}

      {readOnly ? null : addingBox ? (
        <Card className="border-dashed">
          <CardContent className="pt-6 space-y-4">
            <div>
              <Label htmlFor={`new-box-${sectionId}`}>Box name</Label>
              <Input
                id={`new-box-${sectionId}`}
                value={newHeader}
                onChange={(e) => setNewHeader(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddBox();
                  }
                }}
                placeholder="e.g. Site visit notes"
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <Button onClick={handleAddBox} size="sm" disabled={savingBox}>
                <Plus className="h-4 w-4 mr-2" />
                Add box
              </Button>
              <Button onClick={() => setAddingBox(false)} size="sm" variant="outline">
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setAddingBox(true)}
        >
          <Plus className="h-4 w-4 mr-2" />
          Add box
        </Button>
      )}
    </div>
  );
});

/** Fix round 1 (A3): a read that failed says so plainly and offers to try again (never "No executions yet"). */
function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-[10px] border border-border bg-card px-4 py-8 text-center"
      data-testid="audit-execution-load-failed"
    >
      <p className="text-sm text-muted-foreground">Could not load. Try again.</p>
      <Button variant="outline" size="sm" className="h-9" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** Fix round 1 (B12): the boxes' places while they load, shaped like a box (header, sheet, footer). */
// Fix round 2 (7): each part has the height of the real one, so nothing moves when the boxes arrive: the line-item
// files strip (46 px) when it has files, each box at rest (174 px: header 44, sheet 78, footer 50, border 2), and the
// "Add box" button (36 px). Only a box whose long name wraps is taller than its placeholder.
function BoxesSkeleton({ count, withFiles, readOnly }: { count?: number; withFiles?: boolean; readOnly?: boolean }) {
  const shown = Math.min(Math.max(count ?? 3, 1), 20);
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading boxes">
      {withFiles && (
        <div className="flex items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
          <Skeleton className="h-7 w-48" />
        </div>
      )}
      {Array.from({ length: shown }, (_, index) => (
        <div key={index} className="rounded-[10px] border border-border bg-card">
          <div className="flex min-h-11 items-start justify-between gap-4 px-4 py-1.5">
            <Skeleton className="mt-2 h-4 w-40" />
            <Skeleton className="mt-0.5 h-7 w-[8.5rem] rounded-full" />
          </div>
          <div className="px-4">
            <Skeleton className="h-[calc(4.75rem+2px)] w-full rounded-lg" />
          </div>
          <div className="flex justify-end gap-2 px-4 pb-2.5 pt-2">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
      ))}
      {/* No "Add box" on a closed assignment (fix round 5, R4-m4). */}
      {!readOnly && <Skeleton className="h-9 w-24" />}
    </div>
  );
}

/** Fix round 1 (B12): the summary strip, the toolbar and the line-item rows while an assignment's executions load. */
function ExecutionSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[1.6fr_repeat(4,minmax(0,1fr))]">
        <Skeleton className="col-span-2 h-[5.25rem] sm:col-span-4 lg:col-span-1" />
        {BOX_STATUS_KEYS.map((status) => (
          <Skeleton key={status} className="h-[5.25rem]" />
        ))}
      </div>
      <Skeleton className="h-9 w-full max-w-sm" />
      <LineItemsSkeleton />
    </div>
  );
}

/** Fix round 1 (B12): 44 px rows like the line items, while they load. */
function LineItemsSkeleton() {
  return (
    <Panel className="overflow-clip" aria-busy="true" aria-label="Loading line items">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex h-11 items-center gap-3 border-b px-3 last:border-b-0">
          <Skeleton className="h-3 w-5" />
          <Skeleton className="h-4 w-56" />
          <Skeleton className="ml-auto h-1.5 w-16" />
          <Skeleton className="h-3 w-10" />
        </div>
      ))}
    </Panel>
  );
}

