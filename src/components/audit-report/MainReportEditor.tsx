import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Save, Loader2, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { KeyAuditMattersEditor } from './KeyAuditMattersEditor';
import {
  Box, Callout, Panel, PanelBody, PanelHeader, dangerOutline,
  railCaption, railColumn, railLayout, railList, railTrigger,
} from '@/components/vera/layout';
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

interface MainReportEditorProps {
  engagementId: string;
  clientName: string;
  financialYear: string;
  onSetupRefresh?: () => void;
  /** T-141: the report is finalised or the assignment closed, so key audit matters and their files are read only. */
  kamLocked?: boolean;
}

const statusItems = STATUS_OPTIONS;
const KAM_ENABLED = false;

function coerceNumber(value: string) {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function StatusSelect({
  value,
  onValueChange,
}: {
  value: StatusValue | null | undefined;
  onValueChange: (v: StatusValue) => void;
}) {
  return (
    <Select value={(value || '') as any} onValueChange={(v) => onValueChange(v as StatusValue)}>
      <SelectTrigger>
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

export function MainReportEditor({ engagementId, clientName, financialYear, onSetupRefresh, kamLocked = false }: MainReportEditorProps) {
  // T-146: the branches on the client form that another auditor audits
  const { currentEngagement } = useEngagement();
  const { branches: clientBranches } = useClientBranches(currentEngagement?.id === engagementId ? currentEngagement?.client_id : null);
  const branchAuditorLines = clientBranches
    .filter((b) => b.audited_by === 'branch_auditor')
    .map((b) => `${branchLine(b)}${b.branch_auditor ? ` (audited by ${b.branch_auditor})` : ''}`);
  const [activeTab, setActiveTab] = useState('configuration');
  const [previewMode, setPreviewMode] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewSeeded, setPreviewSeeded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ifcManualOverride, setIfcManualOverride] = useState(false);
  const optionalTabLabel = KAM_ENABLED ? 'KAM/EoM/Other Matter' : 'EoM/Other Matter';
  const standardsReference = KAM_ENABLED
    ? 'SA 701 - KAM; SA 706 - EoM/Other Matter'
    : 'SA 706 - EoM/Other Matter';

  const { setup, saveSetup } = useAuditReportSetup(engagementId);
  const { content, loading: contentLoading, saveContent } = useAuditReportContent(engagementId);
  const { kams } = useKeyAuditMatters(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const {
    document: previewDocument,
    saving: previewSaving,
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
  const [editorBasis, setEditorBasis] = useState<string>('');

  // Auto-calculate IFC applicability unless user has overridden it
  useEffect(() => {
    if (!setup || computedIfcApplicability == null || ifcOverrideActive) return;

    if (setup.ifc_applicable !== computedIfcApplicability) {
      saveSetupPatch({ ifc_applicable: computedIfcApplicability });
    }
  }, [setup?.ifc_applicable, computedIfcApplicability, ifcOverrideActive]);

  useEffect(() => {
    if (!setup || !isPublicCompanyType || ifcOverrideActive) return;

    const patch: Record<string, any> = {};

    if (!setup.is_public_company) patch.is_public_company = true;
    if (!setup.cash_flow_required) patch.cash_flow_required = true;
    if (!setup.ifc_applicable) patch.ifc_applicable = true;
    if (setup.is_private_exceeding_threshold) patch.is_private_exceeding_threshold = false;
    if (setup.is_private_non_exceeding_threshold) patch.is_private_non_exceeding_threshold = false;

    if (Object.keys(patch).length === 0) return;

    saveSetupPatch(patch);
  }, [
    setup?.company_type,
    setup?.is_public_company,
    setup?.cash_flow_required,
    setup?.ifc_applicable,
    setup?.is_private_exceeding_threshold,
    setup?.is_private_non_exceeding_threshold,
    isPublicCompanyType,
    ifcOverrideActive,
  ]);

  useEffect(() => {
    if (!setup || isPublicCompanyType) return;
    if (!setup.is_public_company) return;
    saveSetupPatch({ is_public_company: false });
  }, [setup?.company_type, setup?.is_public_company, isPublicCompanyType]);

  useEffect(() => {
    if (content?.id) setDraft(content);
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
    setPreviewHtml(saved || generatedPreviewHtml);
    setPreviewSeeded(true);
  }, [previewMode, previewSeeded, previewDocument?.content_html, generatedPreviewHtml]);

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
      toast.error('Select Profit or Loss in Config before previewing the report.');
      setActiveTab('configuration');
      return;
    }
    if (!ensureBasisForModifiedOpinion()) return;
    setPreviewMode(true);
  };

  const saveDraft = async () => {
    if (!draft) return;
    if (!ensureBasisForModifiedOpinion()) return;
    setSaving(true);
    const saved = await saveContent(draft);
    setSaving(false);
    if (saved) toast.success('Main report saved');
  };

  const savePreview = async () => {
    const html = previewHtml.trim();
    if (!html) {
      toast.error('Preview is empty.');
      return;
    }
    const saved = await savePreviewDocument(html, MAIN_REPORT_PREVIEW_TITLE);
    if (saved) toast.success('Preview saved');
  };

  const resetPreview = () => {
    setPreviewHtml(generatedPreviewHtml);
  };

  const saveSetupPatch = async (patch: Record<string, any>) => {
    setSaving(true);
    const saved = await saveSetup(patch);
    setSaving(false);
    if (saved) {
      toast.success('Configuration saved');
      if (
        onSetupRefresh &&
        (Object.prototype.hasOwnProperty.call(patch, 'ifc_applicable') ||
          Object.prototype.hasOwnProperty.call(patch, 'company_profit_or_loss'))
      ) {
        onSetupRefresh();
      }
    }
  };

  // Helper function to update IFC criteria checkboxes and reset manual override
  const updateIfcCriteria = (patch: Record<string, any>) => {
    setIfcManualOverride(false); // Reset manual override when criteria change
    saveSetupPatch(patch);
  };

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

  if (contentLoading || !draft) {
    return (
      <Card>
        <CardContent className="py-10 text-center">
          <div className="inline-flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading report editor...
          </div>
        </CardContent>
      </Card>
    );
  }

  if (previewMode) {
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <PanelHeader
          title="Report Preview"
          subtitle="Generated from current configuration and saved content"
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => setPreviewMode(false)}>
                Back to Edit
              </Button>
              <Button variant="outline" size="sm" onClick={resetPreview}>
                Reset to Template
              </Button>
              <Button size="sm" onClick={savePreview} disabled={previewSaving}>
                {previewSaving ? 'Saving...' : 'Save Preview'}
              </Button>
            </>
          }
        />
        <PanelBody>
          <style>{REPORT_PREVIEW_STYLES}</style>
          <RichTextEditor value={previewHtml} onChange={setPreviewHtml} className="report-preview" />
          <p className="mt-2 text-xs text-muted-foreground">
            Edits in this preview are used for exports.
          </p>
        </PanelBody>
      </Panel>
    );
  }

  const sections: { value: string; label: string; subtitle: string }[] = [
    { value: 'configuration', label: 'Config', subtitle: 'Choose the cases that apply to this entity' },
    { value: 'opinion', label: 'Opinion', subtitle: 'Type of opinion and going concern paragraph' },
    { value: 'optional', label: optionalTabLabel, subtitle: KAM_ENABLED ? 'SA 701 and SA 706 paragraphs' : 'SA 706 paragraphs' },
    { value: 'sa720', label: 'Other Info – SA 720', subtitle: "Board's report and other information" },
    { value: 's143', label: '143(3) – Co Act', subtitle: 'Companies Act, 2013 reporting matters' },
    { value: 'rule11', label: 'Rule 11 – Co Audit Rule', subtitle: 'Companies (Audit and Auditors) Rules, 2014 reporting matters' },
    { value: 'preview', label: 'Preview', subtitle: 'Live preview of the report' },
  ];
  const activeSection = sections.find((s) => s.value === activeTab) ?? sections[0];

  return (
    <Panel className="min-h-0 flex-1 overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            if (!hasProfitOrLoss && value !== 'configuration') {
              toast.error('Select Profit or Loss in Config before continuing.');
              return;
            }
            setActiveTab(value);
          }}
          orientation="vertical"
          className={railLayout}
        >
          <div className={railColumn}>
            <p className={railCaption}>Main Audit Report</p>
            <TabsList className={railList}>
              {sections.map((s) => (
                <TabsTrigger key={s.value} value={s.value} className={railTrigger}>
                  {s.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <div className="flex min-h-0 min-w-0 flex-col">
            <PanelHeader
              title={activeSection.label}
              subtitle={activeSection.subtitle}
              actions={
                <>
                  {activeTab === 'preview' && (
                    <Button variant="outline" size="sm" onClick={openPreview} className="gap-2">
                      <ExternalLink className="h-4 w-4" />
                      Open full preview
                    </Button>
                  )}
                  <Button size="sm" onClick={saveDraft} className="gap-2" disabled={saving}>
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save
                  </Button>
                </>
              }
            />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin px-5 py-4">

          {/* 1) Configuration */}
          <TabsContent value="configuration" className="mt-0">
            {!setup ? (
              <p className="text-sm text-muted-foreground">Setup not found. Complete the Setup step first.</p>
            ) : (
              <div className="space-y-3">
                <Callout>
                  <p>
                    <span className="font-semibold">Instruction:</span> Select all cases that are applicable to the entity for the relevant financial year.
                  </p>
                  {!hasProfitOrLoss && <p>Select Profit or Loss to enable the rest of the configuration.</p>}
                </Callout>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <Box title="Company Result for the Year">
                  <ToggleGroup
                    type="single"
                    value={setup.company_profit_or_loss || ''}
                    onValueChange={(value) => {
                      if (!value) return;
                      saveSetupPatch({ company_profit_or_loss: value });
                    }}
                    className="inline-flex justify-start gap-1 rounded-lg bg-muted p-1"
                  >
                    <ToggleGroupItem value="profit" aria-label="Profit" className="h-8 px-6 data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-sm">
                      Profit
                    </ToggleGroupItem>
                    <ToggleGroupItem value="loss" aria-label="Loss" className="h-8 px-6 data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-sm">
                      Loss
                    </ToggleGroupItem>
                  </ToggleGroup>
                  </Box>

                  <Box title="Reporting Applicability">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(setup.cash_flow_required)}
                          disabled={configDisabled}
                          onCheckedChange={(v) => saveSetupPatch({ cash_flow_required: !!v })}
                        />
                        <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>
                          Cash Flow Statement included
                        </Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(setup.ifc_applicable)}
                          disabled={configDisabled}
                          onCheckedChange={(v) => {
                            const nextValue = !!v;
                            const override =
                              computedIfcApplicability != null && nextValue !== computedIfcApplicability;
                            setIfcManualOverride(override);
                            saveSetupPatch({ ifc_applicable: nextValue });
                          }}
                        />
                        <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>
                          IFC reporting applicable
                        </Label>
                        {ifcOverrideActive && (
                          <span className="text-xs text-amber-600 font-medium">manual override</span>
                        )}
                      </div>
                    </div>
                  </Box>

                  <Box title="Company Classification">
                    <div className="space-y-2">
                      <div className="flex items-start gap-2">
                        <Checkbox
                          checked={Boolean(setup.is_public_company)}
                          disabled={!isPublicCompanyType || configDisabled}
                          onCheckedChange={(v) => updateIfcCriteria({ is_public_company: !!v })}
                        />
                        <Label
                          className={`font-normal ${
                            !isPublicCompanyType || configDisabled ? 'text-muted-foreground' : ''
                          }`}
                        >
                          Public Company
                        </Label>
                      </div>

                      <div className="flex items-start gap-2">
                        <Checkbox
                          checked={Boolean(setup.is_private_exceeding_threshold)}
                          disabled={isPublicCompanyType || configDisabled}
                          onCheckedChange={(v) => updateIfcCriteria({ is_private_exceeding_threshold: !!v })}
                        />
                        <Label className={`font-normal ${isPublicCompanyType || configDisabled ? 'text-muted-foreground' : ''}`}>
                          Private limited company with Previous year turnover is Rs 50 Crores or more
                        </Label>
                      </div>

                      <div className="flex items-start gap-2">
                        <Checkbox
                          checked={Boolean(setup.is_private_non_exceeding_threshold)}
                          disabled={isPublicCompanyType || configDisabled}
                          onCheckedChange={(v) => updateIfcCriteria({ is_private_non_exceeding_threshold: !!v })}
                        />
                        <Label className={`font-normal ${isPublicCompanyType || configDisabled ? 'text-muted-foreground' : ''}`}>
                          Private limited company with Current year during at any point of time exceeding Rs 25 Crores
                        </Label>
                      </div>
                    </div>
                  </Box>

                  <Box title="Other Attributes (as applicable)">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:grid-rows-3 sm:grid-flow-col">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(setup.is_holding_company)}
                        disabled={configDisabled}
                        onCheckedChange={(v) => updateIfcCriteria({ is_holding_company: !!v })}
                      />
                      <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>is a holding company</Label>
                    </div>

                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(setup.is_subsidiary)}
                        disabled={configDisabled}
                        onCheckedChange={(v) => updateIfcCriteria({ is_subsidiary: !!v })}
                      />
                      <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>is a subsidiary</Label>
                    </div>

                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(setup.has_associates)}
                        disabled={configDisabled}
                        onCheckedChange={(v) => saveSetupPatch({ has_associates: !!v })}
                      />
                      <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>has associates</Label>
                    </div>

                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(setup.has_predecessor_auditor)}
                        disabled={configDisabled}
                        onCheckedChange={(v) => saveSetupPatch({ has_predecessor_auditor: !!v })}
                      />
                      <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>Predecessor auditor</Label>
                    </div>

                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(setup.has_branch_auditors)}
                        disabled={configDisabled}
                        onCheckedChange={(v) => saveSetupPatch({ has_branch_auditors: !!v })}
                      />
                      <Label className={`font-normal ${configDisabled ? 'text-muted-foreground' : ''}`}>Branch auditors involved</Label>
                    </div>
                  </div>
                {setup.has_predecessor_auditor && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Predecessor auditor name</Label>
                      <Input
                        value={setup.predecessor_auditor_name || ''}
                        disabled={configDisabled}
                        onChange={(e) => saveSetupPatch({ predecessor_auditor_name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Predecessor report date</Label>
                      <Input
                        type="date"
                        value={setup.predecessor_report_date || ''}
                        disabled={configDisabled}
                        onChange={(e) => saveSetupPatch({ predecessor_report_date: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {branchAuditorLines.length > 0 && (!setup.has_branch_auditors || !(setup.branch_locations || '').trim()) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2 text-sm">
                    <span className="text-muted-foreground">
                      The client form lists {branchAuditorLines.length} branch{branchAuditorLines.length === 1 ? '' : 'es'} audited by a branch auditor.
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={configDisabled}
                      onClick={() => saveSetupPatch({ has_branch_auditors: true, branch_locations: branchAuditorLines.join('; ') })}
                    >
                      Use them
                    </Button>
                  </div>
                )}

                {setup.has_branch_auditors && (
                  <div className="space-y-2">
                    <Label>Branch locations</Label>
                    <Textarea
                      value={setup.branch_locations || ''}
                      disabled={configDisabled}
                      onChange={(e) => saveSetupPatch({ branch_locations: e.target.value })}
                      rows={2}
                      placeholder="List branch locations (comma-separated)"
                    />
                  </div>
                )}

                  </Box>
                </div>

                <Box title="Annexure numbers">
                <div className="flex flex-wrap gap-6">
                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      <Label>CARO Report Annexure Number</Label>
                      <Input
                        value={setup.caro_annexure_letter || ''}
                        disabled={configDisabled || setup.caro_applicable_status === 'not_applicable'}
                        onChange={(e) => saveSetupPatch({ caro_annexure_letter: e.target.value })}
                        placeholder="A"
                        className="w-48"
                      />
                    </div>
                    {setup.caro_applicable_status === 'not_applicable' && (
                      <p className="text-xs text-muted-foreground">Disabled because CARO is not applicable.</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      <Label>IFC Report Annexure Number</Label>
                      <Input
                        value={setup.ifc_annexure_letter || ''}
                        disabled={configDisabled || !setup.ifc_applicable}
                        onChange={(e) => saveSetupPatch({ ifc_annexure_letter: e.target.value })}
                        placeholder="B"
                        className="w-48"
                      />
                    </div>
                    {!setup.ifc_applicable && (
                      <p className="text-xs text-muted-foreground">Disabled because IFC reporting is not applicable.</p>
                    )}
                  </div>
                </div>
                </Box>
              </div>
            )}
          </TabsContent>

          {/* 2) Opinion */}
          <TabsContent value="opinion" className="mt-0 max-w-4xl space-y-4">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="w-64 space-y-1.5">
                <Label>Opinion type</Label>
                <Select
                  value={draft.opinion_type}
                  onValueChange={(v) => handleOpinionTypeChange(v as AuditReportMainContent['opinion_type'])}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select opinion" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unqualified">Unqualified (Clean)</SelectItem>
                    <SelectItem value="qualified">Qualified</SelectItem>
                    <SelectItem value="adverse">Adverse</SelectItem>
                    <SelectItem value="disclaimer">Disclaimer</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex h-9 items-center gap-2">
                <Checkbox
                  checked={Boolean(draft.has_going_concern_uncertainty)}
                  onCheckedChange={(v) => updateDraft({ has_going_concern_uncertainty: !!v })}
                />
                <Label className="font-normal">Include going concern uncertainty paragraph</Label>
              </div>
            </div>

            {draft.opinion_type !== 'unqualified' && (
              <div className="space-y-2">
                <Label>Basis for opinion (editable)</Label>
                <Textarea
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
                />
                <p className="text-xs text-muted-foreground">Required for qualified, adverse, and disclaimer opinions.</p>
              </div>
            )}

            {draft.has_going_concern_uncertainty && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 md:col-span-2">
                  <Label>Going concern details</Label>
                  <Textarea
                    rows={3}
                    value={draft.going_concern_details || ''}
                    onChange={(e) => updateDraft({ going_concern_details: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Note reference</Label>
                  <Input
                    value={draft.going_concern_note_ref || ''}
                    onChange={(e) => updateDraft({ going_concern_note_ref: e.target.value })}
                  />
                </div>
              </div>
            )}
          </TabsContent>

          {/* 3) Optional paragraphs */}
          <TabsContent value="optional" className="mt-0 space-y-3">
            <Callout>
              <p>
                <span className="font-semibold">Standards Reference:</span> {standardsReference}
              </p>
            </Callout>
            
            {KAM_ENABLED && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-1">
                    <Label>Key Audit Matters</Label>
                    <p className="text-sm text-muted-foreground">Toggle inclusion and manage KAMs</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={Boolean(draft.include_kam)}
                      onCheckedChange={(v) => updateDraft({ include_kam: !!v })}
                    />
                    <Label className="font-normal">Include KAM section</Label>
                  </div>
                </div>
                {draft.include_kam && <KeyAuditMattersEditor engagementId={engagementId} locked={kamLocked} />}

                <Separator />
              </>
            )}

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">Emphasis of Matter</Label>
                <p className="text-sm text-muted-foreground">Add one or more emphasis paragraphs</p>
              </div>
              <Button variant="outline" size="sm" onClick={addEomItem}>
                <Plus className="h-4 w-4" />
                Add item
              </Button>
            </div>

            {(draft.emphasis_of_matter_items || []).map((item, idx) => (
              <div key={idx} className="space-y-3 rounded-[10px] border bg-muted/30 px-4 py-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Title</Label>
                      <Input
                        value={item.title}
                        onChange={(e) => {
                          const next = [...(draft.emphasis_of_matter_items || [])];
                          next[idx] = { ...next[idx], title: e.target.value, is_example: false };
                          updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Note reference</Label>
                      <Input
                        value={item.note_ref || ''}
                        onChange={(e) => {
                          const next = [...(draft.emphasis_of_matter_items || [])];
                          next[idx] = { ...next[idx], note_ref: e.target.value, is_example: false };
                          updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                        }}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Paragraph</Label>
                    <Textarea
                      rows={3}
                      value={item.paragraph}
                      onChange={(e) => {
                        const next = [...(draft.emphasis_of_matter_items || [])];
                        next[idx] = { ...next[idx], paragraph: e.target.value, is_example: false };
                        updateDraft({ emphasis_of_matter_items: next, has_emphasis_of_matter: true });
                      }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      className={dangerOutline}
                      onClick={() => {
                        const next = (draft.emphasis_of_matter_items || []).filter((_, i) => i !== idx);
                        updateDraft({
                          emphasis_of_matter_items: next,
                          has_emphasis_of_matter: next.length > 0,
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
                    </Button>
                  </div>
              </div>
            ))}

            <Separator />

            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">Other Matter</Label>
                <p className="text-sm text-muted-foreground">Add one or more other matter paragraphs</p>
              </div>
              <Button variant="outline" size="sm" onClick={addOtherMatterItem}>
                <Plus className="h-4 w-4" />
                Add item
              </Button>
            </div>

            {(draft.other_matter_items || []).map((item, idx) => (
              <div key={idx} className="space-y-3 rounded-[10px] border bg-muted/30 px-4 py-3">
                  <div className="space-y-2">
                    <Label>Title</Label>
                    <Input
                      value={item.title}
                      onChange={(e) => {
                        const next = [...(draft.other_matter_items || [])];
                        next[idx] = { ...next[idx], title: e.target.value };
                        updateDraft({ other_matter_items: next, has_other_matter: true });
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Paragraph</Label>
                    <Textarea
                      rows={3}
                      value={item.paragraph}
                      onChange={(e) => {
                        const next = [...(draft.other_matter_items || [])];
                        next[idx] = { ...next[idx], paragraph: e.target.value };
                        updateDraft({ other_matter_items: next, has_other_matter: true });
                      }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      className={dangerOutline}
                      onClick={() => {
                        const next = (draft.other_matter_items || []).filter((_, i) => i !== idx);
                        updateDraft({
                          other_matter_items: next,
                          has_other_matter: next.length > 0,
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
                    </Button>
                  </div>
              </div>
            ))}
          </TabsContent>

          {/* 4) SA 720 */}
          <TabsContent value="sa720" className="mt-0 max-w-4xl space-y-4">
            <div className="max-w-md space-y-1.5">
              <Label>Board report / other information status</Label>
              <Select
                value={draft.board_report_status || 'received_no_misstatement'}
                onValueChange={(v) => updateDraft({ board_report_status: v as any })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="received_no_misstatement">Received - no material misstatement</SelectItem>
                  <SelectItem value="received_material_misstatement">Received - material misstatement found</SelectItem>
                  <SelectItem value="not_received">Not received at report date</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {draft.board_report_status === 'received_material_misstatement' && (
              <div className="space-y-2">
                <Label>Misstatement details</Label>
                <Textarea
                  rows={4}
                  value={draft.board_report_misstatement_details || ''}
                  onChange={(e) => updateDraft({ board_report_misstatement_details: e.target.value })}
                />
              </div>
            )}
          </TabsContent>

          {/* 5) Section 143(3) */}
          <TabsContent value="s143" className="mt-0">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 [&_textarea]:max-h-[108px] [&_textarea]:min-h-[64px] [&_textarea]:resize-y">
              <div className="col-span-full rounded-[10px] border bg-card px-4 py-3">
                <Label className="text-foreground font-semibold">143(3)(a) Details sought and obtained</Label>
              </div>
              <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>143(3)(b) Proper books of account</Label>
                <StatusSelect
                  value={draft.clause_143_3_a_status}
                  onValueChange={(v) => updateDraft({ clause_143_3_a_status: v })}
                />
                <Textarea
                  rows={3}
                  value={draft.clause_143_3_a_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_a_details: e.target.value })}
                  placeholder="Details / remarks (optional)"
                />
              </div>

              <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>143(3)(c) Branch returns</Label>
                <Textarea
                  rows={3}
                  value={draft.clause_143_3_c_branch_returns || ''}
                  onChange={(e) => updateDraft({ clause_143_3_c_branch_returns: e.target.value })}
                />
              </div>

              {draft.has_going_concern_uncertainty && (
                <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                  <Label>143(3)(e) Going concern - SA 570 reporting</Label>
                  <p className="text-sm text-muted-foreground">
                    This field appears because you have marked "Material Uncertainty - Going Concern" in the Opinion section.
                  </p>
                  <Textarea
                    rows={3}
                    value={draft.clause_143_3_e_going_concern_impact || ''}
                    onChange={(e) => updateDraft({ clause_143_3_e_going_concern_impact: e.target.value })}
                    placeholder="Provide details if going concern uncertainty requires reporting under Section 143(3)"
                    className={!draft.clause_143_3_e_going_concern_impact?.trim() ? 'bg-yellow-50' : ''}
                  />
                </div>
              )}

              <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>143(3)(f) Internal Financial Controls (IFC)</Label>
                <Textarea
                  rows={3}
                  value={draft.clause_143_3_i_ifc_qualification || ''}
                  onChange={(e) => updateDraft({ clause_143_3_i_ifc_qualification: e.target.value })}
                  placeholder="Summary / qualification (optional)"
                />
              </div>

              <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>143(3)(g) Directors disqualified (Section 164(2))</Label>
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={Boolean(draft.clause_143_3_f_directors_disqualified)}
                    onCheckedChange={(v) => updateDraft({ clause_143_3_f_directors_disqualified: !!v })}
                  />
                  <Label className="font-normal">Disqualification identified</Label>
                </div>
                <Textarea
                  rows={3}
                  value={draft.clause_143_3_f_disqualified_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_f_disqualified_details: e.target.value })}
                  placeholder="Details (optional)"
                />
              </div>

              <div className="space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>197(16) - Managerial Remuneration</Label>
                <StatusSelect
                  value={draft.clause_143_3_h_remuneration_status}
                  onValueChange={(v) => updateDraft({ clause_143_3_h_remuneration_status: v })}
                />
                <Textarea
                  rows={3}
                  value={draft.clause_143_3_h_details || ''}
                  onChange={(e) => updateDraft({ clause_143_3_h_details: e.target.value })}
                  placeholder="Details / remarks (optional)"
                />
              </div>
            </div>
          </TabsContent>

          {/* 6) Rule 11 */}
          <TabsContent value="rule11" className="mt-0">
            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3 [&_button[role=combobox]>span]:truncate [&_textarea]:min-h-[64px]">
              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(a) Pending litigations</Label>
                <Select
                  value={draft.rule_11_a_pending_litigations || ''}
                  onValueChange={(v) => updateDraft({ rule_11_a_pending_litigations: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="has_litigations_disclosed">Pending litigation present and impact disclosed in financial statements</SelectItem>
                    <SelectItem value="has_litigations_not_disclosed">Pending litigation present but NOT disclosed in the financial statements</SelectItem>
                    <SelectItem value="no_litigations">No pending litigation exists which would impact its financial position</SelectItem>
                  </SelectContent>
                </Select>
                {draft.rule_11_a_pending_litigations === 'has_litigations_disclosed' && (
                  <div className="space-y-2">
                    <Label className="text-sm">Note reference</Label>
                    <Input
                      value={draft.rule_11_a_note_ref || ''}
                      onChange={(e) => updateDraft({ rule_11_a_note_ref: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(b) Long-term contracts / derivatives</Label>
                <Select
                  value={draft.rule_11_b_long_term_contracts || ''}
                  onValueChange={(v) => updateDraft({ rule_11_b_long_term_contracts: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="has_made_provision">Has made provision of material foreseeable losses on long-term contracts including derivative contracts and disclosed in financial statements</SelectItem>
                    <SelectItem value="has_not_made_provision">Has NOT made provision of material foreseeable losses on long-term contracts including derivative contracts</SelectItem>
                    <SelectItem value="no_contracts">The Company did not have any long-term contracts including derivative contracts as at financial year end</SelectItem>
                  </SelectContent>
                </Select>
                {draft.rule_11_b_long_term_contracts === 'has_made_provision' && (
                  <div className="space-y-2">
                    <Label className="text-sm">Note reference</Label>
                    <Input
                      value={draft.rule_11_b_note_ref || ''}
                      onChange={(e) => updateDraft({ rule_11_b_note_ref: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(c) IEPF transfers</Label>
                <StatusSelect
                  value={draft.rule_11_c_iepf_status}
                  onValueChange={(v) => updateDraft({ rule_11_c_iepf_status: v })}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-sm">Delay amount (if any)</Label>
                    <Input
                      value={draft.rule_11_c_delay_amount == null ? '' : String(draft.rule_11_c_delay_amount)}
                      onChange={(e) => updateDraft({ rule_11_c_delay_amount: coerceNumber(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                </div>
                <Textarea
                  rows={3}
                  value={draft.rule_11_c_delay_details || ''}
                  onChange={(e) => updateDraft({ rule_11_c_delay_details: e.target.value })}
                  placeholder="Details (optional)"
                />
              </div>

              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(e) Funds routing via intermediaries</Label>
                <div className="text-sm text-muted-foreground mb-2">
                  Covers both: (a) funds advanced via intermediaries and (b) funds received via intermediaries
                </div>
                <Select
                  value={draft.rule_11_g_funds_advanced_status || 'yes'}
                  onValueChange={(v) => updateDraft({ rule_11_g_funds_advanced_status: v as StatusValue })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">Yes / Standard paragraph (no funds routed)</SelectItem>
                    <SelectItem value="no">No / Non-compliance (provide details)</SelectItem>
                    <SelectItem value="qualified">Qualified / With remarks (provide details)</SelectItem>
                  </SelectContent>
                </Select>
                {(draft.rule_11_g_funds_advanced_status === 'no' || draft.rule_11_g_funds_advanced_status === 'qualified') && (
                  <div className="text-sm text-muted-foreground bg-muted p-2 rounded">
                    <strong>Reference:</strong> For different type of reporting for modification in above clauses relating to Rule 11(e), refer to Illustrative reporting formats on modifications in Implementation Guide on Reporting under Rule 11(e) & 11(f) issued by ICAI
                  </div>
                )}
                <Textarea
                  rows={3}
                  value={draft.rule_11_g_funds_advanced_details || ''}
                  onChange={(e) => updateDraft({ rule_11_g_funds_advanced_details: e.target.value })}
                  placeholder="Details for modified reporting (only if selecting No or Qualified)"
                />
              </div>

              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(f) Dividend (Section 123 compliance)</Label>
                <Select
                  value={draft.rule_11_e_dividend_status || 'na'}
                  onValueChange={(v) => updateDraft({ rule_11_e_dividend_status: v as StatusValue })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="na">Not applicable - No dividend</SelectItem>
                    <SelectItem value="yes">Yes / Complied - Standard reporting</SelectItem>
                    <SelectItem value="no">No / Non-compliance</SelectItem>
                    <SelectItem value="qualified">Qualified / With modifications</SelectItem>
                  </SelectContent>
                </Select>
                {(draft.rule_11_e_dividend_status === 'yes' || draft.rule_11_e_dividend_status === 'no' || draft.rule_11_e_dividend_status === 'qualified') && (
                  <>
                    <div className="space-y-2">
                      <Label className="text-sm">Note reference in financial statements</Label>
                      <Input
                        value={draft.rule_11_e_dividend_note_ref || ''}
                        onChange={(e) => updateDraft({ rule_11_e_dividend_note_ref: e.target.value })}
                        placeholder="Note number"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-sm font-semibold">Select applicable dividend types:</Label>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(draft.rule_11_e_interim_dividend_paid)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_interim_dividend_paid: !!v })}
                        />
                        <Label className="font-normal">(a) Interim dividend declared and paid</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(draft.rule_11_e_interim_dividend_declared_not_paid)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_interim_dividend_declared_not_paid: !!v })}
                        />
                        <Label className="font-normal">(a) Interim dividend declared but not yet paid</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(draft.rule_11_e_final_dividend_previous_year)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_final_dividend_previous_year: !!v })}
                        />
                        <Label className="font-normal">(b) Final dividend paid for previous year</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={Boolean(draft.rule_11_e_final_dividend_proposed)}
                          onCheckedChange={(v) => updateDraft({ rule_11_e_final_dividend_proposed: !!v })}
                        />
                        <Label className="font-normal">(c) Final dividend proposed for current year</Label>
                      </div>
                    </div>
                  </>
                )}
                {(draft.rule_11_e_dividend_status === 'no' || draft.rule_11_e_dividend_status === 'qualified') && (
                  <>
                    <Textarea
                      rows={4}
                      value={draft.rule_11_e_dividend_details || ''}
                      onChange={(e) => updateDraft({ rule_11_e_dividend_details: e.target.value })}
                      placeholder="Provide detailed reporting for modifications/non-compliance in Rule 11(f)"
                    />
                    <div className="text-sm text-muted-foreground bg-muted p-2 rounded">
                      <strong>Reference:</strong> For different type of reporting for modification in above clauses relating to Rule 11(f), refer to Illustrative reporting formats on modifications in Implementation Guide on Reporting under Rule 11(e) & 11(f) issued by ICAI
                    </div>
                  </>
                )}
              </div>

              <div className="min-w-0 space-y-2 rounded-[10px] border bg-card px-4 py-3">
                <Label>Rule 11(g) Audit trail (Rule 3(1))</Label>
                <Select
                  value={draft.rule_11_f_audit_trail_status || ''}
                  onValueChange={(v) => updateDraft({ rule_11_f_audit_trail_status: v as StatusValue })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">Yes / Complied</SelectItem>
                    <SelectItem value="no">No / Not complied</SelectItem>
                    <SelectItem value="qualified">Qualified / With remarks</SelectItem>
                  </SelectContent>
                </Select>
                {(draft.rule_11_f_audit_trail_status === 'no' || draft.rule_11_f_audit_trail_status === 'qualified') && (
                  <div className="text-sm text-muted-foreground bg-muted p-2 rounded">
                    <strong>Reference:</strong> Refer various illustrations given in Implementation Guide on Reporting under Rule 11(g) of the Companies (Audit and Auditors) Rules, 2014
                  </div>
                )}
                <Textarea
                  rows={3}
                  value={draft.rule_11_f_audit_trail_details || ''}
                  onChange={(e) => updateDraft({ rule_11_f_audit_trail_details: e.target.value })}
                />
              </div>
            </div>
          </TabsContent>

          {/* 7) Preview */}
          <TabsContent value="preview" className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex">
            <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin rounded-[10px] bg-muted p-6">
              <div className="mx-auto min-h-full max-w-3xl space-y-3 bg-card px-12 py-10 font-serif shadow-md">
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
