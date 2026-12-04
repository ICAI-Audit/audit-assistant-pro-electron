import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Database, Loader2, PlugZap } from 'lucide-react';
import {
  clientTallyAvailable,
  fetchTallyCompanyProfile,
  listTallyCompanies,
  readTallyConnPref,
  writeTallyConnPref,
  type TallyCompanyProfile,
} from '@/lib/clientTally';

export interface TallyAccessState {
  allowed: boolean;
  company: string;
}

interface Props {
  value: TallyAccessState;
  onChange: (v: TallyAccessState) => void;
  /** Fills the form; returns the labels of the details the Tally company leaves blank. */
  onProfile: (profile: TallyCompanyProfile) => string[];
}

/**
 * "Allow access to Tally?" panel of the Add / Edit Client form. Only after the user switches it on does the
 * app contact Tally (read-only), list the open companies and read the chosen one's details.
 */
export function TallyClientPrefill({ value, onChange, onProfile }: Props) {
  const [conn, setConn] = useState(readTallyConnPref);
  const [companies, setCompanies] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'connect' | 'fetch'>('');
  const [error, setError] = useState('');
  const [fetchedFrom, setFetchedFrom] = useState('');
  const [notInTally, setNotInTally] = useState<string[]>([]);
  const available = clientTallyAvailable();

  const connect = async () => {
    setBusy('connect');
    setError('');
    try {
      const host = conn.host.trim() || 'localhost';
      const port = conn.port.trim() || '9000';
      const list = await listTallyCompanies(host, port);
      writeTallyConnPref({ host, port });
      setCompanies(list);
      if (!list.length) setError('Tally answered but no company is open. Open the client company in Tally and connect again.');
      else if (!list.includes(value.company)) onChange({ ...value, company: list.length === 1 ? list[0] : '' });
    } catch (e) {
      setCompanies([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  const fetchDetails = async () => {
    if (!value.company) return;
    setBusy('fetch');
    setError('');
    setNotInTally([]);
    try {
      const profile = await fetchTallyCompanyProfile(conn.host.trim() || 'localhost', conn.port.trim() || '9000', value.company);
      setFetchedFrom(value.company);
      setNotInTally(onProfile(profile));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div
      className={`rounded-lg border p-3 space-y-2 transition-colors ${
        value.allowed ? 'border-primary/30 bg-primary/5' : 'bg-muted/30'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Database className="h-4 w-4" />
          </div>
          <div className="space-y-0.5">
            <Label htmlFor="client-tally-access" className="text-sm font-semibold">
              Allow access to Tally?
            </Label>
            <p className="text-xs text-muted-foreground">
              Read this client&apos;s company details from Tally to fill the form. Nothing is written to Tally.
            </p>
          </div>
        </div>
        <Switch
          id="client-tally-access"
          checked={value.allowed}
          disabled={!available}
          onCheckedChange={(allowed) => {
            setError('');
            onChange({ allowed, company: allowed ? value.company : '' });
          }}
        />
      </div>
      {!available && (
        <p className="text-xs text-muted-foreground">Tally access works in the ICAI VERA desktop app only.</p>
      )}

      {value.allowed && (
        <div className="space-y-3 border-t border-primary/15 pt-3">
          <div className="grid grid-cols-[1fr_90px_auto] gap-2 items-end">
            <div className="space-y-1">
              <Label className="text-xs">Tally host</Label>
              <Input value={conn.host} onChange={(e) => setConn((c) => ({ ...c, host: e.target.value }))} placeholder="localhost" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Port</Label>
              <Input value={conn.port} onChange={(e) => setConn((c) => ({ ...c, port: e.target.value }))} placeholder="9000" />
            </div>
            <Button type="button" variant="outline" onClick={connect} disabled={busy !== ''}>
              {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <PlugZap className="h-4 w-4 mr-2" />}
              Connect
            </Button>
          </div>

          {companies.length > 0 && (
            <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
              <div className="space-y-1">
                <Label className="text-xs">Tally company</Label>
                <Select value={value.company} onValueChange={(company) => onChange({ ...value, company })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose the client's company" />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" onClick={fetchDetails} disabled={!value.company || busy !== ''}>
                {busy === 'fetch' && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Fetch details
              </Button>
            </div>
          )}

          {fetchedFrom && !error && (
            <p className="text-xs text-muted-foreground">
              Details read from <span className="font-medium">{fetchedFrom}</span>. Check and edit them below before saving.
            </p>
          )}
          {fetchedFrom && !error && notInTally.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="tally-not-in-tally">
              Not entered in Tally for this company: {notInTally.join(', ')}. Type them below, or add them in Tally
              (Alt+F3 &gt; Alter company / GST registration) and fetch again.
            </p>
          )}
        </div>
      )}

      {error && <p className="text-xs text-destructive whitespace-pre-line">{error}</p>}
    </div>
  );
}
