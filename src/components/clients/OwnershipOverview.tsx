// Ownership & Management in the client workspace: the registers that apply to the client's constitution, as cards. A card opens its
// register: the current records, Add, and End (never delete: an ended record stays as history).
//
// Storage is the Permanent Audit File's dated records (`permanent_file_people`, through the existing Permanent File request), so the same
// records show in the Permanent File. A record holds a name and details; T-146 adds DIN (or membership number), designation and
// "signs the financial statements", kept in the same record. FSG's signing authorities and Tax Audit pick people from here.
// Registers with no storage yet show as not built.
// A client does not need any of these records to be created.
import { useCallback, useEffect, useState } from 'react';
import { Briefcase, ChevronDown, ChevronRight, Crown, FileSignature, Landmark, Loader2, PieChart, Plus, ScrollText, UserCog, Users, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { entityKind } from '@/shared/clientIdentity';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface RegisterDef {
  id: string;
  title: string;
  /** What one record is called ("Director"). */
  noun: string;
  description: string;
  icon: LucideIcon;
  /** The Permanent File record kind that holds it today, if there is one. */
  kind?: string;
}

const REGISTERS: Record<string, RegisterDef> = {
  directors: { id: 'directors', title: 'Directors', noun: 'director', description: 'Appointments, DIN and designations', icon: Briefcase, kind: 'director' },
  shareholders: { id: 'shareholders', title: 'Shareholders', noun: 'shareholder', description: 'Shareholding and voting rights', icon: PieChart, kind: 'shareholder' },
  kmp: { id: 'kmp', title: 'Key Managerial Personnel', noun: 'KMP', description: 'CEO, CFO, CS and other KMP', icon: Users, kind: 'kmp' },
  designated: { id: 'designated', title: 'Designated Partners', noun: 'designated partner', description: 'Designated partners of the LLP', icon: UserCog },
  partners: { id: 'partners', title: 'Partners', noun: 'partner', description: 'Partners and their profit-sharing', icon: Users, kind: 'partner' },
  proprietor: { id: 'proprietor', title: 'Proprietor', noun: 'proprietor', description: 'The proprietor of the business', icon: Crown },
  karta: { id: 'karta', title: 'Karta', noun: 'Karta', description: 'The Karta of the HUF', icon: Crown },
  coparceners: { id: 'coparceners', title: 'Members / Coparceners', noun: 'member', description: 'Members and coparceners of the HUF', icon: Users },
  trustees: { id: 'trustees', title: 'Trustees', noun: 'trustee', description: 'Trustees and their appointments', icon: Landmark },
  signatories: { id: 'signatories', title: 'Authorised Signatories', noun: 'authorised signatory', description: 'Signing authority and validity', icon: FileSignature, kind: 'authorized_signatory' },
};

/** Which registers a constitution shows. Authorised signatories apply to every constitution. */
export function registersFor(constitution: string): RegisterDef[] {
  const kind = entityKind(constitution);
  const by = (...ids: string[]) => ids.map((id) => REGISTERS[id]);
  if (kind === 'company') return by('directors', 'shareholders', 'kmp', 'signatories');
  if (kind === 'llp') return by('designated', 'partners', 'signatories');
  if (constitution === 'partnership') return by('partners', 'signatories');
  if (constitution === 'proprietorship') return by('proprietor', 'signatories');
  if (constitution === 'huf') return by('karta', 'coparceners', 'signatories');
  if (constitution === 'trust') return by('trustees', 'signatories');
  return by('signatories');
}

interface Row {
  id: string;
  subjectId: string;
  kind: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  attributes: { name: string; details: string; din?: string; designation?: string; signs_accounts?: boolean };
}

/** Registers whose people may sign the financial statements (T-146). */
const SIGNING_KINDS = new Set(['director', 'kmp', 'partner', 'authorized_signatory']);

const today = () => new Date().toISOString().slice(0, 10);
const isCurrent = (r: Row) => r.effectiveUntil === null || r.effectiveUntil > today();
const show = (iso: string) => { const [y, m, d] = iso.split('-'); return d && m && y ? `${d}-${m}-${y}` : iso; };

export function OwnershipOverview({ clientId, constitution }: { clientId?: string | null; constitution: string }) {
  const [rows, setRows] = useState<Row[] | null | 'unavailable'>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<RegisterDef | null>(null);
  const [ending, setEnding] = useState<Row | null>(null);
  const registers = registersFor(constitution);
  const noRegister = !['company', 'private_limited_company', 'unlisted_public_company', 'llp', 'partnership', 'proprietorship', 'huf', 'trust'].includes(constitution);

  const load = useCallback(async () => {
    const request = window.electronAPI?.permanentFile?.request;
    if (!clientId || !request) { setRows(null); return; }
    try {
      const result = await request({ action: 'history', clientId });
      if (!result.success) { setRows('unavailable'); return; }
      setRows(((result.data as { history?: Row[] }).history) ?? []);
    } catch { setRows('unavailable'); }
  }, [clientId]);
  useEffect(() => { load(); }, [load]);

  const current = (kind: string): Row[] => (Array.isArray(rows) ? rows.filter((r) => r.kind === kind && isCurrent(r)) : []);
  const history = (kind: string): Row[] => (Array.isArray(rows) ? rows.filter((r) => r.kind === kind && !isCurrent(r)) : []);

  const status = (r: RegisterDef): string => {
    if (!clientId) return 'Available after the client is saved';
    if (!r.kind) return 'Register not built yet';
    if (rows === null) return 'Reading…';
    if (rows === 'unavailable') return 'Not available to your account';
    const n = current(r.kind).length;
    return n === 0 ? 'No current records' : `${n} current record${n === 1 ? '' : 's'}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
        <ScrollText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          These registers are kept in the Permanent Audit File and shared with it, so the same records are used everywhere. An ended record
          stays as history. A client does not need any of them to be created.
        </p>
      </div>
      <ul className="space-y-3">
        {registers.map((r) => {
          const usable = Boolean(clientId && r.kind && Array.isArray(rows));
          const expanded = open === r.id && usable;
          return (
            <li key={r.id} className="rounded-xl border bg-card">
              <button
                type="button"
                disabled={!usable}
                onClick={() => setOpen(expanded ? null : r.id)}
                aria-expanded={expanded}
                className="flex w-full items-center gap-4 rounded-xl px-4 py-3.5 text-left transition-colors enabled:hover:bg-muted/40 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <r.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{r.title}</span>
                  <span className="block text-sm text-muted-foreground">{r.description}</span>
                </span>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{status(r)}</span>
                {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className={cn('h-4 w-4 shrink-0', usable ? 'text-muted-foreground' : 'text-muted-foreground/40')} aria-hidden="true" />}
              </button>

              {expanded && r.kind && (
                <div className="space-y-3 border-t px-4 py-4">
                  {current(r.kind).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No current {r.noun} on record.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                          <th className="pb-2 font-medium">Name</th><th className="pb-2 font-medium">DIN / M.No.</th><th className="pb-2 font-medium">Designation</th><th className="pb-2 font-medium">Details</th><th className="pb-2 font-medium">Since</th><th className="pb-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {current(r.kind).map((row) => (
                          <tr key={row.id} className="border-t">
                            <td className="py-2 pr-3 font-medium text-foreground">
                              {row.attributes.name}
                              {row.attributes.signs_accounts && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">Signs accounts</span>}
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">{row.attributes.din || '—'}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{row.attributes.designation || '—'}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{row.attributes.details || '—'}</td>
                            <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">{show(row.effectiveFrom)}</td>
                            <td className="py-2 text-right"><Button variant="outline" size="sm" onClick={() => setEnding(row)}>End</Button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {history(r.kind).length > 0 && (
                    <details className="text-sm text-muted-foreground">
                      <summary className="cursor-pointer select-none">History ({history(r.kind).length})</summary>
                      <ul className="mt-2 space-y-1">
                        {history(r.kind).map((row) => (
                          <li key={row.id}>{row.attributes.name} · {show(row.effectiveFrom)} to {row.effectiveUntil ? show(row.effectiveUntil) : '—'}{row.attributes.details ? ` · ${row.attributes.details}` : ''}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <Button size="sm" onClick={() => setAdding(r)}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add {r.noun}</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {noRegister && (
        <p className="text-sm text-muted-foreground">
          This constitution has no ownership register yet; only authorised signatories apply. Registers for societies, cooperatives and AOPs
          need a scope decision.
        </p>
      )}
      {adding && clientId && <AddRecordDialog clientId={clientId} register={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}
      {ending && clientId && <EndRecordDialog clientId={clientId} row={ending} onClose={() => setEnding(null)} onSaved={() => { setEnding(null); load(); }} />}
    </div>
  );
}

function AddRecordDialog({ clientId, register, onClose, onSaved }: { clientId: string; register: RegisterDef; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [din, setDin] = useState('');
  const [designation, setDesignation] = useState('');
  const [signs, setSigns] = useState(false);
  const canSign = SIGNING_KINDS.has(register.kind || '');
  const [details, setDetails] = useState('');
  const [from, setFrom] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!name.trim()) { setError('Name is required.'); return; }
    if (!from) { setError('The date it started is required.'); return; }
    const request = window.electronAPI?.permanentFile?.request;
    if (!request || !register.kind) { setError('The Permanent File is not available.'); return; }
    setSaving(true); setError('');
    try {
      const result = await request({
        action: 'addHistory', clientId,
        entry: { kind: register.kind, subjectId: crypto.randomUUID(), effectiveFrom: from, effectiveUntil: null, attributes: {
          name: name.trim(),
          details: details.trim(),
          ...(din.trim() ? { din: din.trim().toUpperCase() } : {}),
          ...(designation.trim() ? { designation: designation.trim() } : {}),
          ...(canSign && signs ? { signs_accounts: true } : {}),
        } },
      });
      if (!result.success) throw new Error((result as { error: string }).error);
      toast.success(`${register.title.replace(/s$/, '')} added`);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : 'The record could not be saved.'); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add {register.noun}</DialogTitle>
          <DialogDescription>Saved in the Permanent Audit File, dated from the day it started.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="own-name">Name *</Label><Input id="own-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="own-din">DIN or membership no.</Label><Input id="own-din" value={din} onChange={(e) => setDin(e.target.value)} maxLength={20} placeholder="e.g. 01234567" /></div>
            <div className="space-y-1.5"><Label htmlFor="own-designation">Designation</Label><Input id="own-designation" value={designation} onChange={(e) => setDesignation(e.target.value)} maxLength={60} placeholder="e.g. Managing Director" /></div>
          </div>
          {canSign && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={signs} onChange={(e) => setSigns(e.target.checked)} className="h-4 w-4 rounded border-input" />
              Signs the financial statements
            </label>
          )}
          <div className="space-y-1.5"><Label htmlFor="own-details">Other details</Label><Textarea id="own-details" value={details} onChange={(e) => setDetails(e.target.value)} rows={2} maxLength={500} className="resize-none" placeholder="Share held, profit-sharing…" /></div>
          <div className="space-y-1.5"><Label htmlFor="own-from">Effective from *</Label><Input id="own-from" type="date" value={from} max={today()} onChange={(e) => setFrom(e.target.value)} /></div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EndRecordDialog({ clientId, row, onClose, onSaved }: { clientId: string; row: Row; onClose: () => void; onSaved: () => void }) {
  const [until, setUntil] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const request = window.electronAPI?.permanentFile?.request;
    if (!request) { setError('The Permanent File is not available.'); return; }
    if (until <= row.effectiveFrom) { setError('The end date must be after the date it started.'); return; }
    setSaving(true); setError('');
    try {
      const result = await request({ action: 'endHistory', clientId, historyId: row.id, effectiveUntil: until });
      if (!result.success) throw new Error((result as { error: string }).error);
      toast.success('Record ended; it stays in the history');
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : 'The record could not be ended.'); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>End {row.attributes.name}</DialogTitle>
          <DialogDescription>The record is closed on this date and kept as history. Nothing is deleted.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5"><Label htmlFor="own-until">Effective until *</Label><Input id="own-until" type="date" value={until} min={row.effectiveFrom} max={today()} onChange={(e) => setUntil(e.target.value)} /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="destructive" onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}End record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
