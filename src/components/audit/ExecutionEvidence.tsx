// T-143 (lane A): Audit Execution's files through the one Evidence Vault mechanism. The execution, each line item and
// each box list, open and remove their files with the kit (useEvidenceLinks, EvidenceLinkChips, openEvidenceFile) and
// the service; attaching goes through the kit's AttachEvidenceDialog (opened by the screen) or, for a box, an upload
// into the Vault (useEvidenceFiles.uploadFile) followed by the service's add. Nothing here reads or writes
// audit_program_attachments. The whole execution is read in one call (ExecutionLinksProvider).
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Loader2, Lock, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EvidenceLinkChips } from '@/components/evidence/EvidenceLinkChips';
import { LINK_TOAST_IDS, useEvidenceLinks, type SharedLinksList } from '@/components/evidence/useEvidenceLinks';
import {
  EVIDENCE_FILES_CHANGED_EVENT,
  EVIDENCE_LINKS_CHANGED_EVENT,
  evidenceLinksApi,
  isLinkFailure,
  type EvidenceLinksChangedDetail,
  type EvidencePlace,
} from '@/components/evidence/evidenceLinksApi';
import { createLatestGuard, latestOnly } from '@/components/evidence/evidenceFlows';
import type { UploadOutcome } from '@/hooks/useEvidenceFiles';
import { checkUpload, fileCountText, UPLOAD_ACCEPT } from '@/lib/evidenceLinks';
import { placeListOf, type ExecutionLists } from '@/lib/auditExecutionPlaces';
import { cn } from '@/lib/utils';

/** Uploads one file into the Vault for this assignment, quietly (the caller sums up in one message). */
export type UploadToVault = (file: File) => Promise<UploadOutcome>;

const QUIET_BUTTON = 'h-8 px-2.5 text-muted-foreground hover:text-foreground';

/** "Files could not be loaded." with its own Try again, where the files would be. */
function LoadProblem({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-destructive" role="alert">
      Files could not be loaded.
      <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={onRetry}>
        Try again
      </button>
    </span>
  );
}

const place = (kind: string, id: string): EvidencePlace => ({ kind, id });

interface ExecutionLinksValue {
  state: ExecutionLists;
  refreshing: boolean;
  refresh: () => Promise<void>;
}

const ExecutionLinksContext = createContext<ExecutionLinksValue | null>(null);

/**
 * T-143 (lane A follow-up): reads the files of the execution, its line items and its boxes in ONE service call
 * (listExecution) instead of one per place, and reads them again once on each evidence change (the kit's events).
 * The places below read their list from here; without this provider they read their own, as the kit does.
 */
