import { FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDisplayDate } from '@/utils/displayDate.js';

interface SavedDraftNoticeProps {
  /** The saved document row (needs updated_at / created_at); nothing is shown when it is empty. */
  document: { updated_at?: string | null; created_at?: string | null } | null | undefined;
  onOpen: () => void;
}

/** Shown on a document's start screen when a draft was saved earlier, so it can be opened again. */
export function SavedDraftNotice({ document, onOpen }: SavedDraftNoticeProps) {
  if (!document) return null;
  const savedAt = document.updated_at || document.created_at;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
      <div className="text-sm">
        <p className="font-medium">Saved draft available</p>
        {savedAt && <p className="text-xs text-muted-foreground">Last saved {formatDisplayDate(savedAt, { time: true })}</p>}
      </div>
      <Button
        size="sm"
        onClick={onOpen}
        data-tip="Reopen your saved draft exactly as you left it. Nothing is overwritten."
      >
        <FolderOpen className="mr-2 h-4 w-4" />
        Open saved draft
      </Button>
    </div>
  );
}
