/** Where an evidence file was uploaded from, and how the Evidence Vault names and links it. */

export interface EvidenceSource {
  /** Module name shown in the vault's Module column. */
  module: string;
  /** Screen the file was uploaded on (null for the vault itself, which is where the reader already is). */
  href: string | null;
}

const VAULT: EvidenceSource = { module: 'Evidence Vault', href: null };
const appointment = (tab: string): EvidenceSource => ({ module: 'Appointment & Engagement', href: `/appointment?tab=${tab}` });

/** Appointment page tab ids; the page reads ?tab= to open one. */
export const APPOINTMENT_TABS = ['eligibility', 'decision', 'appointment', 'engagement-letter', 'declaration'] as const;

const SOURCE_BY_FILE_TYPE: Record<string, EvidenceSource> = {
  eligibility_certificate: appointment('eligibility'),
  engagement_acceptance_checklist_signed: appointment('decision'),
  appointment_letter: appointment('appointment'),
  adt1: appointment('appointment'),
  challan: appointment('appointment'),
  previous_auditor_communication: appointment('appointment'),
  independence_confirmation: appointment('declaration'),
  confidentiality_undertaking: appointment('declaration'),
  engagement_letter_signed: appointment('engagement-letter'),
  form_3ca_certificate: { module: 'Tax Audit', href: '/tax-audit' },
};

const SOURCE_BY_TAG: Record<string, EvidenceSource> = {
  'Audit Execution': { module: 'Audit Execution', href: '/audit-execution' },
  'Tax Audit': { module: 'Tax Audit', href: '/tax-audit' },
};

const TYPE_LABELS: Record<string, string> = {
  document: 'Document',
  screenshot: 'Screenshot',
  confirmation: 'Confirmation',
  analysis: 'Analysis',
  other: 'Other',
  eligibility_certificate: 'Eligibility Certificate',
  engagement_acceptance_checklist_signed: 'Signed Acceptance Checklist',
  appointment_letter: 'Appointment Letter',
  adt1: 'ADT-1',
  challan: 'Challan',
  previous_auditor_communication: 'Previous Auditor Communication',
  independence_confirmation: 'Independence Confirmation',
  confidentiality_undertaking: 'Confidentiality Undertaking',
  engagement_letter_signed: 'Signed Engagement Letter',
  form_3ca_certificate: 'Form 3CA Certificate',
};

/** "form_3ca_certificate" -> "Form 3ca Certificate" for a type this list does not know. */
export const evidenceTypeLabel = (fileType: string) =>
  TYPE_LABELS[fileType] ||
  (fileType || 'Other').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Every module the file belongs to: a link made from an Audit Execution procedure or a Tax Audit clause comes first, then
 * the screen its type is uploaded on. A file with neither was uploaded in the vault.
 */
export function evidenceSources(fileType: string, tags: string[] = []): EvidenceSource[] {
  const found: EvidenceSource[] = [];
  const add = (source?: EvidenceSource) => {
    if (source && !found.some((item) => item.module === source.module)) found.push(source);
  };
  tags.forEach((tag) => add(SOURCE_BY_TAG[tag]));
  add(SOURCE_BY_FILE_TYPE[fileType]);
  return found.length > 0 ? found : [VAULT];
}

/** The kind of file that was uploaded, from its name (then its MIME type): PDF, Word, Excel, JPEG, ... */
export function evidenceFileKind(name: string, mimeType?: string | null): string {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const byExt: Record<string, string> = {
    pdf: 'PDF', doc: 'Word', docx: 'Word', xls: 'Excel', xlsx: 'Excel', xlsm: 'Excel', csv: 'CSV',
    jpg: 'JPEG', jpeg: 'JPEG', png: 'PNG', gif: 'GIF', txt: 'Text', zip: 'ZIP', json: 'JSON',
    msg: 'E-mail', eml: 'E-mail', ppt: 'PowerPoint', pptx: 'PowerPoint',
  };
  if (name.includes('.') && byExt[ext]) return byExt[ext];
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return 'PDF';
  if (mime.includes('word')) return 'Word';
  if (mime.includes('sheet') || mime.includes('excel')) return 'Excel';
  if (mime.startsWith('image/')) return mime.slice(6).toUpperCase();
  return name.includes('.') && ext ? ext.toUpperCase() : 'File';
}
