import sanitizeHtml from 'sanitize-html'

// ── Rich-text sanitising for stored note HTML (S-15) ────────────────────────
// General Notes points (contentHtml) and their Financial Ratios comment
// paragraphs (comments[].html) are authored in the TipTap editor and later
// rendered as raw HTML (Notes preview, PDF and Excel export). They are
// sanitised here, in the main process, before they reach the database so a
// crafted IPC call or imported workbook cannot store script.
//
// sanitize-html (htmlparser2-based allow-list) is used rather than
// isomorphic-dompurify: it needs no DOM, so the main process does not have
// to load jsdom (a much larger dependency tree) for this one handler.
//
// The allow-list covers what TipTap StarterKit + Underline + TextAlign +
// Table produce and what the app's own templates write (ratio and related
// party tables). Everything else — script/style/iframe/object elements, on*
// handlers, javascript:/data: URLs — is removed.
const OPTIONS = {
  allowedTags: [
    'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'sub', 'sup', 'span', 'div', 'mark',
    'ul', 'ol', 'li',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'caption',
    'a',
  ],
  allowedAttributes: {
    '*': ['style', 'class', 'align'],
    a: ['href', 'title', 'target', 'rel'],
    ol: ['start', 'type'],
    td: ['colspan', 'rowspan', 'colwidth'],
    th: ['colspan', 'rowspan', 'colwidth'],
    col: ['span', 'width'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  // Inline styles are presentational (text-align, column widths, min-width);
  // only plain declarations are kept, never url()/expression().
  allowedStyles: {
    '*': {
      'text-align': [/^(left|right|center|justify|start|end)$/i],
      width: [/^[\d.]+(px|%|pt|em|rem)?$/i],
      'min-width': [/^[\d.]+(px|%|pt|em|rem)?$/i],
      'font-weight': [/^(bold|normal|\d{3})$/i],
      'font-style': [/^(italic|normal)$/i],
      'text-decoration': [/^[a-z\s-]+$/i],
      'vertical-align': [/^[a-z-]+$/i],
    },
  },
  disallowedTagsMode: 'discard',
}

// sanitize-html re-serialises harmless markup (`<br>` -> `<br />`,
// `style="text-align: center"` -> `style="text-align:center"`). When that is
// the only difference the input is kept byte for byte, so clean notes are
// stored unchanged and screens comparing HTML (e.g. the ratio table refresh)
// do not see a change on every open.
const normalise = (h) => h
  .replace(/\s*\/>/g, '>')
  .replace(/style="([^"]*)"/g, (_, v) => `style="${v.replace(/\s+/g, '').replace(/;$/, '')}"`)

export function sanitizeNoteHtml(html) {
  if (html === null || html === undefined) return html
  const input = String(html)
  const clean = sanitizeHtml(input, OPTIONS)
  return clean === input || normalise(clean) === normalise(input) ? input : clean
}

// Sanitises every HTML field of a General Notes document ({ title, points:
// [{ id, header, contentHtml, comments: [{ id, html }] }] }) and returns a copy.
// Other fields are left as they are.
export function sanitizeGeneralNotesDoc(noteData) {
  if (!noteData || typeof noteData !== 'object' || !Array.isArray(noteData.points)) return noteData
  return {
    ...noteData,
    points: noteData.points.map((pt) => {
      if (!pt || typeof pt !== 'object') return pt
      const next = { ...pt }
      if (typeof pt.contentHtml === 'string') next.contentHtml = sanitizeNoteHtml(pt.contentHtml)
      if (Array.isArray(pt.comments)) {
        next.comments = pt.comments.map((c) => (c && typeof c.html === 'string' ? { ...c, html: sanitizeNoteHtml(c.html) } : c))
      }
      return next
    }),
  }
}
