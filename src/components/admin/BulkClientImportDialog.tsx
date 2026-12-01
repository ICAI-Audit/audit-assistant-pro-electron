import { useState, useRef } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';

const db = getSQLiteClient();
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Upload, Download, FileSpreadsheet, Loader2, CheckCircle, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { isKnownState } from '@/shared/indiaStates';
import { reviewImportRows } from '@/lib/clientImport';
import { LlpinInput } from '@/components/shared/LlpinInput';
import { downloadClientTemplate, parseClientExcel, ParsedClient } from '@/utils/excelTemplates';

interface BulkClientImportDialogProps {
  onSuccess: () => void;
}

export function BulkClientImportDialog({ onSuccess }: BulkClientImportDialogProps) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [parsedClients, setParsedClients] = useState<ParsedClient[]>([]);
  const [importing, setImporting] = useState(false);
  const [fileName, setFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Rows whose LLPIN was doubtful when the file was read: their box stays while it is being corrected.
  const [correcting, setCorrecting] = useState<number[]>([]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    try {
      const clients = await parseClientExcel(file);
      setParsedClients(clients);
      setCorrecting(reviewImportRows(clients).notes.filter((n) => n.llpin).map((n) => n.index));
      if (clients.length === 0) {
        toast.error('No valid clients found in the file');
      }
    } catch (error) {
      toast.error('Failed to parse Excel file');
      setParsedClients([]);
    }
  };

  // A State that is not on the list is imported as written and named here; it never blocks the import.
  const unmatchedStates = parsedClients.filter((c) => c.state && !isKnownState(c.state));

  // Rows without a valid PAN are left out, each with its reason; a doubtful CIN / LLPIN is only reported.
  const review = reviewImportRows(parsedClients);

  const handleImport = async () => {
    if (review.accepted.length === 0) return;

    setImporting(true);
    let successCount = 0;
    let errorCount = 0;

    for (const client of review.accepted) {
      try {
        const { error } = await db.from('clients').insert({
          name: client.name,
          industry: client.industry,
          contact_person: client.contact_person,
          contact_email: client.contact_email,
          contact_phone: client.contact_phone,
          address: client.address,
          pan: client.pan,
          cin: client.cin,
          state: client.state,
          pin: client.pin,
          created_by: user?.id,
        }).execute();

        if (error) {
          errorCount++;
        } else {
          successCount++;
        }
      } catch {
        errorCount++;
      }
    }

    setImporting(false);

    if (successCount > 0) {
      toast.success(`Successfully imported ${successCount} client(s)`);
      onSuccess();
    }
    if (errorCount > 0) {
      toast.error(`Failed to import ${errorCount} client(s)`);
    }

    setOpen(false);
    setParsedClients([]);
    setFileName('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    setOpen(false);
    setParsedClients([]);
    setFileName('');
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="h-4 w-4 mr-2" />
          Bulk Import
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk Import Clients</DialogTitle>
          <DialogDescription>
            Upload an Excel file to import multiple clients at once.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Download template */}
          <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
            <div className="flex items-center gap-3">
              <FileSpreadsheet className="h-5 w-5 text-primary" />
              <div>
                <p className="font-medium text-sm">Download Template</p>
                <p className="text-xs text-muted-foreground">Use this template format for import</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={downloadClientTemplate}>
              <Download className="h-4 w-4 mr-2" />
              Template
            </Button>
          </div>

          {/* Upload file */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
              id="client-file-upload"
            />
            <label
              htmlFor="client-file-upload"
              className="flex items-center justify-center gap-2 p-6 border-2 border-dashed rounded-lg cursor-pointer hover:border-primary/50 transition-colors"
            >
              <Upload className="h-5 w-5 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">
                {fileName || 'Click to upload Excel file'}
              </span>
            </label>
          </div>

          {/* Preview */}
          {review.accepted.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Preview ({review.accepted.length} clients)</p>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-lg border p-2">
                {review.accepted.slice(0, 10).map((client, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm p-1 rounded bg-muted/30">
                    <CheckCircle className="h-4 w-4 text-green-500" />
                    <span>{client.name}</span>
                    {client.industry && (
                      <span className="text-xs text-muted-foreground">({client.industry})</span>
                    )}
                  </div>
                ))}
                {review.accepted.length > 10 && (
                  <p className="text-xs text-muted-foreground text-center py-1">
                    ...and {review.accepted.length - 10} more
                  </p>
                )}
              </div>
            </div>
          )}

          {(review.rejected.length > 0 || review.notes.length > 0 || correcting.length > 0) && (
            <div role="status" data-testid="import-identity-warnings" className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-warning/40 bg-warning-soft p-2 text-xs text-warning-ink">
              {review.rejected.length > 0 && (
                <div data-testid="import-rejected">
                  <p className="font-semibold">Not imported ({review.rejected.length})</p>
                  <ul className="list-disc pl-4">
                    {review.rejected.map((r) => <li key={r.index}>Row {r.row}, {r.name}: {r.reason}</li>)}
                  </ul>
                </div>
              )}
              {review.notes.length > 0 && (
                <div>
                  <p className="font-semibold">Imported with the number as written</p>
                  <ul className="list-disc pl-4">
                    {review.notes.map((n) => <li key={n.index}>Row {n.row}, {n.name}: {n.reason}</li>)}
                  </ul>
                </div>
              )}
              {correcting.map((index) => parsedClients[index] && (
                <label key={index} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">Correct LLPIN, {parsedClients[index].name}</span>
                  <LlpinInput className="h-8 w-32 text-xs md:text-xs" value={parsedClients[index].llpin ?? parsedClients[index].cin ?? ''}
                    onChange={(value) => setParsedClients((all) => all.map((c, i) => (i === index ? { ...c, llpin: value, cin: null } : c)))} />
                </label>
              ))}
            </div>
          )}

          {unmatchedStates.length > 0 && (
            <div role="status" data-testid="import-warnings" className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-warning/40 bg-warning-soft p-2 text-xs text-warning-ink">
              <p className="font-semibold">State not recognised (imported as written)</p>
              <ul className="list-disc pl-4">
                {unmatchedStates.map((c, i) => <li key={i}>{c.name}: "{c.state}"</li>)}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={review.accepted.length === 0 || importing}>
            {importing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Importing...
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 mr-2" />
                Import {review.accepted.length} Client(s)
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
