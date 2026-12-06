import {
  Chip, HeaderActions, HeaderSlot, PageHeader, Panel, PanelBody, PanelHeader, VeraPage,
  fillContent, segmentedList, segmentedTrigger,
} from '@/components/vera/layout';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronLeft, ClipboardCheck, FileSignature, FileDown } from 'lucide-react';
import { useEngagement } from '@/contexts/EngagementContext';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { LettersPage } from '@/components/appointment/Letters';
import { EngagementAcceptanceChecklist } from '@/components/appointment/EngagementAcceptanceChecklist';
import { ConfidentialityDeclaration } from '@/components/appointment/ConfidentialityDeclaration';
import { IndependenceDeclaration } from '@/components/appointment/IndependenceDeclaration';
import { useEvidenceFiles } from '@/hooks/useEvidenceFiles';
import { PreviousAuditorCommunication } from '@/components/appointment/PreviousAuditorCommunication';
import { EligibilityCertificate } from '@/components/appointment/EligibilityCertificate';
import { AppointmentSlotField, SlotEvidenceField } from '@/components/appointment/SlotEvidenceField';
import { ENGAGEMENT_LETTER_FILE_TYPE, ENGAGEMENT_LETTER_TEXT, engagementLetterPlace } from '@/lib/reportEvidence';
import { useSlotAttached } from '@/components/appointment/useSlotAttached';
import { APPOINTMENT_TABS } from '@/lib/evidenceSource';
import { useAcceptanceDecision } from '@/hooks/useAcceptanceDecision';
import { useEngagementRecordSaved } from '@/hooks/useEngagementRecordSaved';

