const assert = require('node:assert/strict');
const test = require('node:test');
const { resolveExportFileOptions } = require('../electron/export-file-options.cjs');

test('CSV export keeps the CSV extension and save-dialog filter', () => {
  assert.deepEqual(
    resolveExportFileOptions({ defaultFilename: 'GSTIN_Template.csv', fileExtension: 'csv' }, 'C:\\Downloads'),
    {
      defaultPath: 'C:\\Downloads\\GSTIN_Template.csv',
      title: 'Export CSV File',
      filters: [{ name: 'CSV File', extensions: ['csv'] }],
    }
  );
});

test('DOCX remains the default for existing Word exports', () => {
  assert.deepEqual(
    resolveExportFileOptions({ defaultFilename: 'Form_3CB.docx' }, 'C:\\Downloads'),
    {
      defaultPath: 'C:\\Downloads\\Form_3CB.docx',
      title: 'Export Word Document',
      filters: [{ name: 'Word Document', extensions: ['docx'] }],
    }
  );
});

test('Excel export: the save window is titled with the file name when one is given', () => {
  assert.deepEqual(
    resolveExportFileOptions(
      { defaultFilename: 'Year_end_2026-12-05_export.xlsx', fileExtension: 'xlsx', title: 'Year_end_2026-12-05_export.xlsx' },
      'C:\\Downloads'
    ),
    {
      defaultPath: 'C:\\Downloads\\Year_end_2026-12-05_export.xlsx',
      title: 'Year_end_2026-12-05_export.xlsx',
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
    }
  );
});

test('unsupported export extensions are rejected', () => {
  assert.throws(
    () => resolveExportFileOptions({ defaultFilename: 'unsafe.exe', fileExtension: 'exe' }, 'C:\\Downloads'),
    /Unsupported export file type/
  );
});

test('the audit file is saved as a ZIP', () => {
  const options = resolveExportFileOptions({ defaultFilename: 'Audit file - Client - 2025-26.zip', fileExtension: 'zip' }, 'C:\Downloads');
  assert.ok(options.defaultPath.endsWith('.zip'));
  assert.deepEqual(options.filters, [{ name: 'ZIP Archive', extensions: ['zip'] }]);
});
