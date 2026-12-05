import { useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { creatableRolesFor, useTeamMembers } from '@/hooks/useTeamMembers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Plus, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { ENGAGEMENT_ROLES, defaultEngagementRole } from './engagementOptions';

const db = getSQLiteClient();

// Same default password as Settings > Add Team Member.
const DEFAULT_PASSWORD = 'Welcome@123';

// Roles a new member can be given here; also used as their role on this engagement.
const NEW_MEMBER_ROLES = ENGAGEMENT_ROLES.filter((r) => r.value !== 'reviewer');

export interface PendingTeamMember {
  user_id: string;
  full_name: string;
  role: string;
}

interface NewEngagementTeamPickerProps {
  value: PendingTeamMember[];
  onChange: (members: PendingTeamMember[]) => void;
}

/**
 * Team members chosen while creating an engagement. They are assigned once
 * the engagement exists (see Engagements.tsx). An Admin can also create a
 * new member here without leaving the form.
 */
export function NewEngagementTeamPicker({ value, onChange }: NewEngagementTeamPickerProps) {
  const { role: currentUserRole, permissionOverrides } = useAuth();
  const { members, loading, refetch } = useTeamMembers();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState('staff');
  const [showNewMember, setShowNewMember] = useState(false);
  const [newMember, setNewMember] = useState({ full_name: '', email: '', role: 'staff' });
  const [creating, setCreating] = useState(false);

  // S-05: admin, partner and manager may create accounts, each limited to the roles the main process allows.
  const newMemberRoles = NEW_MEMBER_ROLES.filter((r) => creatableRolesFor(currentUserRole, permissionOverrides).includes(r.value as any));
  const canCreateMember = newMemberRoles.length > 0;
  const chosenIds = value.map((m) => m.user_id);
  const available = members.filter((m) => !chosenIds.includes(m.user_id));

  // Choosing a person sets the role to the one they hold in the firm; the role can still be changed before adding.
  const handlePick = (userId: string) => {
    setSelectedUserId(userId);
    const picked = members.find((m) => m.user_id === userId);
    if (picked) setSelectedRole(defaultEngagementRole(picked.role));
  };

  const handleAdd = () => {
    const member = members.find((m) => m.user_id === selectedUserId);
    if (!member) return;
    onChange([...value, { user_id: member.user_id, full_name: member.full_name || member.email, role: selectedRole }]);
    setSelectedUserId('');
    setSelectedRole('staff');
  };

  const handleRemove = (userId: string) => {
    onChange(value.filter((m) => m.user_id !== userId));
  };

  const handleCreateMember = async () => {
    const fullName = newMember.full_name.trim();
    const email = newMember.email.toLowerCase().trim();
    if (!fullName || !email) {
      toast.error('Name and email are required');
      return;
    }
    setCreating(true);
    try {
      const { data, error } = await db.adminCreateUser(email, DEFAULT_PASSWORD, fullName, newMember.role);
      if (error) throw error;
      if (!data?.user_id) throw new Error('Failed to create team member');
      await refetch();
      onChange([...value, { user_id: data.user_id, full_name: fullName, role: newMember.role }]);
      toast.success(
        `Team member added!\nEmail: ${email}\nPassword: ${DEFAULT_PASSWORD}\n\nShare these credentials with the new member.`,
        { duration: 10000 }
      );
      setNewMember({ full_name: '', email: '', role: 'staff' });
      setShowNewMember(false);
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
      toast.error(message || 'Failed to add team member');
    } finally {
      setCreating(false);
    }
  };

  const roleLabel = (role: string) => ENGAGEMENT_ROLES.find((r) => r.value === role)?.label || role;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Team Members</Label>
        {canCreateMember && !showNewMember && (
          <Button type="button" variant="link" className="h-auto p-0 text-xs gap-1" onClick={() => setShowNewMember(true)}>
            <UserPlus className="h-3.5 w-3.5" />
            New member
          </Button>
        )}
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((m) => (
            <Badge key={m.user_id} variant="secondary" className="gap-1 pr-1">
              {m.full_name} · {roleLabel(m.role)}
              <button
                type="button"
                className="rounded-sm p-0.5 hover:bg-muted"
                onClick={() => handleRemove(m.user_id)}
                aria-label={`Remove ${m.full_name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <Select value={selectedUserId} onValueChange={handlePick} disabled={loading}>
          <SelectTrigger className="flex-1">
            <SelectValue placeholder={loading ? 'Loading…' : 'Select team member'} />
          </SelectTrigger>
          <SelectContent>
            {available.length === 0 ? (
              <div className="py-2 px-3 text-sm text-muted-foreground">No more members to add</div>
            ) : (
              available.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {m.full_name || m.email}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        <Select value={selectedRole} onValueChange={setSelectedRole}>
          <SelectTrigger className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ENGAGEMENT_ROLES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" size="icon" variant="outline" onClick={handleAdd} disabled={!selectedUserId} aria-label="Add team member">
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {showNewMember && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-xs text-muted-foreground">
            Creates a login for the new member (password {DEFAULT_PASSWORD}) and adds them to this engagement.
          </p>
          <Input
            placeholder="Full name"
            value={newMember.full_name}
            onChange={(e) => setNewMember((f) => ({ ...f, full_name: e.target.value }))}
          />
          <Input
            type="email"
            placeholder="Email"
            value={newMember.email}
            onChange={(e) => setNewMember((f) => ({ ...f, email: e.target.value }))}
          />
          <div className="flex gap-2">
            <Select value={newMember.role} onValueChange={(role) => setNewMember((f) => ({ ...f, role }))}>
              <SelectTrigger className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {newMemberRoles.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" onClick={() => setShowNewMember(false)} disabled={creating}>
              Cancel
            </Button>
            <Button type="button" onClick={handleCreateMember} disabled={creating}>
              {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
