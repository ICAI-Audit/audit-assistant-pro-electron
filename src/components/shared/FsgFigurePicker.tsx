import { useState } from 'react';
import { AlertTriangle, ArrowDownToLine, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { useFsgFigures } from '@/hooks/useFsgFigures';
import { formatRupees, type FsgFigureKey, type FsgSource, type FsgYear, type FsgYearFigures } from '@/lib/fsgFigures';

type Fsg = ReturnType<typeof useFsgFigures>;
const YEAR_TEXT: Record<FsgYear, string> = { current: 'This year', previous: 'Last year' };

interface PickerProps {
  fsg: Fsg;
  /** One figure, or null for "fill every box". */
  figure: FsgFigureKey | null;
  years?: FsgYear[];
  label?: string;
  ariaLabel: string;
  onPick: (year: FsgYear, data: FsgYearFigures) => void;
}

/** The year choices with their amounts; the figure is written only when the user clicks one. */
export function FsgFigurePicker({ fsg, figure, years = ['current', 'previous'], label = 'Use FSG figure', ariaLabel, onPick }: PickerProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) void fsg.load(); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={ariaLabel} title={ariaLabel} className={label === 'FSG' ? 'h-5 px-1.5 text-[10px]' : 'h-7 shrink-0 gap-1.5 px-2 text-xs'}>
          {label !== 'FSG' && <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />}{label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2 p-3">
        <p className="text-sm font-semibold">Choose the year</p>
        {fsg.loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Reading Financial Statement Review...</p>}
        {!fsg.loading && fsg.error && <p className="text-sm text-destructive">{fsg.error}</p>}
        {!fsg.loading && !fsg.error && years.map((year) => {
          const data = fsg.figures?.[year] ?? null;
          const amount = data && figure ? data.figures[figure] : null;
          const usable = Boolean(data) && (!figure || amount !== null);
          return (
            <button key={year} type="button" disabled={!usable}
              onClick={() => { if (data) { onPick(year, data); setOpen(false); } }}
              className="block w-full rounded-lg border px-3 py-2 text-left hover:border-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent">
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium">{YEAR_TEXT[year]}{data ? ` (${data.yearLabel})` : ''}</span>
                {figure && amount !== null && <span className="text-sm font-semibold tabular-nums">{formatRupees(amount)}</span>}
              </span>
              <span className="block text-xs text-muted-foreground">{usable ? data?.source : 'Not available in Financial Statement Review'}</span>
              {data?.warnings.map((w) => (
                <span key={w} className="mt-1 flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-3 w-3 shrink-0" />{w}</span>
              ))}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

/** "From FSG" under a box, with an Update button when FSG now shows another figure. */
export function FsgSourceNote({ source, typed, fsg, onUpdate }: {
  source: FsgSource | undefined;
  /** The amount now in the box, in rupees. */
  typed: number;
  fsg: Fsg;
  onUpdate: (year: FsgYear, data: FsgYearFigures) => void;
}) {
  if (!source) return null;
  const data = fsg.figures?.[source.year] ?? null;
  const now = data?.figures[source.key] ?? null;
  const changedByUser = Math.abs(typed - source.amount) > 0.05 * Math.max(1, Math.abs(source.amount) / 1000);
  const stale = now !== null && Math.abs(now - source.amount) >= 1;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{changedByUser ? 'Typed by user (changed after using FSG)' : `From FSG: ${source.yearLabel}, ${source.source}`}</span>
      {stale && data && (
        <span className="flex items-center gap-1.5 text-amber-700">
          FSG now shows {formatRupees(now)}.
          <button type="button" className="font-semibold underline" onClick={() => onUpdate(source.year, data)}>Update</button>
        </span>
      )}
    </p>
  );
}
