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
  changedElsewhereMessage,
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
import { CLOSED_MESSAGE } from '@/lib/auditExecutionRules';
import { boxDrafts, finishHeldUnload, forgetHeldUnload, registerCloseAsker, takePendingClose, useDraftCount } from './boxDrafts';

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
  // Fix round 6: the draft count is read inside the dialog only, so the first key of a new draft (0 to 1) no longer
  // redraws the whole screen that holds this guard.
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef<{ action: () => void; onStay?: () => void } | null>(null);
  // Boxes found deleted by an earlier "Save and continue": their text can only be copied or discarded.
  const [goneIds, setGoneIds] = useState<ReadonlySet<string>>(() => new Set());
  // Subscribes to a number, not to the drafts themselves, so typing in a box does not redraw the whole screen (a
  // keystroke changes the drafts but not how many of them belong to deleted boxes).
  const gone = useSyncExternalStore(boxDrafts.subscribe, () => {
    if (goneIds.size === 0) return 0;
    const drafts = boxDrafts.getState().drafts;
    let n = 0;
    goneIds.forEach((id) => {
      if (Object.prototype.hasOwnProperty.call(drafts, id)) n += 1;
    });
    return n;
  });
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

  // Closing or reloading the window: asked here. After Save or Discard the window closes, or reloads when that was
  // the request (T-143); Stay keeps the window and the text.
  useEffect(() => {
    const askBeforeClose = () => requestLeave(() => void finishHeldUnload(), forgetHeldUnload);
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
        // Fix round 5 (R4-I2): saved in another window meanwhile; nothing written, the text kept, the user stays.
        const changed = problems.filter((problem) => problem.outcome === 'changed').map((problem) => problem.draft);
        // Fix round 6: the assignment was closed meanwhile; the text is kept and shown to copy.
        const closedNow = problems.filter((problem) => problem.outcome === 'closed').map((problem) => problem.draft);
        if (failed.length > 0) toast.error(saveFailureMessage(failed.map((draft) => latest.current.describe(draft))));
        if (locked.length > 0) toast.error(lockedBoxMessage(locked.map((draft) => latest.current.describe(draft))));
        if (closedNow.length > 0) {
          toast.error(CLOSED_MESSAGE, {
            description: (
              <span className="select-text whitespace-pre-wrap">
                {closedNow.map((draft) => draftTextForCopy(draft, exportText)).join('\n\n')}
              </span>
            ),
            duration: Infinity,
            closeButton: true,
          });
        }
        if (changed.length > 0) {
          toast.error(changedElsewhereMessage(changed.map((draft) => latest.current.describe(draft))), { duration: Infinity, closeButton: true });
        }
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
    <UnsavedTextDialog
      open={open}
      saving={saving}
      gone={gone}
      onSave={() => void saveAndContinue()}
      onDiscard={discard}
      onStay={() => finish(false)}
    />
  );

  return { requestLeave, dialog };
}

function UnsavedTextDialog({
  open,
  saving,
  gone,
  onSave,
  onDiscard,
  onStay,
}: {
  open: boolean;
  saving: boolean;
  gone: number;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const count = useDraftCount();
  return (
    <AlertDialog
      open={open && count > 0}
      onOpenChange={(next) => {
        if (!next && !saving) onStay();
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
          <Button onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save and continue'}
          </Button>
          <Button variant="outline" onClick={onDiscard} disabled={saving}>
            {discardLabel(count, gone)}
          </Button>
          <AlertDialogCancel autoFocus disabled={saving}>
            Stay
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}


export interface Question {
  title?: string;
  description: string;
  confirm: string;
  cancel: string;
  /** A delete: the confirm button is red. */
  destructive?: boolean;
  /**
   * Fix round 5 (R4-I1): a third button, between cancel and confirm; sk then resolves 'alternative' for it.
   * Cancel, Escape, closing and the question going away still resolve false.
   */
  alternative?: string;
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
  ask: (question: Question) => Promise<boolean | 'alternative'>;
  dialog: ReactNode;
} {
  const [question, setQuestion] = useState<Question | null>(null);
  const resolver = useRef<((ok: boolean | 'alternative') => void) | null>(null);
  const returnFocus = useRef<Question['returnFocus']>();

  const ask = useCallback((next: Question) => {
    resolver.current?.(false);
    returnFocus.current = next.returnFocus;
    return new Promise<boolean | 'alternative'>((resolve) => {
      resolver.current = resolve;
      setQuestion(next);
    });
  }, []);

  const answer = (ok: boolean | 'alternative') => {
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
          {question?.alternative && (
            <Button variant="outline" onClick={() => answer('alternative')}>
              {question.alternative}
            </Button>
          )}
          <Button variant={question?.destructive ? 'destructive' : 'default'} onClick={() => answer(true)}>
            {question?.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { ask, dialog };
}
