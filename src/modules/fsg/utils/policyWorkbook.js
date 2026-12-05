// T-043: the Policy note (formerly General Notes) as an Excel format a firm can
// download, fill in its own wording and upload back.
//
// One row per paragraph or bullet line, in four columns:
//   Disclosure category | Section heading | Type (Paragraph / Bullet / Table) | Text
// A filled "Section heading" starts a new section; rows with a blank heading
// continue the section above. The app letters the sections (a), (b), (c) ...
// itself (utils/pointLabel.js), so any "(b)" or "2." typed before a heading is
// removed. A table cannot be typed in one Excel cell: a "Table" row stands for
// the table of the same-named section as it already is in the app (for example
// the Financial Ratios table, or the related-party grids) and keeps it.
import * as XLSX from 'xlsx-js-style'
import { regulatoryStart } from './pointSections'

export const POLICY_SHEET = 'Policy'
export const POLICY_CATEGORIES = ['Significant Accounting Policy', 'Other Disclosure']
export const POLICY_HEADERS = ['Disclosure category', 'Section heading', 'Type', 'Text']
const TABLE_TEXT = '[Table - kept as it is in the app]'

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&amp;/g, '&')
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const toText = (html) => decode(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
  .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').trim()
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()

const linkedDisclosureKind = (heading) => {
  const text = stripSectionNumbering(heading)
  if (/^financial\s+ratios?\b/i.test(text)) return 'ratios'
  if (/related\s+part(y|ies)|\brpt\b/i.test(text)) return 'relatedParties'
  return null
}

/** Policy Excel controls the position of these disclosures, never their saved contents. */
function preserveLinkedDisclosures(parsed, note) {
  if (parsed.errors.length) return parsed
  const saved = (note?.points || []).filter(p => linkedDisclosureKind(p.header))
  if (!saved.length) return parsed
  for (const kind of ['ratios', 'relatedParties']) {
    if (saved.filter(p => linkedDisclosureKind(p.header) === kind).length > 1 ||
      parsed.points.filter(p => linkedDisclosureKind(p.header) === kind).length > 1) {
      return { points: [], warnings: [], errors: ['Financial Ratios and Related Party disclosures must each have one unambiguous section heading. No sections were replaced.'] }
    }
  }
  const start = parsed.regulatoryStart ?? regulatoryStart({ title: note?.title, points: parsed.points })
  const policies = [], disclosures = [], used = new Set()
  const warnings = [...parsed.warnings]
  parsed.points.forEach((point, idx) => {
    const kind = linkedDisclosureKind(point.header)
    const original = kind && saved.find(p => linkedDisclosureKind(p.header) === kind)
    if (original) {
      // Keep the complete point: HTML, tables, figures, comments and identity.
      // Recognition does not depend on its old position or lettering.
      disclosures.push({ ...original })
      used.add(original)
      if (start < 0 || idx < start) warnings.push(`"${original.header}": existing disclosure retained unchanged under Additional Regulatory Information.`)
    } else {
      (start >= 0 && idx >= start ? disclosures : policies).push(point)
    }
  })
  for (const original of saved) {
    if (!used.has(original)) {
      disclosures.push({ ...original })
      warnings.push(`"${original.header}" was omitted from the file and has been retained unchanged at the end of Additional Regulatory Information.`)
    }
  }
  return { ...parsed, points: [...policies, ...disclosures], regulatoryStart: policies.length, warnings }
}

/** The blocks of a point's text, in order: paragraphs, bullet lines and tables. */
export function policyBlocks(html) {
  const out = []
  const rx = /<table\b[\s\S]*?<\/table>|<li\b[^>]*>([\s\S]*?)<\/li>|<(p|h[1-6])\b[^>]*>([\s\S]*?)<\/\2>/gi
  let m
  while ((m = rx.exec(String(html || ''))) !== null) {
    if (/^<table/i.test(m[0])) out.push({ type: 'Table', text: TABLE_TEXT, html: m[0] })
    else if (m[1] !== undefined) out.push({ type: 'Bullet', text: toText(m[1]) })
    else out.push({ type: 'Paragraph', text: toText(m[3]) })
  }
  return out.filter(b => b.type === 'Table' || b.text !== '')
}

/** Rows for the workbook from the Policy's points (the heading only on a section's first row). */
export function policyRowsFromPoints(points, split = regulatoryStart({ points })) {
  const rows = []
  for (const [idx, pt] of (points || []).entries()) {
    const category = POLICY_CATEGORIES[split >= 0 && idx >= split ? 1 : 0]
    const blocks = policyBlocks(pt.contentHtml)
    if (!blocks.length) { rows.push([category, pt.header || '', 'Paragraph', '']); continue }
    blocks.forEach((b, i) => rows.push([i === 0 ? category : '', i === 0 ? (pt.header || '') : '', b.type, b.text]))
  }
  return rows
}

/** "(b) Basis of ..." / "2. Basis ..." / "ii) Basis ..." -> "Basis ..." */
export function stripSectionNumbering(heading) {
  return String(heading || '')
    .replace(/^\s*(?:\(\s*(?:[a-z]{1,2}|[ivxlcdm]{1,6}|\d{1,3})\s*\)|(?:[a-z]{1,2}|[ivxlcdm]{1,6}|\d{1,3})[.)])\s*/i, '')
    .replace(/\s+/g, ' ').trim()
}

