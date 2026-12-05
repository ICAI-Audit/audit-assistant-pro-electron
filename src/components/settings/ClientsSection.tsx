import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { isAllowed } from '@/lib/permissions';
import { useEngagement } from '@/contexts/EngagementContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Building2, Plus, Pencil, Trash2, Loader2, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { BulkClientImportDialog } from '@/components/admin/BulkClientImportDialog';
import { ClientFormDialog } from '@/components/clients/ClientFormDialog';
import { DataIntegrityPanel } from '@/components/admin/DataIntegrityPanel';

const db = getSQLiteClient();

interface Client {
  id: string;
  name: string;
  industry: string | null;
  contact_person: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  pan: string | null;
  cin: string | null;
  state: string | null;
  pin: string | null;
  notes: string | null;
  status: string;
  created_at: string;
}

/** Practice setup > Clients: Admin, Partner and Manager. Deleting a client stays Partner and above (main process). */
export function ClientsSection() {
  const { role, permissionOverrides } = useAuth();
  const canDelete = isAllowed(role, permissionOverrides, 'clients_delete');
  const { refreshEngagements } = useEngagement();

  // Clients state
  const [clients, setClients] = useState<Client[]>([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [clientDialogOpen, setClientDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [togglingClientStatus, setTogglingClientStatus] = useState<string | null>(null);

  useEffect(() => {
    fetchClients();
  }, []);

  // ===================== CLIENTS =====================
  const fetchClients = async () => {
    setLoadingClients(true);
    try {
      const { data, error } = await db
        .from('clients')
        .select('*')
        .order('name')
        .execute();

      if (error) throw error;
      setClients(data || []);
      await refreshEngagements();
    } catch (error) {
      console.error('Error fetching clients:', error);
    } finally {
      setLoadingClients(false);
    }
  };

  const handleDeleteClient = async (id: string, clientName: string) => {
    // Check if client has engagements
    const { data: engagements, error: countError } = await db
      .from('engagements')
      .select('*')
      .eq('client_id', id)
      .execute();

    if (countError) {
      toast.error('Failed to check engagements');
      return;
    }

    const count = engagements?.length || 0;
    if (count > 0) {
      toast.error(`Cannot delete "${clientName}". This client has ${count} engagement(s). Consider deactivating instead.`);
      return;
    }

    if (!confirm('Are you sure you want to delete this client?')) return;

    try {
      const { error } = await db.from('clients').delete().eq('id', id).execute();
      if (error) {
        // DB-14: the main process refuses to delete a client that still has engagements (archived ones included).
        if (String(error.message || '').toLowerCase().includes('has engagements')) {
          toast.error(`Cannot delete "${clientName}": it still has engagements (including archived ones). Deactivate the client instead.`);
        } else {
          throw error;
        }
        return;
      }
      toast.success('Client deleted');
      fetchClients();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete client');
    }
  };

  const handleToggleClientStatus = async (client: Client) => {
    const newStatus = client.status === 'active' ? 'inactive' : 'active';
    setTogglingClientStatus(client.id);

    try {
      const { error } = await db
        .from('clients')
        .update({ status: newStatus })
        .eq('id', client.id)
        .execute();

      if (error) throw error;
      toast.success(`Client ${newStatus === 'active' ? 'activated' : 'deactivated'}`);
      fetchClients();
    } catch (error: any) {
      toast.error(error.message || 'Failed to update client status');
    } finally {
      setTogglingClientStatus(null);
    }
  };

  return (
    <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Client Management</CardTitle>
                <CardDescription>Add and manage your audit clients</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <BulkClientImportDialog onSuccess={fetchClients} />
                <Button onClick={() => { setEditingClient(null); setClientDialogOpen(true); }}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add Client
                </Button>
                <ClientFormDialog
                  open={clientDialogOpen}
                  onOpenChange={setClientDialogOpen}
                  client={editingClient ? {
                    id: editingClient.id,
                    name: editingClient.name,
                    industry: editingClient.industry || '',
                    constitution: (editingClient as any).constitution || 'company',
                    contact_person: editingClient.contact_person || '',
                    contact_email: editingClient.contact_email || '',
                    contact_phone: editingClient.contact_phone || '',
                    address: editingClient.address || '',
                    pan: editingClient.pan || '',
                    cin: editingClient.cin || '',
                    state: editingClient.state || '',
                    pin: editingClient.pin || '',
                    address_type: (editingClient as any).address_type || '',
                    notes: editingClient.notes || '',
                  } : null}
                  onSuccess={fetchClients}
                />
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Client Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-24">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingClients ? (
                    [1, 2, 3].map(i => (
                      <TableRow key={i}>
                        <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                        <TableCell><Skeleton className="h-6 w-16" /></TableCell>
                        <TableCell><Skeleton className="h-8 w-16" /></TableCell>
                      </TableRow>
                    ))
                  ) : clients.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8">
                        <div className="flex flex-col items-center gap-3">
                          <Building2 className="h-10 w-10 text-muted-foreground/50" />
                          <p className="text-muted-foreground">No clients yet</p>
                          <Button size="sm" onClick={() => { setEditingClient(null); setClientDialogOpen(true); }}>
                            <Plus className="h-4 w-4 mr-2" />
                            Add Your First Client
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    clients.map(client => (
                      <TableRow key={client.id}>
                        <TableCell className="font-medium">{client.name}</TableCell>
                        <TableCell>{client.industry || '—'}</TableCell>
                        <TableCell>
                          {client.contact_person && <div>{client.contact_person}</div>}
                          {client.contact_email && <div className="text-xs text-muted-foreground">{client.contact_email}</div>}
                          {!client.contact_person && !client.contact_email && '—'}
                        </TableCell>
                        <TableCell>
                          <Badge variant={client.status === 'active' ? 'default' : 'secondary'}>{client.status}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setEditingClient(client); setClientDialogOpen(true); }}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600" onClick={() => handleToggleClientStatus(client)} disabled={togglingClientStatus === client.id} title={client.status === 'active' ? 'Deactivate' : 'Activate'}>
                              {togglingClientStatus === client.id ? <Loader2 className="h-4 w-4 animate-spin" /> : client.status === 'active' ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                            </Button>
                            {canDelete && (
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDeleteClient(client.id, client.name)} title="Delete (only if no engagements)">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Repairs engagement links; Admin only, as before. */}
          {role === 'admin' && <DataIntegrityPanel />}
    </>
  );
}
