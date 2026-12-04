import { useState } from 'react';
import { Archive } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/components/ui/sonner';
import type { BackupData, BackupProblem } from '@/modules/permanent-file/types';

type Action = 'backup.create' | 'backup.verify' | 'backup.restoreToFolder';

const PROBLEM_TEXT: Record<string, string> = {
  missing: 'is missing', mismatch: 'was changed', unexpected: 'is not in the manifest', count: 'has a different number of records',
  integrity: 'failed the database check', foreign_keys: 'has broken references', unreadable: 'could not be read',
  no_manifest: 'has no manifest', bad_manifest: 'has an unreadable manifest',
};

/** Admin only: whole-database backup, check and restore-to-a-folder. No schedule; the user presses the button. */
export function BackupPanel() {
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState<{ title: string; lines: string[]; ok: boolean } | null>(null);

  async function run(action: Action) {
    setBusy(action);
    setResult(null);
    try {
      const response = await window.electronAPI.permanentFile.request({ action });
      if ('error' in response) {
        if (response.code !== 'CANCELLED') toast.error(response.error);
        return;
      }
      const data = response.data as BackupData;
      if ('name' in data) {
        setResult({ ok: true, title: 'Backup saved and checked', lines: [
          `Folder: ${data.name}`, `${data.fileCount} stored file(s) and ${data.tableCount} database table(s) are in it.`,
          'Keep it somewhere other than this computer. Anything the application keeps only in the browser part of the window (not the database or document files) is not included.',
        ] });
      } else {
        const problems: BackupProblem[] = data.problems;
        setResult({
          ok: data.ok,
          title: action === 'backup.verify'
            ? (data.ok ? 'Backup is complete and unchanged' : 'Backup has problems')
            : (data.ok ? 'Restored into the empty folder and checked' : 'Restore finished with problems'),
          lines: data.ok ? [`${data.fileCount} stored file(s) matched their checksums.`]
            : problems.slice(0, 20).map((p) => `${p.path} ${PROBLEM_TEXT[p.type] ?? 'has a problem'}`),
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The backup action failed.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Archive className="h-5 w-5" />Backup</CardTitle>
        <CardDescription>
          Saves the whole database and every stored document into a new folder you choose, with a checksum list, and checks the copy.
          Nothing is scheduled: press the button when you want one. Restoring writes only into an empty folder you choose, never into the live data.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy !== null} onClick={() => void run('backup.create')}>{busy === 'backup.create' ? 'Backing up…' : 'Back up now'}</Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => void run('backup.verify')}>{busy === 'backup.verify' ? 'Checking…' : 'Check a backup'}</Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => void run('backup.restoreToFolder')}>{busy === 'backup.restoreToFolder' ? 'Restoring…' : 'Restore to a folder'}</Button>
        </div>
        {result && (
          <div role="status" className={`rounded-md border p-3 text-sm ${result.ok ? '' : 'border-destructive'}`}>
            <p className="font-medium">{result.title}</p>
            {result.lines.map((line) => <p key={line} className="text-muted-foreground">{line}</p>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
