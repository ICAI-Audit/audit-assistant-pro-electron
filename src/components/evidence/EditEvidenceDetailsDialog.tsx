// T-143: the Evidence Vault's "Edit details": a file's name (its ending kept), type and working paper reference.
// Nothing else changes here: never the stored file, where it is kept, its assignment, who uploaded it or its sign-off.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DETAILS_MESSAGES, detailsChanges, isVaultFileType, nameProblem, splitFileName, VAULT_FILE_TYPES } from '@/lib/evidenceDetails';
import { evidenceTypeLabel } from '@/lib/evidenceSource';

export interface EditableEvidence {
  id: string;
  name: string;
  file_type: string;
  workpaper_ref: string | null;
}

export interface EditEvidenceDetailsDialogProps {
  /** The file being edited; null when the dialog is closed. */
  file: EditableEvidence | null;
  onClose: () => void;
  /** useEvidenceFiles().updateFile. */
  onSave: (id: string, changes: NonNullable<ReturnType<typeof detailsChanges>>) => Promise<{ ok: true } | { ok: false; message: string }>;
}

export function EditEvidenceDetailsDialog({ file, onClose, onSave }: EditEvidenceDetailsDialogProps) {
  const [base, setBase] = useState('');
  const [fileType, setFileType] = useState('document');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return;
    setBase(splitFileName(file.name).base);
    setFileType(file.file_type || 'document');
    setReference(file.workpaper_ref ?? '');
    setProblem(null);
    setSaving(false);
  }, [file]);

  if (!file) return null;
  const { ending } = splitFileName(file.name);
  const typedProblem = nameProblem(base, ending);
  const changes = detailsChanges(file, { base, fileType, reference });

  const save = async () => {
    if (typedProblem || saving) return;
    if (!changes) {
      onClose();
      return;
    }
    setSaving(true);
    setProblem(null);
    const outcome = await onSave(file.id, changes);
    setSaving(false);
    if (outcome.ok === true) onClose();
    else setProblem((outcome as { message: string }).message);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>The file itself does not change.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="evidence-details-name">Name</Label>
            <div className="flex items-center gap-2">
              <Input
                id="evidence-details-name"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                aria-invalid={Boolean(typedProblem) || undefined}
                aria-describedby={typedProblem ? 'evidence-details-name-problem' : undefined}
                autoFocus
              />
              {ending && <span className="shrink-0 text-sm text-muted-foreground">{ending}</span>}
            </div>
            {typedProblem && (
              <p id="evidence-details-name-problem" className="text-sm text-destructive">{typedProblem}</p>
            )}
          </div>
          {isVaultFileType(file.file_type) ? (
            <div className="space-y-2">
              <Label htmlFor="evidence-details-type">Type</Label>
              <Select value={fileType} onValueChange={setFileType}>
                <SelectTrigger id="evidence-details-type">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {VAULT_FILE_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            // Fix round 1 (concern 4): a type a module gave the file stays; it is shown, not offered.
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">Type</p>
              <p className="text-sm text-foreground">{evidenceTypeLabel(file.file_type)}</p>
              <p className="text-xs text-muted-foreground">{DETAILS_MESSAGES.typeFixed}</p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="evidence-details-reference">Working paper reference</Label>
            <Input id="evidence-details-reference" placeholder="e.g. A.1.1" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={Boolean(typedProblem) || saving}>
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                'Save'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
