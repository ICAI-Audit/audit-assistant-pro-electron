// The frame the destination dialogs share (Add from Evidence Vault, Attach to working paper) and the
// note on password-protected results. Like ToolDialog: the dialog itself takes focus when it opens, focus goes back to the
// control that opened it when it closes, and it cannot be closed while files are being sent (Stop
// finishes the file being sent and leaves the rest). The hooks are in useDestinationDialog.ts.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { AlertCircle, Loader2, Lock, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { forgetMatchedText } from '@/lib/pdf-tools/matchedText';
import type { WorkingFile } from '@/lib/pdf-tools/types';
import { IndeterminateBar, Notice } from './ToolDialog';
import { ignoreHeldKey } from '../dialogKeys';
import type { BatchRun } from './useDestinationDialog';
import { useDialogKeys } from '../useDialogKeys';

// ---- the frame ---------------------------------------------------------------------------------

const SIZES = { md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' } as const;

export interface DestinationFrameProps {
  testId: string;
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  size?: keyof typeof SIZES;
  batch?: BatchRun;
  /** "Adding", "Attaching": the verb shown with the progress. */
  progressVerb?: string;
  confirmLabel: ReactNode;
  confirmTestId: string;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** Where focus goes when the dialog closes (it has no trigger for Radix to return to). */
  onReturnFocus: () => void;
  /** Focused when the dialog opens; the dialog itself when absent. */
  initialFocus?: RefObject<HTMLElement>;
  /** Left of the footer buttons (for example how many files are chosen). */
  footerNote?: ReactNode;
  children: ReactNode;
}

export function DestinationFrame({
  testId,
  icon: Icon,
  title,
  description,
  size = 'md',
  batch,
  progressVerb = 'Sending',
  confirmLabel,
  confirmTestId,
  confirmDisabled = false,
  onConfirm,
  onClose,
  onReturnFocus,
  initialFocus,
  footerNote,
  children,
}: DestinationFrameProps) {
  const content = useRef<HTMLDivElement>(null);
  const busy = batch?.busy ?? false;
  // The application's shortcuts never act behind the dialog, wherever the focus is (useDialogKeys.ts). An Escape
  // that no layer took does what Escape does: closes the dialog, unless files are being sent (REV-B S13).
  useDialogKeys(content, () => {
    if (!busy) onClose();
  });
  const stopButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const progress = batch?.progress ?? null;
  const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  // The buttons change when a batch starts and ends: keep focus on a control, never on the body.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (busy && !wasBusy.current) stopButton.current?.focus();
    if (!busy && wasBusy.current) {
      if (confirmButton.current && !confirmButton.current.disabled) confirmButton.current.focus();
      else content.current?.focus();
    }
    wasBusy.current = busy;
  }, [busy]);
  // Closed without sending: the engine forgets the name typed last, which a pattern cleaned (matchedText.ts).
  useEffect(() => () => forgetMatchedText(), []);

  const message = batch?.message ?? null;
  const progressText =
    batch?.phase === 'stopping'
      ? 'Stopping after this file…'
      : progress && progress.total > 0 && progress.done < progress.total
        ? `${progressVerb} ${progress.done + 1} of ${progress.total}: ${progress.name}`
        : `${progressVerb}…`;

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        ref={content}
        data-testid={testId}
        aria-busy={busy || undefined}
        className={cn(
          'flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 focus:outline-none',
          SIZES[size],
          // The corner close button does nothing while files are being sent: it looks so too.
          busy && '[&>button:last-child]:pointer-events-none [&>button:last-child]:opacity-30',
        )}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (initialFocus?.current ?? content.current)?.focus();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturnFocus();
        }}
      >
        <DialogHeader className="space-y-1 border-b px-6 pb-3.5 pr-12 pt-5 text-left">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10" aria-hidden="true">
              <Icon className="h-4 w-4 text-primary" />
            </span>
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            {children}
          </fieldset>
        </div>

        {/* Always present, so each change of file is read out politely while a batch runs. */}
        <p className="sr-only" role="status" aria-live="polite" data-testid="pdf-tools-dest-live">
          {busy ? progressText : ''}
        </p>

        {!busy && message && (
          <div className="border-t px-6 py-2.5">
            <Notice tone="error" icon={AlertCircle} role="alert" testId="pdf-tools-dest-error" title={message.title}>
              {message.description}
            </Notice>
          </div>
        )}

        <DialogFooter className="items-center gap-2 border-t bg-muted/30 px-6 py-3 sm:space-x-0">
          {busy ? (
            <div className="flex w-full items-center gap-4" data-testid="pdf-tools-dest-progress">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
                    <span className="truncate" aria-hidden="true">
                      {progressText}
                    </span>
                  </span>
                  {progress && progress.total > 1 && <span className="shrink-0 tabular-nums text-muted-foreground">{percent}%</span>}
                </div>
                {/* One file cannot show how far it has gone: the bar moves instead of sitting at 0 %. */}
                {progress && progress.total > 1 ? (
                  <Progress value={percent} className="h-2" aria-label={`${title} progress`} />
                ) : (
                  <IndeterminateBar label={`${title} in progress`} />
                )}
              </div>
              {/* aria-disabled, not disabled, while stopping: a disabled button would drop the focus. */}
              <Button
                ref={stopButton}
                type="button"
                variant="outline"
                data-testid="pdf-tools-dest-stop"
                aria-disabled={batch?.phase === 'stopping' ? true : undefined}
                className={cn(batch?.phase === 'stopping' && 'cursor-default opacity-60 hover:bg-background')}
                onClick={() => batch?.phase === 'running' && batch.stop()}
              >
                {batch?.phase === 'stopping' ? 'Stopping…' : 'Stop'}
              </Button>
            </div>
          ) : (
            <>
              {footerNote && <div className="mr-auto min-w-0 text-xs text-muted-foreground">{footerNote}</div>}
              <Button type="button" variant="outline" data-testid="pdf-tools-dest-cancel" onClick={onClose}>
                Cancel
              </Button>
              {/* A held key repeats: the repeats must not start the batch again once it has ended (REV-B minor 12). */}
              <Button ref={confirmButton} type="button" data-testid={confirmTestId} disabled={confirmDisabled} onKeyDown={ignoreHeldKey} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- notes -----------------------------------------------------------------------------------

/**
 * Design 5.18: a protected result goes to the vault and to a working paper as it is (with its password).
 * Said before it is sent, so nobody files it unaware; never names or hints at the password.
 */
export function ProtectedNote({ files }: { files: readonly WorkingFile[] }) {
  const locked = files.filter((f) => f.protectedOutput).length;
  if (locked === 0) return null;
  return (
    <Notice tone="info" icon={Lock} title={locked < files.length ? `${locked} of these files are password-protected` : locked === 1 ? 'This file is password-protected' : 'These files are password-protected'} testId="pdf-tools-vault-protected-note">
      {locked === 1 ? 'Reviewers will need the password to open it.' : 'Reviewers will need the passwords to open them.'} VERA does not keep passwords.
    </Notice>
  );
}
