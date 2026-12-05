import { useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AlertCircle, CheckCircle, Download, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { downloadTeamTemplate, parseTeamExcel, type ParsedTeamMember } from '@/utils/excelTemplates';
import { IMPORTABLE_ROLES, importTeam, roleProblem, type ImportOutcome } from './teamImport';

const db = getSQLiteClient();

/** Creates one local account per spreadsheet row. Nothing is emailed: the Admin hands over the temporary password. */
export function BulkTeamImportDialog({ temporaryPassword, onSuccess }: { temporaryPassword: string; onSuccess: () => void }) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<ParsedTeamMember[]>([]);
  const [outcomes, setOutcomes] = useState<ImportOutcome[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);

  const reset = () => { setMembers([]); setOutcomes(null); setFileName(''); };

  const readFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    reset();
    setFileName(file.name);
    try {
      const parsed = await parseTeamExcel(file);
      setMembers(parsed);
      if (parsed.length === 0) toast.error('No rows with both Full Name and Email were found.');
    } catch {
      toast.error('Could not read the Excel file.');
    }
  };

  const runImport = async () => {
    setImporting(true);
    const result = await importTeam(members, (member) => db.adminCreateUser(
      member.email, temporaryPassword, member.full_name, member.role, member.phone || '', member.designation || '',
    ));
    setImporting(false);
    setOutcomes(result);
    const created = result.filter((outcome) => !outcome.error).length;
    if (created) {
      toast.success(`${created} account(s) created.`);
      onSuccess();
    }
    if (created < result.length) toast.error(`${result.length - created} row(s) were not created.`);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="h-4 w-4 mr-2" />
          Bulk Import
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk import team members</DialogTitle>
          <DialogDescription>
            Creates an account for each row with the temporary password "{temporaryPassword}". Hand it over yourself; nothing is emailed.
            Roles: {IMPORTABLE_ROLES.join(', ')}. An empty role means staff.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={downloadTeamTemplate}>
              <Download className="h-4 w-4 mr-2" />
              Template
            </Button>
            <input id="team-file-upload" type="file" accept=".xlsx,.xls" className="sr-only" onChange={readFile} />
            <Button asChild variant="outline" size="sm">
              <label htmlFor="team-file-upload" className="cursor-pointer">
                <Upload className="h-4 w-4 mr-2" />
                {fileName || 'Choose Excel file'}
              </label>
            </Button>
          </div>

          {members.length > 0 && !outcomes && (
            <ul className="max-h-56 overflow-y-auto space-y-1 rounded-lg border p-2 text-sm">
              {members.map((member, index) => (
                <li key={`${member.email}-${index}`} className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">{member.full_name}</span>
                  <span className="text-xs text-muted-foreground">{member.email}</span>
                  <Badge variant="outline" className="text-xs capitalize">{member.role}</Badge>
                  {roleProblem(member) && <span className="w-full text-xs text-destructive">Will be skipped: {roleProblem(member)}</span>}
                </li>
              ))}
            </ul>
          )}

          {outcomes && (
            <ul className="max-h-56 overflow-y-auto space-y-1 rounded-lg border p-2 text-sm" aria-label="Import result">
              {outcomes.map((outcome, index) => (
                <li key={`${outcome.email}-${index}`} className="flex items-start gap-2">
                  {outcome.error
                    ? <AlertCircle className="h-4 w-4 mt-0.5 text-destructive" />
                    : <CheckCircle className="h-4 w-4 mt-0.5 text-success" />}
                  <span>{outcome.email}: {outcome.error || 'created'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => { setOpen(false); reset(); }}>Close</Button>
          {!outcomes && (
            <Button onClick={runImport} disabled={members.length === 0 || importing}>
              {importing && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Create {members.length} account(s)
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
