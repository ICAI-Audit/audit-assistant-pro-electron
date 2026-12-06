import type { ReactNode } from 'react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

/** One setting: title and plain-words help on the left, the control on the right, an optional follow-up beneath. */
export function SettingRow({
  title,
  description,
  reason,
  control,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  reason?: ReactNode;
  control: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="border-b border-border py-3 last:border-b-0">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {description && <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{description}</p>}
          {reason && <p className="mt-0.5 text-xs leading-5 text-subtle">{reason}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">{control}</div>
      </div>
      {children && (
        <div className="mt-3 space-y-3 rounded-r-lg border-l-[3px] border-primary/40 bg-muted/40 px-4 py-3">{children}</div>
      )}
    </div>
  );
}

/** A switch with its answer written beside it. */
export function SwitchAnswer({
  checked,
  onCheckedChange,
  disabled,
  label,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <>
      <span
        className={cn('w-7 text-right text-sm font-medium', checked ? 'text-foreground' : 'text-muted-foreground')}
        aria-hidden="true"
      >
        {checked ? 'Yes' : 'No'}
      </span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-label={label} />
    </>
  );
}
