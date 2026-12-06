// T-146: the client's branches, typed once on the client form (table client_branches).
// FSG's Branch Master, the Permanent File, the audit report and Form 3CB read this list. The database keeps FSG's
// branch list in step with it both ways (electron/db-migrations.cjs, ensureClientBranches).
// With a client id the list is read and changed straight away; with no id (a client not yet saved) the rows are held by
// the caller in `pending` and saved with the client, like the GSTINs.
import { useCallback, useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const db = getSQLiteClient();

export interface ClientBranch {
  id?: string;
  name: string;
  address: string;
  audited_by: 'us' | 'branch_auditor';
  branch_auditor: string;
}

const EMPTY: ClientBranch = { name: '', address: '', audited_by: 'us', branch_auditor: '' };
const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim();

/** The message a refused write gives, without the database's prefix. */
const reason = (error: { message?: string } | null | undefined, fallback: string) => {
  const text = error?.message || '';
  if (/UNIQUE/i.test(text)) return 'A branch with this name is already on the list.';
  const plain = text.replace(/^.*?:\s*(?=This branch)/, '');
  return /This branch/.test(plain) ? plain : fallback;
};

/** Saves the branches of a client that has just been created. */
export async function saveClientBranches(clientId: string, rows: ClientBranch[], createdBy?: string | null) {
  for (const [i, row] of rows.entries()) {
    const { error } = await db.from('client_branches').insert({
      client_id: clientId,
      name: cleanName(row.name),
      address: row.address.trim() || null,
      audited_by: row.audited_by,
      branch_auditor: row.audited_by === 'branch_auditor' ? row.branch_auditor.trim() || null : null,
      sort_order: i,
      created_by: createdBy ?? null,
    }).execute();
    if (error) console.warn('Could not save the branch', row.name, error);
  }
}

interface Props {
  clientId?: string | null;
  /** Branches of a client that is not saved yet. */
  pending?: ClientBranch[];
  onPendingChange?: (rows: ClientBranch[]) => void;
}

export function ClientBranches({ clientId, pending = [], onPendingChange }: Props) {
  const { user } = useAuth();
  const [saved, setSaved] = useState<ClientBranch[]>([]);
  const [draft, setDraft] = useState<ClientBranch>(EMPTY);
  const [ticked, setTicked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!clientId) return;
    const { data, error: err } = await db
      .from('client_branches')
      .select('id, name, address, audited_by, branch_auditor, sort_order')
      .eq('client_id', clientId)
      .order('sort_order', { ascending: true })
      .execute();
    if (err) { setError('Could not load the branches.'); return; }
    // In the order they were added, then by name (branches added in FSG all have order 0)
    const rows = ((data || []) as (ClientBranch & { sort_order?: number })[])
      .slice()
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
    setSaved(rows.map((r) => ({
      ...r, address: r.address || '', branch_auditor: r.branch_auditor || '', audited_by: r.audited_by === 'branch_auditor' ? 'branch_auditor' : 'us',
    })));
  }, [clientId]);
  useEffect(() => { load(); }, [load]);

  const list = clientId ? saved : pending;
  const hasBranches = ticked || list.length > 0;

  const add = async () => {
    const name = cleanName(draft.name);
    if (!name) { setError('Type the branch name.'); return; }
    if (list.some((b) => b.name.toLowerCase() === name.toLowerCase())) { setError('A branch with this name is already on the list.'); return; }
    setError('');
    const row = { ...draft, name };
    if (!clientId) { onPendingChange?.([...pending, row]); setDraft(EMPTY); return; }
    setBusy(true);
    const { error: err } = await db.from('client_branches').insert({
      client_id: clientId,
      name,
      address: row.address.trim() || null,
      audited_by: row.audited_by,
      branch_auditor: row.audited_by === 'branch_auditor' ? row.branch_auditor.trim() || null : null,
      sort_order: saved.length,
      created_by: user?.id ?? null,
    }).execute();
    setBusy(false);
    if (err) { setError(reason(err, 'The branch could not be saved.')); return; }
    setDraft(EMPTY);
    load();
  };

  /** Saves one changed field of a saved branch (on leaving the box), or of a pending one straight away. */
  const change = async (index: number, patch: Partial<ClientBranch>) => {
    const current = list[index];
    if (!current) return;
    const next = { ...current, ...patch };
    if (patch.name !== undefined) {
      next.name = cleanName(patch.name);
      if (!next.name) { setError('A branch needs a name.'); return; }
      if (list.some((b, i) => i !== index && b.name.toLowerCase() === next.name.toLowerCase())) {
        setError('A branch with this name is already on the list.');
        return;
      }
    }
    setError('');
    if (!clientId) { onPendingChange?.(pending.map((b, i) => (i === index ? next : b))); return; }
    if (!current.id) return;
    const { error: err } = await db.from('client_branches').update({
      name: next.name,
      address: next.address.trim() || null,
      audited_by: next.audited_by,
      branch_auditor: next.audited_by === 'branch_auditor' ? next.branch_auditor.trim() || null : null,
      updated_at: new Date().toISOString(),
    }).eq('id', current.id).execute();
    if (err) setError(reason(err, 'The change could not be saved.'));
    load();
  };

  const remove = async (index: number) => {
    if (!clientId) { onPendingChange?.(pending.filter((_, i) => i !== index)); return; }
    const row = saved[index];
    if (!row?.id) return;
    setBusy(true);
    const { error: err } = await db.from('client_branches').delete().eq('id', row.id).execute();
    setBusy(false);
    if (err) setError(reason(err, 'The branch could not be removed.'));
    else { setError(''); load(); }
  };

  // While a saved branch's text is being typed, keep it on screen; it is saved when the box is left.
  const setLocal = (index: number, patch: Partial<ClientBranch>) => {
    if (!clientId) return change(index, patch);
    setSaved((rows) => rows.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  return (
    <div className="space-y-3">
      <label className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2.5 text-sm">
        <span>This client has branches</span>
        <Switch
          checked={hasBranches}
          disabled={list.length > 0}
          onCheckedChange={setTicked}
          aria-label="This client has branches"
          title={list.length > 0 ? 'Remove the branches to switch this off' : undefined}
        />
      </label>

      {hasBranches && (
        <>
          {list.length > 0 && (
            <ul className="space-y-2" aria-label="Branches">
              {list.map((b, i) => (
                <li key={b.id || `p-${i}`} className="space-y-2 rounded-lg border p-2.5">
                  <div className="flex gap-2">
                    <Input
                      value={b.name}
                      aria-label="Branch name"
                      onChange={(e) => setLocal(i, { name: e.target.value })}
                      onBlur={(e) => clientId && change(i, { name: e.target.value })}
                      className="min-w-0 flex-1 font-medium"
                    />
                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} disabled={busy} aria-label={`Remove ${b.name}`} title="Remove branch">
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <Input
                    value={b.address}
                    placeholder="Branch address (optional)"
                    aria-label={`Address of ${b.name}`}
                    onChange={(e) => setLocal(i, { address: e.target.value })}
                    onBlur={(e) => clientId && change(i, { address: e.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Audited by</span>
                    <Select value={b.audited_by} onValueChange={(v) => change(i, { audited_by: v as ClientBranch['audited_by'] })}>
                      <SelectTrigger className="h-8 w-44" aria-label={`Who audits ${b.name}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="us">Our firm</SelectItem>
                        <SelectItem value="branch_auditor">A branch auditor</SelectItem>
                      </SelectContent>
                    </Select>
                    {b.audited_by === 'branch_auditor' && (
                      <Input
                        value={b.branch_auditor}
                        placeholder="Branch auditor's name"
                        aria-label={`Branch auditor of ${b.name}`}
                        onChange={(e) => setLocal(i, { branch_auditor: e.target.value })}
                        onBlur={(e) => clientId && change(i, { branch_auditor: e.target.value })}
                        className="h-8 min-w-0 flex-1"
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-2">
            <Input
              value={draft.name}
              onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }}
              placeholder="New branch name, e.g. Delhi"
              aria-label="New branch name"
              className="min-w-0 flex-1"
            />
            <Button type="button" variant="outline" onClick={add} disabled={busy} className="shrink-0">
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> Add branch
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Typed once here. Financial Statement Review, the Permanent File, the audit report and Form 3CB use this list.
          </p>
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
