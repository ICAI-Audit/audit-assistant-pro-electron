import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AlertTriangle, BookMarked, Check, ChevronLeft, ChevronRight, Eye, Loader2, Lock, Paperclip, Search, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Chip, Panel, PanelBody, PanelHeader } from '@/components/vera/layout';
import { CaroDefaultsDialog } from '@/components/audit-report/caro/CaroDefaultsDialog';
import { RemarkEditor } from '@/components/audit-report/caro/RemarkEditor';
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
  EMPTY_CARO_RESPONSE, hasRemark, remarkText, usualAnswer, withAnswer, type CaroAnswer, type CaroResponse, type CaroStatus,
} from '@/lib/caroReport';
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
// One sheet of paper that grows with the report: no scroll box inside a scroll box.
const CARO_PAPER_STYLES = `
.caro-paper .report-preview { max-width: 820px; margin: 0 auto; border: 0; background: transparent; }
.caro-paper .report-preview > div:first-child { position: sticky; top: -16px; z-index: 5; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 12px; }
.caro-paper .report-preview [contenteditable] { height: auto; min-height: 60vh; overflow: visible; max-width: none; padding: 56px 64px; border-radius: 4px; box-shadow: 0 2px 12px rgba(15, 23, 42, .18); }
.caro-paper .report-preview .preview-doc .title { font-size: 14pt; }
.caro-paper .report-preview .preview-doc p { line-height: 1.4; }
@media screen { .dark .caro-paper .report-preview > div:first-child { background: hsl(var(--card)); border-color: hsl(var(--border)); } }
`;
const DOT: Record<CaroStatus, string> = { not_started: 'bg-slate-300', in_progress: 'bg-amber-500', completed: 'bg-emerald-600' };
const STATUS_TEXT: Record<CaroStatus, string> = { not_started: 'Not started', in_progress: 'In progress', completed: 'Done' };
const ANSWER_STYLE: Record<CaroAnswer, string> = {
  yes: 'border-emerald-700 bg-emerald-700 text-white', no: 'border-red-600 bg-red-600 text-white', na: 'border-slate-600 bg-slate-600 text-white',
};

export function CARONavigator(props: CARONavigatorProps) {
  // A new engagement starts afresh, so an unsaved answer can never reach another engagement.
  return <CaroReport key={props.engagementId} {...props} />;
}

