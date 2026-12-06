import type { ReactNode } from 'react';
import { Panel } from '@/components/vera/layout';

/** A titled card for one part of a tab: heading, optional reference line and actions, then the body. */
export function SectionCard({
  title,
  subtitle,
  reference,
  actions,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  reference?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Panel>
      <header className="flex flex-wrap items-start gap-3 border-b px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold leading-6 text-foreground">{title}</h2>
          {subtitle && <p className="text-[13px] leading-5 text-muted-foreground">{subtitle}</p>}
          {reference && <p className="text-xs leading-5 text-subtle">{reference}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="space-y-3 px-5 py-4">{children}</div>
    </Panel>
  );
}
