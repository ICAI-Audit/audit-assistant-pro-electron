// The Client Master workspace: a fixed header, a fixed left navigation of sections, one scrolling content area and a fixed footer.
// Used by Add / Edit Client (ClientFormDialog) and, through it, by Edit Auditee in Financial Statement Review, so a client is read and
// edited in the same place and the same way.
//
// Presentation only: it holds no client data and saves nothing. Every section stays mounted (the inactive ones are hidden), so
// what was typed in one section is still there after visiting another. Colours come from the theme tokens, so light and dark
// themes both work. On a narrow window the navigation becomes a drop-down above the content.
import { createContext, useContext, type KeyboardEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface ProfileSectionDef {
  id: string;
  label: string;
  /** The navigation group it sits under. */
  group: string;
  icon: LucideIcon;
  /** How many fields in this section fail validation. */
  errors?: number;
  /** Something in this section was edited and not yet saved. */
  dirty?: boolean;
}

/** "ABC Corporation Ltd" -> "AC": the first letters of the first two words. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return (words[0][0] + (words.length > 1 ? words[1][0] : '')).toUpperCase();
}

const ActiveSection = createContext('');

/** One section's content. Only the open one is visible; all stay mounted. */
export function WorkspacePanel({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  const active = useContext(ActiveSection);
  return (
    <section id={`panel-${id}`} role="tabpanel" aria-labelledby={`nav-${id}`} hidden={active !== id} className="space-y-6">
      <header className="space-y-1 border-b pb-4">
        <h2 className="text-lg font-semibold leading-tight text-foreground">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
    </section>
  );
}

/** A titled group of fields inside a panel: 24px between groups, 16px between fields. */
export function PanelGroup({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-4">
      {title && (
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      )}
      {children}
    </div>
  );
}

interface ShellProps {
  open: boolean;
  /** Called when the user closes the dialog (X, Esc, outside click). The owner decides whether to ask first. */
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  /** The name being edited: shown as initials in the badge. */
  name: string;
  /** A small chip beside the title, for example Active. */
  status?: ReactNode;
  sections: ProfileSectionDef[];
  active: string;
  onActiveChange: (id: string) => void;
  footerNote?: ReactNode;
  footer: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

export function ProfileFormShell({ open, onOpenChange, title, subtitle, name, status, sections, active, onActiveChange, footerNote, footer, onKeyDown, children }: ShellProps) {
  const initials = initialsOf(name);
  const groups = sections.reduce<{ group: string; items: ProfileSectionDef[] }[]>((acc, s) => {
    const g = acc.find((x) => x.group === s.group);
    if (g) g.items.push(s); else acc.push({ group: s.group, items: [s] });
    return acc;
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[90vh] max-h-[860px] w-[calc(100vw-1.5rem)] max-w-[1180px] flex-col gap-0 overflow-hidden p-0 max-md:h-[100dvh] max-md:max-h-none max-md:w-screen max-md:max-w-none max-md:rounded-none"
        onKeyDown={onKeyDown}
      >
        <header className="flex shrink-0 items-center gap-3.5 border-b bg-card px-6 py-3.5 pr-14">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
            {initials || '+'}
          </span>
          <div className="min-w-0 flex-1 text-left">
            <DialogTitle className="text-base leading-tight">{title}</DialogTitle>
            {subtitle && <DialogDescription className="truncate text-xs">{subtitle}</DialogDescription>}
          </div>
          {status}
        </header>

        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <nav aria-label="Client sections" className="hidden w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-muted/30 p-3 md:flex">
            {groups.map(({ group, items }) => (
              <div key={group} className="space-y-0.5">
                <p className="px-3 pb-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">{group}</p>
                {items.map(({ id, label, icon: Icon, errors = 0, dirty }) => (
                  <button
                    key={id}
                    id={`nav-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={active === id}
                    onClick={() => onActiveChange(id)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                      active === id ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {errors > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[0.6875rem] font-semibold text-destructive-foreground" title={`${errors} field${errors === 1 ? '' : 's'} need attention`}>
                        {errors}
                      </span>
                    )}
                    {errors === 0 && dirty && <span aria-label="Unsaved changes" title="Unsaved changes" className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto">
            <div className="border-b bg-muted/30 p-3 md:hidden">
              <select
                aria-label="Section"
                value={active}
                onChange={(e) => onActiveChange(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {sections.map((s) => <option key={s.id} value={s.id}>{s.label}{s.errors ? ` (${s.errors} to fix)` : ''}</option>)}
              </select>
            </div>
            <div className="mx-auto w-full max-w-3xl px-6 py-6 md:px-8">
              <ActiveSection.Provider value={active}>{children}</ActiveSection.Provider>
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t bg-card px-6 py-3">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">{footerNote}</p>
          <div className="ml-auto flex items-center gap-2">{footer}</div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
