import { describe, expect, it } from 'vitest';
import {
  addFullySucceeded,
  addResultSummary,
  ALLOWED_UPLOAD_EXTENSIONS,
  canDeleteVaultFile,
  checkUpload,
  FILE_NAME_MESSAGE,
  filesOfAssignment,
  isUsableFileName,
  UPLOAD_LIMITS_TEXT,
  uploadFailureText,
  usedElsewhereText,
  vaultUsedIn,
  classifyOpenError,
  deleteInUseText,
  evidenceFileSize,
  fileCountText,
  MAX_UPLOAD_BYTES,
  OPEN_MESSAGES,
  pickListRows,
  placeText,
  UPLOAD_ACCEPT,
  usedInText,
  type PickableFile, filesUsedInModule, removeQuestionText, removedText } from './evidenceLinks';

const MB = 1024 * 1024;

describe('evidenceFileSize: bytes below 1 KB, KB below 1 MB, MB from 1 MB, one decimal', () => {
  it('gives bytes below 1 KB, never "0.0 KB"', () => {
    expect(evidenceFileSize(0)).toBe('0 bytes');
    expect(evidenceFileSize(1)).toBe('1 byte');
    expect(evidenceFileSize(512)).toBe('512 bytes');
    expect(evidenceFileSize(1023)).toBe('1023 bytes');
  });

  it('gives KB below 1 MB', () => {
    expect(evidenceFileSize(1024)).toBe('1.0 KB');
    expect(evidenceFileSize(250_000)).toBe('244.1 KB');
    expect(evidenceFileSize(MB - 1)).toBe('1024.0 KB');
  });

  it('gives MB from 1 MB', () => {
    expect(evidenceFileSize(MB)).toBe('1.0 MB');
    expect(evidenceFileSize(2.5 * MB)).toBe('2.5 MB');
    expect(evidenceFileSize(50 * MB)).toBe('50.0 MB');
    expect(evidenceFileSize(1200 * MB)).toBe('1200.0 MB');
  });

  it('gives nothing for an unknown size', () => {
    expect(evidenceFileSize(null)).toBe('');
    expect(evidenceFileSize(undefined)).toBe('');
    expect(evidenceFileSize(Number.NaN)).toBe('');
    expect(evidenceFileSize(-1)).toBe('');
  });
});

describe('checkUpload: the Evidence Vault limits, for the picker and for drag-and-drop', () => {
  it('lists the Vault types, widened for what the modules upload (PDF Tools images, CSV, text, PowerPoint)', () => {
    expect(UPLOAD_ACCEPT).toBe('.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.bmp,.tif,.tiff,.webp,.csv,.txt,.ppt,.pptx,.msg,.eml,.zip,.xlsm');
    expect(ALLOWED_UPLOAD_EXTENSIONS).toHaveLength(21);
    expect(MAX_UPLOAD_BYTES).toBe(50 * MB);
    expect(UPLOAD_LIMITS_TEXT).toBe('PDF, Word, Excel, PowerPoint, CSV, text, image, e-mail or zip files, up to 50 MB each.');
  });

  it('accepts e-mails, zip files and macro workbooks (they are download only, never opened)', () => {
    for (const name of ['mail.msg', 'mail.EML', 'set.zip', 'archive.pdf.zip', 'macro.xlsm']) {
      expect(checkUpload({ name, size: 1000 })).toBeNull();
    }
  });

  it('accepts every allowed type, in any case', () => {
    for (const name of ['a.pdf', 'b.DOC', 'c.docx', 'd.xls', 'e.XLSX', 'f.png', 'g.jpg', 'h.JPEG', 'Bank statement March 2026.pdf',
      'scan.gif', 'scan.BMP', 'scan.tif', 'scan.tiff', 'photo.webp', 'ledger.csv', 'notes.txt', 'deck.ppt', 'deck.pptx']) {
      expect(checkUpload({ name, size: 1000 })).toBeNull();
    }
  });

  it('accepts what each uploading module sends (Appointment, Audit Execution, Tax Audit, CARO, PDF Tools results)', () => {
    for (const name of ['Eligibility certificate.pdf', 'ADT-1.jpeg', 'Signed letter.docx', 'Ageing.xlsx', 'Result (2).png', 'Page 1.jpg', 'Statement.pdf']) {
      expect(checkUpload({ name, size: 1000 })).toBeNull();
    }
  });

  it('refuses other types and names without a type, naming the file', () => {
    expect(checkUpload({ name: 'tool.exe', size: 1000 })).toBe(
      'tool.exe cannot be added. Only PDF, Word, Excel, PowerPoint, CSV, text, image, e-mail and zip files can be added.',
    );
    for (const name of ['run.bat', 'script.ps1', 'link.lnk', 'macro.docm', 'page.html', 'a.pdf.exe', 'a.zip.js']) {
      expect(checkUpload({ name, size: 1000 })).toMatch(/cannot be added\. Only/);
    }
    expect(checkUpload({ name: 'README', size: 1000 })).toMatch(/cannot be added/);
    expect(checkUpload({ name: '.pdf', size: 1000 })).toMatch(/cannot be added/);
  });

  it('refuses a file larger than 50 MB and accepts exactly 50 MB', () => {
    expect(checkUpload({ name: 'big.pdf', size: 50 * MB })).toBeNull();
    expect(checkUpload({ name: 'big.pdf', size: 50 * MB + 1 })).toBe('big.pdf is larger than 50 MB and cannot be added.');
  });

  it('refuses an empty file', () => {
    expect(checkUpload({ name: 'empty.pdf', size: 0 })).toBe('empty.pdf is empty and cannot be added.');
  });

  it('says "This file" when there is no name', () => {
    expect(checkUpload({ name: '  ', size: 10 })).toMatch(/^This file cannot be added/);
  });
});

