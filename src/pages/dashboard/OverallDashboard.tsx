import { AlertTriangle, Briefcase, CalendarClock, FolderOpen, MessageSquare, TrendingUp } from 'lucide-react';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useOverallDashboardData } from '@/hooks/useOverallDashboardData';
import { Panel, PanelHeader } from '@/components/vera/layout';
import { formatDisplayDate } from '@/utils/displayDate.js';

const column = 'flex min-w-0 flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:scrollbar-thin';

const formatFileSize = (bytes: number) => {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
};

export function OverallDashboard() {
  const { data, loading } = useOverallDashboardData();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin animate-fade-in lg:overflow-hidden">
      <div className="grid grid-cols-1 gap-4 lg:h-full lg:grid-cols-3 lg:grid-rows-[minmax(0,1fr)]">
        <div className={column}>
          <Panel className="shrink-0">
            <PanelHeader icon={Briefcase} tone="info" title="Engagement Pipeline" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="space-y-3 text-sm">
                {[
                  { label: 'Planning', value: data.pipeline.planning },
                  { label: 'Fieldwork', value: data.pipeline.fieldwork },
                  { label: 'Review', value: data.pipeline.review },
                  { label: 'Completed', value: data.pipeline.completed },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="font-medium text-foreground">{item.value}</span>
                  </div>
                ))}
                <div className="pt-2 text-xs text-muted-foreground">
                  Total engagements: {data.pipeline.total}
                </div>
              </div>
            )}
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={CalendarClock} tone="warning" title="Due Soon" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="space-y-4 text-sm">
                {data.dueSoon.map((group) => (
                  <div key={group.days}>
                    <p className="text-xs font-semibold text-muted-foreground mb-2">
                      Next {group.days} days
                    </p>
                    {group.items.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No upcoming due dates</p>
                    ) : (
                      <div className="space-y-2">
                        {group.items.slice(0, 4).map((item) => (
                          <div key={item.id} className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-foreground">
                                {item.client_name}
                              </p>
                              <p className="text-xs text-muted-foreground">{item.name}</p>
                            </div>
                            <span className="text-xs text-muted-foreground">
                              {formatDisplayDate(item.end_date)}
                            </span>
                          </div>
                        ))}
                        {group.items.length > 4 && (
                          <p className="text-xs text-muted-foreground">
                            +{group.items.length - 4} more
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            </div>
          </Panel>
        </div>

        <div className={column}>
          <Panel className="shrink-0">
            <PanelHeader icon={AlertTriangle} tone="primary" title="Portfolio Risk Summary" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Open risks</span>
                  <span className="font-medium text-foreground">{data.riskSummary.open}</span>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                  <span className={cn('font-medium', data.riskSummary.high > 0 && 'text-destructive')}>
                    High: {data.riskSummary.high}
                  </span>
                  <span>Medium: {data.riskSummary.medium}</span>
                  <span>Low: {data.riskSummary.low}</span>
                </div>
                <div className="pt-2 text-xs text-muted-foreground">
                  Total risks: {data.riskSummary.total}
                </div>
              </div>
            )}
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={TrendingUp} tone="violet" title="High Risk Engagements" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : data.topHighRisk.length === 0 ? (
              <p className="text-sm text-muted-foreground">No high risk engagements yet.</p>
            ) : (
              <div className="space-y-3 text-sm">
                {data.topHighRisk.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-foreground">{item.client_name}</p>
                      <p className="text-xs text-muted-foreground">{item.name}</p>
                    </div>
                    <span className="text-xs font-semibold text-destructive">
                      {item.highCount} high
                    </span>
                  </div>
                ))}
              </div>
            )}
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={MessageSquare} tone="primary" title="Review Notes Summary" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                    <p className="text-xs text-muted-foreground">Open</p>
                    <p className="text-lg font-semibold text-foreground">{data.reviewNotes.open}</p>
                  </div>
                  <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                    <p className="text-xs text-muted-foreground">Responded</p>
                    <p className="text-lg font-semibold text-foreground">{data.reviewNotes.responded}</p>
                  </div>
                  <div className="rounded-[10px] border bg-muted/40 px-3 py-2">
                    <p className="text-xs text-muted-foreground">Cleared</p>
                    <p className="text-lg font-semibold text-foreground">{data.reviewNotes.cleared}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span>High: {data.reviewNotes.priorities.high}</span>
                  <span>Medium: {data.reviewNotes.priorities.medium}</span>
                  <span>Low: {data.reviewNotes.priorities.low}</span>
                </div>
              </div>
            )}
            </div>
          </Panel>

          <Panel className="shrink-0">
            <PanelHeader icon={FolderOpen} tone="warning" title="Evidence Vault" className="py-2.5" />
            <div className="px-5 py-3">
            {loading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <div className="grid grid-cols-2 gap-4 text-center">
                <div className="rounded-[10px] border bg-muted/40 px-3 py-3">
                  <p className="text-xs text-muted-foreground">Files</p>
                  <p className="text-xl font-semibold text-foreground">{data.evidence.totalFiles}</p>
                </div>
                <div className="rounded-[10px] border bg-muted/40 px-3 py-3">
                  <p className="text-xs text-muted-foreground">Total Size</p>
                  <p className="text-xl font-semibold text-foreground">
                    {formatFileSize(data.evidence.totalSize)}
                  </p>
                </div>
              </div>
            )}
            </div>
          </Panel>
        </div>

        <div className={column}>
          <RecentActivity events={data.recentActivity} loading={loading} />
        </div>
      </div>
    </div>
  );
}
