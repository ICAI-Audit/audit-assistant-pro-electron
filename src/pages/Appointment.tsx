import {
  Chip, EmptyUploads, HeaderActions, HeaderSlot, PageHeader, Panel, PanelBody, PanelHeader, VeraPage,
  fillContent, segmentedList, segmentedTrigger,
} from '@/components/vera/layout';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronLeft, ClipboardCheck, FileSignature, UploadCloud, FileDown, Eye, Trash2 } from 'lucide-react';
import { useEngagement } from '@/contexts/EngagementContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useRef, useState } from 'react';
import { LettersPage } from '@/components/appointment/Letters';
import { EngagementAcceptanceChecklist } from '@/components/appointment/EngagementAcceptanceChecklist';
import { ConfidentialityDeclaration } from '@/components/appointment/ConfidentialityDeclaration';
import { IndependenceDeclaration } from '@/components/appointment/IndependenceDeclaration';
import { useEvidenceFiles, EvidenceFile } from '@/hooks/useEvidenceFiles';
import { PreviousAuditorCommunication } from '@/components/appointment/PreviousAuditorCommunication';
import { EligibilityCertificate } from '@/components/appointment/EligibilityCertificate';
import { formatDisplayDate } from '@/utils/displayDate.js';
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
  const appointmentLetterInputRef = useRef<HTMLInputElement>(null);
  const adt1InputRef = useRef<HTMLInputElement>(null);
  const challanInputRef = useRef<HTMLInputElement>(null);
  const { files, uploadFile, downloadFile, getFileUrl, deleteFile } = useEvidenceFiles(currentEngagement?.id);

  const handleFileUpload = (label: string, fileType: string) => {
    return async (event: React.ChangeEvent<HTMLInputElement>) => {
      const selected = Array.from(event.target.files || []);
      if (selected.length === 0) return;

      // Validate file type
      const validExtensions = ['pdf', 'jpg', 'jpeg', 'doc', 'docx'];
      const invalidFiles = selected.filter((file) => {
        const fileExtension = file.name.split('.').pop()?.toLowerCase();
        return !fileExtension || !validExtensions.includes(fileExtension);
      });

      if (invalidFiles.length) {
        toast.error('Invalid file format. Only PDF, JPEG, or DOC/DOCX files are allowed.');
      }

      if (!currentEngagement) {
        toast.error('Please select an engagement before uploading.');
        event.target.value = '';
        return;
      }

      for (const file of selected) {
        const fileExtension = file.name.split('.').pop()?.toLowerCase();
        if (!fileExtension || !validExtensions.includes(fileExtension)) {
          continue;
        }

        const uploaded = await uploadFile(file, {
          name: file.name,
          file_type: fileType,
        });

        if (uploaded) {
          toast.success(`${label} uploaded successfully.`);
        }
      }
      
      // Reset input
      event.target.value = '';
    };
  };

  const handleGenerateEngagementLetter = () => {
    navigate('/appointment/engagement-letter');
  };

  const handleAppointmentLetterUpload = () => {
    return async (event: React.ChangeEvent<HTMLInputElement>) => {
      const selected = Array.from(event.target.files || []);
      if (selected.length === 0) {
        return;
      }

      const validExtensions = ['pdf', 'jpg', 'jpeg', 'png'];
      const invalidFiles = selected.filter((file) => {
        const fileExtension = file.name.split('.').pop()?.toLowerCase();
        return !fileExtension || !validExtensions.includes(fileExtension);
      });

      if (invalidFiles.length) {
        toast.error('Invalid file format. Only PDF, JPG, JPEG, or PNG files are allowed.');
      }

      if (!currentEngagement) {
        toast.error('Please select an engagement before uploading.');
        event.target.value = '';
        return;
      }

      for (const file of selected) {
        const fileExtension = file.name.split('.').pop()?.toLowerCase();
        if (!fileExtension || !validExtensions.includes(fileExtension)) {
          continue;
        }

        await uploadFile(file, {
          name: file.name,
          file_type: 'appointment_letter',
        });
      }

      event.target.value = '';
    };
  };


  const openFilePreview = async (file: EvidenceFile) => {
    const url = await getFileUrl(file);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      toast.error('Unable to preview this file.');
    }
  };

  const renderFileList = (items: EvidenceFile[]) => {
    if (items.length === 0) {
      return (
        <EmptyUploads formats="PDF, JPG/JPEG, DOC/DOCX" />
      );
    }

    return (
      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
              <p className="text-xs text-muted-foreground">{formatDisplayDate(item.created_at)}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => openFilePreview(item)}>
                <Eye className="h-4 w-4 mr-2" />
                Preview
              </Button>
              <Button size="sm" onClick={() => downloadFile(item)}>
                <FileDown className="h-4 w-4 mr-2" />
                Download
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderAppointmentLetterList = (items: EvidenceFile[]) => {
    if (items.length === 0) {
      return (
        <EmptyUploads formats="Supported formats: PDF, JPG/JPEG, PNG" />
      );
    }

    return (
      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
              <p className="text-xs text-muted-foreground">{formatDisplayDate(item.created_at)}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => openFilePreview(item)}>
                <Eye className="h-4 w-4 mr-2" />
                View
              </Button>
              <Button size="sm" variant="destructive" onClick={() => deleteFile(item)}>
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const appointmentFiles = files.filter((file) => file.file_type === 'appointment_letter');
  const adt1Files = files.filter((file) => file.file_type === 'adt1');
  const challanFiles = files.filter((file) => file.file_type === 'challan');

  const letterOpen = tab === 'engagement-letter' && showLettersPage;

  // Every tab is light red until it is filled and green once it is.
  const hasUpload = (fileType: string) => files.some((file) => file.file_type === fileType);
  // Eligibility Cert: a certificate is uploaded.
  const eligibilityDone = hasUpload('eligibility_certificate');
  // Appointment: the appointment letter is uploaded.
  const appointmentDone = hasUpload('appointment_letter');
  // Engagement Letter: a letter was generated or its draft saved.
  const engagementLetterDone = useEngagementRecordSaved(currentEngagement?.id, 'engagement_letter_draft');
  // Independence & Confidentiality: both signed declarations are uploaded.
  const declarationsDone = hasUpload('independence_confirmation') && hasUpload('confidentiality_undertaking');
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
            <TabsTrigger value="eligibility" className={statusTab(eligibilityDone ? 'done' : 'pending')} title={eligibilityDone ? 'Certificate uploaded' : 'Certificate not uploaded yet'}>Eligibility Cert</TabsTrigger>
            <TabsTrigger
              value="decision"
              className={statusTab(acceptanceDecision === 'accept' ? 'done' : acceptanceDecision === 'reject' ? 'rejected' : 'pending')}
              title={acceptanceDecision === 'accept' ? 'Engagement accepted' : acceptanceDecision === 'reject' ? 'Engagement rejected' : 'No decision saved yet'}
            >
              Acceptance / Continuation Checklist
            </TabsTrigger>
            <TabsTrigger value="appointment" className={statusTab(appointmentDone ? 'done' : 'pending')} title={appointmentDone ? 'Appointment letter uploaded' : 'Appointment letter not uploaded yet'}>Appointment</TabsTrigger>
            <TabsTrigger value="engagement-letter" className={statusTab(engagementLetterDone ? 'done' : 'pending')} title={engagementLetterDone ? 'Engagement letter generated' : 'Engagement letter not generated yet'}>Engagement Letter</TabsTrigger>
            <TabsTrigger value="declaration" className={statusTab(declarationsDone ? 'done' : 'pending')} title={declarationsDone ? 'Both signed declarations uploaded' : 'Signed independence and confidentiality declarations not both uploaded yet'}>Independence &amp; Confidentiality</TabsTrigger>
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
                    <p className="text-sm leading-6 text-muted-foreground">Upload the Signed Appointment Letter</p>
                <input
                  ref={appointmentLetterInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  multiple
                  onChange={handleAppointmentLetterUpload()}
                  className="hidden"
                />
                    <Button size="sm" onClick={() => appointmentLetterInputRef.current?.click()}>
                      <UploadCloud className="h-4 w-4 mr-2" />
                      Upload appointment letter
                    </Button>
                    {renderAppointmentLetterList(appointmentFiles)}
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
                  <input
                    ref={adt1InputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.doc,.docx"
                    multiple
                    onChange={handleFileUpload('ADT-1', 'adt1')}
                    className="hidden"
                  />
                  <input
                    ref={challanInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.doc,.docx"
                    multiple
                    onChange={handleFileUpload('Challan', 'challan')}
                    className="hidden"
                  />
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => adt1InputRef.current?.click()}>
                        <UploadCloud className="h-4 w-4 mr-2" />
                        Upload ADT-1
                      </Button>
                      <Button size="sm" onClick={() => challanInputRef.current?.click()}>
                        <UploadCloud className="h-4 w-4 mr-2" />
                        Upload Challan
                      </Button>
                    </div>
                    <div>
                      <p className="mb-1 text-[13px] font-semibold text-foreground/80">ADT-1 uploads</p>
                      {renderFileList(adt1Files)}
                    </div>
                    <div>
                      <p className="mb-1 text-[13px] font-semibold text-foreground/80">Challan uploads</p>
                      {renderFileList(challanFiles)}
                    </div>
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
                <div className="px-5 py-4">
                  <Button size="sm" onClick={() => setShowLettersPage(true)} className="gap-2">
                    <FileDown className="h-4 w-4" />
                    Generate Engagement Letter
                  </Button>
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