describe('file names: the Vault path rule, in plain words', () => {
  it('accepts ordinary names', () => {
    for (const name of ['a.pdf', 'Bank statement (March) 2026.pdf', 'Débiteurs – 2025.xlsx', "Partner's note.docx", 'x'.repeat(196) + '.pdf']) {
      expect(isUsableFileName(name)).toBe(true);
    }
  });

  it('refuses what the main process would refuse as an unsafe segment, and over-long names', () => {
    for (const name of ['a:b.pdf', 'what?.pdf', 'star*.pdf', 'q"uote.pdf', 'a<b>.pdf', 'pipe|.pdf', 'tab\t.pdf', 'back\\slash.pdf', 'sub/dir.pdf',
      'ends.', 'ends ', '.', '..', '', 'x'.repeat(197) + '.pdf']) {
      expect(isUsableFileName(name)).toBe(false);
    }
  });

  it('checkUpload names the file and says what to do', () => {
    expect(checkUpload({ name: 'Invoice: March.pdf', size: 10 })).toBe(`Invoice: March.pdf: ${FILE_NAME_MESSAGE}`);
    expect(FILE_NAME_MESSAGE).toBe('This file name cannot be used. Rename the file and try again.');
  });

  it('a failed upload is told in plain words, never the technical message or a disk path', () => {
    expect(uploadFailureText(new Error('Evidence file_path contains an unsafe segment.'))).toBe(FILE_NAME_MESSAGE);
    expect(uploadFailureText(new Error('Evidence file_path is already registered.'))).toBe(FILE_NAME_MESSAGE);
    expect(uploadFailureText(new Error('Evidence file is outside the authenticated user’s engagement access.')))
      .toBe('You do not have permission to add files to this assignment.');
    const other = uploadFailureText(new Error("EPERM: operation not permitted, open 'C:\\Users\\someone\\AppData\\x.pdf'"));
    expect(other).toBe('The file could not be uploaded. Try again.');
    expect(uploadFailureText(undefined)).toBe('The file could not be uploaded. Try again.');
  });

  it('says why an upload to a closed assignment is refused, in main\'s own words (fix round 6, user test J7)', () => {
    const closed = 'This assignment is closed. A Manager, Partner or Admin must reopen it before anything can be changed.';
    expect(uploadFailureText(new Error(`Error invoking remote method 'sqlite-query': Error: ${closed}`))).toBe(closed);
    expect(uploadFailureText({ message: closed })).toBe(closed);
  });

  it("shows the main process's own size and type refusals as they are, without any wrapping", () => {
    expect(uploadFailureText(new Error('This file is larger than 50 MB and cannot be added.'))).toBe('This file is larger than 50 MB and cannot be added.');
    expect(uploadFailureText(new Error("Error invoking remote method 'x': Error: This type of file cannot be added to the Evidence Vault.")))
      .toBe('This type of file cannot be added to the Evidence Vault.');
  });
});

