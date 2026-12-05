import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Badge } from '@/components/ui/badge';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Lock,
  LockOpen,
  MoreHorizontal,
  Paperclip,
  MessageSquare,
  Save,
  Trash2,
  Edit2,
  X,
  Download,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AuditExecutionBox, BoxStatus, LEGACY_BOX_HEADER_MAP } from '@/types/auditExecution';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { sameAsSaved } from '@/lib/auditExecutionDrafts';
import { exportText, isBlankHtml } from '@/lib/auditExecutionImport';
import { UNLOCK_REFUSED, boxChangedElsewhere, changedElsewhereAction, deleteQuestion, isLockedValue } from '@/lib/auditExecutionRules';
import { countOf } from '@/lib/auditExecutionWording';
import { boxSaveKeyAction, isSaveKey } from '@/lib/auditExecutionKeys';
import { boxDrafts, useBoxDraft } from './boxDrafts';
import { EvidenceChips, type EvidenceChip } from './EvidenceChips';
import { useAskQuestion } from './useUnsavedTextGuard';
import { BOX_STATUS_META } from './boxStatusMeta';
import { EVIDENCE_ACCEPT } from '@/lib/auditExecutionView';
import './auditExecution.css';

// About three lines at rest; grows with the text, then scrolls inside the box.
const BOX_EDITOR_STYLE = { minHeight: '4.75rem', maxHeight: '26rem', overflowY: 'auto' } as const;
// Attach and Comment in the box footer: quiet, so the text is what stands out.
const QUIET_BUTTON = 'h-8 px-2.5 text-muted-foreground hover:text-foreground';

interface WorkingSectionBoxProps {
  box: (AuditExecutionBox & { comment_count?: number }) | undefined;
  /** Resolves true when saved; `failureMessage` replaces the generic error toast. */
  onUpdate: (boxId: string, updates: Partial<AuditExecutionBox>, failureMessage?: string) => Promise<boolean>;
  // Fix round 1 (A2): every handler takes the box id, so the line item passes the same functions to all its boxes and
  // a box redraws only when its own data changes (memo below).
  /** Why a new header cannot be used (another box of the line item has it), or null. */
  nameProblem?: (boxId: string, name: string) => string | null;
  /** Left out for a user who may not delete: the Delete item is not shown. Asked before it runs. */
  onDelete?: (boxId: string) => void;
  onAttach: (boxId: string) => void;
  onUploadFiles?: (boxId: string, files: FileList | null) => void;
  onStatusChange: (boxId: string, status: BoxStatus) => void;
  onToggleLock: (boxId: string) => void;
  onCommentClick: (boxId: string) => void;
  onExport?: (boxId: string, format: 'excel' | 'word') => void;
  /** T-140 step 3: the files attached to this box, shown inside the box under the editor. */
  attachments?: readonly EvidenceChip[];
  /** Downloads an attached file (the name on its chip). */
  onOpenAttachment?: (attachment: EvidenceChip) => void;
  /** Left out for a user who may not delete: no remove button on the chips. */
  onRemoveAttachment?: (attachment: EvidenceChip) => void;
  onMoveUp?: (boxId: string) => void;
  onMoveDown?: (boxId: string) => void;
  isFirst?: boolean;
  isLast?: boolean;
  /** Fix round 4 (7): the assignment is closed. The box can be read, exported and its comments read; nothing else. */
  readOnly?: boolean;
  /** Fix round 4 (8): whether this user may unlock a locked box (Manager and above). Locking is open to all. */
  canUnlock?: boolean;
  /** Fix round 4 (1): the box as stored now, read just before a save; null when it could not be read. */
  readStored?: (boxId: string) => Promise<{ content: unknown; header: unknown } | null>;
  /** Fix round 4 (1): shows the stored text again (after "Load the saved text"). */
  onReload?: (boxId: string) => void;
}

// T-140 step 3: status colours from the theme's tokens (no fixed colours), sentence-case labels.
const STATUS_META = BOX_STATUS_META;