const typeOf = (v) => {
  const s = norm(v)
  if (/^bullet|^point|^list/.test(s)) return 'Bullet'
  if (/^table/.test(s)) return 'Table'
  return 'Paragraph'
}

/**
 * Rebuilds the Policy's points from workbook rows ([heading, type, text]).
 * existingPoints supplies the tables kept by "Table" rows (matched by heading).
 * Returns { points, warnings, errors }; nothing is saved here.
 */
export function pointsFromPolicyRows(rows, existingPoints = [], newId = (i) => `pt_upload_${Date.now()}_${i}`) {
  const errors = [], warnings = []
  const sections = []
  rows.forEach((row, i) => {
    const [heading, type, text] = [row[0], row[1], row[2]].map(v => (v === null || v === undefined ? '' : String(v)))
    if (!heading.trim() && !text.trim() && !type.trim()) return
    if (heading.trim()) {
      const clean = stripSectionNumbering(heading)
      if (!clean) { errors.push(`Row ${i + 2}: the section heading is only a number.`); return }
      sections.push({ header: clean, items: [] })
    } else if (!sections.length) {
      errors.push(`Row ${i + 2}: text without a section heading above it.`)
      return
    }
    if (text.trim() || typeOf(type) === 'Table') sections[sections.length - 1].items.push({ type: typeOf(type), text: text.replace(/\r\n/g, '\n') })
  })
  if (!sections.length && !errors.length) errors.push('No section headings were found in the "Section heading" column.')

  const tablesOf = (header) => {
    const pt = (existingPoints || []).find(p => norm(p.header) === norm(header))
    return pt ? policyBlocks(pt.contentHtml).filter(b => b.type === 'Table').map(b => b.html) : []
  }
  const points = sections.map((s, si) => {
    const kind = linkedDisclosureKind(s.header)
    const protectedPoint = kind && existingPoints.find(p => linkedDisclosureKind(p.header) === kind)
    if (protectedPoint) return { ...protectedPoint }
    const tables = tablesOf(s.header)
    let html = '', bullets = [], tableIdx = 0
    const flush = () => { if (bullets.length) { html += `<ul>${bullets.map(b => `<li><p>${b}</p></li>`).join('')}</ul>`; bullets = [] } }
    for (const it of s.items) {
      if (it.type === 'Bullet') {
        for (const line of it.text.split('\n').map(l => l.trim()).filter(Boolean)) bullets.push(escapeHtml(line))
        continue
      }
      flush()
      if (it.type === 'Table') {
        if (tables[tableIdx]) html += tables[tableIdx++]
        else warnings.push(`"${s.header}": a Table row was skipped because the app has no table under this heading to keep.`)
        continue
      }
      for (const para of it.text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)) {
        html += `<p>${para.split('\n').map(l => escapeHtml(l.trim())).join('<br>')}</p>`
      }
    }
    flush()
    return { id: newId(si), header: s.header, contentHtml: html || '<p></p>' }
  })
  return { points, warnings, errors }
}

