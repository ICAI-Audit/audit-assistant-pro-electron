/**
 * Presentation-only building blocks for the redesigned workflow pages: one header row, segmented tabs,
 * 10px cards that scroll inside themselves, and a left rail. No data or behaviour lives here.
 * The matching tokens (crimson primary, 36px controls) are scoped by `.vera-page` in index.css.
 */
import { createContext, forwardRef, HTMLAttributes, ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Info, LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Fills the main area so panes scroll and the page does not. */
export const VeraPage = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('vera-page flex h-full min-h-0 flex-col gap-4', className)} {...props} />
  ),
);
VeraPage.displayName = 'VeraPage';

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-2xl font-bold leading-9 text-foreground">{title}</h1>
      {children}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Class names that turn the shared Radix tabs into one segmented control. */
export const segmentedList = 'h-10 flex-nowrap gap-1 border-0 bg-muted p-1';
export const segmentedTrigger =
  'h-8 gap-2 px-3 py-0 text-sm font-medium text-muted-foreground hover:bg-card/60 hover:text-foreground data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-sm';

/** Tab content that takes the remaining height (Radix hides the inactive ones). */
export const fillContent = 'mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex';

export const Panel = forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>(({ className, ...props }, ref) => (
  <section
    ref={ref}
    className={cn('flex min-w-0 flex-col rounded-[10px] border bg-card shadow-sm', className)}
    {...props}
  />
));
Panel.displayName = 'Panel';

const TONES = {
  primary: 'bg-primary/10 text-primary',
  info: 'bg-info-soft text-info-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  violet: 'bg-violet-soft text-violet-ink',
  neutral: 'bg-neutral-soft text-neutral-ink',
} as const;
export type Tone = keyof typeof TONES;

export function IconTile({ icon: Icon, tone = 'info' }: { icon: LucideIcon; tone?: Tone }) {
  return (
    <span className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', TONES[tone])} aria-hidden="true">
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function Chip({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone], className)}>
      {children}
    </span>
  );
}

export function PanelHeader({
  icon,
  tone,
  title,
  subtitle,
  actions,
  className,
}: {
  icon?: LucideIcon;
  tone?: Tone;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex shrink-0 flex-wrap items-center gap-3 border-b px-5 py-3', className)}>
      {icon && <IconTile icon={icon} tone={tone} />}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold leading-6 text-foreground">{title}</h2>
        {subtitle && <p className="text-[13px] leading-5 text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The scrolling part of a panel. */
export const PanelBody = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn('min-h-0 flex-1 overflow-y-auto scrollbar-thin px-5 py-4', className)} {...props} />
));
PanelBody.displayName = 'PanelBody';

export function PanelFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <footer className={cn('flex shrink-0 flex-wrap items-center gap-2 border-t px-5 py-3', className)}>{children}</footer>;
}

export function Callout({ children, tone = 'info', className }: { children: ReactNode; tone?: 'info' | 'warning' | 'success'; className?: string }) {
  return (
    <div className={cn('flex items-start gap-3 rounded-[10px] px-4 py-3 text-sm', TONES[tone], className)}>
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A titled box inside a pane. */
export function Box({ title, className, children }: { title?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('space-y-3 rounded-[10px] border bg-card px-4 py-3', className)}>
      {title && <p className="text-sm font-semibold text-foreground">{title}</p>}
      {children}
    </div>
  );
}

/** Left rail: the list, its caption and its items (used as TabsList / TabsTrigger class names). */
export const railLayout = 'grid min-h-0 flex-1 grid-cols-[230px_minmax(0,1fr)]';
export const railColumn = 'flex min-h-0 flex-col gap-2 overflow-y-auto scrollbar-thin border-r bg-muted/40 p-3';
export const railCaption = 'px-3 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground';
export const railList = 'flex w-full flex-col items-stretch gap-1 border-0 bg-transparent p-0';
export const railTrigger =
  'h-9 justify-start whitespace-normal border-l-[3px] border-transparent px-3 py-0 text-left text-sm font-medium text-foreground/80 hover:bg-muted data-[state=active]:border-primary data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none';

export const dangerOutline = 'border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive';

/** Dashed box shown where uploads will appear. */
export function EmptyUploads({ formats }: { formats?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed bg-muted/40 px-4 py-4 text-center">
      <p className="text-sm font-medium text-foreground/80">No uploads yet</p>
      {formats && <p className="text-[13px] text-muted-foreground">{formats}</p>}
    </div>
  );
}

/** The page header's action area. A tab's own component places its buttons there, keeping its handlers. */
export const HeaderSlot = createContext<HTMLElement | null>(null);

export function HeaderActions({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  return slot ? createPortal(children, slot) : <div className="flex flex-wrap gap-2">{children}</div>;
}
