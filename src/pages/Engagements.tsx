import { useState, useEffect, useMemo } from 'react';
import { useEngagements, type Engagement } from '@/hooks/useEngagements';
import { useClients } from '@/hooks/useClients';
import { useFinancialYears } from '@/hooks/useFinancialYears';
import { usePartners } from '@/hooks/usePartners';
import { carryForward, findPreviousEngagement, type CarryForwardChoice } from '@/lib/engagementCarryForward';
import { Checkbox } from '@/components/ui/checkbox';
import { useEngagement } from '@/contexts/EngagementContext';
import { StatusBadge, getStatusVariant } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Plus, Search, Calendar, Users, Building2, Loader2, MoreHorizontal, Download, AlertTriangle, Wrench, Pencil, Archive, ArchiveRestore, Trash2, Lock, LockOpen } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Chip, IconTile, VeraPage } from '@/components/vera/layout';
import { Skeleton } from '@/components/ui/skeleton';
import { generateEngagementReport } from '@/utils/generateEngagementReport';
import { toast } from 'sonner';
import { TeamAssignmentDialog } from '@/components/engagements/TeamAssignmentDialog';
import { ClientCombobox } from '@/components/engagements/ClientCombobox';
import { ClientFormDialog, type ClientFormData } from '@/components/clients/ClientFormDialog';
import { NewEngagementTeamPicker, type PendingTeamMember } from '@/components/engagements/NewEngagementTeamPicker';
import { EditEngagementDialog, type EngagementEdits } from '@/components/engagements/EditEngagementDialog';
import { ENGAGEMENT_TYPES, suggestEngagementName, toSentenceCase } from '@/components/engagements/engagementOptions';
import { useAuth } from '@/contexts/AuthContext';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useNavigate } from 'react-router-dom';
import { formatDisplayDate } from '@/utils/displayDate.js';

const db = getSQLiteClient();
/** The Select needs a non-empty value for "no partner chosen yet". */
const NO_PARTNER = '__none__';

