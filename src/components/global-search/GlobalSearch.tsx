import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useEngagement } from '@/contexts/EngagementContext';
import { useToast } from '@/hooks/use-toast';
import { chooseResult } from './chooseResult';
import { hitValue, renderedValues, screenValue, placeRowText, placeRowValue } from './listModel';
import { hitDetail, matchScreens } from './searchModel';
import type { SearchHit, SearchUse } from './types';
import { useGlobalSearch } from './useGlobalSearch';
import { useGlobalSearchShortcut } from './useGlobalSearchShortcut';

const MIN_LETTERS = 2;
// The Tax Audit theme draws a clipped ring on every focused dialog control; the only field here needs none (the caret shows focus).
const NO_RING = { outline: 'none', boxShadow: 'none' } as const;
const MORE = 'Showing the first 8. Type more to narrow.';
const NOT_IN_LIST = 'This assignment is not in your list. Open Assignments to check.';

const Line = ({ name, detail, snippet = '' }: { name: string; detail: string; snippet?: string }) => (
  <div className="flex min-w-0 flex-col">
    <span className="truncate text-sm font-medium" title={name}>{name}</span>
    {snippet && <span className="truncate text-sm" title={snippet}>{snippet}</span>}
    {detail && <span className="truncate text-xs text-muted-foreground" title={detail}>{detail}</span>}
  </div>
);

export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [text, setText] = useState('');
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currentEngagement, engagements, setCurrentEngagement } = useEngagement();
  const { data, loading, error } = useGlobalSearch(text);
  useGlobalSearchShortcut(useCallback(() => onOpenChange(true), [onOpenChange]));

  useEffect(() => {
    if (open) setText('');
  }, [open]);

  const trimmed = text.trim();
  const currentEngagementId = currentEngagement?.id ?? null;
  const currentClientId = currentEngagement?.client_id ?? null;
  const screens = matchScreens(text);
  const files = data?.files ?? [];
  const notes = data?.notes ?? [];
  const assignments = data?.assignments ?? [];
  const values = renderedValues(files, notes, assignments, screens);
  const firstValue = values[0] ?? '';
  const [selected, setSelected] = useState('');
  // Highlight the top row whenever the rows change (results arrive, text changes); arrow keys move it afterwards.
  const rowsKey = values.join('|');
  useEffect(() => {
    setSelected(firstValue);
  }, [rowsKey, firstValue, trimmed]);
  const nothing = !!data && !loading && !files.length && !notes.length && !assignments.length && !screens.length;
  // No row yet and no answer yet (the first word typed): say so, so the list is never blank.
  const searching = trimmed.length >= MIN_LETTERS && !error && !nothing && values.length === 0;

  const choosing = useRef(false);
  const choose = async (hit: SearchHit, route?: string) => {
    if (choosing.current) return;
    choosing.current = true;
    onOpenChange(false);
    let outcome;
    try {
      outcome = await chooseResult({
        hit,
        typed: trimmed,
        engagements,
        currentEngagementId,
        currentClientId,
        setCurrentEngagement,
        navigate,
        route,
      });
    } finally {
      choosing.current = false;
    }
    if (outcome === 'unavailable') toast({ description: NOT_IN_LIST });
  };

  const choosePlace = (href: string) => {
    onOpenChange(false);
    navigate(href);
  };

  const hitItem = (hit: SearchHit) => (
    <CommandItem key={`${hit.kind}:${hit.id}`} value={hitValue(hit)} onSelect={() => void choose(hit)}>
      <Line name={hit.name} snippet={hit.snippet ?? ''} detail={hitDetail(hit, currentEngagementId, currentClientId)} />
    </CommandItem>
  );

  // T-141 step 15: under a Vault file, one row per place it is used; choosing one opens that place.
  const placeItem = (hit: SearchHit, use: SearchUse) => (
    <CommandItem key={placeRowValue(hit, use)} value={placeRowValue(hit, use)} onSelect={() => void choose(hit, use.route)} className="pl-6">
      <Line name={placeRowText(use)} detail="" />
    </CommandItem>
  );
  const fileItems = (hit: SearchHit) => [hitItem(hit), ...(hit.uses ?? []).map((use) => placeItem(hit, use))];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 shadow-lg">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command shouldFilter={false} vimBindings={false} value={selected} onValueChange={setSelected} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2">
          <CommandInput className="pr-8" style={NO_RING} value={text} onValueChange={setText} placeholder="Search files, notes, assignments and screens…" />
          <CommandList className="max-h-[min(60vh,420px)]">
            {trimmed.length < MIN_LETTERS && <p className="py-6 text-center text-sm text-muted-foreground">Type at least 2 letters.</p>}
            {searching && <p className="py-6 text-center text-sm text-muted-foreground">Searching…</p>}
            {error && <p role="alert" className="py-6 text-center text-sm text-destructive">{error}</p>}
            {nothing && <p className="py-6 text-center text-sm text-muted-foreground">{`Nothing found for “${trimmed}”.`}</p>}
            {files.length > 0 && (
              <CommandGroup heading="Files">
                {files.flatMap(fileItems)}
                {data?.filesMore && <p className="px-2 py-1.5 text-xs text-muted-foreground">{MORE}</p>}
              </CommandGroup>
            )}
            {notes.length > 0 && (
              <CommandGroup heading="Notes and working papers">
                {notes.map(hitItem)}
                {data?.notesMore && <p className="px-2 py-1.5 text-xs text-muted-foreground">{MORE}</p>}
              </CommandGroup>
            )}
            {assignments.length > 0 && (
              <CommandGroup heading="Assignments">
                {assignments.map(hitItem)}
                {data?.assignmentsMore && <p className="px-2 py-1.5 text-xs text-muted-foreground">{MORE}</p>}
              </CommandGroup>
            )}
            {screens.length > 0 && (
              <CommandGroup heading="Screens">
                {screens.map((s) => (
                  <CommandItem key={s.href} value={screenValue(s)} onSelect={() => choosePlace(s.href)}>
                    <Line name={s.name} detail={s.group} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
