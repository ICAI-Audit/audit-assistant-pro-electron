import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { FileText, ClipboardCheck, Settings, Download, AlertTriangle, Check } from 'lucide-react';
import { AuditReportSetup } from '@/components/audit-report/AuditReportSetup';
import { CARONavigator } from '@/components/audit-report/CARONavigator';
import { MainReportEditor } from '@/components/audit-report/MainReportEditor';
import { IFCNavigator } from '@/components/audit-report/IFCNavigator';
import { IFCReportEditor } from '@/components/audit-report/IFCReportEditor';
import { ReportExport } from '@/components/audit-report/ReportExport';
import { useAuditReportSetup } from '@/hooks/useAuditReportSetup';
import { formatFinancialYearAsReportDate } from '@/utils/dateFormatting';
import { UnlockDialog } from '@/components/audit/UnlockDialog';
import { canUnlockAuditReport, UNLOCK_REFUSED_TEXT } from '@/lib/auditReportUnlock';
import { requestedAuditReportTab } from '@/lib/reportEvidence';
import { Chip, PageHeader, VeraPage, fillContent, segmentedList, segmentedTrigger, Tone } from '@/components/vera/layout';
import { toast } from 'sonner';

export default function AuditReport() {
  const { currentEngagement } = useEngagement();
  // A link (e.g. the Evidence Vault's "Used in") may name the tab to open: /audit-report?tab=export. It is followed
  // also when this screen is already open (each visit has a new key). Otherwise Setup opens.
  const [searchParams] = useSearchParams();
  const requestedTab = requestedAuditReportTab(searchParams.get('tab'));
  const [activeTab, setActiveTab] = useState<string>(requestedTab ?? 'setup');
  const { key: visitKey } = useLocation();
  useEffect(() => {
    if (requestedTab) setActiveTab(requestedTab);
  }, [requestedTab, visitKey]);
  const { setup, loading, saveSetup, refetch } = useAuditReportSetup(currentEngagement?.id);
  const { user, role } = useAuth();
  const [finalizing, setFinalizing] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const canUnlock = canUnlockAuditReport(role);

  if (!currentEngagement) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Please select an engagement first.</p>
      </div>
    );
  }

  const getStatusBadge = () => {
    const chip = (label: string, tone: Tone = 'neutral') => <Chip tone={tone}>● {label}</Chip>;
    if (!setup) return chip('Not Started');
    switch (setup.report_status) {
      case 'draft':
        return chip('Draft');
      case 'in_progress':
        return chip('In Progress', 'warning');
      case 'review':
        return chip('Under Review', 'info');
      case 'finalized':
        return chip('Finalized', 'success');
      case 'locked':
        return chip('Locked', 'success');
      default:
        return chip('Unknown');
    }
  };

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
    setFinalizing(true);
    await saveSetup({
      report_status: 'finalized',
      locked: true,
      locked_at: new Date().toISOString(),
      locked_by: user?.id || null,
    });
    setFinalizing(false);
  };

  const unlockReport = async (reason: string) => {
    if (!setup) return;
    if (!canUnlock) {
      toast.error(UNLOCK_REFUSED_TEXT);
      return;
    }
    await saveSetup({
      locked: false,
      report_status: 'in_progress',
      unlock_reason: reason,
      unlocked_at: new Date().toISOString(),
      unlocked_by: user?.id || null,
      locked_at: null,
      locked_by: null,
    });
    await refetch();
    toast.success('Report unlocked');
  };

  return (
    <VeraPage>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col gap-4">
        <PageHeader
          title="Audit Report"
          actions={
            <>
              {getStatusBadge()}
              {caroStatus === 'applicable' && (
                <Chip tone="info">
                  <ClipboardCheck className="h-3 w-3" />
                  CARO Applicable
                </Chip>
              )}
              {caroStatus === 'cfs_only_xxi' && (
                <Chip tone="warning">
                  <AlertTriangle className="h-3 w-3" />
                  CFS - Clause 3(xxi) Only
                </Chip>
              )}
              {setup && setup.setup_completed && (
                setup.locked ? (
                  // Only those the main process lets unlock see the button (Partner, Manager, Admin).
                  canUnlock ? (
                    <Button variant="outline" size="sm" onClick={() => setUnlockDialogOpen(true)}>
                      Unlock / Undo Finalize
                    </Button>
                  ) : null
                ) : (
                  <Button size="sm" onClick={finalizeReport} disabled={finalizing}>
                    <Check className="h-4 w-4" />
                    {finalizing ? 'Finalizing...' : 'Finalize Report'}
                  </Button>
                )
              )}
            </>
          }
        >
          <TabsList className={segmentedList}>
            <TabsTrigger value="setup" className={segmentedTrigger}>
              <Settings className="hidden h-4 w-4 2xl:block" />
              Setup
            </TabsTrigger>
            <TabsTrigger value="main-report" className={segmentedTrigger} disabled={!setup?.setup_completed}>
              <FileText className="hidden h-4 w-4 2xl:block" />
              Main Report
            </TabsTrigger>
            <TabsTrigger value="caro" className={segmentedTrigger} disabled={!setup?.setup_completed}>
              <ClipboardCheck className="hidden h-4 w-4 2xl:block" />
              CARO 2020
            </TabsTrigger>
            <TabsTrigger value="ifc" className={segmentedTrigger} disabled={!setup?.setup_completed || !setup?.ifc_applicable}>
              <FileText className="hidden h-4 w-4 2xl:block" />
              IFC Report
            </TabsTrigger>
            <TabsTrigger value="export" className={segmentedTrigger} disabled={!setup?.setup_completed}>
              <Download className="hidden h-4 w-4 2xl:block" />
              Export
            </TabsTrigger>
          </TabsList>
        </PageHeader>

        {setup?.locked ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground">
            This report is finalised. Changes are not saved until a Manager, Partner or Admin unlocks it.
          </p>
        ) : null}

        <TabsContent value="setup" className={fillContent}>
          <AuditReportSetup 
            engagementId={currentEngagement.id}
            setup={setup}
            loading={loading}
            saveSetup={saveSetup}
            refetchSetup={refetch}
            onSetupComplete={() => {
              refetch();
              setActiveTab('main-report');
            }}
          />
        </TabsContent>

        <TabsContent value="main-report" className={fillContent}>
          {setup?.setup_completed ? (
            <MainReportEditor
              engagementId={currentEngagement.id}
              clientName={currentEngagement.client_name}
              financialYear={formatFinancialYearAsReportDate(currentEngagement.financial_year)}
              onSetupRefresh={refetch}
              kamLocked={finalised || closed}
            />
          ) : (
            <Card>
              <CardContent className="py-10 text-center">
                <p className="text-muted-foreground">Complete the setup first to access Main Report.</p>
              </CardContent>
            </Card>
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
            <Card>
              <CardContent className="py-10 text-center">
                <p className="text-muted-foreground">Complete the setup first to access CARO reporting.</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="ifc" className={fillContent}>
          {setup?.setup_completed && setup?.ifc_applicable ? (
            <IFCReportEditor
              engagementId={currentEngagement.id}
              clientName={currentEngagement.client_name}
              financialYear={formatFinancialYearAsReportDate(currentEngagement.financial_year)}
            />
          ) : (
            <Card>
              <CardContent className="py-10 text-center">
                <p className="text-muted-foreground">
                  {!setup?.setup_completed 
                    ? 'Complete the setup first to access IFC reporting.'
                    : 'IFC reporting is not applicable for this engagement.'}
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="export" className={fillContent}>
          {setup?.setup_completed ? (
            <ReportExport
              engagementId={currentEngagement.id}
              setup={setup}
              evidenceReadOnly={closed}
            />
          ) : (
            <Card>
              <CardContent className="py-10 text-center">
                <p className="text-muted-foreground">Complete the setup first to export reports.</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <UnlockDialog
        open={unlockDialogOpen}
        onOpenChange={setUnlockDialogOpen}
        itemName="Audit Report"
        onConfirm={unlockReport}
      />
    </VeraPage>
  );
}
