import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useEngagement } from '@/contexts/EngagementContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagementEntries } from '@/hooks/useEngagementEntries';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseJsonValue } from '@/integrations/sqlite/values';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { misstatementTotals, type MisstatementEntry } from '@/lib/misstatements';
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField';
import { misstatementPlace, shortText } from '@/lib/recordEvidence';
import { formatDisplayDate } from '@/utils/displayDate.js';

const AREAS = ['Revenue', 'Expenses', 'Inventory', 'Receivables', 'Payables', 'Fixed Assets', 'Cash', 'Equity', 'Other'];
const TYPES: Array<[MisstatementEntry['type'], string]> = [['factual', 'Factual'], ['judgmental', 'Judgmental'], ['projected', 'Projected']];
const EMPTY = { description: '', fsArea: '', type: 'factual' as MisstatementEntry['type'], amount: '', adjusted: false, reason: '' };

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function Misstatements() {
  const { currentEngagement } = useEngagement();
  if (!currentEngagement) {
    return <p className="py-10 text-center text-muted-foreground">Select an engagement to see its misstatements.</p>;
  }
  return (
    <EngagementMisstatements
      key={currentEngagement.id}
      engagementId={currentEngagement.id}
      closed={Boolean(currentEngagement.closed_at)}
    />
  );
}

/** Overall materiality saved on the Materiality screen for this engagement; 0 when none is saved. */
function useOverallMateriality(engagementId: string) {
  const [amount, setAmount] = useState(0);
  useEffect(() => {
    void getSQLiteClient()
      .from('materiality_risk_assessment')
      .select('materiality_state')
      .eq('engagement_id', engagementId)
      .maybeSingle()
      .then(({ data }: { data: unknown }) => {
        const row = data as { materiality_state?: unknown } | null;
        const state = parseJsonValue<{ omAmount?: number }>(row?.materiality_state, {});
        setAmount(Number(state.omAmount) || 0);
      });
  }, [engagementId]);
  return amount;
}

