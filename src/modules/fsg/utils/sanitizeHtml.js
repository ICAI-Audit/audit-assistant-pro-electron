import DOMPurify from 'dompurify'

// S-15: General Notes HTML (point bodies, Financial Ratios comment
// paragraphs) is user-authored rich text that is rendered raw — in the Notes
// preview, the PDF/print HTML and the Excel export's DOM flattening. It is
// sanitised on save in the main process too (electron/fsg/services/
// sanitizeHtml.js); this is the render-side guard for anything stored before
// that, or written by another path. Outside a browser (Node test scripts)
// DOMPurify has no DOM and returns the input unchanged.
const CONFIG = {
  USE_PROFILES: { html: true },
  ADD_ATTR: ['colwidth'],
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
}

export function sanitizeNoteHtml(html) {
  if (!html) return ''
  return DOMPurify.sanitize(String(html), CONFIG)
}