function CaroReport({ engagementId, caroApplicableStatus, locked = false }: CARONavigatorProps) {
  const { currentEngagement } = useEngagement();
  const clientId = currentEngagement?.client_id ?? null;
  const { responses, responseIds, loading, loadError, saveState, update: save, flush, ensureResponseId } = useCaroReport(engagementId);
  const defaults = useCaroDefaults(clientId);
  const { document: previewDocument, saving: previewSaving, saveDocument } =
    useAuditReportDocument(engagementId, CARO_REPORT_PREVIEW_SECTION, CARO_REPORT_PREVIEW_TITLE);
  const rows = useMemo(() => applicableCaroRows(caroApplicableStatus), [caroApplicableStatus]);
  const clauses = useMemo(() => [...new Set(rows.map((r) => r.clause))], [rows]);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showDefaults, setShowDefaults] = useState(false);
  const [confirmFill, setConfirmFill] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [withOrderText, setWithOrderText] = useState(false);
  const { setup } = useAuditReportSetup(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const pane = useRef<HTMLDivElement>(null);
  const previewPane = useRef<HTMLDivElement>(null);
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
  const shown = clauses.filter((c) => (filter === 'all' || clauseStatus(c) === filter) && rows.some((r) => r.clause === c && matches(r)));
  const active = clauses.includes(selected) ? selected : clauses[0];
  const index = clauses.indexOf(active);
  useEffect(() => { pane.current?.scrollTo({ top: 0 }); }, [active]);
  const previewOpen = preview !== null;
  useEffect(() => {
    // Clause numbers such as (xiv) are not spelling mistakes.
    const editor = previewOpen ? previewPane.current?.querySelector<HTMLElement>('[contenteditable]') : null;
    if (editor) editor.spellcheck = false;
  }, [previewOpen]);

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
  const applyDefault = (row: CaroRow) => {
    const r = get(row.id);
    if (!r.answer) return;
    if (hasRemark(r.remark) && !window.confirm('Replace this remark with your default?')) return;
    update({ [row.id]: withAnswer({ ...r, remark: '' }, row.id, r.answer, clientDefaults, userDefaults) });
  };

  if (caroApplicableStatus === 'not_applicable') {
    return (
      <Card>
        <CardContent className="py-10 text-center">
          <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <h3 className="mb-2 text-lg font-semibold">CARO 2020 Not Applicable</h3>
          <p className="text-muted-foreground">Based on the setup, CARO 2020 does not apply to this engagement.</p>
        </CardContent>
      </Card>
    );
  }
  if (loading) return <Card><CardContent className="py-10 text-center text-muted-foreground">Loading CARO answers...</CardContent></Card>;
  if (loadError) return <Card><CardContent className="py-10 text-center text-destructive">{loadError}</CardContent></Card>;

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
  });
  if (preview !== null) {
    const pending = rows.filter((r) => statusOf(r.id) !== 'completed');
    const rebuild = (orderText: boolean) => {
      if (preview !== build(withOrderText) && !window.confirm('Build the report again from your answers? Changes typed in this preview will be lost.')) return;
      setWithOrderText(orderText);
      setPreview(build(orderText));
    };
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <PanelHeader
          title="CARO 2020 Report Preview"
          subtitle={pending.length ? `${done} of ${rows.length} rows done` : 'All rows are done'}
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => setPreview(null)}><ChevronLeft className="mr-1 h-4 w-4" />Questionnaire</Button>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={withOrderText} disabled={locked} onChange={(e) => rebuild(e.target.checked)} />
                Show the Order's text
              </label>
              <Button variant="outline" size="sm" disabled={locked} onClick={() => rebuild(withOrderText)}>Rebuild</Button>
              <Button size="sm" disabled={previewSaving || locked || !preview.trim()}
                onClick={async () => { if (await saveDocument(preview, CARO_REPORT_PREVIEW_TITLE)) toast.success('Preview saved'); }}>
                {previewSaving ? 'Saving...' : 'Save'}
              </Button>
            </>
          }
        />
        <div className={cn('grid min-h-0 flex-1', pending.length ? 'grid-cols-[minmax(0,1fr)_190px]' : 'grid-cols-1')}>
          <div ref={previewPane} className="caro-paper min-h-0 overflow-y-auto scrollbar-thin bg-slate-200/70 p-4">
            <style>{`${REPORT_PREVIEW_STYLES}${CARO_PAPER_STYLES}`}</style>
            {previewDocument?.content_html?.trim() && (
              <p className="mx-auto mb-3 max-w-[820px] rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Word and PDF use the saved preview. After changing answers, click Rebuild and then Save.
              </p>
            )}
            <RichTextEditor value={preview} onChange={setPreview} disabled={locked} className="report-preview" />
          </div>
          {pending.length > 0 && (
            <aside className="flex min-h-0 flex-col border-l bg-background">
              <p className="shrink-0 border-b px-3 py-2 text-sm font-semibold">Not done ({pending.length})</p>
              <nav aria-label="Rows not done" className="min-h-0 flex-1 overflow-y-auto scrollbar-thin p-2">
                {pending.map((r) => (
                  <button key={r.id} type="button" onClick={() => { setSelected(r.clause); setPreview(null); }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', DOT[statusOf(r.id)])} />{r.id.slice(1)}
                  </button>
                ))}
              </nav>
            </aside>
          )}
        </div>
      </Panel>
    );
  }

  const saveText = saveState === 'saving' ? 'Saving...' : saveState === 'saved' ? 'All changes saved' : null;
  return (
    <Panel className="min-h-0 flex-1 overflow-hidden">
      <PanelHeader
        title="CARO 2020"
        subtitle={
          <span role="status">
            {done} of {rows.length} rows done · {saveText ?? (
              <span className="font-semibold text-destructive">Not saved. <button type="button" className="underline" onClick={() => void flush()}>Try again</button></span>
            )}
          </span>
        }
        actions={
          <>
            {locked && <Chip tone="warning"><Lock className="h-3 w-3" />Locked</Chip>}
            <Button variant="outline" size="sm" onClick={() => setShowDefaults(true)}><BookMarked className="mr-1.5 h-4 w-4" />My defaults</Button>
            <Button variant="outline" size="sm" disabled={locked || !fillable.length} onClick={() => setConfirmFill(true)}>
              <Wand2 className="mr-1.5 h-4 w-4" />Fill blank rows{fillable.length ? ` (${fillable.length})` : ''}
            </Button>
            <Button size="sm" onClick={async () => { await flush(); setPreview(previewDocument?.content_html?.trim() || build(withOrderText)); }}>
              <Eye className="mr-1.5 h-4 w-4" />Preview
            </Button>
          </>
        }
      />
      <div className="h-1 shrink-0 bg-muted" role="progressbar" aria-label="CARO rows done" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={done}>
        <div className="h-full bg-emerald-600 transition-all" style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col border-r bg-muted/40">
          <div className="shrink-0 space-y-2 border-b p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clause or words" aria-label="Search CARO" className="h-9 pl-8" />
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
                  className={cn('rounded-full border px-2 py-0.5 text-xs', filter === f.value ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:border-primary')}>{f.label}</button>
              ))}
            </div>
          </div>
          <nav aria-label="CARO clauses" className="min-h-0 flex-1 overflow-y-auto scrollbar-thin p-2">
            {shown.map((clause) => {
              const list = rows.filter((r) => r.clause === clause);
              const s = clauseStatus(clause);
              return (
                <button key={clause} type="button" aria-current={clause === active ? 'true' : undefined} onClick={() => setSelected(clause)}
                  className={cn('mb-0.5 flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-background', clause === active && 'bg-background shadow-sm ring-1 ring-primary/40')}>
                  <span title={STATUS_TEXT[s]} className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', DOT[s])} />
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-2 text-sm font-semibold">
                      <span>Clause {clause}</span>
                      <span className="text-xs font-normal tabular-nums text-muted-foreground">{list.filter((r) => statusOf(r.id) === 'completed').length}/{list.length}</span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{list[0].text.replace(/^(\([ivxabA]+\)\s*)+/, '')}</span>
                    <span className="sr-only">{STATUS_TEXT[s]}</span>
                  </span>
                </button>
              );
            })}
            {!shown.length && <p className="p-4 text-center text-sm text-muted-foreground">No clause matches.</p>}
          </nav>
        </aside>
        <div ref={pane} className="min-h-0 overflow-y-auto scrollbar-thin bg-muted/20 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Clause {active}</h3>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={index <= 0} onClick={() => setSelected(clauses[index - 1])}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>
              <Button variant="outline" size="sm" disabled={index >= clauses.length - 1} onClick={() => setSelected(clauses[index + 1])}>Next<ChevronRight className="ml-1 h-4 w-4" /></Button>
            </div>
          </div>
          {locked && <p className="mb-3 text-sm text-muted-foreground">The report is finalised, so answers, remarks and working papers can be read but not changed.</p>}
          <div className="space-y-4">
            {rows.filter((r) => r.clause === active).map((row) => {
              const r = responses[row.id] ?? EMPTY_CARO_RESPONSE;
              const s = statusOf(row.id);
              const offer = r.answer ? defaultRemark(row.id, r.answer, clientDefaults, userDefaults) : '';
              return (
                <section key={row.id} aria-label={`Clause ${row.id}`} className="rounded-xl border bg-background shadow-sm">
                  <div className="flex items-start gap-3 border-b px-4 py-3">
                    <span title={STATUS_TEXT[s]} className={cn('mt-1 h-2.5 w-2.5 shrink-0 rounded-full', DOT[s])} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-primary">{row.id}</p>
                      <p className="text-sm leading-6">{row.text}</p>
                    </div>
                    <div role="group" aria-label={`Answer for ${row.id}`} className="flex shrink-0 gap-1">
                      {CARO_ANSWERS.map((a) => (
                        <button key={a.value} type="button" aria-pressed={r.answer === a.value} disabled={locked}
                          onClick={() => {
                            const now = get(row.id);
                            update({ [row.id]: now.answer === a.value ? { ...now, answer: null } : withAnswer(now, row.id, a.value, clientDefaults, userDefaults) });
                          }}
                          className={cn('h-8 min-w-11 rounded-md border px-2 text-sm font-medium disabled:cursor-not-allowed', r.answer === a.value ? ANSWER_STYLE[a.value] : 'bg-background hover:border-primary')}>{a.label}</button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-3 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-muted-foreground">Remark for the report</p>
                      <div className="flex items-center gap-3">
                        {offer && !locked && remarkText(offer) !== remarkText(r.remark) && (
                          <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => applyDefault(row)}>Use my default</button>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" disabled={!r.answer || !hasRemark(r.remark)}
                              className="flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline">
                              <BookMarked className="h-3.5 w-3.5" />Save as default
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
                </section>
              );
            })}
          </div>
          {index < clauses.length - 1 && (
            <div className="mt-4 flex justify-end"><Button onClick={() => setSelected(clauses[index + 1])}>Next clause<ChevronRight className="ml-1 h-4 w-4" /></Button></div>
          )}
          {index === clauses.length - 1 && done === rows.length && (
            <p className="mt-4 flex items-center justify-end gap-1.5 text-sm text-emerald-700"><Check className="h-4 w-4" />All rows are done</p>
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
    </Panel>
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
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />}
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
