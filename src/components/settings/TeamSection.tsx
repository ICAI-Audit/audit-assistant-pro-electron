import { useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { pickPrimaryRole } from '@/contexts/primaryRole';
import { creatableRolesFor } from '@/hooks/useTeamMembers';
import { isAllowed } from '@/lib/permissions';
import { PermissionsDialog } from './PermissionsDialog';
import { useDesignations } from '@/hooks/useDesignations';
import { DesignationSelect } from '@/components/admin/DesignationSelect';
import { BulkTeamImportDialog } from '@/components/admin/BulkTeamImportDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { KeyRound, Loader2, Mail, MessageCircle, Plus, Trash2, UserCheck, UserX, Users } from 'lucide-react';
import { toast } from 'sonner';

const db = getSQLiteClient();

/** The roles the main process accepts. 'viewer' and 'user' lock an account out, so they are never offered. */
const SUPPORTED_ROLES: string[] = creatableRolesFor('admin');
const DEFAULT_PASSWORD = 'Welcome@123';
const EMPTY_FORM = { full_name: '', email: '', phone: '', role: 'staff', designation: '' };

interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  designation: string | null;
  is_active: boolean;
  /** null: the account has no role row. */
  role: string | null;
}

/** People > Team and access. An Admin manages everything; a person an Admin has allowed can only add accounts. */
export function TeamSection() {
  const { user, role: myRole, permissionOverrides } = useAuth();
  const isAdmin = myRole === 'admin';
  // Roles this person may give a new account; an Admin may give any.
  const grantable: string[] = creatableRolesFor(myRole, permissionOverrides);
  const canSetDesignation = isAllowed(myRole, permissionOverrides, 'designations');
  const [permissionsFor, setPermissionsFor] = useState<TeamMember | null>(null);
  const { designations } = useDesignations();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [teamForm, setTeamForm] = useState(EMPTY_FORM);
  const [savingTeam, setSavingTeam] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingMember, setDeletingMember] = useState<TeamMember | null>(null);

  const fetchMembers = async () => {
    try {
      const { data: profiles, error: profilesError } = await db
        .from('profiles')
        .select('user_id, full_name, email, phone, designation, is_active')
        .execute();
      if (profilesError) throw profilesError;
      const { data: roles, error: rolesError } = await db.from('user_roles').select('user_id, role').execute();
      if (rolesError) throw rolesError;
      setMembers((profiles || []).map((p: any) => ({
        ...p,
        full_name: p.full_name || p.email,
        is_active: Boolean(p.is_active ?? 1),
        role: pickPrimaryRole((roles || []).filter((r: any) => r.user_id === p.user_id).map((r: any) => r.role)),
      })));
    } catch (error) {
      console.error('Error fetching members:', error);
      toast.error('Failed to load team members');
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    fetchMembers();
  }, []);

  const handleSetDesignation = async (member: TeamMember, designation: string | null) => {
    const { error } = await db.from('profiles').update({ designation }).eq('user_id', member.user_id).execute();
    if (error) {
      toast.error(error.message || 'Could not update the designation');
      return;
    }
    setMembers((prev) => prev.map((m) => (m.user_id === member.user_id ? { ...m, designation } : m)));
    toast.success('Designation updated');
  };

  const handleRoleChange = async (member: TeamMember, newRole: string) => {
    // One main-process action gives the account exactly one role, including an account still awaiting one.
    const { error } = await db.adminSetRole(member.user_id, newRole);
    if (error) {
      toast.error(error.message || 'Failed to update role');
      return;
    }
    toast.success('Role updated');
    fetchMembers();
  };

  const handleToggleActive = async (member: TeamMember) => {
    setBusyId(member.user_id);
    const { error } = await db.adminSetUserActive(member.user_id, !member.is_active);
    setBusyId(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${member.full_name} has been ${member.is_active ? 'deactivated' : 'activated'}`);
    fetchMembers();
  };

  const handleDelete = async () => {
    if (!deletingMember) return;
    const { error } = await db.adminDeleteUser(deletingMember.user_id);
    if (error) toast.error(error.message, { duration: 10000 });
    else toast.success(`User "${deletingMember.full_name}" has been removed`);
    setDeletingMember(null);
    fetchMembers();
  };

  const handleSaveTeamMember = async () => {
    if (!teamForm.full_name.trim() || !teamForm.email.trim()) {
      toast.error('Name and email are required');
      return;
    }
    setSavingTeam(true);
    try {
      // The main process creates the account with the chosen role; the Admin stays signed in.
      const { error } = await db.adminCreateUser(
        teamForm.email.toLowerCase().trim(),
        DEFAULT_PASSWORD,
        teamForm.full_name.trim(),
        teamForm.role,
        teamForm.phone.trim(),
        teamForm.designation
      );
      if (error) throw error;
      toast.success(
        `Account created.\nEmail: ${teamForm.email}\nTemporary password: ${DEFAULT_PASSWORD}\n\nHand these over to the new member. Nothing is emailed.`,
        { duration: 10000 }
      );
      setTeamDialogOpen(false);
      setTeamForm(EMPTY_FORM);
      fetchMembers();
    } catch (error: any) {
      console.error('Error adding team member:', error);
      toast.error(error.message || 'Failed to add team member');
    } finally {
      setSavingTeam(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle>Team and access</CardTitle>
          <CardDescription>Accounts, roles and sign-in access. A deactivated account cannot sign in.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
        {grantable.length > 0 && <BulkTeamImportDialog temporaryPassword={DEFAULT_PASSWORD} onSuccess={fetchMembers} />}
        <Dialog open={teamDialogOpen} onOpenChange={setTeamDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => setTeamForm(EMPTY_FORM)}>
              <Plus className="h-4 w-4 mr-2" />
              Add Member
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Team Member</DialogTitle>
              <DialogDescription>
                Creates the account with the temporary password "{DEFAULT_PASSWORD}". Hand it over to the member yourself; nothing is emailed.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="member-name">Full Name *</Label>
                <Input id="member-name" value={teamForm.full_name} placeholder="John Doe"
                  onChange={(e) => setTeamForm((f) => ({ ...f, full_name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="member-email">Email *</Label>
                <Input id="member-email" type="email" value={teamForm.email} placeholder="john@example.com"
                  onChange={(e) => setTeamForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="member-phone">Phone Number</Label>
                <Input id="member-phone" value={teamForm.phone} placeholder="+91 98765 43210"
                  onChange={(e) => setTeamForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Designation</Label>
                <DesignationSelect value={teamForm.designation} onChange={(designation) => setTeamForm((f) => ({ ...f, designation }))} />
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Select value={teamForm.role} onValueChange={(value) => setTeamForm((f) => ({ ...f, role: value }))}>
                  <SelectTrigger aria-label="Role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {grantable.map((role) => (
                      <SelectItem key={role} value={role} className="capitalize">{role}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTeamDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveTeamMember} disabled={savingTeam}>
                {savingTeam && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Create Account
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Designation</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingMembers ? (
                [1, 2, 3].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={7}><Skeleton className="h-4 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : members.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8">
                    <Users className="mx-auto h-10 w-10 text-muted-foreground/50" />
                    <p className="text-muted-foreground">No team members yet</p>
                  </TableCell>
                </TableRow>
              ) : (
                members.map((member) => {
                  const cleanPhone = member.phone?.replace(/[\s\-()]/g, '').replace(/^\+/, '');
                  const isSelf = member.user_id === user?.id;
                  const supported = member.role !== null && SUPPORTED_ROLES.includes(member.role);
                  return (
                    <TableRow key={member.user_id} className={member.is_active ? '' : 'opacity-60'}>
                      <TableCell className="font-medium">
                        {member.full_name}
                        {isSelf && <Badge variant="outline" className="ml-2 text-xs">You</Badge>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <div className="flex items-center gap-2">
                          <span>{member.email}</span>
                          <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                            <a href={`mailto:${member.email}`} title="Send Email"><Mail className="h-4 w-4 text-blue-500" /></a>
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <div className="flex items-center gap-2">
                          <span>{member.phone || '—'}</span>
                          {cleanPhone && (
                            <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                              <a href={`https://wa.me/${cleanPhone}`} target="_blank" rel="noopener noreferrer" title="Open WhatsApp">
                                <MessageCircle className="h-4 w-4 text-green-500" />
                              </a>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Select disabled={!canSetDesignation} value={member.designation || 'none'} onValueChange={(value) => handleSetDesignation(member, value === 'none' ? null : value)}>
                          <SelectTrigger className="h-8 w-40" aria-label={`Designation of ${member.full_name}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Not set</SelectItem>
                            {designations
                              .filter((d) => d.is_active === 1 || d.name === member.designation)
                              .map((d) => <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {isSelf || !isAdmin ? (
                          <Badge variant="outline" className="capitalize">{member.role || 'Awaiting role'}</Badge>
                        ) : (
                          <div className="space-y-1">
                            <Select value={supported ? member.role! : ''} onValueChange={(value) => handleRoleChange(member, value)}>
                              <SelectTrigger className="h-8 w-32 capitalize" aria-label={`Role of ${member.full_name}`}>
                                <SelectValue placeholder="Choose a role" />
                              </SelectTrigger>
                              <SelectContent>
                                {SUPPORTED_ROLES.map((role) => (
                                  <SelectItem key={role} value={role} className="capitalize">{role}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {!supported && (
                              <p className="text-xs text-destructive">
                                {member.role ? `Role "${member.role}" is not supported` : 'Awaiting role'}: this account cannot use the application.
                              </p>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={member.is_active ? 'outline' : 'destructive'}>{member.is_active ? 'Active' : 'Deactivated'}</Badge>
                      </TableCell>
                      <TableCell>
                        {isSelf || !isAdmin ? (
                          <span className="text-xs text-muted-foreground">{isSelf ? 'Cannot edit' : 'Admin only'}</span>
                        ) : (
                          <div className="flex items-center gap-1">
                            {member.role !== 'admin' && (
                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setPermissionsFor(member)}
                                title="Permissions" aria-label={`Permissions of ${member.full_name}`}>
                                <KeyRound className="h-4 w-4" />
                              </Button>
                            )}
                            <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busyId === member.user_id}
                              onClick={() => handleToggleActive(member)}
                              title={member.is_active ? 'Deactivate user' : 'Activate user'}>
                              {busyId === member.user_id ? <Loader2 className="h-4 w-4 animate-spin" />
                                : member.is_active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setDeletingMember(member)} title="Delete user">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <PermissionsDialog member={permissionsFor} onClose={() => setPermissionsFor(null)} />

      <AlertDialog open={!!deletingMember} onOpenChange={(open) => !open && setDeletingMember(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete User</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deletingMember?.full_name}</strong> ({deletingMember?.email})? An account that has to be kept for the
              audit records is not deleted; deactivate it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete User
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
