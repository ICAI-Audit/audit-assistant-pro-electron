import { useId } from 'react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';

/** One choice per line, each written as a full sentence. */
export function ChoiceList({
  value,
  onValueChange,
  options,
  disabled,
  label,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  label: string;
}) {
  const base = useId();
  return (
    <RadioGroup value={value} onValueChange={onValueChange} disabled={disabled} aria-label={label} className="gap-2">
      {options.map((option, index) => {
        const id = `${base}-${index}`;
        const selected = option.value === value;
        return (
          <label
            key={option.value}
            htmlFor={id}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-3 text-sm transition-colors motion-reduce:transition-none',
              selected ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-foreground/80',
              !selected && !disabled && 'hover:bg-muted/60',
              'focus-within:outline focus-within:outline-2 focus-within:outline-primary',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <RadioGroupItem id={id} value={option.value} className="mt-0.5" />
            <span className="min-w-0 flex-1 leading-5">{option.label}</span>
          </label>
        );
      })}
    </RadioGroup>
  );
}
