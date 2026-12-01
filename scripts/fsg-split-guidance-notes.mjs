#!/usr/bin/env node
// T-094: cut the ICAI Guidance Notes for Non-Corporate Entities (NCE) and LLPs
// into one PDF per format section, the way public/fsg/schedule3/ holds the
// Schedule III (Company) format, so the Format button on the Balance Sheet,
// Profit and Loss and each note opens only its own part.
//
// Input : public/fsg/guidance-notes/nce.pdf and llp.pdf (T-093).
// Output: public/fsg/guidance-notes/<set>/<slug>.pdf and the manifest
//         src/modules/fsg/components/shared/guidanceNoteSegments.js, which
//         lists the pieces that exist (the Format button appears only for those).
//
// Section starts are found from the headings in the PDF text, in document
// order. Always review the printed report: when a heading is not found or a
// page is wrong, give the pages yourself in public/fsg/guidance-notes/<set>.ranges.json
// as { "<slug>": [firstPage, lastPage], ... } (1-based); those win over detection.
//
// Usage: node scripts/fsg-split-guidance-notes.mjs [--dry-run]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GN_DIR = path.join(ROOT, 'public', 'fsg', 'guidance-notes')
const MANIFEST = path.join(ROOT, 'src', 'modules', 'fsg', 'components', 'shared', 'guidanceNoteSegments.js')
const DRY = process.argv.includes('--dry-run')

// A heading line: optional "A." / "FA." / "(i)" / "1." / "2A." then the words.
// Up to two numbering tokens ("2. ( A ) ..."); a leading "[" marks an amended heading.
const H = (words) => new RegExp(`^\\s*\\[?\\s*(?:(?:[A-Z]{1,2}\\.|\\(\\s*[ivxa-zA-Z]+\\s*\\)|\\d+[A-Z]?\\.)\\s*){0,2}${words}`, 'i')

// Document order. `after` names the marker the search must pass first.
const MARKERS = {
  bsFace: [/Part\s*[-–—]?\s*I\b(?!I)[^\n]*Balance\s*Sheet/i, /Form\s+of\s+(?:the\s+)?Balance\s*Sheet/i],
  bsInstr: [/General\s+Instructions?\s+for\s+(?:the\s+)?Preparation\s+of\s+(?:the\s+)?Balance\s*Sheet/i],
  plFace: [/Part\s*[-–—]?\s*II\b[^\n]*Profit\s+and\s+Loss/i, /Form\s+of\s+(?:the\s+)?Statement\s+of\s+Profit\s+and\s+Loss/i],
  plInstr: [/General\s+Instructions?\s+for\s+(?:the\s+)?Preparation\s+of\s+(?:the\s+)?Statement\s+of\s+Profit\s+and\s+Loss/i],
}

const BS_SECTIONS = [
  ['owners-funds', H(`(?:Owners?['’]?s?|Partners?['’]?s?|Proprietor['’]?s?)\\s+(?:Funds?|Capital)`)],
  ['reserves-surplus', H('Reserves?\\s+(?:and|&)\\s+Surplus')],
  ['long-term-borrowings', H('Long[\\s-]*term\\s+borrowings')],
  ['other-lt-liabilities', H('Other\\s+Long[\\s-]*term\\s+Liabilities')],
  ['long-term-provisions', H('Long[\\s-]*term\\s+provisions')],
  ['short-term-borrowings', H('Short[\\s-]*term\\s+borrowings')],
  ['trade-payables', H('Trade\\s+Payables?')],
  ['other-current-liabilities', H('Other\\s+current\\s+liabilities')],
  ['short-term-provisions', H('Short[\\s-]*term\\s+provisions')],
  ['tangible-assets', H('(?:Property,?\\s+Plant\\s+and\\s+Equipment|Tangible\\s+assets)')],
  ['intangible-assets', H('Intangible\\s+assets')],
  ['non-current-investments', H('Non[\\s-]*current\\s+investments')],
  ['lt-loans-advances', H('Long[\\s-]*term\\s+loans\\s+and\\s+advances')],
  ['other-non-current-assets', H('Other\\s+non[\\s-]*current\\s+assets')],
  ['current-investments', H('Current\\s+Investments')],
  ['inventories', H('Inventories')],
  ['trade-receivables', H('Trade\\s+Receivables')],
  ['cash-equivalents', H('Cash\\s+and\\s+(?:cash\\s+equivalents|bank\\s+balances)')],
  ['st-loans-advances', H('Short[\\s-]*term\\s+loans\\s+and\\s+advances')],
  ['other-current-assets', H('Other\\s+current\\s+assets')],
  ['contingent-liabilities', H('Contingent\\s+liabilities')],
]
const PL_SECTIONS = [
  ['revenue-operations', H('(?:In\\s+respect\\s+of\\s+.*?)?revenue\\s+from\\s+operations')],
  ['finance-costs', H('Finance\\s+costs?')],
  ['other-income', H('Other\\s+income')],
  ['additional-information', H('Additional\\s+Information')],
]

