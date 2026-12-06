import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Save, Loader2, ExternalLink, Plus, Trash2, Lock } from 'lucide-react';
import { toast } from 'sonner';

import { KeyAuditMattersEditor } from './KeyAuditMattersEditor';
import {
  Callout, Chip, Panel, PanelBody, PanelHeader,
  railCaption, railColumn, railLayout, railList, railTrigger,
} from '@/components/vera/layout';
import { useAskQuestion } from '@/components/audit/useUnsavedTextGuard';
import { SettingRow, SwitchAnswer } from './ui/SettingRow';
import { SectionCard } from './ui/SectionCard';
import { ChoiceList } from './ui/ChoiceList';
import { GrowingTextarea } from './ui/GrowingTextarea';
import { SavedTick, UnsavedChip } from './ui/SaveState';
import { ReportSkeleton } from './ui/StatePanels';
import { DESK_CLASS, LEAVE_PREVIEW_QUESTION, PAPER_DESK_STYLES, RESET_PREVIEW_QUESTION, SAVED_PREVIEW_TEXT } from './ui/previewDesk';
import { useKeyAuditMatters } from '@/hooks/useKeyAuditMatters';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { usePartners } from '@/hooks/usePartners';
import { useEngagement } from '@/contexts/EngagementContext';
import { branchLine, useClientBranches } from '@/hooks/useClientBranches';
import {
  type AuditReportMainContent,
  type EmphasisOfMatterItem,
  type OtherMatterItem,
  useAuditReportContent,
} from '@/hooks/useAuditReportContent';
import { AuditReportGenerator } from '@/services/auditReportGenerator';
import { STATUS_OPTIONS, type StatusValue } from '@/data/auditReportStandardWordings';
import { useAuditReportDocument } from '@/hooks/useAuditReportDocument';
import { REPORT_PREVIEW_STYLES } from '@/utils/auditReportPreviewStyles';
import { buildMainReportPreviewHtml } from '@/utils/auditReportPreviewHtml';
import {
  MAIN_REPORT_PREVIEW_SECTION,
  MAIN_REPORT_PREVIEW_TITLE,
} from '@/data/auditReportPreviewSections';
import { reportWillInclude } from '@/lib/auditReportProfile';
import { auditReportUnsaved, sameHtml } from '@/lib/auditReportUnsaved';
import { cn } from '@/lib/utils';

interface MainReportEditorProps {
  engagementId: string;
  clientName: string;
  financialYear: string;
  /** T-141: the report is finalised or the assignment closed, so key audit matters and their files are read only. */
  kamLocked?: boolean;
  readOnly?: boolean;
  onSetupSaved?: () => void;
}

const statusItems = STATUS_OPTIONS;
const KAM_ENABLED = false;

const READ_ONLY_TEXT = 'This report is finalised or the assignment is closed, so Config cannot be changed.';
const PROFIT_LOSS_FIRST = 'Choose Profit or Loss first.';
const PROFIT_LOSS_GATE = 'Choose Profit or Loss in Config first';

// The stored values with their labels, shown as full sentences.
const RULE_11_A_OPTIONS = [
  { value: 'has_litigations_disclosed', label: 'Pending litigation present and impact disclosed in financial statements' },
  { value: 'has_litigations_not_disclosed', label: 'Pending litigation present but not disclosed in the financial statements' },
  { value: 'no_litigations', label: 'No pending litigation exists which would impact its financial position' },
];
const RULE_11_B_OPTIONS = [
  { value: 'has_made_provision', label: 'Has made provision of material foreseeable losses on long-term contracts including derivative contracts and disclosed in financial statements' },
  { value: 'has_not_made_provision', label: 'Has not made provision of material foreseeable losses on long-term contracts including derivative contracts' },
  { value: 'no_contracts', label: 'The Company did not have any long-term contracts including derivative contracts as at financial year end' },
];
const RULE_11_E_OPTIONS = [
  { value: 'yes', label: 'Yes, the standard paragraph (no funds routed)' },
  { value: 'no', label: 'No, not complied with (give details)' },
  { value: 'qualified', label: 'Qualified, with remarks (give details)' },
];
const RULE_11_F_OPTIONS = [
  { value: 'na', label: 'Not applicable, no dividend' },
  { value: 'yes', label: 'Yes, complied with (standard reporting)' },
  { value: 'no', label: 'No, not complied with' },
  { value: 'qualified', label: 'Qualified, with modifications' },
];
const RULE_11_G_OPTIONS = [
  { value: 'yes', label: 'Yes, complied with' },
  { value: 'no', label: 'No, not complied with' },
  { value: 'qualified', label: 'Qualified, with remarks' },
];

/**
 * Whether a Rule 11 "Details" box is shown: only when the chosen answer needs details (any answer other than the
 * standard one, including none chosen), or when the box already holds text. Hiding never changes the stored text.
 */
function needsDetails(status: string | null | undefined, standard: readonly (string | null | undefined)[], details: string | null | undefined) {
  return !standard.includes(status) || Boolean(details?.trim());
}

const SAVE_DRAFT_TITLE = 'Saves what you entered in every main report section. Config saves by itself.';
const READ_ONLY_SAVE_TEXT = 'This report is finalised or the assignment is closed, so it cannot be saved.';
const READ_ONLY_SAVE_ID = 'mr-save-read-only';
const PROFIT_LOSS_GATE_ID = 'mr-profit-loss-gate';


