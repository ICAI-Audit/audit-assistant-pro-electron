import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useTeamMembers } from '@/hooks/useTeamMembers';
import { usePartners } from '@/hooks/usePartners';

interface SignatoryComboboxProps {
  value: string;
  onChange: (name: string) => void;
  /** Called when a team member is picked from the list; membershipNumber is set when a matching partner record exists. */
  onSelectMember?: (member: { name: string; membershipNumber: string | null }) => void;
  placeholder?: string;
}

/**
 * Signatory field that supports both entry modes: free typing with the keyboard,
 * or picking a person from the team list via the dropdown.
 */
export function SignatoryCombobox({ value, onChange, onSelectMember, placeholder = 'Partner Name' }: SignatoryComboboxProps) {
  const { members } = useTeamMembers();
  const { partners } = usePartners();
  const [open, setOpen] = useState(false);

  const options = useMemo(() => {
    const query = value.trim().toLowerCase();
    return members
      .filter((m) => m.full_name)
      .filter((m) => !query || m.full_name.toLowerCase().includes(query))
      .slice(0, 50);
  }, [members, value]);

  const pick = (member: (typeof members)[number]) => {
    const partner = partners.find(
      (p) => (p.user_id && p.user_id === member.user_id) || p.name.trim().toLowerCase() === member.full_name.trim().toLowerCase(),
    );
    onChange(member.full_name);
    onSelectMember?.({ name: member.full_name, membershipNumber: partner?.membership_number ?? null });
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative">
          <Input
            placeholder={placeholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            data-tip="Type the signatory's name, or press the arrow to choose someone from your team list."
            className="pr-9"
          />
          <button
            type="button"
            aria-label="Choose from team list"
            data-tip="Choose the signatory from your team list"
            onClick={() => setOpen((o) => !o)}
            className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 p-1" onOpenAutoFocus={(e) => e.preventDefault()}>
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Team list</p>
        <div className="max-h-60 overflow-auto">
          {options.length === 0 ? (
            <p className="px-2 py-2 text-sm text-muted-foreground">No team members match. Keep typing to enter a name manually.</p>
          ) : (
            options.map((m) => (
              <button
                key={m.user_id}
                type="button"
                onClick={() => pick(m)}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span className="truncate">{m.full_name}</span>
                <span className="shrink-0 text-xs capitalize text-muted-foreground">{m.role}</span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
