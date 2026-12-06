import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowDownToLine, ArrowRight, Check, ChevronLeft, PenLine } from 'lucide-react';
import type { AuditReportSetup as SetupType } from '@/hooks/useAuditReportSetup';
import { FsgFigurePicker } from '@/components/shared/FsgFigurePicker';
import { useFsgFigures } from '@/hooks/useFsgFigures';
import { getFsgEngagementSummary, type FsgEngagementSummary } from '@/lib/fsgEngagementSummary';
import { usePartners } from '@/hooks/usePartners';
import { useEngagement } from '@/contexts/EngagementContext';
import { useClient } from '@/hooks/useClient';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { cn } from '@/lib/utils';
import { Callout, Chip, Panel, PanelBody, PanelFooter, PanelHeader } from '@/components/vera/layout';
import type { Tone } from '@/components/vera/layout';
import { ReportSkeleton } from './ui/StatePanels';
import { SavedTick, UnsavedChip } from './ui/SaveState';
import { rupeeReadout } from '@/lib/rupeeReadout';
import { COMPANY_TYPES, companyTypeLabel as storedCompanyTypeLabel } from '@/lib/auditReportPage';
import { auditReportUnsaved } from '@/lib/auditReportUnsaved';

interface AuditReportSetupProps {
  engagementId: string;
  setup: SetupType | null;
  loading: boolean;
  saveSetup: (data: Partial<SetupType>, silent?: boolean) => Promise<SetupType | null>;
  refetchSetup: () => Promise<void>;
  onSetupComplete: () => void;
  /** Finalised report or closed assignment: the leave question does not offer Save. */
  readOnly?: boolean;
}

const READ_ONLY_REASON = 'This report is finalised or the assignment is closed, so Setup cannot be changed';

const CARO_EXCLUDED_TYPES = ['banking', 'insurance', 'section_8', 'opc', 'small_company'] as const;

const STEPS = [
  { step: 1, label: 'Client profile' },
  { step: 2, label: 'CARO applicability' },
  { step: 3, label: 'Signing details' },
] as const;

/** Hides the browser's up/down arrows in the figure boxes; the box stays `type="number"`. */
const NO_SPINNER =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

/** Short answer for the facts strip, whose label already says "CARO 2020". Same status values as the result line. */
const CARO_CHIP_TEXT: Record<string, string> = {
  applicable: 'Applies',
  not_applicable: 'Does not apply',
  cfs_only_xxi: 'Clause 3(xxi) only',
  pending: 'Not decided yet',
};

const NO_FIGURES_REASON = 'No figures are available from Financial Statement Review yet';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-03-05' -> '05-Mar-26', the date style used elsewhere in the app. Empty when it is not a full date. */
const appDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return '';
  return `${m[3]}-${SHORT_MONTHS[Number(m[2]) - 1]}-${m[1].slice(2)}`;
};

type TBCrosscheck = {
  available: boolean;
  paidUpCapitalTB: number;
  reservesSurplusTB: number;
  borrowingsTB: number;
};

const mapConstitutionToCompanyType = (value: string | null) => {
  const normalized = (value || '').toLowerCase();
  if (!normalized) return '';
  if (normalized.includes('public')) return 'public_company';
  if (normalized.includes('private')) return 'private_company';
  if (normalized.includes('opc') || normalized.includes('one person')) return 'opc';
  if (normalized.includes('section 8') || normalized.includes('section-8')) return 'section_8';
  if (normalized.includes('small')) return 'small_company';
  if (normalized.includes('bank')) return 'banking';
  if (normalized.includes('insurance')) return 'insurance';
  return '';
};

