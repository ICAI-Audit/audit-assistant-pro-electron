// Searchable State / Union Territory combobox (T-115). Same value contract as the text or select control it
// replaces: a plain string in, the canonical name out. A saved value that is not on the list stays selected until
// the user picks another one.
import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, ChevronDown, X } from 'lucide-react';
import { STATES_AND_UTS, isKnownState, normalise } from '@/shared/indiaStates';
import { cn } from '@/lib/utils';

export const UNKNOWN_STATE_HINT = 'Saved value - please choose a state';

export interface StateSelectProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  /** Shows a clear button. Only for optional fields. */
  clearable?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  /** Opens at once with the focus in the box (grid cell editing). */
  autoFocus?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  'data-testid'?: string;
  'data-unfilled'?: string;
}

interface Option { value: string; label: string; group: string; gstCode?: number }

export function filterStates(query: string): Option[] {
  const q = query.trim().toLowerCase().replace(/&/g, 'and');
  const all = STATES_AND_UTS.map((r) => ({ value: r.name, label: r.name, group: r.group as string, gstCode: r.gstCode }));
  if (!q) return all;
  const starts = (o: Option) => o.label.toLowerCase().split(' ').some((word) => word.startsWith(q)) || o.label.toLowerCase().startsWith(q);
  // An alias or two-letter code typed in full ("Orissa", "TN") also finds its State.
  const alias = isKnownState(query) ? normalise(query) : '';
  const hits = all.filter((o) => o.label === alias || o.label.toLowerCase().includes(q));
  // Within each group, names that start with the typed text come first.
  return (['States', 'Union Territories'] as const).flatMap((group) => {
    const rows = hits.filter((o) => o.group === group);
    return [...rows.filter((o) => o.label === alias), ...rows.filter((o) => o.label !== alias && starts(o)), ...rows.filter((o) => o.label !== alias && !starts(o))];
  });
}

export const StateSelect = React.forwardRef<HTMLInputElement, StateSelectProps>(function StateSelect(
  { value, onChange, id, name, disabled, required, clearable, placeholder = 'Select state', className, inputClassName, autoFocus, ...aria },
  ref,
) {
  const saved = String(value ?? '');
  const unknown = saved.trim() !== '' && !isKnownState(saved);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
  const uid = React.useId();
  const listId = `${uid}-list`;
  const hintId = `${uid}-hint`;
  const optionId = (index: number) => `${uid}-option-${index}`;

  const options = React.useMemo(() => {
    const matches = filterStates(query);
    // An unrecognised saved value stays the first choice, so it is never lost by opening the list.
    return unknown && !query ? [{ value: saved, label: saved, group: 'Saved value' }, ...matches] : matches;
  }, [query, unknown, saved]);

  const selectedIndex = () => {
    const wanted = unknown ? saved : normalise(saved);
    const all = unknown ? [saved, ...STATES_AND_UTS.map((r) => r.name)] : STATES_AND_UTS.map((r) => r.name);
    return Math.max(0, all.indexOf(wanted));
  };

  const show = () => {
    if (disabled || open) return;
    setQuery('');
    setActive(selectedIndex());
    setOpen(true);
  };
  const close = () => { setOpen(false); setQuery(''); };
  const choose = (option: Option | undefined) => {
    if (option && option.value !== saved) onChange(option.value);
    close();
  };

  React.useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open, options]);

  // Inside a modal dialog the page's scroll lock would swallow the wheel over the portalled list.
  const attachList = React.useCallback((node: HTMLDivElement | null) => {
    listRef.current = node;
    node?.addEventListener('wheel', (event) => event.stopPropagation());
    node?.addEventListener('touchmove', (event) => event.stopPropagation());
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    const last = options.length - 1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { show(); return; }
      setActive((i) => (event.key === 'ArrowDown' ? (i >= last ? 0 : i + 1) : (i <= 0 ? last : i - 1)));
    } else if (open && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      setActive(event.key === 'Home' ? 0 : last);
    } else if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      choose(options[active]);
    } else if (event.key === 'Escape') {
      if (!open) return;
      // Only the list closes: the dialog around it stays.
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      close();
    } else if (event.key === 'Tab') {
      close();
    }
  };

  let lastGroup = '';
  return (
    <div className={cn('w-full', className)}>
      <PopoverPrimitive.Root open={open} onOpenChange={(next) => (next ? show() : close())}>
        <PopoverPrimitive.Anchor asChild>
          <div className="relative">
            <input
              ref={inputRef}
              id={id}
              name={name}
              type="text"
              role="combobox"
              autoComplete="off"
              spellCheck={false}
              autoFocus={autoFocus}
              disabled={disabled}
              aria-required={required || undefined}
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={open && options[active] ? optionId(active) : undefined}
              aria-label={aria['aria-label']}
              aria-labelledby={aria['aria-labelledby']}
              aria-describedby={[aria['aria-describedby'], unknown ? hintId : ''].filter(Boolean).join(' ') || undefined}
              aria-invalid={aria['aria-invalid']}
              data-testid={aria['data-testid']}
              data-unfilled={aria['data-unfilled']}
              className={cn(
                'flex h-10 w-full rounded-md border border-input bg-background py-2 pl-3 text-sm ring-offset-background placeholder:text-muted-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                'disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive',
                clearable && saved ? 'pr-14' : 'pr-9',
                inputClassName,
              )}
              placeholder={open && saved ? saved : placeholder}
              value={open ? query : saved}
              onFocus={show}
              onClick={show}
              onChange={(event) => { if (!open) setOpen(true); setQuery(event.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              onBlur={(event) => { if (!listRef.current?.contains(event.relatedTarget as Node)) close(); }}
            />
            {clearable && saved && !disabled && (
              <button
                type="button"
                aria-label="Clear state"
                title="Clear state"
                className="absolute right-8 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => { onChange(''); close(); }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
          </div>
        </PopoverPrimitive.Anchor>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={(event) => { event.preventDefault(); close(); }}
            onInteractOutside={(event) => { if (event.target === inputRef.current) event.preventDefault(); }}
            className="pointer-events-auto z-[1000] w-[var(--radix-popover-trigger-width)] min-w-[15rem] rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <div ref={attachList} id={listId} role="listbox" aria-label="States and Union Territories" tabIndex={-1}
              className="max-h-[min(18rem,var(--radix-popover-content-available-height))] overflow-y-auto">
              {options.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">No matching state</div>}
              {options.map((option, index) => {
                const heading = option.group !== lastGroup ? option.group : '';
                lastGroup = option.group;
                const selected = option.value === saved || (!unknown && option.value === normalise(saved));
                return (
                  <React.Fragment key={`${option.group}:${option.value}`}>
                    {heading && <div role="presentation" className="px-2 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{heading}</div>}
                    <div
                      id={optionId(index)}
                      data-index={index}
                      role="option"
                      aria-selected={selected}
                      className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                        index === active && 'bg-brand-tint text-brand-pressed dark:text-brand-on-dark', selected && 'font-semibold')}
                      onMouseMove={() => { if (index !== active) setActive(index); }}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(option)}
                    >
                      <Check aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-brand', !selected && 'invisible')} />
                      <span className="flex-1">{option.label}</span>
                      {option.gstCode !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{option.gstCode}</span>}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      {unknown && <p id={hintId} className="mt-1 text-xs text-warning-ink">{UNKNOWN_STATE_HINT}</p>}
    </div>
  );
});
