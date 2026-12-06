import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Save, Eye, Loader2, Plus, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useIFCReportContent, MaterialWeakness, SignificantDeficiency } from '@/hooks/useIFCReportContent';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { usePartners } from '@/hooks/usePartners';
import { useAuditReportDocument } from '@/hooks/useAuditReportDocument';
import { useAskQuestion } from '@/components/audit/useUnsavedTextGuard';
import { REPORT_PREVIEW_STYLES } from '@/utils/auditReportPreviewStyles';
import { buildIfcPreviewHtml } from '@/utils/auditReportPreviewHtml';
import {
  IFC_REPORT_PREVIEW_SECTION,
  IFC_REPORT_PREVIEW_TITLE,
} from '@/data/auditReportPreviewSections';
import {
  Callout, Panel, PanelBody, PanelHeader, dangerOutline, railCaption, railColumn, railLayout, railList, railTrigger,
} from '@/components/vera/layout';
import { auditReportUnsaved, sameHtml } from '@/lib/auditReportUnsaved';
import { GrowingTextarea } from './ui/GrowingTextarea';
import { ChoiceList } from './ui/ChoiceList';
import { SectionCard } from './ui/SectionCard';
import { EmptyState, ReportSkeleton } from './ui/StatePanels';
import { UnsavedChip } from './ui/SaveState';
import { DESK_CLASS, LEAVE_PREVIEW_QUESTION, PAPER_DESK_STYLES, RESET_PREVIEW_QUESTION, SAVED_PREVIEW_TEXT } from './ui/previewDesk';

const paneContent = 'mt-0 min-h-0 min-w-0 flex-col data-[state=active]:flex';
/** One readable column inside each pane, as on the Main report. */
const column = 'max-w-[860px] space-y-5';
const fieldLabel = 'text-sm font-medium text-foreground';


interface IFCReportEditorProps {
  engagementId: string;
  clientName: string;
  financialYear: string;
  readOnly?: boolean;
}

interface IfcDraft {
  opinionType: string;
  opinionParagraph: string;
  managementResponsibility: string;
  auditorResponsibility: string;
  ifcMeaning: string;
  inherentLimitations: string;
}

