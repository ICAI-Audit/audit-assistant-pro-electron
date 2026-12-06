import type { ReactNode } from 'react';
import { AlertCircle, type LucideIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { IconTile } from '@/components/vera/layout';

/** Placeholder shapes while a tab loads. The label is read aloud, not shown. */
export function ReportSkeleton({ shape, label }: { shape: 'page' | 'rows' | 'form'; label: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      {shape === 'page' && (
        <>
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-64 w-full" />
        </>
      )}
      {shape === 'rows' && (
        <>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </>
      )}
      {shape === 'form' && (
        <>
          <Skeleton className="h-5 w-1/4" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: ReactNode;
  text?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[10px] border border-dashed bg-muted/40 px-6 py-8 text-center">
      <IconTile icon={icon} tone="neutral" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {text && <p className="text-[13px] leading-5 text-muted-foreground">{text}</p>}
      </div>
      {action}
    </div>
  );
}

export function LoadFailed({ text, onRetry }: { text: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-[10px] bg-danger-soft px-4 py-3 text-sm text-danger-ink">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{text}</div>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