const SETS = [
  { key: 'nce', file: 'nce.pdf', title: 'Guidance Note on Financial Statements of Non-Corporate Entities' },
  { key: 'llp', file: 'llp.pdf', title: 'Guidance Note on Financial Statements of LLPs' },
]

async function pageLines(bytes) {
  // Text extraction draws nothing, so when the optional canvas binding cannot
  // load (it has no build for every platform) plain stand-ins are enough.
  if (!globalThis.DOMMatrix) {
    globalThis.DOMMatrix = class DOMMatrix { constructor() { Object.assign(this, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } }
    globalThis.ImageData ??= class ImageData {}
    globalThis.Path2D ??= class Path2D {}
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, disableFontFace: true }).promise
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    const rows = new Map()
    for (const it of tc.items) {
      if (!it.str) continue
      const y = Math.round(it.transform[5] / 3)
      if (!rows.has(y)) rows.set(y, [])
      rows.get(y).push(it)
    }
    const lines = [...rows.entries()].sort((a, b) => b[0] - a[0])
      .map(([, items]) => items.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    pages.push(lines)
  }
  return pages
}

// First page >= from whose lines match one of the patterns; returns { page, line } (1-based) or null.
function find(pages, patterns, from = 1) {
  for (let p = from; p <= pages.length; p++) {
    // A line on its own first; then joined with the next one, for a heading that wraps.
    const lines = pages[p - 1]
    let idx = lines.findIndex(l => patterns.some(re => re.test(l)))
    if (idx < 0) idx = lines.findIndex((l, i) => patterns.some(re => re.test(`${l} ${lines[i + 1] || ''}`)))
    if (idx >= 0) return { page: p, line: idx, text: lines[idx] }
  }
  return null
}

function detect(pages) {
  const out = {}
  const bsFace = find(pages, MARKERS.bsFace)
  const bsInstr = bsFace && find(pages, MARKERS.bsInstr, bsFace.page)
  const plFace = bsInstr && find(pages, MARKERS.plFace, bsInstr.page)
  const plInstr = plFace && find(pages, MARKERS.plInstr, plFace.page)
  if (bsFace && bsInstr) out['bs-format'] = { start: bsFace, end: bsInstr }
  if (plFace && plInstr) out['pl-format'] = { start: plFace, end: plInstr }

  const run = (sections, from, stop) => {
    let cursor = from
    const found = []
    for (const [slug, re] of sections) {
      const hit = find(pages, [re], cursor)
      if (hit && (!stop || hit.page <= stop)) { found.push([slug, hit]); cursor = hit.page }
    }
    found.forEach(([slug, hit], i) => {
      const next = found[i + 1]?.[1] || (stop ? { page: stop, line: 0 } : { page: pages.length + 1, line: 0 })
      out[slug] = { start: hit, end: next }
    })
  }
  if (bsInstr) run(BS_SECTIONS, bsInstr.page, plFace?.page)
  if (plInstr) {
    // The Statement of Profit and Loss instructions end where the next part (Appendix / Part III) begins.
    const end = find(pages, [/^\s*(?:Part\s*[-–—]?\s*III|Appendix|Annexure)\b/i, /General\s+Instructions?\s+for\s+(?:the\s+)?Preparation\s+of\s+Consolidated/i], plInstr.page + 1)
    run(PL_SECTIONS, plInstr.page, end?.page)
  }
  // Page range: from the heading's page to the page before the next heading,
  // or to that page itself when the next heading is not at the top of it.
  const ranges = {}
  for (const [slug, { start, end }] of Object.entries(out)) {
    const last = end.line > 1 ? end.page : end.page - 1
    ranges[slug] = { pages: [start.page, Math.max(start.page, Math.min(last, pages.length))], heading: start.text }
  }
  return ranges
}