export function IFCReportEditor({ engagementId, clientName, financialYear, readOnly = false }: IFCReportEditorProps) {
  const { content, loading, saveContent } = useIFCReportContent(engagementId);
  const { setup } = useAuditReportSetup(engagementId);
  const { firmSettings } = useFirmSettings();
  const { getPartnerById } = usePartners();
  const {
    document: previewDocument,
    saving: previewSaving,
    error: previewError,
    saveDocument: savePreviewDocument,
  } = useAuditReportDocument(engagementId, IFC_REPORT_PREVIEW_SECTION, IFC_REPORT_PREVIEW_TITLE);
  const { ask, dialog: question } = useAskQuestion();
  // Once a preview is saved, Word and PDF use it, so a new item reaches them only after the preview is reset and saved.
  const savedPreviewStep = previewDocument?.content_html?.trim()
    ? ' Word and PDF use the saved preview. To include the change, open Preview, click Reset to Template (this replaces text typed in the preview) and then Save Preview.'
    : '';
  const weaknessInstruction = `Each material weakness you add is printed in the IFC report, but the opinion is not changed, so edit it yourself if needed.${savedPreviewStep}`;
  const deficiencyInstruction = `Each deficiency you add is printed in the IFC report, but the opinion is not changed, so edit it yourself if needed.${savedPreviewStep}`;
  const savesAtOnce = 'Adding or removing an item saves the report straight away.';
  // When an add form opens, bring its Add and Cancel buttons into view (view only; focus stays on the title).
  const revealActions = useCallback((el: HTMLDivElement | null) => {
    el?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  // Get signing partner details
  const signingPartner = setup?.signing_partner_id ? getPartnerById(setup.signing_partner_id) : null;

  const [previewMode, setPreviewMode] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  // The preview text as it was opened, reset to the template or last saved: typed changes are what differs from it.
  const [previewOpened, setPreviewOpened] = useState('');
  const [previewSeeded, setPreviewSeeded] = useState(false);
  // Counts refused preview saves, so the reason is shown after the hook has stored it.
  const [previewFailures, setPreviewFailures] = useState(0);
  const [opinionType, setOpinionType] = useState('unmodified');
  const [opinionParagraph, setOpinionParagraph] = useState('');
  const [managementResponsibility, setManagementResponsibility] = useState('');
  const [auditorResponsibility, setAuditorResponsibility] = useState('');
  const [ifcMeaning, setIfcMeaning] = useState('');
  const [inherentLimitations, setInherentLimitations] = useState('');
  const [saving, setSaving] = useState(false);

  // New weakness/deficiency form states
  const [addingWeakness, setAddingWeakness] = useState(false);
  const [newWeaknessTitle, setNewWeaknessTitle] = useState('');
  const [newWeaknessDescription, setNewWeaknessDescription] = useState('');
  const [newWeaknessImpact, setNewWeaknessImpact] = useState('');
  const [newWeaknessRecommendation, setNewWeaknessRecommendation] = useState('');

  const [addingDeficiency, setAddingDeficiency] = useState(false);
  const [newDeficiencyTitle, setNewDeficiencyTitle] = useState('');
  const [newDeficiencyDescription, setNewDeficiencyDescription] = useState('');
  const [newDeficiencyImpact, setNewDeficiencyImpact] = useState('');
  const [newDeficiencyRecommendation, setNewDeficiencyRecommendation] = useState('');

  // Where keyboard focus goes after an add form closes or an item is removed (view state only).
  const paneRoot = useRef<HTMLElement>(null);
  const weaknessOpener = useRef<HTMLButtonElement>(null);
  const deficiencyOpener = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<{ removeId?: string; opener: 'weakness' | 'deficiency' } | null>(null);
  const [, setFocusRequest] = useState(0);
  const requestFocus = (target: { removeId?: string; opener: 'weakness' | 'deficiency' }) => {
    pendingFocus.current = target;
    setFocusRequest((n) => n + 1);
  };
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const next = target.removeId
      ? Array.from(paneRoot.current?.querySelectorAll<HTMLElement>('[data-remove-id]') ?? []).find(
          (el) => el.dataset.removeId === target.removeId,
        )
      : undefined;
    const el = next ?? (target.opener === 'weakness' ? weaknessOpener.current : deficiencyOpener.current);
    // One attempt only, so a stale request never moves focus later.
    pendingFocus.current = null;
    el?.focus();
  });
  const closeWeaknessForm = () => {
    setAddingWeakness(false);
    requestFocus({ opener: 'weakness' });
  };
  const closeDeficiencyForm = () => {
    setAddingDeficiency(false);
    requestFocus({ opener: 'deficiency' });
  };

  useEffect(() => {
    if (content) {
      setOpinionType(content.opinion_type);
      setOpinionParagraph(content.opinion_paragraph || '');
      setManagementResponsibility(content.management_responsibility_section || '');
      setAuditorResponsibility(content.auditor_responsibility_section || '');
      setIfcMeaning(content.ifc_meaning_section || '');
      setInherentLimitations(content.inherent_limitations_section || '');
    } else {
      // Set default text for new reports
      setManagementResponsibility(getDefaultManagementResponsibility());
      setAuditorResponsibility(getDefaultAuditorResponsibility());
      setIfcMeaning(getDefaultIFCMeaning());
      setInherentLimitations(getDefaultInherentLimitations());
      // Set default opinion paragraph for unmodified opinion
      if (opinionType === 'unmodified') {
        setOpinionParagraph(getDefaultUnmodifiedOpinion(clientName, financialYear));
      }
    }
  }, [content, clientName, financialYear]);

  // Update opinion paragraph when opinion type changes
  useEffect(() => {
    if (!content && opinionType === 'unmodified') {
      setOpinionParagraph(getDefaultUnmodifiedOpinion(clientName, financialYear));
    } else if (!content && opinionType !== 'unmodified') {
      setOpinionParagraph('');
    }
  }, [opinionType, clientName, financialYear, content]);

  // What the seed effect above last ran for. Runs after it in the same commit.
  const [seededFor, setSeededFor] = useState<{ content: unknown; clientName: string; financialYear: string } | null>(null);
  useEffect(() => {
    setSeededFor({ content, clientName, financialYear });
  }, [content, clientName, financialYear]);

  // The fields as the two effects above seed them from the saved content (or the default wording on a new
  // report). The draft is unsaved when it differs from this.
  const seeded = useMemo<IfcDraft>(
    () =>
      content
        ? {
            opinionType: content.opinion_type,
            opinionParagraph: content.opinion_paragraph || '',
            managementResponsibility: content.management_responsibility_section || '',
            auditorResponsibility: content.auditor_responsibility_section || '',
            ifcMeaning: content.ifc_meaning_section || '',
            inherentLimitations: content.inherent_limitations_section || '',
          }
        : {
            opinionType: 'unmodified',
            opinionParagraph: getDefaultUnmodifiedOpinion(clientName, financialYear),
            managementResponsibility: getDefaultManagementResponsibility(),
            auditorResponsibility: getDefaultAuditorResponsibility(),
            ifcMeaning: getDefaultIFCMeaning(),
            inherentLimitations: getDefaultInherentLimitations(),
          },
    [content, clientName, financialYear],
  );
  const draft: IfcDraft = {
    opinionType,
    opinionParagraph,
    managementResponsibility,
    auditorResponsibility,
    ifcMeaning,
    inherentLimitations,
  };
  // Until the seed effect has run for the content now loaded, the fields still hold the previous seed: not unsaved.
  const seedDone =
    seededFor !== null &&
    seededFor.content === content &&
    seededFor.clientName === clientName &&
    seededFor.financialYear === financialYear;
  const dirty = seedDone && JSON.stringify(draft) !== JSON.stringify(seeded);
  const previewDirty = previewMode && previewSeeded && !sameHtml(previewHtml, previewOpened);

  const generatedPreviewHtml = useMemo(
    () =>
      buildIfcPreviewHtml({
        content,
        setup,
        firmSettings,
        signingPartner,
        clientName,
        financialYear,
      }),
    [content, setup, firmSettings, signingPartner, clientName, financialYear]
  );

  useEffect(() => {
    if (!previewMode) {
      setPreviewSeeded(false);
      return;
    }
    if (previewSeeded) return;
    const saved = previewDocument?.content_html?.trim();
    setPreviewHtml(saved || generatedPreviewHtml);
    setPreviewOpened(saved || generatedPreviewHtml);
    setPreviewSeeded(true);
  }, [previewMode, previewSeeded, previewDocument?.content_html, generatedPreviewHtml]);

  // A refused preview save says why, once the hook has stored the reason.
  useEffect(() => {
    if (previewFailures === 0) return;
    if (previewError) toast.error('Preview not saved.', { description: previewError });
    else toast.error('Preview not saved.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewFailures]);

  // The paragraphs as they are on screen, including the standard wording shown on a new report.
  const fieldsOnScreen = () => ({
    opinion_type: opinionType,
    opinion_paragraph: opinionParagraph,
    management_responsibility_section: managementResponsibility,
    auditor_responsibility_section: auditorResponsibility,
    ifc_meaning_section: ifcMeaning,
    inherent_limitations_section: inherentLimitations,
  });

  // Adding or removing an item saves the report. The paragraphs on screen are saved with it, so the first save of a
  // new report never stores them empty and typed text is not replaced by the saved text.
  const saveWeaknesses = (list: MaterialWeakness[]) =>
    saveContent({ ...fieldsOnScreen(), material_weaknesses: list, has_material_weaknesses: list.length > 0 });
  const saveDeficiencies = (list: SignificantDeficiency[]) =>
    saveContent({ ...fieldsOnScreen(), significant_deficiencies: list, has_significant_deficiencies: list.length > 0 });

  const handleSave = async () => {
    setSaving(true);
    try {
      const success = await saveContent(fieldsOnScreen());
      return success;
    } finally {
      setSaving(false);
    }
  };

  const openPreview = async () => {
    // The template reads persisted content. Save the visible fields first, including
    // the default wording on a new report, and stay in the editor if saving fails.
    if (await handleSave()) setPreviewMode(true);
  };

  const savePreview = async () => {
    const html = previewHtml.trim();
    if (!html) {
      toast.error('Preview is empty.');
      return false;
    }
    const saved = await savePreviewDocument(html, IFC_REPORT_PREVIEW_TITLE);
    if (saved) {
      setPreviewOpened(previewHtml);
      toast.success('Preview saved');
      return true;
    }
    setPreviewFailures((n) => n + 1);
    return false;
  };

  const resetPreview = async () => {
    // Ask only when typed changes in the preview would be lost.
    if (previewDirty && (await ask(RESET_PREVIEW_QUESTION)) !== true) return;
    // The baseline stays the preview as opened or last saved: a reset not yet saved is unsaved (same rule as Main).
    setPreviewHtml(generatedPreviewHtml);
  };

  const backToEdit = async () => {
    // Ask only when typed changes in the preview would be lost.
    if (previewDirty && (await ask(LEAVE_PREVIEW_QUESTION)) !== true) return;
    setPreviewMode(false);
  };

  // The page asks before any leave while the fields or the preview hold unsaved text.
  const live = useRef({ dirty, previewDirty, seeded, previewHtml, previewOpened, readOnly, handleSave, savePreview });
  live.current = { dirty, previewDirty, seeded, previewHtml, previewOpened, readOnly, handleSave, savePreview };
  useEffect(() => {
    const offDraft = auditReportUnsaved.register({
      label: 'IFC report',
      isDirty: () => live.current.dirty,
      save: () => live.current.handleSave(),
      discard: () => {
        const s = live.current.seeded;
        setOpinionType(s.opinionType);
        setOpinionParagraph(s.opinionParagraph);
        setManagementResponsibility(s.managementResponsibility);
        setAuditorResponsibility(s.auditorResponsibility);
        setIfcMeaning(s.ifcMeaning);
        setInherentLimitations(s.inherentLimitations);
      },
      canSave: () => !live.current.readOnly,
    });
    const offPreview = auditReportUnsaved.register({
      label: 'IFC report preview',
      isDirty: () => live.current.previewDirty,
      save: () => live.current.savePreview(),
      discard: () => setPreviewHtml(live.current.previewOpened),
      canSave: () => !live.current.readOnly && Boolean(live.current.previewHtml.trim()),
    });
    return () => {
      offDraft();
      offPreview();
    };
  }, []);

  const handleAddMaterialWeakness = async () => {
    if (!newWeaknessTitle || !newWeaknessDescription) {
      toast.error('Enter a title and a description.');
      return;
    }

    const success = await saveWeaknesses([
      ...(content?.material_weaknesses ?? []),
      {
        id: crypto.randomUUID(),
        title: newWeaknessTitle,
        description: newWeaknessDescription,
        impact: newWeaknessImpact,
        recommendation: newWeaknessRecommendation,
      },
    ]);

    if (success) {
      setNewWeaknessTitle('');
      setNewWeaknessDescription('');
      setNewWeaknessImpact('');
      setNewWeaknessRecommendation('');
      closeWeaknessForm();
    }
  };

  const handleAddSignificantDeficiency = async () => {
    if (!newDeficiencyTitle || !newDeficiencyDescription) {
      toast.error('Enter a title and a description.');
      return;
    }

    const success = await saveDeficiencies([
      ...(content?.significant_deficiencies ?? []),
      {
        id: crypto.randomUUID(),
        title: newDeficiencyTitle,
        description: newDeficiencyDescription,
        impact: newDeficiencyImpact,
        recommendation: newDeficiencyRecommendation,
      },
    ]);

    if (success) {
      setNewDeficiencyTitle('');
      setNewDeficiencyDescription('');
      setNewDeficiencyImpact('');
      setNewDeficiencyRecommendation('');
      closeDeficiencyForm();
    }
  };

  const confirmRemove = async (
    kind: 'material weakness' | 'significant deficiency',
    item: { id: string; title: string },
    list: { id: string }[],
    remove: () => Promise<boolean>,
  ) => {
    if ((await ask({
      title: `Remove this ${kind}?`,
      description: `"${item.title}" will be deleted from the IFC report.`,
      confirm: 'Remove',
      cancel: 'Cancel',
      destructive: true,
    })) !== true) return;
    const next = list[list.findIndex((entry) => entry.id === item.id) + 1];
    if (await remove()) {
      // Focus the next card's Remove button, else the add button.
      requestFocus({ removeId: next?.id, opener: kind === 'material weakness' ? 'weakness' : 'deficiency' });
    }
  };

  if (loading) {
    return (
      <Panel className="p-5">
        <ReportSkeleton shape="form" label="Loading IFC report" />
      </Panel>
    );
  }

  if (previewMode) {
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <PanelHeader
          title="IFC Report Preview"
          subtitle="Preview of the internal financial controls report"
          actions={
            <>
              {previewDirty && <UnsavedChip />}
              <Button variant="outline" size="sm" onClick={() => void backToEdit()}>
                Back to Edit
              </Button>
              <Button variant="outline" size="sm" onClick={() => void resetPreview()}>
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
          {previewDocument?.content_html?.trim() && (
            <Callout className="mx-auto mb-3 max-w-[820px]">
              {SAVED_PREVIEW_TEXT}
            </Callout>
          )}
          <style>{REPORT_PREVIEW_STYLES}</style>
          <RichTextEditor value={previewHtml} onChange={setPreviewHtml} className="report-preview" />
          <p className="mx-auto mt-2 max-w-[820px] text-xs text-muted-foreground">
            Edits in this preview are used for exports.
          </p>
        </div>
        {question}
      </Panel>
    );
  }

  const paneHeader = (title: string, subtitle: string) => (
    <PanelHeader
      title={title}
      subtitle={subtitle}
      actions={
        <>
          {dirty && <UnsavedChip />}
          <Button variant="outline" size="sm" onClick={openPreview} disabled={saving} className="gap-2">
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview
          </Button>
          <Button variant={dirty ? 'default' : 'outline'} size="sm" onClick={handleSave} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
            Save
          </Button>
        </>
      }
    />
  );

  // One Section card per paragraph; the card heading is the text box's label. The box grows with its text and has no
  // height cap, so only the pane scrolls.
  const textField = (id: string, label: string, value: string, onChange: (value: string) => void, extra?: { placeholder?: string; rows?: number }) => (
    <SectionCard title={<label htmlFor={id}>{label}</label>}>
      <div data-no-tip>
        <GrowingTextarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={extra?.placeholder}
          rows={extra?.rows ?? 6}
          className="max-h-none"
        />
      </div>
    </SectionCard>
  );

  const itemDetails = (item: MaterialWeakness | SignificantDeficiency) => (
    <>
      <p className="whitespace-pre-wrap text-sm text-foreground">{item.description}</p>
      {item.impact && (
        <div className="space-y-0.5 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Impact</p>
          <p className="whitespace-pre-wrap text-foreground">{item.impact}</p>
        </div>
      )}
      {item.recommendation && (
        <div className="space-y-0.5 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Recommendation</p>
          <p className="whitespace-pre-wrap text-foreground">{item.recommendation}</p>
        </div>
      )}
    </>
  );

  const removeButton = (id: string, title: string, onClick: () => void) => (
    <Button type="button" variant="outline" size="sm" className={dangerOutline} aria-label={`Remove ${title}`} data-remove-id={id} onClick={onClick}>
      Remove
    </Button>
  );

  const addForm = (props: {
    idPrefix: string;
    heading: string;
    titleValue: string; setTitle: (v: string) => void; titlePlaceholder: string;
    description: string; setDescription: (v: string) => void; descriptionPlaceholder: string;
    impact: string; setImpact: (v: string) => void;
    recommendation: string; setRecommendation: (v: string) => void;
    onAdd: () => void;
    onCancel: () => void;
  }): ReactNode => (
    <SectionCard title={props.heading}>
      {/* data-no-tip: the app-wide tooltip would only repeat each box's placeholder here. */}
      <div data-no-tip className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor={`${props.idPrefix}-title`} className={fieldLabel}>Title (required)</Label>
          <Input
            id={`${props.idPrefix}-title`}
            value={props.titleValue}
            onChange={(e) => props.setTitle(e.target.value)}
            placeholder={props.titlePlaceholder}
            aria-required="true"
            autoFocus
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor={`${props.idPrefix}-description`} className={fieldLabel}>Description (required)</Label>
          <GrowingTextarea
            id={`${props.idPrefix}-description`}
            value={props.description}
            onChange={(e) => props.setDescription(e.target.value)}
            placeholder={props.descriptionPlaceholder}
            rows={3}
            aria-required="true"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${props.idPrefix}-impact`} className={fieldLabel}>Impact</Label>
          <GrowingTextarea
            id={`${props.idPrefix}-impact`}
            value={props.impact}
            onChange={(e) => props.setImpact(e.target.value)}
            placeholder="Impact on financial reporting"
            rows={2}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${props.idPrefix}-recommendation`} className={fieldLabel}>Recommendation</Label>
          <GrowingTextarea
            id={`${props.idPrefix}-recommendation`}
            value={props.recommendation}
            onChange={(e) => props.setRecommendation(e.target.value)}
            placeholder="Recommended corrective actions"
            rows={2}
          />
        </div>
      </div>
      <div ref={revealActions} className="space-y-1.5 pt-1">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={props.onAdd}>Add</Button>
          <Button type="button" variant="outline" size="sm" onClick={props.onCancel}>Cancel</Button>
        </div>
        <p className="text-xs text-muted-foreground">{savesAtOnce}</p>
      </div>
    </SectionCard>
  );

  const weaknesses = content?.material_weaknesses ?? [];
  const deficiencies = content?.significant_deficiencies ?? [];

  return (
    <Panel ref={paneRoot} className="min-h-0 flex-1 overflow-hidden">
        <Tabs defaultValue="opinion" orientation="vertical" className={railLayout}>
          <div className={railColumn}>
            <p className={railCaption}>IFC report</p>
            <TabsList className={railList}>
              <TabsTrigger value="opinion" className={railTrigger}>Opinion</TabsTrigger>
              <TabsTrigger value="responsibilities" className={railTrigger}>Responsibilities</TabsTrigger>
              <TabsTrigger value="meaning" className={railTrigger}>Meaning of IFC</TabsTrigger>
              <TabsTrigger value="weaknesses" className={railTrigger}>Material weaknesses</TabsTrigger>
              <TabsTrigger value="deficiencies" className={railTrigger}>Deficiencies</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="opinion" className={paneContent}>
            {paneHeader('Opinion', 'Internal financial controls (IFC): opinion type and opinion paragraph')}
            <PanelBody>
              <div className={column}>
                <SectionCard title="Opinion type">
                  <ChoiceList
                    label="Opinion type"
                    value={opinionType}
                    onValueChange={setOpinionType}
                    options={[{ value: 'unmodified', label: 'Unmodified opinion' }]}
                  />
                  <Callout>
                    For a qualified opinion, an adverse opinion or a disclaimer of opinion on IFC, refer to the Guidance Note on IFC issued by ICAI.
                  </Callout>
                </SectionCard>

                {textField('opinion-paragraph', 'Opinion paragraph', opinionParagraph, setOpinionParagraph, {
                  placeholder: 'Enter the opinion paragraph for the IFC report',
                  rows: 8,
                })}
              </div>
            </PanelBody>
          </TabsContent>

          <TabsContent value="responsibilities" className={paneContent}>
            {paneHeader('Responsibilities', "Management's and auditor's responsibility")}
            <PanelBody>
              <div className={column}>
                {textField(
                  'management-responsibility',
                  "Management's responsibility for internal financial control with reference to financial statements",
                  managementResponsibility,
                  setManagementResponsibility,
                )}
                {textField('auditor-responsibility', "Auditor's responsibility", auditorResponsibility, setAuditorResponsibility)}
              </div>
            </PanelBody>
          </TabsContent>

          <TabsContent value="meaning" className={paneContent}>
            {paneHeader('Meaning of IFC', 'Meaning and inherent limitations')}
            <PanelBody>
              <div className={column}>
                {textField(
                  'ifc-meaning',
                  'Meaning of internal financial control with reference to financial statements',
                  ifcMeaning,
                  setIfcMeaning,
                )}
                {textField('inherent-limitations', 'Inherent limitations', inherentLimitations, setInherentLimitations)}
              </div>
            </PanelBody>
          </TabsContent>

          <TabsContent value="weaknesses" className={paneContent}>
            {paneHeader('Material weaknesses', 'Material weaknesses in internal financial control with reference to standalone financial statements')}
            <PanelBody>
              <div className={column}>
                <Callout tone="warning">{weaknessInstruction}</Callout>

                {weaknesses.length === 0 && !addingWeakness && (
                  <EmptyState
                    icon={ShieldAlert}
                    title="No material weaknesses added"
                    text={savesAtOnce}
                    action={
                      <Button type="button" variant="outline" size="sm" className="gap-2" ref={weaknessOpener} onClick={() => setAddingWeakness(true)}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add material weakness
                      </Button>
                    }
                  />
                )}

                {weaknesses.map((weakness, index) => (
                  <SectionCard
                    key={weakness.id}
                    title={weakness.title}
                    reference={`Material weakness ${index + 1}`}
                    actions={removeButton(weakness.id, weakness.title, () => void confirmRemove('material weakness', weakness, weaknesses, () => saveWeaknesses(weaknesses.filter((w) => w.id !== weakness.id))))}
                  >
                    {itemDetails(weakness)}
                  </SectionCard>
                ))}

                {weaknesses.length > 0 && !addingWeakness && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Button type="button" variant="outline" size="sm" className="gap-2" ref={weaknessOpener} onClick={() => setAddingWeakness(true)}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add material weakness
                    </Button>
                    <p className="text-xs text-muted-foreground">{savesAtOnce}</p>
                  </div>
                )}

                {addingWeakness && addForm({
                  idPrefix: 'weakness',
                  heading: 'New material weakness',
                  titleValue: newWeaknessTitle, setTitle: setNewWeaknessTitle,
                  titlePlaceholder: 'Brief title for the material weakness',
                  description: newWeaknessDescription, setDescription: setNewWeaknessDescription,
                  descriptionPlaceholder: 'Detailed description of the material weakness',
                  impact: newWeaknessImpact, setImpact: setNewWeaknessImpact,
                  recommendation: newWeaknessRecommendation, setRecommendation: setNewWeaknessRecommendation,
                  onAdd: () => void handleAddMaterialWeakness(),
                  onCancel: closeWeaknessForm,
                })}
              </div>
            </PanelBody>
          </TabsContent>

          <TabsContent value="deficiencies" className={paneContent}>
            {paneHeader('Significant deficiencies', 'Significant deficiencies that are less severe than material weaknesses')}
            <PanelBody>
              <div className={column}>
                <Callout tone="warning">{deficiencyInstruction}</Callout>

                {deficiencies.length === 0 && !addingDeficiency && (
                  <EmptyState
                    icon={ShieldAlert}
                    title="No significant deficiencies added"
                    text={savesAtOnce}
                    action={
                      <Button type="button" variant="outline" size="sm" className="gap-2" ref={deficiencyOpener} onClick={() => setAddingDeficiency(true)}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add deficiency
                      </Button>
                    }
                  />
                )}

                {deficiencies.map((deficiency, index) => (
                  <SectionCard
                    key={deficiency.id}
                    title={deficiency.title}
                    reference={`Significant deficiency ${index + 1}`}
                    actions={removeButton(deficiency.id, deficiency.title, () => void confirmRemove('significant deficiency', deficiency, deficiencies, () => saveDeficiencies(deficiencies.filter((d) => d.id !== deficiency.id))))}
                  >
                    {itemDetails(deficiency)}
                  </SectionCard>
                ))}

                {deficiencies.length > 0 && !addingDeficiency && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Button type="button" variant="outline" size="sm" className="gap-2" ref={deficiencyOpener} onClick={() => setAddingDeficiency(true)}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add deficiency
                    </Button>
                    <p className="text-xs text-muted-foreground">{savesAtOnce}</p>
                  </div>
                )}

                {addingDeficiency && addForm({
                  idPrefix: 'deficiency',
                  heading: 'New significant deficiency',
                  titleValue: newDeficiencyTitle, setTitle: setNewDeficiencyTitle,
                  titlePlaceholder: 'Brief title for the significant deficiency',
                  description: newDeficiencyDescription, setDescription: setNewDeficiencyDescription,
                  descriptionPlaceholder: 'Detailed description of the significant deficiency',
                  impact: newDeficiencyImpact, setImpact: setNewDeficiencyImpact,
                  recommendation: newDeficiencyRecommendation, setRecommendation: setNewDeficiencyRecommendation,
                  onAdd: () => void handleAddSignificantDeficiency(),
                  onCancel: closeDeficiencyForm,
                })}
              </div>
            </PanelBody>
          </TabsContent>
        </Tabs>
        {question}
    </Panel>
  );
}