const STATUS_OPTIONS: { value: BoxStatus; label: string }[] = (
  Object.keys(STATUS_META) as BoxStatus[]
).map((value) => ({ value, label: STATUS_META[value].label }));

const isValidStatus = (value: unknown): value is BoxStatus =>
  (Object.keys(STATUS_META) as BoxStatus[]).includes(value as BoxStatus);

const normalizeHeader = (value: string) =>
  LEGACY_BOX_HEADER_MAP[value.trim()] ?? value.trim();
const normalizeContent = (value: AuditExecutionBox['content'], status: BoxStatus) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (text.trim() === '0' && status === 'not-commenced') return '';
  return text;
};

/** Same props, comparing the box's files one by one (the line item filters them into a new array each time). */
function samePropsForBox(prev: WorkingSectionBoxProps, next: WorkingSectionBoxProps): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<keyof WorkingSectionBoxProps>;
  for (const key of keys) {
    if (key === 'attachments') {
      const a = prev.attachments ?? [];
      const b = next.attachments ?? [];
      if (a.length !== b.length || a.some((item, index) => item !== b[index])) return false;
    } else if (prev[key] !== next[key]) {
      return false;
    }
  }
  return true;
}

export const WorkingSectionBoxComponent = memo(WorkingSectionBox, samePropsForBox);