describe('filesOfAssignment: a screen never shows another assignment’s files', () => {
  const rows = [{ id: 'a', engagement_id: 'e1' }, { id: 'b', engagement_id: 'e2' }, { id: 'c', engagement_id: 'e1' }];
  it('keeps only the rows of the assignment on screen, when the list was read for it', () => {
    expect(filesOfAssignment(rows, 'e1', 'e1').map((r) => r.id)).toEqual(['a', 'c']);
  });
  it('shows nothing while the list on hand was read for another assignment, or none is chosen', () => {
    expect(filesOfAssignment(rows, 'e1', 'e2')).toEqual([]);
    expect(filesOfAssignment(rows, null, 'e1')).toEqual([]);
    expect(filesOfAssignment(rows, 'e1', null)).toEqual([]);
    expect(filesOfAssignment(rows, null, undefined)).toEqual([]);
  });
});

describe('deleting a Vault file', () => {
  it('who sees Delete: Manager, Partner and Admin; never on a locked or approved file', () => {
    const draft = { locked: false, approval_stage: 'draft' };
    for (const role of ['admin', 'partner', 'manager']) expect(canDeleteVaultFile(role, draft)).toBe(true);
    for (const role of ['senior', 'staff', 'viewer', '', null, undefined]) expect(canDeleteVaultFile(role, draft)).toBe(false);
    expect(canDeleteVaultFile('partner', { locked: true, approval_stage: 'reviewed' })).toBe(false);
    expect(canDeleteVaultFile('partner', { locked: 1, approval_stage: 'draft' })).toBe(false);
    expect(canDeleteVaultFile('admin', { locked: false, approval_stage: 'approved' })).toBe(false);
  });

  it('the older screens are sent to the Evidence Vault for a file in use, in the right number', () => {
    expect(usedElsewhereText(1)).toBe('This file is used in 1 place. Delete it from the Evidence Vault.');
    expect(usedElsewhereText(3)).toBe('This file is used in 3 places. Delete it from the Evidence Vault.');
  });
});

describe('vaultUsedIn: the "Used in" cell', () => {
  const use = { kind: 'ae-box', id: 'b1' };
  const file = (id: string, file_type: string) => ({ id, file_type });
  it('never shows loading or a failure as "Not used"', () => {
    expect(vaultUsedIn({ status: 'loading' }, file('f1', 'document'))).toEqual({ kind: 'loading' });
    expect(vaultUsedIn({ status: 'failed', message: 'No.' }, file('f1', 'document'))).toEqual({ kind: 'failed', message: 'No.' });
  });
  it('shows the exact places, else not used (fix round 6: also a file of an upload screen type used nowhere)', () => {
    const ready = { status: 'ready' as const, uses: { f1: [use], f3: [] } };
    expect(vaultUsedIn(ready, file('f1', 'document'))).toEqual({ kind: 'uses', uses: [use] });
    expect(vaultUsedIn(ready, file('f2', 'eligibility_certificate'))).toEqual({ kind: 'none' });
    expect(vaultUsedIn(ready, file('f3', 'document'))).toEqual({ kind: 'none' });
    expect(vaultUsedIn(ready, file('f4', 'other'))).toEqual({ kind: 'none' });
  });
});

