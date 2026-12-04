// GST registrations of a client: the GSTINs kept in the client_gstins table (the list the GST tools and Tax Audit read).
// With a client id the list is read and changed straight away, like the branch list; with no id (a client not yet saved) the
// GSTINs are held by the caller in `pending` and saved with the client.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatGstinInput, getGstinValidationError } from '@/lib/gstinValidation';

// One GSTIN per State or Union Territory the entity is registered in.
const MAX_REGISTRATIONS = 37;

const db = getSQLiteClient();

interface Props {
  clientId?: string | null;
  /** GSTINs of a client that is not saved yet. */
  pending?: string[];
  onPendingChange?: (gstins: string[]) => void;
  /** The entity's PAN: the PAN inside every GSTIN (characters 3 to 12) must be the same. Not checked while it is blank. */
  pan?: string;
  /** Drawn at the start of the first line (the PAN field), so PAN and GST sit on one line. */
  leading?: ReactNode;
}

/** Saves the GSTINs of a client that has just been created. Skips ones already on file. */
export async function saveClientGstins(clientId: string, gstins: string[], createdBy?: string | null) {
  for (const gstin of gstins) {
    const { error } = await db.from('client_gstins').insert({ client_id: clientId, gstin, created_by: createdBy ?? null }).execute();
    if (error) console.warn('Could not save the GSTIN', gstin, error);
  }
}

export function GstRegistrations({ clientId, pending = [], onPendingChange, pan = '', leading }: Props) {
  const { user } = useAuth();
  const [saved, setSaved] = useState<{ id: string; gstin: string }[]>([]);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [count, setCount] = useState(1);

  const load = useCallback(async () => {
    if (!clientId) return;
    const { data, error: err } = await db.from('client_gstins').select('id, gstin').eq('client_id', clientId).execute();
    if (err) setError('Could not load the GST registrations.');
    else setSaved((data || []) as { id: string; gstin: string }[]);
  }, [clientId]);
  useEffect(() => { load(); }, [load]);

  const list = clientId ? saved.map((g) => g.gstin) : pending;
  // The tick switches the entry box on. A client that already has GSTINs is registered, so the tick stays on until they are removed.
  const registered = ticked || list.length > 0;
  // The number of registrations never sits below the GSTINs already added.
  const shownCount = Math.max(count, list.length, 1);

  const add = async () => {
    const gstin = formatGstinInput(input);
    const problem = getGstinValidationError(gstin);
    if (problem) { setError(problem); return; }
    if (list.includes(gstin)) { setError('This GSTIN is already added.'); return; }
    const wantedPan = pan.trim().toUpperCase();
    if (wantedPan.length === 10 && gstin.slice(2, 12) !== wantedPan) {
      setError(`GSTIN PAN ${gstin.slice(2, 12)} differs from entity PAN ${wantedPan}.`);
      return;
    }
    if (list.length >= shownCount) { setError(`You chose ${shownCount} registration${shownCount === 1 ? '' : 's'}. Raise the number to add another.`); return; }
    setError('');
    if (!clientId) { onPendingChange?.([...pending, gstin]); setInput(''); return; }
    setBusy(true);
    const { error: err } = await db.from('client_gstins').insert({ client_id: clientId, gstin, created_by: user?.id ?? null }).execute();
    setBusy(false);
    if (err) { setError('The GSTIN could not be saved.'); return; }
    setInput('');
    load();
  };

  const remove = async (gstin: string) => {
    if (!clientId) { onPendingChange?.(pending.filter((g) => g !== gstin)); return; }
    const row = saved.find((g) => g.gstin === gstin);
    if (!row) return;
    setBusy(true);
    const { error: err } = await db.from('client_gstins').delete().eq('id', row.id).execute();
    setBusy(false);
    if (err) setError('The GSTIN could not be removed.');
    else load();
  };

  // The GSTIN box with its add button. Beside the PAN it shares the first line; otherwise it has a line of its own.
  const entry = (
    <div className={leading ? 'flex w-52 shrink-0 gap-2' : 'flex gap-2'}>
      <Input
        value={input}
        onChange={(e) => { setInput(formatGstinInput(e.target.value)); setError(''); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }}
        placeholder={leading ? 'GSTIN' : '15-character GSTIN, e.g. 27ABCDE1234F1Z5'}
        maxLength={15}
        autoComplete="off"
        spellCheck={false}
        aria-label="GSTIN"
        disabled={!registered}
        aria-invalid={error ? true : undefined}
        className={`${error ? 'border-destructive' : ''} ${leading ? 'min-w-0 flex-1' : ''}`}
      />
      <Button type="button" variant="outline" onClick={add} disabled={busy || !registered} className="shrink-0" aria-label="Add GSTIN">
        <Plus className={leading ? 'h-4 w-4' : 'mr-1 h-4 w-4'} aria-hidden="true" />{!leading && ' Add'}
      </Button>
    </div>
  );
  const tags = list.length > 0 && (
    <ul className="flex flex-wrap gap-1.5" aria-label="GST registrations">
      {list.map((gstin) => (
        <li key={gstin} className="inline-flex items-center gap-1.5 rounded-full border bg-muted/30 py-1 pl-3 pr-1.5 text-sm font-medium tracking-wide">
          {gstin}
          <button type="button" onClick={() => remove(gstin)} disabled={busy} aria-label={`Remove ${gstin}`}
            className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
  const countPicker = (
    <span className="flex items-center gap-2">
      <span className="whitespace-nowrap text-muted-foreground" title="Number of GST registrations">{leading ? 'Nos.' : 'No. of registrations'}</span>
      <Select value={String(shownCount)} onValueChange={(v) => setCount(Math.max(Number(v), list.length, 1))}>
        <SelectTrigger className="h-8 w-[4.5rem]" aria-label="Number of GST registrations"><SelectValue /></SelectTrigger>
        <SelectContent>
          {Array.from({ length: MAX_REGISTRATIONS }, (_, i) => i + 1).map((n) => (
            <SelectItem key={n} value={String(n)} disabled={n < list.length}>{n}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
  const toggle = (
    <span className="flex items-center gap-3">
      <span className="whitespace-nowrap font-medium leading-none">GST registered</span>
      <span className={`flex items-center gap-2 ${list.length ? 'cursor-not-allowed' : ''}`} title={list.length ? 'Remove the GSTINs below to switch to No' : undefined}>
        <Switch
          checked={registered}
          disabled={list.length > 0}
          onCheckedChange={(on) => { setTicked(on); setError(''); if (!on) setInput(''); }}
          aria-label="Registered under GST"
        />
        <span className="w-7 font-medium">{registered ? 'Yes' : 'No'}</span>
      </span>
    </span>
  );

  // With the PAN beside it: PAN, GST registered, the GSTIN box and the number of registrations all on one line; the added GSTINs
  // are shown under them, and the line wraps on a narrow window.
  if (leading) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 text-sm">
          <div className="w-48 shrink-0">{leading}</div>
          <div className="pb-2.5">{toggle}</div>
          {registered && entry}
          {registered && <div className="pb-1">{countPicker}</div>}
        </div>
        {tags}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-nowrap items-center gap-3 text-sm">
        {toggle}
        {registered && <span className="ml-auto">{countPicker}</span>}
      </div>
      {entry}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {tags}
    </div>
  );
}
