import { useEffect, useRef, useState } from 'react';
import { CARONavigator } from '@/components/audit-report/CARONavigator';
import { ReportSkeleton } from '@/components/audit-report/ui/StatePanels';
import { Panel } from '@/components/vera/layout';
import { useCaroSource } from '@/hooks/useCaroSource';
import { CaroReportingTool } from './CaroReportingTool';
import { auditReportUnsaved } from '@/lib/auditReportUnsaved';
import { cn } from '@/lib/utils';

interface CaroSectionProps {
  engagementId: string;
  caroApplicableStatus: string;
  isStandalone: boolean;
  locked?: boolean;
}

type View = 'questionnaire' | 'tool';
const VIEWS: { value: View; label: string }[] = [
  { value: 'tool', label: 'Reporting Tool' },
  { value: 'questionnaire', label: 'Questionnaire' },
];

/**
 * The CARO tab: the CARO Reporting Tool, whose answers the audit report uses, and VERA's questionnaire. An assignment
 * answered only in the questionnaire opens there and keeps using it until something is answered in the tool.
 */
export function CaroSection(props: CaroSectionProps) {
  const { loading, error, source, toolAnswered, questionnaireStarted, reload } = useCaroSource(props.engagementId);
  const [chosen, setChosen] = useState<View | null>(null);
  const view = chosen ?? source;
  // The other view may have been answered meanwhile.
  const shown = useRef(chosen);
  useEffect(() => {
    if (shown.current !== chosen) reload();
    shown.current = chosen;
  }, [chosen, reload]);
  // Nothing to report on: the questionnaire says so.
  if (props.caroApplicableStatus === 'not_applicable') return <CARONavigator {...props} />;

  const change = async (next: View) => {
    if (next === view) return;
    if (!auditReportUnsaved.hasUnsaved() || (await auditReportUnsaved.confirmLeave())) setChosen(next);
  };
  if (loading && !chosen) return <Panel className="relative p-5"><ReportSkeleton shape="rows" label="Loading CARO" /></Panel>;
  const note = loading || error ? ''
    : view === 'tool'
      ? toolAnswered || !questionnaireStarted
        ? 'The Export tab uses these answers.'
        : 'This assignment was answered in the Questionnaire. Once you answer here, the Export tab uses these answers instead.'
      : source === 'questionnaire'
        ? 'The Export tab uses these answers until a clause is answered in the Reporting Tool.'
        : 'The Export tab uses the Reporting Tool, not these answers.';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div role="group" aria-label="CARO view" className="flex gap-0.5 rounded-lg bg-muted p-0.5">
          {VIEWS.map((v) => (
            <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => void change(v.value)}
              className={cn('h-7 rounded-md px-3 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                view === v.value ? 'bg-card font-semibold text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {v.label}
            </button>
          ))}
        </div>
        <p role="status" data-caro-source className="text-xs text-muted-foreground">{note}</p>
      </div>
      {view === 'tool'
        ? <CaroReportingTool key={props.engagementId} engagementId={props.engagementId} locked={props.locked} />
        : <CARONavigator {...props} />}
    </div>
  );
}