// Default text templates
function getDefaultUnmodifiedOpinion(clientName: string, financialYear: string): string {
  return `We have audited the internal financial controls with reference to standalone financial statements of ${clientName} ("the Company") as of ${financialYear} in conjunction with our audit of the standalone financial statements of the Company for the year ended on that date.

In our opinion, considering the nature of business, size of operation and organisation structure of the Company and according to the information and explanations given to us, the Company has, in all material respects, an adequate internal financial controls system with reference to standalone financial statements and such internal financial controls with reference to financial statements were operating effectively as at ${financialYear}, based on the internal control with reference to standalone financial statements criteria established by the Company considering the essential components of internal control stated in the Guidance Note on Audit of Internal Financial Controls Over Financial Reporting issued by the Institute of Chartered Accountants of India.`;
}

function getDefaultManagementResponsibility(): string {
  return `The Company's Board of Directors is responsible for establishing and maintaining internal financial control with reference to standalone financial statements based on the internal control with reference to standalone financial statements criteria established by the Company considering the essential components of internal control stated in the Guidance Note on Audit of Internal Financial Controls Over Financial Reporting issued by the Institute of Chartered Accountants of India. These responsibilities include the design, implementation and maintenance of adequate internal financial control with reference to standalone financial statements that were operating effectively for ensuring the orderly and efficient conduct of its business, including adherence to the Company's policies, the safeguarding of its assets, the prevention and detection of frauds and errors, the accuracy and completeness of the accounting records, and the timely preparation of reliable financial information, as required under the Companies Act, 2013.`;
}