describe('addResultSummary: one plain line, correct singular and plural', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `f${i}`);
  const refused = (...messages: string[]) => messages.map((message, i) => ({ fileId: `r${i}`, message }));

  it('counts what was attached', () => {
    expect(addResultSummary({ added: ids(1), already: [], refused: [] })).toBe('1 file attached.');
    expect(addResultSummary({ added: ids(2), already: [], refused: [] })).toBe('2 files attached.');
  });

  it('adds what was already attached', () => {
    expect(addResultSummary({ added: ids(1), already: ids(1), refused: [] })).toBe('1 file attached. 1 was already attached.');
    expect(addResultSummary({ added: ids(3), already: ids(2), refused: [] })).toBe('3 files attached. 2 were already attached.');
    expect(addResultSummary({ added: [], already: ids(1), refused: [] })).toBe('1 file was already attached.');
    expect(addResultSummary({ added: [], already: ids(2), refused: [] })).toBe('2 files were already attached.');
  });

  it('gives the reason a file could not be attached', () => {
    expect(addResultSummary({ added: [], already: [], refused: refused('This record is locked.') })).toBe(
      '1 file could not be attached: This record is locked.',
    );
    expect(addResultSummary({ added: ids(1), already: [], refused: refused('This record is locked', 'This record is locked.') })).toBe(
      '1 file attached. 2 files could not be attached: This record is locked.',
    );
    expect(addResultSummary({ added: [], already: [], refused: refused('A.', 'B') })).toBe('2 files could not be attached: A. B.');
    expect(addResultSummary({ added: [], already: [], refused: refused('') })).toBe('1 file could not be attached.');
  });

  it('never says "file(s)"', () => {
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 3; c++) {
      const text = addResultSummary({ added: ids(a), already: ids(b), refused: refused(...Array(c).fill('No.')) });
      expect(text).not.toContain('(s)');
      expect(text).not.toMatch(/\b1 files\b|\b[02-9] file\b/);
    }
  });

  it('says so when nothing happened', () => {
    expect(addResultSummary({ added: [], already: [], refused: [] })).toBe('No files were attached.');
  });

  it('is a full success only when nothing was refused', () => {
    expect(addFullySucceeded({ added: ids(1), already: ids(1), refused: [] })).toBe(true);
    expect(addFullySucceeded({ added: ids(1), already: [], refused: refused('No.') })).toBe(false);
  });
});

describe('fileCountText', () => {
  it('uses the right word', () => {
    expect(fileCountText(0)).toBe('0 files');
    expect(fileCountText(1)).toBe('1 file');
    expect(fileCountText(12)).toBe('12 files');
  });
});

describe('where a file is used', () => {
  const box = { module: 'Audit Execution', label: 'Trade receivables · Test of details' };
  const clause = { module: 'Tax Audit', label: 'Clause 21(a)' };
  const caro = { module: 'CARO 2020', label: 'Clause 3(ii)(b)' };

  it('names a place with its module', () => {
    expect(placeText(box)).toBe('Audit Execution · Trade receivables · Test of details');
    expect(placeText({ module: 'Risk Register', label: '  ' })).toBe('Risk Register');
  });

  it('says how many places, in one sentence', () => {
    expect(usedInText([])).toBe('');
    expect(usedInText([clause])).toBe('This file is used in 1 place: Tax Audit · Clause 21(a).');
    expect(usedInText([box, clause, caro])).toBe(
      'This file is used in 3 places: Audit Execution · Trade receivables · Test of details; Tax Audit · Clause 21(a); CARO 2020 · Clause 3(ii)(b).',
    );
  });

  it('gives the delete question for a file in use', () => {
    expect(deleteInUseText([])).toBe('');
    expect(deleteInUseText([clause])).toBe('It is used in: Tax Audit · Clause 21(a). It will be removed from this place.');
    expect(deleteInUseText([box, clause])).toBe(
      'It is used in: Audit Execution · Trade receivables · Test of details; Tax Audit · Clause 21(a). It will be removed from these places.',
    );
  });
});

