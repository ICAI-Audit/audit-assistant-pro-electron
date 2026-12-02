import { useCallback, useEffect, useMemo, useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertCircle, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseJsonValue } from '@/integrations/sqlite/values';
import { formatDisplayDate } from '@/utils/displayDate.js';
import { cn } from '@/lib/utils';

const db = getSQLiteClient();
const ROW_LIMIT = 500;
const ALL_TABLES = '__all__';

interface AuditLogRow {
  id: string | number;
  occurred_at: string;
  actor_user_id: string | null;
  table_name: string;
  row_id: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  old_values: string | null;
  new_values: string | null;
}

const ACTION_STYLE: Record<string, string> = {
  INSERT: 'bg-primary/10 text-primary',
  UPDATE: 'bg-amber-500/10 text-amber-600',
  DELETE: 'bg-destructive/10 text-destructive',
};

/** Field-level differences between the old and new row values recorded by the audit_log triggers. */
function changedFields(row: AuditLogRow) {
  const before = parseJsonValue<Record<string, unknown> | null>(row.old_values, null) || {};
  const after = parseJsonValue<Record<string, unknown> | null>(row.new_values, null) || {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
  return keys
    .filter((key) => row.action !== 'UPDATE' || JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

const show = (value: unknown) => {
  if (value === undefined) return '';
  if (value === null) return 'null';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

/**
 * Append-only database change log (audit_log, filled by triggers). Readable by manager, partner and admin only;
 * the main process refuses other roles.
 */
export function AuditLogPanel() {
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [actors, setActors] = useState<Map<string, string>>(new Map());
  const [knownTables, setKnownTables] = useState<string[]>([]);
  const [tableFilter, setTableFilter] = useState<string>(ALL_TABLES);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let query = db.from('audit_log').select('*');
      if (tableFilter !== ALL_TABLES) query = query.eq('table_name', tableFilter);
      if (fromDate) query = query.gte('occurred_at', new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) query = query.lte('occurred_at', new Date(`${toDate}T23:59:59.999`).toISOString());
      const { data, error: queryError } = await query
        .order('occurred_at', { ascending: false })
        .limit(ROW_LIMIT)
        .execute();
      if (queryError) throw new Error(queryError.message || 'Failed to load the change log');
      const list = (data || []) as AuditLogRow[];
      setRows(list);
      setKnownTables((current) => Array.from(new Set([...current, ...list.map((row) => row.table_name)])).sort());

      const { data: profiles } = await db.from('profiles').select('user_id, full_name, email').execute();
      setActors(new Map((profiles || []).map((p: any) => [p.user_id, p.full_name || p.email || p.user_id] as [string, string])));
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'Failed to load the change log');
    } finally {
      setLoading(false);
    }
  }, [tableFilter, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const actorName = useMemo(
    () => (userId: string | null) => (userId ? actors.get(userId) || 'Unknown user' : 'System'),
    [actors],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <Label htmlFor="audit-log-table">Table</Label>
          <Select value={tableFilter} onValueChange={setTableFilter}>
            <SelectTrigger id="audit-log-table" className="w-full sm:w-56">
              <SelectValue placeholder="All tables" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TABLES}>All tables</SelectItem>
              {knownTables.map((name) => (
                <SelectItem key={name} value={name}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-log-from">From</Label>
          <Input id="audit-log-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-log-to">To</Label>
          <Input id="audit-log-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>
        <Button variant="outline" className="gap-2" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          Refresh
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Newest first; at most {ROW_LIMIT} changes are shown. Narrow the table or dates to see older changes.
      </p>

      <div className="audit-card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="data-table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8"></TableHead>
                <TableHead className="w-40">Time</TableHead>
                <TableHead className="w-36">User</TableHead>
                <TableHead className="w-24">Change</TableHead>
                <TableHead className="w-44">Table</TableHead>
                <TableHead>Record</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}><Skeleton className="h-4 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : error || rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12">
                    <AlertCircle className="h-10 w-10 mx-auto mb-3 text-muted-foreground/50" />
                    <p className="text-muted-foreground">{error || 'No changes recorded for these filters'}</p>
                  </TableCell>
                </TableRow>
              ) : (
                rows.flatMap((row) => {
                  const id = String(row.id);
                  const open = expanded.has(id);
                  const main = (
                    <TableRow key={id} className="cursor-pointer" onClick={() => toggle(id)}>
                      <TableCell>
                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {formatDisplayDate(row.occurred_at, { time: true })}
                      </TableCell>
                      <TableCell className="text-sm">{actorName(row.actor_user_id)}</TableCell>
                      <TableCell>
                        <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', ACTION_STYLE[row.action] || 'bg-muted')}>
                          {row.action}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.table_name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{row.row_id || '-'}</TableCell>
                    </TableRow>
                  );
                  if (!open) return [main];
                  const fields = changedFields(row);
                  return [
                    main,
                    <TableRow key={`${id}-detail`}>
                      <TableCell />
                      <TableCell colSpan={5}>
                        {fields.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No field values recorded.</p>
                        ) : (
                          <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1 text-xs">
                            {fields.map((field) => (
                              <div key={field.key} className="contents">
                                <dt className="font-mono text-muted-foreground">{field.key}</dt>
                                <dd className="break-all">
                                  {row.action === 'UPDATE' ? (
                                    <>
                                      <span className="text-destructive line-through">{show(field.before)}</span>
                                      {' → '}
                                      <span>{show(field.after)}</span>
                                    </>
                                  ) : (
                                    show(row.action === 'DELETE' ? field.before : field.after)
                                  )}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </TableCell>
                    </TableRow>,
                  ];
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
