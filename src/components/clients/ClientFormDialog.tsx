import { useState, useId, useEffect, useMemo, type ReactNode } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { getUserFriendlyError } from '@/utils/errorMessages';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Building2, CalendarRange, IdCard, Loader2, Mail, MapPin, Phone, StickyNote, User, UserCheck, UserRound, Users } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ClientIdentityFields, identityFieldsFor, useDuplicatePan, useIdentityFields } from './ClientIdentityFields';
import { entityKind, identityFromClient, normaliseLlpin, normalisePan, registrationColumn } from '@/shared/clientIdentity';
import { StateSelect } from '@/components/shared/StateSelect';
import { AddressTypeToggle } from './AddressTypeToggle';
import { GstRegistrations, saveClientGstins } from './GstRegistrations';
import { ClientBranches, saveClientBranches, type ClientBranch } from './ClientBranches';
import { PanelGroup, ProfileFormShell, WorkspacePanel, type ProfileSectionDef } from './ProfileFormShell';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { OwnershipOverview } from './OwnershipOverview';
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
import type { TallyAccessState } from './TallyClientPrefill';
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
  /** 'registered' or 'head': which office the address is. */
  address_type?: string;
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
  /**
   * The Financial Statement Review settings of the same client: Branches, Auditor and Financial
   * periods. Edit Auditee supplies them; Add Client shows the same sections switched off until the client is saved, so both
   * forms are one screen.
   */
  extras?: ClientExtras;
  /** Runs after the client record is saved (Edit Auditee saves its own settings here). A failure is reported; the client stays saved. */
  afterSave?: (saved: SavedClient) => Promise<void>;
  /** The owner of the extra sections has unsaved edits of its own (they count towards the unsaved-changes guard). */
  extrasDirty?: boolean;
}

export interface ClientExtras {
  branches: ReactNode;
  auditor: ReactNode;
  periods: ReactNode;
}

