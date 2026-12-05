// Audit Execution: the one question asked before unsaved box text would be lost (T-140): switching execution, or
// closing or reloading the window. Changing engagement and Log Out use EngagementContext's question instead
// (boxDrafts.ts). Leaving the screen loses nothing: the drafts stay in memory and are shown again on return.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  discardLabel,
  draftTextForCopy,
  goneBoxesNote,
  lockedBoxMessage,
  missingBoxMessage,
  saveAllDrafts,
  saveFailureMessage,
  unsavedTextQuestion,
  unsavedTextTitle,
  type BoxDraft,
  type SaveOutcome,
} from '@/lib/auditExecutionDrafts';
import { exportText } from '@/lib/auditExecutionImport';
import { allowWindowClose, boxDrafts, registerCloseAsker, takePendingClose, useDraftCount } from './boxDrafts';

interface UnsavedTextGuardOptions {
  /** Writes one box; 'missing' when the box no longer exists, 'locked' when it is locked (nothing written). */
  saveBox: (boxId: string, payload: { content?: string; header?: string }) => Promise<SaveOutcome>;
  /** How a box is named in a failure message. */
  describe: (draft: BoxDraft) => string;
  /** Runs after "Save and continue" saved something, so open boxes show the saved text. */
  onSaved?: () => void;
}

export function useUnsavedTextGuard({ saveBox, describe, onSaved }: UnsavedTextGuardOptions): {
  /** Runs `action` at once, or after the question; `onStay` runs when the user stays instead. */
  requestLeave: (action: () => void, onStay?: () => void) => void;
  dialog: ReactNode;
} {
  const count = useDraftCount();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef<{ action: () => void; onStay?: () => void } | null>(null);
  // Boxes found deleted by an earlier "Save and continue": their text can only be copied or discarded.
  const [goneIds, setGoneIds] = useState<ReadonlySet<string>>(() => new Set());
  const drafts = useSyncExternalStore(boxDrafts.subscribe, () => boxDrafts.getState().drafts);
  const gone = Object.keys(drafts).filter((id) => goneIds.has(id)).length;
  const latest = useRef({ saveBox, describe, onSaved });
  latest.current = { saveBox, describe, onSaved };

  const requestLeave = useCallback((action: () => void, onStay?: () => void) => {
    if (boxDrafts.count() === 0) {
      action();
      return;
    }
    pending.current = { action, onStay };
    setOpen(true);
  }, []);

  // Closing or reloading the window: asked here; afterwards the window is closed from here.
  useEffect(() => {
    const askBeforeClose = () =>
      requestLeave(() => {
        allowWindowClose();
        window.close();
      });
    const stop = registerCloseAsker(askBeforeClose);
    if (takePendingClose()) askBeforeClose();
    return stop;
  }, [requestLeave]);

  const finish = (go: boolean) => {
    const request = pending.current;
    pending.current = null;
    setOpen(false);
    if (go) request?.action();
    else request?.onStay?.();
  };

  const saveAndContinue = async () => {
    setSaving(true);
    try {
      const before = boxDrafts.count();
      const problems = await saveAllDrafts(boxDrafts, latest.current.saveBox);
      if (problems.length < before) latest.current.onSaved?.();
      if (problems.length > 0) {
        finish(false);
        const failed = problems.filter((problem) => problem.outcome === 'failed').map((problem) => problem.draft);
        const missing = problems.filter((problem) => problem.outcome === 'missing').map((problem) => problem.draft);
        const locked = problems.filter((problem) => problem.outcome === 'locked').map((problem) => problem.draft);
        if (failed.length > 0) toast.error(saveFailureMessage(failed.map((draft) => latest.current.describe(draft))));
        if (locked.length > 0) toast.error(lockedBoxMessage(locked.map((draft) => latest.current.describe(draft))));
        if (missing.length > 0) {
          setGoneIds((prev) => new Set([...prev, ...missing.map((draft) => draft.boxId)]));
          // The box is no longer on screen, so its text (header and text, when both were edited) is shown here to be
          // copied.
          toast.error(missingBoxMessage(missing.map((draft) => latest.current.describe(draft))), {
            description: (
              <span className="select-text whitespace-pre-wrap">
                {missing.map((draft) => draftTextForCopy(draft, exportText)).join('\n\n')}
              </span>
            ),
            duration: Infinity,
            closeButton: true,
          });
        }
        return;
      }
      finish(true);
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    boxDrafts.clearAll();
    finish(true);
  };

  const dialog = (
    <AlertDialog
      open={open && count > 0}
      onOpenChange={(next) => {
        if (!next && !saving) finish(false);
      }}
    >
      {/* Stay has the focus when the question opens, so Enter and Escape keep the text. */}
      <AlertDialogContent data-testid="audit-execution-unsaved-text">
        <AlertDialogHeader>
          <AlertDialogTitle>{unsavedTextTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {unsavedTextQuestion(count)}
            {goneBoxesNote(gone)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button onClick={() => void saveAndContinue()} disabled={saving}>
            {saving ? 'Saving…' : 'Save and continue'}
          </Button>
          <Button variant="outline" onClick={discard} disabled={saving}>
            {discardLabel(count, gone)}
          </Button>
          <AlertDialogCancel autoFocus disabled={saving}>
            Stay
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { requestLeave, dialog };
}

export interface Question {
  title?: string;
  description: string;
  confirm: string;
  cancel: string;
  /** A delete: the confirm button is red. */
  destructive?: boolean;
  /**
   * Where focus goes when the question closes (T-140 step 3, fix round 1): the "…" button the question was opened
   * from. When it is gone (the item was deleted) the dialog's own default applies.
   */
  returnFocus?: () => HTMLElement | null | undefined;
}

/**
 * A yes/no question in the application's own dialog, answered through a promise (the Excel import, and every delete
 * in Audit Execution). Cancel has the focus, so Enter and Escape remove nothing.
 */
export function useAskQuestion(): {
  ask: (question: Question) => Promise<boolean>;
  dialog: ReactNode;
} {
  const [question, setQuestion] = useState<Question | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const returnFocus = useRef<Question['returnFocus']>();

  const ask = useCallback((next: Question) => {
    resolver.current?.(false);
    returnFocus.current = next.returnFocus;
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setQuestion(next);
    });
  }, []);

  const answer = (ok: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setQuestion(null);
    resolve?.(ok);
  };

  useEffect(() => () => resolver.current?.(false), []);

  const dialog = (
    <AlertDialog open={question !== null} onOpenChange={(next) => !next && answer(false)}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          const target = returnFocus.current?.();
          returnFocus.current = undefined;
          if (target && target.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{question?.title ?? 'Replace text?'}</AlertDialogTitle>
          <AlertDialogDescription>{question?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>{question?.cancel}</AlertDialogCancel>
          <Button variant={question?.destructive ? 'destructive' : 'default'} onClick={() => answer(true)}>
            {question?.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { ask, dialog };
}