export default function Appointment() {
  const { currentEngagement } = useEngagement();
  const navigate = useNavigate();
  const [showLettersPage, setShowLettersPage] = useState(false);
  const [showPrevAuditorCommunication, setShowPrevAuditorCommunication] = useState(false);
  // A link (e.g. from the Evidence Vault) may name the tab to open: /appointment?tab=decision. Otherwise the first tab opens.
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') || '';
  const [tab, setTab] = useState(
    (APPOINTMENT_TABS as readonly string[]).includes(requestedTab) ? requestedTab : 'eligibility',
  );
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  // T-141: this assignment's Vault files, for the slots' "not attached here" lines.
  const { files } = useEvidenceFiles(currentEngagement?.id);
  // A link naming a tab while this screen is already open (the Evidence Vault's "Used in") moves to it, also when
  // the URL already names that tab but the user has since moved to another one by hand (each visit has a new key).
  const { key: visitKey } = useLocation();
  useEffect(() => {
    if ((APPOINTMENT_TABS as readonly string[]).includes(requestedTab)) setTab(requestedTab);
  }, [requestedTab, visitKey]);

  const handleGenerateEngagementLetter = () => {
    navigate('/appointment/engagement-letter');
  };

  const letterOpen = tab === 'engagement-letter' && showLettersPage;

  // Every tab is light red until it is filled and green once it is. A document counts once a file is attached to
  // its slot and is still in the Evidence Vault (T-141).
  const engagementId = currentEngagement?.id;
  // Eligibility Cert: a certificate is attached.
  const eligibilityDone = useSlotAttached(engagementId, 'eligibility_certificate');
  // Appointment: the appointment letter is attached.
  const appointmentDone = useSlotAttached(engagementId, 'appointment_letter');
  // Engagement Letter: a letter was generated or its draft saved.
  const engagementLetterDone = useEngagementRecordSaved(currentEngagement?.id, 'engagement_letter_draft');
  // Independence & Confidentiality: both signed declarations are attached.
  const independenceDone = useSlotAttached(engagementId, 'independence_confirmation');
  const confidentialityDone = useSlotAttached(engagementId, 'confidentiality_undertaking');
  const declarationsDone = independenceDone && confidentialityDone;
  // Acceptance / Continuation Checklist: green when accepted, red when rejected, light red while undecided.
  const acceptanceDecision = useAcceptanceDecision(currentEngagement?.id);
  const statusTab = (state: 'done' | 'rejected' | 'pending') =>
    cn(
      segmentedTrigger,
      state === 'done' && 'bg-success-soft text-success-ink hover:bg-success-soft/80 hover:text-success-ink',
      state === 'rejected' && 'bg-danger text-white hover:bg-danger/90 hover:text-white data-[state=active]:text-white dark:bg-destructive dark:hover:bg-destructive',
      state === 'pending' && 'bg-danger-soft text-danger hover:bg-danger-soft/80 hover:text-danger dark:text-danger-ink dark:hover:text-danger-ink',
      state !== 'rejected' && 'data-[state=active]:ring-2 data-[state=active]:ring-current/30',
    );

  return (
    <VeraPage>
      <PageHeader
        title={letterOpen ? 'Engagement Letter Generator' : 'Appointment & Engagement Letter'}
        actions={<div ref={setHeaderSlot} className="flex flex-wrap items-center gap-2" />}
      />

      <HeaderSlot.Provider value={headerSlot}>
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-4">
          <TabsList className={cn(segmentedList, 'w-full max-w-full shrink-0 justify-start overflow-x-auto', letterOpen && 'hidden')}>
            <TabsTrigger value="eligibility" className={statusTab(eligibilityDone ? 'done' : 'pending')} title={eligibilityDone ? 'Certificate attached' : 'Certificate not attached yet'}>Eligibility Cert</TabsTrigger>
            <TabsTrigger
              value="decision"
              className={statusTab(acceptanceDecision === 'accept' ? 'done' : acceptanceDecision === 'reject' ? 'rejected' : 'pending')}
              title={acceptanceDecision === 'accept' ? 'Engagement accepted' : acceptanceDecision === 'reject' ? 'Engagement rejected' : 'No decision saved yet'}
            >
              Acceptance / Continuation Checklist
            </TabsTrigger>
            <TabsTrigger value="appointment" className={statusTab(appointmentDone ? 'done' : 'pending')} title={appointmentDone ? 'Appointment letter attached' : 'Appointment letter not attached yet'}>Appointment</TabsTrigger>
            <TabsTrigger value="engagement-letter" className={statusTab(engagementLetterDone ? 'done' : 'pending')} title={engagementLetterDone ? 'Engagement letter generated' : 'Engagement letter not generated yet'}>Engagement Letter</TabsTrigger>
            <TabsTrigger value="declaration" className={statusTab(declarationsDone ? 'done' : 'pending')} title={declarationsDone ? 'Both signed declarations attached' : 'Signed independence and confidentiality declarations not both attached yet'}>Independence &amp; Confidentiality</TabsTrigger>
          </TabsList>

          <TabsContent value="eligibility" className={fillContent}>
            <EligibilityCertificate />
          </TabsContent>

          <TabsContent value="decision" className={fillContent}>
            <EngagementAcceptanceChecklist />
          </TabsContent>

          <TabsContent value="appointment" className={fillContent}>
            <div
              className={
                showPrevAuditorCommunication
                  ? 'flex min-h-0 flex-1 flex-col'
                  : 'grid min-h-0 flex-1 gap-4 overflow-y-auto scrollbar-thin md:grid-cols-2 lg:grid-cols-3 lg:grid-rows-[minmax(0,1fr)]'
              }
            >
              <PreviousAuditorCommunication onOpenChange={setShowPrevAuditorCommunication} />

              {!showPrevAuditorCommunication && (
                <Panel className="lg:min-h-0">
                  <PanelHeader icon={FileSignature} tone="primary" title="Appointment Letter" />
                  <PanelBody className="space-y-3">
                    <AppointmentSlotField slot="appointment_letter" vaultFiles={files} />
                  </PanelBody>
                </Panel>
              )}

              {!showPrevAuditorCommunication && (
                <Panel className="lg:min-h-0">
                  <PanelHeader
                    icon={ClipboardCheck}
                    tone="success"
                    title="ADT-1 & Challan"
                    actions={<Chip tone="warning">Companies only</Chip>}
                  />
                  <PanelBody className="space-y-3">
                    <p className="text-sm leading-6 text-muted-foreground">Capture ADT-1 filing and challan proof.</p>
                    <AppointmentSlotField slot="adt1" vaultFiles={files} />
                    <AppointmentSlotField slot="challan" vaultFiles={files} />
                  </PanelBody>
                </Panel>
              )}
            </div>
          </TabsContent>

          <TabsContent value="engagement-letter" className={fillContent}>
            {/* Engagement Letter - Now with full generator */}
            {!showLettersPage ? (
              <Panel className="self-start">
                <PanelHeader
                  icon={FileSignature}
                  tone="primary"
                  title="Engagement Letter Generator"
                  subtitle="Generate professional engagement letters for different audit types"
                />
                <div className="space-y-4 px-5 py-4">
                  <Button size="sm" onClick={() => setShowLettersPage(true)} className="gap-2">
                    <FileDown className="h-4 w-4" />
                    Generate Engagement Letter
                  </Button>
                  {/* T-141: the letter signed by the client and received back. */}
                  <SlotEvidenceField
                    place={engagementLetterPlace(engagementId)}
                    engagementId={engagementId}
                    fileType={ENGAGEMENT_LETTER_FILE_TYPE}
                    text={ENGAGEMENT_LETTER_TEXT}
                    vaultFiles={files}
                  />
                </div>
              </Panel>
            ) : (
              <>
                <HeaderActions>
                  <Button variant="outline" size="sm" onClick={() => setShowLettersPage(false)}>
                    <ChevronLeft className="h-4 w-4" />
                    Back to Appointment
                  </Button>
                </HeaderActions>
                <LettersPage engagementId={currentEngagement?.id || ''} />
              </>
            )}
          </TabsContent>

          <TabsContent value="declaration" className={fillContent}>
            <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto scrollbar-thin md:grid-cols-2">
              <IndependenceDeclaration />

              <ConfidentialityDeclaration />
            </div>
          </TabsContent>
        </Tabs>
      </HeaderSlot.Provider>
    </VeraPage>
  );
}
