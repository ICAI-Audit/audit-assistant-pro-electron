import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ClipboardCheck, Link2, Save, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
import { Chip, IconTile, Panel, PanelHeader } from '@/components/vera/layout';
import { SectionButton } from './SectionButton';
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

function ProgrammeMetricCard({
  label,
  value,
  detail,
  note,
  tone = 'default',
  dot = true,
}: {
  label: string;
  value: number;
  detail: string;
  note?: string;
  tone?: 'default' | 'warning' | 'success' | 'info';
  dot?: boolean;
}) {
  return (
    <div
      title={detail}
      className={cn(
        'flex h-[52px] min-w-0 flex-col justify-center rounded-[10px] border bg-card px-3 shadow-sm',
        tone === 'warning' && 'border-warning/40 bg-warning-soft/40',
        tone === 'success' && 'border-success/40 bg-success-soft/40',
        tone === 'info' && 'border-info/40 bg-info-soft/40'
      )}
    >
      <p className="flex items-center gap-1.5 break-words text-xs font-medium text-muted-foreground">
        {dot && (
          <span
            aria-hidden="true"
            className={cn(
              'h-2 w-2 shrink-0 rounded-full bg-muted-foreground/40',
              tone === 'warning' && 'bg-warning',
              tone === 'success' && 'bg-success',
              tone === 'info' && 'bg-info'
            )}
          />
        )}
        <span className="break-words">{label}</span>
      </p>
      <p className="flex items-baseline gap-2">
        <span className={cn('text-lg font-bold leading-6 tabular-nums', value === 0 && 'text-muted-foreground')}>{value}</span>
        {note && <span className="break-words text-xs text-muted-foreground">{note}</span>}
      </p>
    </div>
  );
}

const programmeColumns =
  'grid grid-cols-[28px_minmax(200px,1fr)_124px_136px_96px_138px_36px_32px] items-center gap-2 px-3 min-[1800px]:grid-cols-[32px_minmax(240px,1fr)_150px_170px_150px_150px_44px_36px] min-[1800px]:gap-3 min-[1800px]:px-4';

