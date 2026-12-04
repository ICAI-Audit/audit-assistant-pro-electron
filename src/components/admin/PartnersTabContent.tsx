import { useState, useEffect, useMemo } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';

const db = getSQLiteClient();
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  UserCheck,
  Plus,
  Pencil,
  Link2,
  Link2Off,
  Loader2,
  ChevronDown,
  ChevronRight,
  Mail,
  MessageCircle,
  Send
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDisplayDate } from '@/utils/displayDate.js';

interface PartnerUser {
  user_id: string;
  full_name: string;
  email: string;
  is_active: boolean;
}

interface PartnerRecord {
  id: string;
  user_id: string | null;
  name: string;
  membership_number: string;
  date_of_joining: string;
  date_of_exit: string | null;
  pan: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
}

interface LinkedPartner extends PartnerUser {
  complianceRecord: PartnerRecord | null;
  matchType: 'user_id' | 'email' | 'none';
}

interface ComplianceForm {
  full_name: string;
  membership_number: string;
  date_of_joining: string;
  date_of_exit: string;
  pan: string;
  phone: string;
}

export function PartnersTabContent() {
  const { user, profile } = useAuth();

  // Data states
  const [partnerUsers, setPartnerUsers] = useState<PartnerUser[]>([]);
  const [partnerRecords, setPartnerRecords] = useState<PartnerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  // The partner list folds away to one line; the choice is remembered on this computer.
  const [listOpen, setListOpen] = useState(() => { try { return localStorage.getItem('vera-admin-partners-open') !== 'false'; } catch { return true; } });
  const toggleList = () => setListOpen((open) => { try { localStorage.setItem('vera-admin-partners-open', String(!open)); } catch { /* not remembered */ } return !open; });

  // Dialog states
  const [complianceDialogOpen, setComplianceDialogOpen] = useState(false);
  const [addPartnerDialogOpen, setAddPartnerDialogOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<LinkedPartner | null>(null);
  const [complianceForm, setComplianceForm] = useState<ComplianceForm>({
    full_name: '',
    membership_number: '',
    date_of_joining: '',
    date_of_exit: '',
    pan: '',
    phone: '',
  });
  const [partnerForm, setPartnerForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    membership_number: '',
    date_of_joining: '',
    date_of_exit: '',
  });
  const [showExited, setShowExited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);

  // Unlinked records section
  const [unlinkedOpen, setUnlinkedOpen] = useState(false);
  const [inviting, setInviting] = useState<string | null>(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch partner users (profiles + user_roles where role='partner')
      const { data: rolesData, error: rolesError } = await db
        .from('user_roles')
        .select('user_id')
        .eq('role', 'partner')
        .execute();

      if (rolesError) throw rolesError;

      const partnerUserIds = rolesData?.map(r => r.user_id) || [];

      if (partnerUserIds.length > 0) {
        // Fetch all profiles and filter in JavaScript (SQLite client doesn't support .in())
        const { data: allProfilesData, error: profilesError } = await db
          .from('profiles')
          .select('user_id, full_name, email, is_active')
          .execute();

        if (profilesError) throw profilesError;

        // Filter to only the profiles we need
        const profilesData = (allProfilesData || []).filter(p => partnerUserIds.includes(p.user_id));
        setPartnerUsers(profilesData || []);
      } else {
        setPartnerUsers([]);
      }

      // Fetch partner records
      const { data: partnersData, error: partnersError } = await db
        .from('partners')
        .select('*')
        .order('name', { ascending: true })
        .execute();

      if (partnersError) throw partnersError;
      setPartnerRecords(partnersData || []);
    } catch (error) {
      console.error('Error fetching partner data:', error);
      toast.error('Failed to load partner data');
    } finally {
      setLoading(false);
    }
  };

  // Compute linked partners (primary list based on partner users)
  const linkedPartners = useMemo<LinkedPartner[]>(() => {
    return partnerUsers.map(pu => {
      // First try to match by user_id
      let record = partnerRecords.find(pr => pr.user_id === pu.user_id);
      if (record) {
        return { ...pu, complianceRecord: record, matchType: 'user_id' as const };
      }

      // Then try by email match
      record = partnerRecords.find(pr =>
        pr.user_id === null &&
        pr.email?.toLowerCase() === pu.email.toLowerCase()
      );
      if (record) {
        return { ...pu, complianceRecord: record, matchType: 'email' as const };
      }

      return { ...pu, complianceRecord: null, matchType: 'none' as const };
    });
  }, [partnerUsers, partnerRecords]);

  // Compute truly unlinked records (no matching user)
  const unlinkedRecords = useMemo(() => {
    const linkedRecordIds = new Set(
      linkedPartners
        .filter(lp => lp.complianceRecord)
        .map(lp => lp.complianceRecord!.id)
    );
    return partnerRecords.filter(pr => !linkedRecordIds.has(pr.id));
  }, [linkedPartners, partnerRecords]);

  // A partner whose date of exit has arrived has left the firm: hidden unless "Show exited partners" is on.
  const todayIso = new Date().toISOString().slice(0, 10);
  const hasExited = (p: LinkedPartner) => Boolean(p.complianceRecord?.date_of_exit) && (p.complianceRecord!.date_of_exit as string) <= todayIso;
  const exitedCount = linkedPartners.filter(hasExited).length;
  const currentPartners = linkedPartners.filter((p) => !hasExited(p));
  const visiblePartners = showExited ? linkedPartners : currentPartners;

  const handleOpenComplianceDialog = (partner: LinkedPartner) => {
    setSelectedPartner(partner);
    if (partner.complianceRecord) {
      setComplianceForm({
        full_name: partner.full_name || partner.complianceRecord.name || '',
        membership_number: partner.complianceRecord.membership_number || '',
        date_of_joining: partner.complianceRecord.date_of_joining || '',
        date_of_exit: partner.complianceRecord.date_of_exit || '',
        pan: partner.complianceRecord.pan || '',
        phone: partner.complianceRecord.phone || '',
      });
    } else {
      setComplianceForm({
        full_name: partner.full_name || '',
        membership_number: '',
        date_of_joining: '',
        date_of_exit: '',
        pan: '',
        phone: '',
      });
    }
    setComplianceDialogOpen(true);
  };

  const handleSaveCompliance = async () => {
    if (!selectedPartner) return;

    const newName = complianceForm.full_name.trim().replace(/s+/g, ' ');
    if (!newName) {
      toast.error('Partner name is required');
      return;
    }
    if (!complianceForm.membership_number.trim()) {
      toast.error('Membership number is required');
      return;
    }
    if (!complianceForm.date_of_joining) {
      toast.error('Date of joining is required');
      return;
    }

    setSaving(true);
    try {
      const complianceData = {
        name: newName,
        membership_number: complianceForm.membership_number.trim(),
        date_of_joining: complianceForm.date_of_joining,
        date_of_exit: complianceForm.date_of_exit || null,
        pan: complianceForm.pan?.trim() || null,
        phone: complianceForm.phone?.trim() || null,
      };

      // The name shown in the list comes from the user's profile, so a changed name is saved there too.
      if (newName !== selectedPartner.full_name) {
        const { error: nameError } = await db
          .from('profiles')
          .update({ full_name: newName })
          .eq('user_id', selectedPartner.user_id)
          .execute();
        if (nameError) throw nameError;
      }

      if (selectedPartner.complianceRecord) {
        // Update existing record
        const { error } = await db
          .from('partners')
          .update(complianceData)
          .eq('id', selectedPartner.complianceRecord.id)
          .execute();

        if (error) throw error;
        toast.success('Compliance details updated');
      } else {
        // Create new record linked to user
        const { error } = await db
          .from('partners')
          .insert({
            ...complianceData,
            user_id: selectedPartner.user_id,
            email: selectedPartner.email,
            created_by: user?.id,
          })
          .execute();

        if (error) throw error;
        toast.success('Compliance record created');
      }

      setComplianceDialogOpen(false);
      setSelectedPartner(null);
      fetchData();
    } catch (error: any) {
      toast.error(error.message || 'Failed to save compliance details');
    } finally {
      setSaving(false);
    }
  };

  const handleLinkRecord = async (partner: LinkedPartner) => {
    if (!partner.complianceRecord || partner.matchType !== 'email') return;

    setLinking(partner.complianceRecord.id);
    try {
      const { error } = await db
        .from('partners')
        .update({ user_id: partner.user_id })
        .eq('id', partner.complianceRecord.id)
        .execute();

      if (error) throw error;
      toast.success('Record linked to user');
      fetchData();
    } catch (error: any) {
      toast.error(error.message || 'Failed to link record');
    } finally {
      setLinking(null);
    }
  };

  const handleUnlinkRecord = async (recordId: string) => {
    if (!confirm('Are you sure you want to unlink this compliance record from the user?')) return;

    setLinking(recordId);
    try {
      const { error } = await db
        .from('partners')
        .update({ user_id: null })
        .eq('id', recordId)
        .execute();

      if (error) throw error;
      toast.success('Record unlinked');
      fetchData();
    } catch (error: any) {
      toast.error(error.message || 'Failed to unlink record');
    } finally {
      setLinking(null);
    }
  };

  const handleInvitePartner = async (record: PartnerRecord) => {
    if (!record.email) {
      toast.error('No email address for this partner');
      return;
    }

    setInviting(record.id);
    try {
      // Edge functions not available in SQLite
      toast.warning('Email invitation feature not yet implemented in SQLite.');
      const error = new Error('Email invitations require edge functions');
      // const { error } = await db.functions.invoke('send-invite', {
      //   body: {
      //     email: record.email,
      //     role: 'partner',
      //     full_name: record.name,
      //     phone: record.phone || undefined,
      //     inviterName: profile?.full_name || 'Admin',
      //     appUrl: window.location.origin,
      //   },
      // });

      if (error) throw error;
      toast.success(`Invitation sent to ${record.email}`);
    } catch (error: any) {
      toast.error(error.message || 'Failed to send invitation');
    } finally {
      setInviting(null);
    }
  };

  const handleAddPartner = async () => {
    if (!partnerForm.full_name.trim() || !partnerForm.email.trim()) {
      toast.error('Name and email are required');
      return;
    }

    if (partnerForm.date_of_exit && partnerForm.date_of_joining && partnerForm.date_of_exit < partnerForm.date_of_joining) {
      toast.error('Date of exit cannot be before the date of joining');
      return;
    }

    setSaving(true);
    try {
      // Check if user already exists
      const { data: existingUser } = await db
        .from('profiles')
        .select('*')
        .eq('email', partnerForm.email.toLowerCase().trim())
        .maybeSingle()
        .execute();

      let userId: string;
      let tempPassword: string | null = null;

      if (existingUser) {
        userId = existingUser.user_id;
        // One role per account: the screens read a single role, so a second
        // row (e.g. admin + partner) left the user with no role at all.
        const { data: existingRoles, error: rolesError } = await db
          .from('user_roles')
          .select('role')
          .eq('user_id', userId)
          .execute();
        if (rolesError) throw rolesError;
        const roles = (existingRoles || []).map((r: { role: string }) => r.role);

        if (roles.includes('admin')) {
          toast.info('This user is an Admin, who already has every partner right; role left as Admin.');
        } else if (roles.includes('partner')) {
          toast.info('This user is already a partner.');
        } else if (roles.length > 0) {
          const { error: updateError } = await db
            .from('user_roles')
            .update({ role: 'partner' })
            .eq('user_id', userId)
            .execute();
          if (updateError) throw updateError;
          toast.info('Existing user changed to Partner.');
        } else {
          const { error: insertError } = await db
            .from('user_roles')
            .insert({ user_id: userId, role: 'partner' })
            .execute();
          if (insertError) throw insertError;
        }
      } else {
        // Create the account with the partner role; the Admin stays logged in.
        tempPassword = Math.random().toString(36).slice(-12);
        const { data: created, error: createError } = await db.adminCreateUser(
          partnerForm.email.toLowerCase().trim(),
          tempPassword,
          partnerForm.full_name.trim(),
          'partner',
          partnerForm.phone.trim()
        );

        if (createError) throw createError;
        if (!created?.user_id) throw new Error('Failed to create user');

        userId = created.user_id;
      }

      // Add compliance record if provided
      if (partnerForm.membership_number || partnerForm.date_of_joining || partnerForm.date_of_exit) {
        const { error: complianceError } = await db
          .from('partners')
          .insert({
            user_id: userId,
            name: partnerForm.full_name.trim(),
            email: partnerForm.email.toLowerCase().trim(),
            phone: partnerForm.phone.trim() || null,
            membership_number: partnerForm.membership_number.trim() || null,
            date_of_joining: partnerForm.date_of_joining || null,
            date_of_exit: partnerForm.date_of_exit || null,
            created_by: user?.id,
          })
          .execute();

        if (complianceError) {
          console.warn('Failed to create compliance record:', complianceError);
        }
      }

      if (tempPassword) {
        toast.success(
          `Partner added successfully!\nEmail: ${partnerForm.email.toLowerCase().trim()}\nPassword: ${tempPassword}\n\nShare these credentials with the partner.`,
          { duration: 15000 }
        );
      } else {
        toast.success('Partner added successfully');
      }
      setAddPartnerDialogOpen(false);
      setPartnerForm({
        full_name: '',
        email: '',
        phone: '',
        membership_number: '',
        date_of_joining: '',
        date_of_exit: '',
      });
      fetchData();
    } catch (error: any) {
      toast.error(error.message || 'Failed to add partner');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <button type="button" onClick={toggleList} aria-expanded={listOpen} aria-controls="admin-partners-list"
          className="flex min-w-0 flex-1 items-start gap-2 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <ChevronDown aria-hidden="true" className={`mt-1 h-4 w-4 flex-none text-muted-foreground transition-transform ${listOpen ? '' : '-rotate-90'}`} />
          <span className="min-w-0">
            <CardTitle>Partner Users & Compliance</CardTitle>
            <CardDescription>
              {listOpen
                ? 'Manage partner compliance details (ICAI membership, DOJ, etc.) for users with the partner role'
                : `${currentPartners.length} partner${currentPartners.length === 1 ? '' : 's'}${currentPartners.length ? ': ' + currentPartners.map((p) => p.full_name).join(', ') : ''}`}
            </CardDescription>
          </span>
        </button>
        <Dialog open={addPartnerDialogOpen} onOpenChange={setAddPartnerDialogOpen}>
          <Button onClick={() => {
            setPartnerForm({
              full_name: '',
              email: '',
              phone: '',
              membership_number: '',
              date_of_joining: '',
              date_of_exit: '',
            });
            setAddPartnerDialogOpen(true);
          }}>
            <Plus className="h-4 w-4 mr-2" />
            Add Partner
          </Button>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Partner</DialogTitle>
              <DialogDescription>Create a new partner user account with compliance details</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Full Name *</Label>
                <Input
                  value={partnerForm.full_name}
                  onChange={(e) => setPartnerForm(f => ({ ...f, full_name: e.target.value }))}
                  placeholder="CA John Doe"
                />
              </div>
              <div className="space-y-2">
                <Label>Email *</Label>
                <Input
                  type="email"
                  value={partnerForm.email}
                  onChange={(e) => setPartnerForm(f => ({ ...f, email: e.target.value }))}
                  placeholder="john@example.com"
                />
              </div>
              <div className="space-y-2">
                <Label>Phone Number</Label>
                <Input
                  value={partnerForm.phone}
                  onChange={(e) => setPartnerForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="+91 98765 43210"
                />
              </div>
              <div className="space-y-2">
                <Label>ICAI Membership Number</Label>
                <Input
                  value={partnerForm.membership_number}
                  onChange={(e) => setPartnerForm(f => ({ ...f, membership_number: e.target.value }))}
                  placeholder="123456"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Date of Joining</Label>
                  <Input
                    type="date"
                    value={partnerForm.date_of_joining}
                    onChange={(e) => setPartnerForm(f => ({ ...f, date_of_joining: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Date of Exit</Label>
                  <Input
                    type="date"
                    value={partnerForm.date_of_exit}
                    onChange={(e) => setPartnerForm(f => ({ ...f, date_of_exit: e.target.value }))}
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddPartnerDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleAddPartner} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Add Partner
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent id="admin-partners-list" className={listOpen ? 'space-y-6' : 'hidden'}>
        {exitedCount > 0 && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setShowExited((v) => !v)} aria-pressed={showExited}>
              {showExited ? 'Hide exited partners' : `Show exited partners (${exitedCount})`}
            </Button>
          </div>
        )}
        {/* Primary list: Partner Users */}
        <Table className="text-sm [&_td]:!text-sm [&_td_*]:!text-sm [&_th]:!text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Membership No</TableHead>
              <TableHead>Date of Joining</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              [1, 2, 3].map(i => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-16" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-24" /></TableCell>
                </TableRow>
              ))
            ) : visiblePartners.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8">
                  <div className="flex flex-col items-center gap-3">
                    <UserCheck className="h-10 w-10 text-muted-foreground/50" />
                    <p className="text-muted-foreground">No users with partner role found</p>
                    <p className="text-sm text-muted-foreground">
                      Assign the "partner" role to team members in the Roles tab
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              visiblePartners.map(partner => {
                const cr = partner.complianceRecord;
                const cleanPhone = cr?.phone?.replace(/[\s\-\(\)]/g, '').replace(/^\+/, '');

                return (
                  <TableRow key={partner.user_id}>
                    <TableCell className="font-medium">{partner.full_name}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">{partner.email}</span>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                          <a href={`mailto:${partner.email}`} title="Send Email">
                            <Mail className="h-4 w-4 text-blue-500" />
                          </a>
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={partner.is_active && !hasExited(partner) ? 'default' : 'secondary'}>
                        {hasExited(partner) ? 'Exited' : partner.is_active ? 'Active' : 'Deactivated'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {cr?.membership_number || (
                        <span className="text-muted-foreground text-sm">Not set</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {cr?.date_of_joining
                        ? formatDisplayDate(cr.date_of_joining)
                        : <span className="text-muted-foreground text-sm">Not set</span>
                      }
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">{cr?.phone || '—'}</span>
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
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => handleOpenComplianceDialog(partner)}
                          title={cr ? 'Edit compliance' : 'Add compliance record'}
                        >
                          {cr ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                        </Button>

                        {/* Show link button if email match found but not linked */}
                        {partner.matchType === 'email' && cr && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-blue-600"
                            onClick={() => handleLinkRecord(partner)}
                            disabled={linking === cr.id}
                            title="Link this compliance record to user"
                          >
                            {linking === cr.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Link2 className="h-4 w-4" />
                            )}
                          </Button>
                        )}

                        {/* Show unlink button if linked by user_id */}
                        {partner.matchType === 'user_id' && cr && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-amber-600"
                            onClick={() => handleUnlinkRecord(cr.id)}
                            disabled={linking === cr.id}
                            title="Unlink compliance record"
                          >
                            {linking === cr.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Link2Off className="h-4 w-4" />
                            )}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        {/* Unlinked records section */}
        {unlinkedRecords.length > 0 && (
          <Collapsible open={unlinkedOpen} onOpenChange={setUnlinkedOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="w-full justify-between">
                <span className="flex items-center gap-2">
                  {unlinkedOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  Unlinked Partner Records ({unlinkedRecords.length})
                </span>
                <Badge variant="outline" className="text-amber-600">Legacy</Badge>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-4">
              <Card className="border-dashed">
                <CardContent className="pt-4">
                  <p className="text-sm text-muted-foreground mb-4">
                    These partner records don't have a matching user account. You can invite them or link to an existing partner user.
                  </p>
                  <Table className="text-sm [&_td]:!text-sm [&_td_*]:!text-sm [&_th]:!text-xs">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Membership No</TableHead>
                        <TableHead>Date of Joining</TableHead>
                        <TableHead className="w-24">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {unlinkedRecords.map(record => (
                        <TableRow key={record.id}>
                          <TableCell className="font-medium">{record.name}</TableCell>
                          <TableCell className="text-muted-foreground">{record.email || '—'}</TableCell>
                          <TableCell>{record.membership_number}</TableCell>
                          <TableCell>
                            {record.date_of_joining
                              ? formatDisplayDate(record.date_of_joining)
                              : '—'
                            }
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              {record.email && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-blue-600"
                                  onClick={() => handleInvitePartner(record)}
                                  disabled={inviting === record.id}
                                  title="Send invitation email"
                                >
                                  {inviting === record.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Send className="h-4 w-4" />
                                  )}
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Compliance dialog */}
        <Dialog open={complianceDialogOpen} onOpenChange={setComplianceDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selectedPartner?.complianceRecord ? 'Edit' : 'Add'} Partner Compliance
              </DialogTitle>
              <DialogDescription>
                ICAI compliance details for {selectedPartner?.full_name}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Partner Name *</Label>
                <Input
                  value={complianceForm.full_name}
                  onChange={(e) => setComplianceForm(f => ({ ...f, full_name: e.target.value }))}
                  placeholder="Full name as on ICAI records"
                />
              </div>
              <div className="space-y-2">
                <Label>Membership Number *</Label>
                <Input
                  value={complianceForm.membership_number}
                  onChange={(e) => setComplianceForm(f => ({ ...f, membership_number: e.target.value }))}
                  placeholder="123456"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Date of Joining *</Label>
                  <Input
                    type="date"
                    value={complianceForm.date_of_joining}
                    onChange={(e) => setComplianceForm(f => ({ ...f, date_of_joining: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Date of Exit</Label>
                  <Input
                    type="date"
                    value={complianceForm.date_of_exit}
                    onChange={(e) => setComplianceForm(f => ({ ...f, date_of_exit: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>PAN</Label>
                  <Input
                    value={complianceForm.pan}
                    onChange={(e) => setComplianceForm(f => ({ ...f, pan: e.target.value.toUpperCase() }))}
                    placeholder="ABCDE1234F"
                    maxLength={10}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Phone Number</Label>
                  <Input
                    value={complianceForm.phone}
                    onChange={(e) => setComplianceForm(f => ({ ...f, phone: e.target.value }))}
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setComplianceDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveCompliance} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {selectedPartner?.complianceRecord ? 'Update' : 'Create'} Compliance
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
