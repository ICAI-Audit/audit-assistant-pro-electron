import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { isAllowed } from '@/lib/permissions';
import { useFirmSettings } from '@/hooks/useFirmSettings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const EMPTY = {
  firm_name: '',
  constitution: '',
  no_of_partners: null as number | null,
  firm_registration_no: '',
  address: '',
  place: '',
};

/** Firm > Firm profile: the one firm form. Every role reads it; only an Admin edits (enforced by the main process). */
export function FirmProfileSection() {
  const { role, permissionOverrides } = useAuth();
  const canEdit = isAllowed(role, permissionOverrides, 'firm_setup');
  const { firmSettings, loading, saveFirmSettings } = useFirmSettings();
  const [form, setForm] = useState(EMPTY);
  const [savingFirm, setSavingFirm] = useState(false);

  useEffect(() => {
    if (!firmSettings) return;
    setForm({
      firm_name: firmSettings.firm_name || '',
      constitution: firmSettings.constitution || '',
      no_of_partners: firmSettings.no_of_partners,
      // One number: the ICAI unique serial number is the firm registration number.
      firm_registration_no: firmSettings.firm_registration_no || firmSettings.icai_unique_sl_no || '',
      address: firmSettings.address || '',
      place: firmSettings.place || '',
    });
  }, [firmSettings]);

  const handleSaveFirmSettings = async () => {
    if (!form.firm_name.trim()) {
      toast.error('Firm name is required');
      return;
    }
    setSavingFirm(true);
    try {
      await saveFirmSettings({
        firm_name: form.firm_name,
        constitution: form.constitution || null,
        no_of_partners: form.no_of_partners,
        firm_registration_no: form.firm_registration_no || null,
        icai_unique_sl_no: form.firm_registration_no || null,
        address: form.address || null,
        place: form.place.trim() || null,
      });
    } finally {
      setSavingFirm(false);
    }
  };

  return (
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
              <div className="min-w-0">
                <CardTitle>About the CA Firm</CardTitle>
                <CardDescription>
                  {canEdit ? 'Firm details and registration information. They appear on generated audit reports.' : 'Only an Admin can change the firm details.'}
                </CardDescription>
              </div>
              {!loading && canEdit && (
                <Button onClick={handleSaveFirmSettings} disabled={savingFirm}>
                  {savingFirm && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  Save Firm Settings
                </Button>
              )}
            </CardHeader>
            <CardContent id="admin-firm-details">
              {loading ? (
                <div className="space-y-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : (
                <fieldset disabled={!canEdit} className="space-y-4">
                  <div className="grid items-start gap-x-3 gap-y-3 md:grid-cols-12">
                    <div className="space-y-1.5 md:col-span-6">
                      <Label htmlFor="firm_name">Name of Firm *</Label>
                      <Input
                        id="firm_name"
                        value={form.firm_name}
                        onChange={(e) => setForm(prev => ({ ...prev, firm_name: e.target.value }))}
                        placeholder="ABC & Associates" maxLength={100}
                      />
                    </div>
                    <div className="space-y-1.5 md:col-span-3">
                      <Label htmlFor="firm_registration_no">Firm Registration No</Label>
                      <Input
                        id="firm_registration_no"
                        value={form.firm_registration_no}
                        onChange={(e) => setForm(prev => ({ ...prev, firm_registration_no: e.target.value }))}
                        placeholder="XXXXXXX" maxLength={12}
                      />
                    </div>
                    <div className="space-y-1.5 md:col-span-3">
                      <Label htmlFor="constitution">Constitution</Label>
                      <Select
                        disabled={!canEdit}
                        value={form.constitution}
                        onValueChange={(value) => setForm(prev => ({ ...prev, constitution: value }))}
                      >
                        <SelectTrigger id="constitution">
                          <SelectValue placeholder="Select constitution" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Proprietorship">Proprietorship</SelectItem>
                          <SelectItem value="Partnership">Partnership</SelectItem>
                          <SelectItem value="LLP">LLP</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <Label htmlFor="no_of_partners">No of Partners</Label>
                      <Input
                        id="no_of_partners"
                        type="number"
                        min={1} max={999}
                        value={form.no_of_partners ?? ''}
                        onChange={(e) => setForm(prev => ({ ...prev, no_of_partners: e.target.value ? parseInt(e.target.value) : null }))}
                        placeholder="1"
                      />
                    </div>
                    <div className="space-y-1.5 md:col-span-4">
                      <Label htmlFor="admin-firm-place">Place <span className="font-normal text-muted-foreground">(default signing place)</span></Label>
                      <Input id="admin-firm-place" value={form.place}
                        onChange={(e) => setForm(prev => ({ ...prev, place: e.target.value }))}
                        placeholder="City / town of the firm" maxLength={60} />
                    </div>
                    <div className="space-y-1.5 md:col-span-6">
                      <Label htmlFor="firm_address">Firm Address (letterhead footer)</Label>
                      <Textarea
                        id="firm_address"
                        value={form.address}
                        onChange={(e) => setForm(prev => ({ ...prev, address: e.target.value }))}
                        placeholder="Complete address for report letterheads"
                        rows={2}
                        maxLength={250}
                      />
                    </div>
                  </div>
                </fieldset>
              )}
            </CardContent>
          </Card>
  );
}
