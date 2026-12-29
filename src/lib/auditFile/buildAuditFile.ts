// The audit file a team keeps: the working papers of one engagement, in the sections the user picks, as a ZIP.
// Uploaded files go in as the original files; records go into spreadsheets; formatted text goes into Word.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { addSheet, type Row } from './sheets';
import { checklistRows, misstatementRows } from './completionRows';
import { caroToolSheetRows, parseCaroToolState } from '@/lib/caroTool';

export interface AuditFileSection {
  id: string;
  label: string;
}

export const AUDIT_FILE_SECTIONS: AuditFileSection[] = [
  { id: 'acceptance', label: 'Acceptance, independence, appointment and team' },
  { id: 'planning', label: 'Compliance applicability, materiality and risk assessment' },
  { id: 'risks', label: 'Risk register' },
  { id: 'programmes', label: 'Audit programmes and procedure workpapers' },
  { id: 'evidence', label: 'Evidence files and their sign-off trail' },
  { id: 'notes', label: 'Review notes' },
  { id: 'completion', label: 'Misstatements and completion checklist' },
  { id: 'report', label: 'Audit report, key audit matters, CARO and IFC' },
  { id: 'tax', label: 'Tax audit' },
  { id: 'trial-balance', label: 'Trial balance' },
  { id: 'caat', label: 'CAAT analytics' },
  { id: 'activity', label: 'Activity log' },
];

const APPOINTMENT_DOCUMENTS = ['auditor_eligibility_certificate', 'previous_auditor_communication'];
const TAX_DOCUMENTS = ['form_3ca', 'form_3cb'];
const ACCEPTANCE_RECORDS = ['acceptance_checklist', 'independence_declaration', 'confidentiality_declaration', 'engagement_letter_draft'];

export interface AuditFileSource {
  /** Rows of a table where column is one of values. */
  rows(table: string, column: string, values: string[]): Promise<Row[]>;
  /** The original bytes of a stored evidence file. */
  file(path: string): Promise<Blob | Uint8Array | ArrayBuffer>;
  /**
   * Where each file of the engagement is used, by file id, with the module and label "Used in" shows (the evidence
   * links service's usage). Null when it could not be read; the places are then not named.
   */
  uses?(engagementId: string): Promise<Record<string, Array<{ kind: string; id: string; module: string; label: string }>> | null>;
}

export interface AuditFileRequest {
  engagement: { id: string; name: string; client_name: string; financial_year: string };
  sections: string[];
  /** user id to name, so records show people and not codes. */
  names: Record<string, string>;
  exportedBy: string;
  now: Date;
}

export interface AuditFileResult {
  zip: Uint8Array;
  filename: string;
  /** Files that could not be read. Also listed in the index. */
  missing: string[];
}

export const safeName = (name: string) => (
  // eslint-disable-next-line no-control-regex
  name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 120) || 'unnamed'
);

