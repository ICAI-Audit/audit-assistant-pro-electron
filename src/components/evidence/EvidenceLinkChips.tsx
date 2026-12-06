// T-141: the row of Vault files attached to one place. Keeps the look of Audit Execution's old chips (removed in T-143).
import { useState } from 'react';
import { FileText, FileX, Loader2, X } from 'lucide-react';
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
import { removeQuestionText } from '@/lib/evidenceLinks';
import { cn } from '@/lib/utils';
import type { EvidenceLink } from './evidenceLinksApi';
import { openEvidenceFile } from './openEvidenceFile';

export const MISSING_TEXT = 'No longer in the Evidence Vault';
export const REMOVE_LABEL = 'Remove from here';

interface EvidenceLinkChipsProps {
  links: readonly EvidenceLink[];
  /** Removes the link (not the file). Left out, or `readOnly`, shows no cross. Asked before it runs. */
  onRemove?: (link: EvidenceLink) => Promise<unknown> | unknown;
  /** A locked record: files open, nothing is removed. */
  readOnly?: boolean;
  className?: string;
}

/** Nothing at all when there are no links: the caller decides what an empty place shows. */
export function EvidenceLinkChips({ links, onRemove, readOnly = false, className }: EvidenceLinkChipsProps) {
  const [asking, setAsking] = useState<EvidenceLink | null>(null);
  const [removing, setRemoving] = useState(false);

  if (links.length === 0) return null;
  const mayRemove = (link: EvidenceLink) => Boolean(onRemove) && !readOnly && link.canRemove;

  const confirmRemove = async () => {
    if (!asking || !onRemove) return;
    setRemoving(true);
    try {
      await onRemove(asking);
    } finally {
      setRemoving(false);
      setAsking(null);
    }
  };

  return (
    <>
      <ul className={className ?? 'flex flex-wrap gap-2'} aria-label="Attached files">
        {links.map((link) => (
          <li
            key={link.fileId}
            className={cn(
              'inline-flex max-w-full items-center gap-1 rounded-full border border-border py-0.5 pl-2 pr-1 text-xs',
              link.missing ? 'border-dashed bg-transparent text-muted-foreground' : 'bg-muted/40 text-foreground',
              !mayRemove(link) && 'pr-2',
            )}
          >
            {link.missing ? (
              <>
                <FileX className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="max-w-[12rem] truncate" title={link.name}>
                  {link.name}
                </span>
                <span className="shrink-0">· {MISSING_TEXT}</span>
              </>
            ) : (
              <>
                <FileText className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                <button
                  type="button"
                  className="max-w-[16rem] truncate rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => { void openEvidenceFile(link); }}
                  title={link.name}
                  aria-label={`Open ${link.name}`}
                >
                  {link.name}
                </button>
              </>
            )}
            {mayRemove(link) && (
              <button
                type="button"
                className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setAsking(link)}
                aria-label={`${REMOVE_LABEL}: ${link.name}`}
                data-tip={REMOVE_LABEL}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>

      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !removing) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this file from here?</AlertDialogTitle>
            <AlertDialogDescription>{removeQuestionText(asking)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={(event) => {
                // Stay open until the removal is done, so the busy state can be seen.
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
    </>
  );
}
