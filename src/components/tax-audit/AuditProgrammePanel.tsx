import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, Save, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { TAX_AUDIT_PROGRAMME_CHECKLIST, TAX_AUDIT_PROGRAMME_GROUPS, TaxAuditProgrammeLinkedTab } from '@/data/taxAuditProgrammeChecklist';
import {
  AuditProgrammeFilterStatus,
  buildDefaultProgrammeItemState,
  buildTaxAuditProgrammeSetupJson,
  normalizeTaxAuditProgramme,
  summarizeTaxAuditProgramme,
  TAX_AUDIT_PROGRAMME_RESPONSE_OPTIONS,
  TAX_AUDIT_PROGRAMME_STATUS_OPTIONS,
  TaxAuditProgrammeItemState,
  TaxAuditProgrammeResponse,
  TaxAuditProgrammeState,
  TaxAuditProgrammeStatus,
} from '@/lib/taxAuditProgramme';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { Panel } from '@/components/vera/layout';
import { SectionButton } from './SectionButton';
import { CENTRE_MIN, CollapsedStrip, PANEL_MAX_RIGHT, PanelResizeHandle, defaultLeftWidth, usePanelWidth } from './PanelResize';
import { TaxAuditSetup } from '@/types/taxAudit';
import { formatDisplayDate } from '@/utils/displayDate.js';

const parseJson = <T,>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const STATUS_TONE: Record<TaxAuditProgrammeStatus, string> = {
  'Not started': 'neutral',
  'In progress': 'progress',
  Completed: 'done',
  Reviewed: 'reviewed',
  'Not applicable': 'na',
};
const STATUS_DOT: Record<TaxAuditProgrammeStatus, string> = {
  'Not started': '#CBD5E1',
  'In progress': '#2265C3',
  Completed: '#16A34A',
  Reviewed: '#7C3AED',
  'Not applicable': '#E2E8F0',
};
const STATUS_SHORT: Partial<Record<TaxAuditProgrammeStatus, string>> = { 'Not applicable': 'N/A' };