const EXAMPLE_ROWS = [
  ['Basis of Preparation of Financial Statements (AS-1)', 'Paragraph', 'The financial statements have been prepared and presented taking into consideration the Fundamental Accounting Assumptions as per Accounting Standard-1 (AS-1) issued by the Institute of Chartered Accountants of India.'],
  ['', 'Paragraph', 'The Fundamental Accounting Assumptions as per AS-1 which have been followed are:'],
  ['', 'Bullet', 'Assumption of Going Concern'],
  ['', 'Bullet', 'Adoption of Accrual System of Accounting'],
  ['', 'Bullet', 'Adoption of Rule of Consistency'],
  ['Revenue Recognition (AS-9)', 'Paragraph', 'Write your own wording here. Add as many rows as needed.'],
]
const GUIDE = [
  ['How to fill the Policy format'],
  [''],
  ['1. One row per paragraph or bullet line. Keep the four column headings on the Policy sheet exactly as they are.'],
  ['Choose Significant Accounting Policy or Other Disclosure for each section. Other Disclosure goes to Additional Regulatory Information. Blank continuation rows inherit the section category.'],
  ['2. Write the Section heading only on the first row of a section. Leave it blank on the rows that continue that section.'],
  ['3. Do not number the sections: the app letters them (a), (b), (c) ... in the order they appear. A "(b)" or "2." typed before a heading is removed.'],
  ['4. Type: "Paragraph" for normal text (the default when blank), "Bullet" for a bullet line. Several lines in one Bullet cell become several bullets.'],
  ['5. Type "Table" keeps the table that the same-named section already has in the app (for example Financial Ratios). Tables cannot be typed in Excel.'],
  ['6. Uploading replaces the ordinary sections of this year\'s Policy after you confirm. Existing Financial Ratios and Related Party disclosures are preserved. Bold, italics and alignment of other sections are not carried by Excel: set them in the app afterwards.'],
  ['Financial Ratios and Related Party disclosures are retained unchanged from VERA in Additional Regulatory Information. Their template rows change sequencing only. Omitted sections are retained at the end.'],
]

function styledWorkbook(rows) {
  const ws = XLSX.utils.aoa_to_sheet([POLICY_HEADERS, ...rows])
  ws['!cols'] = [{ wch: 34 }, { wch: 45 }, { wch: 12 }, { wch: 110 }]
  for (let c = 0; c < POLICY_HEADERS.length; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r: 0, c })]
    if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E3A8A' } } }
  }
  for (let r = 1; r <= rows.length; r++) {
    for (let c = 0; c < POLICY_HEADERS.length; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })]
      if (cell) cell.s = { alignment: { wrapText: true, vertical: 'top' }, ...(c === 0 && cell.v ? { font: { bold: true } } : {}) }
    }
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, POLICY_SHEET)
  const guide = XLSX.utils.aoa_to_sheet(GUIDE)
  guide['!cols'] = [{ wch: 130 }]
  XLSX.utils.book_append_sheet(wb, guide, 'How to fill')
  return wb
}

/** A blank format with a worked example (from the AS-1 basis-of-preparation paragraph). */
export function buildPolicyBlankWorkbook() { return styledWorkbook(EXAMPLE_ROWS.map(r => [r[0] ? POLICY_CATEGORIES[0] : '', ...r])) }

/** The Policy exactly as it currently reads. */
export function buildPolicyFilledWorkbook(pointsOrNote) {
  const note = Array.isArray(pointsOrNote) ? { points: pointsOrNote } : pointsOrNote
  return styledWorkbook(policyRowsFromPoints(note?.points || [], regulatoryStart(note)))
}

// Sheets that never hold the Policy: the VERA "How to Fill" guide (T-047), the older
// "How to fill" guide sheet of this builder, and the hidden dropdown Lists sheet.
const isGuideSheet = (n) => ['how to fill', 'lists'].includes(norm(n))