function getDefaultAuditorResponsibility(): string {
  return `Our responsibility is to express an opinion on the Company's internal financial controls with reference to standalone financial statements based on our audit. We conducted our audit in accordance with the Guidance Note on Audit of Internal Financial Controls Over Financial Reporting (the "Guidance Note") and the Standards on Auditing, issued by ICAI and deemed to be prescribed under section 143(10) of the Companies Act, 2013, to the extent applicable to an audit of internal financial controls, both applicable to an audit of Internal Financial Controls and, both issued by the Institute of Chartered Accountants of India. Those Standards and the Guidance Note require that we comply with ethical requirements and plan and perform the audit to obtain reasonable assurance about whether adequate internal financial controls with reference to standalone financial statements was established and maintained and if such controls operated effectively in all material respects.

Our audit involves performing procedures to obtain audit evidence about the adequacy of the internal financial controls system with reference to standalone financial statements and their operating effectiveness.

Our audit of internal financial controls with reference to standalone financial statements included obtaining an understanding of internal financial controls with reference to standalone financial statements, assessing the risk that a material weakness exists, and testing and evaluating the design and operating effectiveness of internal control based on the assessed risk. The procedures selected depend on the auditor's judgement, including the assessment of the risks of material misstatement of the standalone financial statements, whether due to fraud or error.

We believe that the audit evidence we have obtained is sufficient and appropriate to provide a basis for our audit opinion on the Company's internal financial controls system with reference to standalone financial statements.`;
}

