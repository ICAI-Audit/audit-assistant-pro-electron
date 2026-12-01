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
import type { PossibleDuplicate } from '@/lib/clientDuplicates';

interface DuplicateClientWarningProps {
  matches: PossibleDuplicate[];
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel?: string;
}

/** Warns that the client may already exist; the user can still go ahead. */
export function DuplicateClientWarning({ matches, onCancel, onConfirm, confirmLabel = 'Create anyway' }: DuplicateClientWarningProps) {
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
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