function KpiTile({ label, value, detail, bar }: { label: string; value: number; detail: string; bar: string }) {
  return (
    <div title={detail} className="ta-kpi" style={{ ['--bar' as string]: bar }}>
      <div className="min-w-0">
        <p className="text-[22px] font-bold leading-6 tabular-nums text-foreground">{value}</p>
        <p className="truncate text-[13px] font-medium text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

const isDone = (status: TaxAuditProgrammeStatus) => status === 'Completed' || status === 'Reviewed' || status === 'Not applicable';
// Same rule as the "Needs review" count in summarizeTaxAuditProgramme.
const itemNeedsReview = (state: TaxAuditProgrammeItemState) =>
  state.status === 'In progress' || state.response === 'No' || state.response === 'To be reviewed';
const groupName = (group: string) => group.replace(/^[A-Z]\.\s+/, '');

export function AuditProgrammePanel({
  setup,
  saving,
  onSave,
  onNavigate,
}: {
  setup: TaxAuditSetup;
  saving: boolean;
  onSave: (updates: Partial<TaxAuditSetup>) => Promise<unknown>;
  onNavigate: (tab: TaxAuditProgrammeLinkedTab, clauseKey?: string) => void;
}) {
  const { toast } = useToast();
  const setupJson = useMemo(() => parseJson<Record<string, unknown>>(setup.setup_json, {}), [setup.setup_json]);
  const [programme, setProgramme] = useState<TaxAuditProgrammeState>(() => normalizeTaxAuditProgramme(setupJson.auditProgramme));
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<AuditProgrammeFilterStatus>('all');
  const [search, setSearch] = useState('');
  // Presentation only: which section is listed, which item the detail panel shows, and the slide-over below 1180px.
  const [activeSection, setActiveSection] = useState<string>(TAX_AUDIT_PROGRAMME_GROUPS[0]);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const railPanel = usePanelWidth('programmeRail', defaultLeftWidth);
  // The detail panel is never narrower than the five-way Status control needs; when the room is too small it becomes a slide-over.
  const detailPanel = usePanelWidth('programmeDetail', 380, { max: PANEL_MAX_RIGHT, floor: 340 });
  const workbenchRef = useRef<HTMLDivElement>(null);
  const [workbenchWidth, setWorkbenchWidth] = useState(0);
  useEffect(() => {
    const el = workbenchRef.current;
    if (!el) return;
    const update = () => setWorkbenchWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const GAP = 16;
  const drawerMode = workbenchWidth > 0 && workbenchWidth - railPanel.width - detailPanel.width - GAP * 2 < CENTRE_MIN;

  useEffect(() => {
    setProgramme(normalizeTaxAuditProgramme(setupJson.auditProgramme));
  }, [setupJson]);

  const stats = useMemo(() => summarizeTaxAuditProgramme(programme), [programme]);

  const updateItem = (itemId: string, updates: Partial<TaxAuditProgrammeItemState>) => {
    setProgramme((prev) => ({
      ...prev,
      items: {
        ...prev.items,
        [itemId]: {
          ...(prev.items[itemId] || buildDefaultProgrammeItemState()),
          ...updates,
        },
      },
    }));
  };

  const saveProgramme = async () => {
    const savedAt = new Date().toISOString();
    const nextProgramme = {
      ...programme,
      last_updated_at: savedAt,
    };

    await onSave({
      setup_json: buildTaxAuditProgrammeSetupJson({
        currentSetupJson: setup.setup_json,
        programme: nextProgramme,
        updatedAt: savedAt,
      }),
    });
    setProgramme(nextProgramme);
    toast({ title: 'Audit Programme saved', description: 'Checklist responses and working references were saved.' });
  };

  const normalizedSearch = search.trim().toLowerCase();
  const filteredItems = TAX_AUDIT_PROGRAMME_CHECKLIST.filter((item) => {
    const state = programme.items[item.id] || buildDefaultProgrammeItemState();
    if (groupFilter !== 'all' && item.group !== groupFilter) return false;
    if (statusFilter !== 'all' && state.status !== statusFilter) return false;
    if (normalizedSearch) {
      const haystack = `${item.title} ${item.description} ${item.suggestedEvidence} ${item.referenceArea}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) return false;
    }
    return true;
  });

  const groupedItems = TAX_AUDIT_PROGRAMME_GROUPS.map((group) => ({
    group,
    items: filteredItems.filter((item) => item.group === group),
  })).filter((group) => group.items.length > 0);

  // While searching or filtering by status every matching section is listed; otherwise the chosen one.
  const isFiltering = Boolean(normalizedSearch) || statusFilter !== 'all';
  const shownSection = groupFilter !== 'all' ? groupFilter : activeSection;
  const visibleGroups = isFiltering ? groupedItems : groupedItems.filter((group) => group.group === shownSection);

  const selectSection = (group: string) => {
    setActiveSection(group);
    setSelectedItemId('');
    if (groupFilter !== 'all') setGroupFilter(group);
    if (isFiltering) {
      document.querySelector(`[data-programme-section="${group.charAt(0)}"]`)?.scrollIntoView({ block: 'start' });
    }
  };

  const listedItems = visibleGroups.flatMap((group) => group.items);
  const selectedItem = listedItems.find((item) => item.id === selectedItemId) || listedItems[0];
  const selectedState = selectedItem ? programme.items[selectedItem.id] || buildDefaultProgrammeItemState() : undefined;
  const selectedIndexInGroup = selectedItem
    ? TAX_AUDIT_PROGRAMME_CHECKLIST.filter((item) => item.group === selectedItem.group).findIndex((item) => item.id === selectedItem.id) + 1
    : 0;

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!listedItems.length) return;
    const index = listedItems.findIndex((item) => item.id === selectedItem?.id);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = listedItems[Math.min(listedItems.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))];
      setSelectedItemId(next.id);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-programme-row="${next.id}"]`)?.focus());
    } else if (event.key === 'Enter') {
      event.preventDefault();
      setDrawerOpen(true);
      requestAnimationFrame(() =>
        document.getElementById('programme-status-control')?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
      );
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-[11px] h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search checklist item, evidence or reference area"
            aria-label="Search checklist"
            className="h-10 pl-9"
          />
        </div>
        <Select value={groupFilter} onValueChange={setGroupFilter}>
          <SelectTrigger aria-label="Group filter" className="h-10 w-[190px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All groups</SelectItem>
            {TAX_AUDIT_PROGRAMME_GROUPS.map((group) => (
              <SelectItem key={group} value={group}>
                {group}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(value: AuditProgrammeFilterStatus) => setStatusFilter(value)}>
          <SelectTrigger aria-label="Status filter" className="h-10 w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {TAX_AUDIT_PROGRAMME_STATUS_OPTIONS.map((status) => (
              <SelectItem key={status} value={status}>
                {status}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" onClick={saveProgramme} disabled={saving} className="h-10 px-5">
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Programme'}
        </Button>
      </div>

      <div className="grid shrink-0 grid-cols-4 gap-3 xl:grid-cols-7">
        <KpiTile label="Total items" value={stats.total} detail="Checklist master items" bar="#64748B" />
        <KpiTile label="Not started" value={stats.notStarted} detail="Pending start" bar="#94A3B8" />
        <KpiTile label="In progress" value={stats.inProgress} detail="Work started" bar="#3B82F6" />
        <KpiTile label="Completed" value={stats.completed} detail={`${stats.completionPercent}% complete`} bar="#10B981" />
        <KpiTile label="Reviewed" value={stats.reviewed} detail="Review status" bar="#8B5CF6" />
        <KpiTile label="Not applicable" value={stats.notApplicable} detail="Scoped out" bar="#CBD5E1" />
        <KpiTile label="Needs review" value={stats.needsReview} detail="Review response or in progress" bar="#F59E0B" />
      </div>

      <div ref={workbenchRef} className="ta-workbench" data-drawer={drawerMode} style={{ ['--ta-rail' as string]: `${railPanel.width}px`, ['--ta-detail' as string]: `${detailPanel.width}px` }}>
        <div className="relative min-h-0">
        <Panel className="h-full min-h-0 overflow-hidden">
          {!railPanel.collapsed && <p className="px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sections</p>}
          <nav aria-label="Audit Programme sections" className="ta-scroll min-h-0 flex-1 pb-2">
            {TAX_AUDIT_PROGRAMME_GROUPS.map((group) => {
              const items = TAX_AUDIT_PROGRAMME_CHECKLIST.filter((item) => item.group === group);
              const done = items.filter((item) => isDone((programme.items[item.id] || buildDefaultProgrammeItemState()).status)).length;
              return (
                <SectionButton
                  key={group}
                  title={group}
                  done={done}
                  total={items.length}
                  active={group === shownSection}
                  compact={railPanel.collapsed}
                  onClick={() => selectSection(group)}
                />
              );
            })}
          </nav>
        </Panel>
          <PanelResizeHandle
            label="Resize sections list"
            maxAllowed={() => (workbenchRef.current?.clientWidth ?? 0) - (drawerMode ? 0 : detailPanel.width + GAP) - GAP - CENTRE_MIN}
            width={railPanel.width}
            onChange={(value) => railPanel.setWidth(value, false)}
            onCommit={railPanel.setWidth}
            onReset={railPanel.reset}
          />
        </div>

        <Panel className="min-h-0 overflow-hidden">
          {visibleGroups.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">No checklist items match the current filter.</div>
          ) : (
            <div className="ta-scroll min-h-0 flex-1" onKeyDown={onListKeyDown}>
              {visibleGroups.map(({ group, items }) => {
                const letter = group.charAt(0);
                const doneCount = items.filter((item) => isDone((programme.items[item.id] || buildDefaultProgrammeItemState()).status)).length;
                return (
                  <div key={group} data-programme-section={letter}>
                    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-[#EEF2F8] bg-white px-5 py-3">
                      <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground">
                        {letter}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-[17px] font-semibold leading-6">{groupName(group)}</h2>
                        <p className="text-[13px] text-muted-foreground">
                          {items.length} item(s) &middot; {doneCount} completed
                        </p>
                      </div>
                    </div>
                    <div role="listbox" aria-label={`${groupName(group)} checklist items`}>
                      {items.map((checklistItem) => {
                        const state = programme.items[checklistItem.id] || buildDefaultProgrammeItemState();
                        const active = checklistItem.id === selectedItem?.id;
                        return (
                          <button
                            key={checklistItem.id}
                            type="button"
                            role="option"
                            aria-selected={active}
                            aria-current={active ? 'true' : undefined}
                            data-programme-row={checklistItem.id}
                            tabIndex={active ? 0 : -1}
                            className="ta-row"
                            onClick={() => {
                              setSelectedItemId(checklistItem.id);
                              setDrawerOpen(true);
                            }}
                          >
                            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_DOT[state.status] }} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold leading-5 text-foreground">
                                {checklistItem.title}
                                {checklistItem.isRequiredByDefault && (
                                  <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" title="Required">
                                    <span className="sr-only">Required</span>
                                  </span>
                                )}
                              </span>
                              <span className="block truncate text-[13px] text-muted-foreground" title={checklistItem.description}>
                                {checklistItem.description}
                              </span>
                            </span>
                            <span className="ta-chip" data-tone={STATUS_TONE[state.status]}>
                              {state.status}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <div className="ta-detail-wrap relative min-h-0">
        <Panel className="ta-detail h-full min-h-0 overflow-hidden" data-open={drawerOpen} aria-label="Checklist item details">
          {detailPanel.collapsed && !drawerMode ? (
            <CollapsedStrip label="item details" onExpand={detailPanel.reset} />
          ) : selectedItem && selectedState ? (
            <>
              <div className="shrink-0 border-b border-[#EEF2F8] bg-gradient-to-b from-[#F3F7FD] to-white px-5 pb-4 pt-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-primary" title={groupName(selectedItem.group)}>
                    {selectedItem.group.charAt(0)} &middot; Item {selectedIndexInGroup}
                    {itemNeedsReview(selectedState) && <span className="text-[#B45309]"> &middot; Needs review</span>}
                  </p>
                  <button type="button" aria-label="Close details" className="ta-drawer-close h-7 w-7 items-center justify-center rounded-lg hover:bg-muted" onClick={() => setDrawerOpen(false)}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <h3 className="mt-1 text-[19px] font-bold leading-6 text-foreground">{selectedItem.title}</h3>
                <p className="mt-1 text-[14px] leading-5 text-muted-foreground">{selectedItem.description}</p>
              </div>
              <div className="ta-scroll min-h-0 flex-1 space-y-4 px-5 py-4">
                <div className="space-y-1.5">
                  <Label id="programme-status-label">Status</Label>
                  <div id="programme-status-control" role="radiogroup" aria-labelledby="programme-status-label" className="flex rounded-xl bg-[#EEF2F8] p-0.5">
                    {TAX_AUDIT_PROGRAMME_STATUS_OPTIONS.map((status) => {
                      const checked = selectedState.status === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          aria-label={status}
                          title={status}
                          onClick={() => updateItem(selectedItem.id, { status })}
                          className={cn(
                            'h-8 flex-auto whitespace-nowrap rounded-[10px] px-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground',
                            checked && 'bg-primary font-semibold text-primary-foreground shadow-sm hover:text-primary-foreground'
                          )}
                        >
                          {STATUS_SHORT[status] || status}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Response</Label>
                  <Select value={selectedState.response} onValueChange={(value: TaxAuditProgrammeResponse) => updateItem(selectedItem.id, { response: value })}>
                    <SelectTrigger aria-label="Response">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TAX_AUDIT_PROGRAMME_RESPONSE_OPTIONS.map((response) => (
                        <SelectItem key={response} value={response}>
                          {response}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="programme-assigned">Assigned to</Label>
                  <Input id="programme-assigned" placeholder="Assign..." value={selectedState.assigned_to} onChange={(event) => updateItem(selectedItem.id, { assigned_to: event.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="programme-due">Due date</Label>
                  <Input id="programme-due" type="date" value={selectedState.due_date} onChange={(event) => updateItem(selectedItem.id, { due_date: event.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="programme-ref">Working Reference</Label>
                  <Input id="programme-ref" value={selectedState.working_reference} onChange={(event) => updateItem(selectedItem.id, { working_reference: event.target.value })} placeholder="Working paper reference" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="programme-remarks">Remarks</Label>
                  <Textarea id="programme-remarks" value={selectedState.remarks} onChange={(event) => updateItem(selectedItem.id, { remarks: event.target.value })} rows={4} className="min-h-[96px]" placeholder="Checklist remarks or review note" />
                </div>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-xl border border-[#BFD4F2] bg-[#EAF1FB] px-3 py-2.5 text-left text-[13px] font-semibold text-[#164585] hover:bg-[#DCE8F8]"
                  title={`Suggested Evidence: ${selectedItem.suggestedEvidence}. Open Area: ${selectedItem.referenceArea}`}
                  onClick={() => onNavigate(selectedItem.linkedTab, selectedItem.linkedClauseKey)}
                >
                  <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">
                    {selectedItem.suggestedEvidence} &middot; {selectedItem.referenceArea}
                  </span>
                  <span className="shrink-0">Open</span>
                </button>
                <label className="flex items-center gap-2 text-sm font-medium" title={selectedState.reviewed_at ? `Review Status: reviewed on ${formatDisplayDate(selectedState.reviewed_at)}` : 'Review Status'}>
                  <Checkbox
                    aria-label="Review Status"
                    checked={Boolean(selectedState.reviewed_at)}
                    onCheckedChange={(checked) =>
                      updateItem(selectedItem.id, {
                        status: checked === true ? 'Reviewed' : selectedState.status === 'Reviewed' ? 'Completed' : selectedState.status,
                        reviewed_by: checked === true ? selectedState.reviewed_by || 'Reviewed' : '',
                        reviewed_at: checked === true ? new Date().toISOString() : '',
                      })
                    }
                  />
                  Mark as reviewed
                  {selectedState.reviewed_at && <span className="text-xs font-normal text-muted-foreground">reviewed on {formatDisplayDate(selectedState.reviewed_at)}</span>}
                </label>
              </div>
            </>
          ) : (
            <div className="p-6 text-sm text-muted-foreground">Select a checklist item to see its details.</div>
          )}
        </Panel>
          <PanelResizeHandle
            edge="left"
            max={PANEL_MAX_RIGHT}
            maxAllowed={() => (workbenchRef.current?.clientWidth ?? 0) - railPanel.width - GAP * 2 - CENTRE_MIN}
            label="Resize item details"
            width={detailPanel.width}
            onChange={(value) => detailPanel.setWidth(value, false)}
            onCommit={detailPanel.setWidth}
            onReset={detailPanel.reset}
          />
        </div>
      </div>
    </div>
  );
}
