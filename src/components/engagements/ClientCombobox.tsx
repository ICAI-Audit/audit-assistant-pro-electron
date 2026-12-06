import { useState, useMemo } from 'react';
import { Check, ChevronsUpDown, Pencil, Plus, Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { Client } from '@/hooks/useClients';

interface ClientComboboxProps {
  clients: Client[];
  value: string;
  /** The chosen client's name and record id (T-146: the id, so two clients with one name are told apart). */
  onSelect: (clientName: string, clientId: string) => void;
  /** The chosen client's id, to tick the right row when two clients share a name. */
  selectedId?: string;
  onCreateNew: () => void;
  /** Opens the client for editing; a pencil shows on each row when it is given. */
  onEdit?: (client: Client) => void;
  disabled?: boolean;
}

export function ClientCombobox({
  clients,
  value,
  onSelect,
  selectedId,
  onCreateNew,
  onEdit,
  disabled = false,
}: ClientComboboxProps) {
  const [open, setOpen] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [industryFilter, setIndustryFilter] = useState<string | null>(null);

  // Get unique industries
  const industries = useMemo(() => {
    const industrySet = new Set<string>();
    clients.forEach((client) => {
      if (client.industry) {
        industrySet.add(client.industry);
      }
    });
    return Array.from(industrySet).sort();
  }, [clients]);

  // Filter clients by search and industry
  const filteredClients = useMemo(() => {
    return clients.filter((client) => {
      const matchesSearch = client.name.toLowerCase().includes(searchValue.toLowerCase());
      const matchesIndustry = !industryFilter || client.industry === industryFilter;
      return matchesSearch && matchesIndustry;
    });
  }, [clients, searchValue, industryFilter]);

  // Group clients by industry
  const groupedClients = useMemo(() => {
    const groups: Record<string, Client[]> = {};
    filteredClients.forEach((client) => {
      const industry = client.industry || 'Other';
      if (!groups[industry]) {
        groups[industry] = [];
      }
      groups[industry].push(client);
    });
    return groups;
  }, [filteredClients]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between"
          disabled={disabled}
        >
          {value || 'Select client...'}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-full min-w-[300px] p-0 bg-popover z-50" align="start">
        <Command>
          <CommandInput
            placeholder="Search clients..."
            value={searchValue}
            onValueChange={setSearchValue}
          />
          
          {/* Industry filter badges */}
          {industries.length > 0 && (
            <div className="flex flex-wrap gap-1 p-2 border-b">
              <Badge
                variant={industryFilter === null ? 'default' : 'outline'}
                className="cursor-pointer text-xs"
                onClick={() => setIndustryFilter(null)}
              >
                All
              </Badge>
              {industries.map((industry) => (
                <Badge
                  key={industry}
                  variant={industryFilter === industry ? 'default' : 'outline'}
                  className="cursor-pointer text-xs"
                  onClick={() => setIndustryFilter(industryFilter === industry ? null : industry)}
                >
                  {industry}
                </Badge>
              ))}
            </div>
          )}

          <CommandList>
            <CommandEmpty>
              <div className="py-3 text-center text-sm text-muted-foreground">
                <div>No client found.</div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    onCreateNew();
                    setOpen(false);
                    setSearchValue('');
                    setIndustryFilter(null);
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add new client
                </Button>
              </div>
            </CommandEmpty>
            
            {Object.entries(groupedClients).map(([industry, industryClients]) => (
              <CommandGroup key={industry} heading={industry}>
                {industryClients.map((client) => {
                  const inactive = client.status && client.status !== 'active';
                  return (
                  <CommandItem
                    key={client.id}
                    value={`${client.name} ${client.id}`}
                    disabled={Boolean(inactive)}
                    title={inactive ? 'Inactive client. Make it active in Settings > Clients to start an engagement.' : undefined}
                    className={inactive ? 'opacity-60' : undefined}
                    onSelect={() => {
                      if (inactive) return;
                      onSelect(client.name, client.id);
                      setOpen(false);
                      setSearchValue('');
                      setIndustryFilter(null);
                    }}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        (selectedId ? selectedId === client.id : value === client.name) ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3 w-3 text-muted-foreground" />
                      {client.name}
                      {inactive && <Badge variant="outline" className="text-[10px]">Inactive</Badge>}
                    </div>
                    {onEdit && (
                      // the pencil edits this client; it must not also select it
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label={`Edit ${client.name}`}
                        title="Edit client details"
                        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        onPointerUp={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setOpen(false);
                          setSearchValue('');
                          setIndustryFilter(null);
                          onEdit(client);
                        }}
                        className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
            
            <CommandSeparator />
            <CommandGroup>
              <CommandItem
                onSelect={() => {
                  onCreateNew();
                  setOpen(false);
                  setSearchValue('');
                  setIndustryFilter(null);
                }}
                className="text-primary"
              >
                <Plus className="mr-2 h-4 w-4" />
                Add new client
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
