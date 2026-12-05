// T-141 step 5: the Appointment document slots (and the Form 3CA certificate shown in Tax Audit) as places of the
// evidence-links service. The main process holds the same slot list (electron/evidence-links.cjs, kind
// 'appointment-doc'); scripts/test-evidence-links.cjs checks that every slot here is known there.
import { evidenceTypeLabel } from './evidenceSource';

/** A document slot of the Appointment tabs. The key is also the Vault file type given to files uploaded there. */
export type AppointmentSlot =
  | 'eligibility_certificate'
  | 'engagement_acceptance_checklist_signed'
  | 'appointment_letter'
  | 'adt1'
  | 'challan'
  | 'previous_auditor_communication'
  | 'independence_confirmation'
  | 'confidentiality_undertaking';

export const APPOINTMENT_DOC_KIND = 'appointment-doc';
export const FORM_3CA_DOC_KIND = 'form-3ca-doc';
/** The Vault file type of the signed Form 3CA. */
export const FORM_3CA_FILE_TYPE = 'form_3ca_certificate';

export interface SlotText {
  /** The field's heading. */
  label: string;
  /** The attach dialog's title. */
  dialogTitle: string;
}

export const APPOINTMENT_SLOT_TEXT: Record<AppointmentSlot, SlotText> = {
  eligibility_certificate: { label: 'Signed certificate', dialogTitle: 'Attach the signed eligibility certificate' },
  engagement_acceptance_checklist_signed: { label: 'Signed checklist', dialogTitle: 'Attach the signed checklist' },
  appointment_letter: { label: 'Signed appointment letter', dialogTitle: 'Attach the signed appointment letter' },
  adt1: { label: 'ADT-1', dialogTitle: 'Attach ADT-1 files' },
  challan: { label: 'Challan', dialogTitle: 'Attach challan files' },
  previous_auditor_communication: { label: 'Communication files', dialogTitle: 'Attach communication with the previous auditor' },
  independence_confirmation: { label: 'Signed declarations', dialogTitle: 'Attach signed independence declarations' },
  confidentiality_undertaking: { label: 'Signed declarations', dialogTitle: 'Attach signed confidentiality declarations' },
};

export const FORM_3CA_TEXT: SlotText = { label: 'Signed Form 3CA', dialogTitle: 'Attach the signed Form 3CA' };

export const APPOINTMENT_SLOTS = Object.keys(APPOINTMENT_SLOT_TEXT) as AppointmentSlot[];

export interface Place {
  kind: string;
  id: string;
}

/** The place of one slot of this assignment, or null without an assignment. */
export function appointmentPlace(engagementId: string | null | undefined, slot: AppointmentSlot): Place | null {
  return engagementId ? { kind: APPOINTMENT_DOC_KIND, id: `${engagementId}:${slot}` } : null;
}

/** The place of this assignment's signed Form 3CA, or null without an assignment. */
export function form3caPlace(engagementId: string | null | undefined): Place | null {
  return engagementId ? { kind: FORM_3CA_DOC_KIND, id: engagementId } : null;
}

/** True when at least one attached file is still in the Vault: what turns an Appointment tab green. */
export function hasAttachedFile(links: readonly { missing: boolean }[]): boolean {
  return links.some((link) => !link.missing);
}

interface VaultRow {
  id: string;
  file_type: string | null;
  engagement_id?: string | null;
}

/**
 * Vault files of this assignment that have the slot's type but are not attached here: uploaded on this tab before
 * T-141 (when the type alone placed a file on the tab), uploaded in the attach dialog and then not attached, or
 * removed from here. They are offered with "Keep here" so the tab never silently loses sight of them.
 */
export function notAttachedHere<F extends VaultRow>(
  files: readonly F[],
  fileType: string,
  engagementId: string | null | undefined,
  links: readonly { fileId: string }[],
): F[] {
  if (!engagementId) return [];
  const attached = new Set(links.map((link) => link.fileId));
  return files.filter((file) => file.file_type === fileType && file.engagement_id === engagementId && !attached.has(file.id));
}

/** "In the Evidence Vault as ADT-1, not attached here:" */
export const notAttachedText = (fileType: string) => `In the Evidence Vault as ${evidenceTypeLabel(fileType)}, not attached here:`;
