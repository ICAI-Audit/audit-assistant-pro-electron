// The PAN, CIN and LLPIN boxes shared by the client forms and the "Complete client details" pop-up (T-116).
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { LlpinInput } from '@/components/shared/LlpinInput';
import {
  CIN_LENGTH, PAN_LENGTH, PAN_PATTERN, entityKind, normaliseCin, normalisePan, validateClientIdentity,
  type IdentityField,
} from '@/shared/clientIdentity';

export interface IdentityValues {
  pan: string;
  cin: string;
  llpin: string;
}

export interface IdentityFieldState {
  /** Errors to show now (after a field was left, or after Save). */
  errors: Partial<Record<IdentityField, string>>;
  warnings: Partial<Record<IdentityField, string>>;
  /** `next` is where the focus goes: a click on a button does not move the layout under the pointer. */
  onBlur: (field: IdentityField, next?: Element | null) => void;
  /** Validates everything, shows the errors, focuses the first invalid box and says whether saving may go on. */
  submit: (only?: readonly IdentityField[]) => boolean;
  refs: Record<IdentityField, React.RefObject<HTMLInputElement>>;
  reset: () => void;
}

const ORDER: readonly IdentityField[] = ['pan', 'cin', 'llpin'];

export function useIdentityFields(values: IdentityValues, entityType: string): IdentityFieldState {
  const [shown, setShown] = React.useState<Partial<Record<IdentityField, boolean>>>({});
  const pan = React.useRef<HTMLInputElement>(null);
  const cin = React.useRef<HTMLInputElement>(null);
  const llpin = React.useRef<HTMLInputElement>(null);
  const refs = React.useMemo(() => ({ pan, cin, llpin }), []);
  const result = validateClientIdentity({ ...values, entityType });
  const errors: IdentityFieldState['errors'] = {};
  for (const field of ORDER) if (shown[field] && result.errors[field]) errors[field] = result.errors[field];
  const onBlur = React.useCallback((field: IdentityField, next?: Element | null) => {
    if (next?.tagName !== 'BUTTON') setShown((s) => ({ ...s, [field]: true }));
  }, []);
  const reset = React.useCallback(() => setShown({}), []);
  const submit = (only: readonly IdentityField[] = ORDER) => {
    setShown(Object.fromEntries(only.map((field) => [field, true])));
    const first = ORDER.find((field) => only.includes(field) && result.errors[field]);
    if (first) refs[first].current?.focus();
    return !first;
  };
  return { errors, warnings: result.warnings, onBlur, submit, refs, reset };
}

function Message({ id, tone, children }: { id: string; tone: 'error' | 'warning'; children: React.ReactNode }) {
  return (
    <p id={id} role={tone === 'error' ? 'alert' : 'status'} className={tone === 'error' ? 'text-xs text-destructive' : 'text-xs text-warning-ink'}>
      {children}
    </p>
  );
}

interface FieldsProps {
  values: IdentityValues;
  onChange: (field: IdentityField, value: string) => void;
  entityType: string;
  state: IdentityFieldState;
  /** Which boxes to draw; by default PAN and those of the entity type. */
  fields?: readonly IdentityField[];
  className?: string;
  /** Name of another client that has this PAN; a warning only. */
  duplicateOf?: string | null;
  /** Extra words after a label (for example "from Tally"). */
  marks?: Partial<Record<IdentityField, React.ReactNode>>;
}

/** The name of another client with the same PAN, looked up while a client form is open. */
export function useDuplicatePan(pan: string, selfId: string | undefined, active: boolean): string | null {
  const [clients, setClients] = React.useState<{ id: string; name: string; pan: string | null }[]>([]);
  React.useEffect(() => {
    if (!active) return;
    let cancelled = false;
    Promise.resolve(getSQLiteClient().from('clients').select('id, name, pan').execute())
      .then(({ data }: { data: typeof clients | null }) => { if (!cancelled) setClients(data ?? []); })
      .catch((error: unknown) => console.warn('Duplicate PAN check failed', error));
    return () => { cancelled = true; };
  }, [active]);
  const wanted = normalisePan(pan);
  if (!PAN_PATTERN.test(wanted)) return null;
  return clients.find((c) => c.id !== selfId && normalisePan(c.pan) === wanted)?.name ?? null;
}

/** The boxes shown for an entity type: CIN for companies, LLPIN for LLPs, both (optional) when the type is unknown. */
export function identityFieldsFor(entityType: string): IdentityField[] {
  const kind = entityKind(entityType);
  if (kind === 'company') return ['pan', 'cin'];
  if (kind === 'llp') return ['pan', 'llpin'];
  return kind === 'unknown' ? ['pan', 'cin', 'llpin'] : ['pan'];
}

export function ClientIdentityFields({ values, onChange, entityType, state, fields, className, duplicateOf, marks }: FieldsProps) {
  const uid = React.useId();
  const shown = fields ?? identityFieldsFor(entityType);
  const field = (name: IdentityField, label: React.ReactNode, control: (props: React.ComponentProps<'input'>) => React.ReactNode) => {
    if (!shown.includes(name)) return null;
    const error = state.errors[name];
    const warning = error ? undefined : [
      name === 'pan' && duplicateOf ? `A client with this PAN already exists: ${duplicateOf}` : '',
      state.warnings[name] ?? '',
    ].filter(Boolean).join(' ') || undefined;
    const id = `${uid}-${name}`;
    const noteId = error || warning ? `${id}-note` : undefined;
    return (
      <div className="min-w-0 space-y-2" key={name}>
        <Label htmlFor={id}>{label}</Label>
        {control({
          id,
          'data-testid': `client-${name}`,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': noteId,
          className: error ? 'border-destructive' : undefined,
          onBlur: (event: React.FocusEvent) => state.onBlur(name, event.relatedTarget),
        } as React.ComponentProps<'input'>)}
        {error && <Message id={noteId!} tone="error">{error}</Message>}
        {warning && <Message id={noteId!} tone="warning">{warning}</Message>}
      </div>
    );
  };

  return (
    <div className={className ?? 'grid grid-cols-2 gap-4'}>
      {field('pan', <>PAN <span aria-hidden="true">*</span>{marks?.pan}</>, (props) => (
        <Input {...props} ref={state.refs.pan} required value={values.pan} placeholder="ABCDE1234F" maxLength={PAN_LENGTH}
          autoComplete="off" spellCheck={false}
          onChange={(e) => onChange('pan', normalisePan(e.target.value))}
          onPaste={(e) => { e.preventDefault(); onChange('pan', normalisePan(e.clipboardData.getData('text')).slice(0, PAN_LENGTH)); }} />
      ))}
      {field('cin', <>CIN{marks?.cin}</>, (props) => (
        <Input {...props} ref={state.refs.cin} value={values.cin} placeholder="U12345MH2020PLC123456" maxLength={CIN_LENGTH}
          autoComplete="off" spellCheck={false}
          onChange={(e) => onChange('cin', normaliseCin(e.target.value))}
          onPaste={(e) => { e.preventDefault(); onChange('cin', normaliseCin(e.clipboardData.getData('text')).slice(0, CIN_LENGTH)); }} />
      ))}
      {field('llpin', 'LLPIN', (props) => (
        <LlpinInput {...props} ref={state.refs.llpin} value={values.llpin} onChange={(v) => onChange('llpin', v)} />
      ))}
    </div>
  );
}
