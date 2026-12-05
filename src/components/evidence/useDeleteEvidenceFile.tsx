// T-141: the Evidence Vault's delete flow. Nothing is deleted until the user clicks Delete on a question that showed
// every place the file is used in; if those places change meanwhile, the user is asked again. A file used in a
// locked or approved place, a sealed file, or a role that may not delete is refused with the message only.
// The rules are in evidenceFlows.ts (beginDelete, confirmDelete), tested with a fake service.
import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { placeText } from '@/lib/evidenceLinks';
import { beginDelete, confirmDelete, PLACES_CHANGED_TEXT, type DeleteApi, type DeleteStep } from './evidenceFlows';
import {
  announceFilesChanged,
  announceLinksChanged,
  evidenceLinksApi,
  evidenceUseKey,
  type EvidenceUse,
} from './evidenceLinksApi';

export const DELETE_TOAST_ID = 'evidence-file-delete';

export interface DeletableEvidence {
  id: string;
  name: string;
  engagement_id?: string | null;
}

interface Asking {
  file: DeletableEvidence;
  /** Exactly the places shown in the question; passed back to the service on Delete. */
  uses: EvidenceUse[];
  changed: boolean;
}

export interface UseDeleteEvidenceFile {
  /** Starts the flow for one file: checks, then asks. Never deletes by itself. */
  requestDelete: (file: DeletableEvidence) => Promise<void>;
  /** Render this once on the screen. */
  dialog: ReactElement;
}

const inUsePlaces = (uses: readonly EvidenceUse[]) => (
  <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-foreground">
    {uses.map((use) => <li key={evidenceUseKey(use)}>{placeText(use)}</li>)}
  </ul>
);

/** `api` is for tests; screens use the default. */
export function useDeleteEvidenceFile(api: DeleteApi = evidenceLinksApi): UseDeleteEvidenceFile {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [working, setWorking] = useState(false);
  // One flow at a time: a second click while the first is still checking does nothing.
  const inFlight = useRef(false);

  /** Shows the outcome of a step: ask (again), refuse, or report the deletion. */
  const settle = useCallback((file: DeletableEvidence, step: DeleteStep) => {
    if (step.kind === 'ask') {
      setAsking({ file, uses: step.uses, changed: step.changed });
      return;
    }
    setAsking(null);
    if (step.kind === 'refused') {
      toast.error(step.message, { id: DELETE_TOAST_ID });
      return;
    }
    toast.success('File deleted.', { id: DELETE_TOAST_ID });
    announceFilesChanged();
    announceLinksChanged(file.engagement_id ?? null);
  }, []);

  const requestDelete = useCallback(async (file: DeletableEvidence) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      settle(file, await beginDelete(api, file.id));
    } finally {
      inFlight.current = false;
    }
  }, [api, settle]);

  const confirm = async () => {
    if (!asking || working) return;
    setWorking(true);
    try {
      settle(asking.file, await confirmDelete(api, asking.file.id, asking.uses));
    } finally {
      setWorking(false);
    }
  };

  const dialog = (
    <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !working) setAsking(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this file?</AlertDialogTitle>
          {asking && asking.uses.length > 0 ? (
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {asking.changed && <p className="font-medium text-foreground">{PLACES_CHANGED_TEXT}</p>}
                <p>It is used in:</p>
                {inUsePlaces(asking.uses)}
                <p>It will be removed from {asking.uses.length === 1 ? 'this place' : 'these places'}.</p>
              </div>
            </AlertDialogDescription>
          ) : (
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {asking?.changed && <p className="font-medium text-foreground">{PLACES_CHANGED_TEXT}</p>}
                <p>{asking ? `${asking.file.name} will be deleted from the Evidence Vault. This cannot be undone.` : ''}</p>
              </div>
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            disabled={working}
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {working && <Loader2 className="animate-spin" aria-hidden="true" />}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { requestDelete, dialog };
}
