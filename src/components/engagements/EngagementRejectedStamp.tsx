import { useEngagement } from '@/contexts/EngagementContext';
import { useAcceptanceDecision } from '@/hooks/useAcceptanceDecision';

/** The "Engagement Rejected" mark, drawn as an image so it can sit in a banner or a corner. */
export function EngagementRejectedImage({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 220 64"
      role="img"
      aria-label="Engagement rejected"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g transform="rotate(-4 110 32)" fill="none" stroke="#b91c1c">
        <rect x="6" y="6" width="208" height="52" rx="6" strokeWidth="3" />
        <rect x="11" y="11" width="198" height="42" rx="4" strokeWidth="1" />
      </g>
      <g transform="rotate(-4 110 32)" fill="#b91c1c" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" textAnchor="middle">
        <text x="110" y="29" fontSize="17" letterSpacing="2">ENGAGEMENT</text>
        <text x="110" y="47" fontSize="17" letterSpacing="4">REJECTED</text>
      </g>
    </svg>
  );
}

/**
 * Shown on every screen while the selected engagement's Acceptance / Continuation Checklist says Reject.
 * It is a banner, so it does not cover the screen's controls.
 */
export function EngagementRejectedStamp() {
  const { currentEngagement } = useEngagement();
  const decision = useAcceptanceDecision(currentEngagement?.id);
  if (decision !== 'reject') return null;

  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b border-danger-border bg-danger-tint px-6 py-1.5 text-sm text-danger"
    >
      <EngagementRejectedImage className="h-10 w-auto shrink-0" />
      <p className="min-w-0">
        <span className="font-semibold">{currentEngagement?.client_name || 'This engagement'}</span> was not accepted in the
        Acceptance / Continuation Checklist. Change the decision there to lift this mark.
      </p>
    </div>
  );
}
