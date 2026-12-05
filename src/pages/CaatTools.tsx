import { useCallback, useEffect, useRef, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, RefreshCw } from 'lucide-react';
import { useTheme } from 'next-themes';
import { fetchFromTally, tallyAvailable, type TallyFetchProgress } from '@/modules/ledger-analysis/tallyClient';
import { buildDataset } from '@/modules/ledger-analysis/importers';
import { buildCaatWorkbook, CAAT_TALLY_VIEWS, type CaatTallyView } from './caat/tallyToCaat';

/**
 * CAAT Tools — data analytics tests and SA 530 sampling.
 *
 * The tested standalone tool (public/caat/caat-tools.html) is embedded
 * unchanged in an iframe. public/caat/caat-bridge.js, loaded inside it, sends
 * the workspace (settings, inputs and source files) here; this page stores it
 * per engagement in caat_workspaces / caat_source_files, because database
 * requests are only accepted from the main application frame.
 *
 * Data can come in two ways: files browsed / dropped inside the tool, or
 * "Fetch from Tally" on this page, which reuses the read-only Ledger Analysis
 * Tally fetch, writes the chosen register as an .xlsx and hands it to the
 * tool (caat:addFiles), so it is loaded and saved exactly like a browsed file.
 */

const db = getSQLiteClient();
const TOOL_URL = `${import.meta.env.BASE_URL}caat/caat-tools.html`;

type SavedFile = { key: string; name: string; kind: string; buf: ArrayBuffer };
type FileRow = { file_key: string; file_name: string; file_kind: string; size_bytes?: number | null; content_base64: string | null };
type SourceFileSummary = { name: string; size: number | null };

const formatBytes = (bytes: number | null | undefined) => {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
type SaveMessage = {
  state?: unknown;
  keep?: string[];
  files?: Array<{ key: string; name: string; kind: string; sha256: string; buf: ArrayBuffer }>;
};
const errText = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));

type SaveStatus = { kind: 'loading' | 'idle' | 'saving' | 'saved' | 'error'; text?: string };

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function defaultPeriod(fy?: string) {
  const m = /(20\d{2})/.exec(fy || '');
  let y: number;
  if (m) y = +m[1];
  else { const d = new Date(); y = d.getMonth() >= 3 ? d.getFullYear() - 1 : d.getFullYear() - 2; }
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
}

function parseState(value: unknown): unknown {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length ? parsed : null;
    } catch {
      return null;
    }
  }
  return value;
}

