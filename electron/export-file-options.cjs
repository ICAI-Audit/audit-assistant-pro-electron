const path = require('node:path');

const TYPES = {
  csv: { title: 'Export CSV File', name: 'CSV File' },
  docx: { title: 'Export Word Document', name: 'Word Document' },
  xlsx: { title: 'Export Excel Workbook', name: 'Excel Workbook' },
  zip: { title: 'Export Audit File', name: 'ZIP Archive' },
};

function resolveExportFileOptions(payload, downloadsPath) {
  const fileExtension = String(payload?.fileExtension || 'docx').toLowerCase();
  if (!Object.hasOwn(TYPES, fileExtension)) {
    throw new Error('Unsupported export file type.');
  }

  const safeFilename = String(payload?.defaultFilename || `export.${fileExtension}`)
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_');
  const filenameBase = safeFilename.replace(/\.[^.]+$/, '') || 'export';
  const filename = `${filenameBase}.${fileExtension}`;

  return {
    defaultPath: path.join(downloadsPath, filename),
    title: (typeof payload?.title === 'string' && payload.title.replace(/[\x00-\x1F\x7F]/g, ' ').trim().slice(0, 200)) || TYPES[fileExtension].title,
    filters: [{
      name: TYPES[fileExtension].name,
      extensions: [fileExtension],
    }],
  };
}

module.exports = { resolveExportFileOptions };