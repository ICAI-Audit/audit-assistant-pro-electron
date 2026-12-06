import { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { EVIDENCE_ACCEPT } from '@/lib/auditExecutionView';

interface EvidenceDropAreaProps {
  /** Called with every file chosen or dropped. The picker suggests the usual kinds; none is refused (review I-1). */
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}

/**
 * P1-5: the Attach evidence dialog's "Add new files" area, in the style of the app's drop area
 * (components/ui/file-dropzone.tsx), for several files at once. The real file input stays underneath, hidden; the
 * "Choose files" button opens it, so keyboard use is one button.
 */
export function EvidenceDropArea({ onFiles, disabled = false }: EvidenceDropAreaProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const take = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (files.length > 0) onFiles(files);
  };

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) take(event.dataTransfer.files);
      }}
      className={cn(
        'flex items-center gap-3 rounded-[10px] border border-dashed px-4 py-3 transition-colors duration-150 motion-reduce:transition-none',
        dragging ? 'border-primary bg-info-soft' : 'border-input bg-muted/40',
        disabled && 'opacity-60'
      )}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info-ink" aria-hidden="true">
        <UploadCloud className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">Add new files</p>
        <p className="text-xs text-muted-foreground">
          Drop files here or choose them. They are also saved in the Evidence Vault.
        </p>
      </div>
      <Button type="button" variant="outline" className="h-9 shrink-0" disabled={disabled} onClick={() => inputRef.current?.click()}>
        Choose files
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={EVIDENCE_ACCEPT}
        multiple
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        onChange={(event) => {
          take(event.target.files);
          event.currentTarget.value = '';
        }}
      />
    </div>
  );
}