/**
 * T-047: how utils/veraExcel.js finishes the Policy format: the How to Fill guide, the
 * blue header, yellow input cells, and dropdowns on Disclosure category and Type
 * (fixed lists). Section heading and Text are the firm's own wording: free text.
 * Pass the workbook through withoutLegacyPolicyGuide() first: its own "How to fill"
 * sheet is replaced by the VERA guide (Excel sheet names ignore case).
 * @param {'template'|'filled'} mode
 */
export function policyExcelSpec(mode) {
  return {
    mode,
    sheets: {
      [POLICY_SHEET]: {
        headerRow: 1,
        inputCols: ['A', 'B', 'C', 'D'],
        widths: [34, 45, 14, 110],
        // Room to add sections below the last row; the upload skips blank rows.
        minRows: 60,
        autoFilter: false,   // sorting would scramble the sections
        dropdowns: [{
          col: 'A', list: POLICY_CATEGORIES, openEnded: true,
          name: 'Disclosure category',
          prompt: 'Choose a category on each section heading. Other Disclosure goes to Additional Regulatory Information.',
          error: 'Choose Significant Accounting Policy or Other Disclosure.',
        }, {
          col: 'C', list: ['Paragraph', 'Bullet', 'Table'], openEnded: true,
          name: 'Type',
          prompt: 'Paragraph (normal text), Bullet (a bullet line) or Table (keeps the table this section already has in VERA).',
          error: 'Choose Paragraph, Bullet or Table from the list.',
        }],
      },
    },
    howTo: {
      title: mode === 'filled' ? 'Policy — saved wording' : 'Policy — format',
      purpose: mode === 'filled'
        ? 'The Policy note (significant accounting policies and other general notes) exactly as it reads in VERA for this year. Keep it as a copy, or edit the wording here and upload it back.'
        : "Write your firm's own Policy note (significant accounting policies and other general notes) in Excel and upload it to VERA. The first rows show a worked example; replace them with your wording.",
      steps: [
        'Go to the "Policy" sheet. Write one row per paragraph or bullet line.',
        'Choose Significant Accounting Policy or Other Disclosure before each Section heading. Other Disclosure goes to Additional Regulatory Information. Blank continuation rows inherit that category.',
        'Write the Section heading only on the first row of a section. Leave it blank on the rows that continue that section.',
        'Do not number the sections: VERA letters them (a), (b), (c) ... in the order they appear. A "(b)" or "2." typed before a heading is removed.',
        'Choose the Type of each row from its dropdown: Paragraph (the default when blank), Bullet, or Table.',
        "Save the file, then on VERA's Policy screen click \"Upload Policy Format\" and pick it. Confirm the replacement of ordinary sections; existing Financial Ratios and Related Party disclosures are preserved.",
      ],
      columns: [
        ['Disclosure category', 'Significant Accounting Policy or Other Disclosure (Additional Regulatory Information). Required on each section heading; blank continuation rows inherit it.', 'Dropdown'],
        ['Section heading', 'The heading of a section, for example "Revenue Recognition (AS-9)". Only on its first row.', 'Text — fill in'],
        ['Type', 'Paragraph: normal text. Bullet: a bullet line (several lines in one cell become several bullets). Table: keeps the table the same-named section already has in VERA.', 'Dropdown'],
        ['Text', 'The wording. Leave a blank line inside the cell (Alt+Enter twice) to start a new paragraph.', 'Text — fill in'],
      ],
      tips: [
        'Financial Ratios and Related Party disclosures keep their existing wording, tables, figures and comments in VERA. Their rows control sequencing only, under Additional Regulatory Information; if omitted, they are retained at the end. Use the dedicated Ratios or Related Parties tools to update their disclosures.',
        'Sections are grouped by the chosen category, keeping their order within each tab. Lettering starts at (a) again for Additional Regulatory Information. Older three-column files remain supported with the previous heading-based split.',
        'Tables (for example the Financial Ratios table or the related-party grids) cannot be typed in Excel. A "Table" row keeps the table as it already is in VERA.',
        'Bold, italics and alignment are not carried by Excel: set them in VERA afterwards.',
        'Download "Policy Format (Filled)" first if you want a copy of the current wording before you upload.',
      ],
    },
  }
}

