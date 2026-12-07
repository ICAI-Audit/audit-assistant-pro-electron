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
import { useEffect, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { PossibleDuplicate } from '@/lib/clientDuplicates';

interface DuplicateClientWarningProps {
  matches: PossibleDuplicate[];
  onCancel: () => void;
  /** Gets the reason typed, when askReason is set. */
  onConfirm: (reason?: string) => void;
  confirmLabel?: string;
  /** T-146: when creating a new client, ask why it is a separate client before going ahead. */
  askReason?: boolean;
}

/** Warns that the client may already exist; the user can still go ahead. */
export function DuplicateClientWarning({ matches, onCancel, onConfirm, confirmLabel = 'Create anyway', askReason = false }: DuplicateClientWarningProps) {
  const [reason, setReason] = useState('');
  const open = matches.length > 0;
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const blocked = askReason && reason.trim().length < 5;
  return (
    <AlertDialog open={matches.length > 0} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Same client might already be created</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>Please check these existing clients before continuing:</p>
              <ul className="list-disc pl-5 text-foreground">
                {matches.map((m) => (
                  <li key={m.id}>
                    <span className="font-medium">{m.name}</span> ({m.reasons.join(', ')})
                  </li>
                ))}
              </ul>
              {askReason && (
                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="duplicate-reason" className="text-foreground">Why is this a different client?</Label>
                  <Textarea
                    id="duplicate-reason"
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="For example: a group company with a similar name"
                  />
                  <p className="text-xs">This is saved in the client's internal notes.</p>
                </div>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction
            disabled={blocked}
            title={blocked ? 'Write a short reason first' : undefined}
            onClick={() => onConfirm(askReason ? reason.trim() : undefined)}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