function coerceNumber(value: string) {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function StatusSelect({
  value,
  onValueChange,
  label,
}: {
  value: StatusValue | null | undefined;
  onValueChange: (v: StatusValue) => void;
  label: string;
}) {
  return (
    <Select value={(value || '') as any} onValueChange={(v) => onValueChange(v as StatusValue)}>
      <SelectTrigger aria-label={label} className="max-w-sm">
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        {statusItems.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * A Config text box keeps what is typed and saves when the user leaves it (only if the text differs from what is
 * saved). It takes the saved value again when that changes while the box is not being edited.
 */
function useTextSavedOnLeave(saved: string | null | undefined, commit: (value: string) => Promise<unknown>) {
  const stored = saved ?? '';
  const [value, setValue] = useState(stored);
  // The text of a save that is on its way: not "unsaved" while it runs, so a leave straight after typing does not ask.
  const [committing, setCommitting] = useState<string | null>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setValue(stored);
  }, [stored]);
  return {
    /** Spread onto the box. */
    field: {
      value,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValue(e.target.value),
      onFocus: () => {
        focused.current = true;
      },
      onBlur: () => {
        focused.current = false;
        if (value !== stored) {
          setCommitting(value);
          void commit(value).finally(() => setCommitting(null));
        }
      },
    },
    /** Typed text that is not saved yet (for the leave question). */
    dirty: value !== stored && value !== committing,
    value,
    reseed: () => setValue(stored),
  };
}

/** Comparison form of the draft: the basis-clearing rule below is applied, so opening a report is never "unsaved". */
function draftKey(d: AuditReportMainContent | null): string {
  if (!d) return '';
  const clear =
    (d.basis_for_opinion_is_example || d.opinion_type === 'unqualified') &&
    (d.basis_for_opinion?.trim() || d.basis_for_opinion_is_example);
  return JSON.stringify(clear ? { ...d, basis_for_opinion: '', basis_for_opinion_is_example: false } : d);
}

/** A group of Config rows under a small heading. */
function ConfigGroup({ title, dimmed, children }: { title: string; dimmed?: boolean; children: ReactNode }) {
  return (
    <section className={cn('space-y-2', dimmed && 'opacity-60')}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      <div className="rounded-[10px] border bg-card px-4">{children}</div>
    </section>
  );
}

/**
 * One matter inside a section, as a Section card. With `htmlFor` the card heading is the label of the matter's main
 * text box; without it the heading is plain text and the controls carry their own names (a choice list is named by
 * its `label`).
 */
function Matter({ label, htmlFor, children }: { label: ReactNode; htmlFor?: string; children: ReactNode }) {
  return <SectionCard title={htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}>{children}</SectionCard>;
}

function ReferenceNote({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      <span className="font-semibold">Reference:</span> {children}
    </p>
  );
}

export function MainReportEditor({
  engagementId,
  clientName,
  financialYear,
  kamLocked = false,
  readOnly = false,
  onSetupSaved,
}: MainReportEditorProps) {
  // T-146: the branches on the client form that another auditor audits
  const { currentEngagement } = useEngagement();
  const { branches: clientBranches } = useClientBranches(currentEngagement?.id === engagementId ? currentEngagement?.client_id : null);
  const branchAuditorLines = clientBranches
    .filter((b) => b.audited_by === 'branch_auditor')
    .map((b) => `${branchLine(b)}${b.branch_auditor ? ` (audited by ${b.branch_auditor})` : ''}`);
  const [activeTab, setActiveTab] = useState('configuration');
  const [previewMode, setPreviewMode] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewOpened, setPreviewOpened] = useState('');
  const [previewSeeded, setPreviewSeeded] = useState(false);
  const [previewFailCount, setPreviewFailCount] = useState(0);
  // The Rule 11 details box being typed in stays on screen even when it is emptied under a standard answer.
  const [detailsInUse, setDetailsInUse] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [configSave, setConfigSave] = useState<'saving' | 'saved' | 'failed' | null>(null);
  const pendingConfigSaves = useRef(0);
  const [ifcManualOverride, setIfcManualOverride] = useState(false);
  const optionalTabLabel = KAM_ENABLED ? 'Key audit matters and emphasis of matter' : 'Emphasis of matter';
  const { ask, dialog: question } = useAskQuestion();

  const { setup, saveSetup } = useAuditReportSetup(engagementId);
  // Offer the client form's branches while Config has none of its own.
  const offerClientBranches =
    branchAuditorLines.length > 0 && (!setup?.has_branch_auditors || !(setup?.branch_locations || '').trim());
  const { content, loading: contentLoading, saveContent } = useAuditReportContent(engagementId);
  const { kams } = useKeyAuditMatters(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const {
    document: previewDocument,
    saving: previewSaving,
    error: previewError,
    saveDocument: savePreviewDocument,
  } = useAuditReportDocument(engagementId, MAIN_REPORT_PREVIEW_SECTION, MAIN_REPORT_PREVIEW_TITLE);

  // Get signing partner details from partners table
  const signingPartner = setup?.signing_partner_id ? getPartnerById(setup.signing_partner_id) : null;
  const isPublicCompanyType = setup?.company_type === 'public_company';
  const hasProfitOrLoss = Boolean(setup?.company_profit_or_loss);
  const configDisabled = !hasProfitOrLoss;
  const computedIfcApplicability = useMemo(() => {
    if (!setup) return null;
    return Boolean(
      setup.is_public_company ||
        setup.is_private_exceeding_threshold ||
        setup.is_private_non_exceeding_threshold ||
        setup.is_listed_company ||
        setup.is_subsidiary ||
        setup.is_holding_company
    );
  }, [
    setup?.is_public_company,
    setup?.is_private_exceeding_threshold,
    setup?.is_private_non_exceeding_threshold,
    setup?.is_listed_company,
    setup?.is_subsidiary,
    setup?.is_holding_company,
  ]);
  const hasStoredIfcOverride =
    setup?.ifc_applicable != null &&
    computedIfcApplicability != null &&
    setup.ifc_applicable !== computedIfcApplicability;
  const ifcOverrideActive = ifcManualOverride || hasStoredIfcOverride;

  const [draft, setDraft] = useState<AuditReportMainContent | null>(null);
  const [savedDraft, setSavedDraft] = useState<AuditReportMainContent | null>(null);
  const [editorBasis, setEditorBasis] = useState<string>('');

  // Auto-calculate IFC applicability unless user has overridden it
  useEffect(() => {
    // A finalised report or closed assignment refuses setup writes; do not try them.
    if (readOnly) return;
    if (!setup || computedIfcApplicability == null || ifcOverrideActive) return;

    if (setup.ifc_applicable !== computedIfcApplicability) {
      saveSetupPatch({ ifc_applicable: computedIfcApplicability }, true);
    }
  }, [setup?.ifc_applicable, computedIfcApplicability, ifcOverrideActive, readOnly]);

  useEffect(() => {
    if (readOnly) return;
    if (!setup || !isPublicCompanyType || ifcOverrideActive) return;

    const patch: Record<string, any> = {};

    if (!setup.is_public_company) patch.is_public_company = true;
    if (!setup.cash_flow_required) patch.cash_flow_required = true;
    if (!setup.ifc_applicable) patch.ifc_applicable = true;
    if (setup.is_private_exceeding_threshold) patch.is_private_exceeding_threshold = false;
    if (setup.is_private_non_exceeding_threshold) patch.is_private_non_exceeding_threshold = false;

    if (Object.keys(patch).length === 0) return;

    saveSetupPatch(patch, true);
  }, [
    setup?.company_type,
    setup?.is_public_company,
    setup?.cash_flow_required,
    setup?.ifc_applicable,
    setup?.is_private_exceeding_threshold,
    setup?.is_private_non_exceeding_threshold,
    isPublicCompanyType,
    ifcOverrideActive,
    readOnly,
  ]);

  useEffect(() => {
    if (readOnly) return;
    if (!setup || isPublicCompanyType) return;
    if (!setup.is_public_company) return;
    saveSetupPatch({ is_public_company: false }, true);
  }, [setup?.company_type, setup?.is_public_company, isPublicCompanyType, readOnly]);

  useEffect(() => {
    if (content?.id) {
      setDraft(content);
      setSavedDraft(content);
    }
  }, [content?.id]);

  useEffect(() => {
    if (!draft) return;
    const shouldClearBasis =
      (draft.basis_for_opinion_is_example || draft.opinion_type === 'unqualified') &&
      (draft.basis_for_opinion?.trim() || draft.basis_for_opinion_is_example);

    if (shouldClearBasis) {
      setDraft((prev) =>
        prev
          ? ({
              ...prev,
              basis_for_opinion: '',
              basis_for_opinion_is_example: false,
            } as AuditReportMainContent)
          : prev
      );
    }

    if (draft.opinion_type === 'unqualified') {
      setEditorBasis('');
      return;
    }

    setEditorBasis(draft.basis_for_opinion || '');
  }, [draft?.id, draft?.opinion_type, draft?.basis_for_opinion, draft?.basis_for_opinion_is_example]);

  const generator = useMemo(() => {
    if (!setup || !draft) return null;
    return new AuditReportGenerator({
      setup,
      content: draft,
      kams,
      clientName,
      financialYearLabel: financialYear,
      firmSettings: firmSettings || undefined,
      signingPartner: signingPartner || undefined,
    });
  }, [setup, draft, kams, clientName, financialYear, firmSettings, signingPartner]);

  const previewBlocks = useMemo(() => generator?.generateBlocks() ?? [], [generator]);
  const generatedPreviewHtml = useMemo(() => buildMainReportPreviewHtml(previewBlocks), [previewBlocks]);

  useEffect(() => {
    if (!previewMode) {
      setPreviewSeeded(false);
      return;
    }
    if (previewSeeded) return;
    const saved = previewDocument?.content_html?.trim();
    const opened = saved || generatedPreviewHtml;
    setPreviewHtml(opened);
    setPreviewOpened(opened);
    setPreviewSeeded(true);
  }, [previewMode, previewSeeded, previewDocument?.content_html, generatedPreviewHtml]);

  // A refused "Save Preview" says why. Read after the render that carries the hook's error.
  useEffect(() => {
    if (previewFailCount > 0) toast.error('Preview not saved.', { description: previewError || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewFailCount]);

  const draftDirty = useMemo(() => draft !== null && draftKey(draft) !== draftKey(savedDraft), [draft, savedDraft]);
  const previewDirty = previewMode && previewSeeded && !sameHtml(previewHtml, previewOpened);

  const updateDraft = (patch: Partial<AuditReportMainContent>) => {
    setDraft((prev) => (prev ? ({ ...prev, ...patch } as AuditReportMainContent) : prev));
  };

  const handleOpinionTypeChange = (value: AuditReportMainContent['opinion_type']) => {
    const isSwitchingToUnqualified = value === 'unqualified' && draft?.opinion_type !== 'unqualified';
    if (isSwitchingToUnqualified) {
      setEditorBasis('');
      updateDraft({
        opinion_type: value,
        basis_for_opinion: '',
        basis_for_opinion_is_example: false,
      });
      return;
    }

    updateDraft({ opinion_type: value });
  };

  const ensureBasisForModifiedOpinion = () => {
    if (!draft) return false;
    if (draft.opinion_type !== 'unqualified' && !draft.basis_for_opinion?.trim()) {
      toast.error('Basis for opinion is required for qualified/adverse/disclaimer opinions.');
      setActiveTab('opinion');
      return false;
    }
    return true;
  };

  const openPreview = () => {
    if (!setup?.company_profit_or_loss) {
      toast.error('Choose Profit or Loss in Config before previewing the report.');
      setActiveTab('configuration');
      return;
    }
    if (!ensureBasisForModifiedOpinion()) return;
    setPreviewMode(true);
  };

  /** Saves the draft; true when it was saved (used by Save and by the leave question). */
  const saveDraft = async (): Promise<boolean> => {
    if (!draft) return false;
    if (!ensureBasisForModifiedOpinion()) return false;
    const sent = draft;
    setSaving(true);
    const saved = await saveContent(sent);
    setSaving(false);
    if (saved) {
      setSavedDraft(sent);
      toast.success('Main report saved');
    }
    return Boolean(saved);
  };

  /** Saves the preview text; true when it was saved. */
  const savePreview = async (): Promise<boolean> => {
    const html = previewHtml.trim();
    if (!html) {
      toast.error('Preview is empty.');
      return false;
    }
    const saved = await savePreviewDocument(html, MAIN_REPORT_PREVIEW_TITLE);
    if (saved) {
      setPreviewOpened(previewHtml);
      toast.success('Preview saved');
    } else {
      setPreviewFailCount((n) => n + 1);
    }
    return Boolean(saved);
  };

  const resetPreview = () => {
    setPreviewHtml(generatedPreviewHtml);
  };

  // These two ask only when the preview has typed changes that are not saved.
  const resetToTemplate = async () => {
    if (
      previewDirty &&
      (await ask(RESET_PREVIEW_QUESTION)) !== true
    ) {
      return;
    }
    resetPreview();
  };

  const backToEdit = async () => {
    if (
      previewDirty &&
      (await ask(LEAVE_PREVIEW_QUESTION)) !== true
    ) {
      return;
    }
    setPreviewMode(false);
  };

  /**
   * Saves a Config change; true when it was saved. `automatic` is for the three writes made on opening: they do not
   * move the "Saved" tick (a failure still shows the hook's error toast).
   */
  const saveSetupPatch = async (patch: Record<string, any>, automatic = false): Promise<boolean> => {
    setSaving(true);
    if (!automatic) {
      pendingConfigSaves.current += 1;
      setConfigSave('saving');
    }
    // Quiet save; the hook still shows its own message when the save fails.
    const saved = await saveSetup(patch, true);
    setSaving(false);
    if (!automatic) pendingConfigSaves.current -= 1;
    if (saved) {
      if (!automatic && pendingConfigSaves.current === 0) setConfigSave('saved');
      // The page's copy of the setup is refreshed after every Config save.
      onSetupSaved?.();
    } else if (!automatic) {
      setConfigSave('failed');
    }
    return Boolean(saved);
  };

  // Helper function to update IFC criteria checkboxes and reset manual override
  const updateIfcCriteria = (patch: Record<string, any>) => {
    setIfcManualOverride(false); // Reset manual override when criteria change
    saveSetupPatch(patch);
  };

  // The five Config text boxes.
  const predecessorName = useTextSavedOnLeave(setup?.predecessor_auditor_name, (v) =>
    saveSetupPatch({ predecessor_auditor_name: v })
  );
  const predecessorDate = useTextSavedOnLeave(setup?.predecessor_report_date, (v) =>
    saveSetupPatch({ predecessor_report_date: v })
  );
  const branchLocations = useTextSavedOnLeave(setup?.branch_locations, (v) => saveSetupPatch({ branch_locations: v }));
  const caroLetter = useTextSavedOnLeave(setup?.caro_annexure_letter, (v) => saveSetupPatch({ caro_annexure_letter: v }));
  const ifcLetter = useTextSavedOnLeave(setup?.ifc_annexure_letter, (v) => saveSetupPatch({ ifc_annexure_letter: v }));
  const profileBoxes = [
    { field: 'predecessor_auditor_name', box: predecessorName },
    { field: 'predecessor_report_date', box: predecessorDate },
    { field: 'branch_locations', box: branchLocations },
    { field: 'caro_annexure_letter', box: caroLetter },
    { field: 'ifc_annexure_letter', box: ifcLetter },
  ];
  const profileDirty = profileBoxes.some((b) => b.box.dirty);
  /** Leave question: writes every Config box whose text is not saved yet, in one save. */
  const saveProfileBoxes = async (): Promise<boolean> => {
    const patch: Record<string, string> = {};
    profileBoxes.forEach((b) => {
      if (b.box.dirty) patch[b.field] = b.box.value;
    });
    if (Object.keys(patch).length === 0) return true;
    return saveSetupPatch(patch);
  };
  const reseedProfileBoxes = () => profileBoxes.forEach((b) => b.box.reseed());

  // The draft, the full preview and the Config boxes hold a leave of the page while they have unsaved changes.
  const live = useRef({
    draftDirty, previewDirty, previewHtml, previewOpened, content, readOnly, saveDraft, savePreview,
    profileDirty, saveProfileBoxes, reseedProfileBoxes,
  });
  live.current = {
    draftDirty, previewDirty, previewHtml, previewOpened, content, readOnly, saveDraft, savePreview,
    profileDirty, saveProfileBoxes, reseedProfileBoxes,
  };
  useEffect(
    () =>
      auditReportUnsaved.register({
        label: 'Report profile',
        isDirty: () => live.current.profileDirty,
        save: () => live.current.saveProfileBoxes(),
        discard: () => live.current.reseedProfileBoxes(),
        canSave: () => !live.current.readOnly,
      }),
    []
  );
  useEffect(
    () =>
      auditReportUnsaved.register({
        label: 'Main report',
        isDirty: () => live.current.draftDirty,
        save: () => live.current.saveDraft(),
        discard: () => {
          const stored = live.current.content;
          if (!stored) return;
          setDraft(stored);
          setSavedDraft(stored);
        },
        canSave: () => !live.current.readOnly,
      }),
    []
  );
  useEffect(
    () =>
      auditReportUnsaved.register({
        label: 'Main report preview',
        isDirty: () => live.current.previewDirty,
        save: () => live.current.savePreview(),
        discard: () => setPreviewHtml(live.current.previewOpened),
        canSave: () => !live.current.readOnly && Boolean(live.current.previewHtml.trim()),
      }),
    []
  );

  const addEomItem = () => {
    const next: EmphasisOfMatterItem = {
      title: '',
      paragraph:
        'We draw attention to Note ______ of the standalone financial statements___________________________________ which describes_______________________________________(user defined)',
      note_ref: '',
      is_example: true,
    };
    updateDraft({
      has_emphasis_of_matter: true,
      emphasis_of_matter_items: [...(draft?.emphasis_of_matter_items || []), next],
    });
  };

  const addOtherMatterItem = () => {
    const next: OtherMatterItem = { title: 'Other Matter', paragraph: '' };
    updateDraft({
      has_other_matter: true,
      other_matter_items: [...(draft?.other_matter_items || []), next],
    });
  };

  const askRemove = async () =>
    (await ask({
      title: 'Remove this item?',
      description: 'Its text will be deleted.',
      confirm: 'Remove',
      cancel: 'Cancel',
      destructive: true,
    })) === true;

  if (contentLoading || !draft) {
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden p-5">
        <ReportSkeleton shape="form" label="Loading the main report" />
      </Panel>
    );
  }

  const hasSavedPreview = Boolean(previewDocument?.content_html?.trim());

  if (previewMode) {
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        {question}
        <PanelHeader
          title="Report preview"
          subtitle="Built from the current settings and the report text on screen"
          actions={
            <>
              {previewDirty && <UnsavedChip />}
              <Button variant="outline" size="sm" onClick={() => void backToEdit()}>
                Back to Edit
              </Button>
              <Button variant="outline" size="sm" onClick={() => void resetToTemplate()}>
                Reset to Template
              </Button>
              <Button size="sm" onClick={() => void savePreview()} disabled={previewSaving}>
                {previewSaving ? 'Saving...' : 'Save Preview'}
              </Button>
            </>
          }
        />
        <div className={`${DESK_CLASS} min-h-0 flex-1 overflow-y-auto scrollbar-thin bg-muted p-4 dark:bg-muted-foreground/25`}>
          <style>{PAPER_DESK_STYLES}</style>
          {hasSavedPreview && <Callout className="mx-auto mb-3 max-w-[820px]">{SAVED_PREVIEW_TEXT}</Callout>}
          <style>{REPORT_PREVIEW_STYLES}</style>
          <RichTextEditor value={previewHtml} onChange={setPreviewHtml} className="report-preview" />
          <p className="mx-auto mt-2 max-w-[820px] text-xs text-muted-foreground">
            Edits in this preview are used for exports.
          </p>
        </div>
      </Panel>
    );
  }

  const sections: { value: string; label: string; title?: string; subtitle: string }[] = [
    {
      value: 'configuration',
      label: 'Config',
      title: 'Report profile',
      subtitle: 'Tell VERA what applies to this company. Each choice adds or removes wording in the report.',
    },
    { value: 'opinion', label: 'Opinion', subtitle: 'Type of opinion and the going concern paragraph' },
    {
      value: 'optional',
      label: optionalTabLabel,
      subtitle: KAM_ENABLED ? 'SA 701 and SA 706 paragraphs' : 'Emphasis of matter and other matter paragraphs (SA 706)',
    },
    { value: 'sa720', label: 'Other information', subtitle: "The board's report and other information (SA 720)" },
    { value: 's143', label: 'Section 143(3)', subtitle: 'Reporting under the Companies Act, 2013' },
    { value: 'rule11', label: 'Rule 11', subtitle: 'Companies (Audit and Auditors) Rules, 2014' },
    {
      value: 'preview',
      label: 'Preview',
      subtitle: 'The first part of the report. Open the full preview to read and edit all of it.',
    },
  ];
  const activeSection = sections.find((s) => s.value === activeTab) ?? sections[0];
  const onConfig = activeTab === 'configuration';

  // Why a Config row cannot be changed by its own rule. Read-only and "Profit or Loss first" are each said once, at the
  // top of the sheet (design 5.3), not on every row.
  const rowReason = (typeReason?: string | false): string | undefined => {
    if (readOnly || configDisabled) return undefined;
    return typeReason || undefined;
  };
  const dimGroups = configDisabled && !readOnly;
  const rowTitle = (text: ReactNode, off: boolean) => (
    <span className={off ? 'text-muted-foreground' : undefined}>{text}</span>
  );
  const caroStatusText = (() => {
    switch (setup?.caro_applicable_status) {
      case 'applicable':
        return 'Applies · set in Setup';
      case 'not_applicable':
        return 'Does not apply · set in Setup';
      case 'cfs_only_xxi':
        return 'Clause (xxi) only · set in Setup';
      default:
        return 'Not decided yet · set in Setup';
    }
  })();
  const letterInput = 'h-8 w-14 text-center font-semibold';
  const willInclude = setup ? reportWillInclude(setup) : [];

  return (
    <Panel className="min-h-0 flex-1 overflow-hidden">
      {question}
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (!hasProfitOrLoss && value !== 'configuration') {
            // One message, however often Radix calls this (mouse-down and focus).
            toast.error('Choose Profit or Loss in Config before continuing.', { id: 'profit-loss-gate' });
            return;
          }
          setActiveTab(value);
        }}
        orientation="vertical"
        className={railLayout}
      >
        <div className={railColumn}>
          <p className={railCaption}>Main audit report</p>
          <TabsList className={railList} aria-label="Main audit report sections">
            {sections.map((s) => {
              const gated = !hasProfitOrLoss && s.value !== 'configuration';
              return (
                <TabsTrigger
                  key={s.value}
                  value={s.value}
                  aria-disabled={gated ? 'true' : undefined}
                  title={gated ? PROFIT_LOSS_GATE : undefined}
                  aria-describedby={gated ? PROFIT_LOSS_GATE_ID : undefined}
                  className={cn(railTrigger, gated && 'cursor-not-allowed text-muted-foreground hover:bg-transparent')}
                >
                  {s.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <span id={PROFIT_LOSS_GATE_ID} className="sr-only">
            {PROFIT_LOSS_GATE}
          </span>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col">
          <PanelHeader
            title={activeSection.title ?? activeSection.label}
            subtitle={activeSection.subtitle}
            actions={
              <>
                {activeTab === 'preview' && (
                  <Button variant="outline" size="sm" onClick={openPreview} className="gap-2">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Open full preview
                  </Button>
                )}
                {onConfig ? (
                  <>
                    {/* The draft of the other sections is not saved by Config: say so here too. */}
                    {draftDirty && <UnsavedChip />}
                    {configSave && <SavedTick state={configSave} />}
                  </>
                ) : (
                  <>
                    {draftDirty && <UnsavedChip />}
                    <Button
                      size="sm"
                      variant={draftDirty ? 'default' : 'outline'}
                      onClick={() => void saveDraft()}
                      className="gap-2"
                      disabled={saving || readOnly}
                      title={readOnly ? READ_ONLY_SAVE_TEXT : SAVE_DRAFT_TITLE}
                      aria-describedby={readOnly ? READ_ONLY_SAVE_ID : undefined}
                    >
                      {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        <Save className="h-4 w-4" aria-hidden="true" />
                      )}
                      Save
                    </Button>
                    {readOnly && (
                      <span id={READ_ONLY_SAVE_ID} className="sr-only">
                        {READ_ONLY_SAVE_TEXT}
                      </span>
                    )}
                  </>
                )}
              </>
            }
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin px-5 py-4">
            {readOnly && onConfig && (
              <Callout className="mb-4 max-w-[860px]">{READ_ONLY_TEXT}</Callout>
            )}

            {/* 1) Configuration: the report profile */}
            <TabsContent value="configuration" className="mt-0 max-w-[860px]">
              {!setup ? (
                <p className="text-sm text-muted-foreground">Setup not found. Complete the Setup step first.</p>
              ) : (
                <div className="space-y-5">
                  <section
                    className={cn(
                      'flex flex-wrap items-center gap-4 rounded-[10px] border bg-card px-4 py-3',
                      configDisabled && !readOnly && 'border-primary/50'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p id="mr-result-title" className="text-sm font-semibold text-foreground">
                        Result for the year
                      </p>
                      <p className="text-[13px] leading-5 text-muted-foreground">
                        Chosen first. It sets the profit or loss wording across the report.
                      </p>
                      {dimGroups && <p className="mt-1 text-[13px] font-medium text-foreground">{PROFIT_LOSS_FIRST}</p>}
                    </div>
                    <ToggleGroup
                      type="single"
                      aria-labelledby="mr-result-title"
                      value={setup.company_profit_or_loss || ''}
                      disabled={readOnly}
                      onValueChange={(value) => {
                        if (!value) return;
                        saveSetupPatch({ company_profit_or_loss: value });
                      }}
                      className="inline-flex justify-start gap-1 rounded-lg bg-muted p-1"
                    >
                      <ToggleGroupItem value="profit" className="h-8 px-6 data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-sm">
                        Profit
                      </ToggleGroupItem>
                      <ToggleGroupItem value="loss" className="h-8 px-6 data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-sm">
                        Loss
                      </ToggleGroupItem>
                    </ToggleGroup>
                  </section>

                  <ConfigGroup title="What the report covers" dimmed={dimGroups}>
                    <SettingRow
                      title={rowTitle('Cash flow statement included', configDisabled)}
                      description="Adds the cash flow statement to the opinion paragraph."
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Cash flow statement included"
                          checked={Boolean(setup.cash_flow_required)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => saveSetupPatch({ cash_flow_required: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={
                        <span className="inline-flex flex-wrap items-center gap-2">
                          {rowTitle('Internal financial controls report', configDisabled)}
                          {ifcManualOverride && <Chip tone="neutral">Changed by you</Chip>}
                        </span>
                      }
                      description="Adds the clause in section 143(3) and the annexure."
                      reason={
                        (rowReason() || !setup.ifc_applicable) && (
                          <>
                            {rowReason()}
                            {rowReason() && !setup.ifc_applicable && <br />}
                            {!setup.ifc_applicable && 'Annexure letter disabled because IFC reporting is not applicable.'}
                          </>
                        )
                      }
                      control={
                        <span className="inline-flex items-center gap-4">
                          <span className="inline-flex items-center gap-2">
                            <Label htmlFor="mr-ifc-letter" className="text-xs font-normal text-muted-foreground">
                              Annexure
                            </Label>
                            <Input
                              id="mr-ifc-letter"
                              {...ifcLetter.field}
                              disabled={configDisabled || !setup.ifc_applicable || readOnly}
                              placeholder="B"
                              className={letterInput}
                            />
                          </span>
                          <SwitchAnswer
                            label="Internal financial controls report"
                            checked={Boolean(setup.ifc_applicable)}
                            disabled={configDisabled || readOnly}
                            onCheckedChange={(v) => {
                              const nextValue = !!v;
                              const override =
                                computedIfcApplicability != null && nextValue !== computedIfcApplicability;
                              setIfcManualOverride(override);
                              saveSetupPatch({ ifc_applicable: nextValue });
                            }}
                          />
                        </span>
                      }
                    />
                    <SettingRow
                      title={rowTitle('CARO 2020 report', configDisabled)}
                      description="Decided in Setup from the company type and figures."
                      reason={
                        (rowReason() || setup.caro_applicable_status === 'not_applicable') && (
                          <>
                            {rowReason()}
                            {rowReason() && setup.caro_applicable_status === 'not_applicable' && <br />}
                            {setup.caro_applicable_status === 'not_applicable' &&
                              'Annexure letter disabled because CARO is not applicable.'}
                          </>
                        )
                      }
                      control={
                        <span className="inline-flex items-center gap-4">
                          <span className="inline-flex items-center gap-2">
                            <Label htmlFor="mr-caro-letter" className="text-xs font-normal text-muted-foreground">
                              Annexure
                            </Label>
                            <Input
                              id="mr-caro-letter"
                              {...caroLetter.field}
                              disabled={configDisabled || setup.caro_applicable_status === 'not_applicable' || readOnly}
                              placeholder="A"
                              className={letterInput}
                            />
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            {caroStatusText}
                          </span>
                        </span>
                      }
                    />
                  </ConfigGroup>

                  <ConfigGroup title="About the company" dimmed={dimGroups}>
                    <SettingRow
                      title={rowTitle('Public company', !isPublicCompanyType || configDisabled)}
                      description="Used to decide whether the internal financial controls report applies."
                      reason={rowReason(!isPublicCompanyType && 'Set by the company type in Setup.')}
                      control={
                        <SwitchAnswer
                          label="Public company"
                          checked={Boolean(setup.is_public_company)}
                          disabled={!isPublicCompanyType || configDisabled || readOnly}
                          onCheckedChange={(v) => updateIfcCriteria({ is_public_company: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={rowTitle('Private company, turnover of ₹50 crore or more last year', isPublicCompanyType || configDisabled)}
                      reason={rowReason(isPublicCompanyType && 'Not needed for a public company.')}
                      control={
                        <SwitchAnswer
                          label="Private company, turnover of ₹50 crore or more last year"
                          checked={Boolean(setup.is_private_exceeding_threshold)}
                          disabled={isPublicCompanyType || configDisabled || readOnly}
                          onCheckedChange={(v) => updateIfcCriteria({ is_private_exceeding_threshold: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={rowTitle('Private company, borrowings above ₹25 crore at any time this year', isPublicCompanyType || configDisabled)}
                      reason={rowReason(isPublicCompanyType && 'Not needed for a public company.')}
                      control={
                        <SwitchAnswer
                          label="Private company, borrowings above ₹25 crore at any time this year"
                          checked={Boolean(setup.is_private_non_exceeding_threshold)}
                          disabled={isPublicCompanyType || configDisabled || readOnly}
                          onCheckedChange={(v) => updateIfcCriteria({ is_private_non_exceeding_threshold: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={rowTitle('Holding company', configDisabled)}
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Holding company"
                          checked={Boolean(setup.is_holding_company)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => updateIfcCriteria({ is_holding_company: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={rowTitle('Subsidiary', configDisabled)}
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Subsidiary"
                          checked={Boolean(setup.is_subsidiary)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => updateIfcCriteria({ is_subsidiary: !!v })}
                        />
                      }
                    />
                    <SettingRow
                      title={rowTitle('Has associates', configDisabled)}
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Has associates"
                          checked={Boolean(setup.has_associates)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => saveSetupPatch({ has_associates: !!v })}
                        />
                      }
                    />
                  </ConfigGroup>

                  <ConfigGroup title="Other auditors" dimmed={dimGroups}>
                    <SettingRow
                      title={rowTitle('Previous year audited by another auditor', configDisabled)}
                      description="Adds an Other Matter paragraph naming the predecessor auditor."
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Previous year audited by another auditor"
                          checked={Boolean(setup.has_predecessor_auditor)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => saveSetupPatch({ has_predecessor_auditor: !!v })}
                        />
                      }
                    >
                      {setup.has_predecessor_auditor && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_200px]">
                          <div className="space-y-1.5">
                            <Label htmlFor="mr-predecessor-name">Predecessor auditor's name</Label>
                            <Input id="mr-predecessor-name" {...predecessorName.field} disabled={configDisabled || readOnly} />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="mr-predecessor-date">Date of their report</Label>
                            <Input
                              id="mr-predecessor-date"
                              type="date"
                              {...predecessorDate.field}
                              disabled={configDisabled || readOnly}
                            />
                          </div>
                        </div>
                      )}
                    </SettingRow>
                    <SettingRow
                      title={rowTitle('Branches audited by other auditors', configDisabled)}
                      description="Adds the branch auditors' wording in section 143(3)."
                      reason={rowReason()}
                      control={
                        <SwitchAnswer
                          label="Branches audited by other auditors"
                          checked={Boolean(setup.has_branch_auditors)}
                          disabled={configDisabled || readOnly}
                          onCheckedChange={(v) => saveSetupPatch({ has_branch_auditors: !!v })}
                        />
                      }
                    >
                      {(offerClientBranches || setup.has_branch_auditors) && (
                        <>
                      {offerClientBranches && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/60 px-3 py-2">
                          <span className="text-[13px] leading-5 text-muted-foreground">
                            The client form lists {branchAuditorLines.length} {branchAuditorLines.length === 1 ? 'branch' : 'branches'} audited by a branch auditor.
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={configDisabled || readOnly}
                            onClick={() => saveSetupPatch({ has_branch_auditors: true, branch_locations: branchAuditorLines.join('; ') })}
                          >
                            Use them
                          </Button>
                        </div>
                      )}
                      {setup.has_branch_auditors && (
                        <div className="space-y-1.5">
                          <Label htmlFor="mr-branch-locations">Branch locations</Label>
                          <GrowingTextarea
                            id="mr-branch-locations"
                            {...branchLocations.field}
                            disabled={configDisabled || readOnly}
                            rows={2}
                            placeholder="List branch locations (comma-separated)"
                          />
                        </div>
                      )}
                        </>
                      )}
                    </SettingRow>
                  </ConfigGroup>

                  {willInclude.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                      <span className="mr-1 text-sm font-semibold text-foreground">This report will include</span>
                      {willInclude.map((item) => (
                        <Chip key={item} tone="neutral">
                          {item}
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </TabsContent>

            {/* 2) Opinion */}
            <TabsContent value="opinion" className="mt-0 max-w-[860px] space-y-4">
              <SectionCard title={<label htmlFor="mr-opinion-type">Opinion type</label>}>
                <Select
                  value={draft.opinion_type}
                  onValueChange={(v) => handleOpinionTypeChange(v as AuditReportMainContent['opinion_type'])}
                >
                  <SelectTrigger id="mr-opinion-type" className="max-w-xs">
                    <SelectValue placeholder="Select opinion" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unqualified">Unqualified (clean)</SelectItem>
                    <SelectItem value="qualified">Qualified</SelectItem>
                    <SelectItem value="adverse">Adverse</SelectItem>
                    <SelectItem value="disclaimer">Disclaimer</SelectItem>
                  </SelectContent>
                </Select>

                {draft.opinion_type !== 'unqualified' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mr-basis">Basis for opinion</Label>
                    <GrowingTextarea
                      id="mr-basis"
                      rows={5}
                      value={editorBasis}
                      onChange={(e) => {
                        const v = e.target.value;
                        setEditorBasis(v);
                        // Persist into draft when user edits (so preview will show user text)
                        updateDraft({ basis_for_opinion: v, basis_for_opinion_is_example: false });
                      }}
                      placeholder="Provide the basis for the modified opinion."
                      required
                      aria-describedby="mr-basis-hint"
                    />
                    <p id="mr-basis-hint" className="text-xs text-muted-foreground">
                      Required for qualified, adverse and disclaimer opinions.
                    </p>
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Going concern">
                <SettingRow
                  title="Include going concern uncertainty paragraph"
                  control={
                    <SwitchAnswer
                      label="Include going concern uncertainty paragraph"
                      checked={Boolean(draft.has_going_concern_uncertainty)}
                      onCheckedChange={(v) => updateDraft({ has_going_concern_uncertainty: !!v })}
                    />
                  }
                >
                  {draft.has_going_concern_uncertainty && (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="mr-gc-details">Going concern details</Label>
                        <GrowingTextarea
                          id="mr-gc-details"
                          rows={3}
                          value={draft.going_concern_details || ''}
                          onChange={(e) => updateDraft({ going_concern_details: e.target.value })}
                        />
                      </div>
                      <div className="max-w-xs space-y-1.5">
                        <Label htmlFor="mr-gc-note">Note reference</Label>
                        <Input
                          id="mr-gc-note"
                          value={draft.going_concern_note_ref || ''}
                          onChange={(e) => updateDraft({ going_concern_note_ref: e.target.value })}
                        />
                      </div>
                    </>
                  )}
                </SettingRow>
              </SectionCard>
            </TabsContent>

            {/* 3) Optional paragraphs */}
            <TabsContent value="optional" className="mt-0 max-w-[860px] space-y-4">
              {KAM_ENABLED && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">Key audit matters</p>
                      <p className="text-sm text-muted-foreground">Toggle inclusion and manage key audit matters (SA 701)</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="mr-include-kam"
                        checked={Boolean(draft.include_kam)}
                        onCheckedChange={(v) => updateDraft({ include_kam: !!v })}
                      />
                      <Label htmlFor="mr-include-kam" className="font-normal">Include key audit matters section</Label>
                    </div>
                  </div>
                  {draft.include_kam && <KeyAuditMattersEditor engagementId={engagementId} locked={kamLocked} />}

                  <Separator />
                </>
              )}

              <section aria-labelledby="mr-eom-heading" className="space-y-3">
                <h3 id="mr-eom-heading" className="sr-only">
                  Emphasis of matter paragraphs
                </h3>
                {(draft.emphasis_of_matter_items || []).length === 0 && (
                  <p className="text-sm text-muted-foreground">No emphasis of matter paragraphs.</p>
                )}
                {(draft.emphasis_of_matter_items || []).map((item, idx) => (
                  <SectionCard
                    key={idx}
                    title={`Emphasis of matter ${idx + 1}`}
                    actions={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1.5 text-muted-foreground hover:text-danger-ink"
                        aria-label={`Remove emphasis of matter ${idx + 1}`}
                        onClick={async () => {
                          if (!(await askRemove())) return;
                          const next = (draft.emphasis_of_matter_items || []).filter((_, i) => i !== idx);
                          updateDraft({
                            emphasis_of_matter_items: next,
                            has_emphasis_of_matter: next.length > 0,
                          });
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        Remove
                      </Button>
                    }
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_200px]">
                      <div className="space-y-1.5">
                        <Label htmlFor={`mr-eom-${idx}-title`}>Title</Label>
                        <Input
                          id={`mr-eom-${idx}-title`}
                          value={item.title}
                          onChange={(e) => {
                            const next = [...(draft.emphasis_of_matter_items || [])];
                            next[idx] = { ...next[idx], title: e.target.value, is_example: false };
                            updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                          }}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`mr-eom-${idx}-note`}>Note reference</Label>
                        <Input
                          id={`mr-eom-${idx}-note`}
                          value={item.note_ref || ''}
                          onChange={(e) => {
                            const next = [...(draft.emphasis_of_matter_items || [])];
                            next[idx] = { ...next[idx], note_ref: e.target.value, is_example: false };
                            updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                          }}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`mr-eom-${idx}-paragraph`}>Paragraph</Label>
                      <GrowingTextarea
                        id={`mr-eom-${idx}-paragraph`}
                        rows={3}
                        value={item.paragraph}
                        onChange={(e) => {
                          const next = [...(draft.emphasis_of_matter_items || [])];
                          next[idx] = { ...next[idx], paragraph: e.target.value, is_example: false };
                          updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                        }}
                      />
                    </div>
                  </SectionCard>
                ))}
                <div>
                  <Button variant="outline" size="sm" onClick={addEomItem} className="gap-1.5">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add emphasis of matter
                  </Button>
                </div>
              </section>

              <section aria-labelledby="mr-om-heading" className="space-y-3 border-t pt-5">
                <h3 id="mr-om-heading" className="text-sm font-semibold text-foreground">
                  Other matter
                </h3>
                {setup?.has_predecessor_auditor && (
                  <p className="text-[13px] leading-5 text-muted-foreground">
                    A paragraph about the predecessor auditor is added from Config.
                  </p>
                )}
                {(draft.other_matter_items || []).length === 0 && !setup?.has_predecessor_auditor && (
                  <p className="text-sm text-muted-foreground">No other matter paragraphs.</p>
                )}
                {(draft.other_matter_items || []).map((item, idx) => (
                  <SectionCard
                    key={idx}
                    title={`Other matter ${idx + 1}`}
                    actions={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1.5 text-muted-foreground hover:text-danger-ink"
                        aria-label={`Remove other matter ${idx + 1}`}
                        onClick={async () => {
                          if (!(await askRemove())) return;
                          const next = (draft.other_matter_items || []).filter((_, i) => i !== idx);
                          updateDraft({
                            other_matter_items: next,
                            has_other_matter: next.length > 0,
                          });
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        Remove
                      </Button>
                    }
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor={`mr-om-${idx}-title`}>Title</Label>
                      <Input
                        id={`mr-om-${idx}-title`}
                        value={item.title}
                        onChange={(e) => {
                          const next = [...(draft.other_matter_items || [])];
                          next[idx] = { ...next[idx], title: e.target.value };
                          updateDraft({ other_matter_items: next, has_other_matter: true });
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`mr-om-${idx}-paragraph`}>Paragraph</Label>
                      <GrowingTextarea
                        id={`mr-om-${idx}-paragraph`}
                        rows={3}
                        value={item.paragraph}
                        onChange={(e) => {
                          const next = [...(draft.other_matter_items || [])];
                          next[idx] = { ...next[idx], paragraph: e.target.value };
                          updateDraft({ other_matter_items: next, has_other_matter: true });
                        }}
                      />
                    </div>
                  </SectionCard>
                ))}
                <div>
                  <Button variant="outline" size="sm" onClick={addOtherMatterItem} className="gap-1.5">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add other matter
                  </Button>
                </div>
              </section>
            </TabsContent>

            {/* 4) SA 720 */}
            <TabsContent value="sa720" className="mt-0 max-w-[860px] space-y-4">
              <SectionCard title={<label htmlFor="mr-board-report">Board's report and other information</label>}>
                <div>
                  <Select
                    value={draft.board_report_status || 'received_no_misstatement'}
                    onValueChange={(v) => updateDraft({ board_report_status: v as any })}
                  >
                    <SelectTrigger id="mr-board-report" className="max-w-md">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="received_no_misstatement">Received, no material misstatement</SelectItem>
                      <SelectItem value="received_material_misstatement">Received, material misstatement found</SelectItem>
                      <SelectItem value="not_received">Not received at the report date</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {draft.board_report_status === 'received_material_misstatement' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mr-misstatement">Misstatement details</Label>
                    <GrowingTextarea
                      id="mr-misstatement"
                      rows={4}
                      value={draft.board_report_misstatement_details || ''}
                      onChange={(e) => updateDraft({ board_report_misstatement_details: e.target.value })}
                    />
                  </div>
                )}
              </SectionCard>
            </TabsContent>

            {/* 5) Section 143(3) */}
            <TabsContent value="s143" className="mt-0 max-w-[860px] space-y-4">
              <p className="rounded-[10px] bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">143(3)(a) Details sought and obtained</span>
              </p>

              <Matter label="143(3)(b) Proper books of account" htmlFor="mr-143-b">
                <StatusSelect
                  label="143(3)(b) Proper books of account: status"
                  value={draft.clause_143_3_a_status}
                  onValueChange={(v) => updateDraft({ clause_143_3_a_status: v })}
                />
                <GrowingTextarea
                  id="mr-143-b"
                  rows={3}
                  value={draft.clause_143_3_a_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_a_details: e.target.value })}
                  placeholder="Details / remarks (optional)"
                />
              </Matter>

              <Matter label="143(3)(c) Branch returns">
                <div className="space-y-1.5">
                  <Label htmlFor="mr-143-c">Returns from branches not visited by you</Label>
                  <GrowingTextarea
                    id="mr-143-c"
                    rows={3}
                    value={draft.clause_143_3_c_branch_returns || ''}
                    onChange={(e) => updateDraft({ clause_143_3_c_branch_returns: e.target.value })}
                    placeholder="Remarks (optional)"
                  />
                </div>
              </Matter>

              {draft.has_going_concern_uncertainty && (
                <Matter label="143(3)(e) Going concern - SA 570 reporting" htmlFor="mr-143-e">
                  <p className="text-xs text-muted-foreground">
                    Shown because the going concern paragraph is included in the Opinion section.
                  </p>
                  <GrowingTextarea
                    id="mr-143-e"
                    rows={3}
                    value={draft.clause_143_3_e_going_concern_impact || ''}
                    onChange={(e) => updateDraft({ clause_143_3_e_going_concern_impact: e.target.value })}
                    placeholder="Provide details if going concern uncertainty requires reporting under Section 143(3)"
                    className={!draft.clause_143_3_e_going_concern_impact?.trim() ? 'bg-warning-soft' : ''}
                  />
                </Matter>
              )}

              <Matter label="143(3)(f) Internal Financial Controls (IFC)" htmlFor="mr-143-f">
                <GrowingTextarea
                  id="mr-143-f"
                  rows={3}
                  value={draft.clause_143_3_i_ifc_qualification || ''}
                  onChange={(e) => updateDraft({ clause_143_3_i_ifc_qualification: e.target.value })}
                  placeholder="Summary / qualification (optional)"
                />
              </Matter>

              <Matter label="143(3)(g) Directors disqualified (Section 164(2))" htmlFor="mr-143-g">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="mr-143-g-flag"
                    checked={Boolean(draft.clause_143_3_f_directors_disqualified)}
                    onCheckedChange={(v) => updateDraft({ clause_143_3_f_directors_disqualified: !!v })}
                  />
                  <Label htmlFor="mr-143-g-flag" className="font-normal">Disqualification identified</Label>
                </div>
                <GrowingTextarea
                  id="mr-143-g"
                  rows={3}
                  value={draft.clause_143_3_f_disqualified_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_f_disqualified_details: e.target.value })}
                  placeholder="Details (optional)"
                />
              </Matter>

              <Matter label="197(16) - Managerial Remuneration" htmlFor="mr-197">
                <StatusSelect
                  label="197(16) - Managerial Remuneration: status"
                  value={draft.clause_143_3_h_remuneration_status}
                  onValueChange={(v) => updateDraft({ clause_143_3_h_remuneration_status: v })}
                />
                <GrowingTextarea
                  id="mr-197"
                  rows={3}
                  value={draft.clause_143_3_h_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_h_details: e.target.value })}
                  placeholder="Details / remarks (optional)"
                />
              </Matter>
            </TabsContent>

            {/* 6) Rule 11 */}
            <TabsContent value="rule11" className="mt-0 max-w-[860px] space-y-4">
              <Matter label="Rule 11(a) Pending litigations">
                <ChoiceList
                  label="Rule 11(a) Pending litigations"
                  value={draft.rule_11_a_pending_litigations || ''}
                  onValueChange={(v) => updateDraft({ rule_11_a_pending_litigations: v })}
                  options={RULE_11_A_OPTIONS}
                />
                {draft.rule_11_a_pending_litigations === 'has_litigations_disclosed' && (
                  <div className="max-w-xs space-y-1.5">
                    <Label htmlFor="mr-r11a-note">Note reference</Label>
                    <Input
                      id="mr-r11a-note"
                      value={draft.rule_11_a_note_ref || ''}
                      onChange={(e) => updateDraft({ rule_11_a_note_ref: e.target.value })}
                    />
                  </div>
                )}
              </Matter>

              <Matter label="Rule 11(b) Long-term contracts / derivatives">
                <ChoiceList
                  label="Rule 11(b) Long-term contracts / derivatives"
                  value={draft.rule_11_b_long_term_contracts || ''}
                  onValueChange={(v) => updateDraft({ rule_11_b_long_term_contracts: v })}
                  options={RULE_11_B_OPTIONS}
                />
                {draft.rule_11_b_long_term_contracts === 'has_made_provision' && (
                  <div className="max-w-xs space-y-1.5">
                    <Label htmlFor="mr-r11b-note">Note reference</Label>
                    <Input
                      id="mr-r11b-note"
                      value={draft.rule_11_b_note_ref || ''}
                      onChange={(e) => updateDraft({ rule_11_b_note_ref: e.target.value })}
                    />
                  </div>
                )}
              </Matter>

              <Matter label="Rule 11(c) IEPF transfers">
                <StatusSelect
                  label="Rule 11(c) IEPF transfers: status"
                  value={draft.rule_11_c_iepf_status}
                  onValueChange={(v) => updateDraft({ rule_11_c_iepf_status: v })}
                />
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="mr-r11c-amount">Delayed amount, if any</Label>
                  <div className="relative">
                    <span
                      className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground"
                      aria-hidden="true"
                    >
                      ₹
                    </span>
                    <Input
                      id="mr-r11c-amount"
                      inputMode="decimal"
                      value={draft.rule_11_c_delay_amount == null ? '' : String(draft.rule_11_c_delay_amount)}
                      onChange={(e) => updateDraft({ rule_11_c_delay_amount: coerceNumber(e.target.value) })}
                      className="pl-7"
                    />
                  </div>
                </div>
                {(detailsInUse === 'c' || needsDetails(draft.rule_11_c_iepf_status, ['na', 'yes'], draft.rule_11_c_delay_details)) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mr-r11c-details">Details</Label>
                    <GrowingTextarea
                      id="mr-r11c-details" onFocus={() => setDetailsInUse('c')} onBlur={() => setDetailsInUse(null)}
                      rows={3}
                      value={draft.rule_11_c_delay_details || ''}
                      onChange={(e) => updateDraft({ rule_11_c_delay_details: e.target.value })}
                      placeholder="Details (optional)"
                    />
                  </div>
                )}
              </Matter>

              <Matter label="Rule 11(e) Funds routing via intermediaries">
                <p className="text-xs text-muted-foreground">
                  Covers both: (a) funds advanced via intermediaries and (b) funds received via intermediaries
                </p>
                <ChoiceList
                  label="Rule 11(e) Funds routing via intermediaries"
                  value={draft.rule_11_g_funds_advanced_status || 'yes'}
                  onValueChange={(v) => updateDraft({ rule_11_g_funds_advanced_status: v as StatusValue })}
                  options={RULE_11_E_OPTIONS}
                />
                {(detailsInUse === 'e' || needsDetails(draft.rule_11_g_funds_advanced_status, ['yes', null, undefined, ''], draft.rule_11_g_funds_advanced_details)) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mr-r11e-details">Details</Label>
                    <GrowingTextarea
                      id="mr-r11e-details" onFocus={() => setDetailsInUse('e')} onBlur={() => setDetailsInUse(null)}
                      rows={3}
                      value={draft.rule_11_g_funds_advanced_details || ''}
                      onChange={(e) => updateDraft({ rule_11_g_funds_advanced_details: e.target.value })}
                      placeholder="Details for the modified reporting"
                    />
                  </div>
                )}
                {(draft.rule_11_g_funds_advanced_status === 'no' || draft.rule_11_g_funds_advanced_status === 'qualified') && (
                  <ReferenceNote>
                    For different type of reporting for modification in above clauses relating to Rule 11(e), refer to Illustrative reporting formats on modifications in Implementation Guide on Reporting under Rule 11(e) & 11(f) issued by ICAI
                  </ReferenceNote>
                )}
              </Matter>

              <Matter label="Rule 11(f) Dividend (Section 123 compliance)">
                <ChoiceList
                  label="Rule 11(f) Dividend (Section 123 compliance)"
                  value={draft.rule_11_e_dividend_status || 'na'}
                  onValueChange={(v) => updateDraft({ rule_11_e_dividend_status: v as StatusValue })}
                  options={RULE_11_F_OPTIONS}
                />
                {(draft.rule_11_e_dividend_status === 'yes' || draft.rule_11_e_dividend_status === 'no' || draft.rule_11_e_dividend_status === 'qualified') && (
                  <>
                    <div className="max-w-xs space-y-1.5">
                      <Label htmlFor="mr-r11f-note">Note reference in financial statements</Label>
                      <Input
                        id="mr-r11f-note"
                        value={draft.rule_11_e_dividend_note_ref || ''}
                        onChange={(e) => updateDraft({ rule_11_e_dividend_note_ref: e.target.value })}
                        placeholder="Note number"
                      />
                    </div>
                    <div role="group" aria-labelledby="mr-r11f-types" className="space-y-2">
                      <p id="mr-r11f-types" className="text-sm font-semibold text-foreground">Select applicable dividend types</p>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="mr-r11f-interim-paid"
                          checked={Boolean(draft.rule_11_e_interim_dividend_paid)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_interim_dividend_paid: !!v })}
                        />
                        <Label htmlFor="mr-r11f-interim-paid" className="font-normal">(a) Interim dividend declared and paid</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="mr-r11f-interim-unpaid"
                          checked={Boolean(draft.rule_11_e_interim_dividend_declared_not_paid)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_interim_dividend_declared_not_paid: !!v })}
                        />
                        <Label htmlFor="mr-r11f-interim-unpaid" className="font-normal">(a) Interim dividend declared but not yet paid</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="mr-r11f-final-previous"
                          checked={Boolean(draft.rule_11_e_final_dividend_previous_year)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_final_dividend_previous_year: !!v })}
                        />
                        <Label htmlFor="mr-r11f-final-previous" className="font-normal">(b) Final dividend paid for previous year</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="mr-r11f-final-proposed"
                          checked={Boolean(draft.rule_11_e_final_dividend_proposed)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_final_dividend_proposed: !!v })}
                        />
                        <Label htmlFor="mr-r11f-final-proposed" className="font-normal">(c) Final dividend proposed for current year</Label>
                      </div>
                    </div>
                  </>
                )}
                {(draft.rule_11_e_dividend_status === 'no' || draft.rule_11_e_dividend_status === 'qualified') && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="mr-r11f-details">Details</Label>
                      <GrowingTextarea
                        id="mr-r11f-details"
                        rows={4}
                        value={draft.rule_11_e_dividend_details || ''}
                        onChange={(e) => updateDraft({ rule_11_e_dividend_details: e.target.value })}
                        placeholder="Provide detailed reporting for modifications/non-compliance in Rule 11(f)"
                      />
                    </div>
                    <ReferenceNote>
                      For different type of reporting for modification in above clauses relating to Rule 11(f), refer to Illustrative reporting formats on modifications in Implementation Guide on Reporting under Rule 11(e) & 11(f) issued by ICAI
                    </ReferenceNote>
                  </>
                )}
              </Matter>

              <Matter label="Rule 11(g) Audit trail (Rule 3(1))">
                <ChoiceList
                  label="Rule 11(g) Audit trail (Rule 3(1))"
                  value={draft.rule_11_f_audit_trail_status || ''}
                  onValueChange={(v) => updateDraft({ rule_11_f_audit_trail_status: v as StatusValue })}
                  options={RULE_11_G_OPTIONS}
                />
                {(detailsInUse === 'g' || needsDetails(draft.rule_11_f_audit_trail_status, ['yes'], draft.rule_11_f_audit_trail_details)) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mr-r11g-details">Details</Label>
                    <GrowingTextarea
                      id="mr-r11g-details" onFocus={() => setDetailsInUse('g')} onBlur={() => setDetailsInUse(null)}
                      rows={3}
                      value={draft.rule_11_f_audit_trail_details || ''}
                      onChange={(e) => updateDraft({ rule_11_f_audit_trail_details: e.target.value })}
                    />
                  </div>
                )}
                {(draft.rule_11_f_audit_trail_status === 'no' || draft.rule_11_f_audit_trail_status === 'qualified') && (
                  <ReferenceNote>
                    Refer various illustrations given in Implementation Guide on Reporting under Rule 11(g) of the Companies (Audit and Auditors) Rules, 2014
                  </ReferenceNote>
                )}
              </Matter>
            </TabsContent>

            {/* 7) Preview */}
            <TabsContent value="preview" className="mt-0 min-h-0 flex-1 flex-col gap-3 data-[state=active]:flex">
              {hasSavedPreview && <Callout className="max-w-[860px]">{SAVED_PREVIEW_TEXT}</Callout>}
              <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin rounded-[10px] bg-muted p-6 dark:bg-muted-foreground/25">
                <div className="mx-auto min-h-full max-w-3xl space-y-3 rounded-sm bg-card px-12 py-10 font-serif shadow-md">
                  {previewBlocks
                    .filter((b) => b.kind !== 'signature')
                    .slice(0, 18)
                    .map((b, idx) => (
                      <p
                        key={idx}
                        className={
                          b.kind === 'title' || b.kind === 'subtitle' || b.kind === 'heading' || b.kind === 'subheading'
                            ? 'text-sm font-bold whitespace-pre-wrap'
                            : 'text-sm leading-6 whitespace-pre-wrap'
                        }
                      >
                        {'text' in b ? (b as any).text : ''}
                      </p>
                    ))}
                  <p className="text-xs text-muted-foreground">(Preview truncated; open full preview.)</p>
                </div>
              </div>
            </TabsContent>
          </div>
        </div>
      </Tabs>
    </Panel>
  );
}
