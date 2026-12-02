import { Link } from 'react-router-dom';
import { Check, ChevronRight, CheckCircle2, FileText, FolderOpen, MessageSquare, Play } from 'lucide-react';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Panel, PanelBody, PanelHeader } from '@/components/vera/layout';
import { StatTile } from '@/components/dashboard/StatTile';
import { useEngagementDashboardData } from '@/hooks/useEngagementDashboardData';
import { computeWeightedProgress } from '@/lib/engagementProgress';

interface EngagementDashboardProps {
  engagementId?: string;
}

const formatFileSize = (bytes: number) => {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
};

export function EngagementDashboard({ engagementId }: EngagementDashboardProps) {
  const { data, loading } = useEngagementDashboardData(engagementId);
  const executionProgress = computeWeightedProgress(data.readiness);

  if (!engagementId && !loading) {
    return (
      <Panel className="items-center px-5 py-10 text-center text-muted-foreground">
        Select an engagement to see its dashboard.
      </Panel>
    );
  }

  const done = data.readiness.filter((item) => item.complete).length;
  const { priorities, ageing } = data.reviewNotes;

  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto scrollbar-thin animate-fade-in lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
      <Panel className="lg:min-h-0">
        <PanelHeader
          icon={CheckCircle2}
          tone="success"
          title="Readiness Checklist"
          actions={!loading && <Chip tone="success">{done} of {data.readiness.length} done</Chip>}
        />
        <PanelBody className="py-1">
          {loading ? (
            <div className="space-y-3 py-3">
              {[1, 2, 3, 4].map((index) => (
                <Skeleton key={index} className="h-4 w-full" />
              ))}
            </div>
          ) : (
            <ul className="divide-y">
              {data.readiness.map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.href}
                    title={`Go to ${item.label}`}
                    className="group flex items-center gap-3 rounded-md px-1 py-2 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                  {item.complete ? (
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-ink">
                      <Check className="h-3 w-3" aria-label="Done" />
                    </span>
                  ) : (
                    <span className="h-5 w-5 shrink-0 rounded-full border-2 border-input" role="img" aria-label="Pending" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-5 text-foreground group-hover:text-primary group-hover:underline">{item.label}</p>
                    {item.detail && <p className="text-xs text-muted-foreground">{item.detail}</p>}
                  </div>
                  <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground" title="Weight in overall progress">{item.weight}%</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>

      <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:scrollbar-thin">
        <div className="grid shrink-0 gap-4 md:grid-cols-2">
          <Panel>
            <PanelHeader icon={Play} title="Engagement Execution Progress" className="py-2.5" />
            <div className="px-5 py-3">
              {loading ? (
                <Skeleton className="h-8 w-full" />
              ) : (
                <>
                  <div className="mb-3 flex items-center justify-between text-sm text-muted-foreground">
                    <span>Weighted completion</span>
                    <span className="font-semibold text-foreground">{executionProgress}%</span>
                  </div>
                  <Progress value={executionProgress} className="h-2" />
                </>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader icon={FolderOpen} tone="warning" title="Evidence Vault" className="py-2.5" />
            <div className="px-5 py-3">
              {loading ? (
                <Skeleton className="h-14 w-full" />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <StatTile label="Files" value={data.evidence.totalFiles} />
                  <StatTile label="Total size" value={formatFileSize(data.evidence.totalSize)} />
                </div>
              )}
            </div>
          </Panel>
        </div>

        <Panel className="shrink-0">
          <PanelHeader icon={MessageSquare} tone="primary" title="Review Notes" className="py-2.5" />
          <div className="space-y-3 px-5 py-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <StatTile label="Open" value={data.reviewNotes.open} />
                  <StatTile label="Responded" value={data.reviewNotes.responded} />
                  <StatTile label="Cleared" value={data.reviewNotes.cleared} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone="primary">High {priorities.high}</Chip>
                  <Chip tone="warning">Medium {priorities.medium}</Chip>
                  <Chip tone="success">Low {priorities.low}</Chip>
                  <span className="mx-1 h-5 border-l" aria-hidden="true" />
                  <span className="text-xs text-muted-foreground">Age</span>
                  <Chip>0–7d: {ageing.lt7}</Chip>
                  <Chip>8–30d: {ageing.lt30}</Chip>
                  <Chip>30d+: {ageing.gt30}</Chip>
                </div>
              </>
            )}
          </div>
        </Panel>

        <Panel className="shrink-0">
          <PanelHeader icon={FileText} title="Financial Review Snapshot" className="py-2.5" />
          <div className="grid gap-3 px-5 py-3 md:grid-cols-2">
            {loading ? (
              [1, 2].map((index) => <Skeleton key={index} className="h-20 w-full" />)
            ) : (
              data.financialReview.map((period) => (
                <div key={period.periodType} className="rounded-[10px] border bg-muted/40 px-4 py-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">{period.periodType}</p>
                    <Chip tone={period.hasData ? 'success' : 'neutral'}>{period.hasData ? 'TB loaded' : 'No TB'}</Chip>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-muted-foreground">
                    <span><b className="text-foreground">{period.totalLines}</b> ledgers</span>
                    <span><b className="text-foreground">{period.classifiedLines}</b> classified</span>
                    <span><b className="text-foreground">{period.unclassifiedLines}</b> unclassified</span>
                  </div>
                  <Progress
                    value={period.totalLines > 0 ? Math.round((period.classifiedLines / period.totalLines) * 100) : 0}
                    className="mt-2 h-1.5"
                    aria-label={`${period.periodType} classification progress`}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {period.classificationComplete ? 'Classification complete' : 'Classification pending'}
                  </p>
                </div>
              ))
            )}
          </div>
        </Panel>

        <RecentActivity events={data.recentActivity} loading={loading} />
      </div>
    </div>
  );
}