describe('pickListRows: the attach dialog list', () => {
  const file = (id: string, name: string, extra: Partial<PickableFile> = {}): PickableFile => ({
    id,
    name,
    file_type: 'document',
    mime_type: null,
    file_size: 2048,
    ...extra,
  });
  const files = [
    file('1', 'Sales ledger.xlsx'),
    file('2', 'bank confirmation HDFC.pdf', { file_type: 'confirmation' }),
    file('3', 'Invoice 10.pdf'),
    file('4', 'Invoice 9.pdf'),
    file('5', 'Aged debtors.pdf', { file_size: 3 * MB }),
  ];

  it('sorts by name, ignoring case and reading numbers as numbers', () => {
    const rows = pickListRows(files, new Set(), '');
    expect(rows.map((r) => r.file.name)).toEqual([
      'Aged debtors.pdf',
      'bank confirmation HDFC.pdf',
      'Invoice 9.pdf',
      'Invoice 10.pdf',
      'Sales ledger.xlsx',
    ]);
  });

  it('puts files already attached here last, marked', () => {
    const rows = pickListRows(files, new Set(['5', '1']), '');
    expect(rows.map((r) => [r.file.id, r.attached])).toEqual([
      ['2', false],
      ['4', false],
      ['3', false],
      ['5', true],
      ['1', true],
    ]);
  });

  it('gives each row its kind and size', () => {
    const rows = pickListRows(files, new Set(), '');
    const aged = rows.find((r) => r.file.id === '5');
    expect(aged?.kind).toBe('PDF');
    expect(aged?.size).toBe('3.0 MB');
    expect(rows.find((r) => r.file.id === '1')?.kind).toBe('Excel');
    expect(rows.find((r) => r.file.id === '1')?.size).toBe('2.0 KB');
  });

  it('filters by every word, in any order, ignoring case', () => {
    expect(pickListRows(files, new Set(), 'invoice').map((r) => r.file.id)).toEqual(['4', '3']);
    expect(pickListRows(files, new Set(), '  hdfc   BANK ').map((r) => r.file.id)).toEqual(['2']);
    expect(pickListRows(files, new Set(), 'invoice 10').map((r) => r.file.id)).toEqual(['3']);
    expect(pickListRows(files, new Set(), 'nothing like this')).toEqual([]);
  });

  it('finds files by kind and by Vault type', () => {
    expect(pickListRows(files, new Set(), 'excel').map((r) => r.file.id)).toEqual(['1']);
    expect(pickListRows(files, new Set(), 'confirmation').map((r) => r.file.id)).toEqual(['2']);
  });

  it('does not change the list it is given', () => {
    const copy = files.slice();
    pickListRows(files, new Set(['1']), 'pdf');
    expect(files).toEqual(copy);
  });
});

describe('classifyOpenError: the download channel refusals, told apart', () => {
  it('tells a missing file', () => {
    expect(classifyOpenError(new Error('File not found'))).toBe('missing');
    expect(classifyOpenError(' file not found ')).toBe('missing');
  });

  it('tells a refusal', () => {
    expect(classifyOpenError(new Error('Evidence file is outside the authenticated user’s engagement access.'))).toBe('refused');
    expect(classifyOpenError(new Error('Only registered evidence files can be accessed.'))).toBe('refused');
    expect(classifyOpenError(new Error('Authentication required.'))).toBe('refused');
  });

  it('treats anything else as a failure, never showing the system text', () => {
    expect(classifyOpenError(new Error('EACCES: permission denied, open C:\\Users\\someone\\file.pdf'))).toBe('failed');
    expect(classifyOpenError(null)).toBe('failed');
    expect(classifyOpenError(undefined)).toBe('failed');
  });

  it('has a plain message for each case', () => {
    expect(OPEN_MESSAGES.missing).toBe('This file is no longer in the Evidence Vault.');
    expect(OPEN_MESSAGES.refused).toBe('You do not have permission to open this file.');
    expect(OPEN_MESSAGES.failed).toBe('This file could not be opened. Please try again.');
  });
});

describe('filesUsedInModule (fix round 8: the Dashboard counts Appointment files by links)', () => {
  it('counts each file once when any of its places is in the module', () => {
    const uses = {
      f1: [{ module: 'Appointment & Engagement' }, { module: 'Tax Audit' }],
      f2: [{ module: 'Appointment & Engagement' }, { module: 'Appointment & Engagement' }],
      f3: [{ module: 'Tax Audit' }],
    };
    expect(filesUsedInModule(uses, 'Appointment & Engagement')).toBe(2);
    expect(filesUsedInModule(uses, 'Review Notes')).toBe(0);
    expect(filesUsedInModule({}, 'Appointment & Engagement')).toBe(0);
  });
});

describe('Remove from here: words for a file no longer in the Vault (T-143 closing wave D-3)', () => {
  it('says a missing file is not in the Vault, and that only its mention here goes', () => {
    expect(removeQuestionText({ name: 'Delete me linked.pdf', missing: true })).toBe('Delete me linked.pdf is no longer in the Evidence Vault. Only its mention here is removed.');
    expect(removedText(true)).toBe('Removed from here.');
  });

  it('keeps the words for a file still in the Vault', () => {
    expect(removeQuestionText({ name: 'Bank.pdf', missing: false })).toBe('Bank.pdf stays in the Evidence Vault.');
    expect(removeQuestionText(null)).toBe('The file stays in the Evidence Vault.');
    expect(removedText(false)).toBe('Removed from here. The file stays in the Evidence Vault.');
  });
});
