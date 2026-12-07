import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { Chip } from '@/components/vera/layout';

/** Shown beside a heading while there is text that has not been saved. */
export function UnsavedChip() {
  return <Chip tone="warning">Unsaved changes</Chip>;
}

/** Small save feedback: saved, saving or failed. */
export function SavedTick({ state }: { state: 'saved' | 'saving' | 'failed' }) {
  if (state === 'saving') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Saving
      </span>
    );
  }
  if (state === 'failed') {
    return (
      <span role="alert" className="inline-flex items-center gap-1.5 text-xs text-danger-ink">
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Could not save
      </span>
    );
  }
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-xs text-success-ink">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      Saved
    </span>
  );
}