export default function CaatTools() {
  const { currentEngagement } = useEngagement();
  const { user, profile } = useAuth();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<SaveStatus>({ kind: 'loading' });
  // Source files saved to this engagement (caat_source_files), with their stored size.
  const [savedFiles, setSavedFiles] = useState<SourceFileSummary[]>([]);

  const engagementId = currentEngagement?.id ?? null;
  const userId = user?.id ?? null;

  // Fetch from Tally
  const [tallyOpen, setTallyOpen] = useState(false);
  const [tHost, setTHost] = useState('localhost');
  const [tPort, setTPort] = useState('9000');
  const [tCompany, setTCompany] = useState('');
  const [tFrom, setTFrom] = useState('');
  const [tTo, setTTo] = useState('');
  const [tView, setTView] = useState<CaatTallyView>('daybook');
  const [tBusy, setTBusy] = useState(false);
  const [tProgress, setTProgress] = useState<TallyFetchProgress | null>(null);
  const [tError, setTError] = useState('');

  const clientId = (currentEngagement as { client_id?: string | null } | null)?.client_id ?? null;
  useEffect(() => {
    const p = defaultPeriod(currentEngagement?.financial_year);
    setTFrom(p.from);
    setTTo(p.to);
    setTCompany('');
    if (!clientId) return undefined;
    let cancelled = false;
    // Pre-fill the Tally company linked on the client record, if any.
    db.from('clients').select('tally_company').eq('id', clientId).maybeSingle().execute()
      .then(({ data }: { data: { tally_company?: string | null } | null }) => {
        if (!cancelled && data?.tally_company) setTCompany(data.tally_company);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [engagementId, clientId, currentEngagement?.financial_year]);

  const post = useCallback((message: unknown) => {
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, []);

  // The iframe has its own document, so the app's theme is passed to it: on every change, and again when it loads.
  const { theme } = useTheme();
  const sendTheme = useCallback(() => post({ type: 'caat:theme', theme }), [post, theme]);
  useEffect(() => { sendTheme(); }, [sendTheme]);

  useEffect(() => {
    if (!engagementId) return undefined;
    let cancelled = false;
    let frameReady = false;
    let loaded: { state: unknown; files: SavedFile[] } | null = null;
    setStatus({ kind: 'loading' });

    const defaults = {
      eEnt: currentEngagement?.client_name || currentEngagement?.name || '',
      ePer: currentEngagement?.financial_year ? `FY ${currentEngagement.financial_year}` : '',
      ePrep: (profile as { full_name?: string } | null)?.full_name || '',
    };

    const sendInit = () => {
      if (!frameReady || !loaded || cancelled) return;
      post({ type: 'caat:init', state: loaded.state, files: loaded.files, defaults });
      setStatus({ kind: 'idle' });
    };

    const load = async () => {
      try {
        const [{ data: ws, error: wsError }, { data: fileRows, error: fileError }] = await Promise.all([
          db.from('caat_workspaces').select('*').eq('engagement_id', engagementId).maybeSingle().execute(),
          db.from('caat_source_files')
            .select('file_key, file_name, file_kind, size_bytes, content_base64')
            .eq('engagement_id', engagementId)
            .execute(),
        ]);
        if (wsError) throw wsError;
        if (fileError) throw fileError;
        if (cancelled) return;
        setSavedFiles(((fileRows || []) as FileRow[]).map((row) => ({ name: row.file_name, size: row.size_bytes ?? null })));
        loaded = {
          state: parseState(ws?.state),
          files: ((fileRows || []) as FileRow[]).map((row) => ({
            key: row.file_key,
            name: row.file_name,
            kind: row.file_kind,
            buf: fromBase64(row.content_base64 || ''),
          })),
        };
        sendInit();
      } catch (e) {
        if (cancelled) return;
        loaded = { state: null, files: [] };
        setStatus({ kind: 'error', text: `Could not load the saved workspace: ${errText(e)}` });
        sendInit();
      }
    };

    const save = async (msg: SaveMessage) => {
      const keep: string[] = Array.isArray(msg.keep) ? msg.keep : [];
      setStatus({ kind: 'saving' });
      try {
        const files = Array.isArray(msg.files) ? msg.files : [];
        for (const file of files) {
          const { error } = await db.from('caat_source_files').upsert({
            engagement_id: engagementId,
            file_key: file.key,
            file_name: file.name,
            file_kind: file.kind === 'csv' ? 'csv' : 'xlsx',
            sha256: file.sha256,
            size_bytes: file.buf?.byteLength ?? 0,
            content_base64: toBase64(file.buf),
            created_by: userId,
          }, { onConflict: 'engagement_id,file_key' });
          if (error) throw error;
        }

        const { error: wsError } = await db.from('caat_workspaces').upsert({
          engagement_id: engagementId,
          state: JSON.stringify(msg.state ?? {}),
          state_version: 1,
          updated_by: userId,
          created_by: userId,
        }, { onConflict: 'engagement_id' });
        if (wsError) throw wsError;

        // Remove source files the auditor has taken out of the workspace.
        const { data: stored, error: listError } = await db.from('caat_source_files')
          .select('file_key, file_name, size_bytes')
          .eq('engagement_id', engagementId)
          .execute();
        if (listError) throw listError;
        const keepSet = new Set(keep);
        for (const row of (stored || []) as Array<{ file_key: string }>) {
          if (!keepSet.has(row.file_key)) {
            const { error } = await db.from('caat_source_files')
              .delete()
              .eq('engagement_id', engagementId)
              .eq('file_key', row.file_key)
              .execute();
            if (error) throw error;
          }
        }

        if (cancelled) return;
        setSavedFiles(((stored || []) as Array<{ file_key: string; file_name: string; size_bytes?: number | null }>)
          .filter((row) => keepSet.has(row.file_key))
          .map((row) => ({ name: row.file_name, size: row.size_bytes ?? null })));
        post({ type: 'caat:saved', ok: true, keys: files.map((f) => f.key), keep });
        setStatus({ kind: 'saved', text: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) });
      } catch (e) {
        if (cancelled) return;
        post({ type: 'caat:saved', ok: false });
        setStatus({ kind: 'error', text: `Not saved: ${errText(e)}` });
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const msg = event.data || {};
      if (msg.type === 'caat:ready') {
        frameReady = true;
        sendInit();
      } else if (msg.type === 'caat:save') {
        void save(msg as SaveMessage);
      } else if (msg.type === 'caat:error') {
        setStatus({ kind: 'error', text: String(msg.message || 'CAAT Tools reported an error.') });
      }
    };

    window.addEventListener('message', onMessage);
    void load();
    return () => {
      cancelled = true;
      window.removeEventListener('message', onMessage);
    };
    // Reload only when the engagement changes; the iframe is re-created with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagementId]);

  const doTallyFetch = async () => {
    setTError('');
    setTBusy(true);
    setTProgress(null);
    try {
      const inp = await fetchFromTally({ host: tHost, port: tPort, company: tCompany, from: tFrom, to: tTo, includeDayBook: true, method: 'auto' }, setTProgress);
      const ds = buildDataset(inp);
      const file = buildCaatWorkbook(ds, tView);
      if (!file.rows) {
        const label = CAAT_TALLY_VIEWS.find((v) => v.value === tView)?.title || tView;
        throw new Error(`Tally returned no ${label} entries for ${tFrom} to ${tTo}. Check the company and period, or choose another register.`);
      }
      post({ type: 'caat:addFiles', files: [{ name: file.name, buf: file.buf }] });
      setTallyOpen(false);
    } catch (e) {
      setTError(errText(e));
    } finally {
      setTBusy(false);
      setTProgress(null);
    }
  };

  const statusText = {
    loading: 'Loading saved workspace…',
    idle: 'Changes are saved automatically to this engagement',
    saving: 'Saving…',
    saved: `Saved to this engagement at ${status.text}`,
    error: status.text,
  }[status.kind];

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* The save status floats in the tool's top-right corner instead of taking a row of its own. */}
      <div className="pointer-events-none absolute right-4 top-2 z-10 flex items-center justify-end gap-4 rounded-full bg-white/90 px-3 py-1 text-xs shadow-sm">
        {/* The tab and the tool's own header already name it; kept for assistive technology only. */}
        <div className="sr-only font-medium">
          CAAT Tools
          {currentEngagement && (
            <span className="ml-2 font-normal text-muted-foreground">
              {currentEngagement.client_name || currentEngagement.name}
              {currentEngagement.financial_year ? ` · FY ${currentEngagement.financial_year}` : ''}
            </span>
          )}
        </div>
        {savedFiles.length > 0 && (
          <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground" data-caat-source-files
            title={savedFiles.map((file) => `${file.name} (${formatBytes(file.size)})`).join(', ')}>
            Source files: {savedFiles.map((file) => `${file.name}${file.size !== null ? ` (${formatBytes(file.size)})` : ''}`).join(', ')}
          </div>
        )}
        <div className="flex items-center gap-3">
          <div className={status.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'} role="status" data-caat-status>
            {statusText}
          </div>
          {engagementId && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5"
              disabled={status.kind === 'loading'}
              onClick={() => { setTError(''); setTallyOpen(true); }}
              title="Load data straight from Tally instead of browsing for a file"
            >
              <RefreshCw className="h-4 w-4" />
              Fetch from Tally
            </Button>
          )}
        </div>
      </div>
      <Dialog open={tallyOpen} onOpenChange={(o) => { if (!tBusy) setTallyOpen(o); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Fetch data from Tally</DialogTitle>
            <DialogDescription>
              Tally must be open with the company loaded and its server enabled on this port (same as Ledger Analysis). Read-only: nothing is written to Tally.
              The data is added to CAAT Tools as a source file and saved with this engagement, like a browsed file.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label className="text-xs">Host</Label><Input className="h-9" value={tHost} onChange={(e) => setTHost(e.target.value)} /></div>
            <div><Label className="text-xs">Port</Label><Input className="h-9" value={tPort} onChange={(e) => setTPort(e.target.value)} /></div>
            <div className="sm:col-span-2"><Label className="text-xs">Company (optional)</Label><Input className="h-9" placeholder="Active company" value={tCompany} onChange={(e) => setTCompany(e.target.value)} /></div>
            <div><Label className="text-xs">From</Label><Input className="h-9" type="date" value={tFrom} onChange={(e) => setTFrom(e.target.value)} /></div>
            <div><Label className="text-xs">To</Label><Input className="h-9" type="date" value={tTo} onChange={(e) => setTTo(e.target.value)} /></div>
            <div className="sm:col-span-2">
              <Label className="text-xs">Data to load</Label>
              <Select value={tView} onValueChange={(v) => setTView(v as CaatTallyView)}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CAAT_TALLY_VIEWS.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">{CAAT_TALLY_VIEWS.find((v) => v.value === tView)?.hint}</p>
            </div>
          </div>
          {!tallyAvailable() && (
            <p className="text-sm text-destructive">Tally fetch is available in the ICAI VERA desktop app only.</p>
          )}
          {tBusy && (
            <div className="space-y-1">
              <Progress value={tProgress?.total ? (tProgress.done / tProgress.total) * 100 : 5} />
              <p className="text-xs text-muted-foreground">
                {tProgress
                  ? tProgress.step === 'daybook'
                    ? `Day book: ${tProgress.label} (${tProgress.done}/${tProgress.total} months${tProgress.rows ? `, ${tProgress.rows.toLocaleString('en-IN')} lines so far` : ''})`
                    : tProgress.label
                  : 'Connecting to Tally...'}
              </p>
            </div>
          )}
          {tError && <p className="text-sm text-destructive">{tError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTallyOpen(false)} disabled={tBusy}>Cancel</Button>
            <Button onClick={doTallyFetch} disabled={tBusy || !tallyAvailable() || !tFrom || !tTo}>
              {tBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Fetch and load
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {engagementId ? (
        <iframe
          key={engagementId}
          ref={frameRef}
          src={TOOL_URL}
          title="CAAT Tools"
          onLoad={sendTheme}
          className="min-h-0 w-full flex-1 border-0 bg-white"
        />
      ) : (
        <div className="p-6 text-muted-foreground">Select an engagement to use CAAT Tools.</div>
      )}
    </div>
  );
}