// The label shown under the viewer's heading (the PDF's own wording varies by edition).
const LABELS = {
  'bs-format': 'Part I — Balance Sheet Format', 'pl-format': 'Part II — Statement of Profit and Loss Format',
  'owners-funds': "Owners' / Partners' Funds", 'reserves-surplus': 'Reserves and Surplus',
  'long-term-borrowings': 'Long-term Borrowings', 'other-lt-liabilities': 'Other Long-term Liabilities',
  'long-term-provisions': 'Long-term Provisions', 'short-term-borrowings': 'Short-term Borrowings',
  'trade-payables': 'Trade Payables', 'other-current-liabilities': 'Other Current Liabilities',
  'short-term-provisions': 'Short-term Provisions', 'tangible-assets': 'Property, Plant and Equipment',
  'intangible-assets': 'Intangible Assets', 'non-current-investments': 'Non-current Investments',
  'lt-loans-advances': 'Long-term Loans and Advances', 'other-non-current-assets': 'Other Non-current Assets',
  'current-investments': 'Current Investments', 'inventories': 'Inventories', 'trade-receivables': 'Trade Receivables',
  'cash-equivalents': 'Cash and Bank Balances', 'st-loans-advances': 'Short-term Loans and Advances',
  'other-current-assets': 'Other Current Assets', 'contingent-liabilities': 'Contingent Liabilities and Commitments',
  'revenue-operations': 'Revenue from Operations', 'finance-costs': 'Finance Costs', 'other-income': 'Other Income',
  'additional-information': 'Additional Information (expenses)',
}
const LABEL_FROM = (slug) => LABELS[slug] || slug

async function main() {
  const manifest = {}
  for (const set of SETS) {
    const src = path.join(GN_DIR, set.file)
    if (!fs.existsSync(src)) { console.log(`SKIP ${set.key}: ${path.relative(ROOT, src)} not found`); continue }
    const bytes = fs.readFileSync(src)
    const pages = await pageLines(bytes)
    let ranges = detect(pages)
    // A reviewed ranges file is authoritative: it replaces detection entirely.
    // Its "_pages" must equal the PDF's page count, so a different edition is not cut by stale pages.
    const overridePath = path.join(GN_DIR, `${set.key}.ranges.json`)
    if (fs.existsSync(overridePath)) {
      const { _pages, _source, ...given } = JSON.parse(fs.readFileSync(overridePath, 'utf8'))
      if (_pages && _pages !== pages.length) {
        throw new Error(`${set.key}.ranges.json was written for a ${_pages}-page PDF; ${set.file} has ${pages.length} pages. Review the ranges for this edition.`)
      }
      ranges = Object.fromEntries(Object.entries(given).map(([slug, pr]) => [slug, { pages: pr, heading: LABEL_FROM(slug), override: true }]))
    }
    console.log(`\n${set.key}: ${pages.length} pages`)
    for (const [slug, r] of Object.entries(ranges)) {
      console.log(`  ${slug.padEnd(26)} pp. ${r.pages[0]}-${r.pages[1]}${r.override ? ' (override)' : ''}  "${r.heading}"`)
    }
    const missing = [...BS_SECTIONS, ...PL_SECTIONS].map(([s]) => s).concat(['bs-format', 'pl-format']).filter(s => !ranges[s])
    if (missing.length) console.log(`  not found: ${missing.join(', ')}`)

    const outDir = path.join(GN_DIR, set.key)
    if (!DRY) {
      fs.rmSync(outDir, { recursive: true, force: true })
      fs.mkdirSync(outDir, { recursive: true })
      const srcDoc = await PDFDocument.load(bytes)
      for (const [slug, r] of Object.entries(ranges)) {
        const doc = await PDFDocument.create()
        const idx = Array.from({ length: r.pages[1] - r.pages[0] + 1 }, (_, i) => r.pages[0] - 1 + i)
        for (const pg of await doc.copyPages(srcDoc, idx)) doc.addPage(pg)
        fs.writeFileSync(path.join(outDir, `${slug}.pdf`), await doc.save())
      }
    }
    manifest[set.key] = Object.fromEntries(Object.entries(ranges).map(([slug, r]) => [slug, { pages: r.pages, label: LABEL_FROM(slug) }]))
  }
  if (DRY) { console.log('\n--dry-run: nothing written'); return }
  const body = `// Generated by scripts/fsg-split-guidance-notes.mjs (T-094). Do not edit by hand:
// edit public/fsg/guidance-notes/<set>.ranges.json and run the script again.
// Lists the Guidance Note pieces that exist under public/fsg/guidance-notes/<set>/.
export const GUIDANCE_NOTE_SEGMENTS = ${JSON.stringify(manifest, null, 2)}
`
  fs.writeFileSync(MANIFEST, body)
  console.log(`\nWrote ${path.relative(ROOT, MANIFEST)}`)
}

main().catch(err => { console.error(err); process.exit(1) })