/** The workbook without its own "How to fill" sheet (the VERA guide replaces it). */
export function withoutLegacyPolicyGuide(wb) {
  const out = XLSX.utils.book_new()
  for (const n of wb.SheetNames.filter(n => !isGuideSheet(n))) XLSX.utils.book_append_sheet(out, wb.Sheets[n], n)
  return out
}

/** Reads an uploaded Policy workbook (columns found by their headings). */
export function parsePolicyWorkbook(wb, existingPoints = []) {
  const note = Array.isArray(existingPoints) ? { points: existingPoints } : existingPoints
  existingPoints = note?.points || []
  const name = wb.SheetNames.find(n => norm(n) === norm(POLICY_SHEET)) || wb.SheetNames.find(n => !isGuideSheet(n)) || wb.SheetNames[0]
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' })
  const headerIdx = aoa.findIndex(r => r.some(v => /section heading|^heading$/i.test(String(v).trim())))
  if (headerIdx < 0) return { points: [], warnings: [], errors: ['This is not a Policy format: no "Section heading" column was found.'] }
  const head = aoa[headerIdx].map(v => norm(v))
  const col = (rx, fallback) => { const i = head.findIndex(h => rx.test(h)); return i >= 0 ? i : fallback }
  const iH = col(/section heading|^heading$/, 0), iT = col(/^type$/, 1), iX = col(/^text$|paragraph|content/, 2)
  const rows = aoa.slice(headerIdx + 1).map(r => [r[iH], r[iT], r[iX]])
  const iCategory = head.findIndex(h => h === 'disclosure category')
  if (iCategory < 0) return preserveLinkedDisclosures(pointsFromPolicyRows(rows, existingPoints), note)
  const errors = [], grouped = [[], []]
  let category = -1
  rows.forEach((row, i) => {
    const choice = norm(aoa[headerIdx + 1 + i][iCategory])
    const chosen = POLICY_CATEGORIES.findIndex(c => norm(c) === choice)
    const heading = String(row[0] || '').trim()
    if (row.every(v => !String(v ?? '').trim())) return
    if (choice && chosen < 0) {
      errors.push(`Row ${headerIdx + i + 2}: choose Significant Accounting Policy or Other Disclosure.`)
      return
    }
    if (heading) {
      category = chosen
      if (category < 0) {
        errors.push(`Row ${headerIdx + i + 2}: choose a Disclosure category for this section heading.`)
        return
      }
    } else if (category < 0 || (choice && chosen !== category)) {
      errors.push(`Row ${headerIdx + i + 2}: start a section with its category and Section heading before continuing its text.`)
      return
    }
    grouped[category].push(row)
  })
  if (errors.length) return { points: [], warnings: [], errors }
  const split = regulatoryStart(note)
  const built = grouped.map((group, i) => {
    if (!group.length) return { points: [], errors: [], warnings: [] }
    // Prefer this tab's table for duplicate headings. A uniquely named section
    // can move to the other tab without losing its saved table.
    const own = existingPoints.filter((_, idx) => (split >= 0 && idx >= split ? 1 : 0) === i)
    const movable = existingPoints.filter(p => !own.includes(p) &&
      existingPoints.filter(other => norm(other.header) === norm(p.header)).length === 1)
    return pointsFromPolicyRows(group, [...own, ...movable], idx => `pt_upload_${Date.now()}_${i}_${idx}`)
  })
  const points = built.flatMap(b => b.points)
  return preserveLinkedDisclosures({
    points, regulatoryStart: built[1].points.length ? built[0].points.length : -1,
    warnings: built.flatMap(b => b.warnings),
    errors: points.length ? built.flatMap(b => b.errors) : ['No section headings were found in the "Section heading" column.'],
  }, note)
}
