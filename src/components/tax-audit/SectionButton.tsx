import { cn } from '@/lib/utils';

/** One entry of a "Sections" rail. A title such as "D. Books of Account" shows its letter in a tile. */
export function SectionButton({ title, done, total, active, onClick }: { title: string; done: number; total: number; active: boolean; onClick: () => void }) {
  const match = /^([A-Z])\.\s+(.*)$/.exec(title);
  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-md border border-transparent px-2 py-1.5 text-left hover:bg-muted',
        active && 'border-primary/20 bg-primary/10 text-primary hover:bg-primary/10'
      )}
    >
      <span className={cn('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-bold text-muted-foreground', active && 'bg-primary text-primary-foreground')}>
        {match ? match[1] : '•'}
      </span>
      <span className="min-w-0 flex-1 text-[13px] font-medium leading-[18px]">{match ? match[2] : title}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{done}/{total}</span>
    </button>
  );
}
