// T-141: the piece most modules drop in: "Evidence", the attached files, and "Attach".
import { useRef, useState } from 'react';
import { Loader2, Lock, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { AttachEvidenceDialog } from './AttachEvidenceDialog';
import { EvidenceLinkChips } from './EvidenceLinkChips';
import type { EvidencePlace } from './evidenceLinksApi';
import { useEvidenceLinks } from './useEvidenceLinks';

export interface EvidenceLinksFieldProps {
  place: EvidencePlace | null;
  engagementId: string | null | undefined;
  /** A locked record: files open, nothing is attached or removed. */
  readOnly?: boolean;
  /**
   * The screen states beside the field why it is read only (Tax Audit's "This clause is locked.", a review note's own
   * line). Otherwise the field gives the service's reason itself, read only or not (fix round 8).
   */
  lockReasonShown?: boolean;
  /** For a table row: a paperclip with the count; the files and "Attach" are in a small pop-up. */
  compact?: boolean;
  /** Defaults to "Evidence". */
  label?: string;
  /** Title of the attach dialog. */
  dialogTitle?: string;
  /** Passed to the attach dialog for files uploaded there. */
  uploadFileType?: string;
  workpaperRef?: string;
  className?: string;
}

/** The compact paperclip's name and tooltip when its list could not be read. */
/** The failed read, named for its item (third window re-check), so each clip is told apart. */
const clipFailed = (label: string) => `${label}: files could not be loaded. Try again.`;

/** "This could not be done. Try again." beside a "Try again" button reads "This could not be done." */
const withoutTryAgain = (text: string) => text.replace(/\s*Try again\.?\s*$/i, '').trim() || text;

export function EvidenceLinksField({
  place,
  engagementId,
  readOnly = false,
  lockReasonShown = false,
  compact = false,
  label = 'Evidence',
  dialogTitle,
  uploadFileType,
  workpaperRef,
  className,
}: EvidenceLinksFieldProps) {
  const { links, loading, error, lockedMessage, remove, refresh } = useEvidenceLinks(place, engagementId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const clip = useRef<HTMLButtonElement>(null);
  // Fix round 6: the service says when the place takes no change now (its own lock, or a closed assignment). The
  // field is then read only. Fix round 8: it says why, also when the screen made it read only, unless the screen
  // says so itself (lockReasonShown); a locked or final year in an adjustment dialog gave no reason.
  const locked = readOnly || Boolean(lockedMessage);
  const canAttach = !locked && Boolean(place);
  // Attach waits for the list: until it is read (or after it failed) the field cannot say what is already here.
  const attachDisabled = loading || Boolean(error);

  const chips = (
    <EvidenceLinkChips
      links={links}
      readOnly={locked}
      onRemove={(link) => remove(link.fileId)}
    />
  );
  const lockNote = !lockReasonShown && lockedMessage ? (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground" role="status">
      <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      {lockedMessage}
    </p>
  ) : null;
  const status = error ? (
    <div className="flex flex-wrap items-center gap-2">
      {/* The words without their own "Try again": the button says it (fix round 6). */}
      <p className="text-xs text-destructive" role="alert">{withoutTryAgain(error)}</p>
      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => { void refresh(); }}>
        Try again
      </Button>
    </div>
  ) : loading && links.length === 0 ? (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      Loading…
    </p>
  ) : null;

  const dialog = canAttach ? (
    <AttachEvidenceDialog
      open={dialogOpen}
      onOpenChange={setDialogOpen}
      place={place}
      engagementId={engagementId}
      title={dialogTitle}
      uploadFileType={uploadFileType}
      workpaperRef={workpaperRef}
      returnFocusTo={compact ? clip : undefined}
    />
  ) : null;

  if (compact) {
    const count = links.length;
    // Fix round 8: a failed read is not "no files": the clip says so, and a click reads again.
    const clipLabel = error
      ? clipFailed(label)
      : count === 0 ? `${label}: no files attached` : `${label}: ${count} ${count === 1 ? 'file' : 'files'} attached`;
    return (
      <>
        <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              ref={clip}
              type="button"
              variant="ghost"
              size="sm"
              className={cn('h-7 gap-1 px-2 text-xs', error ? 'text-destructive' : count === 0 && 'text-muted-foreground', className)}
              aria-label={clipLabel}
              data-tip={clipLabel}
              onClick={() => { if (error) void refresh(); }}
            >
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {count > 0 && <span>{count}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-3 p-3">
            <p className="text-sm font-medium">{label}</p>
            {lockNote}
            {status}
            {!status && place && count === 0 && <p className="text-xs text-muted-foreground">No files attached.</p>}
            {chips}
            {canAttach && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={attachDisabled}
                onClick={() => {
                  setPopoverOpen(false);
                  setDialogOpen(true);
                }}
              >
                <Paperclip aria-hidden="true" />
                Attach
              </Button>
            )}
          </PopoverContent>
        </Popover>
        {dialog}
      </>
    );
  }

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{label}</span>
        {canAttach && (
          <Button type="button" variant="outline" size="sm" className="h-8" disabled={attachDisabled} onClick={() => setDialogOpen(true)}>
            <Paperclip aria-hidden="true" />
            Attach
          </Button>
        )}
      </div>
      {lockNote}
      {status}
      {/* Without a place (a record not saved yet) there is nothing to say: the caller decides. */}
      {!status && place && links.length === 0 && <p className="text-xs text-muted-foreground">No files attached.</p>}
      {chips}
      {dialog}
    </div>
  );
}
