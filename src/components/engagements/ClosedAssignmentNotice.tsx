import { Lock } from 'lucide-react';
import { useEngagement } from '@/contexts/EngagementContext';
import { formatDisplayDate } from '@/utils/displayDate.js';

/** Shown on every screen while the open engagement is closed. The main process refuses the writes. */
export function ClosedAssignmentNotice() {
  const { currentEngagement } = useEngagement();
  const closedAt = currentEngagement?.closed_at;
  if (!closedAt) return null;
  return (
    <p role="status" className="flex items-center gap-2 border-b border-border bg-muted px-6 py-2 text-sm text-foreground">
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      This assignment was closed on {formatDisplayDate(closedAt)} and is read only. A Manager, Partner or Admin can reopen it from Assignments.
    </p>
  );
}
