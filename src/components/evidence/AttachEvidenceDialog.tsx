// T-141: one "Attach files" dialog for every module. Ticks Vault files of this assignment, or uploads new ones
// into the Vault first, then links them to the place through the evidence-links service.
import { useEffect, useMemo, useRef, useState, type DragEvent, type MutableRefObject, type RefObject } from 'react';
import { FileText, Loader2, Search, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useEvidenceFiles, type UploadOutcome } from '@/hooks/useEvidenceFiles';
import { checkUpload, fileCountText, pickListRows, UPLOAD_ACCEPT, UPLOAD_LIMITS_TEXT } from '@/lib/evidenceLinks';
import { cn } from '@/lib/utils';
import { isLinkFailure, type EvidencePlace } from './evidenceLinksApi';
import { useEvidenceLinks } from './useEvidenceLinks';

export const KEPT_IN_VAULT_TEXT = 'Uploaded files are kept in the Evidence Vault.';

export interface AttachEvidenceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  place: EvidencePlace | null;
  engagementId: string | null | undefined;
  /** Defaults to "Attach files". */
  title?: string;
  /** The Vault type given to files uploaded here; defaults to "document". */
  uploadFileType?: string;
  /** A working-paper reference recorded on files uploaded here (for example the clause or the execution). */
  workpaperRef?: string;
  /** Where focus goes when the dialog closes, when the button that opened it is gone (for example in a popover). */
  returnFocusTo?: RefObject<HTMLElement>;
}

const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
const stopWindowDrop = (event: Event) => event.preventDefault();

