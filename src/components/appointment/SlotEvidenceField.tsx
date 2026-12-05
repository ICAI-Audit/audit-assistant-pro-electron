// T-141 step 5: one document slot of the Appointment tabs (or the signed Form 3CA) on the evidence-links service.
// The kit's EvidenceLinksField attaches a Vault file or uploads a new one (with the slot's file type), opens and
// removes from here. Below it, Vault files of the slot's type that are not attached here are offered with
// "Keep here" (see notAttachedHere in src/lib/appointmentEvidence.ts).
import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField';
import { openEvidenceFile } from '@/components/evidence/openEvidenceFile';
import { useEvidenceLinks } from '@/components/evidence/useEvidenceLinks';
import { useEngagement } from '@/contexts/EngagementContext';
import type { EvidenceFile } from '@/hooks/useEvidenceFiles';
import {
  APPOINTMENT_SLOT_TEXT,
  appointmentPlace,
  notAttachedHere,
  notAttachedText,
  type AppointmentSlot,
  type Place,
  type SlotText,
} from '@/lib/appointmentEvidence';
import { cn } from '@/lib/utils';

/** One Appointment slot of the open assignment. */
export function AppointmentSlotField({ slot, vaultFiles, label, className }: {
  slot: AppointmentSlot;
  vaultFiles: readonly EvidenceFile[];
  /** Instead of the slot's own heading, where the panel already names the document. */
  label?: string;
  className?: string;
}) {
  const { currentEngagement } = useEngagement();
  const engagementId = currentEngagement?.id ?? null;
  const text = APPOINTMENT_SLOT_TEXT[slot];
  return (
    <SlotEvidenceField
      place={appointmentPlace(engagementId, slot)}
      engagementId={engagementId}
      fileType={slot}
      text={label ? { ...text, label } : text}
      vaultFiles={vaultFiles}
      className={className}
    />
  );
}

interface SlotEvidenceFieldProps {
  place: Place | null;
  engagementId: string | null | undefined;
  /** The Vault file type of this slot: given to files uploaded here, and used to find files not attached yet. */
  fileType: string;
  text: SlotText;
  /** This assignment's Vault files (the caller's useEvidenceFiles list). */
  vaultFiles: readonly EvidenceFile[];
  className?: string;
}

export function SlotEvidenceField({ place, engagementId, fileType, text, vaultFiles, className }: SlotEvidenceFieldProps) {
  const { links, loading, error, lockedMessage, add } = useEvidenceLinks(place, engagementId);
  const [keeping, setKeeping] = useState<string | null>(null);
  // Only once this place's list is known: otherwise every file would look "not attached" for a moment. Nothing is
  // offered while the place takes no change (fix round 6: a closed assignment; the field says why).
  const notAttached = loading || error || lockedMessage ? [] : notAttachedHere(vaultFiles, fileType, engagementId, links);

  const keep = async (file: EvidenceFile) => {
    if (keeping) return;
    setKeeping(file.id);
    try {
      await add([file.id]);
    } finally {
      setKeeping(null);
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      <EvidenceLinksField
        place={place}
        engagementId={engagementId}
        label={text.label}
        dialogTitle={text.dialogTitle}
        uploadFileType={fileType}
      />
      {notAttached.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-dashed border-border px-2.5 py-2">
          <p className="text-xs text-muted-foreground">{notAttachedText(fileType)}</p>
          <ul className="space-y-1" aria-label="Files not attached here">
            {notAttached.map((file) => (
              <li key={file.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-1">
                  <FileText className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <button
                    type="button"
                    className="truncate rounded-sm text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => { void openEvidenceFile(file); }}
                    title={file.name}
                    aria-label={`Open ${file.name}`}
                  >
                    {file.name}
                  </button>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs"
                  disabled={keeping !== null}
                  onClick={() => { void keep(file); }}
                  aria-label={`Keep ${file.name} here`}
                >
                  {keeping === file.id && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Keep here
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