function WorkingSectionBox({
  box,
  onUpdate,
  nameProblem,
  onDelete,
  onAttach,
  onUploadFiles,
  onStatusChange,
  onToggleLock,
  onCommentClick,
  onExport,
  attachments = [],
  onOpenAttachment,
  onRemoveAttachment,
  onMoveUp,
  onMoveDown,
  isFirst,
  isLast,
  readOnly = false,
  canUnlock = false,
  readStored,
  onReload,
}: WorkingSectionBoxProps) {
  // Unsaved text is held above the box (boxDrafts, T-140), so it survives the box unmounting, a refetch, and a
  // change of status or lock. Saved text from the database is shown only while the box has no draft.
  const draft = useBoxDraft(box?.id);
  const savedHeader = normalizeHeader(box?.header || '');
  const savedContent = normalizeContent(box?.content, box?.status ?? 'not-commenced');
  const header = draft?.header ?? savedHeader;
  const content = draft?.content ?? savedContent;
  const headerDirty = draft?.header !== undefined;
  const contentDirty = draft?.content !== undefined;
  const [editingHeader, setEditingHeader] = useState(headerDirty);
  const [saving, setSaving] = useState(false);
  // The editor also reports its text when it loses focus; only typing (or a toolbar command) makes a draft.
  const typedRef = useRef(false);
  const markTyped = () => {
    typedRef.current = true;
  };
  // SQLite gives 1/0 (T-140, finding 4).
  const isLocked = isLockedValue(box?.locked);
  // Nothing can be written: the box is locked, or its assignment is closed (fix round 4, 7).
  const fixed = isLocked || readOnly;
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const nameFieldRef = useRef<HTMLInputElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const { ask, dialog: askDialog } = useAskQuestion();
  // Fix round 1 (13): "Saved" only on a box that holds saved text or was saved here, never on one never edited.
  const [savedHere, setSavedHere] = useState(false);
  const nameForLabels = normalizeHeader(box?.header || '');

  // Fix round 1 (B10): the shared editor takes no label, so its text area is named after the box here.
  useEffect(() => {
    const textbox = editorAreaRef.current?.querySelector<HTMLElement>('[role="textbox"]');
    textbox?.setAttribute('aria-label', nameForLabels ? `Text of ${nameForLabels}` : 'Box text');
  }, [nameForLabels]);

  useEffect(() => {
    if (!box || isLocked || readOnly) return;
    if (!isValidStatus(box.status)) {
      onStatusChange(box.id, 'not-commenced');
    }
  }, [box?.id, isLocked, readOnly, box?.status, onStatusChange]);

  if (!box) {
    return null;
  }

  const normalizedStatus = isValidStatus(box.status) ? box.status : 'not-commenced';
  const statusMeta = STATUS_META[normalizedStatus];
  const dirty = headerDirty || contentDirty;
  const boxName = normalizeHeader(box.header);

  const saveFailed = 'Could not save this box. Your text is kept; try Save again.';

  /**
   * Fix rounds 4-5 (1, R4-I1, R4-I2): before writing, the stored box is compared with what this text began from
   * (the draft's `loaded`, which no re-read of the screen moves). When another window saved it meanwhile, the user
   * chooses; only "Keep my text" writes, only "Load the saved text" drops the text (kept to copy), and "Not now", Enter,
   * Escape or closing keep the text unsaved. Resolves true when the save may go ahead.
   */
  const mayWrite = async (sending: { content?: string; header?: string }): Promise<boolean> => {
    const stored = readStored ? await readStored(box.id) : null;
    const base = draft?.loaded ?? { content: box.content ?? null, header: box.header ?? null };
    if (!stored || !boxChangedElsewhere(base, stored, sending)) return true;
    const answer = await ask({
      title: 'This box was changed elsewhere.',
      description: 'Someone saved this box in another window after you began. Choose which text to keep.',
      confirm: 'Keep my text',
      alternative: 'Load the saved text',
      cancel: 'Not now',
      returnFocus: () => editorAreaRef.current?.querySelector<HTMLElement>('[role="textbox"]'),
    });
    const action = changedElsewhereAction(answer);
    if (action === 'load-saved') {
      const mine = [headerDirty ? header : '', contentDirty ? exportText(content) : ''].filter(Boolean).join('\n\n');
      boxDrafts.clearBox(box.id);
      typedRef.current = false;
      setEditingHeader(false);
      onReload?.(box.id);
      if (mine.trim()) {
        toast.message(`Your text for "${boxName}" was not saved. Copy it from here if you need it.`, {
          description: <span className="select-text whitespace-pre-wrap">{mine}</span>,
          duration: Infinity,
          closeButton: true,
        });
      }
    }
    return action === 'save-mine';
  };

  const handleSave = async (fromButton = false) => {
    if (fixed || saving) return;
    const trimmedHeader = header.trim();
    const problem = headerDirty && trimmedHeader ? nameProblem?.(box.id, trimmedHeader) : null;
    if (problem) {
      toast.error(problem);
      return;
    }
    const sent = { content: draft?.content, header: draft?.header };
    // Only what was changed here is written (review R4-m1): a name changed elsewhere is not put back by a text save.
    const updates: Partial<AuditExecutionBox> = {};
    if (contentDirty) updates.content = content;
    if (headerDirty) updates.header = trimmedHeader || box.header;
    setSaving(true);
    if (!(await mayWrite({ content: updates.content ?? undefined, header: updates.header }))) {
      setSaving(false);
      return;
    }
    const saved = await onUpdate(box.id, updates, saveFailed);
    setSaving(false);
    if (!saved) return;
    boxDrafts.settle(box.id, sent);
    typedRef.current = false;
    setSavedHere(true);
    if (boxDrafts.get(box.id)?.header === undefined) setEditingHeader(false);
    // M7: a save started from the button (mouse or keyboard) puts the cursor back in the box's text.
    // Only while focus is still on the button (or was dropped): a user who moved on meanwhile is not pulled back.
    const active = document.activeElement;
    if (fromButton && (!active || active === document.body || active === saveButtonRef.current)) {
      editorAreaRef.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus();
    }
  };
  const handleDelete = async () => {
    if (!onDelete) return;
    const ok = await ask({
      ...deleteQuestion('box', { unsaved: headerDirty || contentDirty }),
      returnFocus: () => menuTriggerRef.current,
    });
    if (ok) onDelete(box.id);
  };

  const handleHeaderCancel = () => {
    boxDrafts.setField(box, 'header', undefined);
    setEditingHeader(false);
  };

  const handleHeaderSave = async () => {
    if (fixed) return;
    const trimmedHeader = header.trim();
    if (!trimmedHeader) {
      handleHeaderCancel();
      return;
    }
    const problem = nameProblem?.(box.id, trimmedHeader);
    if (problem) {
      toast.error(problem);
      return;
    }
    const sent = draft?.header;
    if (!(await mayWrite({ header: trimmedHeader }))) return;
    const saved = await onUpdate(box.id, { header: trimmedHeader }, saveFailed);
    if (!saved) return;
    boxDrafts.settle(box.id, { header: sent });
    setSavedHere(true);
    setEditingHeader(false);
  };

  // T-140 step 3 (fix round 1): Ctrl+S saves the box only while the cursor is in this box's own editor or name field.
  // Events from portalled dialogs and menus (React bubbles them through here) and keys on other controls are left
  // alone here (fix round 6: the page itself keeps Ctrl+S from opening Settings anywhere on this screen).
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as Node;
    const action = boxSaveKeyAction({
      saveKey: isSaveKey(event),
      insideBox: event.currentTarget.contains(target),
      inEditor: Boolean(editorAreaRef.current?.contains(target)) && (target as HTMLElement).isContentEditable === true,
      inNameField: nameFieldRef.current !== null && nameFieldRef.current === target,
      dirty,
      headerOnly: headerDirty && !contentDirty,
      locked: fixed,
    });
    if (action === 'ignore') return;
    event.preventDefault();
    event.stopPropagation();
    if (action === 'save-header') void handleHeaderSave();
    else if (action === 'save') void handleSave();
  };

  const showMoves = !readOnly && Boolean(onMoveUp || onMoveDown);
  const showDelete = !fixed && Boolean(onDelete);
  const commentCount = box.comment_count ?? 0;

  return (
    // P1-3: one header row (name, its badges, then status and lock on the right), the writing sheet, one footer row.
    // P1-4: a locked box keeps full contrast (no fade); auditExecution.css gives it a grey sheet and no format bar.
    <div
      className="ae-box relative rounded-[10px] border bg-card text-card-foreground shadow-sm"
      data-box-id={box.id}
      data-locked={isLocked ? '' : undefined}
      data-readonly={readOnly ? '' : undefined}
      data-dirty={dirty ? '' : undefined}
      onKeyDown={handleKeyDown}
    >
      {/* Fix round 1 (B9): top-aligned, so with a long name that wraps, the status, the lock and the format bar (5 px from
          the top, auditExecution.css) stay on the first line together; nothing moves when the bar shows. */}
      <div className="flex min-h-11 items-start gap-2 px-4 py-1.5">
          <div className="ae-box-title group/title min-w-0 flex-1 pt-1 text-sm leading-6">
            {editingHeader ? (
              <div className="-my-1 inline-flex items-center gap-2 align-middle">
                <Input
                  value={header}
                  onChange={(e) => {
                    const value = e.target.value;
                    boxDrafts.setField(box, 'header', value === savedHeader ? undefined : value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleHeaderSave();
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      handleHeaderCancel();
                    }
                  }}
                  ref={nameFieldRef}
                  disabled={fixed}
                  className="h-8 text-sm"
                  aria-label="Box name"
                  autoFocus
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={handleHeaderSave}
                  disabled={!headerDirty}
                  aria-label="Save box name"
                >
                  <Save className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={handleHeaderCancel}
                  aria-label="Cancel renaming"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <h4 className="inline break-words text-sm font-semibold leading-6 text-foreground">{boxName}</h4>
            )}
            {/* The badges follow the name directly; the rename pencil comes after them, so a hidden pencil leaves no gap. */}
            {dirty && (
              <Badge variant="warning" className="ml-2 align-middle text-xs" data-testid="box-unsaved">
                Unsaved
              </Badge>
            )}
            {isLocked && (
              <Badge variant="neutral" className="ml-2 align-middle text-xs">
                <Lock className="mr-1 h-3 w-3" />
                Locked
              </Badge>
            )}
            {commentCount > 0 && (
              <Badge variant="outline" className="ml-2 align-middle text-xs">
                <MessageSquare className="mr-1 h-3 w-3" aria-hidden="true" />
                {countOf(commentCount, 'comment')}
              </Badge>
            )}
            {!editingHeader && !fixed && (
              <Button
                variant="ghost"
                size="icon"
                className="ml-1 h-6 w-6 align-middle text-muted-foreground opacity-0 transition-opacity duration-150 hover:text-foreground focus-visible:opacity-100 group-hover/title:opacity-100 motion-reduce:transition-none"
                onClick={() => setEditingHeader(true)}
                aria-label={`Rename ${boxName}`}
              >
                <Edit2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          {/* Fixed width (--ae-status-w) so the format bar, placed left of it by auditExecution.css, never overlaps it. */}
          <div className="flex shrink-0 items-center gap-2">
            {fixed ? (
              // Read-only while locked (or closed): the status as text, at full contrast.
              <span
                className={cn(
                  'relative inline-flex h-7 w-[var(--ae-status-w)] items-center gap-2 rounded-full border px-2.5 text-xs font-semibold',
                  statusMeta.triggerClass
                )}
              >
                <span className={cn('h-2 w-2 shrink-0 rounded-full', statusMeta.dotClass)} aria-hidden="true" />
                <span className="sr-only">Status: </span>
                {statusMeta.label}
              </span>
            ) : (
              <Select
                value={normalizedStatus}
                onValueChange={(value) => onStatusChange(box.id, value as BoxStatus)}
              >
                <SelectTrigger
                  className={cn(
                    'h-7 w-[var(--ae-status-w)] rounded-full px-2.5 py-0 text-xs font-semibold',
                    statusMeta.triggerClass
                  )}
                  aria-label={`Status: ${statusMeta.label}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', statusMeta.dotClass)} />
                    <SelectValue placeholder="Status" />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* The icon shows the state (closed padlock = locked); the label says what a click does.
                Fix round 4 (7, 8): none on a closed assignment; a locked box this user may not unlock shows the
                padlock with the reason instead of a control. */}
            {readOnly ? null : isLocked && !canUnlock ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 cursor-default text-foreground hover:bg-transparent"
                aria-disabled="true"
                onClick={() => toast.info(UNLOCK_REFUSED)}
                aria-label={`Locked. ${UNLOCK_REFUSED}`}
                title={UNLOCK_REFUSED}
              >
                <Lock className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className={cn('h-8 w-8', isLocked ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => onToggleLock(box.id)}
                aria-label={isLocked ? 'Locked. Click to unlock' : 'Unlocked. Click to lock'}
                aria-pressed={isLocked}
              >
                {isLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              </Button>
            )}
          </div>
      </div>

      {/* Capture phase: the flag is set before the editor's own handlers report the change, so the very first
          keystroke, paste, cut, drop or toolbar command (execCommand fires "input") is kept as a draft. */}
      <div
          ref={editorAreaRef}
          className="px-4"
          onInputCapture={markTyped}
          onPasteCapture={markTyped}
          onCutCapture={markTyped}
          onDropCapture={markTyped}
        >
          <RichTextEditor
            value={content || ''}
            onChange={(value) => {
              if (!typedRef.current && !contentDirty) return;
              boxDrafts.setField(box, 'content', sameAsSaved(value, savedContent, isBlankHtml) ? undefined : value);
            }}
            placeholder="Enter text"
            disabled={fixed}
            // Fix round 1: about 3 lines at rest, growing with the text up to about 20 lines, then it scrolls.
            editorStyle={BOX_EDITOR_STYLE}
            // The sheet: full contrast when locked (no fade); auditExecution.css styles it through this class.
            className="ae-sheet rounded-lg bg-card opacity-100"
          />
      </div>

      {/* One footer: the box's files on the left; quiet Attach and Comment; Save filled only while there is
          unsaved text, otherwise a quiet "Saved". */}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5 px-4 pb-2.5 pt-2">
        <div className="min-w-0 flex-1">
          {onOpenAttachment && (
            <EvidenceChips
              attachments={attachments}
              onOpen={onOpenAttachment}
              onRemove={onRemoveAttachment}
              className="flex flex-wrap gap-1.5"
            />
          )}
        </div>
          {readOnly ? null : onUploadFiles ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className={QUIET_BUTTON} aria-label={`Attach evidence to ${boxName}`}>
                  <Paperclip className="h-4 w-4 mr-2" />
                  Attach
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onAttach(box.id)}>
                  From the Evidence Vault
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => uploadInputRef.current?.click()}>
                  Upload a file
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className={QUIET_BUTTON}
              onClick={() => onAttach(box.id)}
              aria-label={`Attach evidence to ${boxName}`}
            >
              <Paperclip className="h-4 w-4 mr-2" />
              Attach
            </Button>
          )}
          <input
            ref={uploadInputRef}
            type="file"
            accept={EVIDENCE_ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
              onUploadFiles?.(box.id, event.target.files);
              event.currentTarget.value = '';
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            className={QUIET_BUTTON}
            onClick={() => onCommentClick(box.id)}
            aria-label={`Comment on ${boxName}`}
          >
            <MessageSquare className="h-4 w-4 mr-2" />
            Comment
          </Button>
          {/* M7 and fix round 1 (13): one button in both states, at one width, so nothing beside it moves and focus is
              never dropped: "Save" while there is unsaved text, then "Saved" (inactive). A box never edited shows
              neither. aria-disabled, not disabled, so a focused button keeps its focus.
              Fix round 4 (6): where it is not shown, its width is kept empty, so Attach and Comment line up in every box. */}
          {fixed || !(dirty || savedHere || !isBlankHtml(savedContent)) ? (
            <span className="w-[5.5rem] shrink-0" aria-hidden="true" />
          ) : (
            <Button
              ref={saveButtonRef}
              variant={dirty ? 'default' : 'ghost'}
              size="sm"
              className={cn(
                'h-8 w-[5.5rem] justify-center px-2',
                saving && 'opacity-70',
                !dirty && 'cursor-default text-xs font-normal text-muted-foreground hover:bg-transparent hover:text-muted-foreground'
              )}
              onClick={() => {
                if (dirty) void handleSave(true);
              }}
              aria-disabled={!dirty || saving}
              title={dirty ? 'Save (Ctrl+S)' : undefined}
              data-testid={dirty ? undefined : 'box-saved'}
            >
              {dirty ? (
                <>
                  <Save className="h-4 w-4 mr-2" aria-hidden="true" />
                  Save
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  Saved
                </>
              )}
            </Button>
          )}
          {(onExport || showMoves || showDelete) && (
            // Not modal: Delete opens the app's own question, and a modal menu closing under it can leave the page
            // unclickable.
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={menuTriggerRef}
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  aria-label={`More actions for ${boxName}`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onExport && (
                  <>
                    <DropdownMenuItem onClick={() => onExport(box.id, 'word')}>
                      <Download className="h-4 w-4 mr-2" />
                      Export as Word (.docx)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onExport(box.id, 'excel')}>
                      <Download className="h-4 w-4 mr-2" />
                      Export as Excel (.xlsx)
                    </DropdownMenuItem>
                  </>
                )}
                {onExport && showMoves && <DropdownMenuSeparator />}
                {showMoves && onMoveUp && (
                  <DropdownMenuItem onClick={() => onMoveUp(box.id)} disabled={isFirst || isLocked}>
                    <ArrowUp className="h-4 w-4 mr-2" />
                    Move up
                  </DropdownMenuItem>
                )}
                {showMoves && onMoveDown && (
                  <DropdownMenuItem onClick={() => onMoveDown(box.id)} disabled={isLast || isLocked}>
                    <ArrowDown className="h-4 w-4 mr-2" />
                    Move down
                  </DropdownMenuItem>
                )}
                {showDelete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => void handleDelete()}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete box
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
      </div>
      {askDialog}
    </div>
  );
}
