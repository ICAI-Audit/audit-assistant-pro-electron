import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { CLIENT_CATEGORIES, type ClientCategorySelection } from '@/data/clientCategories';

interface ClientCategoryPickerProps {
  value: ClientCategorySelection;
  onChange: (value: ClientCategorySelection) => void;
  required?: boolean;
}

/** A drop-down of client categories: tick one or more; "Others (Specify)" opens a text box. */
export function ClientCategoryPicker({ value, onChange, required }: ClientCategoryPickerProps) {
  const uid = useId();
  const toggle = (category: string, checked: boolean) => {
    const categories = checked
      ? [...value.categories, category]
      : value.categories.filter((c) => c !== category);
    onChange({ ...value, categories });
  };

  const chosen = [...value.categories, ...(value.others ? [value.othersText.trim() || 'Others'] : [])];
  const row = 'flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-muted';

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`${uid}-trigger`}>Category / Nature of Business{required ? ' *' : ''}</Label>
      <Popover>
        <PopoverTrigger asChild>
          <button
            id={`${uid}-trigger`}
            type="button"
            className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className={cn('min-w-0 truncate', chosen.length === 0 && 'text-muted-foreground')}>
              {chosen.length ? chosen.join(', ') : 'Select category'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-1.5">
          {CLIENT_CATEGORIES.map((category) => (
            <label key={category} className={row}>
              <Checkbox
                checked={value.categories.includes(category)}
                onCheckedChange={(checked) => toggle(category, checked === true)}
              />
              {category}
            </label>
          ))}
          <label className={row}>
            <Checkbox
              checked={value.others}
              onCheckedChange={(checked) => onChange({ ...value, others: checked === true })}
            />
            Others (Specify)
          </label>
          {value.others && (
            <Input
              value={value.othersText}
              onChange={(e) => onChange({ ...value, othersText: e.target.value })}
              placeholder="Specify the category"
              aria-label="Specify the category"
              className="mt-1 h-9"
              autoFocus
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
