import { useState } from 'react';
import { Search } from 'lucide-react';
import { GlobalSearch } from './GlobalSearch';

/** The header's search box: a button that opens Global Search (also opened by Ctrl+K). */
export function HeaderSearch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search files, notes, assignments and screens"
        title="Search (Ctrl+K)"
        data-testid="global-search-button"
        className="flex h-10 w-full items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-left text-sm text-muted-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Search files, notes, assignments…</span>
        <kbd className="shrink-0 rounded border border-border px-1.5 text-[11px] font-medium">Ctrl K</kbd>
      </button>
      <GlobalSearch open={open} onOpenChange={setOpen} />
    </>
  );
}
