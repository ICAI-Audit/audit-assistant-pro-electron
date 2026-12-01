// The index on the left of A/c Policy (General Notes), in the manner of the
// Tax Audit clause list: one entry per point, lettered as printed, and a search
// that finds a point by its number or by its text.
//
// A query finds a point by
//   - its letter as printed: "(c)", "c)", "c", "aa";
//   - its position: "3" is the third point, (c);
//   - text: any part of the heading or of the body's wording (tags dropped).
// Number matches come first, then text matches, each in note order, so "c"
// still lists (c) at the top while also finding headings with a "c" in them.
import { pointLabel } from './pointLabel'

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&rsquo;': "'", '&lsquo;': "'", '&ndash;': '-', '&mdash;': '-' }

export function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<(br|\/p|\/li|\/tr|\/h\d)[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Every point as an index entry: { id, index, no: '(a)', serial: 1, label, text }. */
export function policyIndexEntries(points) {
  return (points || []).map((pt, i) => {
    const comments = (pt.comments || []).map((c) => htmlToPlainText(c.html)).join(' ')
    return {
      id: pt.id,
      index: i,
      no: pointLabel(i),
      serial: i + 1,
      label: (pt.header || '').trim(),
      text: norm(`${pt.header || ''} ${htmlToPlainText(pt.contentHtml)} ${comments}`),
    }
  })
}

/** The entries a query finds, number matches first. An empty query finds every entry. */
export function searchPolicyIndex(entries, query) {
  const q = norm(query)
  if (!q) return entries
  // "(c)", "c)", "(c", "c" -> c ; "3", "3." -> 3
  const bare = q.replace(/^\(\s*/, '').replace(/\s*[).]?$/, '')
  const letterShaped = /^[a-z]{1,3}$/.test(bare)
  const numberShaped = /^\d{1,4}$/.test(bare)
  const explicitLabel = /^\(/.test(q) || /\)$/.test(q)

  const byNumber = entries.filter((e) =>
    (letterShaped && e.no === `(${bare})`) || (numberShaped && e.serial === Number(bare)))
  // "(c)" asks for that point only; a bare word or number also searches the text.
  if (explicitLabel && (letterShaped || numberShaped)) return byNumber
  const seen = new Set(byNumber.map((e) => e.id))
  const byText = entries.filter((e) => !seen.has(e.id) && e.text.includes(q))
  return [...byNumber, ...byText]
}
