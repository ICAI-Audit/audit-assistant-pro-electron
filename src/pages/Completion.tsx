import { useEffect, useState } from 'react';
import { FileOutput, Lock, Unlock } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { useEngagements } from '@/hooks/useEngagements';
import { useEngagementEntries } from '@/hooks/useEngagementEntries';
import { ExportAuditFileDialog } from '@/components/engagements/ExportAuditFileDialog';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { COMPLETION_CHECKLIST, completionProgress, type CompletionStatus } from '@/lib/completionChecklist';
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField';
import { completionItemPlace } from '@/lib/reportEvidence';
import { formatDisplayDate } from '@/utils/displayDate.js';

export default function Completion() {
  const { currentEngagement } = useEngagement();
  if (!currentEngagement) {
    return <p className="py-10 text-center text-muted-foreground">Select an engagement to see its completion checklist.</p>;
  }
  return (
    <EngagementCompletion
      key={currentEngagement.id}
      engagement={currentEngagement}
      closedAt={currentEngagement.closed_at ?? null}
    />
  );
}

function useNames() {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    void getSQLiteClient().from('profiles').select('user_id, full_name').execute().then(({ data }: { data: unknown }) => {
      const rows = (data || []) as Array<{ user_id: string; full_name: string }>;
      setNames(Object.fromEntries(rows.map((row) => [row.user_id, row.full_name])));
    });
  }, []);
  return names;
}

type OpenEngagement = { id: string; name: string; client_name: string; financial_year: string };

function EngagementCompletion({ engagement, closedAt }: { engagement: OpenEngagement; closedAt: string | null }) {
  const engagementId = engagement.id;
  const [exporting, setExporting] = useState(false);
  const { role } = useAuth();
  const { refreshEngagements } = useEngagement();
  const { setEngagementClosed } = useEngagements();
  const { entries, loading, failed, save } = useEngagementEntries<{ status: CompletionStatus }>(engagementId, 'completion_item');
  const names = useNames();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const isPartner = role === 'admin' || role === 'partner';
  const isManagerOrAbove = isPartner || role === 'manager';
  const saved = new Map(entries.map((entry) => [entry.key, entry]));
  const statusOf = (id: string): CompletionStatus => saved.get(id)?.value.status ?? 'pending';
  const progress = completionProgress(statusOf);
  const ready = !loading && !failed && progress.pending === 0;
  const categories = [...new Set(COMPLETION_CHECKLIST.map((item) => item.category))];

  const setClosed = async (closed: boolean) => {
    setBusy(true);
    if (await setEngagementClosed(engagementId, closed)) await refreshEngagements();
    setBusy(false);
    setConfirming(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Completion &amp; Sign-off</h1>
          <p className="mt-1 text-muted-foreground">Complete the checklist, then close the audit file.</p>
        </div>
        <div className="flex items-center gap-2">
        <Button variant="outline" className="gap-2" onClick={() => setExporting(true)}>
          <FileOutput className="h-4 w-4" />
          Export Audit File
        </Button>
        {closedAt ? (
          <Button variant="outline" className="gap-2" disabled={!isManagerOrAbove || busy} onClick={() => void setClosed(false)}>
            <Unlock className="h-4 w-4" />
            Reopen assignment
          </Button>
        ) : (
          <Button className="gap-2" disabled={!ready || !isManagerOrAbove} onClick={() => setConfirming(true)}>
            <Lock className="h-4 w-4" />
            Lock File
          </Button>
        )}
        </div>
      </div>

      <ExportAuditFileDialog engagement={engagement} names={names} open={exporting} onOpenChange={setExporting} />

      <div className="audit-card">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold text-foreground">Completion progress</h2>
          <span className="text-2xl font-bold text-primary">{progress.percentage}%</span>
        </div>
        <Progress value={progress.percentage} className="h-3" />
        <p className="mt-3 text-sm text-muted-foreground">
          {progress.complete} complete, {progress.pending} pending, {progress.notApplicable} not applicable.
          {closedAt ? ' The file is closed.' : !isManagerOrAbove ? ' A Manager, Partner or Admin closes the file.' : ''}
        </p>
        {failed ? <p className="mt-2 text-sm text-destructive">The saved checklist could not be loaded.</p> : null}
      </div>

      {categories.map((category) => (
        <section key={category} className="audit-card space-y-3">
          <h3 className="font-semibold text-foreground">{category}</h3>
          {COMPLETION_CHECKLIST.filter((item) => item.category === category).map((item) => {
            const entry = saved.get(item.id);
            const allowed = item.signOff === 'partner' ? isPartner : item.signOff === 'manager' ? isManagerOrAbove : true;
            return (
              <div key={item.id} className="flex items-center justify-between gap-4 rounded-lg bg-muted/30 p-3">
                <div>
                  <p className="text-sm text-foreground">{item.item}</p>
                  {entry && statusOf(item.id) !== 'pending' ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Marked by {names[entry.updatedBy || ''] || 'a team member'}
                      {entry.updatedAt ? ` on ${formatDisplayDate(entry.updatedAt)}` : ''}
                    </p>
                  ) : null}
                  {!allowed ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Only {item.signOff === 'partner' ? 'a Partner or Admin' : 'a Manager, Partner or Admin'} can mark this.
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {/* T-141: the document behind the item (e.g. the signed representation letter), from the Evidence Vault. */}
                  {completionItemPlace(engagementId, item.id) ? (
                    <EvidenceLinksField
                      compact
                      place={completionItemPlace(engagementId, item.id)}
                      engagementId={engagementId}
                      readOnly={Boolean(closedAt)}
                      label={item.item}
                      dialogTitle={`Attach files to: ${item.item}`}
                    />
                  ) : null}
                  <Select
                    value={statusOf(item.id)}
                    disabled={!allowed || Boolean(closedAt) || loading || failed}
                    onValueChange={(status) => void save(item.id, { status: status as CompletionStatus }, `${item.item}: ${status}`)}
                  >
                    <SelectTrigger className="h-8 w-44 shrink-0" aria-label={item.item}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="complete">Complete</SelectItem>
                      <SelectItem value="na">Not applicable</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            );
          })}
        </section>
      ))}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Lock audit file</DialogTitle>
            <DialogDescription>
              The assignment will be closed and become read only. A Manager, Partner or Admin can reopen it; closing and
              reopening are both logged.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button className="gap-2" disabled={busy} onClick={() => void setClosed(true)}>
              <Lock className="h-4 w-4" />
              Confirm Lock
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