export default function Engagements() {
  // State declarations
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [createClientOpen, setCreateClientOpen] = useState(false);
  // The client being edited from the client list of Create New Engagement (the pencil on a row).
  const [editClient, setEditClient] = useState<ClientFormData | null>(null);
  const handleEditClient = async (picked: { id: string }) => {
    const { data, error } = await db.from('clients').select('*').eq('id', picked.id).execute();
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) { toast.error('The client could not be opened.'); return; }
    setEditClient(row as ClientFormData);
  };
  
  // Form state - now tracks both client name and ID
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [engagementName, setEngagementName] = useState('');
  // True once the user types their own name; until then it follows type + FY.
  const [nameEdited, setNameEdited] = useState(false);
  const [engagementType, setEngagementType] = useState('statutory');
  const [financialYear, setFinancialYear] = useState('');
  // T-146: optional signing partner (partners.id); '' = choose later
  const [signingPartnerId, setSigningPartnerId] = useState('');
  const [pendingTeam, setPendingTeam] = useState<PendingTeamMember[]>([]);
  // T-146: what to copy from the client's previous engagement
  const [carry, setCarry] = useState<CarryForwardChoice>({ team: true, compliance: true, reportSettings: true });
  const [newEngagementId, setNewEngagementId] = useState<string | null>(null);
  const [newEngagementName, setNewEngagementName] = useState<string | null>(null);
  const [showTeamDialog, setShowTeamDialog] = useState(false);
  const [editingEngagement, setEditingEngagement] = useState<Engagement | null>(null);
  const [view, setView] = useState<'active' | 'archived'>('active');
  // Open / Closed status of active assignments (closed_at set = Closed).
  const [statusFilter, setStatusFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [archiveTarget, setArchiveTarget] = useState<Engagement | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<Engagement | null>(null);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [lifecycleBusy, setLifecycleBusy] = useState(false);

  const {
    engagements,
    archivedEngagements,
    loading,
    createEngagement,
    updateEngagement,
    setEngagementClosed,
    archiveEngagement,
    restoreEngagement,
    permanentlyDeleteEngagement,
    refetch: refetchEngagements,
  } = useEngagements();
  // T-146: inactive clients too - shown greyed out in the picker, and so their engagements are not shown as orphans
  const { clients, refetch: refetchClients } = useClients({ includeInactive: true });
  const { financialYears } = useFinancialYears();
  const { partners } = usePartners();
  const { currentEngagement, setCurrentEngagement, refreshEngagements } = useEngagement();
  const { user, role: currentUserRole } = useAuth();
  const canAssignTeam = currentUserRole === 'partner' || currentUserRole === 'manager' || currentUserRole === 'admin';
  // S-04 / DB-12: the main process allows creating, archiving and restoring engagements for manager, partner and
  // admin only; permanent delete is admin only. These controls only mirror that rule.
  const canManageEngagements = canAssignTeam;
  const isAdmin = currentUserRole === 'admin';
  const createDisabledReason = 'Only a manager, partner or admin can create engagements';
  const navigate = useNavigate();

  // Suggest the engagement name from type and FY until the user types their own.
  useEffect(() => {
    if (nameEdited) return;
    const fy = financialYears.find((f) => f.year_code === financialYear);
    setEngagementName(suggestEngagementName(engagementType, fy?.display_name));
  }, [engagementType, financialYear, financialYears, nameEdited]);
  
  // T-146: the client's latest earlier engagement, offered for carry forward
  const previousEngagement = useMemo(
    () => (selectedClientId && financialYear ? findPreviousEngagement(engagements, selectedClientId, financialYear, engagementType) : null),
    [engagements, selectedClientId, financialYear, engagementType],
  );

  // Build a set of client IDs for detecting orphan engagements
  const clientIdsSet = useMemo(() => new Set(clients.map(c => c.id)), [clients]);
  
  // Helper to check engagement status
  const getEngagementIssue = (engagement: Engagement) => {
    if (!engagement.client_id) {
      return { type: 'unlinked' as const, label: 'Unlinked', tooltip: 'Not linked to a client. An Admin fixes this in Settings → Clients → Data Integrity.' };
    }
    if (!clientIdsSet.has(engagement.client_id)) {
      return { type: 'orphan' as const, label: 'Orphan', tooltip: 'Client record missing. An Admin fixes this in Settings → Clients → Data Integrity.' };
    }
    return null;
  };
  

  // When client name changes, find matching client ID
  useEffect(() => {
    if (clientName) {
      const normalizedName = clientName.trim().toLowerCase();
      // T-146: keep the client picked from the list (two clients can share a name); else match an active client by name
      const picked = clients.find(c => c.id === selectedClientId);
      if (picked && picked.name.trim().toLowerCase() === normalizedName) return;
      const matchingClient = clients.find(c => c.status === 'active' && c.name.trim().toLowerCase() === normalizedName);
      if (matchingClient) {
        setSelectedClientId(matchingClient.id);
      } else {
        setSelectedClientId('');
      }
    } else {
      setSelectedClientId('');
    }
  }, [clientName, clients]);

  const isClosed = (e: Engagement) => Boolean(e.closed_at);
  const openCount = engagements.filter((e) => !isClosed(e)).length;
  const closedCount = engagements.length - openCount;
  const visibleEngagements = view === 'archived'
    ? archivedEngagements
    : engagements.filter((e) => statusFilter === 'all' || (statusFilter === 'closed') === isClosed(e));
  const filteredEngagements = visibleEngagements.filter(
    (e) =>
      e.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleCreate = async () => {
    if (!clientName || !engagementName || !financialYear) return;
    
    // Require valid client_id - prevent unlinked engagements
    if (!selectedClientId) {
      toast.error('Please select a valid client or create a new one first.');
      return;
    }
    
    const pendingEngagementName = engagementName.trim();
    setCreating(true);
    try {
      const newEngagement = await createEngagement({
        name: toSentenceCase(engagementName),
        client_name: clientName,
        client_id: selectedClientId, // Always set client_id
        engagement_type: engagementType,
        financial_year: financialYear,
        status: 'planning',
        start_date: null,
        end_date: null,
        partner_id: null,
        signing_partner_id: signingPartnerId || (carry.reportSettings ? previousEngagement?.signing_partner_id : null) || null,
        manager_id: null,
        materiality_amount: null,
        performance_materiality: null,
        trivial_threshold: null,
        notes: null,
      });
      
      if (!newEngagement?.id) return;

      // The engagement selector keeps its own list, loaded at login; refresh
      // it so the new engagement can be selected without logging in again.
      await refreshEngagements();

      // Assign the team chosen in the form.
      const team = pendingTeam;
      let assigned = 0;
      for (const member of team) {
        const { error } = await db
          .from('engagement_assignments')
          .insert({
            engagement_id: newEngagement.id,
            user_id: member.user_id,
            role: member.role,
            assigned_by: user?.id,
          })
          .execute();
        if (error) {
          toast.error(`Could not assign ${member.full_name}: ${error.message || 'unknown error'}`);
        } else {
          assigned += 1;
        }
      }
      if (assigned > 0) {
        toast.success(`${assigned} team member${assigned === 1 ? '' : 's'} assigned`);
      }

      // T-146: copy what was ticked from last year's engagement
      let teamCarried = false;
      if (previousEngagement) {
        const choice = { ...carry, team: carry.team && team.length === 0 };
        try {
          const copied = await carryForward(previousEngagement.id, newEngagement.id, choice, user?.id);
          teamCarried = copied.some((line) => line.includes('team member'));
          if (copied.length) toast.success(`Copied from last year: ${copied.join(', ')}`);
        } catch (error) {
          console.warn('Carry forward failed', error);
          toast.error('The engagement was created, but copying from last year did not finish.');
        }
      }

      // Reset form
      setClientName('');
      setSelectedClientId('');
      setEngagementName('');
      setNameEdited(false);
      setEngagementType('statutory');
      setFinancialYear('');
      setSigningPartnerId('');
      setPendingTeam([]);
      setIsDialogOpen(false);

      // No team chosen in the form or copied from last year: open the team dialog, as before.
      if (team.length === 0 && !teamCarried) {
        setNewEngagementId(newEngagement.id);
        setNewEngagementName(newEngagement.name || pendingEngagementName || 'New Engagement');
        setShowTeamDialog(true);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleExport = async (engagement: any) => {
    setExportingId(engagement.id);
    try {
      await generateEngagementReport(engagement);
      toast.success('Report exported successfully');
    } catch (error) {
      console.error('Export error:', error);
      toast.error('Failed to export report');
    } finally {
      setExportingId(null);
    }
  };

  const handleClientCreated = (newClientName: string, newClientId: string) => {
    setClientName(newClientName);
    setSelectedClientId(newClientId);
    refetchClients();
  };

  const handleSaveEngagementEdits = async (id: string, edits: EngagementEdits) => {
    await updateEngagement(id, edits);
    // Keep the selector and the active engagement's header in step.
    await refreshEngagements();
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    setLifecycleBusy(true);
    try {
      if (await archiveEngagement(archiveTarget.id)) {
        await refreshEngagements();
        setArchiveTarget(null);
      }
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleToggleClosed = async (engagement: Engagement) => {
    setLifecycleBusy(true);
    try {
      if (await setEngagementClosed(engagement.id, !isClosed(engagement))) await refreshEngagements();
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleRestore = async (engagement: Engagement) => {
    setLifecycleBusy(true);
    try {
      if (await restoreEngagement(engagement.id)) await refreshEngagements();
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handlePermanentDelete = async () => {
    if (!purgeTarget || purgeConfirmText !== 'DELETE') return;
    setLifecycleBusy(true);
    try {
      if (await permanentlyDeleteEngagement(purgeTarget.id)) {
        await refreshEngagements();
        setPurgeTarget(null);
        setPurgeConfirmText('');
      }
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleSelectEngagement = async (engagement: Engagement) => {
    if (!(await setCurrentEngagement(engagement))) return;
    toast.success(`Switched to ${engagement.client_name} - ${engagement.financial_year}`);
  };

  return (
    <VeraPage className="animate-fade-in">
      {/* Header */}
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold leading-8 text-foreground">Assignments</h1>
          <p className="text-sm text-muted-foreground">Manage all Assurance Assignments</p>
        </div>
        <Dialog open={isDialogOpen && canManageEngagements} onOpenChange={setIsDialogOpen}>
          {canManageEngagements ? (
            <DialogTrigger asChild>
              <Button size="sm" className="gap-2">
                <Plus className="h-4 w-4" />
                New Engagement
              </Button>
            </DialogTrigger>
          ) : (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button size="sm" className="gap-2" disabled>
                      <Plus className="h-4 w-4" />
                      New Engagement
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{createDisabledReason}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Create New Engagement</DialogTitle>
              <DialogDescription>
                Set up a new audit engagement for a client.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="clientName">Client Name</Label>
                <ClientCombobox
                  clients={clients}
                  value={clientName}
                  onSelect={(name, id) => { setSelectedClientId(id); setClientName(name); }}
                  selectedId={selectedClientId}
                  onCreateNew={() => setCreateClientOpen(true)}
                  onEdit={handleEditClient}
                />
                {clientName && !selectedClientId && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      This client doesn't exist. Please create a new client first.
                    </p>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-xs"
                      onClick={() => setCreateClientOpen(true)}
                    >
                      Create client
                    </Button>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="engagementName">Engagement Name</Label>
                <Input
                  id="engagementName"
                  placeholder="Filled in from the type and financial year"
                  value={engagementName}
                  onChange={(e) => {
                    setEngagementName(e.target.value);
                    // Clearing the box goes back to the suggested name.
                    setNameEdited(e.target.value.trim() !== '');
                  }}
                  // sentence form once the box is left, so the caret never jumps while typing
                  onBlur={() => setEngagementName((n) => toSentenceCase(n))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="type">Engagement Type</Label>
                <Select value={engagementType} onValueChange={setEngagementType}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {ENGAGEMENT_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="financialYear">Financial Year</Label>
                <Select value={financialYear} onValueChange={setFinancialYear}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select financial year" />
                  </SelectTrigger>
                  <SelectContent>
                    {financialYears.map((fy) => (
                      <SelectItem key={fy.id} value={fy.year_code}>
                        {fy.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="signingPartner">Signing Partner (optional)</Label>
                <Select value={signingPartnerId || NO_PARTNER} onValueChange={(v) => setSigningPartnerId(v === NO_PARTNER ? '' : v)}>
                  <SelectTrigger id="signingPartner">
                    <SelectValue placeholder="Choose later" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_PARTNER}>Choose later</SelectItem>
                    {partners.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}{p.membership_number ? ` (M.No. ${p.membership_number})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Select and maintain partners in Settings &gt; Partners. This sets the report signer; add the person to the team separately if they will work on the engagement.</p>
              </div>
              {previousEngagement && (
                <div className="space-y-2 rounded-lg border bg-muted/20 p-3" data-testid="carry-forward">
                  <p className="text-sm font-medium">Copy from last year: {previousEngagement.name}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={carry.team && pendingTeam.length === 0} disabled={pendingTeam.length > 0}
                      onCheckedChange={(v) => setCarry((c) => ({ ...c, team: !!v }))} />
                    Same team{pendingTeam.length > 0 ? ' (you chose a team below)' : ''}
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={carry.compliance} onCheckedChange={(v) => setCarry((c) => ({ ...c, compliance: !!v }))} />
                    Compliance answers (click Evaluate again)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={carry.reportSettings} onCheckedChange={(v) => setCarry((c) => ({ ...c, reportSettings: !!v }))} />
                    Audit report settings (no figures, dates or UDIN)
                  </label>
                </div>
              )}
              {canAssignTeam ? (
                <NewEngagementTeamPicker value={pendingTeam} onChange={setPendingTeam} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  A partner or manager can assign the team after the engagement is created.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button 
                onClick={handleCreate}
                disabled={!selectedClientId || !engagementName || !financialYear || creating}
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Creating...
                  </>
                ) : (
                  'Create Engagement'
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Search and Active / Archived view */}
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search engagements..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        <Tabs value={view} onValueChange={(v) => setView(v as 'active' | 'archived')}>
          <TabsList>
            <TabsTrigger value="active">Active ({engagements.length})</TabsTrigger>
            <TabsTrigger value="archived">Archived ({archivedEngagements.length})</TabsTrigger>
          </TabsList>
        </Tabs>
        {view === 'active' && (
          <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'open' | 'closed' | 'all')}>
            <TabsList aria-label="Assignment status">
              <TabsTrigger value="open">Open ({openCount})</TabsTrigger>
              <TabsTrigger value="closed">Closed ({closedCount})</TabsTrigger>
              <TabsTrigger value="all">All ({engagements.length})</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>

      {/* Engagements Grid */}
      <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 content-start gap-4 overflow-y-auto scrollbar-thin p-0.5 md:grid-cols-2 xl:grid-cols-3">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-[10px] border bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-lg" />
                  <div>
                    <Skeleton className="h-4 w-32 mb-2" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </div>
                <Skeleton className="h-5 w-16" />
              </div>
              <div className="space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            </div>
          ))
        ) : filteredEngagements.length === 0 ? (
          <div className="col-span-full rounded-[10px] border bg-card py-12 text-center shadow-sm">
            <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground mb-4">
              {view === 'archived'
                ? 'No archived engagements'
                : statusFilter === 'closed'
                  ? 'No closed assignments'
                  : statusFilter === 'open' && closedCount > 0 && !searchTerm
                    ? 'No open assignments'
                    : 'No engagements found'}
            </p>
            {view === 'active' && canManageEngagements && (
              <Button onClick={() => setIsDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Create your first engagement
              </Button>
            )}
          </div>
        ) : view === 'archived' ? (
          filteredEngagements.map((engagement) => (
            <div key={engagement.id} className="flex flex-col gap-3 rounded-[10px] border border-dashed bg-card p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <IconTile icon={Archive} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-foreground">{engagement.client_name}</h3>
                  <p className="text-[13px] text-muted-foreground">{engagement.name}</p>
                  <p className="text-xs text-muted-foreground">
                    FY {engagement.financial_year} · Archived {formatDisplayDate(engagement.deleted_at || '')}
                  </p>
                </div>
              </div>
              {canManageEngagements && (
                <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                  <Button variant="outline" size="sm" className="gap-1.5" disabled={lifecycleBusy}
                    onClick={() => handleRestore(engagement)}>
                    <ArchiveRestore className="h-4 w-4" />
                    Restore
                  </Button>
                  {isAdmin && (
                    <Button variant="destructive" size="sm" className="gap-1.5" disabled={lifecycleBusy}
                      onClick={() => { setPurgeTarget(engagement); setPurgeConfirmText(''); }}>
                      <Trash2 className="h-4 w-4" />
                      Permanently delete
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))
        ) : (
          filteredEngagements.map((engagement) => {
            const issue = getEngagementIssue(engagement);
            return (
            <div
              key={engagement.id}
              className={`flex cursor-pointer flex-col gap-3 rounded-[10px] border bg-card p-4 shadow-sm transition-colors hover:border-primary/50 ${issue ? 'border-destructive/50' : ''} ${currentEngagement?.id === engagement.id ? 'border-primary ring-1 ring-primary' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => handleSelectEngagement(engagement)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  handleSelectEngagement(engagement);
                }
              }}
            >
              <div className="flex items-start gap-3">
                <IconTile icon={Building2} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-foreground">{engagement.client_name}</h3>
                      {issue && (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                issue.type === 'orphan' 
                                  ? 'bg-destructive/15 text-destructive border border-destructive/20' 
                                  : 'bg-warning/15 text-warning border border-warning/20'
                              }`}>
                                <AlertTriangle className="h-3 w-3" />
                                {issue.label}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p className="max-w-xs">{issue.tooltip}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                  </div>
                  <p className="text-[13px] text-muted-foreground">{engagement.name}</p>
                </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Engagement actions"
                        className="h-8 w-8"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {exportingId === engagement.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <MoreHorizontal className="h-4 w-4" />
                        )}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
                      <DropdownMenuItem onClick={() => setEditingEngagement(engagement)}>
                        <Pencil className="h-4 w-4 mr-2" />
                        Edit Engagement
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleExport(engagement)}>
                        <Download className="h-4 w-4 mr-2" />
                        Export PDF Report
                      </DropdownMenuItem>
                      {issue && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem 
                            onClick={() => {
                              navigate('/settings?section=clients');
                              toast.info('An Admin resolves this under Settings → Clients → Data Integrity.');
                            }}
                          >
                            <Wrench className="h-4 w-4 mr-2" />
                            Fix Data Issue
                          </DropdownMenuItem>
                        </>
                      )}
                      {canManageEngagements && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem disabled={lifecycleBusy} onClick={() => handleToggleClosed(engagement)}>
                            {isClosed(engagement) ? <LockOpen className="h-4 w-4 mr-2" /> : <Lock className="h-4 w-4 mr-2" />}
                            {isClosed(engagement) ? 'Reopen Assignment' : 'Close Assignment'}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setArchiveTarget(engagement)}>
                            <Archive className="h-4 w-4 mr-2" />
                            Archive Engagement
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isClosed(engagement) ? (
                  <StatusBadge variant="default" className="border border-border">
                    <span title={`Closed ${formatDisplayDate(engagement.closed_at || '')}`}>Closed</span>
                  </StatusBadge>
                ) : (
                  <StatusBadge variant="success">Open</StatusBadge>
                )}
                <StatusBadge variant={getStatusVariant(engagement.status)} className="capitalize">
                  {engagement.status}
                </StatusBadge>
                {currentEngagement?.id === engagement.id && <Chip tone="success">Active</Chip>}
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-foreground">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    FY {engagement.financial_year}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {formatDisplayDate(engagement.created_at)}
                  </span>
                </div>
                {engagement.partner && (
                  <div className="flex items-center gap-2 text-sm">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Partner:</span>
                    <span className="text-foreground">{engagement.partner.full_name}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <Chip className="capitalize">{engagement.engagement_type}</Chip>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span>
                          <TeamAssignmentDialog
                            engagementId={engagement.id}
                            engagementName={engagement.name}
                            trigger={
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5"
                                onClick={(event) => event.stopPropagation()}
                              >
                                <Users className="h-4 w-4" />
                                <span className="text-xs">Team</span>
                              </Button>
                            }
                          />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Assign team members to this engagement</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </div>
            </div>
          );
          })
        )}
      </div>

      {/* Archive confirmation (DB-12) */}
      <AlertDialog open={Boolean(archiveTarget)} onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive engagement?</AlertDialogTitle>
            <AlertDialogDescription>
              "{archiveTarget?.client_name} - {archiveTarget?.name}" will be removed from engagement lists and selectors.
              Its workpapers and evidence are kept, and a manager, partner or admin can restore it from the Archived view.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={lifecycleBusy}>Cancel</AlertDialogCancel>
            <Button onClick={handleArchive} disabled={lifecycleBusy}>
              {lifecycleBusy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Archive
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Permanent delete confirmation (admin only) */}
      <AlertDialog open={Boolean(purgeTarget)} onOpenChange={(open) => { if (!open) { setPurgeTarget(null); setPurgeConfirmText(''); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Permanently delete engagement?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. "{purgeTarget?.client_name} - {purgeTarget?.name}" (FY {purgeTarget?.financial_year})
              will be permanently deleted together with all its workpapers, records and evidence files.
              Make a backup first if this engagement may be needed again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor="purge-confirm">Type <strong>DELETE</strong> to confirm</Label>
            <Input id="purge-confirm" value={purgeConfirmText} autoComplete="off"
              onChange={(e) => setPurgeConfirmText(e.target.value)} placeholder="DELETE" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={lifecycleBusy}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={handlePermanentDelete}
              disabled={purgeConfirmText !== 'DELETE' || lifecycleBusy}>
              {lifecycleBusy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Permanently delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create Client Dialog */}
      <ClientFormDialog
        open={createClientOpen}
        onOpenChange={setCreateClientOpen}
        onCreated={handleClientCreated}
      />

      {/* Edit Client Dialog (from the pencil in the client list) */}
      {editClient && (
        <ClientFormDialog
          open
          client={editClient}
          onOpenChange={(open) => { if (!open) setEditClient(null); }}
          onSuccess={async () => {
            const oldName = editClient.name;
            const { data } = await db.from('clients').select('name').eq('id', editClient.id as string).execute();
            const newName = (Array.isArray(data) ? data[0] : data)?.name as string | undefined;
            // keep the client chosen in the form if it was the one just renamed
            if (newName && clientName === oldName) setClientName(newName);
            refetchClients();
            refetchEngagements();
          }}
        />
      )}

      {/* Edit Engagement Dialog */}
      <EditEngagementDialog
        engagement={editingEngagement}
        onOpenChange={(open) => {
          if (!open) setEditingEngagement(null);
        }}
        onSave={handleSaveEngagementEdits}
        onEditClient={editingEngagement?.client_id ? () => handleEditClient({ id: editingEngagement.client_id as string }) : undefined}
      />

      {/* Team Assignment Dialog for newly created engagement */}
      {newEngagementId && (
        <TeamAssignmentDialog
          engagementId={newEngagementId}
          engagementName={newEngagementName || 'New Engagement'}
          trigger={<span />}
          open={showTeamDialog}
          onOpenChange={(open) => {
            setShowTeamDialog(open);
            if (!open) {
              setNewEngagementId(null);
              setNewEngagementName(null);
            }
          }}
        />
      )}
    </VeraPage>
  );
}