export function ExecutionLinksProvider({ programId, engagementId, children }: { programId: string | null; engagementId: string | null; children: ReactNode }) {
  const [state, setState] = useState<ExecutionLists & { programId: string | null }>({ programId: null, lists: null, error: null });
  const [pending, setPending] = useState(0);
  const asked = useRef({ programId, engagementId });
  asked.current = { programId, engagementId };
  const guard = useRef(createLatestGuard());

  const refresh = useCallback(async () => {
    const id = asked.current.programId;
    if (!id) {
      guard.current.invalidate();
      setState({ programId: null, lists: null, error: null });
      return;
    }
    setPending((n) => n + 1);
    try {
      const answer = await latestOnly(guard.current, () => evidenceLinksApi.listExecution(id), () => asked.current.programId === id);
      if (!answer.current) return;
      const result = answer.value;
      if (isLinkFailure(result)) setState({ programId: id, lists: null, error: result.message });
      else setState({ programId: id, lists: result.lists ?? {}, error: null });
    } finally {
      setPending((n) => Math.max(0, n - 1));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const latest = guard.current;
    return () => latest.invalidate();
  }, [programId, refresh]);

  useEffect(() => {
    const onLinks = (event: Event) => {
      const detail = (event as CustomEvent<EvidenceLinksChangedDetail | undefined>).detail;
      const mine = asked.current.engagementId;
      if (detail?.engagementId && mine && detail.engagementId !== mine) return;
      void refresh();
    };
    const onFiles = () => { void refresh(); };
    window.addEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
    window.addEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    return () => {
      window.removeEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
      window.removeEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    };
  }, [refresh]);

  const current = state.programId === programId;
  const value = useMemo<ExecutionLinksValue>(
    () => ({ state: current ? state : { lists: null, error: null }, refreshing: current && pending > 0, refresh }),
    [current, state, pending, refresh]
  );
  return <ExecutionLinksContext.Provider value={value}>{children}</ExecutionLinksContext.Provider>;
}

/** The kit's hook for one place, fed from the execution's one call when the provider is there. */
function usePlaceLinks(place: EvidencePlace, engagementId: string | null) {
  const execution = useContext(ExecutionLinksContext);
  const key = `${place.kind}:${place.id}`;
  const shared = useMemo<SharedLinksList | null>(
    () => (execution ? { ...placeListOf(execution.state, key), refreshing: execution.refreshing, refresh: execution.refresh } : null),
    [execution, key]
  );
  return useEvidenceLinks(place, engagementId, { shared });
}

interface BoxEvidenceProps {
  boxId: string;
  boxName: string;
  engagementId: string | null;
  /** The assignment is closed: files open, nothing else (the app says why at the top of the screen). */
  readOnly: boolean;
  onAttachFromVault: (boxId: string) => void;
  uploadToVault?: UploadToVault;
}

/**
 * The box footer's files (left) and its quiet Attach (right). The service says when the box takes no change (a locked
 * box): the files are then read only and Attach gives the service's reason.
 */
export const BoxEvidence = memo(function BoxEvidence({ boxId, boxName, engagementId, readOnly, onAttachFromVault, uploadToVault }: BoxEvidenceProps) {
  const boxPlace = useMemo(() => place('ae-box', boxId), [boxId]);
  const { links, error, lockedMessage, add, remove, refresh } = usePlaceLinks(boxPlace, engagementId);
  const [uploading, setUploading] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const locked = readOnly || Boolean(lockedMessage);

  const uploadAndAttach = async (files: File[]) => {
    if (!uploadToVault || files.length === 0 || uploading > 0) return;
    setUploading(files.length);
    const problems: string[] = [];
    const ids: string[] = [];
    try {
      for (const file of files) {
        const refused = checkUpload(file);
        const outcome = refused ? { ok: false as const, message: refused } : await uploadToVault(file);
        if ('message' in outcome) problems.push(`${file.name}: ${outcome.message}`);
        else ids.push(outcome.file.id);
      }
      // The kit says what was attached (one message, replaced below when an upload failed).
      const answer = ids.length > 0 ? await add(ids, { quiet: problems.length > 0 }) : null;
      if (problems.length > 0) {
        const attached = answer && answer.ok ? answer.added.length : 0;
        const head = attached > 0
          ? `${fileCountText(attached)} attached; ${problems.length} could not be added.`
          : problems.length === 1 ? 'The file could not be added.' : 'The files could not be added.';
        toast.error(head, { id: LINK_TOAST_IDS.add, description: problems.join('\n') });
      }
    } finally {
      setUploading(0);
    }
  };

  const label = `Attach evidence to ${boxName}`;
  let attach: JSX.Element | null = null;
  if (readOnly) attach = null;
  else if (lockedMessage) {
    attach = (
      <Button
        variant="ghost"
        size="sm"
        className={cn(QUIET_BUTTON, 'cursor-default hover:bg-transparent hover:text-muted-foreground')}
        aria-disabled="true"
        aria-label={`Attach. ${lockedMessage}`}
        title={lockedMessage}
        onClick={() => toast.info(lockedMessage)}
      >
        <Lock className="mr-2 h-4 w-4" aria-hidden="true" />
        Attach
      </Button>
    );
  } else if (uploadToVault) {
    attach = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={QUIET_BUTTON} aria-label={label} disabled={uploading > 0 || Boolean(error)}>
            {uploading > 0 ? <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Paperclip className="mr-2 h-4 w-4" aria-hidden="true" />}
            {uploading > 0 ? 'Uploading…' : 'Attach'}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onAttachFromVault(boxId)}>From the Evidence Vault</DropdownMenuItem>
          <DropdownMenuItem onClick={() => input.current?.click()}>Upload a file</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else {
    attach = (
      <Button variant="ghost" size="sm" className={QUIET_BUTTON} aria-label={label} disabled={Boolean(error)} onClick={() => onAttachFromVault(boxId)}>
        <Paperclip className="mr-2 h-4 w-4" aria-hidden="true" />
        Attach
      </Button>
    );
  }

  return (
    <>
      <div className="min-w-0 flex-1">
        {error ? (
          <LoadProblem onRetry={() => void refresh()} />
        ) : (
          <EvidenceLinkChips links={links} readOnly={locked} onRemove={(link) => remove(link.fileId)} className="flex flex-wrap gap-1.5" />
        )}
      </div>
      {attach}
      {uploadToVault && !locked && (
        <input
          ref={input}
          type="file"
          accept={UPLOAD_ACCEPT}
          multiple
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            event.currentTarget.value = '';
            void uploadAndAttach(picked);
          }}
        />
      )}
    </>
  );
});

