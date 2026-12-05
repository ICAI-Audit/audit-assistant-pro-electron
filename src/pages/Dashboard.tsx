import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import AdminDashboard from '@/pages/AdminDashboard';
import './admin-compact.css';
import { StatusBadge, getStatusVariant } from '@/components/ui/status-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useEngagement } from '@/contexts/EngagementContext';
import { PageHeader, VeraPage, segmentedList, segmentedTrigger } from '@/components/vera/layout';
import { EngagementDashboard } from '@/pages/dashboard/EngagementDashboard';
import { OverallDashboard } from '@/pages/dashboard/OverallDashboard';

export default function Dashboard() {
  const { currentEngagement } = useEngagement();
  const { role } = useAuth();
  const isAdmin = role === 'admin';
  const [params] = useSearchParams();
  type View = 'engagement' | 'overall' | 'admin';
  const [chosen, setView] = useState<View>(params.get('view') === 'admin' ? 'admin' : 'engagement');
  // The Admin tab exists for the admin role only; anyone else always lands on a normal view.
  const view: View = chosen === 'admin' && !isAdmin ? 'engagement' : chosen;
  const activeEngagement = view === 'engagement' ? currentEngagement : null;
  const showSkeleton = view === 'engagement' && !currentEngagement;

  // The former "Firm & Settings" address; Settings shows each role only what it may see.
  if (params.get('view') === 'admin' && params.get('section') === 'settings') {
    return <Navigate to="/settings?section=firm-profile" replace />;
  }

  return (
    <VeraPage>
      <Tabs
        value={view}
        onValueChange={(value) => setView(value as View)}
        className="shrink-0"
      >
        <PageHeader
          title={view === 'admin' ? 'Admin Dashboard' : view === 'overall' ? 'Overall Dashboard' : 'Engagement Dashboard'}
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
            {isAdmin && <TabsTrigger value="admin" className={segmentedTrigger}>Admin</TabsTrigger>}
          </TabsList>
        </PageHeader>
      </Tabs>

      {view === 'engagement' ? (
        <EngagementDashboard engagementId={currentEngagement?.id} />
      ) : view === 'admin' ? (
        <div className="admin-compact min-h-0 flex-1 overflow-y-auto pr-1">
          <AdminDashboard embedded />
        </div>
      ) : (
        <OverallDashboard />
      )}
    </VeraPage>
  );
}
