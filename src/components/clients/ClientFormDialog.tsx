import { useState, useId, useEffect, useMemo } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { getUserFriendlyError } from '@/utils/errorMessages';

const db = getSQLiteClient();
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { ClientIdentityFields, useDuplicatePan, useIdentityFields } from './ClientIdentityFields';
import { entityKind, identityFromClient, normalisePan, registrationColumn } from '@/shared/clientIdentity';
import { StateSelect } from '@/components/shared/StateSelect';
import { ScrollArea } from '@/components/ui/scroll-area';
import { CONSTITUTION_TYPES } from '@/data/constitutionTypes';
import {
  emptyCategorySelection,
  formatClientCategory,
  parseClientCategory,
  validateClientCategory,
  type ClientCategorySelection,
} from '@/data/clientCategories';
import { ClientCategoryPicker } from './ClientCategoryPicker';
import { DuplicateClientWarning } from './DuplicateClientWarning';
import { findPossibleDuplicateClients, type PossibleDuplicate } from '@/lib/clientDuplicates';

export interface ClientFormData {
  id?: string;
  name: string;
  industry: string;
  constitution: string;
  contact_person: string;
  contact_email: string;
  contact_phone: string;
  address: string;
  pan: string;
  cin: string;
  state: string;
  pin: string;
  notes: string;
}

interface ClientFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client?: ClientFormData | null;
  onSuccess: () => void;
}

const emptyForm: ClientFormData = {
  name: '',
  industry: '',
  constitution: 'company',
  contact_person: '',
  contact_email: '',
  contact_phone: '',
  address: '',
  pan: '',
  cin: '',
  state: '',
  pin: '',
  notes: '',
};

