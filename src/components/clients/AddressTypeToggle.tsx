// Which office an address is: Registered Office or Head Office. Click the chosen one again to clear it.
// Stored as 'registered' / 'head' (blank when not chosen) in clients.address_type.
import { cn } from '@/lib/utils';

export type AddressType = '' | 'registered' | 'head';

const OPTIONS: { value: Exclude<AddressType, ''>; label: string }[] = [
  { value: 'registered', label: 'Registered Office' },
  { value: 'head', label: 'Head Office' },
];

export function AddressTypeToggle({ value, onChange }: { value: string; onChange: (value: AddressType) => void }) {
  return (
    <div role="group" aria-label="Address type" className="inline-flex rounded-md border bg-muted/30 p-0.5">
      {OPTIONS.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? '' : o.value)}
            className={cn(
              'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
              on ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
