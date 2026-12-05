import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { CalendarDays, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const db = getSQLiteClient();

interface FinancialYear {
  id: string;
  year_code: string;
  display_name: string;
  is_active: boolean;
  created_at: string;
}

/** Practice setup > Financial years: Admin. */
export function FinancialYearsSection() {
  const { user } = useAuth();

  // Financial years state
  const [financialYears, setFinancialYears] = useState<FinancialYear[]>([]);
  const [loadingFinancialYears, setLoadingFinancialYears] = useState(true);
  const [fyDialogOpen, setFyDialogOpen] = useState(false);
  const [fyForm, setFyForm] = useState({ year_code: '', display_name: '' });
  const [savingFy, setSavingFy] = useState(false);

  useEffect(() => {
    fetchFinancialYears();
  }, []);

  // ===================== FINANCIAL YEARS =====================
  const fetchFinancialYears = async () => {
    setLoadingFinancialYears(true);
    try {
      const { data, error } = await db
        .from('financial_years')
        .select('*')
        .order('year_code', { ascending: false })
        .execute();

      if (error) throw error;
      setFinancialYears(data || []);
    } catch (error) {
      console.error('Error fetching financial years:', error);
    } finally {
      setLoadingFinancialYears(false);
    }
  };

  const handleSaveFinancialYear = async () => {
    if (!fyForm.year_code.trim() || !fyForm.display_name.trim()) {
      toast.error('Year code and display name are required');
      return;
    }

    setSavingFy(true);
    try {
      const { error } = await db
        .from('financial_years')
        .insert({
          year_code: fyForm.year_code,
          display_name: fyForm.display_name,
          created_by: user?.id,
        })
        .execute();

      if (error) throw error;
      toast.success('Financial year added');
      setFyDialogOpen(false);
      setFyForm({ year_code: '', display_name: '' });
      fetchFinancialYears();
    } catch (error: any) {
      toast.error(error.message || 'Failed to save financial year');
    } finally {
      setSavingFy(false);
    }
  };

  const handleToggleFinancialYear = async (id: string, isActive: boolean) => {
    try {
      const { error } = await db
        .from('financial_years')
        .update({ is_active: !isActive })
        .eq('id', id)
        .execute();

      if (error) throw error;
      toast.success(`Financial year ${isActive ? 'disabled' : 'enabled'}`);
      fetchFinancialYears();
    } catch (error: any) {
      toast.error(error.message || 'Failed to update financial year');
    }
  };

  const handleDeleteFinancialYear = async (id: string) => {
    if (!confirm('Are you sure you want to delete this financial year?')) return;

    try {
      const { error } = await db.from('financial_years').delete().eq('id', id).execute();
      if (error) throw error;
      toast.success('Financial year deleted');
      fetchFinancialYears();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete financial year');
    }
  };

  return (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Financial Years</CardTitle>
                <CardDescription>Manage financial year options for engagements</CardDescription>
              </div>
              <Dialog open={fyDialogOpen} onOpenChange={setFyDialogOpen}>
                <DialogTrigger asChild>
                  <Button onClick={() => setFyForm({ year_code: '', display_name: '' })}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Financial Year
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Financial Year</DialogTitle>
                    <DialogDescription>Enter financial year details</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Year Code *</Label>
                      <Input
                        value={fyForm.year_code}
                        onChange={(e) => setFyForm((f) => ({ ...f, year_code: e.target.value }))}
                        placeholder="e.g., 2025-26"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Display Name *</Label>
                      <Input
                        value={fyForm.display_name}
                        onChange={(e) => setFyForm((f) => ({ ...f, display_name: e.target.value }))}
                        placeholder="e.g., FY 2025-26"
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setFyDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button onClick={handleSaveFinancialYear} disabled={savingFy}>
                      {savingFy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                      Add Financial Year
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent>
              {loadingFinancialYears ? (
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : financialYears.length === 0 ? (
                <div className="text-center py-12">
                  <CalendarDays className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <p className="text-muted-foreground mb-4">No financial years configured</p>
                  <Button onClick={() => setFyDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add your first financial year
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Year Code</TableHead>
                      <TableHead>Display Name</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-[100px]">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {financialYears.map((fy) => (
                      <TableRow key={fy.id}>
                        <TableCell className="font-medium">{fy.year_code}</TableCell>
                        <TableCell>{fy.display_name}</TableCell>
                        <TableCell>
                          <Badge variant={fy.is_active ? 'default' : 'secondary'}>
                            {fy.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleToggleFinancialYear(fy.id, fy.is_active)}
                              title={fy.is_active ? 'Disable' : 'Enable'}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDeleteFinancialYear(fy.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
  );
}
