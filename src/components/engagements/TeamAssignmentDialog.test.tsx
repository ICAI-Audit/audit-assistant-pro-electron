import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TeamAssignmentDialog } from './TeamAssignmentDialog';

// A dialog renders through a portal, which static markup leaves out: show its content in place.
vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Dialog: Pass, DialogContent: Pass, DialogDescription: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogTrigger: () => null };
});

vi.mock('@/hooks/useTeamMembers', () => ({
  useTeamMembers: () => ({
    loading: false,
    members: [
      { user_id: 'u1', full_name: 'Synthetic One', email: 'one@example.invalid', designation: 'Audit Executive', role: 'senior' },
      { user_id: 'u2', full_name: 'Synthetic Two', email: 'two@example.invalid', designation: null, role: 'staff' },
    ],
  }),
}));

vi.mock('@/hooks/useEngagementAssignments', () => ({
  useEngagementAssignments: () => ({
    loading: false,
    canManageAssignments: false,
    assignments: [
      { id: 'a1', user_id: 'u1', role: 'manager', user: { full_name: 'Synthetic One', email: 'one@example.invalid' } },
      { id: 'a2', user_id: 'u2', role: 'staff', user: { full_name: 'Synthetic Two', email: 'two@example.invalid' } },
    ],
  }),
}));

describe('team assignment dialog', () => {
  it('shows each assigned person with their designation, if set, and their engagement role', () => {
    const html = renderToStaticMarkup(<TeamAssignmentDialog engagementId="e1" engagementName="Synthetic engagement" open />);
    expect(html).toContain('>Audit Executive · one@example.invalid<');
    expect(html).toContain('>two@example.invalid<');
    expect(html).toContain('>manager<');
  });
});