function getDefaultIFCMeaning(): string {
  return `A company's internal financial control with reference to standalone financial statements is a process designed to provide reasonable assurance regarding the reliability of financial reporting and the preparation of financial statements for external purposes in accordance with generally accepted accounting principles. A company's internal financial control with reference to standalone financial statements includes those policies and procedures that (1) pertain to the maintenance of records that, in reasonable detail, accurately and fairly reflect the transactions and dispositions of the assets of the company; (2) provide reasonable assurance that transactions are recorded as necessary to permit preparation of financial statements in accordance with generally accepted accounting principles, and that receipts and expenditures of the company are being made only in accordance with authorisations of management and directors of the company; and (3) provide reasonable assurance regarding prevention or timely detection of unauthorised acquisition, use, or disposition of the company's assets that could have a material effect on the financial statements.`;
}

function getDefaultInherentLimitations(): string {
  return `Because of the inherent limitations of internal financial control with reference to standalone financial statements, including the possibility of collusion or improper management override of controls, material misstatements due to error or fraud may occur and not be detected. Also, projections of any evaluation of the internal financial control with reference to standalone financial statements to future periods are subject to the risk that the internal financial control with reference to standalone financial statements may become inadequate because of changes in conditions, or that the degree of compliance with the policies or procedures may deteriorate.`;
}
