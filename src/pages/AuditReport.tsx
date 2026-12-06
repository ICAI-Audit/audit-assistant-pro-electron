import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { registerScreenLeaveCheck, useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { AlertCircle, ClipboardCheck, Download, FileText, Lock } from 'lucide-react';
import { AuditReportSetup } from '@/components/audit-report/AuditReportSetup';
import { CARONavigator } from '@/components/audit-report/CARONavigator';
import { MainReportEditor } from '@/components/audit-report/MainReportEditor';
import { IFCReportEditor } from '@/components/audit-report/IFCReportEditor';
import { ReportExport } from '@/components/audit-report/ReportExport';
import { CaroChip, StatusChip } from '@/components/audit-report/ui/StatusChip';
import { EmptyState, ReportSkeleton } from '@/components/audit-report/ui/StatePanels';
import { UnsavedQuestion } from '@/components/audit-report/ui/UnsavedQuestion';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { formatFinancialYearAsReportDate } from '@/utils/dateFormatting';
import { UnlockDialog } from '@/components/audit/UnlockDialog';
import { canUnlockAuditReport, UNLOCK_REFUSED_TEXT } from '@/lib/auditReportUnlock';
import { requestedAuditReportTab } from '@/lib/reportEvidence';
import { auditReportUnsaved } from '@/lib/auditReportUnsaved';
import { pageBody, reportContextParts } from '@/lib/auditReportPage';
import { createHeldQuestion } from '@/lib/heldUnload';
import { PageHeader, VeraPage, fillContent, segmentedList, segmentedTrigger } from '@/components/vera/layout';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

const NEEDS_SETUP_TEXT = 'Complete Setup first';
const IFC_NOT_APPLICABLE_TEXT = 'IFC reporting does not apply to this engagement';
const NEEDS_SETUP_ID = 'audit-report-tab-needs-setup';
const IFC_NOT_APPLICABLE_ID = 'audit-report-tab-ifc-not-applicable';
// Disabled tabs stay readable (AA) and show their reason on hover (the shared trigger turns pointer events off).
const disabledTrigger = 'disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-100 disabled:text-subtle';

/** True when the user may leave what is on screen (nothing unsaved, or Save / Discard in the question). */
function mayLeave(): boolean | Promise<boolean> {
  return auditReportUnsaved.hasUnsaved() ? auditReportUnsaved.confirmLeave() : true;
}

export default function AuditReport() {
  const { currentEngagement } = useEngagement();
  // A link (e.g. the Evidence Vault's "Used in") may name the tab to open: /audit-report?tab=export. It is followed
  // also when this screen is already open (each visit has a new key). Otherwise Setup opens.
  const [searchParams] = useSearchParams();
  const requestedTab = requestedAuditReportTab(searchParams.get('tab'));
  const [activeTab, setActiveTab] = useState<string>(requestedTab ?? 'setup');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const { key: visitKey } = useLocation();
  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab === activeTabRef.current) return;
    // T-146 W2: a same-page link bypasses the app's leave gate, so the page asks here (the effect cannot wait).
    const answer = mayLeave();
    if (answer === true) {
      setActiveTab(requestedTab);
      return;
    }
    let current = true;
    void Promise.resolve(answer).then((ok) => {
      if (ok && current) setActiveTab(requestedTab);
    });
    return () => {
      current = false;
    };
  }, [requestedTab, visitKey]);
  const { setup, loading, saveSetup, refetch } = useAuditReportSetup(currentEngagement?.id);
  const { user, role } = useAuth();
  const [finalizing, setFinalizing] = useState(false);
  const [justFinalised, setJustFinalised] = useState(false);
  const finalizeBusy = useRef(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const canUnlock = canUnlockAuditReport(role);

  // T-146 W2: a sidebar link, a shortcut, a change of assignment or Log Out asks before unsaved text is lost.
  useEffect(() => registerScreenLeaveCheck(() => mayLeave()), []);

  // T-146 W2: the window is held on close (or reload) while text is unsaved, as Form No. 26 does
  // (src/lib/heldUnload.ts): the same question, then the window closes after a close and reloads after a reload.
  const heldQuestion = useMemo(() => createHeldQuestion(), []);
  const closeAllowed = useRef(false);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (closeAllowed.current) return;
      const asking = heldQuestion.asking();
      if (!asking && !auditReportUnsaved.hasUnsaved()) return;
      event.preventDefault();
      event.returnValue = 'The audit report has changes that are not saved yet.';
      // Already asking: a further close or reload is held again and the same question stays.
      if (asking) return;
      void heldQuestion
        .asked()
        .then(() => auditReportUnsaved.confirmLeave())
        .catch(() => false)
        .then((leave) => {
          if (leave) {
            void heldQuestion.leave({
              allow: () => {
                closeAllowed.current = true;
              },
              disallow: () => {
                closeAllowed.current = false;
              },
            });
          } else {
            heldQuestion.dismissed(() => undefined);
          }
        });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [heldQuestion]);

  if (!currentEngagement) {
    return (
      <VeraPage>
        <PageHeader title="Audit Report" />
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>Choose an assignment from the sidebar to work on its audit report.</AlertDescription>
        </Alert>
      </VeraPage>
    );
  }

  const getCaroStatus = () => {
    if (!setup?.company_type) return null;
    if (setup.is_standalone === false) return 'cfs_only_xxi';
    if (['banking', 'insurance', 'section_8', 'opc', 'small_company'].includes(setup.company_type)) {
      return 'not_applicable';
    }
    if (setup.company_type === 'public_company') return 'applicable';
    if (setup.company_type === 'private_company' && !setup.is_private_company) {
      return 'pending';
    }
    if (setup.is_private_company) {
      const paidUp = setup.paid_up_capital ?? 0;
      const reserves = setup.reserves_surplus ?? 0;
      const borrowings = setup.borrowings_amount ?? 0;
      const totalCapital = paidUp + reserves;
      if (paidUp <= 10000000 && reserves <= 10000000 && borrowings <= 10000000 && totalCapital <= 20000000) {
        return 'not_applicable';
      }
    }
    return setup.caro_applicable_status || 'applicable';
  };

  const caroStatus = getCaroStatus();
  // T-141: evidence is read only on a closed assignment, and a key audit matter's also on a finalised report (main's
  // rules, electron/engagement-locks.cjs). The signed report is attached after finalising, so only closing stops it.
  const closed = Boolean(currentEngagement.closed_at);
  const finalised = Boolean(setup?.locked) || setup?.report_status === 'finalized' || setup?.report_status === 'locked';

  const finalizeReport = async () => {
    if (!setup || !setup.setup_completed) return;
    // A second click while the first is asking or saving does nothing (state alone would let a fast double-click through).
    if (finalizeBusy.current) return;
    finalizeBusy.current = true;
    try {
      // T-146 W2: with unsaved text on screen the same question is asked first; with nothing unsaved, one click as before.
      if (!(await mayLeave())) return;
      setFinalizing(true);
      // Silent: only "Report finalised" shows on success; a refusal still shows the hook's error toast.
      const saved = await saveSetup(
        {
          report_status: 'finalized',
          locked: true,
          locked_at: new Date().toISOString(),
          locked_by: user?.id || null,
        },
        true,
      );
      if (saved) {
        toast.success('Report finalised');
        // "Unlock report" takes this button's place: a second click meant for Finalise must not open it.
        setJustFinalised(true);
        window.setTimeout(() => setJustFinalised(false), 800);
      }
    } finally {
      finalizeBusy.current = false;
      setFinalizing(false);
    }
  };

  const unlockReport = async (reason: string) => {
    if (!setup) return;
    if (!canUnlock) {
      toast.error(UNLOCK_REFUSED_TEXT);
      return;
    }
    const saved = await saveSetup({
      locked: false,
      report_status: 'in_progress',
      unlock_reason: reason,
      unlocked_at: new Date().toISOString(),
      unlocked_by: user?.id || null,
      locked_at: null,
      locked_by: null,
    }, true);
    await refetch();
    // T-146 S3: only when the unlock was saved (a refusal already shows its own toast from the hook).
    if (saved) toast.success('Report unlocked');
  };

  // T-146 W2: a change of top tab bypasses the app's leave gate, so the page asks first.
  const changeTab = async (value: string) => {
    if (value === activeTab) return;
    if (await mayLeave()) setActiveTab(value);
  };

  const body = pageBody(loading, Boolean(setup));
  const skeleton = body === 'skeleton';
  const contextLine = skeleton
    ? []
    : reportContextParts({
        clientName: currentEngagement.client_name,
        financialYear: currentEngagement.financial_year,
        companyType: setup?.company_type,
        isStandalone: setup?.is_standalone,
      });

  const setupDone = Boolean(setup?.setup_completed);
  // Why a tab cannot be opened (only once the setup has loaded, so tabs are not shown as "Complete Setup first" while loading).
  const gatedBy = (reason: { text: string; id: string } | null) =>
    !skeleton && reason ? { title: reason.text, 'aria-describedby': reason.id } : {};
  const needsSetup = setupDone ? null : { text: NEEDS_SETUP_TEXT, id: NEEDS_SETUP_ID };
  const ifcReason = !setupDone
    ? needsSetup
    : setup?.ifc_applicable
      ? null
      : { text: IFC_NOT_APPLICABLE_TEXT, id: IFC_NOT_APPLICABLE_ID };

  const goToSetup = (
    <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('setup')}>
      Go to Setup
    </Button>
  );

  return (
    <VeraPage>
      <UnsavedQuestion />
      <Tabs value={activeTab} activationMode="manual" onValueChange={(value) => void changeTab(value)} className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex shrink-0 flex-col gap-1">
          <PageHeader
            title="Audit Report"
            actions={
              skeleton ? null : (
                <>
                  <StatusChip status={setup?.report_status} locked={Boolean(setup?.locked)} />
                  <CaroChip status={caroStatus} />
                  {setup && setup.setup_completed && (
                    setup.locked ? (
                      // Only those the main process lets unlock see the button (Partner, Manager, Admin).
                      canUnlock ? (
                        <Button variant="outline" size="sm" disabled={justFinalised} onClick={() => setUnlockDialogOpen(true)}>
                          Unlock report
                        </Button>
                      ) : null
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => void finalizeReport()} disabled={finalizing || closed}
                        title={closed ? 'This assignment is closed, so the report cannot be finalised' : undefined}>
                        {finalizing ? 'Finalising…' : 'Finalise report'}
                      </Button>
                    )
                  )}
                </>
              )
            }
          >
            <TabsList className={segmentedList}>
              <TabsTrigger value="setup" className={segmentedTrigger}>
                Setup
              </TabsTrigger>
              <TabsTrigger
                value="main-report"
                className={cn(segmentedTrigger, disabledTrigger)}
                disabled={!setup?.setup_completed}
                {...gatedBy(needsSetup)}
              >
                Main Report
              </TabsTrigger>
              <TabsTrigger
                value="caro"
                className={cn(segmentedTrigger, disabledTrigger)}
                disabled={!setup?.setup_completed}
                {...gatedBy(needsSetup)}
              >
                CARO 2020
              </TabsTrigger>
              <TabsTrigger
                value="ifc"
                className={cn(segmentedTrigger, disabledTrigger)}
                disabled={!setup?.setup_completed || !setup?.ifc_applicable}
                {...gatedBy(ifcReason)}
              >
                IFC Report
              </TabsTrigger>
              <TabsTrigger
                value="export"
                className={cn(segmentedTrigger, disabledTrigger)}
                disabled={!setup?.setup_completed}
                {...gatedBy(needsSetup)}
              >
                Export
              </TabsTrigger>
            </TabsList>
          </PageHeader>
          {contextLine.length > 0 && <p className="text-sm text-muted-foreground">{contextLine.join(' · ')}</p>}
          <span id={NEEDS_SETUP_ID} className="sr-only">
            {NEEDS_SETUP_TEXT}
          </span>
          <span id={IFC_NOT_APPLICABLE_ID} className="sr-only">
            {IFC_NOT_APPLICABLE_TEXT}
          </span>
        </div>

        {setup?.locked ? (
          <p role="status" className="flex items-center gap-2 rounded-[10px] bg-neutral-soft px-4 py-2.5 text-sm text-neutral-ink">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            This report is finalised. Changes are not saved until a Manager, Partner or Admin unlocks it.
          </p>
        ) : closed ? (
          <p role="status" className="flex items-center gap-2 rounded-[10px] bg-neutral-soft px-4 py-2.5 text-sm text-neutral-ink">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            This assignment is closed. The report can be read and downloaded, but changes are not saved.
          </p>
        ) : null}

        {skeleton ? (
          <ReportSkeleton shape="page" label="Loading the audit report" />
        ) : (
          <>
            <TabsContent value="setup" className={fillContent}>
              <AuditReportSetup
                key={currentEngagement.id}
                engagementId={currentEngagement.id}
                setup={setup}
                loading={loading}
                saveSetup={saveSetup}
                refetchSetup={refetch}
                readOnly={finalised || closed}
                onSetupComplete={() => {
                  refetch();
                  setActiveTab('main-report');
                }}
              />
            </TabsContent>

            <TabsContent value="main-report" className={fillContent}>
              {setup?.setup_completed ? (
                <MainReportEditor
                  key={currentEngagement.id}
                  engagementId={currentEngagement.id}
                  clientName={currentEngagement.client_name}
                  financialYear={formatFinancialYearAsReportDate(currentEngagement.financial_year)}
                  onSetupSaved={refetch}
                  kamLocked={finalised || closed}
                  readOnly={finalised || closed}
                />
              ) : (
                <EmptyState icon={FileText} title={NEEDS_SETUP_TEXT} text="Main Report opens once the setup is complete." action={goToSetup} />
              )}
            </TabsContent>

            <TabsContent value="caro" className={fillContent}>
              {setup?.setup_completed ? (
                <CARONavigator
                  engagementId={currentEngagement.id}
                  caroApplicableStatus={setup.caro_applicable_status}
                  isStandalone={setup.is_standalone}
                  locked={Boolean(setup.locked)}
                />
              ) : (
                <EmptyState icon={ClipboardCheck} title={NEEDS_SETUP_TEXT} text="CARO reporting opens once the setup is complete." action={goToSetup} />
              )}
            </TabsContent>

            <TabsContent value="ifc" className={fillContent}>
              {setup?.setup_completed && setup?.ifc_applicable ? (
                <IFCReportEditor
                  key={currentEngagement.id}
                  engagementId={currentEngagement.id}
                  clientName={currentEngagement.client_name}
                  financialYear={formatFinancialYearAsReportDate(currentEngagement.financial_year)}
                  readOnly={finalised || closed}
                />
              ) : !setup?.setup_completed ? (
                <EmptyState icon={FileText} title={NEEDS_SETUP_TEXT} text="IFC reporting opens once the setup is complete." action={goToSetup} />
              ) : (
                <EmptyState icon={FileText} title={`${IFC_NOT_APPLICABLE_TEXT}.`} />
              )}
            </TabsContent>

            <TabsContent value="export" className={fillContent}>
              {setup?.setup_completed ? (
                <ReportExport engagementId={currentEngagement.id} setup={setup} evidenceReadOnly={closed} />
              ) : (
                <EmptyState icon={Download} title={NEEDS_SETUP_TEXT} text="Export opens once the setup is complete." action={goToSetup} />
              )}
            </TabsContent>
          </>
        )}
      </Tabs>

      <UnlockDialog open={unlockDialogOpen} onOpenChange={setUnlockDialogOpen} itemName="Audit Report" onConfirm={unlockReport} />
    </VeraPage>
  );
}