const formFromSetup = (setup: SetupType) => ({
  company_cin: setup.company_cin || '',
  registered_office: setup.registered_office || '',
  nature_of_business: setup.nature_of_business || '',
  is_standalone: setup.is_standalone ?? true,
  accounting_framework: setup.accounting_framework || 'AS',
  company_type: setup.company_type || '',
  is_private_company: setup.is_private_company ?? false,
  paid_up_capital: setup.paid_up_capital || 0,
  reserves_surplus: setup.reserves_surplus || 0,
  borrowings_amount: setup.borrowings_amount || 0,
  caro_applicable_status: setup.caro_applicable_status || 'pending',
  caro_exclusion_reason: setup.caro_exclusion_reason || '',
  signing_partner_id: (setup as any).signing_partner_id || '',
  report_date: (setup as any).report_date || '',
  report_city: (setup as any).report_city || '',
  udin: (setup as any).udin || '',
});

/** A fixed fact shown as a one-option radio group, so its radio meaning is kept. */
function FactRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <div className="rounded-[10px] border bg-muted/40 px-4 py-3">{children}</div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 px-4 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="text-sm font-semibold text-foreground">{children}</div>
    </div>
  );
}

export function AuditReportSetup({
  engagementId,
  setup,
  loading,
  saveSetup,
  refetchSetup,
  onSetupComplete,
  readOnly = false,
}: AuditReportSetupProps) {
  const [currentStep, setCurrentStep] = useState(1);
  const [isEditingSetup, setIsEditingSetup] = useState(false);
  const hasInitialized = useRef(false);
  const { partners, loading: partnersLoading } = usePartners();
  const { currentEngagement } = useEngagement();
  const { client } = useClient(currentEngagement?.client_id || null);
  const { firmSettings } = useFirmSettings();
  const [formData, setFormData] = useState({
    company_cin: '',
    registered_office: '',
    nature_of_business: '',
    is_standalone: true,
    accounting_framework: 'AS',
    company_type: '',
    is_private_company: false,
    paid_up_capital: 0,
    reserves_surplus: 0,
    borrowings_amount: 0,
    caro_applicable_status: 'pending',
    caro_exclusion_reason: '',
    signing_partner_id: '',
    report_date: '',
    report_city: '',
    udin: '',
  });

  const [fsgSummary, setFsgSummary] = useState<FsgEngagementSummary | null>(null);
  const [tbLoading, setTbLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setTbLoading(true);
    getFsgEngagementSummary(engagementId).then((summary) => {
      if (cancelled) return;
      setFsgSummary(summary);
      setTbLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [engagementId]);

  // T-132: figures from Financial Statement Review, used only when the user clicks.
  const fsg = useFsgFigures(engagementId);
  // The picker reads figures only from a year that has a trial balance; the summary above already says whether one exists.
  const fsgHasFigures =
    !!fsgSummary?.entityId && (fsgSummary.current.found || fsgSummary.previous.found);
  const useFigureOff = !tbLoading && !fsgHasFigures;

  // Quiet feedback beside "Save details" in place of a toast.
  const [detailsSave, setDetailsSave] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const tbCrosscheck: TBCrosscheck = useMemo(() => {
    const amounts = fsgSummary?.amounts;
    if (!amounts) {
      return { available: false, paidUpCapitalTB: 0, reservesSurplusTB: 0, borrowingsTB: 0 };
    }
    return {
      available: true,
      paidUpCapitalTB: amounts.paidUpCapital,
      reservesSurplusTB: amounts.reservesSurplus,
      borrowingsTB: amounts.borrowings,
    };
  }, [fsgSummary]);
  const formatINR = (amount: number) => `₹${Math.round(amount).toLocaleString('en-IN')}`;

  const paidUpDiff = tbCrosscheck.available
    ? Math.abs(tbCrosscheck.paidUpCapitalTB - formData.paid_up_capital)
    : 0;
  const reservesDiff = tbCrosscheck.available
    ? Math.abs(tbCrosscheck.reservesSurplusTB - formData.reserves_surplus)
    : 0;
  const borrowingsDiff = tbCrosscheck.available
    ? Math.abs(tbCrosscheck.borrowingsTB - formData.borrowings_amount)
    : 0;

  const hasTbMismatch =
    tbCrosscheck.available && (paidUpDiff > 1 || reservesDiff > 1 || borrowingsDiff > 1);


  useEffect(() => {
    if (!setup) return;

    setFormData(formFromSetup(setup));

    if (!hasInitialized.current) {
      if (setup.setup_completed) {
        setCurrentStep(3);
      }
      hasInitialized.current = true;
      return;
    }

    if (!isEditingSetup && setup.setup_completed) {
      setCurrentStep(3);
    }
  }, [setup, isEditingSetup]);

  useEffect(() => {
    if (!client) return;
    setFormData((prev) => {
      const next = { ...prev };
      // T-146: these three have no box on this screen, so they always follow the client's form.
      if (client.cin) next.company_cin = client.cin;
      if (client.address) next.registered_office = client.address;
      if (client.industry) next.nature_of_business = client.industry;
      if (!next.company_type) {
        const mapped = mapConstitutionToCompanyType(client.constitution);
        if (mapped) next.company_type = mapped;
      }
      return next;
    });
  }, [client?.id, client?.cin, client?.address, client?.industry, setup]);

  // T-146: blank signing details start from what is already known. The signing partner comes from the engagement. The
  // place and date come from FSG when the year was marked Final there; otherwise the place comes from Settings > Firm
  // profile. Anything already chosen or typed is kept.
  useEffect(() => {
    const partnerId = currentEngagement?.signing_partner_id || '';
    const fsgPlace = fsgSummary?.current?.finalSignPlace?.trim() || '';
    const fsgDate = fsgSummary?.current?.finalSignDate || '';
    const place = fsgPlace || firmSettings?.place?.trim() || '';
    if (!partnerId && !place && !fsgDate) return;
    setFormData((prev) => ({
      ...prev,
      signing_partner_id: prev.signing_partner_id || partnerId,
      report_city: prev.report_city || place,
      report_date: prev.report_date || fsgDate,
    }));
  }, [currentEngagement?.signing_partner_id, firmSettings?.place, fsgSummary, setup]);

  const isCaroExcludedType = CARO_EXCLUDED_TYPES.includes(formData.company_type as any);
  const isPublicCompanyType = formData.company_type === 'public_company';
  const isPrivateThresholdDisabled = isCaroExcludedType || isPublicCompanyType;

  useEffect(() => {
    if (!isPrivateThresholdDisabled || !formData.is_private_company) return;
    setFormData((prev) => ({ ...prev, is_private_company: false }));
  }, [isPrivateThresholdDisabled, formData.is_private_company]);

  const updateField = (field: string, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const startEditing = (step: number) => {
    setIsEditingSetup(true);
    setCurrentStep(step);
  };

  // Leaves the editing view without saving: the form goes back to what is stored.
  const backToSummary = () => {
    if (setup) setFormData(formFromSetup(setup));
    setIsEditingSetup(false);
    setCurrentStep(3);
  };

  const calculateCAROApplicability = () => {
    if (!formData.company_type) {
      return 'pending';
    }
    if (!formData.is_standalone) {
      return 'cfs_only_xxi';
    }
    if (
      formData.company_type !== 'public_company' &&
      !CARO_EXCLUDED_TYPES.includes(formData.company_type as any) &&
      !formData.is_private_company
    ) {
      return 'pending';
    }
    // CARO exclusions based on company type
    if (CARO_EXCLUDED_TYPES.includes(formData.company_type as any)) {
      return 'not_applicable';
    }
    if (formData.company_type === 'public_company') {
      return 'applicable';
    }
    if (formData.company_type === 'private_company' && !formData.is_private_company) {
      return 'pending';
    }

    // Private company threshold test
    if (formData.is_private_company) {
      const totalCapital = formData.paid_up_capital + formData.reserves_surplus;
      if (
        formData.paid_up_capital <= 10000000 && // 1 crore
        formData.reserves_surplus <= 10000000 && // 1 crore
        formData.borrowings_amount <= 10000000 && // 1 crore (from banks/FIs)
        totalCapital <= 20000000 // 2 crores total
      ) {
        return 'not_applicable';
      }
    }

    return 'applicable';
  };

  const handleNextStep = async () => {
    if (currentStep === 1) {
      // Save Step 1 data
      const saved = await saveSetup({
        company_cin: client?.cin || formData.company_cin,
        registered_office: client?.address || formData.registered_office,
        nature_of_business: client?.industry || formData.nature_of_business,
        is_standalone: formData.is_standalone,
        accounting_framework: formData.accounting_framework,
        company_type: formData.company_type,
      }, true);
      if (!saved) return;
      await refetchSetup();
      setCurrentStep(2);
    } else if (currentStep === 2) {
      // Calculate and save CARO applicability
      const caroStatus = calculateCAROApplicability();
      const saved = await saveSetup({
        is_private_company: formData.is_private_company,
        paid_up_capital: formData.paid_up_capital,
        reserves_surplus: formData.reserves_surplus,
        borrowings_amount: formData.borrowings_amount,
        caro_applicable_status: caroStatus,
        caro_exclusion_reason: caroStatus === 'not_applicable' ? formData.caro_exclusion_reason : null,
        setup_completed: true,
        report_status: 'in_progress',
      }, true);
      if (!saved) return;
      await refetchSetup();
      setIsEditingSetup(false);
      setCurrentStep(3);
    }
  };

  const saveSigningDetails = (silent = false) =>
    saveSetup({
      signing_partner_id: formData.signing_partner_id || null,
      report_date: formData.report_date || null,
      report_city: formData.report_city || null,
      udin: formData.udin || null,
    } as any, silent);

  const saveDetails = async () => {
    setDetailsSave('saving');
    const saved = await saveSigningDetails(true);
    setDetailsSave(saved ? 'saved' : 'failed');
  };

  const saveAndContinue = async () => {
    // The move to Main Report is the feedback.
    const saved = await saveSigningDetails(true);
    if (saved) onSetupComplete();
  };

  // True while the signing boxes hold something that is not yet stored.
  const signingUnsaved =
    !!setup &&
    ((formData.signing_partner_id || '') !== ((setup as any).signing_partner_id || '') ||
      (formData.report_date || '') !== ((setup as any).report_date || '') ||
      (formData.report_city || '') !== ((setup as any).report_city || '') ||
      (formData.udin || '') !== ((setup as any).udin || ''));

  // Typed signing details hold a leave from the page (tab, assignment, window close, Finalise) until saved or discarded.
  const signingSource = useRef({ dirty: false, save: async () => false, discard: () => {}, canSave: true });
  signingSource.current = {
    dirty: signingUnsaved && currentStep === 3,
    save: async () => Boolean(await saveSigningDetails()),
    discard: () => {
      if (setup) setFormData(formFromSetup(setup));
    },
    canSave: !readOnly,
  };
  useEffect(
    () =>
      auditReportUnsaved.register({
        label: 'Signing details',
        isDirty: () => signingSource.current.dirty,
        save: () => signingSource.current.save(),
        discard: () => signingSource.current.discard(),
        canSave: () => signingSource.current.canSave,
      }),
    [],
  );

  const getApplicability = (): { text: string; tone: Tone } => {
    const status = calculateCAROApplicability();
    switch (status) {
      case 'applicable':
        return { text: 'CARO 2020 applies.', tone: 'info' };
      case 'not_applicable':
        return { text: 'CARO 2020 does not apply.', tone: 'neutral' };
      case 'cfs_only_xxi':
        return { text: 'CARO 2020 applies to clause 3(xxi) only.', tone: 'info' };
      case 'pending':
        return { text: 'CARO 2020 is not decided yet.', tone: 'neutral' };
      default:
        return { text: 'CARO 2020 is not decided yet.', tone: 'neutral' };
    }
  };

  // Skeleton on the first load, and while the setup on hand belongs to another assignment (no save can act on it). A refresh of the same assignment keeps the form.
  const setupIsForOtherAssignment = !!setup && setup.engagement_id !== engagementId;
  if ((loading && !setup) || setupIsForOtherAssignment) {
    return (
      <Panel className="min-h-0 flex-1 overflow-hidden">
        <div className="p-5">
          <ReportSkeleton shape="form" label="Loading setup" />
        </div>
      </Panel>
    );
  }

  const applicability = getApplicability();
  const hasMasterDetails = !!(formData.company_cin || formData.registered_office || formData.nature_of_business);
  const companyTypeLabel = storedCompanyTypeLabel(formData.company_type) || 'Not specified';
  const stepDone = (step: number) => step < currentStep || (step === 3 && !!setup?.setup_completed);

  const figureCards = [
    {
      id: 'paid_up_capital',
      field: 'paid_up_capital',
      label: 'Paid-up capital (₹)',
      value: formData.paid_up_capital,
      figure: 'paidUpCapital' as const,
      ariaLabel: 'Fill paid-up capital from Financial Statement Review',
      pick: (data: any) => data.figures.paidUpCapital ?? 0,
    },
    {
      id: 'reserves_surplus',
      field: 'reserves_surplus',
      label: 'Reserves & surplus (₹)',
      value: formData.reserves_surplus,
      figure: 'reserves' as const,
      ariaLabel: 'Fill reserves and surplus from Financial Statement Review',
      pick: (data: any) => data.figures.reserves ?? 0,
    },
    {
      id: 'borrowings_amount',
      field: 'borrowings_amount',
      label: 'Borrowings from banks and FIs (₹)',
      value: formData.borrowings_amount,
      figure: 'bankBorrowings' as const,
      ariaLabel: 'Fill borrowings from banks and financial institutions from Financial Statement Review',
      pick: (data: any) => data.figures.bankBorrowings ?? 0,
    },
  ];

  const privateReason = isPublicCompanyType
    ? 'Not needed: a public company is always covered by CARO 2020.'
    : isCaroExcludedType
      ? 'Not needed: CARO 2020 does not apply to this type of company.'
      : null;

  return (
    <Panel className="min-h-0 flex-1 overflow-hidden">
      <PanelHeader
        title="Report setup"
        subtitle="Three short steps. The other tabs open once Setup is complete."
        actions={
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Setup steps">
            {STEPS.map(({ step, label }) => (
              <li
                key={step}
                aria-current={currentStep === step ? 'step' : undefined}
                className="flex items-center gap-2"
              >
                <span
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                    currentStep === step
                      ? 'bg-primary text-primary-foreground'
                      : stepDone(step)
                        ? 'bg-success-soft text-success-ink'
                        : 'bg-muted text-muted-foreground',
                  )}
                >
                  {stepDone(step) && currentStep !== step ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : step}
                </span>
                <span
                  className={cn(
                    'text-sm font-medium',
                    currentStep === step ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {label}
                </span>
                {step < 3 && <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
              </li>
            ))}
          </ol>
        }
      />

      {/* Step 1: Client profile */}
      {currentStep === 1 && (
        <>
          <PanelBody className="space-y-5">
            <div className="max-w-xl space-y-2">
              <Label htmlFor="company_type">Company Type</Label>
              <Select
                value={formData.company_type}
                onValueChange={(v) => updateField('company_type', v)}
              >
                <SelectTrigger id="company_type">
                  <SelectValue placeholder="Select company type" />
                </SelectTrigger>
                <SelectContent>
                  {COMPANY_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                This decides which report wording and CARO rules apply.
              </p>
            </div>

            <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
              <FactRow title="Financial statements type">
                <RadioGroup
                  value={formData.is_standalone ? 'standalone' : 'consolidated'}
                  onValueChange={(v) => updateField('is_standalone', v === 'standalone')}
                  aria-label="Financial statements type"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="standalone" id="standalone" />
                    <Label htmlFor="standalone" className="font-normal">Standalone Financial Statements</Label>
                  </div>
                </RadioGroup>
              </FactRow>

              <FactRow title="Accounting framework">
                <RadioGroup
                  value={formData.accounting_framework}
                  onValueChange={(v) => updateField('accounting_framework', v)}
                  aria-label="Accounting framework"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="AS" id="as" />
                    <Label htmlFor="as" className="font-normal">Accounting Standards (AS)</Label>
                  </div>
                </RadioGroup>
              </FactRow>
            </div>

            {hasMasterDetails && (
              <div className="max-w-3xl space-y-2">
                <p className="text-sm font-semibold text-foreground">From the client master</p>
                <dl className="grid gap-x-6 gap-y-2 rounded-[10px] border bg-muted/40 px-4 py-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                  {formData.company_cin && (
                    <>
                      <dt className="text-muted-foreground">CIN</dt>
                      <dd className="break-words text-foreground">{formData.company_cin}</dd>
                    </>
                  )}
                  {formData.registered_office && (
                    <>
                      <dt className="text-muted-foreground">Registered office</dt>
                      <dd className="break-words text-foreground">{formData.registered_office}</dd>
                    </>
                  )}
                  {formData.nature_of_business && (
                    <>
                      <dt className="text-muted-foreground">Nature of business</dt>
                      <dd className="break-words text-foreground">{formData.nature_of_business}</dd>
                    </>
                  )}
                </dl>
              </div>
            )}
          </PanelBody>
          <PanelFooter className="justify-end">
            {isEditingSetup && (
              <Button variant="ghost" size="sm" onClick={backToSummary} className="gap-1.5">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Back to summary
              </Button>
            )}
            <Button size="sm" onClick={handleNextStep} className="gap-2">
              Next Step
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </PanelFooter>
        </>
      )}

      {/* Step 2: CARO applicability */}
      {currentStep === 2 && (
        <>
          <PanelBody className="space-y-4">
            <Callout className="max-w-3xl">
              CARO 2020 does not apply to banking companies, insurance companies, Section 8 companies,
              one person companies and small companies.
            </Callout>

            <div className="max-w-3xl space-y-1">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="is_private"
                  checked={formData.is_private_company}
                  disabled={isPrivateThresholdDisabled}
                  onCheckedChange={(v) => updateField('is_private_company', !!v)}
                />
                <Label
                  htmlFor="is_private"
                  className={`font-normal ${isPrivateThresholdDisabled ? 'text-muted-foreground' : ''}`}
                >
                  This is a private company (for the threshold test)
                </Label>
              </div>
              {privateReason && <p className="pl-6 text-xs text-muted-foreground">{privateReason}</p>}
            </div>

            {formData.is_private_company && !isPrivateThresholdDisabled && (
              <div className="space-y-3">
                <div className="grid gap-3 md:grid-cols-3">
                  {figureCards.map((card) => {
                    const readout = rupeeReadout(card.value);
                    return (
                      <div key={card.id} className="flex flex-col gap-2 rounded-[10px] border bg-card px-4 py-3">
                        {/* The heading grows so the boxes of the three cards stay level when one label wraps. */}
                        <div className="flex flex-1 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Label htmlFor={card.id}>{card.label}</Label>
                            <p className="text-xs text-muted-foreground">Threshold: ₹1 crore</p>
                          </div>
                          {useFigureOff ? (
                            <span title={NO_FIGURES_REASON} className="shrink-0">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled
                                aria-label={card.ariaLabel}
                                aria-describedby="use-figure-reason"
                                className="h-7 gap-1.5 px-2 text-xs"
                              >
                                <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                                Use figure
                              </Button>
                            </span>
                          ) : (
                            <FsgFigurePicker
                              fsg={fsg}
                              figure={card.figure}
                              label="Use figure"
                              ariaLabel={card.ariaLabel}
                              onPick={(_, data) => updateField(card.field, card.pick(data))}
                            />
                          )}
                        </div>
                        <Input
                          id={card.id}
                          type="number"
                          className={NO_SPINNER}
                          value={card.value || ''}
                          onChange={(e) => updateField(card.field, parseFloat(e.target.value) || 0)}
                          placeholder="0"
                        />
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {readout.rupees} · {readout.crore}
                        </p>
                      </div>
                    );
                  })}
                </div>
                {useFigureOff && tbCrosscheck.available && (
                  <p id="use-figure-reason" className="text-xs text-muted-foreground">
                    {NO_FIGURES_REASON}, so "Use figure" is off. Type the figures instead.
                  </p>
                )}

                {tbLoading ? (
                  <p className="text-xs text-muted-foreground">Loading trial balance cross-check...</p>
                ) : tbCrosscheck.available ? (
                  <Callout tone={hasTbMismatch ? 'warning' : 'info'}>
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Trial balance cross-check (mapped balance sheet)</p>
                      <ul className="list-inside list-disc text-sm">
                        <li>
                          Paid-up capital: TB {formatINR(tbCrosscheck.paidUpCapitalTB)} | Entered {formatINR(formData.paid_up_capital)}
                          {paidUpDiff > 1 ? ` | Diff ${formatINR(paidUpDiff)}` : ''}
                        </li>
                        <li>
                          Reserves & surplus: TB {formatINR(tbCrosscheck.reservesSurplusTB)} | Entered {formatINR(formData.reserves_surplus)}
                          {reservesDiff > 1 ? ` | Diff ${formatINR(reservesDiff)}` : ''}
                        </li>
                        <li>
                          Borrowings (TB total): TB {formatINR(tbCrosscheck.borrowingsTB)} | Entered {formatINR(formData.borrowings_amount)}
                          {borrowingsDiff > 1 ? ` | Diff ${formatINR(borrowingsDiff)}` : ''}
                        </li>
                      </ul>
                      {hasTbMismatch && (
                        <p className="text-sm">
                          Note: trial balance amounts differ from your inputs; please cross-check.
                        </p>
                      )}
                    </div>
                  </Callout>
                ) : (
                  <p id={useFigureOff ? 'use-figure-reason' : undefined} className="text-xs text-muted-foreground">
                    {useFigureOff && `${NO_FIGURES_REASON}, so "Use figure" is off. `}
                    No mapped Financial Statement Review trial balance was found for this client and financial year. Import and map the trial balance in Financial Statement Review to enable the cross-check.
                  </p>
                )}
              </div>
            )}

            {!formData.is_standalone && (
              <Callout tone="warning" className="max-w-3xl">
                For consolidated financial statements, CARO 2020 does not apply except for clause 3(xxi),
                which requires reporting on qualifications or adverse remarks in component CARO reports.
              </Callout>
            )}

            <div
              role="status"
              className={cn(
                'max-w-3xl rounded-[10px] px-4 py-3 text-sm font-semibold',
                applicability.tone === 'info' ? 'bg-info-soft text-info-ink' : 'bg-neutral-soft text-neutral-ink',
              )}
            >
              {applicability.text}
            </div>
          </PanelBody>
          <PanelFooter className="justify-end">
            {isEditingSetup && (
              <Button variant="ghost" size="sm" onClick={backToSummary} className="gap-1.5">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Back to summary
              </Button>
            )}
            {/* One way back: from the summary it is "Back to summary"; in a first-time setup it is "Back". */}
            {!isEditingSetup && (
              <Button variant="outline" size="sm" onClick={() => setCurrentStep(1)}>
                Back
              </Button>
            )}
            <Button size="sm" onClick={handleNextStep} className="gap-2">
              {isEditingSetup && setup?.setup_completed ? 'Save changes' : 'Complete setup'}
              <Check className="h-4 w-4" aria-hidden="true" />
            </Button>
          </PanelFooter>
        </>
      )}

      {/* Step 3: Summary and signing details */}
      {currentStep === 3 && (
        <>
          <PanelBody className="space-y-5">
            {/* Four equal cells; the edit buttons have their own row so the values never squeeze. */}
            <div className="rounded-[10px] border bg-muted/40">
              <div className="grid grid-cols-2 gap-y-1 md:grid-cols-4 md:divide-x md:divide-border">
                <Fact label="Company type">{companyTypeLabel}</Fact>
                <Fact label="Financial statements">{formData.is_standalone ? 'Standalone' : 'Consolidated'}</Fact>
                <Fact label="Accounting framework">
                  {formData.accounting_framework === 'AS' ? 'Accounting Standards (AS)' : formData.accounting_framework}
                </Fact>
                <Fact label="CARO 2020">
                  <Chip tone={applicability.tone}>
                    {CARO_CHIP_TEXT[calculateCAROApplicability()] ?? CARO_CHIP_TEXT.pending}
                  </Chip>
                </Fact>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-2.5">
                <Button variant="outline" size="sm" disabled={readOnly} title={readOnly ? READ_ONLY_REASON : undefined} onClick={() => startEditing(1)}>
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  Edit client profile
                </Button>
                <Button variant="outline" size="sm" disabled={readOnly} title={readOnly ? READ_ONLY_REASON : undefined} onClick={() => startEditing(2)}>
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  Edit CARO applicability
                </Button>
              </div>
            </div>

            <section aria-labelledby="signing-heading" className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="signing-heading" className="text-base font-semibold text-foreground">Report signing details</h3>
                {signingUnsaved && <UnsavedChip />}
              </div>
              <p className="text-[13px] text-muted-foreground">These details appear on the audit report signature block.</p>
              <div className="grid max-w-3xl items-start gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="signing_partner">Signing partner</Label>
                  <Select
                    value={formData.signing_partner_id}
                    onValueChange={(v) => updateField('signing_partner_id', v)}
                  >
                    <SelectTrigger id="signing_partner">
                      <SelectValue placeholder="Select signing partner" />
                    </SelectTrigger>
                    <SelectContent>
                      {partnersLoading ? (
                        <SelectItem value="__loading" disabled>Loading partners...</SelectItem>
                      ) : partners.length === 0 ? (
                        <SelectItem value="__empty" disabled>No partners found</SelectItem>
                      ) : (
                        partners.map((partner) => (
                          <SelectItem key={partner.id} value={partner.id}>
                            {partner.name} (M.No. {partner.membership_number})
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  {!partnersLoading && partners.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      No partners yet. An Admin adds them in Settings &gt; Partners.
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="report_date">Report date</Label>
                  <div className="flex items-center gap-3">
                    {/* The native date box takes focus inside its own parts, so its ring follows :focus as well. */}
                    <Input
                      id="report_date"
                      type="date"
                      className="w-auto focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                      value={formData.report_date}
                      onChange={(e) => updateField('report_date', e.target.value)}
                    />
                    {appDate(formData.report_date) && (
                      <span className="text-sm text-muted-foreground">{appDate(formData.report_date)}</span>
                    )}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="report_city">Place of signing</Label>
                  <Input
                    id="report_city"
                    placeholder="E.g., Mumbai, Delhi, Bengaluru"
                    value={formData.report_city}
                    onChange={(e) => updateField('report_city', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="udin">UDIN</Label>
                  <Input
                    id="udin"
                    placeholder="E.g., 25012345BMOCIU1234"
                    value={formData.udin}
                    aria-describedby="udin-hint"
                    onChange={(e) => updateField('udin', e.target.value)}
                  />
                  <p id="udin-hint" className="text-xs text-muted-foreground">Unique Document Identification Number</p>
                </div>
              </div>
            </section>
          </PanelBody>
          <PanelFooter className="justify-end">
            {(detailsSave === 'saving' ||
              detailsSave === 'failed' ||
              (detailsSave === 'saved' && !signingUnsaved)) && <SavedTick state={detailsSave} />}
            <Button variant="outline" size="sm" disabled={readOnly} title={readOnly ? READ_ONLY_REASON : undefined} onClick={() => void saveDetails()}>
              Save details
            </Button>
            <Button size="sm" onClick={saveAndContinue} className="gap-2">
              Save and continue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </PanelFooter>
        </>
      )}
    </Panel>
  );
}
