// T-141: where an Evidence Vault file is used. The first place is a link; "+2 more" lists the rest. Fix round 6:
// with the file given, each place this user may take the file off (the service's canRemove, the same rule as the
// chips) has a small "Remove from here" button, asked first with the chips' own question.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Loader2, Lock, X } from 'lucide-react';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { placeText } from '@/lib/evidenceLinks';
import { cn } from '@/lib/utils';
import { REMOVE_LABEL } from './EvidenceLinkChips';
import { announceLinksChanged, evidenceLinksApi, evidenceUseKey, isLinkFailure, type EvidencePlaceReason, type EvidenceUse } from './evidenceLinksApi';
import { LINK_TOAST_IDS } from './useEvidenceLinks';

interface UsedInProps {
  uses: readonly EvidenceUse[];
  /** Shown when the file is used nowhere; defaults to nothing. */
  empty?: ReactNode;
  className?: string;
  /** The Vault file these uses are of: with it, each place in `removable` gets "Remove from here". */
  fileId?: string;
  /** The uses ("kind:id") this user may take the file off now, as the service says (usage's `removable`). */
  removable?: readonly string[];
  /** Its assignment, for the screens that refresh after a removal. */
  engagementId?: string | null;
  /** By use ("kind:id"), why that place takes no change, in its kind's own words (usage's `reasons`). */
  reasons?: Readonly<Record<string, EvidencePlaceReason>>;
}

/**
 * A place with a route is a link; one without (a record that no longer exists, another assignment) is plain text.
 * Closing round: a place that takes no change shows its kind's own reason in the tooltip and its marker: a padlock
 * for a lock, a tick for a finished place (a cleared note), never "locked" for one that is only finished.
 */
function Place({ use, reason, className }: { use: EvidenceUse; reason?: EvidencePlaceReason; className?: string }) {
  const text = placeText(use);
  const why = reason?.text || (use.locked ? 'Locked' : '');
  const title = why ? `${text}: ${why}` : text;
  const marker = reason?.finished
    ? <CheckCircle2 className="h-3 w-3 shrink-0 text-muted-foreground" role="img" aria-label={why} />
    : use.locked || reason
      ? <Lock className="h-3 w-3 shrink-0 text-muted-foreground" role="img" aria-label={why} />
      : null;
  if (!use.route) {
    return (
      <span className={cn('inline-flex min-w-0 items-center gap-1 text-muted-foreground', className)} title={title}>
        <span className="truncate">{text}</span>
        {marker}
      </span>
    );
  }
  return (
    <Link
      to={use.route}
      className={cn('inline-flex min-w-0 items-center gap-1 text-primary underline-offset-4 hover:underline', className)}
      title={title}
    >
      <span className="truncate">{text}</span>
      {marker}
    </Link>
  );
}

function RemoveButton({ use, onAsk }: { use: EvidenceUse; onAsk: (use: EvidenceUse) => void }) {
  return (
    <button
      type="button"
      className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onAsk(use)}
      aria-label={`${REMOVE_LABEL}: ${placeText(use)}`}
      data-tip={REMOVE_LABEL}
    >
      <X className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}

export function UsedIn({ uses, empty = null, className, fileId, engagementId, removable = [], reasons }: UsedInProps) {
  const [asking, setAsking] = useState<EvidenceUse | null>(null);
  const [removing, setRemoving] = useState(false);
  if (uses.length === 0) return <>{empty}</>;
  const [first, ...more] = uses;
  const mayRemove = (use: EvidenceUse) => Boolean(fileId) && removable.includes(evidenceUseKey(use));

  const confirmRemove = async () => {
    if (!asking || !fileId) return;
    setRemoving(true);
    try {
      const answer = await evidenceLinksApi.remove({ kind: asking.kind, id: asking.id }, fileId);
      if (isLinkFailure(answer)) toast.error(answer.message, { id: LINK_TOAST_IDS.remove });
      else if (answer.removed) toast.success('Removed from here. The file stays in the Evidence Vault.', { id: LINK_TOAST_IDS.remove });
      // Every list on screen reads again (this one included), also after a refusal: the places may have changed.
      announceLinksChanged(engagementId ?? null);
    } finally {
      setRemoving(false);
      setAsking(null);
    }
  };

  return (
    <div className={cn('flex min-w-0 items-center gap-2 text-sm', className)}>
      <Place use={first} reason={reasons?.[evidenceUseKey(first)]} className="max-w-[18rem]" />
      {more.length === 0 && mayRemove(first) && <RemoveButton use={first} onAsk={setAsking} />}
      {more.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="shrink-0 rounded-sm text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-tip={`Show all ${uses.length} places`}
            >
              +{more.length} more
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-96 p-3">
            <p className="mb-2 text-sm font-medium">Used in {uses.length} places</p>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto text-sm">
              {uses.map((use) => (
                <li key={evidenceUseKey(use)} className="flex min-w-0 items-center justify-between gap-2">
                  <Place use={use} reason={reasons?.[evidenceUseKey(use)]} />
                  {mayRemove(use) && <RemoveButton use={use} onAsk={setAsking} />}
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}

      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !removing) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this file from here?</AlertDialogTitle>
            <AlertDialogDescription>The file stays in the Evidence Vault.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={(event) => {
                event.preventDefault();
                void confirmRemove();
              }}
            >
              {removing && <Loader2 className="animate-spin" aria-hidden="true" />}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