interface LineItemFilesProps {
  sectionId: string;
  engagementId: string | null;
  readOnly: boolean;
  onAttach: () => void;
}

/** A line item's own files, in a strip above its boxes; shown only when it has files (or they could not be read). */
export function LineItemFiles({ sectionId, engagementId, readOnly, onAttach }: LineItemFilesProps) {
  const sectionPlace = useMemo(() => place('ae-section', sectionId), [sectionId]);
  const { links, error, lockedMessage, remove, refresh } = usePlaceLinks(sectionPlace, engagementId);
  if (!error && links.length === 0) return null;
  const locked = readOnly || Boolean(lockedMessage);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2">
      <span className="text-xs font-medium text-muted-foreground">Line item files:</span>
      {error ? (
        <LoadProblem onRetry={() => void refresh()} />
      ) : (
        <EvidenceLinkChips links={links} readOnly={locked} onRemove={(link) => remove(link.fileId)} />
      )}
      {!readOnly && lockedMessage && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground" role="status">
          <Lock className="h-3 w-3" aria-hidden="true" />
          {lockedMessage}
        </span>
      )}
      {!locked && !error && (
        <Button variant="ghost" size="sm" onClick={onAttach} className="ml-auto h-7 text-xs">
          <Paperclip className="mr-1 h-3 w-3" aria-hidden="true" />
          Attach more
        </Button>
      )}
    </div>
  );
}

/** "2 files attached" in a line item's row (nothing when it has none). */
export function LineItemFileCount({ sectionId, engagementId }: { sectionId: string; engagementId: string | null }) {
  const sectionPlace = useMemo(() => place('ae-section', sectionId), [sectionId]);
  const { links } = usePlaceLinks(sectionPlace, engagementId);
  return links.length > 0 ? <span>{fileCountText(links.length)} attached</span> : null;
}

interface ExecutionFilesProps {
  programId: string;
  engagementId: string | null;
  readOnly: boolean;
  onAttach: () => void;
}

/** The execution's own files, in its details. */
export function ExecutionFiles({ programId, engagementId, readOnly, onAttach }: ExecutionFilesProps) {
  const programPlace = useMemo(() => place('ae-program', programId), [programId]);
  const { links, loading, error, lockedMessage, remove, refresh } = usePlaceLinks(programPlace, engagementId);
  const locked = readOnly || Boolean(lockedMessage);
  return (
    <>
      {error ? (
        <LoadProblem onRetry={() => void refresh()} />
      ) : loading ? (
        <span className="text-muted-foreground">Loading…</span>
      ) : links.length === 0 ? (
        <span className="text-muted-foreground">None.</span>
      ) : (
        <EvidenceLinkChips links={links} readOnly={locked} onRemove={(link) => remove(link.fileId)} />
      )}
      {!locked && !error && (
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={onAttach}>
          <Paperclip className="mr-1 h-3 w-3" aria-hidden="true" />
          Attach evidence
        </Button>
      )}
    </>
  );
}