const isDone = (status: TaxAuditProgrammeStatus) => status === 'Completed' || status === 'Reviewed' || status === 'Not applicable';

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
  // Presentation only: which section the right-hand table shows, and which rows are opened.
  const [activeSection, setActiveSection] = useState<string>(TAX_AUDIT_PROGRAMME_GROUPS[0]);
  const [expandedItems, setExpandedItems] = useState<Set<string>>(() => new Set());
  const toggleExpanded = (itemId: string) =>
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });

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
    if (groupFilter !== 'all') setGroupFilter(group);
    if (isFiltering) {
      document.querySelector(`[data-programme-section="${group.charAt(0)}"]`)?.scrollIntoView({ block: 'start' });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid shrink-0 grid-cols-4 gap-3 xl:grid-cols-7">
        <ProgrammeMetricCard label="Total items" value={stats.total} detail="Checklist master items" dot={false} />
        <ProgrammeMetricCard label="Not started" value={stats.notStarted} detail="Pending start" tone={stats.notStarted > 0 ? 'warning' : 'success'} />
        <ProgrammeMetricCard label="In progress" value={stats.inProgress} detail="Work started" tone={stats.inProgress > 0 ? 'info' : 'default'} />
        <ProgrammeMetricCard label="Completed" value={stats.completed} detail={`${stats.completionPercent}% complete`} note={`${stats.completionPercent}% complete`} tone={stats.completed > 0 ? 'success' : 'default'} />
        <ProgrammeMetricCard label="Reviewed" value={stats.reviewed} detail="Review status" tone={stats.reviewed > 0 ? 'success' : 'default'} />
        <ProgrammeMetricCard label="Not applicable" value={stats.notApplicable} detail="Scoped out" />
        <ProgrammeMetricCard label="Needs Review" value={stats.needsReview} detail="Review response or in progress" tone={stats.needsReview > 0 ? 'warning' : 'success'} />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[190px_minmax(0,1fr)] gap-3 min-[1440px]:grid-cols-[232px_minmax(0,1fr)] min-[1800px]:grid-cols-[260px_minmax(0,1fr)]">
        <Panel className="min-h-0">
          <PanelHeader icon={ClipboardCheck} tone="primary" title="Sections" className="py-2.5" />
          <nav aria-label="Audit Programme sections" className="min-h-0 flex-1 space-y-1 overflow-y-auto scrollbar-thin p-2">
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
                  onClick={() => selectSection(group)}
                />
              );
            })}
          </nav>
        </Panel>

        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search checklist item, evidence or reference area"
                className="h-9 pl-8"
              />
            </div>
            <Select value={groupFilter} onValueChange={setGroupFilter}>
              <SelectTrigger className="h-9 w-[200px]">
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
              <SelectTrigger className="h-9 w-[150px]">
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
            <Button type="button" size="sm" onClick={saveProgramme} disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Programme'}
            </Button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-auto scrollbar-thin">
            {visibleGroups.length === 0 ? (
              <Panel className="p-6 text-center text-sm text-muted-foreground">No checklist items match the current filter.</Panel>
            ) : (
              visibleGroups.map(({ group, items }) => (
                <Collapsible key={group} defaultOpen>
                  <Panel data-programme-section={group.charAt(0)} className="min-w-[860px]">
                    <CollapsibleTrigger asChild>
                      <button type="button" className="flex w-full items-center gap-3 border-b px-4 py-2 text-left">
                        <IconTile icon={ClipboardCheck} tone="primary" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-semibold">{group}</span>
                          <span className="block text-xs text-muted-foreground">{items.length} checklist item(s)</span>
                        </span>
                        <Chip>
                          {items.filter((item) => isDone((programme.items[item.id] || buildDefaultProgrammeItemState()).status)).length} of {items.length} done
                        </Chip>
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className={cn(programmeColumns, 'border-b bg-muted/60 py-2 text-xs font-semibold text-muted-foreground')}>
                        <span>#</span>
                        <span>Checklist item</span>
                        <span>Status</span>
                        <span>Response</span>
                        <span>Assigned to</span>
                        <span>Due date</span>
                        <span title="Review Status">Rev.</span>
                        <span className="sr-only">Details</span>
                      </div>
                      <div className="divide-y">
                        {items.map((checklistItem, index) => {
                          const state = programme.items[checklistItem.id] || buildDefaultProgrammeItemState();
                          const expanded = expandedItems.has(checklistItem.id);
                          const hasNotes = Boolean(state.working_reference || state.remarks);
                          return (
                            <div key={checklistItem.id} className={cn(expanded && 'bg-primary/[0.03]')}>
                              <div className={cn(programmeColumns, 'py-2')}>
                                <span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold leading-5">
                                    {checklistItem.title}
                                    {checklistItem.isRequiredByDefault && (
                                      <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" title="Required">
                                        <span className="sr-only">Required</span>
                                      </span>
                                    )}
                                  </p>
                                  <p className="break-words text-[13px] text-muted-foreground" title={checklistItem.description}>{checklistItem.description}</p>
                                  <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                                    <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="min-w-0 break-words" title={`Suggested Evidence: ${checklistItem.suggestedEvidence}`}>{checklistItem.suggestedEvidence}</span>
                                    <span aria-hidden="true">·</span>
                                    <button
                                      type="button"
                                      className="max-w-[60%] shrink-0 break-words font-semibold text-info-ink hover:underline"
                                      title={`Open Area: ${checklistItem.referenceArea}`}
                                      onClick={() => onNavigate(checklistItem.linkedTab, checklistItem.linkedClauseKey)}
                                    >
                                      {checklistItem.referenceArea} ↗
                                    </button>
                                  </p>
                                </div>
                                <Select value={state.status} onValueChange={(value: TaxAuditProgrammeStatus) => updateItem(checklistItem.id, { status: value })}>
                                  <SelectTrigger aria-label="Status" className="min-w-0 px-2">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {TAX_AUDIT_PROGRAMME_STATUS_OPTIONS.map((status) => (
                                      <SelectItem key={status} value={status}>
                                        {status}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <Select value={state.response} onValueChange={(value: TaxAuditProgrammeResponse) => updateItem(checklistItem.id, { response: value })}>
                                  <SelectTrigger aria-label="Response" className="min-w-0 px-2">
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
                                <Input aria-label="Assigned to" placeholder="Assign..." className="min-w-0 px-2" value={state.assigned_to} onChange={(event) => updateItem(checklistItem.id, { assigned_to: event.target.value })} />
                                <Input aria-label="Due date" type="date" className="min-w-0 px-2" value={state.due_date} onChange={(event) => updateItem(checklistItem.id, { due_date: event.target.value })} />
                                <label
                                  className="flex flex-col items-center gap-0.5"
                                  title={state.reviewed_at ? `Review Status: reviewed on ${formatDisplayDate(state.reviewed_at)}` : 'Review Status'}
                                >
                                  <Checkbox
                                    aria-label="Review Status"
                                    checked={Boolean(state.reviewed_at)}
                                    onCheckedChange={(checked) =>
                                      updateItem(checklistItem.id, {
                                        status: checked === true ? 'Reviewed' : state.status === 'Reviewed' ? 'Completed' : state.status,
                                        reviewed_by: checked === true ? state.reviewed_by || 'Reviewed' : '',
                                        reviewed_at: checked === true ? new Date().toISOString() : '',
                                      })
                                    }
                                  />
                                </label>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  data-programme-expand={checklistItem.id}
                                  aria-expanded={expanded}
                                  aria-label={`Working Reference and Remarks${hasNotes ? ' (filled)' : ''}`}
                                  title={`Working Reference and Remarks${hasNotes ? ' (filled)' : ''}`}
                                  className={cn('h-8 w-8', hasNotes && 'bg-primary/10 text-primary')}
                                  onClick={() => toggleExpanded(checklistItem.id)}
                                >
                                  <ChevronDown className={cn('h-4 w-4 transition-transform', expanded && 'rotate-180')} />
                                </Button>
                              </div>
                              {expanded && (
                                <div className="grid gap-3 border-t border-dashed py-2 pl-[52px] pr-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)]">
                                  <div className="space-y-1">
                                    <Label>Working Reference</Label>
                                    <Input
                                      value={state.working_reference}
                                      onChange={(event) => updateItem(checklistItem.id, { working_reference: event.target.value })}
                                      placeholder="Working paper reference"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label>Remarks</Label>
                                    <Textarea
                                      value={state.remarks}
                                      onChange={(event) => updateItem(checklistItem.id, { remarks: event.target.value })}
                                      rows={1}
                                      className="min-h-[36px]"
                                      placeholder="Checklist remarks or review note"
                                    />
                                  </div>
                                  {state.reviewed_at && (
                                    <p className="text-xs text-muted-foreground lg:col-span-2">
                                      reviewed on {formatDisplayDate(state.reviewed_at)}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </CollapsibleContent>
                  </Panel>
                </Collapsible>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
