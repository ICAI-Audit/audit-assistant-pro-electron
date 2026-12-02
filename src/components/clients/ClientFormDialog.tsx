import { useState, useId, useEffect, useMemo, type ReactNode } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { getUserFriendlyError } from '@/utils/errorMessages';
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
import { Building2, IdCard, Loader2, Mail, Phone, StickyNote, User, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ClientIdentityFields, useDuplicatePan, useIdentityFields } from './ClientIdentityFields';
import { entityKind, identityFromClient, normaliseLlpin, normalisePan, registrationColumn } from '@/shared/clientIdentity';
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
import { TallyClientPrefill, type TallyAccessState } from './TallyClientPrefill';
import {
  applyTallyProfile,
  missingTallyFields,
  TALLY_FIELD_LABELS,
  type TallyCompanyProfile,
  type TallyFilledField,
} from '@/lib/clientTally';

const db = getSQLiteClient();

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
  tally_access?: number | boolean | null;
  tally_company?: string | null;
}

interface ClientFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The client to edit; leave empty to add a new client. */
  client?: ClientFormData | null;
  onSuccess?: () => void;
  /** Called after a new client is added, with its name and id (e.g. to select it in a picker). */
  onCreated?: (clientName: string, clientId: string) => void;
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

type FormErrors = Partial<Record<'name' | 'category' | 'contact_email' | 'pin', string>>;

function FromTally({ show }: { show: boolean }) {
  return show ? (
    <span className="ml-2 inline-flex items-center rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
      from Tally
    </span>
  ) : null;
}

function Required() {
  return <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>;
}

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-xs text-destructive">{message}</p> : null;
}

