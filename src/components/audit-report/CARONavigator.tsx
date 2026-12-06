import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BookMarked, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, FileText, Loader2, Paperclip, Search, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Callout, Panel, PanelHeader } from '@/components/vera/layout';
import { useAskQuestion } from '@/components/audit/useUnsavedTextGuard';
import { DESK_CLASS, LEAVE_PREVIEW_QUESTION, PAPER_DESK_STYLES } from './ui/previewDesk';
import { UnsavedChip } from './ui/SaveState';
import { CaroDefaultsDialog } from '@/components/audit-report/caro/CaroDefaultsDialog';
import { RemarkEditor } from '@/components/audit-report/caro/RemarkEditor';
import { StatusChip } from '@/components/audit-report/ui/StatusChip';
import { EmptyState, LoadFailed, ReportSkeleton } from '@/components/audit-report/ui/StatePanels';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuditReportDocument } from '@/hooks/useAuditReportDocument';
import { useCaroDefaults, type CaroDefaultScope } from '@/hooks/useCaroDefaults';
import { useCaroReport } from '@/hooks/useCaroReport';
import { AttachEvidenceDialog } from '@/components/evidence/AttachEvidenceDialog';
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField';
import type { CaroRow } from '@/data/caro2020Clauses';
import { CARO_REPORT_PREVIEW_SECTION, CARO_REPORT_PREVIEW_TITLE } from '@/data/auditReportPreviewSections';
import {
  applicableCaroRows, CARO_ANSWERS, caroAnswerLabel, caroEvidencePlace, caroStatus, caroWorkpaperRef, defaultRemark, EMPTY_CARO_DEFAULT,
  EMPTY_CARO_RESPONSE, hasRemark, remarkText, usualAnswer, withAnswer, type CaroResponse, type CaroStatus,
} from '@/lib/caroReport';
import { auditReportUnsaved, sameHtml } from '@/lib/auditReportUnsaved';
import { cn } from '@/lib/utils';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { usePartners } from '@/hooks/usePartners';
import { buildCaroPreviewHtml, reportSignatureLines } from '@/utils/auditReportPreviewHtml';
import { formatFinancialYearAsReportDate } from '@/utils/dateFormatting';
import { REPORT_PREVIEW_STYLES } from '@/utils/auditReportPreviewStyles';
import { toast } from 'sonner';

interface CARONavigatorProps {
  engagementId: string;
  caroApplicableStatus: string;
  isStandalone: boolean;
  locked?: boolean;
}

type Filter = 'all' | CaroStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'not_started', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Done' },
];
// CARO's sheet: a smaller title and tighter lines than the other previews.
const CARO_PAPER_STYLES = `
.${DESK_CLASS} .report-preview .preview-doc .title { font-size: 14pt; }
.${DESK_CLASS} .report-preview .preview-doc p { line-height: 1.4; }
`;
const DOT: Record<CaroStatus, string> = { not_started: 'bg-muted-foreground', in_progress: 'bg-warning', completed: 'bg-success' };
const STATUS_TEXT: Record<CaroStatus, string> = { not_started: 'Not started', in_progress: 'In progress', completed: 'Done' };
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/**
 * The Order's text without a leading "(i) (a) (A)" that only repeats the end of the row id shown beside it.
 * Display only: the stored rows and the report are not changed.
 */
function orderTextShown(row: CaroRow): string {
  const lead = /^(?:\([^()\s]+\)\s*)+/.exec(row.text);
  if (!lead) return row.text;
  const marks = lead[0].match(/\([^()\s]+\)/g) ?? [];
  const idParts = row.id.match(/\([^()\s]+\)/g) ?? [];
  if (!marks.length || marks.length > idParts.length) return row.text;
  const tail = idParts.slice(idParts.length - marks.length);
  if (marks.some((m, i) => m !== tail[i])) return row.text;
  const rest = row.text.slice(lead[0].length);
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : row.text;
}

/** Which row of which clause is open. View state only: nothing is saved by opening or closing a row. */
type OpenRow = { clause: string; row: string | null };

