// An in-app confirmation in place of the browser's grey confirm box: a title, what will happen, optional detail lines, and two clear
// buttons. `tone` colours the icon. Shared by Financial Statement Review (stock does not agree) and the client workspace (discard
// unsaved changes).
import { Fragment } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: { label: string; value: string }[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'warning' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open, title, description, details = [], confirmLabel = 'Continue', cancelLabel = 'Go back', tone = 'warning', busy = false, onConfirm, onCancel,
}: ConfirmDialogProps) {
  const toneClass = tone === 'danger' ? 'bg-destructive/10 text-destructive' : 'bg-amber-100 text-amber-700';
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-md gap-0 overflow-hidden p-0">
        <DialogHeader className="flex-row items-start gap-3.5 space-y-0 px-6 pb-3 pt-6 text-left">
          <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${toneClass}`}>
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1.5">
            <DialogTitle className="text-base leading-snug">{title}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">{description}</DialogDescription>
          </div>
        </DialogHeader>
        {details.length > 0 && (
          <dl className="mx-6 mb-4 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 rounded-xl border bg-muted/30 px-4 py-3 text-sm">
            {details.map(({ label, value }) => (
              <Fragment key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-semibold tabular-nums text-destructive">{value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <DialogFooter className="gap-2 border-t bg-muted/30 px-6 py-3 sm:justify-end">
          <Button variant="outline" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'destructive' : 'default'} onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