export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  onSuccess,
}: ClientFormDialogProps) {
  const { user } = useAuth();
  const stateId = useId();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ClientFormData>(emptyForm);
  const [category, setCategory] = useState<ClientCategorySelection>(emptyCategorySelection);
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[]>([]);

  const isEditing = !!client?.id;

  // PAN, CIN and LLPIN. The clients table keeps a CIN or an LLPIN in its one `cin` column.
  const [llpin, setLlpin] = useState('');
  const identityValues = { pan: form.pan, cin: form.cin, llpin };
  const identity = useIdentityFields(identityValues, form.constitution);
  const resetIdentity = identity.reset;
  const saved = useMemo(() => identityFromClient(client ?? {}), [client]);
  const changed = (field: 'pan' | 'cin' | 'llpin') => !isEditing || identityValues[field] !== String(saved[field] ?? '');
  const duplicatePan = useDuplicatePan(form.pan, client?.id, open);

  useEffect(() => {
    if (open) {
      setCategory(parseClientCategory(client?.industry));
      setDuplicates([]);
      resetIdentity();
      const numbers = identityFromClient(client ?? {});
      setLlpin(String(numbers.llpin ?? ''));
      if (client) {
        setForm({
          id: client.id,
          name: client.name || '',
          industry: client.industry || '',
          constitution: client.constitution || 'company',
          contact_person: client.contact_person || '',
          contact_email: client.contact_email || '',
          contact_phone: client.contact_phone || '',
          address: client.address || '',
          pan: client.pan || '',
          cin: String(numbers.cin ?? ''),
          state: client.state || '',
          pin: client.pin || '',
          notes: client.notes || '',
        });
      } else {
        setForm(emptyForm);
      }
    }
  }, [open, client, resetIdentity]);

  const validateForm = (): boolean => {
    if (!form.name.trim()) {
      toast.error('Client name is required');
      return false;
    }
    const categoryError = validateClientCategory(category, false);
    if (categoryError) {
      toast.error(categoryError);
      return false;
    }
    // PAN is required for a new client; on an edit only the numbers that were changed are checked.
    if (!identity.submit((['pan', 'cin', 'llpin'] as const).filter(changed))) return false;
    // Optional PIN validation (6 digits)
    if (form.pin && !/^\d{6}$/.test(form.pin)) {
      toast.error('PIN should be 6 digits');
      return false;
    }
    // Optional email validation
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email)) {
      toast.error('Please enter a valid email address');
      return false;
    }
    return true;
  };

  const handleSave = async () => {
    if (!validateForm()) return;

    // Warn (do not block) when the client may already exist.
    setSaving(true);
    try {
      const { data: existing } = await db.from('clients').select('id, name, pan, cin').execute();
      const matches = findPossibleDuplicateClients(
        { id: form.id, name: form.name, pan: form.pan, cin: registrationColumn(entityKind(form.constitution), form.cin, llpin) },
        existing || []
      );
      if (matches.length > 0) {
        setDuplicates(matches);
        setSaving(false);
        return;
      }
    } catch (error) {
      // The check only warns; a failed lookup must not stop the user.
      console.warn('Duplicate client check failed', error);
    }
    await saveClient();
  };

  const saveClient = async () => {
    setDuplicates([]);
    setSaving(true);
    try {
      // An edit sends the PAN and the CIN / LLPIN only when they differ, so an older value is never rewritten or
      // re-checked by saving something else.
      const registrationChanged = changed('cin') || changed('llpin');
      const registration = registrationColumn(entityKind(form.constitution), form.cin, llpin, client?.cin ?? null);
      const numbers = {
        ...(changed('pan') ? { pan: normalisePan(form.pan) || null } : {}),
        ...(registrationChanged ? { cin: registration } : {}),
      };
      const clientData = {
        name: form.name.trim(),
        industry: formatClientCategory(category) || null,
        constitution: form.constitution || 'company',
        contact_person: form.contact_person.trim() || null,
        contact_email: form.contact_email.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
        address: form.address.trim() || null,
        ...numbers,
        state: form.state || null,
        pin: form.pin.trim() || null,
        notes: form.notes.trim() || null,
      };

      if (isEditing && form.id) {
        const { error } = await db
          .from('clients')
          .update(clientData)
          .eq('id', form.id)
          .execute();

        if (error) throw error;
        if (client?.name && client.name !== clientData.name) {
          const { error: engagementError } = await db
            .from('engagements')
            .update({ client_name: clientData.name })
            .eq('client_id', form.id)
            .execute();
          if (engagementError) {
            console.warn('Failed to sync engagement client name', engagementError);
          }
        }
        toast.success('Client updated');
      } else {
        const { error } = await db
          .from('clients')
          .insert({
            ...clientData,
            created_by: user?.id,
          })
          .execute();

        if (error) throw error;
        toast.success('Client created');
      }

      onSuccess();
      onOpenChange(false);
    } catch (error: any) {
      const friendlyMessage = getUserFriendlyError(error);
      toast.error(friendlyMessage);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Client' : 'Add New Client'}</DialogTitle>
          <DialogDescription>Enter client details below</DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] pr-4">
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Client Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="ABC Corporation Ltd"
              />
            </div>
            <ClientCategoryPicker value={category} onChange={setCategory} />
            <div className="space-y-2">
              <Label>Constitution *</Label>
              <Select
                value={form.constitution}
                onValueChange={(value) => setForm((f) => ({ ...f, constitution: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select constitution" />
                </SelectTrigger>
                <SelectContent>
                  {CONSTITUTION_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Contact Person</Label>
              <Input
                value={form.contact_person}
                onChange={(e) => setForm((f) => ({ ...f, contact_person: e.target.value }))}
                placeholder="John Doe"
              />
            </div>
            <div className="space-y-2">
              <Label>Contact Email</Label>
              <Input
                type="email"
                value={form.contact_email}
                onChange={(e) => setForm((f) => ({ ...f, contact_email: e.target.value }))}
                placeholder="john@abc.com"
              />
            </div>
            <div className="space-y-2">
              <Label>Phone Number</Label>
              <Input
                value={form.contact_phone}
                onChange={(e) => setForm((f) => ({ ...f, contact_phone: e.target.value }))}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="space-y-2">
              <Label>Address</Label>
              <Textarea
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="123 Business Park, Mumbai"
                rows={2}
              />
            </div>
            <ClientIdentityFields
              values={{ pan: form.pan, cin: form.cin, llpin }}
              onChange={(field, value) => (field === 'llpin' ? setLlpin(value) : setForm((f) => ({ ...f, [field]: value })))}
              entityType={form.constitution}
              state={identity}
              duplicateOf={duplicatePan}
            />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor={stateId}>State</Label>
                <StateSelect
                  id={stateId}
                  value={form.state}
                  onChange={(value) => setForm((f) => ({ ...f, state: value }))}
                  clearable
                />
              </div>
              <div className="space-y-2">
                <Label>PIN</Label>
                <Input
                  value={form.pin}
                  onChange={(e) => setForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, '') }))}
                  placeholder="400001"
                  maxLength={6}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Any additional notes about this client..."
                rows={2}
              />
            </div>
          </div>
        </ScrollArea>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEditing ? 'Update' : 'Add'} Client
          </Button>
        </DialogFooter>
      </DialogContent>
      <DuplicateClientWarning
        matches={duplicates}
        onCancel={() => setDuplicates([])}
        onConfirm={saveClient}
        confirmLabel={isEditing ? 'Save anyway' : 'Create anyway'}
      />
    </Dialog>
  );
}
