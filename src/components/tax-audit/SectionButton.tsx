import { cn } from '@/lib/utils';

/** One entry of a "Sections" rail. A title such as "D. Books of Account" shows its letter in a neutral tile; the open one is solid blue. */
export function SectionButton({ title, done, total, active, onClick, compact = false }: { title: string; done: number; total: number; active: boolean; onClick: () => void; compact?: boolean }) {
  const match = /^([A-Z])\.\s+(.*)$/.exec(title);
  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      title={`${match ? match[2] : title} (${done}/${total})`}
      aria-label={compact ? `${match ? match[2] : title}, ${done} of ${total}` : undefined}
      className={cn('ta-row !gap-2.5 !px-3 !py-2', compact && '!justify-center !px-1', active && 'text-primary')}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E9EEF6] text-xs font-bold text-[#475569]',
          active && 'bg-primary text-primary-foreground'
        )}
      >
        {match ? match[1] : '•'}
      </span>
      {!compact && (
        <>
          <span className={cn('min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-medium leading-[18px]', active && 'font-semibold')}>{match ? match[2] : title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{done}/{total}</span>
        </>
      )}
    </button>
  );
}
