// "Complete client details" (T-116): asked when a client is opened (an engagement is chosen or switched) and its
// PAN is missing or invalid; a company or LLP without a valid CIN / LLPIN is then offered that box too, as an
// optional second part. At most once per client in a session.
// It saves through the ordinary client update and never blocks anything unless BLOCK_UNTIL_PAN_ENTERED is on.
import * as React from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getUserFriendlyError } from '@/utils/errorMessages';
import {
  BLOCK_UNTIL_PAN_ENTERED, PAN_PATTERN, identityFromClient, missingIdentity, normalisePan, registrationColumn, entityKind,
} from '@/shared/clientIdentity';
import { ClientIdentityFields, useIdentityFields, type IdentityValues } from './ClientIdentityFields';

export interface PromptClient {
  id: string;
  name: string;
  constitution: string | null;
  pan: string | null;
  cin: string | null;
}

const db = () => getSQLiteClient();

export function needsClientDetails(client: PromptClient): boolean {
  return missingIdentity(client).pan;
}

export function ClientDetailsForm({
  client, onSaved, onLater, blocking = BLOCK_UNTIL_PAN_ENTERED, save,
}: {
  client: PromptClient;
  onSaved: () => void;
  onLater: () => void;
  blocking?: boolean;
  save: (values: { pan: string; cin?: string | null }) => Promise<void>;
}) {
  const kind = entityKind(client.constitution);
  const initial = React.useMemo(() => identityFromClient(client), [client]);
  const [values, setValues] = React.useState<IdentityValues>({ pan: normalisePan(initial.pan), cin: String(initial.cin ?? ''), llpin: String(initial.llpin ?? '') });
  const state = useIdentityFields(values, client.constitution ?? '');
  const [saving, setSaving] = React.useState(false);
  const missing = React.useMemo(() => missingIdentity(client), [client]);
  const second = kind === 'company' && missing.cin ? 'cin' : kind === 'llp' && missing.llpin ? 'llpin' : null;
  const mustWait = blocking && !PAN_PATTERN.test(normalisePan(client.pan));

  const onChange = (field: keyof IdentityValues, value: string) => setValues((v) => ({ ...v, [field]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    // An old, unchanged number in the optional box does not stop the PAN from being saved.
    const changedSecond = second && values[second] !== String(initial[second] ?? '') ? [second] as const : [];
    if (!state.submit(['pan', ...changedSecond])) return;
    setSaving(true);
    try {
      await save({
        pan: normalisePan(values.pan),
        ...(changedSecond.length ? { cin: registrationColumn(kind, values.cin, values.llpin, client.cin) } : {}),
      });
      onSaved();
    } catch (error) {
      toast.error(getUserFriendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <p className="text-sm font-medium text-foreground" data-testid="client-details-name">{client.name}</p>
      <ClientIdentityFields values={values} onChange={onChange} entityType={client.constitution ?? ''} state={state} fields={['pan']} className="grid gap-4" />
      {second && (
        <fieldset className="space-y-2 border-t border-border pt-3">
          <legend className="sr-only">{second === 'cin' ? 'Corporate Identity Number' : 'LLP Identification Number'}</legend>
          <p className="text-xs text-muted-foreground">Optional: add the {second === 'cin' ? 'CIN' : 'LLPIN'} of this {kind === 'llp' ? 'LLP' : 'company'}.</p>
          <ClientIdentityFields values={values} onChange={onChange} entityType={client.constitution ?? ''} state={state} fields={[second]} className="grid gap-4" />
        </fieldset>
      )}
      <DialogFooter className="gap-2">
        {!mustWait && <Button type="button" variant="outline" onClick={onLater}>Remind me later</Button>}
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

/** True while the user is typing somewhere or another dialog is open: the pop-up waits. */
function busy(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes((el as HTMLInputElement).type)))) return true;
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], .modal-backdrop'));
}

export function ClientDetailsPrompt() {
  const { user } = useAuth();
  const { currentEngagement, refreshEngagements } = useEngagement();
  const clientId = currentEngagement?.client_id ?? null;
  const asked = React.useRef(new Set<string>());
  const [client, setClient] = React.useState<PromptClient | null>(null);

  // A new sign-in is a new session.
  React.useEffect(() => { asked.current = new Set(); setClient(null); }, [user?.id]);

  React.useEffect(() => {
    setClient((open) => (open && open.id !== clientId ? null : open));
    if (!user || !clientId || asked.current.has(clientId)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      const { data, error } = await (db().from('clients').select('id, name, constitution, pan, cin').eq('id', clientId).maybeSingle() as Promise<{ data: PromptClient | null; error: unknown }>);
      if (cancelled || error || !data || !needsClientDetails(data)) return;
      const show = () => {
        if (cancelled) return;
        if (busy()) { timer = setTimeout(show, 1000); return; }
        asked.current.add(data.id);
        setClient(data);
      };
      // A moment for the screen just opened to settle (and for any dialog of its own to appear first).
      timer = setTimeout(show, 600);
    })().catch((error) => console.warn('Client details check failed', error));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [user, clientId]);

  if (!client) return null;
  const blocking = BLOCK_UNTIL_PAN_ENTERED && !PAN_PATTERN.test(normalisePan(client.pan));
  const close = () => setClient(null);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !blocking) close(); }}>
      <DialogContent className="max-w-md" data-testid="client-details-prompt">
        <DialogHeader>
          <DialogTitle>Complete client details</DialogTitle>
          <DialogDescription>Some identity numbers of this client are missing.</DialogDescription>
        </DialogHeader>
        <ClientDetailsForm
          key={client.id}
          client={client}
          onLater={close}
          onSaved={() => { toast.success('Client updated'); close(); void refreshEngagements(); }}
          save={async (values) => {
            const { error } = await db().from('clients').update(values).eq('id', client.id).execute();
            if (error) throw error;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
