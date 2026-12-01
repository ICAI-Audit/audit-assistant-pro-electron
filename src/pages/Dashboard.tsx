import { useState } from 'react';
import { StatusBadge, getStatusVariant } from '@/components/ui/status-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useEngagement } from '@/contexts/EngagementContext';
import { PageHeader, VeraPage, segmentedList, segmentedTrigger } from '@/components/vera/layout';
import { EngagementDashboard } from '@/pages/dashboard/EngagementDashboard';
import { OverallDashboard } from '@/pages/dashboard/OverallDashboard';

export default function Dashboard() {
  const { currentEngagement } = useEngagement();
  const [view, setView] = useState<'engagement' | 'overall'>('engagement');
  const activeEngagement = view === 'engagement' ? currentEngagement : null;
  const showSkeleton = view === 'engagement' && !currentEngagement;

  return (
    <VeraPage>
      <Tabs
        value={view}
        onValueChange={(value) => setView(value as 'engagement' | 'overall')}
        className="shrink-0"
      >
        <PageHeader
          title={view === 'overall' ? 'Overall Dashboard' : 'Engagement Dashboard'}
          actions={
            showSkeleton ? (
              <Skeleton className="h-6 w-20" />
            ) : activeEngagement ? (
              <StatusBadge variant={getStatusVariant(activeEngagement.status)}>
                {activeEngagement.status.charAt(0).toUpperCase() + activeEngagement.status.slice(1)}
              </StatusBadge>
            ) : null
          }
        >
          <TabsList className={segmentedList}>
            <TabsTrigger value="engagement" className={segmentedTrigger}>Engagement</TabsTrigger>
            <TabsTrigger value="overall" className={segmentedTrigger}>Overall</TabsTrigger>
          </TabsList>
        </PageHeader>
      </Tabs>

      {view === 'engagement' ? (
        <EngagementDashboard engagementId={currentEngagement?.id} />
      ) : (
        <OverallDashboard />
      )}
    </VeraPage>
  );
}
