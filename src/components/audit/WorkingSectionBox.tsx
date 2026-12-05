import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Badge } from '@/components/ui/badge';
import {
  ArrowDown,
  ArrowUp,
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
import { isBlankHtml } from '@/lib/auditExecutionImport';
import { deleteQuestion, isLockedValue } from '@/lib/auditExecutionRules';
import { countOf } from '@/lib/auditExecutionWording';
import { boxSaveKeyAction, isSaveKey } from '@/lib/auditExecutionKeys';
import { boxDrafts, useBoxDraft } from './boxDrafts';
import { EvidenceChips, type EvidenceChip } from './EvidenceChips';
import { useAskQuestion } from './useUnsavedTextGuard';

// About three lines at rest; grows with the text, then scrolls inside the box.
const BOX_EDITOR_STYLE = { minHeight: '4.75rem', maxHeight: '26rem', overflowY: 'auto' } as const;

interface WorkingSectionBoxProps {
  box: (AuditExecutionBox & { comment_count?: number }) | undefined;
  /** Resolves true when saved; `failureMessage` replaces the generic error toast. */
  onUpdate: (boxId: string, updates: Partial<AuditExecutionBox>, failureMessage?: string) => Promise<boolean>;
  /** Why a new header cannot be used (another box of the line item has it), or null. */
  nameProblem?: (name: string) => string | null;
  /** Left out for a user who may not delete: the Delete item is not shown. Asked before it runs. */
  onDelete?: (boxId: string) => void;
  onAttach: () => void;
  onUploadFiles?: (files: FileList | null) => void;
  onStatusChange: (boxId: string, status: BoxStatus) => void;
  onToggleLock: (boxId: string) => void;
  onCommentClick: (boxId: string) => void;
  onExport?: (format: 'excel' | 'word') => void;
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
}

// T-140 step 3: status colours from the theme's tokens (no fixed colours), sentence-case labels.
const STATUS_META: Record<
  BoxStatus,
  { label: string; triggerClass: string; dotClass: string }
> = {
  'not-commenced': {
    label: 'Not commenced',
    triggerClass: 'border-border bg-neutral-soft text-neutral-ink',
    dotClass: 'bg-muted-foreground',
  },
  'in-progress': {
    label: 'In progress',
    triggerClass: 'border-warning/30 bg-warning-soft text-warning-ink',
    dotClass: 'bg-warning',
  },
  review: {
    label: 'Under review',
    triggerClass: 'border-info/25 bg-info-soft text-info-ink',
    dotClass: 'bg-info',
  },
  complete: {
    label: 'Complete',
    triggerClass: 'border-success/25 bg-success-soft text-success-ink',
    dotClass: 'bg-success',
  },
};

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

export function WorkingSectionBoxComponent({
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
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);
  const nameFieldRef = useRef<HTMLInputElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const { ask, dialog: askDialog } = useAskQuestion();

  useEffect(() => {
    if (!box || isLocked) return;
    if (!isValidStatus(box.status)) {
      onStatusChange(box.id, 'not-commenced');
    }
  }, [box?.id, isLocked, box?.status, onStatusChange]);

  if (!box) {
    return null;
  }

  const normalizedStatus = isValidStatus(box.status) ? box.status : 'not-commenced';
  const statusMeta = STATUS_META[normalizedStatus];
  const dirty = headerDirty || contentDirty;
  const boxName = normalizeHeader(box.header);

  const saveFailed = 'Could not save this box. Your text is kept; try Save again.';

  const handleSave = async () => {
    if (isLocked || saving) return;
    const trimmedHeader = header.trim();
    const problem = headerDirty && trimmedHeader ? nameProblem?.(trimmedHeader) : null;
    if (problem) {
      toast.error(problem);
      return;
    }
    const sent = { content: draft?.content, header: draft?.header };
    setSaving(true);
    const saved = await onUpdate(
      box.id,
      {
        header: trimmedHeader || box.header,
        content,
      },
      saveFailed
    );
    setSaving(false);
    if (!saved) return;
    boxDrafts.settle(box.id, sent);
    typedRef.current = false;
    if (boxDrafts.get(box.id)?.header === undefined) setEditingHeader(false);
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
    if (isLocked) return;
    const trimmedHeader = header.trim();
    if (!trimmedHeader) {
      handleHeaderCancel();
      return;
    }
    const problem = nameProblem?.(trimmedHeader);
    if (problem) {
      toast.error(problem);
      return;
    }
    const sent = draft?.header;
    const saved = await onUpdate(box.id, { header: trimmedHeader }, saveFailed);
    if (!saved) return;
    boxDrafts.settle(box.id, { header: sent });
    setEditingHeader(false);
  };

  // T-140 step 3 (fix round 1): Ctrl+S saves the box only while the cursor is in this box's own editor or name field.
  // Events from portalled dialogs and menus (React bubbles them through here) and keys on other controls are left
  // alone, so the app's own Ctrl+S (Settings) still works there.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as Node;
    const action = boxSaveKeyAction({
      saveKey: isSaveKey(event),
      insideBox: event.currentTarget.contains(target),
      inEditor: Boolean(editorAreaRef.current?.contains(target)) && (target as HTMLElement).isContentEditable === true,
      inNameField: nameFieldRef.current !== null && nameFieldRef.current === target,
      dirty,
      headerOnly: headerDirty && !contentDirty,
      locked: isLocked,
    });
    if (action === 'ignore') return;
    event.preventDefault();
    event.stopPropagation();
    if (action === 'save-header') void handleHeaderSave();
    else if (action === 'save') void handleSave();
  };

  const showMoves = Boolean(onMoveUp || onMoveDown);
  const showDelete = !isLocked && Boolean(onDelete);
  const commentCount = box.comment_count ?? 0;

  return (
    <Card className={cn('border', isLocked && 'opacity-70')} onKeyDown={handleKeyDown}>
      <CardHeader className="px-4 py-2">
        <div className="flex items-start justify-between gap-3">
          <div className="group/title flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {editingHeader ? (
              <div className="flex items-center gap-2">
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
                  disabled={isLocked}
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
              <>
                <h4 className="text-sm font-semibold text-foreground">{boxName}</h4>
                {!isLocked && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/title:opacity-100"
                    onClick={() => setEditingHeader(true)}
                    aria-label="Rename box"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </>
            )}
            {dirty && (
              <Badge variant="warning" className="text-xs" data-testid="box-unsaved">
                Unsaved
              </Badge>
            )}
            {isLocked && (
              <Badge variant="neutral" className="text-xs">
                <Lock className="mr-1 h-3 w-3" />
                Locked
              </Badge>
            )}
            {commentCount > 0 && (
              <Badge variant="outline" className="text-xs" title={countOf(commentCount, 'comment')}>
                <MessageSquare className="mr-1 h-3 w-3" />
                {commentCount}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={normalizedStatus}
              onValueChange={(value) => onStatusChange(box.id, value as BoxStatus)}
              disabled={isLocked}
            >
              <SelectTrigger
                className={cn('h-8 w-[150px] text-xs', statusMeta.triggerClass)}
                aria-label={`Status: ${statusMeta.label}`}
              >
                <span className="flex items-center gap-2">
                  <span className={cn('h-2 w-2 rounded-full', statusMeta.dotClass)} />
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

            {/* The icon shows the state (closed padlock = locked); the label says what a click does. */}
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => onToggleLock(box.id)}
              aria-label={isLocked ? 'Locked. Click to unlock' : 'Unlocked. Click to lock'}
              aria-pressed={isLocked}
            >
              {isLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-2 px-4 pb-3 pt-0">
        {/* Capture phase: the flag is set before the editor's own handlers report the change, so the very first
            keystroke, paste, cut, drop or toolbar command (execCommand fires "input") is kept as a draft. */}
        <div
          ref={editorAreaRef}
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
            disabled={isLocked}
            // Fix round 1: about 3 lines at rest, growing with the text up to about 20 lines, then it scrolls.
            editorStyle={BOX_EDITOR_STYLE}
          />
        </div>

        {onOpenAttachment && (
          <EvidenceChips attachments={attachments} onOpen={onOpenAttachment} onRemove={onRemoveAttachment} />
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {onUploadFiles ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8">
                  <Paperclip className="h-4 w-4 mr-2" />
                  Attach
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onAttach}>
                  From the Evidence Vault
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => uploadInputRef.current?.click()}>
                  Upload a file
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button variant="outline" size="sm" className="h-8" onClick={onAttach}>
              <Paperclip className="h-4 w-4 mr-2" />
              Attach
            </Button>
          )}
          <input
            ref={uploadInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
            multiple
            className="hidden"
            onChange={(event) => {
              onUploadFiles?.(event.target.files);
              event.currentTarget.value = '';
            }}
          />
          <Button variant="outline" size="sm" className="h-8" onClick={() => onCommentClick(box.id)}>
            <MessageSquare className="h-4 w-4 mr-2" />
            Comment
          </Button>
          {!isLocked && (
            <Button
              variant={dirty ? 'default' : 'outline'}
              size="sm"
              className="h-8"
              onClick={() => void handleSave()}
              disabled={!dirty || saving}
              title="Save (Ctrl+S)"
            >
              <Save className="h-4 w-4 mr-2" />
              Save
            </Button>
          )}
          {(onExport || showMoves || showDelete) && (
            // Not modal: Delete opens the app's own question, and a modal menu closing under it can leave the page
            // unclickable.
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button ref={menuTriggerRef} variant="ghost" size="icon" className="h-8 w-8" aria-label="More box actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onExport && (
                  <>
                    <DropdownMenuItem onClick={() => onExport('word')}>
                      <Download className="h-4 w-4 mr-2" />
                      Export as Word (.docx)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onExport('excel')}>
                      <Download className="h-4 w-4 mr-2" />
                      Export as Excel (.xlsx)
                    </DropdownMenuItem>
                  </>
                )}
                {onExport && showMoves && <DropdownMenuSeparator />}
                {onMoveUp && (
                  <DropdownMenuItem onClick={() => onMoveUp(box.id)} disabled={isFirst || isLocked}>
                    <ArrowUp className="h-4 w-4 mr-2" />
                    Move up
                  </DropdownMenuItem>
                )}
                {onMoveDown && (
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
      </CardContent>
      {askDialog}
    </Card>
  );
}
