import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { getSQLiteClient, storage } from '@/integrations/sqlite/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AUDIT_FILE_SECTIONS, buildAuditFile, type AuditFileRequest, type AuditFileSource } from '@/lib/auditFile/buildAuditFile';
import { evidenceLinksApi, isLinkFailure } from '@/components/evidence/evidenceLinksApi';

/** Reads through the same checks as every screen: nothing the signed-in person cannot open is exported. */
const source: AuditFileSource = {
  async rows(table, column, values) {
    const { data, error } = await getSQLiteClient().from(table).select('*').in(column, values).execute();
    if (error) throw new Error(`${table}: ${error.message}`);
    return (data || []) as unknown as Array<Record<string, unknown>>;
  },
  async file(path) {
    const { data, error } = await storage.from('evidence').download(path);
    if (error || !data) throw new Error(error?.message || 'File not found');
    return data;
  },
  // The places in words, as "Used in" shows them (the evidence links service checks access as for every screen).
  async uses(engagementId) {
    const answer = await evidenceLinksApi.usage(engagementId);
    return isLinkFailure(answer) ? null : answer.uses;
  },
};

interface Props {
  engagement: AuditFileRequest['engagement'];
  names: Record<string, string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ExportAuditFileDialog({ engagement, names, open, onOpenChange }: Props) {
  const { user, profile } = useAuth();
  const [chosen, setChosen] = useState<string[]>(AUDIT_FILE_SECTIONS.map((section) => section.id));
  const [busy, setBusy] = useState(false);

  const exportFile = async () => {
    const save = window.electronAPI?.app?.exportFile;
    if (!save) {
      toast.error('Exporting is available in the desktop app.');
      return;
    }
    setBusy(true);
    try {
      const exportedBy = profile?.full_name || user?.email || '';
      const result = await buildAuditFile({ engagement, names, sections: chosen, exportedBy, now: new Date() }, source);
      const saved = await save({
        defaultFilename: result.filename,
        buffer: result.zip.slice().buffer as ArrayBuffer,
        mimeType: 'application/zip',
        fileExtension: 'zip',
      });
      if (saved === null) return; // the person cancelled the save window
      await getSQLiteClient().from('activity_logs').insert({
        user_id: user?.id,
        user_name: exportedBy,
        action: 'Exported',
        entity: 'Audit File',
        engagement_id: engagement.id,
        details: `Exported ${chosen.length} of ${AUDIT_FILE_SECTIONS.length} sections of the audit file`,
      }).execute();
      if (result.missing.length) toast.warning(`Saved, but ${result.missing.length} file(s) could not be read. They are listed in the index.`);
      else toast.success('Audit file saved.');
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message || 'The audit file could not be exported.');
    } finally {
      setBusy(false);
    }
  };

  const all = chosen.length === AUDIT_FILE_SECTIONS.length;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export audit file</DialogTitle>
          <DialogDescription>
            Choose the working papers to keep. They are saved as one ZIP: uploaded files in their original format, records
            as Excel, formatted documents as Word.
          </DialogDescription>
        </DialogHeader>
        <Button variant="link" className="h-auto justify-start p-0" onClick={() => setChosen(all ? [] : AUDIT_FILE_SECTIONS.map((s) => s.id))}>
          {all ? 'Clear all' : 'Select all'}
        </Button>
        <ul className="space-y-2">
          {AUDIT_FILE_SECTIONS.map(({ id, label }) => (
            <li key={id} className="flex items-center gap-2">
              <Checkbox
                id={`export-${id}`}
                checked={chosen.includes(id)}
                onCheckedChange={(checked) => setChosen((current) => (checked ? [...current, id] : current.filter((item) => item !== id)))}
              />
              <label htmlFor={`export-${id}`} className="text-sm text-foreground">{label}</label>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Financial Statement Review data, Permanent File documents and files saved earlier from report screens are not included.
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || chosen.length === 0} onClick={() => void exportFile()}>{busy ? 'Preparing…' : 'Export'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
