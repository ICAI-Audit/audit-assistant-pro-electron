import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { bringIntoView, clauseToOpen, paramFromLocation, remarkTarget, searchFromLocation } from '@/components/global-search/landing';
import type { ElementType, ReactNode } from 'react';
import ExcelJS from 'exceljs';
import { AlignmentType, Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  FileCheck,
  FileSpreadsheet,
  Filter,
  Lock,
  Paperclip,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  Building2,
  Calculator,
  CalendarDays,
  FileText,
  Info,
  Save,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Callout, Chip, IconTile, PageHeader, Panel, PanelBody, PanelHeader, VeraPage,
  fillContent, segmentedList, segmentedTrigger,
} from '@/components/vera/layout';
import { SectionButton } from '@/components/tax-audit/SectionButton';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { CollapsedStrip, PanelResizeHandle, CENTRE_MIN, PANEL_MAX_RIGHT, defaultLeftWidth, usePanelWidth } from '@/components/tax-audit/PanelResize';
import { AuditProgrammePanel } from '@/components/tax-audit/AuditProgrammePanel';
import '@/components/tax-audit/taxAuditTheme.css';
import '@/components/tax-audit/taxAuditRound2.css';
import { ProfessionalResponsibilityPanel } from '@/components/tax-audit/ProfessionalResponsibilityPanel';
import { StructuredClauseFields } from '@/components/tax-audit/StructuredClauseFields';
import { SourceLinkChip } from '@/components/tax-audit/SourceLinkChip';
import { Form3CA } from '@/components/appointment/Form3CA';
import { Form3CB } from '@/components/appointment/Form3CB';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { useTaxAudit } from '@/hooks/useTaxAudit';
import { useEvidenceFiles } from '@/hooks/useEvidenceFiles';
import { FORM_3CD_CLAUSES, FORM_3CD_GROUPS } from '@/data/taxAudit3CDClauses';
import { TaxAuditProgrammeLinkedTab } from '@/data/taxAuditProgrammeChecklist';
import { TAX_AUDIT_3CD_FIELD_SCHEMA_BY_CLAUSE, TaxAuditStructuredTable } from '@/data/taxAudit3CDFieldSchemas';
import { calculateApplicability, TaxAuditApplicabilityResult } from '@/lib/taxAuditApplicability';
import {
  TaxAuditAcceptanceCheck,
  TaxAuditAcceptanceChecklist,
  TaxAuditAcceptanceChecklistItem,
  TaxAuditAcceptanceStatus,
  TaxAuditChecklistResponse,
  TaxAuditClauseResponse,
  TaxAuditComplianceTracker,
  TaxAuditComplianceWorkflowStatus,
  TaxAuditPrefillStatus,
  TaxAuditReviewStatus,
  TaxAuditSetup,
  TaxAuditSourceLink,
  TaxAuditSummary,
} from '@/types/taxAudit';
import type { TaxAuditReportObservation } from '@/types/taxAuditReportObservation';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import {
  calculateSpecifiedDateFromReturnDueDate,
  calculateUdinUpdateDueDate,
  normalizeTaxAuditComplianceTracker,
  summarizeTaxAuditComplianceTracker,
} from '@/lib/taxAuditComplianceTracker';
import {
  buildTaxAuditReviewSummaryCounts,
  buildTaxAuditReviewSummaryRows,
  TaxAuditReviewDataStatus,
} from '@/lib/taxAuditReviewSummary';
import {
  buildTaxAuditReportReadiness,
  TaxAuditReadinessAttentionItem,
  TaxAuditReadinessCheckStatus,
  TaxAuditReadinessSeverity,
} from '@/lib/taxAuditReportReadiness';
import { buildTaxAuditReportPack, renderTaxAuditReportPackMarkdown } from '@/lib/taxAuditReportPack';
import {
  buildTaxAuditForm3CDExport,
  formatTaxAuditForm3CDClauseDetails,
  renderTaxAuditForm3CDHtml,
  TaxAuditForm3CDExport,
} from '@/lib/taxAuditForm3CDExport';
import { statusNameHint } from '@/lib/taxAuditStatusHint';
import { getTaxAuditStatutoryVersionWarning, TAX_AUDIT_STATUTORY_SCOPE_LABEL } from '@/lib/taxAuditStatutoryVersion';
import { resolveTaxAuditReportFormState } from '@/lib/taxAuditReportFormSelection';
import { TaxAuditFormChooser } from '@/components/tax-audit/form26/TaxAuditFormChooser';
import { formatDisplayDate } from '@/utils/displayDate.js';

const parseJson = <T,>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const statusLabel: Record<TaxAuditPrefillStatus, string> = {
  not_attempted: 'Open',
  auto_filled: 'Auto-filled',
  partially_filled: 'Partial',
  needs_input: 'Needs input',
  source_conflict: 'Conflict',
  outdated_source: 'Outdated',
  manual_override: 'Manual',
};

const reviewLabel: Record<TaxAuditReviewStatus, string> = {
  draft: 'Draft',
  prepared: 'Prepared',
  reviewed: 'Reviewed',
  approved: 'Approved',
  locked: 'Locked',
};

const badgeClass = (status: TaxAuditPrefillStatus) =>
  cn(
    'text-[11px]',
    status === 'auto_filled' && 'border-emerald-300 bg-emerald-50 text-emerald-700',
    status === 'partially_filled' && 'border-amber-300 bg-amber-50 text-amber-700',
    status === 'needs_input' && 'border-slate-300 bg-slate-50 text-slate-700',
    status === 'source_conflict' && 'border-red-300 bg-red-50 text-red-700',
    status === 'outdated_source' && 'border-orange-300 bg-orange-50 text-orange-700',
    status === 'manual_override' && 'border-blue-300 bg-blue-50 text-blue-700'
  );

const compactStatusClass = (clause?: TaxAuditClauseResponse) => {
  if (!clause) return 'bg-slate-300';
  if (clause.prefill_status === 'source_conflict' || clause.validation_status === 'error') return 'bg-red-500';
  if (needsAttention(clause)) return 'bg-amber-500';
  if (clause.prefill_status === 'auto_filled') return 'bg-emerald-500';
  if (clause.prefill_status === 'manual_override') return 'bg-blue-500';
  return 'bg-slate-400';
};

const compactStatusLabel = (clause?: TaxAuditClauseResponse) => {
  if (!clause) return 'Open';
  if (clause.prefill_status === 'source_conflict' || clause.validation_status === 'error') return 'Conflict';
  if (needsAttention(clause)) return 'Needs input';
  return statusLabel[clause.prefill_status];
};

const toBool = (value: unknown) => value === true || value === 1 || value === '1';

const numberValue = (value: unknown) => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
};

type ClauseFilter = 'all' | 'attention' | 'evidence_needed' | 'evidence' | 'qualified' | 'reviewed';
type ReviewSummaryFilter =
  | 'all'
  | 'not_started'
  | 'needs_attention'
  | 'in_progress'
  | 'prepared'
  | 'reviewed'
  | 'approved'
  | 'has_evidence'
  | 'has_remarks'
  | 'has_qualification';

const taxTab = 'ta-tab';

/** Presentation only: the tab track scrolls sideways when it cannot fit, with a fade at the edges that have more. */
function TabScroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  return (
    <div className="ta-tabscroll" data-left={edges.left} data-right={edges.right}>
      <div ref={ref} className="ta-tabscroll-inner">
        {children}
      </div>
    </div>
  );
}

const TAX_AUDIT_BETA_LABEL = 'Tax Audit Beta v0.1 RC1';
const TAX_AUDIT_PHASE_LABEL = 'Phase 1: Structured Tax Audit Workflow';
const TAX_AUDIT_KNOWN_LIMITATIONS = [
  'Statutory Form 3CD exports are draft outputs and require professional review before signing or portal upload.',
  'Portal filing is not part of this beta.',
  'Income Tax portal schema upload is not part of this beta.',
  'GST, TDS and purchase register imports are not part of this beta.',
  'Structured clause capture is manual and requires professional review.',
  'The Working Paper Report Pack is an internal working paper summary, not a signed report.',
];

type SetupClient = {
  pan?: string | null;
  address?: string | null;
  state?: string | null;
  pin?: string | null;
};

const includesText = (source: string | null | undefined, value: string | null | undefined) => {
  if (!source || !value) return false;
  return source.toLowerCase().includes(value.toLowerCase());
};

const buildSetupClientAddress = (client: SetupClient | null) => {
  if (!client) return '';
  const address = client.address?.trim() || '';
  const state = client.state?.trim() || '';
  const pin = client.pin?.trim() || '';

  return [
    address,
    state && !includesText(address, state) ? state : '',
    pin && !includesText(address, pin) ? `PIN - ${pin}` : '',
  ].filter(Boolean).join(', ');
};

const ACCEPTANCE_CHECKLIST_VERSION = 1 as const;

const acceptanceStatusLabel: Record<TaxAuditAcceptanceStatus, string> = {
  not_started: 'Acceptance pending',
  in_progress: 'In progress',
  completed: 'Completed',
  issue_noted: 'Issues noted',
  not_accepted: 'Not accepted',
};

const acceptanceStatusBadgeVariant: Record<TaxAuditAcceptanceStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  not_started: 'secondary',
  in_progress: 'outline',
  completed: 'default',
  issue_noted: 'outline',
  not_accepted: 'destructive',
};

const responseLabel: Record<Exclude<TaxAuditChecklistResponse, ''>, string> = {
  yes: 'Yes',
  no: 'No',
  na: 'NA',
};

const applicabilityBadgeVariant: Record<TaxAuditApplicabilityResult, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  Applicable: 'default',
  'Not applicable': 'secondary',
  'Review required': 'outline',
  'Not assessed': 'outline',
};


const TAX_AUDIT_ACCEPTANCE_SECTIONS: TaxAuditAcceptanceChecklist['sections'] = [
  {
    id: 'auditor_eligibility_288_2',
    title: 'A. Auditor eligibility under section 288(2)',
    items: [
      { id: 'valid_cop', label: 'Whether the signing auditor is a Chartered Accountant holding valid COP.', response: '', remarks: '' },
      { id: 'eligible_accountant_288_2', label: 'Whether the auditor is eligible to act as accountant under section 288(2).', response: '', remarks: '' },
      { id: 'relationship_disqualification', label: 'Whether the auditor is disqualified due to relationship with assessee.', response: '', remarks: '' },
      { id: 'officer_or_employee', label: 'Whether the auditor is an officer or employee of the assessee.', response: '', remarks: '' },
      { id: 'prohibited_interest', label: 'Whether the auditor or relative or partner has prohibited security, interest, indebtedness, guarantee, or business relationship.', response: '', remarks: '' },
      { id: 'fraud_conviction', label: 'Whether the auditor has been convicted by a court for an offence involving fraud and 10 years have not elapsed.', response: '', remarks: '' },
    ],
  },
  {
    id: 'company_audit_eligibility',
    title: 'B. Company audit eligibility where assessee is a company',
    items: [
      { id: 'companies_act_141_3', label: 'Whether the tax auditor is eligible under section 141(3) of the Companies Act, 2013, wherever applicable.', response: '', remarks: '' },
    ],
  },
  {
    id: 'books_internal_audit_restrictions',
    title: 'C. Books and internal audit restrictions',
    items: [
      { id: 'maintains_books', label: 'Whether the auditor or firm is responsible for writing or maintaining books of account of the assessee.', response: '', remarks: '' },
      { id: 'internal_auditor', label: 'Whether the auditor or firm is acting as internal auditor of the assessee.', response: '', remarks: '' },
    ],
  },
  {
    id: 'tax_audit_assignment_limit',
    title: 'D. Tax audit assignment limit',
    items: [
      { id: 'within_prescribed_limit', label: 'Whether the signing member is within the prescribed tax audit limit.', response: '', remarks: '' },
      { id: 'current_count', label: 'Capture current count.', response: '', remarks: '' },
      { id: 'proposed_count', label: 'Capture proposed count after accepting this engagement.', response: '', remarks: '' },
      { id: 'limit_conclusion', label: 'Record whether the audit falls within or outside the limit.', response: '', remarks: '' },
    ],
  },
  {
    id: 'previous_auditor_communication',
    title: 'E. Previous auditor communication',
    items: [
      { id: 'previous_tax_auditor_exists', label: 'Whether previous year tax auditor exists.', response: '', remarks: '' },
      { id: 'previous_auditor_name', label: 'Name of previous auditor.', response: '', remarks: '' },
      { id: 'communication_required', label: 'Whether communication with previous auditor is required.', response: '', remarks: '' },
      { id: 'communication_sent', label: 'Whether communication has been sent.', response: '', remarks: '' },
      { id: 'communication_date', label: 'Date of communication.', response: '', remarks: '' },
      { id: 'non_acceptance_reason_reported', label: 'Whether any professional reason for non-acceptance was reported.', response: '', remarks: '' },
    ],
  },
  {
    id: 'appointment_formalities',
    title: 'F. Appointment and engagement formalities',
    items: [
      { id: 'appointment_letter_obtained', label: 'Whether appointment letter is obtained.', response: '', remarks: '' },
      { id: 'engagement_letter_issued', label: 'Whether engagement letter is issued.', response: '', remarks: '' },
      { id: 'acceptance_letter_issued', label: 'Whether acceptance letter is issued.', response: '', remarks: '' },
      { id: 'tax_audit_register_updated', label: 'Whether tax audit register is updated.', response: '', remarks: '' },
    ],
  },
];

const buildDefaultAcceptanceChecklist = (): TaxAuditAcceptanceChecklist => ({
  version: ACCEPTANCE_CHECKLIST_VERSION,
  sections: TAX_AUDIT_ACCEPTANCE_SECTIONS.map((section) => ({
    ...section,
    items: section.items.map((item) => ({ ...item })),
  })),
});

const normalizeAcceptanceChecklist = (value: string | null | undefined): TaxAuditAcceptanceChecklist => {
  const fallback = buildDefaultAcceptanceChecklist();
  const parsed = parseJson<Partial<TaxAuditAcceptanceChecklist>>(value, fallback);
  const savedSections = Array.isArray(parsed.sections) ? parsed.sections : [];

  return {
    version: ACCEPTANCE_CHECKLIST_VERSION,
    sections: fallback.sections.map((section) => {
      const savedSection = savedSections.find((item) => item.id === section.id);
      const savedItems = Array.isArray(savedSection?.items) ? savedSection.items : [];
      return {
        ...section,
        items: section.items.map((item) => {
          const savedItem = savedItems.find((candidate) => candidate.id === item.id);
          return {
            ...item,
            response: savedItem?.response === 'yes' || savedItem?.response === 'no' || savedItem?.response === 'na' ? savedItem.response : '',
            remarks: typeof savedItem?.remarks === 'string' ? savedItem.remarks : '',
          };
        }),
      };
    }),
  };
};

const allChecklistItemsReviewed = (checklist: TaxAuditAcceptanceChecklist) =>
  checklist.sections.every((section) => section.items.every((item) => item.response === 'yes' || item.response === 'no' || item.response === 'na'));

const decodeHtmlEntities = (value: string) => {
  if (typeof document === 'undefined') return value;
  const textarea = document.createElement('textarea');
  textarea.innerHTML = value;
  return textarea.value;
};

const richTextHtmlToPlainText = (value: string | null | undefined) => {
  if (!value) return '';
  const withLineBreaks = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(withLineBreaks)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
};

const buildReportClauseObservations = (clauses: TaxAuditClauseResponse[]): TaxAuditReportObservation[] => {
  const clauseOrder = new Map(FORM_3CD_CLAUSES.map((definition, index) => [definition.key, index]));

  return clauses
    .filter((clause) => toBool(clause.qualification_required))
    .map((clause) => ({
      clause,
      text: richTextHtmlToPlainText(clause.qualification_text_html),
      order: clauseOrder.get(clause.clause_key) ?? Number.MAX_SAFE_INTEGER,
    }))
    .filter((item) => item.text)
    .sort((a, b) => a.order - b.order || a.clause.clause_no.localeCompare(b.clause.clause_no, undefined, { numeric: true }))
    .map(({ clause, text }) => ({
      id: clause.id,
      clauseKey: clause.clause_key,
      clauseNo: clause.clause_no,
      clauseTitle: clause.clause_title,
      text,
    }));
};

const needsAttention = (clause?: TaxAuditClauseResponse) =>
  Boolean(
    clause &&
      (clause.prefill_status === 'needs_input' ||
        clause.prefill_status === 'source_conflict' ||
        clause.validation_status === 'warning' ||
        clause.validation_status === 'error' ||
        toBool(clause.qualification_required))
  );

const getStructuredRows = (clause: TaxAuditClauseResponse | undefined, tableKey: string) => {
  if (!clause) return [];
  const responseJson = parseJson<Record<string, unknown>>(clause.response_json, {});
  const structured =
    responseJson.structured && typeof responseJson.structured === 'object' && !Array.isArray(responseJson.structured)
      ? (responseJson.structured as Record<string, unknown>)
      : {};
  return Array.isArray(structured[tableKey]) ? structured[tableKey] : [];
};

