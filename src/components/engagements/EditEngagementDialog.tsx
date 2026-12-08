import { useEffect, useState } from 'react';
import { useFinancialYears } from '@/hooks/useFinancialYears';
import { usePartners } from '@/hooks/usePartners';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { ENGAGEMENT_TYPES, engagementTypeLabel, toSentenceCase } from './engagementOptions';

export interface EditableEngagement {
  id: string;
  name: string;
  client_name: string;
  engagement_type: string;
  financial_year: string;
  signing_partner_id?: string | null;
}

export interface EngagementEdits {
  name: string;
  engagement_type: string;
  financial_year: string;
  /** T-146: the signing partner (partners.id); null = not chosen. */
  signing_partner_id: string | null;
}

/** The Select needs a non-empty value for "no partner chosen yet". */
const NO_PARTNER = '__none__';

interface EditEngagementDialogProps {
  engagement: EditableEngagement | null;
  onOpenChange: (open: boolean) => void;
  onSave: (id: string, edits: EngagementEdits) => Promise<void>;
  /** Opens the engagement's client for editing; a pencil shows beside the client when it is given. */
  onEditClient?: () => void;
}

/**
 * Edit an engagement's name, type and financial year. The client cannot be
 * changed here. Saving asks for confirmation first, because the
 * engagement's existing work stays linked to it unchanged.
 */
export function EditEngagementDialog({ engagement, onOpenChange, onSave, onEditClient }: EditEngagementDialogProps) {
  const { financialYears } = useFinancialYears();
  const { partners } = usePartners();
  const [form, setForm] = useState<EngagementEdits>({ name: '', engagement_type: 'statutory', financial_year: '', signing_partner_id: null });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (engagement) {
      setForm({
        name: engagement.name,
        engagement_type: engagement.engagement_type,
        financial_year: engagement.financial_year,
        signing_partner_id: engagement.signing_partner_id || null,
      });
    }
  }, [engagement]);

  if (!engagement) return null;

  // Keep an older or unusual saved year selectable.
  const yearOptions = financialYears.some((fy) => fy.year_code === engagement.financial_year)
    ? financialYears
    : [{ id: engagement.financial_year, year_code: engagement.financial_year, display_name: engagement.financial_year }, ...financialYears];
  const yearLabel = (code: string) => yearOptions.find((fy) => fy.year_code === code)?.display_name || code;

  const changes: string[] = [];
  if (form.name.trim() !== engagement.name) changes.push(`Name: "${engagement.name}" → "${form.name.trim()}"`);
  if (form.engagement_type !== engagement.engagement_type) {
    changes.push(`Type: ${engagementTypeLabel(engagement.engagement_type)} → ${engagementTypeLabel(form.engagement_type)}`);
  }
  if (form.financial_year !== engagement.financial_year) {
    changes.push(`Financial year: ${yearLabel(engagement.financial_year)} → ${yearLabel(form.financial_year)}`);
  }
  const partnerLabel = (id: string | null | undefined) => (id ? partners.find((p) => p.id === id)?.name || 'a former partner' : 'not chosen');
  if ((form.signing_partner_id || null) !== (engagement.signing_partner_id || null)) {
    changes.push(`Signing partner: ${partnerLabel(engagement.signing_partner_id)} → ${partnerLabel(form.signing_partner_id)}`);
  }

  const handleSaveClick = () => {
    if (!form.name.trim()) {
      toast.error('Engagement name is required');
      return;
    }
    if (changes.length === 0) {
      onOpenChange(false);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await onSave(engagement.id, { ...form, name: toSentenceCase(form.name) });
      setConfirmOpen(false);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={!!engagement} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Engagement</DialogTitle>
            <DialogDescription>Change the engagement's name, type, financial year or signing partner.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Client</Label>
              <div className="flex gap-2">
                <Input value={engagement.client_name} disabled />
                {onEditClient && (
                  <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={onEditClient} aria-label={`Edit ${engagement.client_name}`} title="Edit client details">
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">The client cannot be changed for an existing engagement.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="editEngagementName">Engagement Name</Label>
              <Input
                id="editEngagementName"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                onBlur={() => setForm((f) => ({ ...f, name: toSentenceCase(f.name) }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Engagement Type</Label>
              <Select value={form.engagement_type} onValueChange={(v) => setForm((f) => ({ ...f, engagement_type: v }))}>
                <SelectTrigger>
                  <SelectValue />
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
              <Label>Financial Year</Label>
              <Select value={form.financial_year} onValueChange={(v) => setForm((f) => ({ ...f, financial_year: v }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((fy) => (
                    <SelectItem key={fy.id} value={fy.year_code}>
                      {fy.display_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Signing Partner (optional)</Label>
              <Select
                value={form.signing_partner_id || NO_PARTNER}
                onValueChange={(v) => setForm((f) => ({ ...f, signing_partner_id: v === NO_PARTNER ? null : v }))}
              >
                <SelectTrigger>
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
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveClick}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !saving && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change this engagement?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <ul className="list-disc pl-5 text-foreground">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <p>
                  The engagement's existing work (trial balance, working papers, reports, tax audit and evidence)
                  stays linked to it and is not changed. If you change the financial year or type, check that this
                  work still matches.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirm();
              }}
              disabled={saving}
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
