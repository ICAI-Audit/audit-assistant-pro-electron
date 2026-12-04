'use strict';

// Server-side file type check for uploads (BD-11, PAF step 1.2). The renderer
// is not trusted: the extension must be on the list, and where the content
// shows what the file really is, it must agree with the extension.
// Limit: content that matches no known signature is accepted under an allowed
// extension, because the existing tests (and some scanners' output) store
// bytes that carry no signature. It is not a malware scan.

const FAMILY = {
  pdf: 'pdf', png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', tif: 'tiff', tiff: 'tiff', bmp: 'bmp',
  docx: 'zip', xlsx: 'zip', pptx: 'zip', odt: 'zip', ods: 'zip',
  doc: 'ole', xls: 'ole', ppt: 'ole', rtf: 'rtf', txt: 'text', csv: 'text',
};
const ALLOWED_EXTENSIONS = Object.freeze(Object.keys(FAMILY).sort());

function startsWith(bytes, signature) {
  return bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value);
}

function detectContent(bytes) {
  if (startsWith(bytes, [0x4d, 0x5a]) || startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]) || startsWith(bytes, [0x23, 0x21])
    || startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe])) return 'executable';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
  if (startsWith(bytes, [0x42, 0x4d])) return 'bmp';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
  if (startsWith(bytes, [0x7b, 0x5c, 0x72, 0x74, 0x66])) return 'rtf';
  return null;
}

// Returns the lower-case extension, or throws a TypeError naming the rule.
function checkUploadType(fileName, bytes) {
  const dot = fileName.lastIndexOf('.');
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (!Object.hasOwn(FAMILY, extension)) {
    throw new TypeError(`This file type is not accepted. Accepted types: ${ALLOWED_EXTENSIONS.join(', ')}.`);
  }
  const detected = detectContent(bytes);
  if (detected === 'executable') throw new TypeError('The file content is a program, not a document.');
  if (detected !== null && detected !== FAMILY[extension]) {
    throw new TypeError('The file content does not match its file type.');
  }
  return extension;
}

module.exports = { ALLOWED_EXTENSIONS, checkUploadType, detectContent };
