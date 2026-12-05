import { isAllowed, type PermissionOverrides } from '@/lib/permissions';
import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

const db = getSQLiteClient();

type AppRole = 'partner' | 'manager' | 'senior' | 'staff' | 'viewer' | 'admin' | 'user' | 'pending';

/**
 * S-05: roles a signed-in user may give a new account (the main process enforces the same rule on
 * 'admin_create_user'): a manager creates manager, senior or staff; a partner may also create partners;
 * only an admin creates admins. Others create nobody. ('viewer' is not a server role.)
 */
export function creatableRolesFor(role: string | null | undefined, overrides: PermissionOverrides = {}): AppRole[] {
  if (!isAllowed(role, overrides, 'team_accounts')) return [];
  switch (role) {
    // Allowed by an Admin for this person: their own level or below.
    case 'senior':
      return ['senior', 'staff'];
    case 'staff':
      return ['staff'];
    case 'admin':
      return ['admin', 'partner', 'manager', 'senior', 'staff'];
    case 'partner':
      return ['partner', 'manager', 'senior', 'staff'];
    case 'manager':
      return ['manager', 'senior', 'staff'];
    default:
      return [];
  }
}

export const canCreateUsers = (role: string | null | undefined) => creatableRolesFor(role).length > 0;

interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  designation: string | null;
  role: AppRole;
}

/** Reads profiles with the designation; an older database without that column still loads (designation is then empty). */
async function fetchProfiles() {
  const withDesignation = await db.from('profiles').select('user_id, full_name, email, avatar_url, designation').execute();
  if (!withDesignation.error) return withDesignation;
  const legacy = await db.from('profiles').select('user_id, full_name, email, avatar_url').execute();
  return { ...legacy, data: (legacy.data || []).map((p: Record<string, unknown>) => ({ ...p, designation: null })) };
}

export function useTeamMembers(engagementId?: string) {
  const { user, role: currentUserRole } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  const canManageRoles = currentUserRole === 'partner' || currentUserRole === 'manager' || currentUserRole === 'admin';

  const fetchMembers = async () => {
    try {
      let targetUserIds: string[] | null = null;

      if (engagementId) {
        const { data: assignments, error: assignmentsError } = await db
          .from('engagement_assignments')
          .select('user_id')
          .eq('engagement_id', engagementId)
          .execute();

        if (assignmentsError) throw assignmentsError;

        targetUserIds = (assignments || []).map(a => a.user_id);

        if (targetUserIds.length === 0) {
          setMembers([]);
          setLoading(false);
          return;
        }
      }

      // Fetch all profiles and roles, filter in JavaScript if needed
      const [{ data: allProfiles, error: profilesError }, { data: allRoles, error: rolesError }] = await Promise.all([
        fetchProfiles(),
        db.from('user_roles').select('user_id, role').execute(),
      ]);
      
      // Filter by targetUserIds if specified
      const profiles = targetUserIds 
        ? (allProfiles || []).filter(p => targetUserIds.includes(p.user_id))
        : allProfiles;
      
      const roles = targetUserIds
        ? (allRoles || []).filter(r => targetUserIds.includes(r.user_id))
        : allRoles;

      if (rolesError) throw rolesError;
      if (profilesError) throw profilesError;

      // Combine profiles with roles
      const membersData: TeamMember[] = (profiles || []).map((profile) => {
        const userRole = roles?.find((r) => r.user_id === profile.user_id);
        return {
          ...profile,
          role: userRole?.role || 'pending',
        };
      });

      // Sort by role hierarchy
      const roleOrder: Record<AppRole, number> = {
        admin: 1,
        partner: 2,
        manager: 3,
        senior: 4,
        staff: 5,
        viewer: 6,
        user: 7,
        pending: 8,
      };

      membersData.sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);

      setMembers(membersData);
    } catch (error) {
      console.error('Error fetching team members:', error);
      toast.error('Failed to load team members');
    } finally {
      setLoading(false);
    }
  };

  const updateRole = async (userId: string, newRole: AppRole) => {
    if (!canManageRoles) {
      toast.error('You do not have permission to change roles');
      return false;
    }

    // Prevent changing own role
    if (userId === user?.id) {
      toast.error('You cannot change your own role');
      return false;
    }

    try {
      const { error } = await db.adminSetRole(userId, newRole);

      if (error) throw error;

      // Update local state
      setMembers((prev) =>
        prev.map((m) => (m.user_id === userId ? { ...m, role: newRole } : m))
      );

      toast.success('Role updated successfully');
      return true;
    } catch (error) {
      console.error('Error updating role:', error);
      toast.error((error as Error)?.message || 'Failed to update role');
      return false;
    }
  };

  useEffect(() => {
    fetchMembers();
  }, [engagementId]);

  return {
    members,
    loading,
    canManageRoles,
    updateRole,
    refetch: fetchMembers,
  };
}