function EngagementMisstatements({ engagementId, closed }: { engagementId: string; closed: boolean }) {
  const { entries, loading, failed, save, remove } = useEngagementEntries<MisstatementEntry>(engagementId, 'misstatement');
  const materiality = useOverallMateriality(engagementId);
  const { role } = useAuth();
  const canDelete = role === 'admin' || role === 'partner' || role === 'manager';
  // null: dialog shut. key '' : a new record.
  const [editing, setEditing] = useState<{ key: string; form: typeof EMPTY } | null>(null);
  const [saving, setSaving] = useState(false);
  const totals = misstatementTotals(entries.map((entry) => entry.value));
  const form = editing?.form ?? EMPTY;
  const amount = Number(form.amount);
  const complete = form.description.trim() && form.fsArea && Number.isFinite(amount) && amount > 0;
  const change = (patch: Partial<typeof EMPTY>) => setEditing((current) => current && { ...current, form: { ...current.form, ...patch } });

  const submit = async () => {
    if (!editing || !complete) return;
    setSaving(true);
    const saved = await save(editing.key || crypto.randomUUID(), {
      description: form.description.trim(),
      fsArea: form.fsArea,
      type: form.type,
      amount,
      adjusted: form.adjusted,
      reason: form.adjusted ? '' : form.reason.trim(),
    }, `${form.fsArea} ${rupees(amount)}, ${form.adjusted ? 'adjusted' : 'unadjusted'}: ${form.description.trim()}`);
    setSaving(false);
    if (saved) setEditing(null);
  };

  const cards: Array<[string, string, string]> = [
    ['Total identified', rupees(totals.total), `${entries.length} recorded`],
    ['Adjusted', rupees(totals.adjusted), 'Corrected by management'],
    ['Unadjusted', rupees(totals.unadjusted), 'Not corrected'],
    [
      'Unadjusted against overall materiality',
      materiality ? `${((totals.unadjusted / materiality) * 100).toFixed(1)}%` : 'Not set',
      materiality ? `Overall materiality ${rupees(materiality)}` : 'Save materiality for this engagement first',
    ],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Misstatements</h1>
          <p className="mt-1 text-muted-foreground">Misstatements recorded for this engagement. Totals add every amount; they are not netted.</p>
        </div>
        <Button className="gap-2" disabled={closed || failed} onClick={() => setEditing({ key: '', form: EMPTY })}>
          <Plus className="h-4 w-4" />
          Add Misstatement
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([title, value, note]) => (
          <div key={title} className="audit-card">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{note}</p>
          </div>
        ))}
      </div>

      <div className="audit-card overflow-x-auto p-0">
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>Description</TableHead>
              <TableHead>FS area</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last changed</TableHead>
              <TableHead className="w-36">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {loading ? 'Loading…' : failed ? 'The saved records could not be loaded.' : 'No misstatements recorded.'}
                </TableCell>
              </TableRow>
            ) : entries.map(({ id, key, value, updatedAt }) => (
              <TableRow key={key}>
                <TableCell>
                  <p className="font-medium text-foreground">{value.description}</p>
                  {value.reason ? <p className="mt-1 text-xs text-muted-foreground">Reason not adjusted: {value.reason}</p> : null}
                </TableCell>
                <TableCell>{value.fsArea}</TableCell>
                <TableCell className="capitalize">{value.type}</TableCell>
                <TableCell className="text-right font-mono">{rupees(Number(value.amount) || 0)}</TableCell>
                <TableCell>{value.adjusted ? 'Adjusted' : 'Unadjusted'}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{updatedAt ? formatDisplayDate(updatedAt) : ''}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    {/* T-141: the misstatement's supporting files from the Evidence Vault. */}
                    <EvidenceLinksField
                      compact
                      place={misstatementPlace(id)}
                      engagementId={engagementId}
                      readOnly={closed}
                      label={`Evidence for ${shortText(value.description)}`}
                      dialogTitle="Attach files to this misstatement"
                    />
                    <Button
                      variant="ghost" size="icon" disabled={closed} aria-label={`Edit ${value.description}`}
                      onClick={() => setEditing({ key, form: { ...EMPTY, ...value, amount: String(value.amount), reason: value.reason || '' } })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {canDelete ? (
                      <Button
                        variant="ghost" size="icon" disabled={closed} aria-label={`Delete ${value.description}`}
                        onClick={() => {
                          if (window.confirm(`Delete this misstatement?\n\n${value.description}`)) {
                            void remove(key, `${value.fsArea} ${rupees(Number(value.amount) || 0)}: ${value.description}`);
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing?.key ? 'Edit misstatement' : 'Add misstatement'}</DialogTitle>
            <DialogDescription>Record a misstatement identified during the audit.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="ms-description">Description</Label>
              <Textarea id="ms-description" rows={3} value={form.description} onChange={(e) => change({ description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>FS area</Label>
                <Select value={form.fsArea} onValueChange={(fsArea) => change({ fsArea })}>
                  <SelectTrigger aria-label="FS area"><SelectValue placeholder="Select area" /></SelectTrigger>
                  <SelectContent>{AREAS.map((area) => <SelectItem key={area} value={area}>{area}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={(type) => change({ type: type as MisstatementEntry['type'] })}>
                  <SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger>
                  <SelectContent>{TYPES.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ms-amount">Amount (₹)</Label>
              <Input id="ms-amount" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => change({ amount: e.target.value })} />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="ms-adjusted">Adjusted by management</Label>
              <Switch id="ms-adjusted" checked={form.adjusted} onCheckedChange={(adjusted) => change({ adjusted })} />
            </div>
            {form.adjusted ? null : (
              <div className="space-y-2">
                <Label htmlFor="ms-reason">Reason not adjusted</Label>
                <Textarea id="ms-reason" rows={2} value={form.reason} onChange={(e) => change({ reason: e.target.value })} />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={!complete || saving} onClick={() => void submit()}>{editing?.key ? 'Save' : 'Add'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