/** A name not yet used in its folder; the extension is kept. */
export function uniqueName(used: Set<string>, name: string) {
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${stem} (${n})${extension}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

const isHtml = (value: unknown) => typeof value === 'string' && /<(p|div|table|h[1-6]|ul|ol|br|strong|em|span)\b[^>]*>/i.test(value);

/** An HTML file Word opens with the formatting it was written in. */
export const wordDocument = (title: string, html: string) => (
  `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${title.replace(/[<&]/g, ' ')}</title>`
  + '<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px}.page-break{page-break-before:always}</style>'
  // Saved content is text written in the app; scripts and event handlers are never part of a working paper.
  + `</head><body>${html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')}</body></html>`
);

export async function buildAuditFile(request: AuditFileRequest, source: AuditFileSource): Promise<AuditFileResult> {
  const { engagement, names, now } = request;
  const zip = new JSZip();
  const index: Array<[string, string, number]> = [];
  const missing: string[] = [];
  const chosen = AUDIT_FILE_SECTIONS.filter((section) => request.sections.includes(section.id));
  const of = (table: string) => source.rows(table, 'engagement_id', [engagement.id]);
  const children = async (table: string, column: string, parents: Row[]) => (
    parents.length ? source.rows(table, column, parents.map((row) => String(row.id))) : []
  );
  const records = async (types: string[]) => (await of('engagement_records')).filter((row) => types.includes(String(row.record_type)));
  const documents = async (keep: (name: string) => boolean) => (await of('audit_report_documents')).filter((row) => keep(String(row.section_name)));

  for (const [position, section] of chosen.entries()) {
    const folderName = `${String(position + 1).padStart(2, '0')} ${safeName(section.label)}`;
    const folder = zip.folder(folderName)!;
    const book = new ExcelJS.Workbook();
    const used = new Set<string>();
    const longValues = new Set<string>();
    const saveLong = (key: string, text: string) => {
      const name = uniqueName(longValues, `${safeName(key)}.txt`);
      folder.file(`Long values/${name}`, text);
      return `Long values/${name}`;
    };
    let count = 0;
    const sheet = (title: string, rows: Row[]) => {
      count += rows.length;
      addSheet(book, title, rows, names, saveLong);
    };
    // Formatted text is taken out of the rows and kept as a Word document with its formatting.
    const sheetWithDocuments = (title: string, rows: Row[], htmlColumn: string, titleOf: (row: Row) => string) => {
      sheet(title, rows.map((row) => {
        if (!isHtml(row[htmlColumn])) return row;
        const name = uniqueName(used, `${safeName(titleOf(row))}.doc`);
        folder.file(`Documents/${name}`, wordDocument(titleOf(row), String(row[htmlColumn])));
        return { ...row, [htmlColumn]: `Saved with its formatting as Documents/${name}` };
      }));
    };
    const documentSheet = (title: string, rows: Row[]) => sheetWithDocuments(
      title, rows, 'content_html', (row) => String(row.section_title || row.section_name),
    );
    const files = async (rows: Row[], nameColumn: string) => {
      const taken = new Set<string>();
      const listed: Row[] = [];
      for (const row of rows) {
        const path = String(row.file_path || '');
        const given = safeName(String(row[nameColumn] || path.split('/').pop() || 'file'));
        const extension = path.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || '';
        const name = uniqueName(taken, /\.[A-Za-z0-9]{1,8}$/.test(given) ? given : `${given}${extension}`);
        try {
          folder.file(`Files/${name}`, await source.file(path), { compression: 'STORE' });
          listed.push({ ...row, saved_as: `Files/${name}` });
        } catch (error) {
          missing.push(`${section.label}: ${given} (${(error as Error).message})`);
          listed.push({ ...row, saved_as: 'Not included: the file could not be read' });
        }
      }
      return listed;
    };

    if (section.id === 'acceptance') {
      sheet('Team', await of('engagement_assignments'));
      sheet('Declarations and checklists', await records(ACCEPTANCE_RECORDS));
      documentSheet('Appointment papers', await documents((name) => APPOINTMENT_DOCUMENTS.includes(name)));
    } else if (section.id === 'planning') {
      sheet('Compliance applicability', await of('compliance_applicability'));
      sheet('Materiality and risk', await of('materiality_risk_assessment'));
    } else if (section.id === 'risks') {
      sheet('Risks', await of('risks'));
    } else if (section.id === 'programmes') {
      const programmes = await of('audit_programs_new');
      const parts = await children('audit_program_sections', 'audit_program_id', programmes);
      sheet('Programmes', programmes);
      sheet('Sections', parts);
      sheetWithDocuments('Workpapers', await children('audit_program_boxes', 'section_id', parts), 'content', (row) => String(row.header || 'Workpaper'));
      sheet('Attachments', await files(await children('audit_program_attachments', 'audit_program_id', programmes), 'file_name'));
      sheet('Procedure assignments', await records(['procedure_assignments']));
    } else if (section.id === 'evidence') {
      const register = await of('evidence_files');
      sheet('Evidence register', await files(register, 'name'));
      // T-141: where each file is attached, in every module and every link store, in words: the evidence-links
      // service's own answer ("Used in"), so a module added later appears without a change here (fix round 6).
      const fileName = new Map(register.map((row) => [String(row.id), row.name]));
      const usesByFile = (await source.uses?.(engagement.id)) ?? null;
      sheet('Where files are attached', usesByFile
        ? Object.keys(usesByFile).filter((fileId) => fileName.has(fileId)).sort((a, b) => String(fileName.get(a)).localeCompare(String(fileName.get(b))))
          .flatMap((fileId) => (usesByFile[fileId] || []).map((use) => ({ file_name: fileName.get(fileId), module: use.module, place: use.label })))
        : [{ file_name: 'Where the files are attached could not be read. Export again to include it.', module: '', place: '' }]);
    } else if (section.id === 'notes') {
      sheet('Review notes', await of('review_notes'));
    } else if (section.id === 'completion') {
      sheet('Misstatements', misstatementRows(await records(['misstatement'])));
      sheet('Completion checklist', checklistRows(await records(['completion_item'])));
    } else if (section.id === 'report') {
      sheet('Report setup', await of('audit_report_setup'));
      sheet('Main report', await of('audit_report_main_content'));
      sheet('Key audit matters', await of('key_audit_matters'));
      sheet('CARO responses', await of('caro_clause_responses'));
      // In words, clause by clause; a workspace without its finished text goes in as it is stored.
      sheet('CARO Reporting Tool', (await of('caro_tool_workspaces')).flatMap((row) => caroToolSheetRows(parseCaroToolState(row.state)) ?? [row]));
      sheet('IFC controls', await of('ifc_control_responses'));
      sheet('IFC report', await of('ifc_report_content'));
      documentSheet('Report documents', await documents((name) => !APPOINTMENT_DOCUMENTS.includes(name) && !TAX_DOCUMENTS.includes(name)));
    } else if (section.id === 'tax') {
      const audits = await of('tax_audit_engagements');
      sheet('Tax audit', audits);
      sheet('Clause responses', await children('tax_audit_clause_responses', 'tax_audit_id', audits));
      sheet('Acceptance checks', await children('tax_audit_acceptance_checks', 'tax_audit_id', audits));
      // In words (fix round 6): the clause as "Used in" names it and the file's name, not their ids.
      const clauseRows: Row[] = await children('tax_audit_clause_responses', 'tax_audit_id', audits);
      const clauseNo = new Map(clauseRows.map((row) => [String(row.id), row.clause_no]));
      const taxFileName = new Map((await of('evidence_files')).map((row) => [String(row.id), row.name]));
      const taxUses = (await source.uses?.(engagement.id)) ?? null;
      const clauseLabel = (row: Row) => taxUses?.[String(row.evidence_file_id)]
        ?.find((use) => use.kind === 'tax-clause' && use.id === String(row.clause_response_id))?.label
        ?? (clauseNo.has(String(row.clause_response_id)) ? `Clause ${clauseNo.get(String(row.clause_response_id))}` : 'A clause that no longer exists');
      sheet('Clause evidence links', (await children('tax_audit_clause_evidence', 'tax_audit_id', audits)).map((row) => ({
        clause: clauseLabel(row),
        file_name: taxFileName.get(String(row.evidence_file_id)) ?? 'A file no longer in the Evidence Vault',
        workpaper_ref: row.workpaper_ref,
        linked_by: row.linked_by,
        linked_at: row.linked_at,
      })));
      documentSheet('Form 3CA and 3CB', await documents((name) => TAX_DOCUMENTS.includes(name)));
    } else if (section.id === 'trial-balance') {
      sheet('Trial balance', await of('trial_balance_lines'));
    } else if (section.id === 'caat') {
      sheet('Workspaces', await of('caat_workspaces'));
      sheet('Source files', await of('caat_source_files'));
    } else if (section.id === 'activity') {
      sheet('Activity log', await of('activity_logs'));
    }

    folder.file(`${safeName(section.label)}.xlsx`, await book.xlsx.writeBuffer());
    index.push([section.label, folderName, count]);
  }

  const cover = new ExcelJS.Workbook();
  const page = cover.addWorksheet('Index');
  page.columns = [{ width: 62 }, { width: 72 }, { width: 12 }];
  [
    ['Client', engagement.client_name],
    ['Engagement', engagement.name],
    ['Financial year', engagement.financial_year],
    ['Exported by', request.exportedBy],
    ['Exported on', now.toLocaleString('en-IN')],
  ].forEach((line) => page.addRow(line));
  page.addRow([]);
  page.addRow(['Section', 'Folder', 'Records']).font = { bold: true };
  index.forEach((line) => page.addRow(line));
  page.addRow([]);
  page.addRow(['Sections not chosen']).font = { bold: true };
  AUDIT_FILE_SECTIONS.filter((section) => !chosen.includes(section)).forEach((section) => page.addRow([section.label]));
  page.addRow([]);
  page.addRow(['Not part of this export']).font = { bold: true };
  ['Financial Statement Review data', 'Permanent File documents (kept for the client)', 'Word and PDF files saved earlier from the report screens']
    .forEach((line) => page.addRow([line]));
  page.addRow([]);
  page.addRow(['Files that could not be read']).font = { bold: true };
  (missing.length ? missing : ['None']).forEach((line) => page.addRow([line]));
  zip.file('00 Index.xlsx', await cover.xlsx.writeBuffer());

  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return {
    zip: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    filename: `Audit file - ${safeName(engagement.client_name)} - ${safeName(engagement.financial_year)} - ${day}.zip`,
    missing,
  };
}
