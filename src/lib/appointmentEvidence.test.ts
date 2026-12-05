import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_DOC_KIND,
  APPOINTMENT_SLOT_TEXT,
  APPOINTMENT_SLOTS,
  FORM_3CA_DOC_KIND,
  FORM_3CA_FILE_TYPE,
  appointmentPlace,
  form3caPlace,
  hasAttachedFile,
  notAttachedHere,
  notAttachedText,
} from './appointmentEvidence';
import { evidenceSources } from './evidenceSource';

const file = (id: string, file_type: string, engagement_id: string | null = 'e1') => ({ id, file_type, engagement_id, name: `${id}.pdf` });

describe('Appointment evidence slots (T-141 step 5)', () => {
  it('names one place per slot of the assignment, and none without an assignment', () => {
    expect(appointmentPlace('e1', 'adt1')).toEqual({ kind: APPOINTMENT_DOC_KIND, id: 'e1:adt1' });
    expect(appointmentPlace(null, 'adt1')).toBeNull();
    expect(appointmentPlace('', 'challan')).toBeNull();
    expect(form3caPlace('e1')).toEqual({ kind: FORM_3CA_DOC_KIND, id: 'e1' });
    expect(form3caPlace(undefined)).toBeNull();
  });

  it('covers every Appointment file type the Evidence Vault places on an Appointment tab', () => {
    const appointmentTypes = [
      'eligibility_certificate', 'engagement_acceptance_checklist_signed', 'appointment_letter', 'adt1', 'challan',
      'previous_auditor_communication', 'independence_confirmation', 'confidentiality_undertaking',
    ];
    expect([...APPOINTMENT_SLOTS].sort()).toEqual(appointmentTypes.sort());
    for (const slot of APPOINTMENT_SLOTS) {
      expect(evidenceSources(slot)[0].module).toBe('Appointment & Engagement');
      expect(APPOINTMENT_SLOT_TEXT[slot].label).toMatch(/^[A-Z]/);
      expect(APPOINTMENT_SLOT_TEXT[slot].dialogTitle).toMatch(/^Attach /);
    }
    expect(evidenceSources(FORM_3CA_FILE_TYPE)[0].module).toBe('Tax Audit');
  });

  it('a tab is green only with an attached file that is still in the Vault', () => {
    expect(hasAttachedFile([])).toBe(false);
    expect(hasAttachedFile([{ missing: true }])).toBe(false);
    expect(hasAttachedFile([{ missing: true }, { missing: false }])).toBe(true);
  });

  it('offers the slot type files of this assignment that are not attached here, and nothing else', () => {
    const files = [
      file('a', 'adt1'),
      file('b', 'adt1'),
      file('c', 'challan'),
      file('d', 'adt1', 'e2'),
      file('e', 'document'),
    ];
    expect(notAttachedHere(files, 'adt1', 'e1', [{ fileId: 'a' }]).map((f) => f.id)).toEqual(['b']);
    expect(notAttachedHere(files, 'adt1', 'e1', []).map((f) => f.id)).toEqual(['a', 'b']);
    expect(notAttachedHere(files, 'challan', 'e1', [{ fileId: 'c' }])).toEqual([]);
    expect(notAttachedHere(files, 'adt1', null, [])).toEqual([]);
  });

  it('says plainly where the not attached files are', () => {
    expect(notAttachedText('adt1')).toBe('In the Evidence Vault as ADT-1, not attached here:');
    expect(notAttachedText('eligibility_certificate')).toBe('In the Evidence Vault as Eligibility Certificate, not attached here:');
  });
});