export function CARONavigator(props: CARONavigatorProps) {
  // A new engagement starts afresh, so an unsaved answer can never reach another engagement.
  return <CaroReport key={props.engagementId} {...props} />;
}

function CaroReport({ engagementId, caroApplicableStatus, locked: finalised = false }: CARONavigatorProps) {
  const { currentEngagement } = useEngagement();
  const clientId = currentEngagement?.client_id ?? null;
  // A closed assignment refuses every save, as a finalised report does, so the screen is read-only for both.
  const closed = Boolean(currentEngagement?.closed_at);
  const locked = finalised || closed;
  const { responses, responseIds, loading, loadError, saveState, update: save, flush, ensureResponseId } = useCaroReport(engagementId);
  const defaults = useCaroDefaults(clientId);
  const { document: previewDocument, saving: previewSaving, error: previewError, saveDocument } =
    useAuditReportDocument(engagementId, CARO_REPORT_PREVIEW_SECTION, CARO_REPORT_PREVIEW_TITLE);
  const rows = useMemo(() => applicableCaroRows(caroApplicableStatus), [caroApplicableStatus]);
  const clauses = useMemo(() => [...new Set(rows.map((r) => r.clause))], [rows]);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showDefaults, setShowDefaults] = useState(false);
  const [confirmFill, setConfirmFill] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  // The preview text as it was opened, built again or last saved: typed changes are what differs from it.
  const [opened, setOpened] = useState('');
  const [previewSaveFailed, setPreviewSaveFailed] = useState(false);
  const [withOrderText, setWithOrderText] = useState(false);
  const [openFor, setOpenFor] = useState<OpenRow | null>(null);
  const { setup } = useAuditReportSetup(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const { ask, dialog: question } = useAskQuestion();
  const pane = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const previewPane = useRef<HTMLDivElement>(null);
  const revealRow = useRef<string | null>(null);
  const latest = useRef(responses);
  latest.current = responses;

  const get = (id: string): CaroResponse => latest.current[id] ?? EMPTY_CARO_RESPONSE;
  // The newest answers at once, so two quick changes to one row never lose each other.
  const update = (changes: Record<string, CaroResponse>) => {
    latest.current = { ...latest.current, ...changes };
    save(changes);
  };
  const statusOf = (id: string) => caroStatus(responses[id]);
  const done = rows.filter((r) => statusOf(r.id) === 'completed').length;
  const clauseStatus = (clause: string): CaroStatus => {
    const all = rows.filter((r) => r.clause === clause).map((r) => statusOf(r.id));
    return all.every((s) => s === 'completed') ? 'completed' : all.every((s) => s === 'not_started') ? 'not_started' : 'in_progress';
  };
  const q = query.trim().toLowerCase();
  const matches = (r: CaroRow) => !q || `${r.id} ${r.text} ${remarkText(get(r.id).remark)}`.toLowerCase().includes(q);
  // The filters count rows, as the strip does: a clause is listed when one of its rows has the status and fits the search.
  const fits = (r: CaroRow) => matches(r) && (filter === 'all' || statusOf(r.id) === filter);
  const shown = clauses.filter((c) => rows.some((r) => r.clause === c && fits(r)));
  const active = clauses.includes(selected) ? selected : clauses[0];
  const index = clauses.indexOf(active);
  useEffect(() => { pane.current?.scrollTo({ top: 0 }); }, [active]);
  const previewOpen = preview !== null;
  useEffect(() => {
    // Clause numbers such as (xiv) are not spelling mistakes.
    const editor = previewOpen ? previewPane.current?.querySelector<HTMLElement>('[contenteditable]') : null;
    if (editor) editor.spellcheck = false;
  }, [previewOpen]);
  // The preview opens at the top of the report.
  useEffect(() => { if (previewOpen) previewPane.current?.scrollTo({ top: 0 }); }, [previewOpen]);

  // One row open at a time. On entering a clause: the first row matching the search and the filter, else the first
  // row not done. Fixed once per clause, so finishing the open row never closes it under the user's hands.
  if (!loading && active !== undefined && openFor?.clause !== active) {
    const inClause = rows.filter((r) => r.clause === active);
    const first = (q || filter !== 'all' ? inClause.find(fits) : undefined) ?? inClause.find((r) => statusOf(r.id) !== 'completed');
    setOpenFor({ clause: active, row: first?.id ?? null });
  }
  // No clause at all (CARO does not apply, or nothing loaded): no row is open.
  const openRowId = openFor && openFor.clause === active ? openFor.row : null;
  const openRow = (clause: string, row: string | null) => {
    setOpenFor({ clause, row });
    revealRow.current = row;
  };
  // A search opens the first matching row of the clause on screen and brings it into view. It never changes clause.
  useEffect(() => {
    if (!q || loading) return;
    const hit = rows.find((r) => r.clause === active && matches(r));
    if (hit) openRow(active, hit.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  // Bring a row opened by the user (or by a search) into view, inside the pane only (never the window).
  useEffect(() => {
    const id = revealRow.current;
    const box = pane.current;
    if (!id || !box) return;
    const el = Array.from(box.querySelectorAll<HTMLElement>('[data-row]')).find((e) => e.dataset.row === id);
    if (!el) return;
    revealRow.current = null;
    const top = el.offsetTop;
    if (top < box.scrollTop || top + 48 > box.scrollTop + box.clientHeight) box.scrollTo({ top: Math.max(0, top - 12) });
  });

  // Typed changes in the preview hold a leave of the page, like the other two previews.
  const live = useRef({ preview, opened, locked, closed });
  live.current = { preview, opened, locked, closed };
  const savePreviewText = async (html: string) => {
    setPreviewSaveFailed(false);
    const saved = await saveDocument(html, CARO_REPORT_PREVIEW_TITLE);
    if (saved) {
      // At once, not at the next render: the page's leave question re-checks isDirty() straight after this save.
      live.current = { ...live.current, opened: html };
      setOpened(html);
      toast.success('Preview saved');
    } else setPreviewSaveFailed(true);
    return Boolean(saved);
  };
  // A refused save is also told in a toast with the hook's reason (the rule on Main report and IFC).
  useEffect(() => {
    if (previewSaveFailed) toast.error('Preview not saved.', { description: previewError || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSaveFailed]);
  const savePreviewRef = useRef(savePreviewText);
  savePreviewRef.current = savePreviewText;
  useEffect(() => auditReportUnsaved.register({
    label: 'CARO 2020 preview',
    isDirty: () => live.current.preview !== null && !sameHtml(live.current.preview, live.current.opened),
    save: async () => {
      const html = live.current.preview;
      return html === null ? true : savePreviewRef.current(html);
    },
    discard: () => { if (live.current.preview !== null) setPreview(live.current.opened); },
    canSave: () => !live.current.locked && !live.current.closed && Boolean(live.current.preview?.trim()),
  }), []);

  const { clientDefaults, userDefaults } = defaults;
  const fillable = rows.filter((r) => statusOf(r.id) === 'not_started' && usualAnswer(r.id, clientDefaults, userDefaults));
  const fillDefaults = () => {
    const changes: Record<string, CaroResponse> = {};
    fillable.forEach((r) => {
      const answer = usualAnswer(r.id, clientDefaults, userDefaults);
      if (answer) changes[r.id] = withAnswer(get(r.id), r.id, answer, clientDefaults, userDefaults);
    });
    update(changes);
    setConfirmFill(false);
    toast.success(`Your defaults were filled in ${Object.keys(changes).length} rows. Check each one.`);
  };
  const saveAsDefault = async (row: CaroRow, scope: CaroDefaultScope) => {
    const r = get(row.id);
    if (!r.answer) return;
    try {
      await defaults.save(scope, { [row.id]: { ...EMPTY_CARO_DEFAULT, [r.answer]: r.remark } });
      toast.success(`Saved as the default "${caroAnswerLabel(r.answer)}" remark ${scope === 'user' ? 'for you' : 'for this auditee'}.`);
    } catch (e) {
      toast.error(`The default could not be saved. ${e instanceof Error ? e.message : ''}`);
    }
  };
  const applyDefault = async (row: CaroRow) => {
    const r = get(row.id);
    if (!r.answer) return;
    if (hasRemark(r.remark) && (await ask({
      title: 'Replace this remark with your default?',
      description: 'The remark now in this row will be replaced by your default wording.',
      confirm: 'Replace',
      cancel: 'Keep my remark',
      // "Use my default" is gone after a replace: focus goes back to the row itself.
      returnFocus: () => Array.from(pane.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])
        .find((e) => e.dataset.row === row.id)?.querySelector<HTMLElement>('button[aria-expanded]'),
    })) !== true) return;
    const now = get(row.id);
    if (!now.answer) return;
    update({ [row.id]: withAnswer({ ...now, remark: '' }, row.id, now.answer, clientDefaults, userDefaults) });
  };

  if (caroApplicableStatus === 'not_applicable') {
    return (
      <Panel className="p-5">
        <EmptyState icon={FileText} title="CARO 2020 does not apply" text="Based on the setup, this engagement needs no CARO 2020 report." />
      </Panel>
    );
  }
  if (loading) return <Panel className="relative p-5"><ReportSkeleton shape="rows" label="Loading CARO answers" /></Panel>;
  if (loadError) return <Panel className="p-5"><LoadFailed text={loadError} /></Panel>;

  const build = (orderText: boolean) => buildCaroPreviewHtml({
    responses,
    rows,
    clientName: currentEngagement?.client_name || '',
    financialYear: formatFinancialYearAsReportDate(currentEngagement?.financial_year) || '',
    signature: reportSignatureLines({
      setup,
      firmSettings: firmSettings ?? null,
      signingPartner: setup?.signing_partner_id ? getPartnerById(setup.signing_partner_id) ?? null : null,
    }),
    withOrderText: orderText,
    annexureLetter: setup?.caro_annexure_letter || 'A',
  });
  if (preview !== null) {
    const pending = rows.filter((r) => statusOf(r.id) !== 'completed');
    const rebuild = async (orderText: boolean) => {
      if (preview !== build(withOrderText) && (await ask({
        title: 'Build the report again from your answers?',
        description: 'Changes typed in this preview are not saved and will be lost.',
        confirm: 'Build again',
        cancel: 'Cancel',
        destructive: true,
      })) !== true) return;
      // The baseline stays the saved preview (or the text first built on opening): a rebuilt text differs from what
      // Word and PDF use, so leaving asks until it is saved. A rebuild equal to the baseline shows nothing unsaved.
      setWithOrderText(orderText);
      setPreview(build(orderText));
    };
    // Going back to the questions with typed changes not saved asks first.
    const leavePreview = async (then?: () => void) => {
      if (!sameHtml(preview, opened) && (await ask(LEAVE_PREVIEW_QUESTION)) !== true) return;
      setPreviewSaveFailed(false);
      setPreview(null);
      then?.();
    };
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <PanelHeader
          title="CARO 2020 Report Preview"
          subtitle={pending.length ? `${done} of ${rows.length} rows done` : 'All rows are done'}
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => void leavePreview()}><ChevronLeft className="mr-1 h-4 w-4" />Questionnaire</Button>
              <div className="flex items-center gap-2">
                <Checkbox id="caro-order-text" checked={withOrderText} disabled={locked} onCheckedChange={(checked) => void rebuild(checked === true)} />
                <Label htmlFor="caro-order-text" className="text-sm font-normal">Show the Order's text</Label>
              </div>
              <Button variant="outline" size="sm" disabled={locked} onClick={() => void rebuild(withOrderText)}>Rebuild</Button>
              {!sameHtml(preview, opened) && <UnsavedChip />}
              <Button size="sm" disabled={previewSaving || locked || !preview.trim()}
                onClick={() => void savePreviewText(preview)}>
                {previewSaving ? 'Saving...' : 'Save'}
              </Button>
            </>
          }
        />
        {previewSaveFailed && (
          <div className="shrink-0 border-b px-5 py-3">
            <LoadFailed text={`The preview was not saved. ${previewError ?? ''}`.trim()} />
          </div>
        )}
        {pending.length > 0 && (
          <div className="flex shrink-0 items-start gap-2 border-b bg-card px-5 py-2">
            <p className="shrink-0 py-0.5 text-sm font-semibold">Not done ({pending.length})</p>
            <nav aria-label="Rows not done" className="flex max-h-[52px] min-w-0 flex-1 flex-wrap gap-1 overflow-y-auto scrollbar-thin">
              {pending.map((r) => (
                <button key={r.id} type="button"
                  onClick={() => void leavePreview(() => { setSelected(r.clause); openRow(r.clause, r.id); })}
                  className={cn('relative inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[13px] tabular-nums hover:bg-muted', FOCUS)}>
                  <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', DOT[statusOf(r.id)])} />{r.id.slice(1)}
                  <span className="sr-only">{STATUS_TEXT[statusOf(r.id)]}</span>
                </button>
              ))}
            </nav>
          </div>
        )}
        <div ref={previewPane} className={`${DESK_CLASS} min-h-0 flex-1 overflow-y-auto scrollbar-thin bg-muted p-4 dark:bg-muted-foreground/25`}>
          <style>{`${REPORT_PREVIEW_STYLES}${PAPER_DESK_STYLES}${CARO_PAPER_STYLES}`}</style>
          {previewDocument?.content_html?.trim() && (
            <Callout className="mx-auto mb-3 max-w-[820px]">
              Word and PDF use the saved preview. After changing answers or the signing details, click Rebuild and then Save.
            </Callout>
          )}
          <RichTextEditor value={preview} onChange={setPreview} disabled={locked} className="report-preview" />
        </div>
        {question}
      </Panel>
    );
  }

  const saveText = saveState === 'saving' ? 'Saving...' : saveState === 'saved' ? 'All changes saved' : null;
  const inProgress = rows.filter((r) => statusOf(r.id) === 'in_progress').length;
  const notStarted = rows.length - done - inProgress;
  const progressNow = rows.length ? Math.round((done / rows.length) * 100) : 0;
  const fillReason = !locked && !fillable.length ? 'No blank row has a default answer to fill' : undefined;
  const activeRows = rows.filter((r) => r.clause === active);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* A compact strip: one row of four small tiles, so the clause list and the rows keep the height. */}
      <div className="grid shrink-0 grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] gap-2">
        <Panel className="flex-row items-center gap-3 px-3 py-2">
          <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
            {done} <span className="font-medium text-muted-foreground">of {rows.length} rows done</span>
          </p>
          <div className="h-1.5 min-w-[40px] flex-1 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border"
            role="progressbar" aria-label="CARO 2020 progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressNow}>
            <div className="h-full rounded-full bg-success transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${progressNow}%` }} />
          </div>
        </Panel>
        {([['completed', done], ['in_progress', inProgress], ['not_started', notStarted]] as const).map(([status, count]) => (
          <Panel key={status} className="flex-row items-center justify-between gap-2 px-3 py-2">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
              <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', DOT[status])} />{STATUS_TEXT[status]}
            </span>
            <span className="text-sm font-bold tabular-nums text-foreground">{count}</span>
          </Panel>
        ))}
      </div>
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <PanelHeader
          title="CARO 2020"
          subtitle={
            <span role="status">
              {saveText ?? <span className="font-semibold text-destructive">Not saved</span>}
            </span>
          }
          actions={
            <>
              {finalised && <StatusChip status={null} locked />}
              <Button variant="outline" size="sm" onClick={() => setShowDefaults(true)}><BookMarked className="mr-1.5 h-4 w-4" />My defaults</Button>
              <Button variant="outline" size="sm" disabled={locked || !fillable.length} onClick={() => setConfirmFill(true)}
                title={fillReason} aria-describedby={fillReason ? 'caro-fill-reason' : undefined}>
                <Wand2 className="mr-1.5 h-4 w-4" />Fill blank rows{fillable.length ? ` (${fillable.length})` : ''}
              </Button>
              {fillReason && <span id="caro-fill-reason" className="sr-only">{fillReason}</span>}
              <Button size="sm" onClick={async () => {
                await flush();
                const html = previewDocument?.content_html?.trim() || build(withOrderText);
                setOpened(html);
                setPreviewSaveFailed(false);
                setPreview(html);
              }}>
                <Eye className="mr-1.5 h-4 w-4" />Preview
              </Button>
            </>
          }
        />
        {saveState === 'error' && (
          <div className="shrink-0 border-b px-5 py-3">
            <LoadFailed text="Not saved. Your latest answers or remarks could not be saved yet." onRetry={() => void flush()} />
          </div>
        )}
        <div className="grid min-h-0 flex-1 grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-r bg-muted/40">
            <div className="shrink-0 space-y-2 border-b p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input ref={searchBox} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clause or words" aria-label="Search CARO" className="h-9 pl-8" />
              </div>
              <div className="flex gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Show">
                {FILTERS.map((f) => (
                  <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
                    className={cn('h-6 flex-auto whitespace-nowrap rounded-md px-1.5 text-xs font-medium', FOCUS,
                      filter === f.value ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-card hover:text-foreground')}>{f.label}</button>
                ))}
              </div>
            </div>
            <nav aria-label="CARO clauses" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto scrollbar-thin p-2">
              {shown.map((clause) => {
                const list = rows.filter((r) => r.clause === clause);
                const s = clauseStatus(clause);
                return (
                  <button key={clause} type="button" aria-current={clause === active ? 'true' : undefined} onClick={() => setSelected(clause)}
                    className={cn('relative flex w-full items-start gap-2.5 rounded-md border-l-[3px] px-2.5 py-2 text-left', FOCUS,
                      clause === active ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted')}>
                    <span aria-hidden="true" className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[s])} />
                    <span className="min-w-0 flex-1">
                      <span className={cn('flex justify-between gap-2 text-sm', clause === active ? 'font-semibold text-primary' : 'font-medium text-foreground')}>
                        <span>Clause {clause}</span>
                        <span className="text-xs font-normal tabular-nums text-muted-foreground">{list.filter((r) => statusOf(r.id) === 'completed').length}/{list.length}</span>
                      </span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">{list[0].text.replace(/^(\([ivxabA]+\)\s*)+/, '')}</span>
                      <span className="sr-only">{STATUS_TEXT[s]}</span>
                    </span>
                  </button>
                );
              })}
              {!shown.length && (
                <div className="space-y-2 p-4 text-center">
                  <p className="text-sm text-muted-foreground">No clause matches.</p>
                  {query && <Button variant="outline" size="sm" onClick={() => { setQuery(''); searchBox.current?.focus(); }}>Clear search</Button>}
                </div>
              )}
            </nav>
          </aside>
          <div ref={pane} className="relative min-h-0 overflow-y-auto scrollbar-thin bg-muted/20 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-foreground">
                Clause {active}
                <span className="ml-2 text-[13px] font-normal text-muted-foreground">
                  {activeRows.filter((r) => statusOf(r.id) === 'completed').length} of {activeRows.length} rows done
                </span>
              </h3>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={index <= 0} onClick={() => setSelected(clauses[index - 1])}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>
                <Button variant="outline" size="sm" disabled={index >= clauses.length - 1} onClick={() => setSelected(clauses[index + 1])}>Next<ChevronRight className="ml-1 h-4 w-4" /></Button>
              </div>
            </div>
            {locked && <p className="mb-3 text-sm text-muted-foreground">The report is finalised, so answers, remarks and working papers can be read but not changed.</p>}
            <div className="divide-y rounded-[10px] border bg-card shadow-sm">
              {activeRows.map((row) => {
                const r = responses[row.id] ?? EMPTY_CARO_RESPONSE;
                const s = statusOf(row.id);
                const offer = r.answer ? defaultRemark(row.id, r.answer, clientDefaults, userDefaults) : '';
                const isOpen = openRowId === row.id;
                const bodyId = `caro-row-${row.id.replace(/[^A-Za-z0-9]/g, '-')}`;
                const remarkLine = remarkText(r.remark).replace(/\s+/g, ' ').trim();
                return (
                  <section key={row.id} aria-label={`Clause ${row.id}`} data-row={row.id} className={cn('px-4 py-2.5', isOpen && 'bg-muted/30')}>
                    <div className="flex items-start gap-3">
                      <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined}
                        aria-labelledby={`${bodyId}-id ${bodyId}-tx`}
                        onClick={() => openRow(active, isOpen ? null : row.id)}
                        className={cn('relative flex min-w-0 flex-1 items-start gap-3 rounded-md text-left', FOCUS)}>
                        <span id={`${bodyId}-id`} className="flex w-[96px] shrink-0 items-center gap-2 pt-1 text-[13px] font-semibold text-foreground">
                          <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', DOT[s])} />
                          {row.id}
                          <span className="sr-only">{STATUS_TEXT[s]}</span>
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5">
                          <span id={`${bodyId}-tx`} className="block text-sm leading-6 text-foreground">{orderTextShown(row)}</span>
                          {!isOpen && (remarkLine || hasRemark(r.remark)
                            ? <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{remarkLine || 'Remark has a table.'}</span>
                            : r.answer && <span className="mt-0.5 block text-xs font-semibold text-warning-ink">Answered · remark still needed</span>)}
                        </span>
                        <ChevronDown aria-hidden="true"
                          className={cn('mt-1.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')} />
                      </button>
                      <div role="group" aria-label={`Answer for ${row.id}`}
                        className={cn('inline-flex shrink-0 gap-0.5 rounded-lg bg-muted p-0.5', locked && 'opacity-60')}>
                        {CARO_ANSWERS.map((a) => (
                          <button key={a.value} type="button" aria-pressed={r.answer === a.value} disabled={locked}
                            onClick={() => {
                              const now = get(row.id);
                              update({ [row.id]: now.answer === a.value ? { ...now, answer: null } : withAnswer(now, row.id, a.value, clientDefaults, userDefaults) });
                            }}
                            className={cn('h-7 min-w-[42px] rounded-md px-2.5 text-[13px] font-medium disabled:cursor-not-allowed', FOCUS,
                              r.answer === a.value ? 'bg-primary/10 font-semibold text-primary' :'text-muted-foreground enabled:hover:bg-card enabled:hover:text-foreground')}>{a.label}</button>
                        ))}
                      </div>
                    </div>
                    {isOpen && (
                      <div id={bodyId} className="mt-2.5 space-y-3 pb-1 sm:pl-[108px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-muted-foreground">Remark for the report</p>
                          <div className="flex items-center gap-3">
                            {offer && !locked && remarkText(offer) !== remarkText(r.remark) && (
                              <button type="button" className={cn('rounded text-xs font-medium text-primary hover:underline', FOCUS)} onClick={() => void applyDefault(row)}>Use my default</button>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button type="button" disabled={!r.answer || !hasRemark(r.remark)}
                                  className={cn('flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline', FOCUS)}>
                                  <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />Save as default
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => void saveAsDefault(row, 'user')}>For me</DropdownMenuItem>
                                <DropdownMenuItem disabled={!clientId} onSelect={() => void saveAsDefault(row, 'client')}>For this auditee</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                        <RemarkEditor label={`Remark for ${row.id}`} html={r.remark} table={row.table} readOnly={locked}
                          onChange={(remark) => update({ [row.id]: { ...get(row.id), remark } })} />
                        <CaroWorkingPapers engagementId={engagementId} rowId={row.id} responseId={responseIds[row.id]} locked={locked}
                          ensureResponseId={ensureResponseId} />
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
            {index < clauses.length - 1 && (
              <div className="mt-4 flex justify-end"><Button onClick={() => setSelected(clauses[index + 1])}>Next clause<ChevronRight className="ml-1 h-4 w-4" /></Button></div>
            )}
            {index === clauses.length - 1 && done === rows.length && (
              <p className="mt-4 flex items-center justify-end gap-1.5 text-sm text-success-ink"><Check className="h-4 w-4" aria-hidden="true" />All rows are done</p>
            )}
          </div>
        </div>
        <CaroDefaultsDialog open={showDefaults} onOpenChange={setShowDefaults} defaults={defaults} clientName={currentEngagement?.client_name || 'This auditee'} hasClient={Boolean(clientId)} />
        <AlertDialog open={confirmFill} onOpenChange={setConfirmFill}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Fill {fillable.length} blank rows with your defaults?</AlertDialogTitle>
              <AlertDialogDescription>Only rows with no answer and no remark are filled. Check every row before you sign.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={fillDefaults}>Fill</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {question}
      </Panel>
    </div>
  );
}

const WORKING_PAPERS = 'Working papers';
const NOT_SAVED_TEXT = 'This row could not be saved, so files cannot be attached yet. Try again.';

interface CaroWorkingPapersProps {
  engagementId: string;
  rowId: string;
  /** The id of the row's saved answer; none until the row is saved. */
  responseId: string | undefined;
  locked: boolean;
  ensureResponseId: (rowId: string) => Promise<string | null>;
}

/**
 * T-141: a row's working papers, Evidence Vault files linked to its saved answer (kind 'caro-clause'). A row
 * not saved yet is saved when Attach is clicked, then the same attach dialog opens.
 */
function CaroWorkingPapers({ engagementId, rowId, responseId, locked, ensureResponseId }: CaroWorkingPapersProps) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [attachFirst, setAttachFirst] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The field's own Attach button, so focus goes back there after the first dialog (its opener is gone by then).
  const fieldAttach = useMemo<RefObject<HTMLElement>>(() => ({
    get current() { return box.current?.querySelector<HTMLElement>('button') ?? null; },
  }), []);
  const place = caroEvidencePlace(responseId);
  // Fix round 6: one wording for the attach dialogs (Tax Audit says "Attach files to clause 13").
  const dialogTitle = `Attach files to clause ${rowId}`;
  // A row not saved yet is not saved on a closed assignment (main refuses it): no Attach there either.
  const closed = Boolean(useEngagement().currentEngagement?.closed_at);
  const workpaperRef = caroWorkpaperRef(rowId);

  if (place) {
    return (
      <div ref={box}>
        <EvidenceLinksField place={place} engagementId={engagementId} readOnly={locked} label={WORKING_PAPERS}
          dialogTitle={dialogTitle} workpaperRef={workpaperRef} />
        {!locked && (
          <AttachEvidenceDialog open={attachFirst} onOpenChange={setAttachFirst} place={place} engagementId={engagementId}
            title={dialogTitle} workpaperRef={workpaperRef} returnFocusTo={fieldAttach} />
        )}
      </div>
    );
  }

  const start = async () => {
    setSaving(true);
    setProblem('');
    const id = await ensureResponseId(rowId);
    setSaving(false);
    if (id) setAttachFirst(true);
    else setProblem(NOT_SAVED_TEXT);
  };
  // The same look as the field: a row not saved yet has no files.
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{WORKING_PAPERS}</span>
        {!locked && !closed && (
          <Button type="button" variant="outline" size="sm" className="h-8" disabled={saving} onClick={() => void start()}>
            {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Paperclip aria-hidden="true" />}
            Attach
          </Button>
        )}
      </div>
      {problem
        ? <p className="text-xs text-destructive" role="alert">{problem}</p>
        : <p className="text-xs text-muted-foreground">No files attached.</p>}
    </div>
  );
}
