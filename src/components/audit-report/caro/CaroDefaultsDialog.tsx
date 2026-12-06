import { useRef, useState } from 'react';
import { Building2, Download, Trash2, Upload, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { CaroDefaultScope, useCaroDefaults } from '@/hooks/useCaroDefaults';
import type { ParsedCaroDefaults } from '@/lib/caroDefaultsWorkbook';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaults: ReturnType<typeof useCaroDefaults>;
  clientName: string;
  hasClient: boolean;
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** Where a CA keeps their own usual answers: for themselves or for one auditee. */
export function CaroDefaultsDialog({ open, onOpenChange, defaults, clientName, hasClient }: Props) {
  const [scope, setScope] = useState<CaroDefaultScope>('user');
  const [parsed, setParsed] = useState<ParsedCaroDefaults | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const saved = scope === 'user' ? defaults.userDefaults : defaults.clientDefaults;
  const count = Object.keys(saved).length;
  const scopeName = scope === 'user' ? 'you' : clientName;

  const choose = (next: CaroDefaultScope) => { setScope(next); setParsed(null); setConfirmClear(false); };
  const run = async (job: () => Promise<void>, failed: string) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      toast.error(`${failed} ${e instanceof Error ? e.message : ''}`);
    } finally {
      setBusy(false);
    }
  };
  const download = (filled: boolean) => run(async () => {
    const { buildCaroDefaultsWorkbook } = await import('@/lib/caroDefaultsWorkbook');
    const buffer = await buildCaroDefaultsWorkbook(filled ? saved : {});
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filled ? 'CARO_2020_My_Answers.xlsx' : 'CARO_2020_Answers_Template.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'The file could not be prepared.');
  const read = (file: File) => run(async () => {
    const { parseCaroDefaultsWorkbook } = await import('@/lib/caroDefaultsWorkbook');
    setParsed(await parseCaroDefaultsWorkbook(await file.arrayBuffer()));
  }, 'The file could not be read.');
  const saveParsed = () => run(async () => {
    if (!parsed) return;
    const n = Object.keys(parsed.defaults).length;
    await defaults.save(scope, parsed.defaults);
    setParsed(null);
    toast.success(`Default answers saved for ${n} rows.`);
  }, 'The defaults could not be saved.');
  const clear = () => run(async () => {
    await defaults.clear(scope);
    setConfirmClear(false);
    toast.success('Default answers removed.');
  }, 'The defaults could not be removed.');

  const choices = [
    ['user', User, 'For me', 'Used in all your audits'],
    ['client', Building2, 'For this auditee', clientName],
  ] as const;

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) { setParsed(null); setConfirmClear(false); } }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>My default answers</DialogTitle>
          <DialogDescription>Keep the words you use most often. VERA does not supply any answer.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Whose defaults" className="grid grid-cols-2 gap-3">
          {choices.map(([value, Icon, title, detail]) => (
            <button key={value} type="button" role="radio" aria-checked={scope === value} disabled={value === 'client' && !hasClient} onClick={() => choose(value)}
              className={cn('flex items-start gap-3 rounded-lg border p-3 text-left disabled:cursor-not-allowed disabled:opacity-50', FOCUS,
                scope === value ? 'border-primary bg-primary/5' : 'enabled:hover:border-primary/50 enabled:hover:bg-muted/50')}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block truncate text-xs text-muted-foreground">{detail}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-sm">Saved for {scopeName}: <b>{count}</b> {count === 1 ? 'row' : 'rows'}. The auditee's answer is used first, then yours.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="outline" disabled={busy} onClick={() => download(false)}><Download className="mr-2 h-4 w-4" />Blank Excel</Button>
          <Button variant="outline" disabled={busy || !count} onClick={() => download(true)}><Download className="mr-2 h-4 w-4" />My saved answers</Button>
          <Button disabled={busy} onClick={() => input.current?.click()}><Upload className="mr-2 h-4 w-4" />Upload Excel</Button>
          <input ref={input} type="file" accept=".xlsx" className="hidden" aria-label="Upload default answers"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
        </div>
        {parsed && parsed.errors.length > 0 && (
          <div role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">
            <p className="font-semibold">Nothing was saved. Correct the file and upload it again.</p>
            <ul className="mt-1 list-disc pl-5">{parsed.errors.slice(0, 8).map((e) => <li key={e}>{e}</li>)}</ul>
            {parsed.errors.length > 8 && <p>and {parsed.errors.length - 8} more</p>}
          </div>
        )}
        {parsed && parsed.errors.length === 0 && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
            <p>
              <b>{Object.keys(parsed.defaults).length} rows</b> found. {Object.keys(parsed.defaults).filter((k) => saved[k]).length} of
              them already have saved answers, and filled cells will replace those.
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setParsed(null)}>Cancel</Button>
              <Button size="sm" disabled={busy} onClick={saveParsed}>Save for {scope === 'user' ? 'me' : 'this auditee'}</Button>
            </div>
          </div>
        )}
        {count > 0 && confirmClear && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 p-3 text-sm">
            <span>Remove all {count} saved defaults for {scopeName}? Your CARO reports stay as they are.</span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setConfirmClear(false)}>Keep</Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={clear}>Remove</Button>
            </span>
          </div>
        )}
        {count > 0 && !confirmClear && (
          <button type="button" onClick={() => setConfirmClear(true)} className={cn('flex items-center gap-1.5 self-start rounded text-xs text-destructive hover:underline', FOCUS)}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove these defaults
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
