// T-141 step 5: whether an Appointment slot has a file attached (a tab's green state), through the kit's hook.
import { useEvidenceLinks } from '@/components/evidence/useEvidenceLinks';
import { appointmentPlace, hasAttachedFile, type AppointmentSlot } from '@/lib/appointmentEvidence';

/** True when the slot has at least one attached file still in the Vault. */
export function useSlotAttached(engagementId: string | null | undefined, slot: AppointmentSlot): boolean {
  const { links, error } = useEvidenceLinks(appointmentPlace(engagementId, slot), engagementId);
  return !error && hasAttachedFile(links);
}
