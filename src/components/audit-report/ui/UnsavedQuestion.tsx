import { useEffect, useRef, useState } from 'react';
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
import { auditReportUnsaved, type UnsavedAnswer, type UnsavedRegistry } from '@/lib/auditReportUnsaved';

/**
 * The asker wiring without any React: installs itself on the registry, shows the question through
 * `show`, and hands the answer back. A new question while one is open, and `dispose`, answer the open one with stay.
 */
export function installUnsavedAsker(
  registry: Pick<UnsavedRegistry, 'setAsker'>,
  show: (labels: string[], canSave: boolean) => void,
  hide: () => void,
): { answer: (value: UnsavedAnswer) => void; dispose: () => void } {
  let resolver: ((answer: UnsavedAnswer) => void) | null = null;
  const answer = (value: UnsavedAnswer) => {
    const resolve = resolver;
    resolver = null;
    hide();
    resolve?.(value);
  };
  registry.setAsker((labels, canSave) => {
    resolver?.('stay');
    return new Promise<UnsavedAnswer>((resolve) => {
      resolver = resolve;
      show(labels, canSave);
    });
  });
  return {
    answer,
    dispose() {
      registry.setAsker(null);
      const resolve = resolver;
      resolver = null;
      resolve?.('stay');
    },
  };
}

/**
 * Mount once on the page. It becomes the registry's asker: when someone tries to leave with unsaved
 * text, this dialog asks what to do and hands the answer back.
 */
export function UnsavedQuestion() {
  const [open, setOpen] = useState(false);
  const [labels, setLabels] = useState<string[]>([]);
  const [canSave, setCanSave] = useState(true);
  const controller = useRef<ReturnType<typeof installUnsavedAsker> | null>(null);
  // What had focus when the question opened: focus goes back there after "Stay".
  const opener = useRef<HTMLElement | null>(null);

  const answer = (value: UnsavedAnswer) => {
    if (controller.current) controller.current.answer(value);
    else setOpen(false);
  };

  useEffect(() => {
    const installed = installUnsavedAsker(
      auditReportUnsaved,
      (nextLabels, nextCanSave) => {
        setLabels(nextLabels);
        setCanSave(nextCanSave);
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(true);
      },
      () => setOpen(false),
    );
    controller.current = installed;
    return () => {
      installed.dispose();
      controller.current = null;
    };
  }, []);

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && answer('stay')}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>You have unsaved changes</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>
              <p>These have not been saved yet:</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {labels.map((label, index) => (
                  <li key={`${index}-${label}`}>{label}</li>
                ))}
              </ul>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answer('stay')}>Stay</AlertDialogCancel>
          <AlertDialogAction
            className="border border-danger-soft bg-transparent text-danger-ink hover:bg-danger-soft"
            onClick={() => answer('discard')}
          >
            Discard
          </AlertDialogAction>
          {canSave && <AlertDialogAction onClick={() => answer('save')}>Save</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
