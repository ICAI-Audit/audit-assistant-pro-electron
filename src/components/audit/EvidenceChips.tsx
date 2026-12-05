import { FileText, X } from 'lucide-react';

export interface EvidenceChip {
  id: string;
  file_name: string;
  file_path: string;
}

interface EvidenceChipsProps {
  attachments: readonly EvidenceChip[];
  /** Clicking a file name downloads the file from the Evidence Vault. */
  onOpen: (attachment: EvidenceChip) => void;
  /** Left out for a user who may not delete: no remove button is shown. Asked before it runs. */
  onRemove?: (attachment: EvidenceChip) => void;
  className?: string;
}

/**
 * T-140 step 3: the files attached to a box, a line item or the execution, shown where they belong. The name
 * downloads the file; the cross removes only the link (the file stays in the Evidence Vault).
 */
export function EvidenceChips({ attachments, onOpen, onRemove, className }: EvidenceChipsProps) {
  if (attachments.length === 0) return null;
  return (
    <ul className={className ?? 'flex flex-wrap gap-2'} aria-label="Attached files">
      {attachments.map((attachment) => (
        <li
          key={attachment.id}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pl-2 pr-1 text-xs text-foreground"
        >
          <FileText className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <button
            type="button"
            className="max-w-[16rem] truncate rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpen(attachment)}
            aria-label={`Download ${attachment.file_name}`}
          >
            {attachment.file_name}
          </button>
          {onRemove && (
            <button
              type="button"
              className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onRemove(attachment)}
              aria-label={`Remove ${attachment.file_name}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