function Section({ icon: Icon, title, hint, children }: { icon: typeof User; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-tight">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Input with a small leading icon. */
function IconInput({ icon: Icon, className, ...props }: React.ComponentProps<typeof Input> & { icon: typeof User }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input className={cn('pl-9', className)} {...props} />
    </div>
  );
}

/**
 * The one Add / Edit Client form, used from Admin Settings > Clients and from Create Engagement.
 * Can pre-fill the client's details from Tally (read-only) when the user allows it.
 */
export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  onSuccess,
  onCreated,
}: ClientFormDialogProps) {
  const { user } = useAuth();
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ClientFormData>(emptyForm);
  const [category, setCategory] = useState<ClientCategorySelection>(emptyCategorySelection);
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[]>([]);
  const [errors, setErrors] = useState<FormErrors>({});
  const [tally, setTally] = useState<TallyAccessState>({ allowed: false, company: '' });
  const [tallyFilled, setTallyFilled] = useState<Set<TallyFilledField>>(new Set());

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
    if (!open) return;
    setCategory(parseClientCategory(client?.industry));
    setDuplicates([]);
    setErrors({});
    setTallyFilled(new Set());
    setTally({ allowed: !!client?.tally_access, company: client?.tally_access ? client?.tally_company || '' : '' });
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
  }, [open, client, resetIdentity]);

  const update = <K extends keyof ClientFormData>(field: K, value: ClientFormData[K]) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (field in errors) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  // Returns the labels of the details the Tally company leaves blank, for the Tally panel to show.
  const handleTallyProfile = (profile: TallyCompanyProfile): string[] => {
    const { form: next, filled } = applyTallyProfile(form, profile);
    // Tally holds one registration number; an LLP's belongs in the LLPIN box.
    if (entityKind(next.constitution) === 'llp' && next.cin) {
      setLlpin(normaliseLlpin(next.cin));
      next.cin = '';
    }
    setForm((f) => ({ ...f, ...next }));
    setErrors({});
    setTallyFilled(new Set(filled));
    const missing = missingTallyFields(filled).map((f) => TALLY_FIELD_LABELS[f]);
    if (filled.length) {
      toast.success(`Filled from Tally: ${filled.map((f) => TALLY_FIELD_LABELS[f]).join(', ')}`);
    } else {
      toast.warning('Tally holds none of these details for this company. Enter them below.');
    }
    return missing;
  };
  const fromTally = (f: TallyFilledField) => tally.allowed && tallyFilled.has(f);

  const validateForm = (): boolean => {
    const next: FormErrors = {};
    if (!form.name.trim()) next.name = 'Client name is required';
    // Category is required for a new client; older clients saved without one can still be edited.
    const categoryError = validateClientCategory(category, !isEditing);
    if (categoryError) next.category = categoryError;
    if (form.pin && !/^\d{6}$/.test(form.pin)) next.pin = 'PIN should be 6 digits';
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) {
      next.contact_email = 'Enter a valid email address';
    }
    setErrors(next);
    // PAN is required for a new client; on an edit only the numbers that were changed are checked.
    const identityOk = identity.submit((['pan', 'cin', 'llpin'] as const).filter(changed));
    const first = Object.values(next).find(Boolean);
    if (first) {
      toast.error(first);
      return false;
    }
    return identityOk;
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
        tally_access: tally.allowed ? 1 : 0,
        tally_company: tally.allowed && tally.company ? tally.company : null,
      };

      if (isEditing && form.id) {
        const { error } = await db.from('clients').update(clientData).eq('id', form.id).execute();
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
        const { data: inserted, error } = await db
          .from('clients')
          .insert({ ...clientData, created_by: user?.id })
          .execute();
        if (error) throw error;
        const created = Array.isArray(inserted) ? inserted[0] : inserted;
        toast.success('Client created');
        if (onCreated) {
          if (!created) throw new Error('Failed to create client (no data returned)');
          onCreated(created.name, created.id);
        }
      }

      onSuccess?.();
      onOpenChange(false);
    } catch (error) {
      toast.error(getUserFriendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] gap-0 p-0 overflow-hidden">
        <DialogHeader className="border-b px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0 text-left">
              <DialogTitle>{isEditing ? 'Edit Client' : 'Add New Client'}</DialogTitle>
              <DialogDescription className="truncate">
                {isEditing
                  ? `Update the details of ${client?.name || 'this client'}`
                  : 'Enter the client details, or fetch them from Tally'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <ScrollArea className="max-h-[calc(92vh-170px)]">
          <div className="space-y-6 px-6 py-5">
            <TallyClientPrefill value={tally} onChange={setTally} onProfile={handleTallyProfile} />

            <Section icon={Building2} title="Basic details">
              <div className="space-y-2">
                <Label htmlFor={fid('name')}>
                  Client Name<Required />
                  <FromTally show={fromTally('name')} />
                </Label>
                <Input
                  id={fid('name')}
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="ABC Corporation Ltd"
                  aria-invalid={!!errors.name}
                  className={errors.name ? 'border-destructive' : undefined}
                  autoFocus
                />
                <FieldError message={errors.name} />
              </div>
              <div className="grid gap-4">
                <div className="space-y-2">
                  <Label htmlFor={fid('constitution')}>
                    Constitution<Required />
                    <FromTally show={fromTally('constitution')} />
                  </Label>
                  <Select value={form.constitution} onValueChange={(value) => update('constitution', value)}>
                    <SelectTrigger id={fid('constitution')}>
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
              </div>
              <div className={cn('rounded-lg border p-3', errors.category ? 'border-destructive' : 'border-border')}>
                <ClientCategoryPicker
                  value={category}
                  onChange={(v) => {
                    setCategory(v);
                    if (errors.category) setErrors((e) => ({ ...e, category: undefined }));
                  }}
                  required={!isEditing}
                />
                <FieldError message={errors.category} />
              </div>
            </Section>

            <div className="border-t" />

            <Section icon={IdCard} title="Registration & location" hint="Used on reports, letters and statutory forms">
              <ClientIdentityFields
                values={{ pan: form.pan, cin: form.cin, llpin }}
                onChange={(field, value) => (field === 'llpin' ? setLlpin(value) : update(field, value))}
                entityType={form.constitution}
                state={identity}
                duplicateOf={duplicatePan}
                marks={{ pan: <FromTally show={fromTally('pan')} />, cin: <FromTally show={fromTally('cin')} /> }}
              />
              <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
                <div className="space-y-2">
                  <Label htmlFor={fid('state')}>State<FromTally show={fromTally('state')} /></Label>
                  <StateSelect id={fid('state')} value={form.state} onChange={(value) => update('state', value)} clearable />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fid('pin')}>PIN<FromTally show={fromTally('pin')} /></Label>
                  <Input
                    id={fid('pin')}
                    value={form.pin}
                    onChange={(e) => update('pin', e.target.value.replace(/\D/g, ''))}
                    placeholder="400001"
                    inputMode="numeric"
                    maxLength={6}
                    aria-invalid={!!errors.pin}
                    className={errors.pin ? 'border-destructive' : undefined}
                  />
                  <FieldError message={errors.pin} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor={fid('address')}>Address<FromTally show={fromTally('address')} /></Label>
                <Textarea
                  id={fid('address')}
                  value={form.address}
                  onChange={(e) => update('address', e.target.value)}
                  placeholder="123 Business Park, Mumbai"
                  rows={2}
                  className="resize-none"
                />
              </div>
            </Section>

            <div className="border-t" />

            <Section icon={UserRound} title="Contact">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor={fid('person')}>Contact Person</Label>
                  <IconInput
                    icon={User}
                    id={fid('person')}
                    value={form.contact_person}
                    onChange={(e) => update('contact_person', e.target.value)}
                    placeholder="John Doe"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fid('email')}>Contact Email<FromTally show={fromTally('contact_email')} /></Label>
                  <IconInput
                    icon={Mail}
                    id={fid('email')}
                    type="email"
                    value={form.contact_email}
                    onChange={(e) => update('contact_email', e.target.value)}
                    placeholder="john@abc.com"
                    aria-invalid={!!errors.contact_email}
                    className={errors.contact_email ? 'border-destructive' : undefined}
                  />
                  <FieldError message={errors.contact_email} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fid('phone')}>Phone Number<FromTally show={fromTally('contact_phone')} /></Label>
                  <IconInput
                    icon={Phone}
                    id={fid('phone')}
                    type="tel"
                    value={form.contact_phone}
                    onChange={(e) => update('contact_phone', e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>
            </Section>

            <div className="border-t" />

            <Section icon={StickyNote} title="Notes" hint="Optional, for your team only">
              <Textarea
                value={form.notes}
                onChange={(e) => update('notes', e.target.value)}
                placeholder="Any additional notes about this client..."
                rows={2}
                className="resize-none"
              />
            </Section>
          </div>
        </ScrollArea>

        <DialogFooter className="items-center border-t bg-muted/30 px-6 py-4 sm:justify-between">
          <p className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">
            <span className="text-destructive">*</span> Required fields
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {isEditing ? 'Save Changes' : 'Add Client'}
            </Button>
          </div>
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