export function AttachEvidenceDialog({ open, onOpenChange, returnFocusTo, ...rest }: AttachEvidenceDialogProps) {
  const opener = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  // The body's upload, so a drop anywhere on the dialog (its padding included) reaches it.
  const dropTo = useRef<((files: File[]) => void) | null>(null);

  // While the dialog is open, a file dropped anywhere in the window (the dark backdrop included) is not opened by it.
  useEffect(() => {
    // A drag that ended outside the dialog never sends dragleave: the overlay must not still be up on the next open.
    if (!open) {
      setDragging(false);
      return;
    }
    window.addEventListener('dragover', stopWindowDrop);
    window.addEventListener('drop', stopWindowDrop);
    return () => {
      window.removeEventListener('dragover', stopWindowDrop);
      window.removeEventListener('drop', stopWindowDrop);
    };
  }, [open]);

  const change = (next: boolean) => {
    // Not while files are being uploaded or attached: the answer would have nowhere to go.
    if (!next && busy) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="flex max-h-[85vh] max-w-2xl flex-col"
        onDragEnter={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          // A file dropped on the dialog must never make the window open it.
          event.preventDefault();
          setDragging(false);
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (files.length > 0) dropTo.current?.(files);
        }}
        onOpenAutoFocus={() => {
          // Still the button that opened the dialog: focus moves into the dialog after this.
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const back = returnFocusTo?.current ?? opener.current;
          if (back && back.isConnected) back.focus();
        }}
      >
        {/* DialogContent mounts its children only while open (and while it animates out), so a closed dialog
            reads nothing and the body stays drawn during the closing animation. */}
        <AttachBody {...rest} dropTo={dropTo} onDone={() => onOpenChange(false)} onBusyChange={setBusy} />
        {dragging && (
          <div
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/90 text-sm font-medium text-foreground"
            aria-hidden="true"
          >
            {busy ? 'Wait for the current files to finish' : 'Drop files to upload them to the Evidence Vault'}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface BodyProps extends Omit<AttachEvidenceDialogProps, 'open' | 'onOpenChange' | 'returnFocusTo'> {
  dropTo: MutableRefObject<((files: File[]) => void) | null>;
  onDone: () => void;
  onBusyChange: (busy: boolean) => void;
}

function AttachBody({ place, engagementId, title, uploadFileType, workpaperRef, dropTo, onDone, onBusyChange }: BodyProps) {
  const { files, loading: filesLoading, uploadFile } = useEvidenceFiles(engagementId ?? undefined);
  // lockedMessage (fix round 6): the place takes no change now (its own lock, or a closed assignment): nothing is
  // uploaded or attached here, and the dialog says why.
  const { links, loading: linksLoading, error: linksError, lockedMessage, add } = useEvidenceLinks(place, engagementId);
  const [query, setQuery] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [uploading, setUploading] = useState(0);
  const [attaching, setAttaching] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  /** "2 files attached." after a partial attach: plain text, not among the failures. */
  const [notice, setNotice] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const busy = uploading > 0 || attaching;
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  // Only this assignment's files: the list may still hold another assignment's rows for a moment after a switch.
  const ownFiles = useMemo(
    () => (engagementId ? files.filter((file) => file.engagement_id === engagementId) : []),
    [files, engagementId],
  );
  const attachedIds = useMemo(() => new Set(links.map((link) => link.fileId)), [links]);
  const rows = useMemo(() => pickListRows(ownFiles, attachedIds, query), [ownFiles, attachedIds, query]);
  const nameOf = useMemo(() => new Map(ownFiles.map((file) => [file.id, file.name])), [ownFiles]);
  const toAttach = [...ticked].filter((id) => !attachedIds.has(id));

  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** The one place a file goes into the Vault. Quiet: the hook raises no toast; its plain message is shown here. */
  const uploadToVault = (file: File): Promise<UploadOutcome> =>
    uploadFile(file, {
      name: file.name,
      file_type: uploadFileType || 'document',
      workpaper_ref: workpaperRef || undefined,
    }, { quiet: true });

  const uploadAll = async (list: readonly File[]) => {
    if (list.length === 0) return;
    if (lockedMessage) {
      setProblems([lockedMessage]);
      return;
    }
    if (busy) {
      setProblems([uploading > 0
        ? 'Wait for the upload to finish, then add the files again.'
        : 'Wait until the files are attached, then add the files again.']);
      return;
    }
    // Without the assignment the upload would go to whichever assignment is open on screen.
    if (!engagementId) {
      setProblems(['Open an assignment first, then add files.']);
      return;
    }
    const lines: string[] = [];
    const accepted: File[] = [];
    for (const file of list) {
      const problem = checkUpload(file);
      if (problem) lines.push(problem);
      else accepted.push(file);
    }
    setProblems(lines);
    if (accepted.length === 0) return;

    setUploading(accepted.length);
    try {
      for (const file of accepted) {
        const made = await uploadToVault(file);
        if ('message' in made) lines.push(made.message);
        else toggle(made.file.id, true);
      }
    } finally {
      setUploading(0);
    }
    setProblems([...lines]);
  };

  // The dialog's drop handler calls the latest uploadAll.
  useEffect(() => {
    dropTo.current = (dropped) => { void uploadAll(dropped); };
    return () => { dropTo.current = null; };
  });

  const attach = async () => {
    if (toAttach.length === 0 || busy) return;
    setAttaching(true);
    setProblems([]);
    setNotice('');
    try {
      // Failures are shown here, inline, and not also as a toast.
      const answer = await add(toAttach, { quiet: true });
      if (isLinkFailure(answer)) {
        setProblems([answer.message]);
        return;
      }
      if (answer.refused.length === 0) {
        onDone();
        return;
      }
      // Stay open: what was attached is now shown as "Attached"; the refused files stay ticked to try again.
      setTicked(new Set(answer.refused.map((r) => r.fileId)));
      setNotice(answer.added.length > 0 ? `${fileCountText(answer.added.length)} attached.` : '');
      setProblems(answer.refused.map((r) => `${nameOf.get(r.fileId) ?? 'A file'} could not be attached: ${r.message}`));
    } finally {
      setAttaching(false);
    }
  };

  const loading = filesLoading || linksLoading;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title || 'Attach files'}</DialogTitle>
        <DialogDescription>Tick files from the Evidence Vault, or upload new ones. {KEPT_IN_VAULT_TEXT}</DialogDescription>
      </DialogHeader>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          placeholder="Search files"
          aria-label="Search files"
          className="h-9 pl-8"
        />
      </div>

      <div className="min-h-[12rem] flex-1 overflow-y-auto rounded-md border border-border">
        {loading ? (
          <div className="flex h-full min-h-[12rem] items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading files…
          </div>
        ) : linksError ? (
          <p className="p-6 text-center text-sm text-destructive" role="alert">{linksError}</p>
        ) : lockedMessage ? (
          <p className="p-6 text-center text-sm text-muted-foreground" role="status">{lockedMessage}</p>
        ) : ownFiles.length === 0 ? (
          <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <FileText className="h-8 w-8 opacity-50" aria-hidden="true" />
            <p>No files in the Evidence Vault for this assignment yet.</p>
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No files match your search.</p>
        ) : (
          <ul className="divide-y divide-border" aria-label="Evidence Vault files">
            {rows.map((row) => {
              const id = `attach-${row.file.id}`;
              const checked = row.attached || ticked.has(row.file.id);
              return (
                <li key={row.file.id}>
                  <label
                    htmlFor={id}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2',
                      row.attached ? 'cursor-default text-muted-foreground' : 'cursor-pointer hover:bg-muted/50',
                    )}
                  >
                    <Checkbox
                      id={id}
                      checked={checked}
                      disabled={row.attached || busy}
                      onCheckedChange={(value) => toggle(row.file.id, value === true)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium" title={row.file.name}>{row.file.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {row.kind}
                        {row.size && ` · ${row.size}`}
                      </span>
                    </span>
                    {row.attached && <Badge variant="secondary" className="shrink-0 text-[10px]">Attached</Badge>}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {notice && <p className="text-sm text-foreground" role="status">{notice}</p>}
      {problems.length > 0 && (
        <ul className="space-y-1 text-sm text-destructive" role="alert">
          {problems.map((text, index) => <li key={index}>{text}</li>)}
        </ul>
      )}

      <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:space-x-0">
        <div className="flex min-w-0 items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const picked = Array.from(event.target.files ?? []);
              event.target.value = '';
              void uploadAll(picked);
            }}
          />
          <Button type="button" variant="outline" disabled={busy || !engagementId || Boolean(lockedMessage)} onClick={() => fileInput.current?.click()}>
            {uploading > 0 ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
            {uploading > 0 ? `Uploading ${fileCountText(uploading)}…` : 'Upload new files'}
          </Button>
          <span className="hidden text-xs text-muted-foreground md:inline">
            {UPLOAD_LIMITS_TEXT}
          </span>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onDone}>
            Cancel
          </Button>
          <Button type="button" disabled={toAttach.length === 0 || busy || Boolean(lockedMessage)} onClick={() => { void attach(); }}>
            {attaching && <Loader2 className="animate-spin" aria-hidden="true" />}
            {attaching ? 'Attaching…' : toAttach.length > 0 ? `Attach ${fileCountText(toAttach.length)}` : 'Attach'}
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}
