import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoadFailed, ReportSkeleton } from '@/components/audit-report/ui/StatePanels';
import { Panel } from '@/components/vera/layout';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { usePartners } from '@/hooks/usePartners';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { auditReportUnsaved } from '@/lib/auditReportUnsaved';
import { caroToolDetails, parseCaroToolState } from '@/lib/caroTool';

/**
 * The CARO Reporting Tool (public/caro/caro-tool.html), embedded unchanged in an iframe. public/caro/caro-bridge.js,
 * loaded inside it, sends every change here; this component keeps it per engagement in caro_tool_workspaces, because
 * database requests are only accepted from the main application frame.
 */
const db = getSQLiteClient();
const TOOL_URL = `${import.meta.env.BASE_URL}caro/caro-tool.html`;
const SAVE_DELAY = 600;

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
const errorText = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));

export function CaroReportingTool({ engagementId, locked: finalised = false }: { engagementId: string; locked?: boolean }) {
  const { currentEngagement } = useEngagement();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const locked = finalised || Boolean(currentEngagement?.closed_at);
  const { setup, loading: setupLoading } = useAuditReportSetup(engagementId);
  const { firmSettings, loading: firmLoading } = useFirmSettings();
  const { getPartnerById, loading: partnersLoading } = usePartners();
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [loaded, setLoaded] = useState<{ state: Record<string, unknown> | null } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState('');

  const partner = setup?.signing_partner_id ? getPartnerById(setup.signing_partner_id) ?? null : null;
  const details = useMemo(() => caroToolDetails({
    clientName: currentEngagement?.client_name,
    financialYear: currentEngagement?.financial_year,
    setup: setup ?? null,
    firm: firmSettings ?? null,
    partner,
  }), [currentEngagement?.client_name, currentEngagement?.financial_year, setup, firmSettings, partner]);
  const detailsReady = !setupLoading && !firmLoading && !partnersLoading;

  // One write at a time, always the newest text; a refused one stays pending.
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (running.current) return running.current.then((ok) => (ok && pending.current !== null ? flush() : ok));
    const state = pending.current;
    if (state === null) return Promise.resolve(true);
    setSaveState('saving');
    const write = (async () => {
      try {
        const { error } = await db.from('caro_tool_workspaces').upsert(
          { engagement_id: engagementId, state, state_version: 1, created_by: userId, updated_by: userId },
          { onConflict: 'engagement_id' },
        );
        if (error) throw error;
        if (pending.current === state) { pending.current = null; setSaveState('saved'); }
        setSaveError('');
        return true;
      } catch (e) {
        setSaveError(errorText(e));
        setSaveState('error');
        return false;
      } finally {
        running.current = null;
      }
    })();
    running.current = write;
    return write;
  }, [engagementId, userId]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  useEffect(() => {
    let current = true;
    setLoadError('');
    setLoaded(null);
    void (async () => {
      try {
        const { data, error } = await db.from('caro_tool_workspaces').select('state').eq('engagement_id', engagementId).maybeSingle();
        if (error) throw error;
        const state = parseCaroToolState((data as { state?: unknown } | null)?.state);
        if (current) setLoaded({ state });
      } catch (e) {
        // The tool is not opened: a blank one could be saved over the answers that did not load.
        if (current) setLoadError(`The saved CARO workspace could not be opened. ${errorText(e)}`);
      }
    })();
    return () => { current = false; };
  }, [engagementId, attempt]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const msg = event.data || {};
      if (msg.type === 'caro-tool:ready') setFrameReady(true);
      if (msg.type === 'caro-tool:save' && typeof msg.state === 'string' && !lockedRef.current) {
        pending.current = msg.state;
        setSaveState('saving');
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flushRef.current(), SAVE_DELAY);
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      void flushRef.current();
    };
  }, []);

  // Leaving the tab, the assignment or the app waits for the last change.
  useEffect(() => auditReportUnsaved.register({
    label: 'CARO Reporting Tool',
    isDirty: () => pending.current !== null,
    save: () => flushRef.current(),
    discard: () => {
      if (timer.current) clearTimeout(timer.current);
      pending.current = null;
    },
    canSave: () => !lockedRef.current,
  }), []);

  const started = useRef(false);
  useEffect(() => {
    if (!frameReady || !loaded || !detailsReady) return;
    const target = frame.current?.contentWindow;
    if (!started.current) {
      started.current = true;
      target?.postMessage({
        type: 'caro-tool:init', engagementId, userId, state: loaded.state, details, locked,
        annexureLetter: setup?.caro_annexure_letter || 'A',
      }, '*');
    } else {
      target?.postMessage({ type: 'caro-tool:details', details, locked, annexureLetter: setup?.caro_annexure_letter || 'A' }, '*');
    }
  }, [frameReady, loaded, detailsReady, details, locked, engagementId, userId, setup?.caro_annexure_letter]);

  if (loadError) return <Panel className="p-5"><LoadFailed text={loadError} onRetry={() => setAttempt((n) => n + 1)} /></Panel>;
  if (!loaded || !detailsReady) return <Panel className="relative p-5"><ReportSkeleton shape="rows" label="Loading the CARO Reporting Tool" /></Panel>;
  return (
    <Panel className="min-h-0 flex-1 overflow-hidden">
      {saveState === 'error' && (
        <div className="shrink-0 border-b px-5 py-3">
          <LoadFailed text={`Not saved. ${saveError}`.trim()} onRetry={() => void flush()} />
        </div>
      )}
      <iframe ref={frame} src={TOOL_URL} title="CARO Reporting Tool" className="min-h-0 w-full flex-1 border-0 bg-white" />
      <p role="status" data-caro-tool-status className="shrink-0 border-t px-4 py-1 text-xs text-muted-foreground">
        {locked ? 'Read only' : { idle: 'Changes are saved automatically to this assignment', saving: 'Saving...', saved: 'All changes saved', error: 'Not saved' }[saveState]}
      </p>
    </Panel>
  );
}