export interface SavedClient {
  clientId: string;
  name: string;
  constitution: string;
  address: string;
  pan: string;
  /** The CIN or LLPIN, as kept in the client's one registration column. */
  cin: string;
  /** The category chosen (it is also the nature of business). */
  category: ClientCategorySelection;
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
  address_type: '',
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

type SectionId = 'general' | 'locations' | 'contacts' | 'ownership' | 'auditor' | 'periods' | 'notes';
const SECTION_DEFS: (Omit<ProfileSectionDef, 'id'> & { id: SectionId })[] = [
  { id: 'general', label: 'General details', group: 'Client master', icon: Building2 },
  { id: 'locations', label: 'Locations & branches', group: 'Client master', icon: MapPin },
  { id: 'contacts', label: 'Contacts', group: 'Client master', icon: UserRound },
  { id: 'ownership', label: 'Ownership & management', group: 'Client master', icon: Users },
  { id: 'auditor', label: 'Auditor assignment', group: 'Audit administration', icon: UserCheck },
  { id: 'periods', label: 'Financial periods', group: 'Audit administration', icon: CalendarRange },
  { id: 'notes', label: 'Internal notes', group: 'Additional settings', icon: StickyNote },
];

/** A comparable picture of everything the user can edit, to tell whether anything changed since the form opened. */
function snapshot(form: ClientFormData, category: ClientCategorySelection, llpin: string, tally: TallyAccessState, gstins: string[], branches: ClientBranch[] = []): string {
  return JSON.stringify({ form: { ...form, id: undefined }, category, llpin, tally, gstins, branches });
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

function Pending({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-3">
      {children && <div className="space-y-2 opacity-60" aria-disabled="true">{children}</div>}
      <p className="text-sm text-muted-foreground">Available after the client is saved.</p>
    </div>
  );
}

const PENDING_EXTRAS: ClientExtras = {
  // T-146: the branch list itself is part of this form (ClientBranches); nothing extra outside FSG
  branches: null,
  auditor: (
    <Pending>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select disabled><SelectTrigger aria-label="Audit firm"><SelectValue placeholder="Audit firm" /></SelectTrigger><SelectContent /></Select>
        <Select disabled><SelectTrigger aria-label="Partner"><SelectValue placeholder="Partner / Proprietor" /></SelectTrigger><SelectContent /></Select>
      </div>
    </Pending>
  ),
  periods: <Pending />,
};

/**
 * The one Add / Edit Client form, used from Settings > Clients and from Create Engagement.
 * Can pre-fill the client's details from Tally (read-only) when the user allows it.
 */
export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  onSuccess,
  onCreated,
  extras,
  afterSave,
  extrasDirty = false,
}: ClientFormDialogProps) {
  const { user } = useAuth();
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;
  const [saving, setSaving] = useState(false);
  const parts = extras ?? PENDING_EXTRAS;
  const [pendingGstins, setPendingGstins] = useState<string[]>([]);
  const [pendingBranches, setPendingBranches] = useState<ClientBranch[]>([]);
  const [form, setForm] = useState<ClientFormData>(emptyForm);
  const [category, setCategory] = useState<ClientCategorySelection>(emptyCategorySelection);
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[]>([]);
  const [errors, setErrors] = useState<FormErrors>({});
  const [tally, setTally] = useState<TallyAccessState>({ allowed: false, company: '' });
  const [tallyFilled, setTallyFilled] = useState<Set<TallyFilledField>>(new Set());
  const [active, setActive] = useState<SectionId>('general');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [baseline, setBaseline] = useState<string | null>(null);   // what the form held when it opened

  const isEditing = !!client?.id;

  // PAN, CIN and LLPIN. The clients table keeps a CIN or an LLPIN in its one `cin` column.
  const [llpin, setLlpin] = useState('');
  const identityValues = { pan: form.pan, cin: form.cin, llpin };
  const identity = useIdentityFields(identityValues, form.constitution);
  const resetIdentity = identity.reset;
  const saved = useMemo(() => identityFromClient(client ?? {}), [client]);
  const sections: ProfileSectionDef[] = SECTION_DEFS.map((d) => ({
    ...d,
    errors: d.id === 'general' ? [errors.name, errors.category].filter(Boolean).length + Object.values(identity.errors).filter(Boolean).length
      : d.id === 'locations' ? [errors.pin].filter(Boolean).length
      : d.id === 'contacts' ? [errors.contact_email].filter(Boolean).length
      : 0,
  }));
  const changed = (field: 'pan' | 'cin' | 'llpin') => !isEditing || identityValues[field] !== String(saved[field] ?? '');
  const duplicatePan = useDuplicatePan(form.pan, client?.id, open);

  useEffect(() => {
    if (!open) return;
    setCategory(parseClientCategory(client?.industry));
    setDuplicates([]);
    setErrors({});
    setPendingGstins([]);
    setPendingBranches([]);
    setTallyFilled(new Set());
    setActive('general');
    setDiscardOpen(false);
    setTally({ allowed: !!client?.tally_access, company: client?.tally_access ? client?.tally_company || '' : '' });
    resetIdentity();
    const numbers = identityFromClient(client ?? {});
    setLlpin(String(numbers.llpin ?? ''));
    const opened: ClientFormData = client ? {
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
        address_type: client.address_type || '',
        notes: client.notes || '',
      } : emptyForm;
    setForm(opened);
    setBaseline(snapshot(opened, parseClientCategory(client?.industry), String(numbers.llpin ?? ''), { allowed: !!client?.tally_access, company: client?.tally_access ? client?.tally_company || '' : '' }, []));
  }, [open, client, resetIdentity]);

  // Unsaved changes: the form now against how it opened (plus the extra sections' own flag).
  const dirty = baseline !== null && (snapshot(form, category, llpin, tally, pendingGstins, pendingBranches) !== baseline || extrasDirty);
  const requestClose = () => {
    if (dirty && !saving) setDiscardOpen(true);
    else onOpenChange(false);
  };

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
    // Open the first section that has a problem, so the message is in front of the user.
    const failing: SectionId | null = next.name || next.category || !identityOk ? 'general'
      : next.pin ? 'locations'
      : next.contact_email ? 'contacts'
      : null;
    if (failing) setActive(failing);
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

  const saveClient = async (duplicateReason?: string) => {
    setDuplicates([]);
    setSaving(true);
    try {
      // One main-process save (decision A1): manager or above and the client master checks, the same as on the Permanent File screen.
      // A saved number that was not changed is not checked again there, so an older client can still be edited.
      const registration = registrationColumn(entityKind(form.constitution), form.cin, llpin, client?.cin ?? null);
      const clientData = { name: form.name.trim(), constitution: form.constitution || 'company' };
      const master = {
        name: clientData.name,
        industry: formatClientCategory(category) || '',
        constitution: clientData.constitution,
        cin: registration || '',
        pan: normalisePan(form.pan) || '',
        address: form.address.trim(),
        state: form.state || '',
        pin: form.pin.trim(),
        address_type: form.address_type || '',
        contact_person: form.contact_person.trim(),
        contact_email: form.contact_email.trim(),
        contact_phone: form.contact_phone.trim(),
        // T-146: the reason given for creating a client that looks like an existing one is kept in the notes
        notes: [form.notes.trim(), duplicateReason ? `Created as a separate client: ${duplicateReason}` : ''].filter(Boolean).join('\n'),
        tally_access: tally.allowed ? 1 : 0,
        tally_company: tally.allowed && tally.company ? tally.company : '',
      };
      const api = window.electronAPI?.clients;
      if (!api) throw new Error('The client could not be saved: the desktop application is not available.');
      const result = await api.save({ clientId: isEditing && form.id ? form.id : null, master });
      if (!result.success) throw new Error((result as { error: string }).error);
      const createdId: string | null = isEditing ? null : (result as { data: { id: string } }).data.id;
      if (isEditing) {
        toast.success('Client updated');
      } else {
        if (createdId && pendingGstins.length) await saveClientGstins(createdId, pendingGstins, user?.id);
        if (createdId && pendingBranches.length) await saveClientBranches(createdId, pendingBranches, user?.id);
        toast.success('Client created');
        if (onCreated && createdId) onCreated(clientData.name, createdId);
      }

      if (afterSave) {
        const savedId = isEditing && form.id ? form.id : createdId;
        if (savedId) {
          try {
            await afterSave({
              clientId: savedId, name: clientData.name, constitution: clientData.constitution,
              address: form.address.trim(), pan: normalisePan(form.pan) || '', cin: registration || '', category,
            });
          } catch (afterError) {
            onSuccess?.();
            throw new Error(`The client was saved, but the rest was not: ${afterError instanceof Error ? afterError.message : String(afterError)}`);
          }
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

  const status = isEditing ? (
    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">Active</span>
  ) : (
    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">New</span>
  );
  const constitutionLabel = CONSTITUTION_TYPES.find((t) => t.value === form.constitution)?.label;

  return (
    <>
      <ProfileFormShell
        open={open}
        onOpenChange={(o) => { if (!o) requestClose(); }}
        title={isEditing ? 'Edit Client' : 'Add Client'}
        subtitle={[form.name || client?.name, constitutionLabel].filter(Boolean).join(' · ') || 'Enter the client details, or fetch them from Tally'}
        name={form.name}
        status={status}
        sections={sections}
        active={active}
        onActiveChange={(id) => setActive(id as SectionId)}
        footerNote={dirty ? <><span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" /> Unsaved changes</> : <><span className="text-destructive">*</span> Required fields</>}
        footer={
          <>
            <Button variant="outline" onClick={requestClose} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving || (isEditing && !dirty)}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {isEditing ? 'Save changes' : 'Add client'}
            </Button>
          </>
        }
      >
        <WorkspacePanel id="general" title="General details" description="Basic identity, classification, identification numbers and GST registrations of the client.">
          <PanelGroup>
            <div className="space-y-1.5">
              <Label htmlFor={fid('name')}>
                Legal / client name<Required />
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
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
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
              <div className={cn(errors.category && 'rounded-md ring-1 ring-destructive p-1')}>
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
            </div>
          </PanelGroup>
          <PanelGroup title="Identification & GST" hint="PAN, GST registrations, and the CIN or LLPIN that the constitution calls for.">
            {identityFieldsFor(form.constitution).some((f) => f !== 'pan') && (
              <ClientIdentityFields
                values={{ pan: form.pan, cin: form.cin, llpin }}
                onChange={(field, value) => (field === 'llpin' ? setLlpin(value) : update(field, value))}
                entityType={form.constitution}
                fields={identityFieldsFor(form.constitution).filter((f) => f !== 'pan')}
                state={identity}
                marks={{ cin: <FromTally show={fromTally('cin')} /> }}
                className="grid grid-cols-2 gap-4"
              />
            )}
            <GstRegistrations
              clientId={isEditing ? client?.id : null}
              pending={pendingGstins}
              onPendingChange={setPendingGstins}
              pan={form.pan}
              leading={
                <ClientIdentityFields
                  values={{ pan: form.pan, cin: form.cin, llpin }}
                  onChange={(field, value) => (field === 'llpin' ? setLlpin(value) : update(field, value))}
                  entityType={form.constitution}
                  fields={['pan']}
                  state={identity}
                  duplicateOf={duplicatePan}
                  marks={{ pan: <FromTally show={fromTally('pan')} /> }}
                  className="block"
                />
              }
            />
          </PanelGroup>
        </WorkspacePanel>

        <WorkspacePanel id="locations" title="Locations & branches" description="The client's registered or head office, and its branches.">
          <PanelGroup title="Office address">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={fid('address')}>Address<FromTally show={fromTally('address')} /></Label>
                <AddressTypeToggle value={form.address_type || ''} onChange={(v) => update('address_type', v)} />
              </div>
              <Textarea
                id={fid('address')}
                value={form.address}
                onChange={(e) => update('address', e.target.value)}
                placeholder="123 Business Park, Mumbai"
                rows={3}
                className="resize-none"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={fid('state')}>State<FromTally show={fromTally('state')} /></Label>
                <StateSelect id={fid('state')} value={form.state} onChange={(value) => update('state', value)} clearable />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={fid('pin')}>PIN code<FromTally show={fromTally('pin')} /></Label>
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
          </PanelGroup>
          <PanelGroup title="Branches">
            <ClientBranches
              clientId={isEditing ? form.id : null}
              pending={pendingBranches}
              onPendingChange={setPendingBranches}
            />
            {parts.branches}
          </PanelGroup>
        </WorkspacePanel>

        <WorkspacePanel id="contacts" title="Contacts" description="The primary contact for this client.">
          <PanelGroup>
            <div className="space-y-1.5">
              <Label htmlFor={fid('person')}>Contact person</Label>
              <IconInput
                icon={User}
                id={fid('person')}
                value={form.contact_person}
                onChange={(e) => update('contact_person', e.target.value)}
                placeholder="Enter contact person"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={fid('email')}>Email address<FromTally show={fromTally('contact_email')} /></Label>
                <IconInput
                  icon={Mail}
                  id={fid('email')}
                  type="email"
                  value={form.contact_email}
                  onChange={(e) => update('contact_email', e.target.value)}
                  placeholder="name@company.com"
                  aria-invalid={!!errors.contact_email}
                  className={errors.contact_email ? 'border-destructive' : undefined}
                />
                <FieldError message={errors.contact_email} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={fid('phone')}>Phone number<FromTally show={fromTally('contact_phone')} /></Label>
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
          </PanelGroup>
        </WorkspacePanel>

        <WorkspacePanel id="ownership" title="Ownership & management" description="Directors, shareholders, partners and authorised representatives, as they apply to this constitution.">
          <OwnershipOverview clientId={isEditing ? client?.id : null} constitution={form.constitution} />
        </WorkspacePanel>

        <WorkspacePanel id="auditor" title="Auditor assignment" description="The audit firm and partner responsible for this client.">
          {parts.auditor}
        </WorkspacePanel>

        <WorkspacePanel id="periods" title="Financial periods" description="Financial years from this client's engagements. Locking and unlocking stays on the Master page.">
          {parts.periods}
        </WorkspacePanel>

        <WorkspacePanel id="notes" title="Internal notes" description="Optional, for your team only.">
          <div className="space-y-1.5">
            <Label htmlFor={fid('notes')}>Notes</Label>
            <Textarea
              id={fid('notes')}
              value={form.notes}
              onChange={(e) => update('notes', e.target.value)}
              placeholder="Any additional notes about this client..."
              rows={8}
              className="resize-none"
            />
          </div>
        </WorkspacePanel>
      </ProfileFormShell>

      <ConfirmDialog
        open={discardOpen}
        tone="danger"
        title="Discard unsaved changes?"
        description="You have changes that have not been saved. If you close now, they will be lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => { setDiscardOpen(false); onOpenChange(false); }}
        onCancel={() => setDiscardOpen(false)}
      />
      <DuplicateClientWarning
        matches={duplicates}
        onCancel={() => setDuplicates([])}
        onConfirm={(reason) => saveClient(reason)}
        askReason={!isEditing}
        confirmLabel={isEditing ? 'Save anyway' : 'Create anyway'}
      />
    </>
  );
}