const getStructuredTableWarnings = (clause: TaxAuditClauseResponse | undefined, table: TaxAuditStructuredTable) => {
  if (!clause) return [];
  const messages = parseJson<string[]>(clause.validation_messages_json, []);
  const markers = [table.shortLabel, table.label].filter(Boolean) as string[];
  return markers.length > 0
    ? messages.filter((message) => markers.some((marker) => message.includes(marker)))
    : [];
};

const getDefaultStructuredTableKey = (clauseKey: string) => {
  const fieldSchema = TAX_AUDIT_3CD_FIELD_SCHEMA_BY_CLAUSE.get(clauseKey);
  return fieldSchema?.tables?.[0]?.key || '';
};

const hasRichTextContent = (value: string | null | undefined) => {
  if (!value) return false;
  return value.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;
};

function MetricCard({
  label,
  value,
  detail,
  tone = 'default',
  onClick,
  footer,
}: {
  label: string;
  value: string | number;
  detail?: string;
  footer?: ReactNode;
  icon?: ElementType;
  tone?: 'default' | 'warning' | 'success' | 'info';
  onClick?: () => void;
}) {
  // Numbers and percentages are large; a text value (a status) is smaller and amber when it needs attention.
  const numeric = typeof value === 'number' || /^[\d.,]+%?$/.test(String(value));
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      title={detail ? `${label}: ${value} - ${detail}` : undefined}
      className={cn(
        'ta-metric flex min-w-0 flex-col rounded-[12px] bg-card px-3 py-1.5 text-left transition-colors',
        onClick && 'hover:bg-[#F7F9FC]'
      )}
    >
      <span className="w-full truncate text-[11px] font-semibold uppercase leading-4 tracking-[0.02em] text-muted-foreground">{label}</span>
      <span
        className={cn(
          'block w-full truncate font-bold tabular-nums',
          numeric ? 'ta-kpi-num' : 'ta-kpi-text',
          !numeric && tone === 'warning' && 'text-[#92400E]',
          !numeric && tone === 'success' && 'text-[#166534]',
          !numeric && tone !== 'warning' && tone !== 'success' && 'text-foreground'
        )}
      >
        {value}
      </span>
      {detail && <span className="block w-full truncate text-xs text-muted-foreground">{detail}</span>}
      {footer}
    </button>
  );
}

function ComplianceStatusSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TaxAuditComplianceWorkflowStatus;
  onChange: (value: TaxAuditComplianceWorkflowStatus) => void;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(nextValue: TaxAuditComplianceWorkflowStatus) => onChange(nextValue)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="pending">Pending</SelectItem>
          <SelectItem value="completed">Completed</SelectItem>
          <SelectItem value="not_applicable">Not applicable</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function ComplianceTrackerCard({
  tracker,
  saving,
  onChange,
  onSave,
}: {
  tracker: TaxAuditComplianceTracker;
  saving: boolean;
  onChange: (updates: Partial<TaxAuditComplianceTracker>) => void;
  onSave: () => Promise<void>;
}) {
  const summary = summarizeTaxAuditComplianceTracker(tracker);

  const updateReturnDueDate = (dueDate: string) => {
    const previousAutoSpecifiedDate = calculateSpecifiedDateFromReturnDueDate(tracker.due_date_for_return);
    const nextAutoSpecifiedDate = calculateSpecifiedDateFromReturnDueDate(dueDate);
    const shouldApplyAutoSpecifiedDate =
      !tracker.specified_date_for_tax_audit_report ||
      tracker.specified_date_for_tax_audit_report === previousAutoSpecifiedDate;

    onChange({
      due_date_for_return: dueDate,
      specified_date_for_tax_audit_report: shouldApplyAutoSpecifiedDate
        ? nextAutoSpecifiedDate
        : tracker.specified_date_for_tax_audit_report,
    });
  };

  const updateUdinGeneratedDate = (generatedDate: string) => {
    onChange({
      udin_generated_date: generatedDate,
      udin_update_due_date: generatedDate ? calculateUdinUpdateDueDate(generatedDate) : '',
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="ta-actionrow">
        <p className="ta-actionrow-text" title="Manual tracker for post-applicability compliance steps. Dates are editable for statutory extensions or engagement-specific facts.">
          <strong>Specified Date, Filing and UDIN Tracker</strong> &middot; Manual tracker for post-applicability compliance steps. Dates are editable for statutory extensions or engagement-specific facts.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="ta-chip" data-tone={summary.completed ? 'done' : 'warn'}>{summary.badge}</span>
          <Button size="sm" onClick={onSave} disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Tracker'}
          </Button>
        </div>
      </div>

      {summary.warnings.length > 0 && (
        <Callout tone="warning" className="shrink-0 py-2">
          {summary.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </Callout>
      )}

      <div className="grid content-start gap-3 lg:grid-cols-3">
        <Panel className="lg:min-h-0">
          <PanelHeader
            icon={CalendarDays}
            tone="info"
            title="Specified Date"
            className="py-2.5"
            actions={<Chip tone={summary.specifiedDatePending ? 'neutral' : 'success'}>{summary.specifiedDatePending ? 'Pending' : 'Captured'}</Chip>}
          />
          <PanelBody className="space-y-3 py-3">
          <div className="space-y-1">
            <Label>Due date for return</Label>
            <Input
              type="date"
              value={tracker.due_date_for_return}
              onChange={(event) => updateReturnDueDate(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>Specified date for tax audit report</Label>
            <Input
              type="date"
              value={tracker.specified_date_for_tax_audit_report}
              onChange={(event) => onChange({ specified_date_for_tax_audit_report: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Default helper calculates one month before the return due date.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={tracker.is_transfer_pricing_applicable}
              onCheckedChange={(checked) => onChange({ is_transfer_pricing_applicable: checked === true })}
            />
            Transfer pricing applicable
          </label>
          <div className="space-y-1">
            <Label>Remarks</Label>
            <Textarea
              value={tracker.remarks}
              onChange={(event) => onChange({ remarks: event.target.value })}
              rows={3}
            />
          </div>
          </PanelBody>
        </Panel>

        <Panel className="lg:min-h-0">
          <PanelHeader
            icon={FileCheck}
            tone="primary"
            title="Filing Workflow"
            className="py-2.5"
            actions={<Chip tone={summary.filingPending ? 'neutral' : 'success'}>{summary.filingPending ? 'Pending' : 'Completed'}</Chip>}
          />
          <PanelBody className="space-y-3 py-3">
          <div className="grid grid-cols-2 items-end gap-3">
            <ComplianceStatusSelect
              label="Assigned by client"
              value={tracker.assigned_by_client_on_portal}
              onChange={(value) => onChange({ assigned_by_client_on_portal: value })}
            />
            <ComplianceStatusSelect
              label="Accepted by CA"
              value={tracker.accepted_by_ca_on_portal}
              onChange={(value) => onChange({ accepted_by_ca_on_portal: value })}
            />
            <ComplianceStatusSelect
              label="Form 3CA/3CB uploaded"
              value={tracker.form_3ca_3cb_uploaded}
              onChange={(value) => onChange({ form_3ca_3cb_uploaded: value })}
            />
            <ComplianceStatusSelect
              label="Form 3CD uploaded"
              value={tracker.form_3cd_uploaded}
              onChange={(value) => onChange({ form_3cd_uploaded: value })}
            />
            <ComplianceStatusSelect
              label="Financial statements uploaded"
              value={tracker.financial_statements_uploaded}
              onChange={(value) => onChange({ financial_statements_uploaded: value })}
            />
            <ComplianceStatusSelect
              label="Client accepted report"
              value={tracker.client_accepted_uploaded_report}
              onChange={(value) => onChange({ client_accepted_uploaded_report: value })}
            />
          </div>
          <div className="grid grid-cols-2 items-end gap-3">
            <div className="space-y-1">
              <Label>Acknowledgement reference</Label>
              <Input
                value={tracker.acknowledgement_reference}
                onChange={(event) => onChange({ acknowledgement_reference: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Acknowledgement date</Label>
              <Input
                type="date"
                value={tracker.acknowledgement_date}
                onChange={(event) => onChange({ acknowledgement_date: event.target.value })}
              />
            </div>
          </div>
          </PanelBody>
        </Panel>

        <Panel className="lg:min-h-0">
          <PanelHeader
            icon={Lock}
            tone="violet"
            title="UDIN"
            className="py-2.5"
            actions={<Chip tone={summary.udinPending ? 'neutral' : 'success'}>{summary.udinPending ? 'Pending' : 'Completed'}</Chip>}
          />
          <PanelBody className="space-y-3 py-3">
          <div className="grid grid-cols-2 items-end gap-3">
            <ComplianceStatusSelect
              label="UDIN required"
              value={tracker.udin_required}
              onChange={(value) => onChange({ udin_required: value })}
            />
            <ComplianceStatusSelect
              label="UDIN generated"
              value={tracker.udin_generated}
              onChange={(value) => onChange({ udin_generated: value })}
            />
            <ComplianceStatusSelect
              label="Updated on IT portal"
              value={tracker.udin_updated_on_income_tax_portal}
              onChange={(value) => onChange({ udin_updated_on_income_tax_portal: value })}
            />
            <div className="space-y-1">
              <Label>UDIN number</Label>
              <Input
                value={tracker.udin_number}
                onChange={(event) => onChange({ udin_number: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>UDIN generated date</Label>
              <Input
                type="date"
                value={tracker.udin_generated_date}
                onChange={(event) => updateUdinGeneratedDate(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>UDIN update due date</Label>
              <Input
                type="date"
                value={tracker.udin_update_due_date}
                onChange={(event) => onChange({ udin_update_due_date: event.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label>UDIN remarks</Label>
            <Textarea
              value={tracker.udin_remarks}
              onChange={(event) => onChange({ udin_remarks: event.target.value })}
              rows={3}
            />
          </div>
          </PanelBody>
        </Panel>

      </div>
    </div>
  );
}

function SetupPanel({
  setup,
  saving,
  onSave,
  client,
}: {
  setup: TaxAuditSetup;
  saving: boolean;
  onSave: (updates: Partial<TaxAuditSetup>) => Promise<unknown>;
  client: SetupClient | null;
}) {
  const [draft, setDraft] = useState<TaxAuditSetup>(setup);

  useEffect(() => {
    setDraft(setup);
  }, [setup]);

  // Auto-populate PAN and Address from client master
  useEffect(() => {
    if (client) {
      const clientAddress = buildSetupClientAddress(client);
      setDraft((prev) => ({
        ...prev,
        pan: client.pan || prev.pan,
        address: clientAddress || prev.address,
      }));
    }
  }, [client]);

  const { selectedReportForm, auditedUnderOtherLaw } = resolveTaxAuditReportFormState({
    formType: draft.form_type,
    booksAuditedUnderOtherLaw: draft.books_audited_under_other_law,
  });
  const setupJson = parseJson<Record<string, unknown>>(draft.setup_json, {});
  const savedApplicabilityInputs =
    setupJson.applicabilityInputs && typeof setupJson.applicabilityInputs === 'object'
      ? (setupJson.applicabilityInputs as Record<string, unknown>)
      : {};
  const hasStoredActivityProfile =
    savedApplicabilityInputs.has_business_activity !== undefined || savedApplicabilityInputs.has_professional_activity !== undefined;
  const hasBusinessActivity = hasStoredActivityProfile
    ? toBool(savedApplicabilityInputs.has_business_activity)
    : (draft.business_or_profession || 'business') === 'business';
  const hasProfessionalActivity = hasStoredActivityProfile
    ? toBool(savedApplicabilityInputs.has_professional_activity)
    : draft.business_or_profession === 'profession';
  const businessTurnover = numberValue(savedApplicabilityInputs.business_turnover ?? draft.turnover);
  const professionalGrossReceipts = numberValue(savedApplicabilityInputs.professional_gross_receipts ?? draft.gross_receipts);
  const applicability = calculateApplicability({
    ...draft,
    has_business_activity: hasBusinessActivity,
    has_professional_activity: hasProfessionalActivity,
    business_turnover: businessTurnover,
    professional_gross_receipts: professionalGrossReceipts,
    form_type: selectedReportForm,
    books_audited_under_other_law: auditedUnderOtherLaw ? 1 : 0,
  });

  const updateDraft = (updates: Partial<TaxAuditSetup>) => {
    setDraft((prev) => ({ ...prev, ...updates }));
  };

  const updateApplicabilityInputs = (updates: Record<string, unknown>) => {
    setDraft((prev) => {
      const prevJson = parseJson<Record<string, unknown>>(prev.setup_json, {});
      const prevInputs =
        prevJson.applicabilityInputs && typeof prevJson.applicabilityInputs === 'object'
          ? (prevJson.applicabilityInputs as Record<string, unknown>)
          : {};
      const nextInputs = { ...prevInputs, ...updates };
      return {
        ...prev,
        setup_json: JSON.stringify({
          ...prevJson,
          applicabilityInputs: nextInputs,
        }),
      };
    });
  };

  const save = async () => {
    const nextSetupJson = JSON.stringify({
      ...setupJson,
      applicabilityInputs: {
        has_business_activity: hasBusinessActivity,
        has_professional_activity: hasProfessionalActivity,
        business_turnover: businessTurnover,
        professional_gross_receipts: professionalGrossReceipts,
      },
    });
    await onSave({
      assessee_name: draft.assessee_name,
      pan: draft.pan,
      address: draft.address,
      status: draft.status,
      business_or_profession: draft.business_or_profession,
      nature_of_business: draft.nature_of_business,
      form_type: selectedReportForm,
      books_audited_under_other_law: auditedUnderOtherLaw ? 1 : 0,
      other_law_name: draft.other_law_name,
      turnover: businessTurnover,
      gross_receipts: professionalGrossReceipts,
      cash_receipts_percent: numberValue(draft.cash_receipts_percent),
      cash_payments_percent: numberValue(draft.cash_payments_percent),
      presumptive_taxation: draft.presumptive_taxation,
      lower_than_presumptive: draft.lower_than_presumptive,
      setup_json: nextSetupJson,
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="ta-actionrow">
        <p className="ta-actionrow-text">Maintain assessee profile, activity thresholds, report form and applicability conclusion.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={save} disabled={saving}>
            <RefreshCw className="h-4 w-4" />
            Recalculate Applicability
          </Button>
          <Button size="sm" onClick={save} disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Setup'}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px] min-[1440px]:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel className="shrink-0">
            <PanelHeader icon={Building2} tone="info" title="Assessee Profile" className="py-2" />
            <div className="grid grid-cols-2 gap-3 px-4 py-3 xl:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="ta-setup-assessee">Assessee</Label>
                <Input id="ta-setup-assessee" value={draft.assessee_name || ''} onChange={(e) => updateDraft({ assessee_name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>PAN</Label>
                <Input
                  value={draft.pan || ''}
                  readOnly
                  className="bg-muted cursor-not-allowed"
                  title="Auto-populated from Client Master"
                />
                <p className="text-xs text-muted-foreground">From Client Master</p>
              </div>
              <div className="space-y-1">
                <Label>Assessment Year</Label>
                <Input value={draft.assessment_year || ''} disabled />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ta-setup-status">Status</Label>
                <Input id="ta-setup-status" value={draft.status || ''} onChange={(e) => updateDraft({ status: e.target.value })} />
              </div>
              <div className="space-y-1 xl:col-span-3">
                <Label>Address</Label>
                <Input
                  value={draft.address || ''}
                  readOnly
                  className="bg-muted cursor-not-allowed"
                  title="Auto-populated from Client Master"
                />
                <p className="text-xs text-muted-foreground">From Client Master</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ta-setup-nature">Nature</Label>
                <Input id="ta-setup-nature" value={draft.nature_of_business || ''} onChange={(e) => updateDraft({ nature_of_business: e.target.value })} />
              </div>
              {statusNameHint(draft.status, draft.assessee_name) && (
                <p role="status" className="ta-strip col-span-full" data-testid="status-name-hint">{statusNameHint(draft.status, draft.assessee_name)}</p>
              )}
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={Calculator} tone="primary" title="Activity and Thresholds" className="py-2" />
            <div className="space-y-3 px-4 py-3">
              <div className="grid grid-cols-2 items-start gap-3 xl:grid-cols-4">
                <div className="space-y-2">
                  <Label>Activity Profile</Label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={hasBusinessActivity}
                      onCheckedChange={(checked) => {
                        updateDraft({ business_or_profession: checked === true ? 'business' : hasProfessionalActivity ? 'profession' : draft.business_or_profession });
                        updateApplicabilityInputs({ has_business_activity: checked === true });
                      }}
                    />
                    Business activity
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={hasProfessionalActivity}
                      onCheckedChange={(checked) => {
                        updateDraft({ business_or_profession: checked === true && !hasBusinessActivity ? 'profession' : draft.business_or_profession });
                        updateApplicabilityInputs({ has_professional_activity: checked === true });
                      }}
                    />
                    Professional activity
                  </label>
                </div>
                {hasBusinessActivity && (
                  <div className="space-y-1">
                    <Label htmlFor="ta-setup-turnover">Business Turnover</Label>
                    <Input
                      id="ta-setup-turnover"
                      type="number"
                      value={businessTurnover}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        updateDraft({ turnover: value });
                        updateApplicabilityInputs({ business_turnover: value });
                      }}
                    />
                  </div>
                )}
                {hasProfessionalActivity && (
                  <div className="space-y-1">
                    <Label htmlFor="ta-setup-receipts">Professional Gross Receipts</Label>
                    <Input
                      id="ta-setup-receipts"
                      type="number"
                      value={professionalGrossReceipts}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        updateDraft({ gross_receipts: value });
                        updateApplicabilityInputs({ professional_gross_receipts: value });
                      }}
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="ta-setup-cash-receipts">Cash Receipts %</Label>
                  <Input id="ta-setup-cash-receipts" type="number" value={draft.cash_receipts_percent ?? 0} onChange={(e) => updateDraft({ cash_receipts_percent: Number(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ta-setup-cash-payments">Cash Payments %</Label>
                  <Input id="ta-setup-cash-payments" type="number" value={draft.cash_payments_percent ?? 0} onChange={(e) => updateDraft({ cash_payments_percent: Number(e.target.value) })} />
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={toBool(draft.presumptive_taxation)}
                    onCheckedChange={(checked) => updateDraft({ presumptive_taxation: checked === true ? 1 : 0 })}
                  />
                  Presumptive taxation opted
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={toBool(draft.lower_than_presumptive)}
                    onCheckedChange={(checked) => updateDraft({ lower_than_presumptive: checked === true ? 1 : 0 })}
                  />
                  Income lower than presumptive threshold
                </label>
                <div
                  className={cn(
                    'rounded-xl border px-3 py-2 text-[13px] md:col-span-3',
                    draft.applicability_result === 'Applicable'
                      ? 'border-[#BFD4F2] bg-[#EAF1FB] text-[#164585]'
                      : 'border-[#FDE68A] bg-[#FFF8E6] text-[#92400E]'
                  )}
                >
                  {draft.applicability_reason || 'Save setup to evaluate applicability.'}
                </div>
              </div>
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={FileText} tone="success" title="Audit Report Selection" className="py-2" />
            <div className="space-y-2 px-4 py-3">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <Label>Tax Audit Report</Label>
                  <Select
                    value={selectedReportForm}
                    onValueChange={(value: '3CA' | '3CB') => {
                      updateDraft({
                        form_type: value,
                        books_audited_under_other_law: value === '3CA' ? 1 : 0,
                      });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="3CA">Form 3CA - audited under other law</SelectItem>
                      <SelectItem value="3CB">Form 3CB - tax audit only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 pt-6">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={auditedUnderOtherLaw}
                      onCheckedChange={(checked) =>
                        updateDraft({
                          form_type: checked === true ? '3CA' : '3CB',
                          books_audited_under_other_law: checked === true ? 1 : 0,
                        })
                      }
                    />
                    Audited under other law
                  </label>
                </div>
                {auditedUnderOtherLaw && (
                  <div className="space-y-1">
                    <Label>Other law</Label>
                    <Input
                      value={draft.other_law_name || ''}
                      onChange={(e) => updateDraft({ other_law_name: e.target.value })}
                      placeholder="e.g. Companies Act, 2013"
                    />
                  </div>
                )}
              </div>
              {auditedUnderOtherLaw && (
                <p className="text-xs text-muted-foreground">
                  Form 3CA is used where accounts are audited under another law. For companies, this is usually the Companies Act audit.
                </p>
              )}
            </div>
          </Panel>

        </div>

        <Panel className="ta-sticky self-start">
          <PanelHeader
            icon={ShieldCheck}
            tone="primary"
            title="Applicability Result"
            className="py-2"
            actions={<Badge variant={applicabilityBadgeVariant[applicability.overall.result]}>{applicability.overall.result}</Badge>}
          />
          <PanelBody className="space-y-3 py-3">
            <p className="text-sm text-muted-foreground">{applicability.overall.reason}</p>
            <div className="grid gap-2 text-sm">
              <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">Business</p>
                <p className="font-medium">{applicability.business.result || '-'}</p>
                <p className="text-xs text-muted-foreground">
                  {applicability.business.thresholdApplied || '-'} {applicability.business.sectionReference ? `| ${applicability.business.sectionReference}` : ''}
                </p>
              </div>
              <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">Profession</p>
                <p className="font-medium">{applicability.profession.result || '-'}</p>
                <p className="text-xs text-muted-foreground">
                  {applicability.profession.thresholdApplied || '-'} {applicability.profession.sectionReference ? `| ${applicability.profession.sectionReference}` : ''}
                </p>
              </div>
              <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">Recommended form</p>
                <p className="font-medium">{applicability.suggestedFormType || '-'}</p>
              </div>
            </div>
            {applicability.warnings.length > 0 && (
              <div className="space-y-1 rounded-[10px] border border-warning/40 bg-warning-soft px-3 py-2">
                {applicability.warnings.map((warning) => (
                  <p key={warning} className="text-[13px] text-warning-ink">
                    {warning}
                  </p>
                ))}
              </div>
            )}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}

function ComplianceTrackerPanel({
  setup,
  saving,
  onSave,
}: {
  setup: TaxAuditSetup;
  saving: boolean;
  onSave: (updates: Partial<TaxAuditSetup>) => Promise<unknown>;
}) {
  const [draftSetupJson, setDraftSetupJson] = useState(setup.setup_json || '{}');

  useEffect(() => {
    setDraftSetupJson(setup.setup_json || '{}');
  }, [setup.setup_json]);

  const setupJson = parseJson<Record<string, unknown>>(draftSetupJson, {});
  const complianceTracker = normalizeTaxAuditComplianceTracker(setupJson.complianceTracker);

  const updateComplianceTracker = (updates: Partial<TaxAuditComplianceTracker>) => {
    setDraftSetupJson((prev) => {
      const prevJson = parseJson<Record<string, unknown>>(prev, {});
      const prevTracker = normalizeTaxAuditComplianceTracker(prevJson.complianceTracker);
      return JSON.stringify({
        ...prevJson,
        complianceTracker: {
          ...prevTracker,
          ...updates,
        },
      });
    });
  };

  const saveComplianceTracker = async () => {
    await onSave({
      setup_json: JSON.stringify({
        ...setupJson,
        complianceTracker,
      }),
    });
  };

  return (
    <ComplianceTrackerCard
      tracker={complianceTracker}
      saving={saving}
      onChange={updateComplianceTracker}
      onSave={saveComplianceTracker}
    />
  );
}

function ClauseNavigator({
  selectedKey,
  selectedStructuredTableKey,
  clausesByKey,
  evidenceLinks,
  onSelect,
  collapsed = false,
}: {
  collapsed?: boolean;
  selectedKey: string;
  selectedStructuredTableKey?: string;
  clausesByKey: Map<string, TaxAuditClauseResponse>;
  evidenceLinks: ReturnType<typeof useTaxAudit>['evidenceLinks'];
  onSelect: (key: string, tableKey?: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ClauseFilter>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const evidenceClauseIds = useMemo(
    () => new Set(evidenceLinks.map((link) => link.clause_response_id)),
    [evidenceLinks]
  );

  const clauseMatchesFilter = (definition: (typeof FORM_3CD_CLAUSES)[number]) => {
    const clause = clausesByKey.get(definition.key);
    if (filter === 'attention') return needsAttention(clause);
    if (filter === 'evidence_needed') return Boolean(definition.requiresEvidence && clause && !evidenceClauseIds.has(clause.id));
    if (filter === 'evidence') return Boolean(clause && evidenceClauseIds.has(clause.id));
    if (filter === 'qualified') return toBool(clause?.qualification_required);
    if (filter === 'reviewed') return clause?.review_status === 'reviewed' || clause?.review_status === 'approved';
    return true;
  };

  const searchTerm = search.trim().toLowerCase();
  const visibleClauses = FORM_3CD_CLAUSES.filter((definition) => {
    const fieldSchema = TAX_AUDIT_3CD_FIELD_SCHEMA_BY_CLAUSE.get(definition.key);
    const matchesSearch =
      !searchTerm ||
      definition.clauseNo.toLowerCase().includes(searchTerm) ||
      definition.title.toLowerCase().includes(searchTerm) ||
      definition.group.toLowerCase().includes(searchTerm) ||
      Boolean(fieldSchema?.tables?.some((table) => table.label.toLowerCase().includes(searchTerm) || table.shortLabel?.toLowerCase().includes(searchTerm)));
    return matchesSearch && clauseMatchesFilter(definition);
  });

  const filterItems: Array<{ key: ClauseFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: FORM_3CD_CLAUSES.length },
    {
      key: 'attention',
      label: 'Attention',
      count: FORM_3CD_CLAUSES.filter((definition) => needsAttention(clausesByKey.get(definition.key))).length,
    },
    {
      key: 'evidence_needed',
      label: 'Need Evidence',
      count: FORM_3CD_CLAUSES.filter((definition) => {
        const clause = clausesByKey.get(definition.key);
        return Boolean(definition.requiresEvidence && clause && !evidenceClauseIds.has(clause.id));
      }).length,
    },
    {
      key: 'evidence',
      label: 'Evidence',
      count: FORM_3CD_CLAUSES.filter((definition) => {
        const clause = clausesByKey.get(definition.key);
        return Boolean(clause && evidenceClauseIds.has(clause.id));
      }).length,
    },
    {
      key: 'qualified',
      label: 'Remarks',
      count: FORM_3CD_CLAUSES.filter((definition) => toBool(clausesByKey.get(definition.key)?.qualification_required)).length,
    },
    {
      key: 'reviewed',
      label: 'Reviewed',
      count: FORM_3CD_CLAUSES.filter((definition) => {
        const clause = clausesByKey.get(definition.key);
        return clause?.review_status === 'reviewed' || clause?.review_status === 'approved';
      }).length,
    },
  ];

  const toggleGroup = (group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) {
        next.delete(group);
      } else {
        next.add(group);
      }
      return next;
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[10px] border bg-card shadow-sm" data-collapsed={collapsed}>
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-1.5 border-b bg-card p-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" size="icon" variant={searchTerm ? 'default' : 'outline'} className="h-8 w-8" aria-label="Search clause" title="Search clause">
                <Search className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="right" align="start" className="w-64 p-2">
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search clause" aria-label="Search clause" className="h-8" autoFocus />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" size="icon" variant={filter !== 'all' ? 'default' : 'outline'} className="h-8 w-8" aria-label="Filter clauses" title="Filter clauses">
                <Filter className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="right" align="start" className="flex w-64 flex-wrap gap-1 p-2">
              {filterItems.map((item) => (
                <Button key={item.key} type="button" size="sm" variant={filter === item.key ? 'default' : 'outline'} className="h-7 gap-1 px-2 text-xs" onClick={() => setFilter(item.key)}>
                  {item.label}
                  <span className="text-[10px] opacity-75">{item.count}</span>
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        </div>
      ) : (
      <div className="shrink-0 space-y-2 border-b bg-card p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">Form 3CD Clauses</p>
            <p className="truncate text-xs text-muted-foreground">{visibleClauses.length} visible</p>
          </div>
          <Badge variant="outline">{FORM_3CD_CLAUSES.length}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search clause"
              aria-label="Search clause"
              className="h-8 truncate pl-8"
            />
          </div>
          <Select value={filter} onValueChange={(value: ClauseFilter) => setFilter(value)}>
            <SelectTrigger aria-label="Filter clauses" className="h-8 w-auto min-w-[104px] shrink-0 gap-1.5 px-2.5">
              <Filter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filterItems.map((item) => (
                <SelectItem key={item.key} value={item.key}>
                  <span>{item.label}</span> <span className="tabular-nums text-muted-foreground">{item.count}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      )}
      <div className="min-h-0 flex-1 divide-y overflow-y-auto overflow-x-hidden scrollbar-thin">
        {FORM_3CD_GROUPS.map((group) => {
          const groupClauses = visibleClauses.filter((clause) => clause.group === group);
          const allGroupClauses = FORM_3CD_CLAUSES.filter((clause) => clause.group === group);
          const pendingCount = allGroupClauses.filter((definition) => needsAttention(clausesByKey.get(definition.key))).length;
          const evidenceNeededCount = allGroupClauses.filter((definition) => {
            const clause = clausesByKey.get(definition.key);
            return Boolean(definition.requiresEvidence && clause && !evidenceClauseIds.has(clause.id));
          }).length;
          const reviewedCount = allGroupClauses.filter((definition) => {
            const clause = clausesByKey.get(definition.key);
            return clause?.review_status === 'reviewed' || clause?.review_status === 'approved' || clause?.review_status === 'locked';
          }).length;
          const isCollapsed = collapsedGroups.has(group);
          if (groupClauses.length === 0) return null;
          return (
            <div key={group}>
              <button
                type="button"
                onClick={() => toggleGroup(group)}
                className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 bg-muted/30 px-2.5 py-1.5 data-[c=true]:flex-nowrap data-[c=true]:justify-center data-[c=true]:px-1 text-left text-[10px] font-semibold uppercase text-muted-foreground hover:bg-muted/50"
                data-c={collapsed}
                title={isCollapsed ? `Expand ${group}` : `Collapse ${group}`}
              >
                {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {collapsed ? (
                  <span className="flex-1 text-center" title={group}>{group.match(/PART\s+([A-Z0-9]+)/i)?.[1]?.toUpperCase() ?? group.charAt(0)}</span>
                ) : (
                  <span className="min-w-[8rem] flex-1 break-words">{group}</span>
                )}
                {!collapsed && (
                <span className="shrink-0 font-medium normal-case">
                  {allGroupClauses.length} clauses{pendingCount > 0 ? ` · ${pendingCount} pending` : ''}
                </span>
                )}
                {!collapsed && evidenceNeededCount > 0 && (
                  <span className="shrink-0 rounded-sm border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] normal-case text-amber-700">
                    {evidenceNeededCount} evidence
                  </span>
                )}
                {!collapsed && reviewedCount > 0 && (
                  <span className="shrink-0 rounded-sm border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] normal-case text-emerald-700">
                    {reviewedCount} reviewed
                  </span>
                )}
              </button>
              {!isCollapsed &&
                groupClauses.map((definition) => {
                  const clause = clausesByKey.get(definition.key);
                  const fieldSchema = TAX_AUDIT_3CD_FIELD_SCHEMA_BY_CLAUSE.get(definition.key);
                  const subClauseTables = fieldSchema?.tables || [];
                  const selected = selectedKey === definition.key;
                  const hasEvidence = Boolean(clause && evidenceClauseIds.has(clause.id));
                  const evidenceNeeded = Boolean(definition.requiresEvidence && clause && !hasEvidence);
                  const statusText = compactStatusLabel(clause);
                  const title = `${definition.clauseNo} ${definition.title}${clause ? ` | ${statusText} | ${reviewLabel[clause.review_status]}` : ''}`;
                  return (
                    <div key={definition.key}>
                      <button
                        type="button"
                        onClick={() => onSelect(definition.key)}
                        data-clause-key={definition.key}
                        title={title}
                        aria-current={selected ? 'true' : undefined}
                        className={cn(
                          'flex w-full items-center gap-2 border-l-[3px] border-transparent px-2.5 py-1 text-left text-sm hover:bg-[#F7F9FC]',
                          collapsed && 'justify-center gap-1 !px-1',
                          selected && 'border-primary bg-[#EAF1FB]'
                        )}
                      >
                        <span className={cn('w-8 shrink-0 font-mono text-[11px] text-muted-foreground', collapsed && 'w-auto', selected && 'font-semibold text-primary')}>
                          {definition.clauseNo}
                        </span>
                        <span
                          className={cn('h-2 w-2 shrink-0 rounded-full', compactStatusClass(clause))}
                          title={statusText}
                          aria-label={statusText}
                        />
                        {!collapsed && (
                        <span className={cn('min-w-0 flex-1 truncate text-xs leading-6', selected && 'font-medium')}>
                          {definition.title}
                        </span>
                        )}
                        <span className={cn('flex shrink-0 items-center gap-1', collapsed && 'hidden')}>
                          {selected && clause && (
                            <span className="rounded-sm border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {statusText}
                            </span>
                          )}
                          {evidenceNeeded && (
                            <span className="rounded-sm border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                              Evidence
                            </span>
                          )}
                          {hasEvidence && <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />}
                          {clause?.review_status === 'reviewed' || clause?.review_status === 'approved' || clause?.review_status === 'locked' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          ) : null}
                        </span>
                      </button>
                      {!collapsed && subClauseTables.length > 0 && (
                        <div className="bg-muted/10 pb-1">
                          {subClauseTables.map((table) => {
                            const rowCount = getStructuredRows(clause, table.key).length;
                            const warningCount = getStructuredTableWarnings(clause, table).length;
                            const subClauseSelected = selected && selectedStructuredTableKey === table.key;
                            return (
                              <button
                                key={table.key}
                                type="button"
                                onClick={() => onSelect(definition.key, table.key)}
                                className={cn(
                                  'flex w-full items-center gap-2 border-l-2 border-transparent py-1 pl-10 pr-2 text-left hover:bg-muted/50',
                                  subClauseSelected && 'border-primary bg-primary/5'
                                )}
                                title={table.label}
                              >
                                <span className={cn('w-10 shrink-0 font-mono text-[10px] text-muted-foreground', subClauseSelected && 'font-semibold text-primary')}>
                                  {table.shortLabel || definition.clauseNo}
                                </span>
                                <span className={cn('min-w-0 flex-1 truncate text-[11px]', subClauseSelected && 'font-medium')}>
                                  {table.label.replace(`${table.shortLabel || ''} `, '')}
                                </span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">
                                  {rowCount} row{rowCount === 1 ? '' : 's'}
                                  {warningCount > 0 ? ` · ${warningCount} warning${warningCount === 1 ? '' : 's'}` : ''}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })}
        {visibleClauses.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">No clauses match the current view.</div>
        )}
      </div>
    </div>
  );
}

function ClauseEditor({
  clause,
  activeStructuredTableKey,
  onUpdate,
  onStatus,
}: {
  clause: TaxAuditClauseResponse;
  activeStructuredTableKey?: string;
  onUpdate: (updates: Partial<TaxAuditClauseResponse>) => Promise<void>;
  onStatus: (status: TaxAuditReviewStatus, options?: { unlockReason?: string }) => Promise<void>;
}) {
  const locked = toBool(clause.locked) || clause.review_status === 'approved' || clause.review_status === 'locked';
  const { toast } = useToast();
  const sourceLinks = parseJson<TaxAuditSourceLink[]>(clause.source_links_json, []);
  const validationMessages = parseJson<string[]>(clause.validation_messages_json, []);
  const missingFields = parseJson<string[]>(clause.missing_fields_json, []);
  const fieldSchema = TAX_AUDIT_3CD_FIELD_SCHEMA_BY_CLAUSE.get(clause.clause_key);
  const activeStructuredTable = fieldSchema?.tables?.find((table) => table.key === activeStructuredTableKey);
  const headerClauseNo = activeStructuredTable?.shortLabel || clause.clause_no;
  const headerTitle = activeStructuredTable?.label.replace(`${activeStructuredTable.shortLabel || ''} `, '') || clause.clause_title;
  const hasStructuredParticulars = Boolean(fieldSchema?.fields?.length || fieldSchema?.table || fieldSchema?.tables?.length);
  const hasAdditionalParticulars = hasRichTextContent(clause.response_html);
  const hasInternalRemarks = hasRichTextContent(clause.auditor_remarks_html);
  const [additionalParticularsOpen, setAdditionalParticularsOpen] = useState(!hasStructuredParticulars);
  const [internalRemarksOpen, setInternalRemarksOpen] = useState(false);
  // Global Search landing: open this panel when it is asked for this clause (sent after the clause is shown).
  useEffect(() => {
    const open = (e: Event) => { const d = (e as CustomEvent<{ clauseKey: string; target: string }>).detail; if (d.clauseKey === clause.clause_key && d.target === 'remarks') setInternalRemarksOpen(true); };
    window.addEventListener('tax-audit-open-remarks', open);
    return () => window.removeEventListener('tax-audit-open-remarks', open);
  }, [clause.clause_key]);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    setAdditionalParticularsOpen(!hasStructuredParticulars);
    setInternalRemarksOpen(false);
    setUnlockDialogOpen(false);
    setUnlockReason('');
  }, [clause.id, hasStructuredParticulars]);

  const handleUnlockForEdit = async () => {
    const reason = unlockReason.trim();
    if (!reason) {
      toast({
        title: 'Remarks required',
        description: 'Enter a reason before editing an approved clause.',
        variant: 'destructive',
      });
      return;
    }

    setUnlocking(true);
    try {
      await onStatus('reviewed', { unlockReason: reason });
      setUnlockDialogOpen(false);
      setUnlockReason('');
      toast({
        title: 'Clause reopened for editing',
        description: 'The clause is now editable. Approval history is retained.',
      });
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[10px] border bg-card shadow-sm">
      <div className="sticky top-0 z-10 shrink-0 border-b bg-background/95 px-3 py-2 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="break-words text-base font-semibold leading-snug">
                Clause {headerClauseNo} <span className="font-normal text-muted-foreground">·</span> {headerTitle}
              </h2>
              {locked && <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />}
            </div>
            {activeStructuredTable?.description && (
              <p className="mt-0.5 break-words text-xs text-muted-foreground">{activeStructuredTable.description}</p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className={cn('h-2 w-2 rounded-full', compactStatusClass(clause))}
                title={statusLabel[clause.prefill_status]}
                aria-label={statusLabel[clause.prefill_status]}
              />
              <span className={cn(clause.prefill_status === 'auto_filled' && 'text-emerald-700')}>
                {statusLabel[clause.prefill_status]}
              </span>
              <span aria-hidden="true">·</span>
              <span>{reviewLabel[clause.review_status]}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px]">{clause.workpaper_ref || `TA-3CD-${clause.clause_no}`}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            {locked ? (
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setUnlockDialogOpen(true)}>
                Edit
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onStatus('prepared')}>
                  Prepared
                </Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onStatus('reviewed')}>
                  Reviewed
                </Button>
                <Button size="sm" className="h-7 px-2 text-xs" onClick={() => onStatus('approved')}>
                  Approve
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {(validationMessages.length > 0 || missingFields.length > 0) && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {[...validationMessages, ...missingFields].filter(Boolean).join(' | ')}
            </AlertDescription>
          </Alert>
        )}

        {sourceLinks.length > 0 && (
          <details className="rounded-md border bg-muted/20">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
              Clause guidance and source links
            </summary>
            <div className="flex flex-wrap gap-1 border-t px-3 py-2">
              {sourceLinks.map((link, index) => (
                <SourceLinkChip key={`${link.label}-${index}`} link={link} />
              ))}
            </div>
          </details>
        )}

        {fieldSchema && (
          <StructuredClauseFields
            clause={clause}
            schema={fieldSchema}
            activeTableKey={activeStructuredTableKey}
            disabled={locked}
            onUpdate={onUpdate}
          />
        )}

        <Collapsible open={additionalParticularsOpen} onOpenChange={setAdditionalParticularsOpen} className="rounded-md border bg-background">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/40"
              title="Use this only for additional narrative, explanation, or particulars that may be considered for Form 3CD reporting where the structured fields are not sufficient."
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {additionalParticularsOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                  <span className="text-sm font-medium">Additional Report Particulars</span>
                  {hasAdditionalParticulars && (
                    <span className="rounded-sm border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">Contains text</span>
                  )}
                </div>
                <p className="mt-0.5 break-words pl-6 text-xs text-muted-foreground">
                  Optional report-facing narrative when structured fields are not sufficient.
                </p>
              </div>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t p-3">
            <RichTextEditor
              value={clause.response_html || ''}
              onChange={(value) => onUpdate({ response_html: value })}
              placeholder="Add any additional narrative or report-facing explanation, only if required."
              disabled={locked}
              className="[&_[role=textbox]]:min-h-[180px]"
            />
          </CollapsibleContent>
        </Collapsible>

        <Collapsible open={internalRemarksOpen} onOpenChange={setInternalRemarksOpen} className="rounded-md border bg-background">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/40"
              title="Use this for auditor review remarks, working paper notes, basis of conclusion, pending clarification, or review observations. This is for internal working papers only and is not intended to be part of Form 3CD unless specifically used later."
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {internalRemarksOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                  <span className="text-sm font-medium">Review Remarks/Notes of Auditor- (For Internal Working paper only)</span>
                  {hasInternalRemarks && (
                    <span className="rounded-sm border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">Has remarks</span>
                  )}
                </div>
                <p className="mt-0.5 break-words pl-6 text-xs text-muted-foreground">
                  Optional auditor review notes and working paper observations.
                </p>
              </div>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent data-remarks-editor className="border-t p-3">
            <RichTextEditor
              value={clause.auditor_remarks_html || ''}
              onChange={(value) => onUpdate({ auditor_remarks_html: value })}
              placeholder="Add auditor review notes, review points, or pending clarifications."
              disabled={locked}
              className="[&_[role=textbox]]:min-h-[160px]"
            />
          </CollapsibleContent>
        </Collapsible>

        <div className="space-y-2">
          <label data-qualification-editor className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={toBool(clause.qualification_required)}
              disabled={locked}
              onCheckedChange={(checked) => onUpdate({ qualification_required: checked === true ? 1 : 0 })}
            />
            Qualification / observation required in report
          </label>
          {toBool(clause.qualification_required) && (
            <RichTextEditor
              value={clause.qualification_text_html || ''}
              onChange={(value) => onUpdate({ qualification_text_html: value })}
              placeholder="Enter qualification or observation wording"
              disabled={locked}
              className="[&_[role=textbox]]:min-h-[140px]"
            />
          )}
        </div>
      </div>

      <Dialog open={unlockDialogOpen} onOpenChange={setUnlockDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit approved clause</DialogTitle>
            <DialogDescription>
              Enter remarks explaining why this approved clause is being reopened. The reason will be stored with the clause.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`unlock-reason-${clause.id}`}>Remarks for editing</Label>
            <Textarea
              id={`unlock-reason-${clause.id}`}
              value={unlockReason}
              onChange={(event) => setUnlockReason(event.target.value)}
              placeholder="Example: Approved by mistake; correcting client master value."
              rows={4}
            />
            {clause.unlock_reason && (
              <p className="text-xs text-muted-foreground">Previous edit reason: {clause.unlock_reason}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUnlockDialogOpen(false)} disabled={unlocking}>
              Cancel
            </Button>
            <Button type="button" onClick={handleUnlockForEdit} disabled={unlocking || !unlockReason.trim()}>
              {unlocking ? 'Enabling...' : 'Enable Edit'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AcceptanceChecklistPanel({
  acceptanceCheck,
  saving,
  onSave,
}: {
  acceptanceCheck: TaxAuditAcceptanceCheck | null;
  saving: boolean;
  onSave: (updates: Omit<TaxAuditAcceptanceCheck, 'tax_audit_id'>) => Promise<unknown>;
}) {
  const { toast } = useToast();
  const railPanel = usePanelWidth('acceptanceRail', defaultLeftWidth);
  const statusPanel = usePanelWidth('acceptanceStatus', 290, { max: PANEL_MAX_RIGHT });
  const acceptanceGridRef = useRef<HTMLDivElement>(null);
  const acceptanceRoom = () => acceptanceGridRef.current?.clientWidth ?? 0;
  const [checklist, setChecklist] = useState<TaxAuditAcceptanceChecklist>(() =>
    normalizeAcceptanceChecklist(acceptanceCheck?.checklist_json)
  );
  const [overallStatus, setOverallStatus] = useState<TaxAuditAcceptanceStatus>(acceptanceCheck?.overall_status || 'not_started');
  const [remarks, setRemarks] = useState(acceptanceCheck?.remarks_html || '');
  const [reviewedBy, setReviewedBy] = useState(acceptanceCheck?.reviewed_by || '');
  const [reviewedAt, setReviewedAt] = useState(acceptanceCheck?.reviewed_at || '');
  const [approvedBy, setApprovedBy] = useState(acceptanceCheck?.approved_by || '');
  const [approvedAt, setApprovedAt] = useState(acceptanceCheck?.approved_at || '');
  // Presentation only: the section shown in the middle pane.
  const [activeSectionId, setActiveSectionId] = useState('');

  useEffect(() => {
    setChecklist(normalizeAcceptanceChecklist(acceptanceCheck?.checklist_json));
    setOverallStatus(acceptanceCheck?.overall_status || 'not_started');
    setRemarks(acceptanceCheck?.remarks_html || '');
    setReviewedBy(acceptanceCheck?.reviewed_by || '');
    setReviewedAt(acceptanceCheck?.reviewed_at || '');
    setApprovedBy(acceptanceCheck?.approved_by || '');
    setApprovedAt(acceptanceCheck?.approved_at || '');
  }, [acceptanceCheck]);

  const reviewedCount = checklist.sections.reduce(
    (count, section) => count + section.items.filter((item) => item.response === 'yes' || item.response === 'no' || item.response === 'na').length,
    0
  );
  const totalCount = checklist.sections.reduce((count, section) => count + section.items.length, 0);
  const isComplete = totalCount > 0 && reviewedCount === totalCount;

  const updateItem = (
    sectionId: string,
    itemId: string,
    updates: Partial<Pick<TaxAuditAcceptanceChecklistItem, 'response' | 'remarks'>>
  ) => {
    setChecklist((prev) => ({
      ...prev,
      sections: prev.sections.map((section) =>
        section.id === sectionId
          ? {
              ...section,
              items: section.items.map((item) => (item.id === itemId ? { ...item, ...updates } : item)),
            }
          : section
      ),
    }));
    if (overallStatus === 'not_started') {
      setOverallStatus('in_progress');
    }
  };

  const save = async () => {
    if (overallStatus === 'completed' && !allChecklistItemsReviewed(checklist)) {
      toast({
        title: 'Checklist incomplete',
        description: 'Select Yes, No, or NA for every checklist item before marking it completed.',
        variant: 'destructive',
      });
      return;
    }

    const now = new Date().toISOString();
    const nextReviewedAt =
      (overallStatus === 'completed' || overallStatus === 'issue_noted' || overallStatus === 'not_accepted') && !reviewedAt
        ? now
        : reviewedAt || null;
    const nextApprovedAt = approvedBy.trim() && !approvedAt ? now : approvedAt || null;

    await onSave({
      id: acceptanceCheck?.id,
      checklist_json: JSON.stringify(checklist),
      overall_status: overallStatus,
      remarks_html: remarks,
      reviewed_by: reviewedBy.trim() || null,
      reviewed_at: nextReviewedAt,
      approved_by: approvedBy.trim() || null,
      approved_at: nextApprovedAt,
    });

    if (nextReviewedAt) setReviewedAt(nextReviewedAt);
    if (nextApprovedAt) setApprovedAt(nextApprovedAt);
    toast({ title: 'Acceptance checklist saved' });
  };

  const activeSection = checklist.sections.find((section) => section.id === activeSectionId) ?? checklist.sections[0];
  const answered = (items: TaxAuditAcceptanceChecklistItem[]) =>
    items.filter((item) => item.response === 'yes' || item.response === 'no' || item.response === 'na').length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="shrink-0">
        <div className="ta-actionrow">
          <div className="ta-actionrow-text flex items-center gap-3">
            <span>
              {reviewedCount} of {totalCount} checklist items reviewed
            </span>
            <Progress value={totalCount ? Math.round((reviewedCount / totalCount) * 100) : 0} className="h-1.5 w-40" aria-label="Checklist review progress" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="ta-chip" data-tone={overallStatus === 'completed' ? 'done' : 'warn'}>
              {acceptanceStatusLabel[overallStatus]}
            </span>
            <Button size="sm" onClick={save} disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Checklist'}
            </Button>
          </div>
        </div>
      </div>

      <div ref={acceptanceGridRef} className="grid min-h-0 flex-1 grid-cols-[var(--ta-rail)_minmax(0,1fr)_var(--ta-status)] gap-4" style={{ ['--ta-rail' as string]: `${railPanel.width}px`, ['--ta-status' as string]: `${statusPanel.width}px` }}>
        <div className="relative min-h-0">
        <Panel className="h-full min-h-0 overflow-hidden">
          {railPanel.collapsed ? <p className="px-1 pt-3 text-center text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Sec.</p> : <PanelHeader icon={ClipboardCheck} tone="primary" title="Sections" className="py-2.5" />}
          <nav aria-label="Checklist sections" className="min-h-0 space-y-1 overflow-y-auto scrollbar-thin p-2">
            {checklist.sections.map((section) => (
              <SectionButton
                key={section.id}
                title={section.title}
                done={answered(section.items)}
                total={section.items.length}
                active={section.id === activeSection?.id}
                compact={railPanel.collapsed}
                onClick={() => setActiveSectionId(section.id)}
              />
            ))}
          </nav>
        </Panel>
          <PanelResizeHandle
            label="Resize sections list"
            maxAllowed={() => acceptanceRoom() - statusPanel.width - 32 - CENTRE_MIN}
            width={railPanel.width}
            onChange={(value) => railPanel.setWidth(value, false)}
            onCommit={railPanel.setWidth}
            onReset={railPanel.reset}
          />
        </div>

        <Panel className="min-h-0">
          {activeSection && (
            <>
              <PanelHeader
                icon={ShieldCheck}
                tone="primary"
                title={activeSection.title}
                className="py-2.5"
                actions={<Chip>{answered(activeSection.items)} of {activeSection.items.length}</Chip>}
              />
              <div className="min-h-0 flex-1 divide-y overflow-y-auto scrollbar-thin">
                {activeSection.items.map((item, index) => {
                  const section = activeSection;
                  return (
                    <div key={item.id} className="grid grid-cols-[20px_minmax(0,1fr)_108px_minmax(120px,0.6fr)] items-center gap-3 px-4 py-2.5">
                      <span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
                      <p className="text-[13px] leading-5">{item.label}</p>
                    <Select
                      value={item.response || 'unanswered'}
                      onValueChange={(value) =>
                        updateItem(section.id, item.id, {
                          response: value === 'unanswered' ? '' : (value as TaxAuditChecklistResponse),
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unanswered">Select</SelectItem>
                        <SelectItem value="yes">{responseLabel.yes}</SelectItem>
                        <SelectItem value="no">{responseLabel.no}</SelectItem>
                        <SelectItem value="na">{responseLabel.na}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      value={item.remarks}
                      onChange={(event) => updateItem(section.id, item.id, { remarks: event.target.value })}
                      placeholder="Remarks"
                    />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Panel>

        <div className="relative min-h-0">
        <Panel className="h-full min-h-0 overflow-hidden">
          {statusPanel.collapsed ? (
            <CollapsedStrip label="checklist status" onExpand={statusPanel.reset} />
          ) : (
          <>
          <PanelHeader icon={CheckCircle2} tone="success" title="Checklist Status" className="py-2.5" />
          <PanelBody className="space-y-3 py-3">
              <div className="space-y-1">
                <Label>Overall status</Label>
                <Select value={overallStatus} onValueChange={(value: TaxAuditAcceptanceStatus) => setOverallStatus(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="not_started">Not started</SelectItem>
                    <SelectItem value="in_progress">In progress</SelectItem>
                    <SelectItem value="completed" disabled={!isComplete}>
                      Completed
                    </SelectItem>
                    <SelectItem value="issue_noted">Issue noted</SelectItem>
                    <SelectItem value="not_accepted">Not accepted</SelectItem>
                  </SelectContent>
                </Select>
                {!isComplete && (
                  <p className="text-xs text-muted-foreground">Complete all checklist responses before selecting Completed.</p>
                )}
              </div>

              <div className="space-y-1">
                <Label>Overall remarks</Label>
                <Textarea
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  placeholder="Document acceptance conclusion, issues noted, or basis for non-acceptance"
                  rows={4}
                />
              </div>

              <div className="space-y-1">
                <Label>Reviewed by</Label>
                <Input value={reviewedBy} onChange={(event) => setReviewedBy(event.target.value)} placeholder="Reviewer name" />
                {reviewedAt && <p className="text-xs text-muted-foreground">Reviewed at {formatDisplayDate(reviewedAt, { time: true })}</p>}
              </div>

              <div className="space-y-1">
                <Label>Approved by</Label>
                <Input value={approvedBy} onChange={(event) => setApprovedBy(event.target.value)} placeholder="Approver name" />
                {approvedAt && <p className="text-xs text-muted-foreground">Approved at {formatDisplayDate(approvedAt, { time: true })}</p>}
              </div>
          </PanelBody>
          </>
          )}
        </Panel>
          <PanelResizeHandle
            edge="left"
            max={PANEL_MAX_RIGHT}
            maxAllowed={() => acceptanceRoom() - railPanel.width - 32 - CENTRE_MIN}
            label="Resize checklist status"
            width={statusPanel.width}
            onChange={(value) => statusPanel.setWidth(value, false)}
            onCommit={statusPanel.setWidth}
            onReset={statusPanel.reset}
          />
        </div>
      </div>
    </div>
  );
}

function EvidenceRail({
  clause,
  evidenceLinks,
  onLink,
  onUnlink,
  onCollapse,
}: {
  clause: TaxAuditClauseResponse;
  evidenceLinks: ReturnType<typeof useTaxAudit>['evidenceLinks'];
  onLink: (evidenceFileId: string) => Promise<void>;
  onUnlink: (linkId: string) => Promise<void>;
  onCollapse?: () => void;
}) {
  const { currentEngagement } = useEngagement();
  const { files, uploadFile, downloadFile } = useEvidenceFiles(currentEngagement?.id);
  const { toast } = useToast();
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const linksForClause = evidenceLinks.filter((link) => link.clause_response_id === clause.id);
  const linkedFiles = linksForClause
    .map((link) => ({
      link,
      file: files.find((file) => file.id === link.evidence_file_id),
    }))
    .filter((item) => item.file);

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file, {
        name: file.name,
        file_type: 'document',
        workpaper_ref: clause.workpaper_ref || `TA-3CD-${clause.clause_no}`,
      });
      if (uploaded?.id) {
        await onLink(uploaded.id);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="h-full overflow-y-auto rounded-md border bg-background">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2">
        <div>
          <p className="text-sm font-semibold">Sources, Evidence and Review</p>
          <p className="text-xs text-muted-foreground">{linkedFiles.length} linked evidence file(s)</p>
        </div>
        {onCollapse && (
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={onCollapse} title="Collapse evidence pane">
            <PanelRightClose className="h-4 w-4" />
          </Button>
        )}
      </div>
      <div className="space-y-4 p-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Linked Evidence</Label>
            <Badge variant={linkedFiles.length > 0 ? 'default' : 'outline'}>
              {linkedFiles.length}
            </Badge>
          </div>
          {linkedFiles.length === 0 ? (
            <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
              No evidence linked to this clause.
            </div>
          ) : (
            <div className="space-y-2">
              {linkedFiles.map(({ link, file }) => (
                <div key={link.id} className="rounded-md border p-2 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{file?.name}</p>
                      <p className="text-xs text-muted-foreground">{link.workpaper_ref}</p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => file && downloadFile(file)}>
                      View
                    </Button>
                  </div>
                  <Button size="sm" variant="ghost" className="mt-1 h-7 px-2 text-xs" onClick={() => onUnlink(link.id)}>
                    Remove link
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label>Attach Existing Evidence</Label>
          <Select value={selectedEvidenceId} onValueChange={setSelectedEvidenceId}>
            <SelectTrigger>
              <SelectValue placeholder="Select evidence file" />
            </SelectTrigger>
            <SelectContent>
              {files.map((file) => (
                <SelectItem key={file.id} value={file.id}>
                  {file.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            className="w-full"
            disabled={!selectedEvidenceId}
            onClick={async () => {
              await onLink(selectedEvidenceId);
              setSelectedEvidenceId('');
              toast({ title: 'Evidence linked', description: `Linked to Clause ${clause.clause_no}` });
            }}
          >
            <Paperclip className="mr-2 h-4 w-4" />
            Attach
          </Button>
        </div>

        <div className="space-y-2">
          <Label>Upload New Evidence</Label>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(event) => handleUpload(event.target.files?.[0] || null)}
          />
          <Button size="sm" variant="outline" className="w-full" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
            <Upload className="mr-2 h-4 w-4" />
            {uploading ? 'Uploading...' : 'Upload and Link'}
          </Button>
        </div>

        <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
          Evidence files stay in the central Evidence Vault. Tax Audit stores only clause-level links and workpaper references.
        </div>
      </div>
    </div>
  );
}

function TaxAuditPageHeader({
  setup,
  onRefreshPrefill,
  onOpenReviewQueue,
}: {
  setup: TaxAuditSetup;
  onRefreshPrefill: () => Promise<void>;
  onOpenReviewQueue: () => void;
}) {
  const selectedReportForm = setup?.form_type || (toBool(setup?.books_audited_under_other_law) ? '3CA' : '3CB');
  const statutoryVersionWarning = getTaxAuditStatutoryVersionWarning(setup?.assessment_year);

  return (
    <PageHeader
      title="Tax Audit"
      actions={
        <>
          <Button variant="outline" size="sm" onClick={onRefreshPrefill}>
            <RefreshCw className="h-4 w-4" />
            Refresh Prefill
          </Button>
          <Button variant="outline" size="sm" onClick={onOpenReviewQueue}>
            <ShieldCheck className="h-4 w-4" />
            Review Queue
          </Button>
        </>
      }
    >
      <Chip tone="info" className="bg-[#EAF1FB] text-[#164585]">Form {selectedReportForm} + 3CD</Chip>
      {statutoryVersionWarning && <Chip tone="warning" className="bg-[#FEF3C7] text-[#92400E]">● AY review required</Chip>}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label="About this module">
            <Info className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 space-y-1 p-3 text-sm">
          <p className="font-semibold">{TAX_AUDIT_BETA_LABEL}</p>
          <p className="text-muted-foreground">Income-tax Act, 1961</p>
          <p className="text-muted-foreground">Rule 6G</p>
        </PopoverContent>
      </Popover>
    </PageHeader>
  );
}

function TaxAuditOverview({
  setup,
  acceptanceCheck,
  complianceSummary,
  summary,
  progress,
  saving,
  currentUserName,
  onSaveAcknowledgement,
  onOpenReviewQueue,
}: {
  setup: TaxAuditSetup;
  acceptanceCheck: TaxAuditAcceptanceCheck | null;
  complianceSummary: ReturnType<typeof summarizeTaxAuditComplianceTracker>;
  summary: TaxAuditSummary;
  progress: number;
  saving: boolean;
  currentUserName?: string | null;
  onSaveAcknowledgement: (updates: Partial<TaxAuditSetup>) => Promise<unknown>;
  onOpenReviewQueue: () => void;
}) {
  const statutoryVersionWarning = getTaxAuditStatutoryVersionWarning(setup.assessment_year);
  const expectedEvidenceClauses = FORM_3CD_CLAUSES.filter((clause) => clause.requiresEvidence).length;
  const movedClauses = summary.prepared + summary.reviewed + summary.approved;
  const workflowItems = [
    {
      label: 'Setup',
      value: setup.form_type && setup.assessment_year ? 'Ready' : 'Incomplete',
      detail: `Form ${setup.form_type || '-'} + 3CD - AY ${setup.assessment_year || '-'}`,
      tone: setup.form_type && setup.assessment_year ? 'success' : 'warning',
    },
    {
      label: 'Applicability',
      value: setup.applicability_result || 'Not assessed',
      detail: setup.applicability_reason || 'Recalculate setup to confirm result',
      tone: setup.applicability_result === 'Applicable' ? 'success' : 'warning',
    },
    {
      label: 'Acceptance',
      value: acceptanceStatusLabel[acceptanceCheck?.overall_status || 'not_started'],
      detail: 'Eligibility and professional acceptance',
      tone: acceptanceCheck?.overall_status === 'completed' ? 'success' : 'warning',
    },
    {
      label: 'Clause Review',
      value: `${movedClauses}/${summary.totalClauses}`,
      detail: `${summary.needsInput} need input - ${summary.conflicts} conflicts`,
      tone: progress === 100 ? 'success' : summary.needsInput > 0 || summary.conflicts > 0 ? 'warning' : 'info',
    },
    {
      label: 'Evidence',
      value: `${summary.evidenceLinked}/${expectedEvidenceClauses}`,
      detail: 'Linked evidence against evidence-expected clauses',
      tone: summary.evidenceLinked >= expectedEvidenceClauses ? 'success' : 'warning',
    },
    {
      label: 'Export',
      value: statutoryVersionWarning ? 'AY review' : 'Draft enabled',
      detail: statutoryVersionWarning || 'Statutory draft export available with readiness warnings',
      tone: statutoryVersionWarning ? 'warning' : 'info',
    },
  ] as const;
  const workflowToneClass = (tone: (typeof workflowItems)[number]['tone']) =>
    cn(
      tone === 'success' && 'border-success/40 bg-success-soft/40',
      tone === 'warning' && 'border-warning/40 bg-warning-soft/40',
      tone === 'info' && 'border-info/40 bg-info-soft/40'
    );
  const diagnostics = [
    { label: 'Tax Audit module', value: TAX_AUDIT_BETA_LABEL },
    { label: 'Statutory scope', value: TAX_AUDIT_STATUTORY_SCOPE_LABEL },
    { label: 'Workflow phase', value: TAX_AUDIT_PHASE_LABEL },
    { label: 'Build mode', value: import.meta.env.MODE || 'production' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className={cn('grid shrink-0 items-stretch gap-3', statutoryVersionWarning && 'lg:grid-cols-2')}>
        <Callout className="ta-banner border border-[#BFD4F2] bg-[#EAF1FB] py-2.5 text-[13px] text-[#164585]">
          <span className="font-semibold">{TAX_AUDIT_BETA_LABEL} - {TAX_AUDIT_PHASE_LABEL}. </span>
          Beta version for pilot testing. This tool assists in tax audit documentation and review. It does not replace the auditor&apos;s professional judgment or responsibility.
        </Callout>
        {statutoryVersionWarning && (
          <Callout tone="warning" className="ta-banner border border-[#FDE68A] bg-[#FFF8E6] py-2.5 text-[13px] text-[#92400E]">{statutoryVersionWarning}</Callout>
        )}
      </div>

      <div className="grid shrink-0 grid-cols-4 gap-2 min-[1200px]:grid-cols-8">
        <MetricCard
          label="Applicability"
          value={setup.applicability_result || 'Not assessed'}
          detail={setup.form_type ? `Form ${setup.form_type} + 3CD` : 'Report form pending'}
          icon={ShieldCheck}
          tone={setup.applicability_result === 'Applicable' ? 'success' : 'warning'}
        />
        <MetricCard
          label="Acceptance"
          value={acceptanceStatusLabel[acceptanceCheck?.overall_status || 'not_started']}
          detail="Eligibility checklist"
          icon={ClipboardCheck}
          tone={acceptanceCheck?.overall_status === 'completed' ? 'success' : 'warning'}
        />
        <MetricCard
          label="Compliance Tracker"
          value={complianceSummary.badge}
          detail={complianceSummary.warnings.length > 0 ? `${complianceSummary.warnings.length} warning(s)` : 'Specified date, filing and UDIN'}
          icon={FileCheck}
          tone={complianceSummary.completed ? 'success' : 'warning'}
        />
        <MetricCard
          label="Clause Progress"
          value={`${progress}%`}
          detail={`${summary.prepared + summary.reviewed + summary.approved} of ${summary.totalClauses} clauses moved from draft`}
          icon={FileSpreadsheet}
          tone={progress === 100 ? 'success' : 'info'}
          footer={<Progress value={progress} className="mt-1.5 h-1.5" aria-label="3CD Review Progress" />}
        />
        <MetricCard
          label="Needs Input"
          value={summary.needsInput}
          detail="Missing or manual clauses"
          icon={AlertCircle}
          tone={summary.needsInput > 0 ? 'warning' : 'success'}
          onClick={onOpenReviewQueue}
        />
        <MetricCard
          label="Source Conflicts"
          value={summary.conflicts}
          detail="Requires source review"
          icon={ShieldCheck}
          tone={summary.conflicts > 0 ? 'warning' : 'success'}
          onClick={onOpenReviewQueue}
        />
        <MetricCard
          label="Evidence Linked"
          value={summary.evidenceLinked}
          detail="Clause workpapers attached"
          icon={Paperclip}
          tone="info"
        />
        <MetricCard
          label="Auditor Remarks"
          value={summary.qualifications}
          detail="Qualification or observation flags"
          icon={ClipboardCheck}
          tone={summary.qualifications > 0 ? 'warning' : 'default'}
          onClick={onOpenReviewQueue}
        />
      </div>

      <div className="grid shrink-0 content-start items-start gap-3 lg:grid-cols-[minmax(0,1fr)_clamp(340px,40%,540px)]">
        <ProfessionalResponsibilityPanel
          setup={setup}
          saving={saving}
          currentUserName={currentUserName}
          onSave={onSaveAcknowledgement}
        />

        <div className="flex min-w-0 flex-col gap-3">
          <Panel className="shrink-0">
            <PanelHeader icon={AlertCircle} tone="warning" title="Known Limitations" className="py-2.5" />
            <div className="space-y-1 px-4 py-3 text-[13px] text-muted-foreground">
              <ul className="list-disc space-y-0.5 pl-4">
                {TAX_AUDIT_KNOWN_LIMITATIONS.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <div className="!mt-2 rounded-xl border border-[#FDE68A] bg-[#FFF8E6] px-3 py-2 text-[#92400E]">
                Pilot users should avoid using confidential client data unless specifically permitted by ICAI or their firm. For pilot testing, use dummy data or anonymised data where possible.
              </div>
            </div>
          </Panel>

          <CollapsedCard icon={ClipboardCheck} title="CA Workflow Snapshot" hint="Setup, applicability, acceptance, clause review, evidence, export">
            <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
              {workflowItems.map((item) => (
                <div key={item.label} className={cn('rounded-md border px-3 py-2', workflowToneClass(item.tone))}>
                  <p className="text-[11.5px] font-semibold uppercase text-muted-foreground">{item.label}</p>
                  <p className="text-sm font-semibold">{item.value}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground" title={item.detail}>
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </CollapsedCard>

          <CollapsedCard icon={Settings} title="Pilot Diagnostics" hint="Module, statutory scope, workflow phase, build mode">
            <div className="space-y-2 text-sm">
              {diagnostics.map((item) => (
                <div key={item.label} className="flex items-start justify-between gap-3 rounded-md border bg-muted/20 px-3 py-1.5">
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="text-right font-medium">{item.value}</span>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Local data location and Electron runtime details are available in the packaged application diagnostics where exposed by the desktop shell.
              </p>
            </div>
          </CollapsedCard>
        </div>
      </div>
    </div>
  );
}

function CollapsedCard({ icon, title, hint, children }: { icon: LucideIcon; title: string; hint: string; children: ReactNode }) {
  return (
    <Collapsible className="shrink-0">
      <Panel>
        <CollapsibleTrigger asChild>
          <button type="button" className="ta-collapsed group flex w-full items-center gap-3 px-4 text-left">
            <IconTile icon={icon} tone="info" />
            <span className="shrink-0 text-base font-semibold">{title}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={hint}>{hint}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t px-4 py-3">{children}</CollapsibleContent>
      </Panel>
    </Collapsible>
  );
}

function ClauseWorkspacePanel({
  selectedClause,
  selectedClauseKey,
  selectedStructuredTableKey,
  clausesByKey,
  evidenceLinks,
  acceptanceCheck,
  onOpenClause,
  onUpdateClause,
  onUpdateClauseStatus,
  onLinkEvidence,
  onUnlinkEvidence,
}: {
  selectedClause: TaxAuditClauseResponse | undefined;
  selectedClauseKey: string;
  selectedStructuredTableKey?: string;
  clausesByKey: Map<string, TaxAuditClauseResponse>;
  evidenceLinks: ReturnType<typeof useTaxAudit>['evidenceLinks'];
  acceptanceCheck: TaxAuditAcceptanceCheck | null;
  onOpenClause: (clauseKey: string, tableKey?: string) => void;
  onUpdateClause: (clauseId: string, updates: Partial<TaxAuditClauseResponse>) => Promise<void>;
  onUpdateClauseStatus: (clauseId: string, status: TaxAuditReviewStatus, options?: { unlockReason?: string }) => Promise<void>;
  onLinkEvidence: (clause: TaxAuditClauseResponse, evidenceFileId: string) => Promise<void>;
  onUnlinkEvidence: (linkId: string) => Promise<void>;
}) {
  const [evidencePaneOpen, setEvidencePaneOpen] = useState(true);
  const leftPanel = usePanelWidth('clauseList', defaultLeftWidth);
  const rightPanel = usePanelWidth('clauseEvidence', 300, { max: PANEL_MAX_RIGHT });
  const clauseGridRef = useRef<HTMLDivElement>(null);
  const clauseRoom = () => {
    const width = clauseGridRef.current?.clientWidth ?? 0;
    const threeColumns = typeof window !== 'undefined' && window.innerWidth >= 1280;
    return { width, threeColumns };
  };
  const evidenceShown = evidencePaneOpen && !rightPanel.collapsed;
  const linkedEvidenceCount = selectedClause
    ? evidenceLinks.filter((link) => link.clause_response_id === selectedClause.id).length
    : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {acceptanceCheck?.overall_status !== 'completed' && (
        <Callout tone="warning" className="shrink-0 py-2">
          Acceptance checklist is not completed. Clause work remains available.
        </Callout>
      )}
      <div
        ref={clauseGridRef}
        className={cn(
          'grid min-h-0 flex-1 gap-3 overflow-y-auto scrollbar-thin lg:grid-cols-[var(--ta-left)_minmax(0,1fr)] lg:grid-rows-[minmax(520px,1fr)_auto] xl:grid-rows-[minmax(0,1fr)] xl:overflow-hidden',
          evidencePaneOpen ? 'xl:grid-cols-[var(--ta-left)_minmax(0,1fr)_var(--ta-right)]' : 'xl:grid-cols-[var(--ta-left)_minmax(0,1fr)_56px]'
        )}
        style={{ ['--ta-left' as string]: `${leftPanel.width}px`, ['--ta-right' as string]: `${rightPanel.width}px` }}
      >
        <div className="relative h-full min-h-[360px] lg:row-span-2 xl:row-span-1 xl:min-h-0">
          <ClauseNavigator
            selectedKey={selectedClause?.clause_key || selectedClauseKey}
            selectedStructuredTableKey={selectedStructuredTableKey}
            clausesByKey={clausesByKey}
            evidenceLinks={evidenceLinks}
            onSelect={onOpenClause}
            collapsed={leftPanel.collapsed}
          />
          <PanelResizeHandle
            className="max-lg:hidden"
            maxAllowed={() => {
              const { width, threeColumns } = clauseRoom();
              return width - (threeColumns ? (evidencePaneOpen ? rightPanel.width : 56) + 12 : 0) - 12 - CENTRE_MIN;
            }}
            width={leftPanel.width}
            onChange={(value) => leftPanel.setWidth(value, false)}
            onCommit={leftPanel.setWidth}
            onReset={leftPanel.reset}
          />
        </div>
        {selectedClause ? (
          <>
            <div className="min-h-[420px] xl:min-h-0">
              <ClauseEditor
                  clause={selectedClause}
                  activeStructuredTableKey={selectedStructuredTableKey}
                  onUpdate={(updates) => onUpdateClause(selectedClause.id, updates)}
                  onStatus={(status, options) => onUpdateClauseStatus(selectedClause.id, status, options)}
                />
            </div>
            <div className="relative min-h-[320px] lg:col-start-2 xl:col-start-auto xl:min-h-0">
              {evidencePaneOpen && (
                <PanelResizeHandle
                  className="max-xl:hidden"
                  edge="left"
                  max={PANEL_MAX_RIGHT}
                  maxAllowed={() => clauseRoom().width - leftPanel.width - 24 - CENTRE_MIN}
                  label="Resize evidence panel"
                  width={rightPanel.width}
                  onChange={(value) => rightPanel.setWidth(value, false)}
                  onCommit={rightPanel.setWidth}
                  onReset={rightPanel.reset}
                />
              )}
              {evidenceShown ? (
                <EvidenceRail
                  clause={selectedClause}
                  evidenceLinks={evidenceLinks}
                  onLink={(evidenceFileId) => onLinkEvidence(selectedClause, evidenceFileId)}
                  onUnlink={onUnlinkEvidence}
                  onCollapse={() => setEvidencePaneOpen(false)}
                />
              ) : (
                <div className="flex h-full flex-col items-center gap-3 rounded-md border bg-background p-2">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    onClick={() => {
                      setEvidencePaneOpen(true);
                      if (rightPanel.collapsed) rightPanel.reset();
                    }}
                    title="Expand evidence pane"
                  >
                    <PanelRightOpen className="h-4 w-4" />
                  </Button>
                  <div className="flex flex-col items-center gap-1 text-muted-foreground">
                    <Paperclip className="h-4 w-4" />
                    <Badge variant={linkedEvidenceCount > 0 ? 'default' : 'outline'} className="px-1.5 text-[10px]">
                      {linkedEvidenceCount}
                    </Badge>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-md border p-6 text-sm text-muted-foreground">No clause selected.</div>
        )}
      </div>
    </div>
  );
}

const readinessSeverityLabel: Record<TaxAuditReadinessSeverity, string> = {
  critical: 'Critical',
  review_required: 'Review Required',
  advisory: 'Advisory',
};

const readinessCheckStatusLabel: Record<TaxAuditReadinessCheckStatus, string> = {
  complete: 'Complete',
  needs_review: 'Needs Review',
  missing: 'Pending',
};

const readinessSeverityClass = (severity: TaxAuditReadinessSeverity) =>
  cn(
    'text-[11px]',
    severity === 'critical' && 'border-red-300 bg-red-50 text-red-700',
    severity === 'review_required' && 'border-amber-300 bg-amber-50 text-amber-700',
    severity === 'advisory' && 'border-blue-300 bg-blue-50 text-blue-700'
  );

const readinessStatusClass = (status: TaxAuditReadinessCheckStatus) =>
  cn(
    'text-[11px]',
    status === 'complete' && 'border-emerald-300 bg-emerald-50 text-emerald-700',
    status === 'needs_review' && 'border-amber-300 bg-amber-50 text-amber-700',
    status === 'missing' && 'border-red-300 bg-red-50 text-red-700'
  );

function ReportReadinessPanel({
  readiness,
  onOpenAction,
}: {
  readiness: ReturnType<typeof buildTaxAuditReportReadiness>;
  onOpenAction: (action?: TaxAuditReadinessAttentionItem['action']) => void;
}) {
  const levelClass = cn(
    'rounded-[10px] border px-4 py-3',
    readiness.level === 'ready' && 'border-emerald-200 bg-emerald-50/60',
    readiness.level === 'needs_review' && 'border-amber-200 bg-amber-50/60',
    readiness.level === 'not_ready' && 'border-red-200 bg-red-50/60'
  );

  return (
    <div className="space-y-3">
      <div className={levelClass}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-medium uppercase text-muted-foreground">Report Readiness</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <p className="text-2xl font-semibold">{readiness.label}</p>
              <Badge variant="outline" className={readinessSeverityClass(readiness.level === 'not_ready' ? 'critical' : readiness.level === 'needs_review' ? 'review_required' : 'advisory')}>
                Readiness status
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{readiness.reason}</p>
          </div>
          <div className="grid min-w-[280px] grid-cols-3 gap-2 text-center">
            <div className="rounded-md border bg-background/70 p-2">
              <p className="text-xl font-semibold">{readiness.criticalCount}</p>
              <p className="text-[11px] uppercase text-muted-foreground">Critical Items</p>
            </div>
            <div className="rounded-md border bg-background/70 p-2">
              <p className="text-xl font-semibold">{readiness.reviewRequiredCount}</p>
              <p className="text-[11px] uppercase text-muted-foreground">Review Required</p>
            </div>
            <div className="rounded-md border bg-background/70 p-2">
              <p className="text-xl font-semibold">{readiness.advisoryCount}</p>
              <p className="text-[11px] uppercase text-muted-foreground">Advisory</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {readiness.sections.map((section) => (
          <div key={section.title} className="rounded-[10px] border bg-card p-3 shadow-sm">
            <p className="text-sm font-semibold">{section.title}</p>
            <div className="mt-3 space-y-2">
              {section.checks.map((check) => (
                <button
                  key={`${section.title}-${check.label}`}
                  type="button"
                  className={cn(
                    'flex w-full items-start justify-between gap-3 rounded-md border p-2 text-left text-sm',
                    check.action && 'hover:bg-muted/40'
                  )}
                  onClick={() => check.action && onOpenAction(check.action)}
                  disabled={!check.action}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{check.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{check.detail}</p>
                  </div>
                  <Badge variant="outline" className={readinessStatusClass(check.status)}>
                    {readinessCheckStatusLabel[check.status]}
                  </Badge>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-[10px] border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Report-Level Attention Items</p>
            <p className="text-xs text-muted-foreground">Open items that should be resolved or documented before report preparation.</p>
          </div>
          <Badge variant="outline">{readiness.attentionItems.length} item(s)</Badge>
        </div>
        <div className="mt-3 overflow-hidden rounded-md border">
          <div className="grid grid-cols-[110px_minmax(60px,1.2fr)_96px_120px_minmax(60px,1.4fr)_64px] gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
            <span>Area</span>
            <span>Item</span>
            <span>Severity</span>
            <span>Status</span>
            <span>Suggested Action</span>
            <span>Open</span>
          </div>
          {readiness.attentionItems.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">No report-level attention items.</div>
          ) : (
            readiness.attentionItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn(
                  'grid w-full grid-cols-[110px_minmax(60px,1.2fr)_96px_120px_minmax(60px,1.4fr)_64px] items-center gap-2 border-b px-3 py-2 text-left text-sm',
                  item.action && 'hover:bg-muted/40'
                )}
                onClick={() => item.action && onOpenAction(item.action)}
                disabled={!item.action}
              >
                <span className="break-words">{item.area}</span>
                <span className="break-words">{item.item}</span>
                <span>
                  <Badge variant="outline" className={readinessSeverityClass(item.severity)}>
                    {readinessSeverityLabel[item.severity]}
                  </Badge>
                </span>
                <span className="break-words text-xs text-muted-foreground">{item.status}</span>
                <span className="break-words text-xs">{item.suggestedAction}</span>
                <span className="flex items-center justify-between text-xs text-muted-foreground">
                  {item.action ? 'Open' : '-'}
                  {item.action && <ArrowRight className="h-4 w-4" />}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const paragraphLines = (text: string, options?: { bold?: boolean; size?: number }) => {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const usefulLines = lines.length > 0 ? lines : [''];
  return usefulLines.map(
    (line) =>
      new Paragraph({
        spacing: { after: 80 },
        children: [new TextRun({ text: line, bold: options?.bold, size: options?.size || 20 })],
      })
  );
};

const tableCell = (text: string, width: number, options?: { bold?: boolean }) =>
  new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    children: paragraphLines(text, { bold: options?.bold }),
  });

const sectionHeading = (text: string) =>
  new Paragraph({
    spacing: { before: 160, after: 80 },
    children: [new TextRun({ text, bold: true, size: 22 })],
  });

const buildForm3CDWordDocument = (form: TaxAuditForm3CDExport) =>
  new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 80 },
            children: [new TextRun({ text: form.heading, bold: true, size: 28 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            children: [new TextRun({ text: form.statutoryReference, size: 20 })],
          }),
          ...paragraphLines(`Draft review note: ${form.draftNotice}`, { size: 18 }),
          sectionHeading(form.assesseeDetailsHeading),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              ['Name of assessee', form.assessee.name],
              ['PAN / Aadhaar', form.assessee.pan],
              ['Address', form.assessee.address],
              ['Status', form.assessee.status],
              ['Previous year', form.assessee.previousYear],
              ['Assessment year', form.assessee.assessmentYear],
              ['Report form', form.assessee.formType],
            ].map(
              ([label, value]) =>
                new TableRow({
                  children: [tableCell(label, 28, { bold: true }), tableCell(value, 72)],
                })
            ),
          }),
          sectionHeading(form.particularsHeading),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                tableHeader: true,
                children: [
                  tableCell('Clause', 10, { bold: true }),
                  tableCell('Particulars required', 30, { bold: true }),
                  tableCell('Details furnished', 60, { bold: true }),
                ],
              }),
              ...form.rows.map(
                (row) =>
                  new TableRow({
                    children: [
                      tableCell(row.clauseNo, 10),
                      tableCell(row.title, 30),
                      tableCell(formatTaxAuditForm3CDClauseDetails(row), 60),
                    ],
                  })
              ),
            ],
          }),
          new Paragraph({
            spacing: { before: 180 },
            children: [
              new TextRun({
                text: `Generated from ICAI VERA Tax Audit module on ${new Date(form.generatedAt).toLocaleString('en-IN')}. Draft for professional review only.`,
                italics: true,
                size: 18,
              }),
            ],
          }),
        ],
      },
    ],
  });

const buildForm3CDExcelWorkbook = (form: TaxAuditForm3CDExport) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ICAI VERA';
  workbook.created = new Date(form.generatedAt);

  const summary = workbook.addWorksheet('Form 3CD Summary');
  summary.addRows([
    [form.heading],
    [form.statutoryReference],
    ['Draft review note', form.draftNotice],
    [],
    [form.assesseeDetailsHeading],
    ['Name of assessee', form.assessee.name],
    ['PAN / Aadhaar', form.assessee.pan],
    ['Address', form.assessee.address],
    ['Status', form.assessee.status],
    ['Previous year', form.assessee.previousYear],
    ['Assessment year', form.assessee.assessmentYear],
    ['Report form', form.assessee.formType],
    ['Generated at', new Date(form.generatedAt).toLocaleString('en-IN')],
  ]);
  summary.getColumn(1).width = 26;
  summary.getColumn(2).width = 80;

  const clauses = workbook.addWorksheet('Form 3CD Clauses');
  clauses.columns = [
    { header: 'Clause', key: 'clauseNo', width: 12 },
    { header: 'Particulars required', key: 'title', width: 44 },
    { header: 'Details furnished', key: 'particulars', width: 90 },
    { header: 'Review status', key: 'reviewStatus', width: 18 },
    { header: 'Qualification / Observation', key: 'qualificationOrObservation', width: 50 },
    { header: 'Working reference', key: 'workpaperReference', width: 24 },
  ];
  clauses.getRow(1).font = { bold: true };
  form.rows.forEach((row) =>
    clauses.addRow({
      ...row,
      particulars: row.particulars,
      qualificationOrObservation: row.qualificationOrObservation || '',
    })
  );
  clauses.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true };
  });

  return workbook;
};

const buildForm3CDPdf = (form: TaxAuditForm3CDExport) => {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxWidth = pageWidth - margin * 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(form.heading, pageWidth / 2, 42, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(doc.splitTextToSize(form.statutoryReference, maxWidth), margin, 62);
  doc.setFont('helvetica', 'bold');
  doc.text('Draft review note', margin, 86);
  doc.setFont('helvetica', 'normal');
  doc.text(doc.splitTextToSize(form.draftNotice, maxWidth), margin, 100);

  autoTable(doc, {
    startY: 132,
    body: [
      [form.assesseeDetailsHeading, ''],
      ['Name of assessee', form.assessee.name],
      ['PAN / Aadhaar', form.assessee.pan],
      ['Address', form.assessee.address],
      ['Status', form.assessee.status],
      ['Previous year', form.assessee.previousYear],
      ['Assessment year', form.assessee.assessmentYear],
      ['Report form', form.assessee.formType],
    ],
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 4, valign: 'top' },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 140 }, 1: { cellWidth: maxWidth - 140 } },
  });

  autoTable(doc, {
    startY: ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 132) + 16,
    head: [['Clause', 'Particulars required', 'Details furnished']],
    body: form.rows.map((row) => [row.clauseNo, row.title, formatTaxAuditForm3CDClauseDetails(row)]),
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 4, valign: 'top', overflow: 'linebreak' },
    headStyles: { fillColor: [230, 230, 230], textColor: [20, 20, 20] },
    columnStyles: {
      0: { cellWidth: 44, halign: 'center' },
      1: { cellWidth: 170 },
      2: { cellWidth: maxWidth - 214 },
    },
    didDrawPage: () => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(7);
      doc.text(`Generated ${new Date(form.generatedAt).toLocaleString('en-IN')} - Draft for professional review only`, margin, pageHeight - 18);
    },
  });

  return doc;
};

function ReviewSummaryPanel({
  setup,
  clientName,
  acceptanceCheck,
  complianceTracker,
  clausesByKey,
  evidenceLinks,
  onOpenClause,
  onOpenReadinessAction,
}: {
  setup: TaxAuditSetup;
  clientName?: string | null;
  acceptanceCheck: TaxAuditAcceptanceCheck | null;
  complianceTracker: TaxAuditComplianceTracker;
  clausesByKey: Map<string, TaxAuditClauseResponse>;
  evidenceLinks: ReturnType<typeof useTaxAudit>['evidenceLinks'];
  onOpenClause: (clauseKey: string) => void;
  onOpenReadinessAction: (action?: TaxAuditReadinessAttentionItem['action']) => void;
}) {
  const { toast } = useToast();
  const [filter, setFilter] = useState<ReviewSummaryFilter>('all');
  const [search, setSearch] = useState('');
  const [summarySection, setSummarySection] = useState<'readiness' | 'clauses' | 'pack' | 'export'>('readiness');
  const [reportPackPreviewOpen, setReportPackPreviewOpen] = useState(false);
  const [reportPackMarkdown, setReportPackMarkdown] = useState('');
  const [reportPackGeneratedAt, setReportPackGeneratedAt] = useState('');
  const [form3CDGeneratedAt, setForm3CDGeneratedAt] = useState('');

  const rows = useMemo(() => buildTaxAuditReviewSummaryRows(clausesByKey, evidenceLinks), [clausesByKey, evidenceLinks]);
  const counts = useMemo(() => buildTaxAuditReviewSummaryCounts(rows), [rows]);
  const readiness = useMemo(
    () =>
      buildTaxAuditReportReadiness({
        setup,
        clientName,
        acceptanceCheck,
        complianceTracker,
        reviewRows: rows,
        reviewCounts: counts,
      }),
    [acceptanceCheck, clientName, complianceTracker, counts, rows, setup]
  );
  const normalizedSearch = search.trim().toLowerCase();
  const statutoryVersionWarning = getTaxAuditStatutoryVersionWarning(setup.assessment_year);
  const statutoryExportWarning =
    readiness.level === 'ready'
      ? ''
      : `${readiness.label}: ${readiness.criticalCount} critical, ${readiness.reviewRequiredCount} review required and ${readiness.advisoryCount} advisory item(s) remain. Export is allowed, but the Form 3CD draft should not be treated as final until these are resolved or documented.`;

  const warnBeforeStatutoryExport = () => {
    const warning = [statutoryVersionWarning, statutoryExportWarning].filter(Boolean).join(' ');
    if (!warning) return;
    toast({
      title: 'Form 3CD readiness warning',
      description: warning,
      variant: readiness.level === 'not_ready' || statutoryVersionWarning ? 'destructive' : 'default',
    });
  };

  const generateReportPackMarkdown = () => {
    const generatedAt = new Date().toISOString();
    const pack = buildTaxAuditReportPack({
      setup,
      clientName,
      acceptanceCheck,
      complianceTracker,
      clausesByKey,
      evidenceLinks,
      reviewRows: rows,
      reviewCounts: counts,
      readiness,
      generatedAt,
    });
    const markdown = renderTaxAuditReportPackMarkdown(pack);
    setReportPackMarkdown(markdown);
    setReportPackGeneratedAt(generatedAt);
    return { markdown, generatedAt };
  };

  const previewReportPack = () => {
    generateReportPackMarkdown();
    setReportPackPreviewOpen(true);
  };

  const copyReportPack = async () => {
    const { markdown } = generateReportPackMarkdown();
    try {
      await navigator.clipboard.writeText(markdown);
      toast({ title: 'Working Paper Report Pack copied', description: 'The report pack summary was copied to the clipboard.' });
    } catch {
      setReportPackPreviewOpen(true);
      toast({ title: 'Copy unavailable', description: 'The report pack preview is open so the text can be selected manually.' });
    }
  };

  const downloadReportPack = () => {
    const { markdown, generatedAt } = generateReportPackMarkdown();
    const fileNameDate = generatedAt.slice(0, 19).replace(/[:T]/g, '-');
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tax-audit-working-paper-report-pack-${fileNameDate}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast({ title: 'Working Paper Report Pack downloaded', description: 'Markdown report pack was generated for review.' });
  };

  const buildCurrentForm3CD = () => {
    const generatedAt = new Date().toISOString();
    const form = buildTaxAuditForm3CDExport({
      setup,
      clientName,
      clausesByKey,
      generatedAt,
    });
    setForm3CDGeneratedAt(generatedAt);
    return form;
  };

  const downloadForm3CDWord = async () => {
    warnBeforeStatutoryExport();
    const form = buildCurrentForm3CD();
    const blob = await Packer.toBlob(buildForm3CDWordDocument(form));
    downloadBlob(blob, `${form.fileBaseName}.docx`);
    toast({ title: 'Form 3CD Word downloaded', description: 'Statutory Form 3CD draft generated for review.' });
  };

  const downloadForm3CDExcel = async () => {
    warnBeforeStatutoryExport();
    const form = buildCurrentForm3CD();
    const workbook = buildForm3CDExcelWorkbook(form);
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    downloadBlob(blob, `${form.fileBaseName}.xlsx`);
    toast({ title: 'Form 3CD Excel downloaded', description: 'Clause-wise Form 3CD workbook generated for review.' });
  };

  const downloadForm3CDPdf = () => {
    warnBeforeStatutoryExport();
    const form = buildCurrentForm3CD();
    buildForm3CDPdf(form).save(`${form.fileBaseName}.pdf`);
    toast({ title: 'Form 3CD PDF downloaded', description: 'Printable statutory Form 3CD draft generated for review.' });
  };

  const downloadForm3CDHtml = () => {
    warnBeforeStatutoryExport();
    const form = buildCurrentForm3CD();
    const blob = new Blob([renderTaxAuditForm3CDHtml(form)], { type: 'text/html;charset=utf-8' });
    downloadBlob(blob, `${form.fileBaseName}.html`);
    toast({ title: 'Form 3CD HTML downloaded', description: 'Printable HTML draft generated for review.' });
  };

  const filteredRows = useMemo(
    () =>
      rows.filter((row) => {
        if (normalizedSearch) {
          const haystack = `${row.clauseNo} ${row.clauseTitle}`.toLowerCase();
          if (!haystack.includes(normalizedSearch)) return false;
        }

        if (filter === 'all') return true;
        if (filter === 'not_started') return row.dataStatus === 'not_started';
        if (filter === 'needs_attention') return row.dataStatus === 'needs_attention';
        if (filter === 'in_progress') return row.dataStatus === 'in_progress';
        if (filter === 'prepared') return row.reviewStatus === 'prepared';
        if (filter === 'reviewed') return row.reviewStatus === 'reviewed';
        if (filter === 'approved') return row.reviewStatus === 'approved' || row.reviewStatus === 'locked';
        if (filter === 'has_evidence') return row.evidenceCount > 0;
        if (filter === 'has_remarks') return row.hasAdditionalParticulars || row.hasInternalRemarks;
        if (filter === 'has_qualification') return row.hasObservation;
        return true;
      }),
    [filter, normalizedSearch, rows]
  );

  const dataStatusLabel: Record<TaxAuditReviewDataStatus, string> = {
    not_started: 'Not started',
    in_progress: 'In progress',
    needs_attention: 'Needs attention',
    prepared: 'Prepared',
    reviewed: 'Reviewed',
    approved: 'Approved',
  };

  const dataStatusBadgeClass = (status: TaxAuditReviewDataStatus) =>
    cn(
      'text-[11px]',
      status === 'not_started' && 'border-slate-300 bg-slate-50 text-slate-700',
      status === 'in_progress' && 'border-blue-300 bg-blue-50 text-blue-700',
      status === 'needs_attention' && 'border-amber-300 bg-amber-50 text-amber-700',
      status === 'prepared' && 'border-emerald-300 bg-emerald-50 text-emerald-700',
      status === 'reviewed' && 'border-teal-300 bg-teal-50 text-teal-700',
      status === 'approved' && 'border-violet-300 bg-violet-50 text-violet-700'
    );

  const filterButtons: Array<{ key: ReviewSummaryFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: counts.totalActiveClauses },
    { key: 'not_started', label: 'Not started', count: counts.notStarted },
    { key: 'needs_attention', label: 'Needs attention', count: counts.needsAttention },
    { key: 'in_progress', label: 'In progress', count: counts.inProgress },
    { key: 'prepared', label: 'Prepared', count: counts.prepared },
    { key: 'reviewed', label: 'Reviewed', count: counts.reviewed },
    { key: 'approved', label: 'Approved', count: counts.approved },
    { key: 'has_evidence', label: 'Has evidence', count: counts.clausesWithEvidence },
    { key: 'has_remarks', label: 'Has remarks', count: rows.filter((row) => row.hasAdditionalParticulars || row.hasInternalRemarks).length },
    { key: 'has_qualification', label: 'Has qualification', count: counts.clausesWithQualification },
  ];

  const summarySections: Array<{ key: 'readiness' | 'clauses' | 'pack' | 'export'; label: string; badge?: string }> = [
    { key: 'readiness', label: 'Report readiness', badge: readiness.label },
    { key: 'clauses', label: 'Clause review', badge: String(counts.totalActiveClauses) },
    { key: 'pack', label: 'Working Paper Report Pack' },
    { key: 'export', label: 'Statutory Form 3CD Export' },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-4">
        <MetricCard label="Overall status" value={readiness.label} detail="Report readiness" tone={readiness.level === 'ready' ? 'success' : 'warning'} onClick={() => setSummarySection('readiness')} />
        <MetricCard label="Items pending" value={readiness.criticalCount + readiness.reviewRequiredCount} detail={`${readiness.criticalCount} critical, ${readiness.reviewRequiredCount} review required`} tone={readiness.criticalCount + readiness.reviewRequiredCount > 0 ? 'warning' : 'success'} onClick={() => setSummarySection('readiness')} />
        <MetricCard label="Open remarks" value={counts.clausesWithQualification} detail="Clauses with qualification / observation" tone={counts.clausesWithQualification > 0 ? 'warning' : 'default'} onClick={() => { setFilter('has_qualification'); setSummarySection('clauses'); }} />
        <MetricCard label="Evidence coverage" value={`${counts.clausesWithEvidence} / ${counts.totalActiveClauses}`} detail="Clauses with evidence / active clauses" onClick={() => { setFilter('has_evidence'); setSummarySection('clauses'); }} />
      </div>

      <div className="ta-summary-bench grid min-h-0 flex-1 gap-3 lg:grid-cols-[220px_minmax(0,1fr)]">
        <Panel className="min-h-0 overflow-hidden">
          <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sections</p>
          <nav aria-label="Review Summary sections" className="ta-scroll min-h-0 flex-1 pb-2">
            {summarySections.map((item) => (
              <button key={item.key} type="button" aria-current={summarySection === item.key ? 'true' : undefined} onClick={() => setSummarySection(item.key)} className="ta-row !px-4 !py-2">
                <span className={cn('min-w-0 flex-1 truncate text-sm font-medium', summarySection === item.key && 'font-semibold text-primary')} title={item.label}>{item.label}</span>
                {item.badge && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.badge}</span>}
              </button>
            ))}
          </nav>
        </Panel>

        <div className="ta-scroll min-h-0 space-y-3 pr-1" aria-label="Review Summary detail">
          {summarySection === 'readiness' && (
            <ReportReadinessPanel readiness={readiness} onOpenAction={onOpenReadinessAction} />
          )}
          {summarySection === 'pack' && (
            <Card className="rounded-[10px]">
        <CardHeader className="px-4 pb-2 pt-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 gap-3">
              <IconTile icon={FileText} tone="primary" />
              <div className="min-w-0">
              <CardTitle className="text-base">Working Paper Report Pack</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Generated for review from the current engagement setup, checklist, readiness, clause and evidence status.
              </p>
              {reportPackGeneratedAt && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Last generated: {formatDisplayDate(reportPackGeneratedAt, { time: true })}
                </p>
              )}
            </div>
              </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={previewReportPack}>
                Preview
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={copyReportPack}>
                <Copy className="mr-2 h-4 w-4" />
                Copy Summary
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={downloadReportPack}>
                <Download className="mr-2 h-4 w-4" />
                Download Markdown
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 px-4 pb-3 pt-0 md:grid-cols-4">
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs font-medium uppercase text-muted-foreground">Readiness</p>
            <p className="mt-1 text-sm font-semibold">{readiness.label}</p>
          </div>
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs font-medium uppercase text-muted-foreground">Active clauses</p>
            <p className="mt-1 text-sm font-semibold">{counts.totalActiveClauses}</p>
          </div>
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs font-medium uppercase text-muted-foreground">Review Required</p>
            <p className="mt-1 text-sm font-semibold">{readiness.reviewRequiredCount}</p>
          </div>
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="text-xs font-medium uppercase text-muted-foreground">Evidence / Working Reference</p>
            <p className="mt-1 text-sm font-semibold">{counts.clausesWithEvidence} clause(s)</p>
          </div>
        </CardContent>
      </Card>

          )}
          {summarySection === 'export' && (
            <Card className="rounded-[10px]">
        <CardHeader className="px-4 pb-2 pt-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 gap-3">
              <IconTile icon={Download} tone="primary" />
              <div className="min-w-0">
              <CardTitle className="text-base">Statutory Form 3CD Export</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Generate Form 3CD statement of particulars from the current setup and clause responses. Review before signing or portal upload.
              </p>
              {form3CDGeneratedAt && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Last generated: {formatDisplayDate(form3CDGeneratedAt, { time: true })}
                </p>
              )}
            </div>
              </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={downloadForm3CDWord}>
                <Download className="mr-2 h-4 w-4" />
                Word
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={downloadForm3CDExcel}>
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                Excel
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={downloadForm3CDPdf}>
                <Download className="mr-2 h-4 w-4" />
                PDF
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={downloadForm3CDHtml}>
                Printable HTML
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 px-4 pb-3 pt-0">
          {statutoryVersionWarning && (
            <Alert className="border-amber-200 bg-amber-50/70">
              <AlertCircle className="h-4 w-4 text-amber-700" />
              <AlertDescription className="text-amber-900">{statutoryVersionWarning}</AlertDescription>
            </Alert>
          )}
          {statutoryExportWarning && (
            <Alert variant={readiness.level === 'not_ready' ? 'destructive' : 'default'}>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{statutoryExportWarning}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-3 md:grid-cols-4">
            <div className="rounded-md border bg-muted/20 p-3">
              <p className="text-xs font-medium uppercase text-muted-foreground">Clauses exported</p>
              <p className="mt-1 text-sm font-semibold">{FORM_3CD_CLAUSES.length}</p>
            </div>
            <div className="rounded-md border bg-muted/20 p-3">
              <p className="text-xs font-medium uppercase text-muted-foreground">Report form</p>
              <p className="mt-1 text-sm font-semibold">Form {setup.form_type} + 3CD</p>
            </div>
            <div className="rounded-md border bg-muted/20 p-3">
              <p className="text-xs font-medium uppercase text-muted-foreground">Assessment year</p>
              <p className="mt-1 text-sm font-semibold">{setup.assessment_year || '-'}</p>
            </div>
            <div className="rounded-md border bg-muted/20 p-3">
              <p className="text-xs font-medium uppercase text-muted-foreground">Readiness</p>
              <p className="mt-1 text-sm font-semibold">{readiness.label}</p>
            </div>
          </div>
        </CardContent>
      </Card>

          )}
          {summarySection === 'clauses' && (
            <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <MetricCard label="Total active clauses" value={counts.totalActiveClauses} detail="Active Form 3CD clauses only" icon={FileSpreadsheet} onClick={() => setFilter('all')} />
        <MetricCard label="Not started" value={counts.notStarted} icon={ClipboardCheck} tone={counts.notStarted > 0 ? 'warning' : 'default'} onClick={() => setFilter('not_started')} />
        <MetricCard label="In progress" value={counts.inProgress} icon={RefreshCw} tone={counts.inProgress > 0 ? 'info' : 'default'} onClick={() => setFilter('in_progress')} />
        <MetricCard label="Needs attention" value={counts.needsAttention} icon={AlertCircle} tone={counts.needsAttention > 0 ? 'warning' : 'default'} onClick={() => setFilter('needs_attention')} />
        <MetricCard label="Prepared" value={counts.prepared} icon={FileCheck} tone={counts.prepared > 0 ? 'success' : 'default'} onClick={() => setFilter('prepared')} />
        <MetricCard label="Reviewed" value={counts.reviewed} icon={ClipboardCheck} tone={counts.reviewed > 0 ? 'success' : 'default'} onClick={() => setFilter('reviewed')} />
        <MetricCard label="Approved" value={counts.approved} icon={ShieldCheck} tone={counts.approved > 0 ? 'success' : 'default'} onClick={() => setFilter('approved')} />
        <MetricCard label="Clauses with evidence" value={counts.clausesWithEvidence} icon={Paperclip} onClick={() => setFilter('has_evidence')} />
        <MetricCard label="Clauses with internal remarks" value={counts.clausesWithInternalRemarks} icon={FileSpreadsheet} onClick={() => setFilter('has_remarks')} />
        <MetricCard label="Clauses with qualification / observation" value={counts.clausesWithQualification} icon={AlertCircle} tone={counts.clausesWithQualification > 0 ? 'warning' : 'default'} onClick={() => setFilter('has_qualification')} />
      </div>

      <div className="flex flex-col gap-3 rounded-[10px] border bg-card p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {filterButtons.map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={filter === item.key ? 'default' : 'outline'}
                className="h-8 gap-2"
                onClick={() => setFilter(item.key)}
              >
                {item.label}
                <Badge variant={filter === item.key ? 'secondary' : 'outline'} className="px-1.5 text-[10px]">
                  {item.count}
                </Badge>
              </Button>
            ))}
          </div>
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search clause number or title"
              className="h-9 pl-8"
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-md border">
          <div className="grid grid-cols-[56px_minmax(60px,1.5fr)_104px_56px_56px_96px_104px_84px_52px] gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
            <span>Clause No.</span>
            <span>Clause title</span>
            <span>Data status</span>
            <span>Warnings</span>
            <span>Evidence</span>
            <span>Review status</span>
            <span>Remarks</span>
            <span>Qualification</span>
            <span>Action</span>
          </div>
          {filteredRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">No clauses match the current filter.</div>
          ) : (
            filteredRows.map((row) => (
              <button
                key={row.clauseKey}
                type="button"
                onClick={() => onOpenClause(row.clauseKey)}
                className="grid w-full grid-cols-[56px_minmax(60px,1.5fr)_104px_56px_56px_96px_104px_84px_52px] items-center gap-2 border-b px-3 py-2 text-left text-sm hover:bg-muted/40"
              >
                <span className="font-mono text-xs">{row.clauseNo}</span>
                <span className="break-words">{row.clauseTitle}</span>
                <span>
                  <Badge variant="outline" className={dataStatusBadgeClass(row.dataStatus)}>
                    {dataStatusLabel[row.dataStatus]}
                  </Badge>
                </span>
                <span>
                  {row.warningCount > 0 ? (
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[11px] text-amber-700">
                      {row.warningCount}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </span>
                <span>
                  {row.evidenceCount > 0 ? (
                    <Badge variant="outline" className="text-[11px]">
                      {row.evidenceCount}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </span>
                <span>
                  <Badge variant="secondary" className="text-[11px]">
                    {reviewLabel[row.reviewStatus]}
                  </Badge>
                </span>
                <span className="flex flex-wrap gap-1">
                  {row.hasAdditionalParticulars && <Badge variant="outline" className="text-[10px]">Report</Badge>}
                  {row.hasInternalRemarks && <Badge variant="outline" className="text-[10px]">Internal</Badge>}
                  {!row.hasAdditionalParticulars && !row.hasInternalRemarks && <span className="text-muted-foreground">-</span>}
                </span>
                <span>
                  {row.hasObservation ? (
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[11px] text-amber-700">
                      Present
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </span>
                <span className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Open</span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </span>
              </button>
            ))
          )}
        </div>
      </div>
            </>
          )}
        </div>
      </div>

      <Dialog open={reportPackPreviewOpen} onOpenChange={setReportPackPreviewOpen}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Working Paper Report Pack Preview</DialogTitle>
            <DialogDescription>
              Markdown preview generated for internal review. This is not final statutory Form 3CD generation.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reportPackMarkdown}
            readOnly
            className="h-[60vh] resize-none font-mono text-xs"
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TaxAudit3CD() {
  const { currentEngagement } = useEngagement();
  const { profile } = useAuth();
  const { toast } = useToast();
  const {
    setup,
    acceptanceCheck,
    clauses,
    evidenceLinks,
    client,
    loading,
    saving,
    summary,
    updateSetup,
    saveAcceptanceCheck,
    refreshPrefill,
    updateClause,
    updateClauseStatus,
    linkEvidence,
    unlinkEvidence,
  } = useTaxAudit(currentEngagement);

  const governingActName = setup?.other_law_name || '';

  const [selectedClauseKey, setSelectedClauseKey] = useState('clause_1');
  const [selectedStructuredTableByClause, setSelectedStructuredTableByClause] = useState<Record<string, string>>({});
  const [reviewQueueOpen, setReviewQueueOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('clauses');

  const clausesByKey = useMemo(() => new Map(clauses.map((clause) => [clause.clause_key, clause])), [clauses]);
  const selectedClause = clausesByKey.get(selectedClauseKey) || clauses[0];
  const selectedStructuredTableKey =
    selectedStructuredTableByClause[selectedClauseKey] || getDefaultStructuredTableKey(selectedClauseKey);
  const progress = summary.totalClauses ? Math.round(((summary.prepared + summary.reviewed + summary.approved) / summary.totalClauses) * 100) : 0;
  const setupJson = parseJson<Record<string, unknown>>(setup?.setup_json, {});
  const complianceTracker = normalizeTaxAuditComplianceTracker(setupJson.complianceTracker);
  const complianceSummary = summarizeTaxAuditComplianceTracker(complianceTracker);
  const selectedReportForm = setup?.form_type || (toBool(setup?.books_audited_under_other_law) ? '3CA' : '3CB');
  const activeReportFormTab = selectedReportForm === '3CB' ? '3cb' : '3ca';
  const reportClauseObservations = useMemo(() => buildReportClauseObservations(clauses), [clauses]);
  const openClause = (clauseKey: string, tableKey?: string) => {
    const defaultTableKey = getDefaultStructuredTableKey(clauseKey);
    if (tableKey || defaultTableKey) {
      setSelectedStructuredTableByClause((prev) => ({
        ...prev,
        [clauseKey]: tableKey || prev[clauseKey] || defaultTableKey,
      }));
    }
    setSelectedClauseKey(clauseKey);
    setActiveTab('clauses');
  };
  const openReadinessAction = (action?: TaxAuditReadinessAttentionItem['action']) => {
    if (!action) return;
    if (action.target === 'clause') {
      if (action.clauseKey) {
        openClause(action.clauseKey);
      } else {
        setActiveTab('clauses');
      }
      return;
    }
    setActiveTab(action.target);
  };
  // Landing from Global Search: ?clause=<clause_key> opens that clause once the clauses are loaded, once per navigation.
  const location = useLocation();
  const clauseFromLink = paramFromLocation(location.search, 'clause');
  const clauseLanded = useRef('');
  const [clauseShown, setClauseShown] = useState('');
  // Once the landed clause is the one shown: open its auditor-remarks panel and bring it into view in the list.
  useEffect(() => {
    if (!clauseShown || activeTab !== 'clauses' || selectedClause?.clause_key !== clauseShown) return;
    setClauseShown('');
    const target = remarkTarget(searchFromLocation(location.search), selectedClause.auditor_remarks_html, selectedClause.qualification_text_html);
    window.dispatchEvent(new CustomEvent('tax-audit-open-remarks', { detail: { clauseKey: clauseShown, target } }));
    requestAnimationFrame(() => document.querySelector(`[data-clause-key="${clauseShown}"]`)?.scrollIntoView({ block: 'center' }));
    bringIntoView(() => document.querySelector(target === 'remarks' ? '[data-remarks-editor]' : '[data-qualification-editor]'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clauseShown, activeTab, selectedClause?.clause_key]);
  useEffect(() => {
    if (!clauseFromLink || loading || clauseLanded.current === location.key || !clauseToOpen(clauseFromLink, clausesByKey)) return;
    clauseLanded.current = location.key;
    openClause(clauseFromLink);
    setClauseShown(clauseFromLink);
  }, [location.key, clauseFromLink, loading, clausesByKey]);
  const openProgrammeTarget = (tab: TaxAuditProgrammeLinkedTab, clauseKey?: string) => {
    if (tab === 'clauses') {
      if (clauseKey) {
        openClause(clauseKey);
      } else {
        setActiveTab('clauses');
      }
      return;
    }
    setActiveTab(tab);
  };

  if (!currentEngagement) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold">Tax Audit</h1>
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>Please select an engagement before opening Tax Audit.</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (loading || !setup) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 w-full" />
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)_320px]">
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-[520px]" />
        </div>
      </div>
    );
  }

  const reviewQueue = clauses.filter(
    (clause) =>
      clause.prefill_status === 'needs_input' ||
      clause.prefill_status === 'source_conflict' ||
      clause.validation_status === 'warning' ||
      clause.validation_status === 'error' ||
      toBool(clause.qualification_required)
  );

  return (
    <VeraPage className="tax-audit-ui" data-screen={activeTab}>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
        <div className="ta-top">
          <TaxAuditPageHeader
            setup={setup}
            onRefreshPrefill={async () => {
              await refreshPrefill();
              toast({ title: 'Prefill refreshed', description: 'Draft clauses were refreshed from available source data.' });
            }}
            onOpenReviewQueue={() => setReviewQueueOpen(true)}
          />
          <TabScroller>
            <TabsList className="ta-tablist">
              <TabsTrigger value="overview" className={taxTab}>Overview</TabsTrigger>
              <TabsTrigger value="setup" className={taxTab}>Setup and Applicability</TabsTrigger>
              <TabsTrigger value="acceptance" className={taxTab}>Acceptance and Eligibility</TabsTrigger>
              <TabsTrigger value="compliance" className={taxTab}>Compliance Tracker</TabsTrigger>
              <TabsTrigger value="programme" className={taxTab}>Audit Programme</TabsTrigger>
              <TabsTrigger value="3ca3cb" className={taxTab}>3CA/3CB</TabsTrigger>
              <TabsTrigger value="clauses" className={taxTab}>3CD Clause Workspace</TabsTrigger>
              <TabsTrigger value="summary" className={taxTab}>Review Summary</TabsTrigger>
            </TabsList>
          </TabScroller>
        </div>

        <TabsContent value="overview" className={cn(fillContent, 'ta-pane ta-pane-scroll')}>
          <TaxAuditOverview
            setup={setup}
            acceptanceCheck={acceptanceCheck}
            complianceSummary={complianceSummary}
            summary={summary}
            progress={progress}
            saving={saving}
            currentUserName={profile?.full_name}
            onSaveAcknowledgement={updateSetup}
            onOpenReviewQueue={() => setReviewQueueOpen(true)}
          />
        </TabsContent>

        <TabsContent value="setup" className={cn(fillContent, 'ta-pane ta-pane-scroll')}>
          <SetupPanel setup={setup} saving={saving} onSave={updateSetup} client={client} />
        </TabsContent>

        <TabsContent value="acceptance" className={cn(fillContent, 'ta-pane ta-pane-fill')}>
          <AcceptanceChecklistPanel
            acceptanceCheck={acceptanceCheck}
            saving={saving}
            onSave={saveAcceptanceCheck}
          />
        </TabsContent>

        <TabsContent value="compliance" className={cn(fillContent, 'ta-pane ta-pane-scroll')}>
          <ComplianceTrackerPanel setup={setup} saving={saving} onSave={updateSetup} />
        </TabsContent>

        <TabsContent value="programme" className={cn(fillContent, 'ta-pane ta-pane-fill')}>
          <AuditProgrammePanel
            setup={setup}
            saving={saving}
            onSave={updateSetup}
            onNavigate={openProgrammeTarget}
          />
        </TabsContent>

        <TabsContent value="3ca3cb" className={cn(fillContent, 'ta-pane ta-pane-scroll')}>
          <Tabs value={activeReportFormTab} className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex shrink-0 flex-wrap items-center gap-3">
            <TabsList className={segmentedList}>
              <TabsTrigger value="3ca" className={segmentedTrigger} disabled={selectedReportForm !== '3CA'}>
                3CA
              </TabsTrigger>
              <TabsTrigger value="3cb" className={segmentedTrigger} disabled={selectedReportForm !== '3CB'}>
                3CB
              </TabsTrigger>
            </TabsList>
            <p className="text-xs text-muted-foreground">
              Enabled report form is based on the saved Audit Report Selection: Form {selectedReportForm} + 3CD.
            </p>
            </div>

            <TabsContent value="3ca" className={fillContent}>
              <Form3CA
                governingActName={governingActName}
                clauseObservations={reportClauseObservations}
                onEditClauseObservation={openClause}
              />
            </TabsContent>

            <TabsContent value="3cb" className={fillContent}>
              <Form3CB clauseObservations={reportClauseObservations} onEditClauseObservation={openClause} />
            </TabsContent>
          </Tabs>
        </TabsContent>

        <TabsContent value="clauses" className={cn(fillContent, 'ta-pane ta-pane-fill')}>
          <ClauseWorkspacePanel
            selectedClause={selectedClause}
            selectedClauseKey={selectedClauseKey}
            selectedStructuredTableKey={selectedStructuredTableKey}
            clausesByKey={clausesByKey}
            evidenceLinks={evidenceLinks}
            acceptanceCheck={acceptanceCheck}
            onOpenClause={openClause}
            onUpdateClause={updateClause}
            onUpdateClauseStatus={updateClauseStatus}
            onLinkEvidence={linkEvidence}
            onUnlinkEvidence={unlinkEvidence}
          />
        </TabsContent>

        <TabsContent value="summary" className={cn(fillContent, 'ta-pane ta-pane-fill')}>
          <ReviewSummaryPanel
            setup={setup}
            clientName={currentEngagement.client_name}
            acceptanceCheck={acceptanceCheck}
            complianceTracker={complianceTracker}
            clausesByKey={clausesByKey}
            evidenceLinks={evidenceLinks}
            onOpenClause={openClause}
            onOpenReadinessAction={openReadinessAction}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={reviewQueueOpen} onOpenChange={setReviewQueueOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Review Queue</DialogTitle>
            <DialogDescription>Clauses that need input, evidence, validation review, or qualification review.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto divide-y rounded-md border">
            {reviewQueue.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">No review queue items.</div>
            ) : (
              reviewQueue.map((clause) => (
                <button
                  key={clause.id}
                  type="button"
                  className="flex w-full items-start gap-3 p-3 text-left hover:bg-muted/40"
                  onClick={() => {
                    openClause(clause.clause_key);
                    setReviewQueueOpen(false);
                  }}
                >
                  <Badge variant="outline">Clause {clause.clause_no}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{clause.clause_title}</p>
                    <p className="text-xs text-muted-foreground">
                      {statusLabel[clause.prefill_status]} | {reviewLabel[clause.review_status]} | {clause.validation_status}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </VeraPage>
  );
}

const TAX_AUDIT_SHARED_PARTS = { EvidenceRail };

export default function TaxAudit() {
  return <TaxAuditFormChooser ThreeCd={TaxAudit3CD} parts={TAX_AUDIT_SHARED_PARTS} />;
}
