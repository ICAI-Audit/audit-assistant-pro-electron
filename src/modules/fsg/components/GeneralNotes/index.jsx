import { askDialog, confirmDialog, tellDialog } from '../shared/FsgDialog'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { withCurrentTitleDeedsText } from '../../utils/generalNoteText'
import { useEditor, EditorContent, Mark } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import TextAlign from '@tiptap/extension-text-align'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import { fsgApi } from '../../api.js'
import { formatDisplayDate } from '../../../../utils/displayDate.js'

// TableCell's default schema has no attribute for a `style="..."` on the
// <td> itself, so a plain background-color tint (used to mark which
// Financial Ratios rows are read straight off the financial statements vs.
// which are a best-effort estimate — see utils/ratios.js) is silently
// dropped the moment the HTML is parsed into the editor. Extending the
// attribute list is the documented way to keep it; verified with a real
// TipTap round-trip, not assumed.
const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      style: {
        default: null,
        parseHTML: element => element.getAttribute('style'),
        renderHTML: attributes => (attributes.style ? { style: attributes.style } : {}),
      },
    }
  },
})
import { useFinancials } from '../../hooks/useFinancials'
import { computeRatios, fmtRatioCell, fmtVariance, fmtRatioAmount, RATIO_ROWS_META } from '../../utils/ratios'
import { withoutRatioIntro } from '../../utils/ratioNoteIntro'
import { buildRatiosTableHtml, refreshRatiosInNote } from '../../utils/ratioTable'
import * as XLSX from 'xlsx-js-style'
import { buildRatioBlankTemplate, buildRatioFilledWorkbook, parseRatioWorkbook, ratioExcelSpec } from './ratioWorkbook'
import { buildPolicyBlankWorkbook, buildPolicyFilledWorkbook, parsePolicyWorkbook, policyExcelSpec, withoutLegacyPolicyGuide } from '../../utils/policyWorkbook'
import { finishWorkbook } from '../../utils/veraExcel'
import { noteLabel, regulatoryStart, REGULATORY_HEADING } from '../../utils/pointSections'
import PolicyIndex from './PolicyIndex'
import { useModalKeys } from '../../hooks/useModalKeys'
import { preparedTable, relatedPartyTarget, withRelatedPartyTable, friendlyError, fmtAmt } from '../../utils/relatedParties'

import { entityNouns, newPointId, defaultPointsCompany, defaultGeneralNote, resetGeneralNote, withNonCompanySections, withMarkedBlanks, unmarkFilled } from '../../utils/generalNoteDefaults'
import { COMPANY_POLICY_VERSION } from '../../utils/generalNoteDefaults'
import { upgradeCompanyPolicy } from '../../utils/companyPolicyUpgrade'
export { defaultGeneralNote } from '../../utils/generalNoteDefaults'

function ToolbarButton({ onClick, active, disabled, title, children }) {
  return (
    <button
      type="button"
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`px-2 py-1 text-xs rounded border transition font-medium disabled:opacity-30 ${
        active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
  )
}

// One rich-text box — the editor and toolbar every General Notes point uses,
// and each "Comments on Ratios" paragraph below the ratio table.
// T-147: a blank to fill, {date of incorporation}, shown red (utils/generalNoteDefaults.js markBlanks). Without this
// mark the editor would drop the colour. Not inclusive, so typing just after a blank is plain text.
const FillBlank = Mark.create({
  name: 'fillBlank',
  inclusive: false,
  parseHTML: () => [{ tag: 'span[data-fill]' }],
  renderHTML: () => ['span', { 'data-fill': '', style: 'color:#dc2626' }, 0],
})

function RichText({ html, onChange, quickInsert, minH = 'min-h-[80px]' }) {
  // The latest onChange, so an edit never saves through a stale point.
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: true }),
      TableRow, TableHeader, StyledTableCell, FillBlank,
    ],
    content: html || '<p></p>',
    // a blank typed over (no braces left) loses its red before it is saved
    onUpdate: ({ editor }) => onChangeRef.current(unmarkFilled(editor.getHTML())),
  })

  // The editor reads `content` only when it mounts. When the HTML is replaced
  // underneath it — the Financial Ratios table brought up to date — show that
  // here; otherwise the screen kept the old table and the next keystroke in
  // this point saved the old table back over the new one.
  useEffect(() => {
    if (!editor || editor.isFocused) return
    const next = html || '<p></p>'
    if (next !== editor.getHTML()) editor.commands.setContent(next, false)
  }, [editor, html])

  const insertText = (text) => editor?.chain().focus().insertContent(text).run()

  if (!editor) return null

  return (
    <>
      <div className="flex items-center gap-1 px-3 py-1.5 border-b border-gray-100 flex-wrap">
        <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="Bold"><b>B</b></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="Italic"><i>I</i></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="Underline"><u>U</u></ToolbarButton>
        <span className="w-px h-4 bg-gray-200 mx-1" />
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('left').run()} active={editor.isActive({ textAlign: 'left' })} title="Align left">⯇</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('center').run()} active={editor.isActive({ textAlign: 'center' })} title="Align center">≡</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('right').run()} active={editor.isActive({ textAlign: 'right' })} title="Align right">⯈</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().setTextAlign('justify').run()} active={editor.isActive({ textAlign: 'justify' })} title="Justify">☰</ToolbarButton>
        <span className="w-px h-4 bg-gray-200 mx-1" />
        <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="Bullet list">• List</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="Numbered list">1. List</ToolbarButton>
        <span className="w-px h-4 bg-gray-200 mx-1" />
        <ToolbarButton onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} title="Insert table">▦ Table</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} disabled={!editor.can().addRowAfter()} title="Add row">+Row</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} disabled={!editor.can().deleteRow()} title="Delete current row">−Row</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} disabled={!editor.can().addColumnAfter()} title="Add column">+Col</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} disabled={!editor.can().deleteColumn()} title="Delete current column">−Col</ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} disabled={!editor.can().deleteTable()} title="Delete table">✕Table</ToolbarButton>
        <span className="w-px h-4 bg-gray-200 mx-1" />
        <ToolbarButton onClick={() => insertText(quickInsert.entityName)} title="Insert entity name">+ Entity</ToolbarButton>
        <ToolbarButton onClick={() => insertText(quickInsert.auditorName)} disabled={!quickInsert.auditorName} title="Insert auditor name">+ Auditor</ToolbarButton>
        <ToolbarButton onClick={() => insertText(quickInsert.signatoryName)} disabled={!quickInsert.signatoryName} title="Insert signatory name">+ Signatory</ToolbarButton>
      </div>

      <div className={`px-4 py-3 ${minH} max-h-[420px] overflow-y-auto overflow-x-auto tiptap-editor`} onClick={() => editor.chain().focus().run()}>
        <div className="prose prose-sm max-w-none">
          <EditorContent editor={editor} />
        </div>
      </div>
    </>
  )
}

let _commentId = 0
const newCommentId = () => `c_${Date.now()}_${_commentId++}`
const isRatiosPoint = (point) => (point?.header || '').trim().toLowerCase() === 'financial ratios'

function Point({ point, displayNum, onChange, onRemove, onMove, isFirst, isLast, quickInsert }) {
  const comments = point.comments || []
  const setComments = (next) => onChange({ ...point, comments: next })
  const removeComment = async (i) => {
    if (!(await confirmDialog('Remove this comment?', 'The comment paragraph will be deleted.', 'Remove'))) return
    setComments(comments.filter((_, ci) => ci !== i))
  }

  return (
    <div className="border border-gray-300 rounded-lg mb-4 bg-white shadow-sm">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 bg-gray-50 rounded-t-lg">
        <span
          title="Assigned automatically by position within this note"
          className="w-9 h-7 flex items-center justify-center text-xs font-bold border border-gray-300 rounded bg-gray-100 text-gray-700 shrink-0"
        >{displayNum}</span>
        <input
          type="text"
          value={point.header || ''}
          onChange={e => onChange({ ...point, header: e.target.value })}
          placeholder="Topic (e.g. Method of Accounting)"
          className="flex-1 px-2 py-1 text-xs font-semibold border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400"
        />
        <button onClick={() => onMove(-1)} disabled={isFirst} title="Move up" className="text-gray-400 hover:text-gray-700 disabled:opacity-20 text-xs px-1">▲</button>
        <button onClick={() => onMove(1)} disabled={isLast} title="Move down" className="text-gray-400 hover:text-gray-700 disabled:opacity-20 text-xs px-1">▼</button>
        <button onClick={onRemove} title="Remove this point" className="text-red-400 hover:text-red-600 text-xs px-1.5">✕ Remove</button>
      </div>

      <RichText html={point.contentHtml} onChange={(html) => onChange({ ...point, contentHtml: html })} quickInsert={quickInsert} />

      {/* Financial Ratios: the CA's comments below the ratio table — each its
          own paragraph with the full editor; printed below the table, never
          touched when the table is brought up to date (utils/generalNotePoint.js). */}
      {(isRatiosPoint(point) || comments.length > 0) && (
        <div className="border-t border-gray-200 bg-gray-50/60 px-3 py-2 rounded-b-lg">
          <div className="text-[11px] font-semibold text-gray-600 mb-2">Comments on Ratios <span className="font-normal text-gray-400">— printed below the table</span></div>
          {comments.map((c, i) => (
            <div key={c.id} className="border border-gray-200 rounded bg-white mb-2">
              <div className="flex items-center justify-between px-3 py-1 border-b border-gray-100 bg-gray-50">
                <span className="text-[10px] text-gray-500">Paragraph {i + 1}</span>
                <button onClick={() => removeComment(i)} title="Remove this paragraph" className="text-red-400 hover:text-red-600 text-[10px]">✕ Remove</button>
              </div>
              <RichText html={c.html} minH="min-h-[60px]" quickInsert={quickInsert}
                onChange={(html) => setComments(comments.map((x, xi) => (xi === i ? { ...x, html } : x)))} />
            </div>
          ))}
          <button onClick={() => setComments([...comments, { id: newCommentId(), html: '<p></p>' }])}
            className="text-xs px-2 py-1 border border-blue-400 text-blue-700 rounded hover:bg-blue-50">+ Add Comment Paragraph</button>
        </div>
      )}
    </div>
  )
}

const fmtWhen = (iso) => formatDisplayDate(iso, { time: true })

// Copy from VERA Tools: the Related Party table prepared in VERA Tools >
// Related Parties, brought into this note's Related Party point after an
// on-screen confirmation.
function RelatedPartiesCopyDialog({ state, onCopy, onClose }) {
  const ref = useModalKeys({ onClose })
  const { stage, table, target, error } = state
  const btn = 'px-3 py-1.5 border border-gray-300 text-gray-700 rounded bg-white hover:bg-gray-50 text-xs font-medium'
  const primary = 'fsr-primary px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 text-xs font-medium'
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={ref} className="modal-box max-w-lg fsg-rp-copy-dialog" role="dialog" aria-modal="true" aria-labelledby="rp-copy-title" onClick={(e) => e.stopPropagation()}>
        {stage === 'none' && (
          <>
            <h3 id="rp-copy-title" className="text-sm font-bold text-gray-900">Nothing to copy yet</h3>
            <p className="mt-2 text-xs text-gray-600">No Related Parties table has been prepared for this year. Prepare it in <strong>VERA Tools &gt; Related Parties</strong> (mark the ledgers, get the summary from Tally, complete the worksheet), then copy it here.</p>
            <div className="mt-4 flex justify-end"><button className={btn} onClick={onClose}>OK</button></div>
          </>
        )}
        {stage === 'confirm' && (
          <>
            <h3 id="rp-copy-title" className="text-sm font-bold text-gray-900">Copy the Related Party table from VERA Tools?</h3>
            <p className="mt-2 text-xs text-gray-600">
              {target.exists
                ? <>This replaces the content of point <strong>{target.label} &ldquo;{target.header}&rdquo;</strong>. Its heading and position stay; anything typed in that point is replaced.</>
                : <>There is no Related Party point yet, so a new point <strong>&ldquo;{target.header}&rdquo;</strong> is added at the end.</>}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <dt className="text-gray-500">Related parties</dt><dd className="text-right font-semibold tabular-nums">{table.parties}</dd>
              <dt className="text-gray-500">Rows</dt><dd className="text-right font-semibold tabular-nums">{table.rows}</dd>
              <dt className="text-gray-500">Total of final amounts</dt><dd className="text-right font-semibold tabular-nums">&#8377; {fmtAmt(table.total)}</dd>
              <dt className="text-gray-500">Prepared in VERA Tools</dt><dd className="text-right tabular-nums">{fmtWhen(table.editedAt)}</dd>
            </dl>
            <div className="mt-4 flex justify-end gap-2">
              <button className={btn} onClick={onClose}>Cancel</button>
              <button className={primary} onClick={onCopy}>Copy into A/c Policy</button>
            </div>
          </>
        )}
        {stage === 'done' && (
          <>
            <h3 id="rp-copy-title" className="text-sm font-bold text-emerald-700">&#10003; Copied from VERA Tools</h3>
            <p className="mt-2 text-xs text-gray-700">Point <strong>{target.label} &ldquo;{target.header}&rdquo;</strong> now shows {table.parties} related part{table.parties === 1 ? 'y' : 'ies'} and {table.rows} row{table.rows === 1 ? '' : 's'}, total &#8377; {fmtAmt(table.total)}.</p>
            <div className="mt-4 flex justify-end"><button className={primary} onClick={onClose}>OK</button></div>
          </>
        )}
        {stage === 'failed' && (
          <>
            <h3 id="rp-copy-title" className="text-sm font-bold text-red-700">Not copied</h3>
            <p className="mt-2 text-xs text-gray-700">{error}</p>
            <div className="mt-4 flex justify-end"><button className={btn} onClick={onClose}>Close</button></div>
          </>
        )}
      </div>
    </div>
  )
}

export default function GeneralNotes({ entity, activeTB, prevTB, activeRsId }) {
  const [note, setNote] = useState(null) // { title, points: [...] }
  const [saveStatus, setSaveStatus] = useState('')
  const [auditors, setAuditors] = useState([])
  const [signatories, setSignatories] = useState([])
  const saveTimer = useRef(null)
  // The index on the left (PolicyIndex): its search, the point in view, and the scroll pane it follows.
  const [indexQuery, setIndexQuery] = useState('')
  const [activePointId, setActivePointId] = useState(null)
  const [section, setSection] = useState('policies')   // 'policies' | 'regulatory' (a Company's note has both)
  const pointsPaneRef = useRef(null)
  const indexSearchRef = useRef(null)
  const scrollLock = useRef(0)

  const entityPeriodId = activeTB?.entity_period_id
  // Only Company's default template has a ratios table, but the hook itself
  // is cheap to call for every constitution (same as BS/PL always do).
  const { data: finData, loading: finLoading } = useFinancials(activeTB, prevTB, entity, activeRsId)

  useEffect(() => {
    if (!entity?.id) return
    fsgApi?.listAuditors(entity.id).then(setAuditors).catch(() => setAuditors([]))
    fsgApi?.listSignatories(entity.id).then(setSignatories).catch(() => setSignatories([]))
  }, [entity?.id])

  useEffect(() => {
    if (!entity?.id || !entityPeriodId) { setNote(null); return }
    // For a Company, wait for the financials fetch to finish before seeding
    // a brand-new note, so the Financial Ratios point can be filled with
    // real figures on this very first save instead of the blank template
    // (which the CA would otherwise have to notice and refresh by hand).
    // Every other constitution's template doesn't use financials at all, so
    // it never waits. Re-fires once finLoading flips to false.
    const waitingOnFinancials = entityNouns(entity).isCompany && finLoading
    let live = true
    fsgApi?.getGeneralNotes(entity.id, entityPeriodId).then(async saved => {
      if (!live) return
      if (saved && Array.isArray(saved.points)) {
        const upgraded = upgradeCompanyPolicy(saved, entity, computeRatios(finData))
        if (upgraded !== saved) {
          try {
            // One authorized save atomically retains the complete previous note.
            await fsgApi.saveGeneralNotes(entity.id, entityPeriodId, upgraded)
            if (live) { setNote(upgraded); setSaveStatus('Default updated; your edits retained') }
          } catch (err) {
            if (live) { setNote(saved); setSaveStatus('Could not update default; saved policy retained') }
            console.error('Failed to upgrade default General Notes:', err)
          }
          return
        }
        // The old italic working note above the ratios table goes, once; the
        // Financial Ratios table follows the financial statements as they
        // are now (utils/ratioTable.js) — every other point is untouched.
        let clean = withNonCompanySections(withoutRatioIntro(saved), entity)
        if (entityNouns(entity).isCompany) clean = withCurrentTitleDeedsText(clean)   // a point still on the old standard wording takes the current one
        clean = withMarkedBlanks(clean)   // T-147: blanks to fill shown as {…} in red
        if (!finLoading && finData) clean = refreshRatiosInNote(clean, finData)
        setNote(clean)
        if (clean !== saved) fsgApi?.saveGeneralNotes(entity.id, entityPeriodId, clean).catch(err => console.error('Failed to save General Notes:', err))
        return
      }
      if (waitingOnFinancials) return
      // Nothing saved yet — the prefilled default template only exists on
      // screen until something is actually edited (persist() below is what
      // triggers a save), so PDF/Excel generation would silently see
      // nothing. Save it immediately so it's already in the DB the first
      // time this note is ever opened, not just once the CA edits a field.
      const initialRatios = computeRatios(finData)
      const defaultNote = defaultGeneralNote(entity, initialRatios)
      setNote(defaultNote)
      fsgApi?.saveGeneralNotes(entity.id, entityPeriodId, defaultNote).catch(err => console.error('Failed to save default General Notes template:', err))
    }).catch(() => {
      if (!live) return
      if (waitingOnFinancials) return
      const initialRatios = computeRatios(finData)
      setNote(defaultGeneralNote(entity, initialRatios))
    })
    return () => { live = false }
  }, [entity?.id, entityPeriodId, finLoading, finData])

  const [rpCopy, setRpCopy] = useState(null)   // Copy from VERA Tools dialog

  const persist = useCallback((next) => {
    next = withNonCompanySections(next, entity)
    setNote(next)
    if (!entity?.id || !entityPeriodId) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      fsgApi?.saveGeneralNotes(entity.id, entityPeriodId, next)
        .then(() => setSaveStatus('Saved'))   // quiet and permanent — no flashing message while typing
        .catch(err => { console.error('Failed to save General Notes:', err); setSaveStatus('Error saving') })
    }, 600)
  }, [entity?.id, entityPeriodId])

  const updatePoint = (idx, updated) => {
    const points = note.points.map((p, i) => i === idx ? updated : p)
    persist({ ...note, points })
  }

  // A Company's note has two sections in one list of points: Significant Accounting Policies, then Additional Regulatory
  // Information from `split` on (-1: one section only). An edit keeps the split where it belongs, and pins it on the note.
  const savedSplit = regulatoryStart(note)
  const split = savedSplit < 0 ? (note?.points.length || 0) : savedSplit
  const withSplit = (next, nextSplit) => ({ ...next, regulatoryStart: nextSplit })

  const addPoint = () => {
    const blank = { id: newPointId(), header: '', contentHtml: '<p></p>' }
    if (split >= 0 && section === 'policies') {
      const points = [...note.points.slice(0, split), blank, ...note.points.slice(split)]
      persist(withSplit({ ...note, points }, split + 1))
      return
    }
    persist(withSplit({ ...note, points: [...note.points, blank] }, split))
  }

  const removePoint = async (idx) => {
    if (!(await confirmDialog('Remove this point?', note.points[idx]?.header ? `"${note.points[idx].header}" will be deleted.` : 'The point will be deleted.', 'Remove'))) return
    persist(withSplit({ ...note, points: note.points.filter((_, i) => i !== idx) }, split >= 0 && idx < split ? split - 1 : split))
  }

  const movePoint = (idx, dir) => {
    const points = [...note.points]
    const target = idx + dir
    if (target < 0 || target >= points.length) return
    // A point moves within its own section only.
    if (split >= 0 && (idx < split) !== (target < split)) return
    ;[points[idx], points[target]] = [points[target], points[idx]]
    persist(withSplit({ ...note, points }, split))
  }

  // The default template only ever seeds a BRAND NEW
  // note — once something is saved for this entity/period, opening the tab
  // just loads it, same as any CA-edited note would. This is the deliberate
  // escape hatch for "I want the tool's current standard template here
  // instead", e.g. after Company's template was rewritten but this entity
  // already had the old one on file. Company ratio/RPT disclosures survive
  // this reset, as they do an Excel upload.
  const resetToDefault = async () => {
    if (!(await confirmDialog('Reset to the standard template?', [
      `Load the standard wording for ${entity?.constitution_display || 'this constitution'} into "${note.title || 'this note'}"?`,
      entityNouns(entity).isCompany
        ? 'Other wording will be replaced. Saved Financial Ratios and Related Party disclosures stay unchanged. This cannot be undone.'
        : 'Anything you typed or changed will be lost. This cannot be undone.',
    ], 'Reset'))) return
    try {
      persist(resetGeneralNote(entity, computeRatios(finData), note))
    } catch (err) {
      await tellDialog('Could not reset Policy', friendlyError(err))
    }
  }

  // Scoped alternative to resetToDefault: only the Financial Ratios point's
  // table is recomputed and replaced, so re-pulling figures after the TB
  // changes doesn't discard anything the CA typed elsewhere in this note.
  // Recomputes the Financial Ratios table from the financial statements, but
  // a row the CA has hand-typed a different Numerator/Denominator Value into
  // since the last auto-fill is left exactly as typed (styled violet) rather
  // than silently overwritten — detected by diffing the table's current
  // figures against note.ratioAutoSnapshot, the baseline this same function
  // (and the initial template) last wrote in. Only Numerator/Denominator
  // Value can be overridden this way; Current Year/Previous Year/Variance %
  // are always recomputed from whichever Numerator/Denominator Value ends up
  // in play (freshly pulled or hand-typed) so the row stays internally
  // consistent.
  const refreshRatios = () => {
    const idx = note.points.findIndex(pt => (pt.header || '').trim() === 'Financial Ratios')
    if (idx === -1) {
      tellDialog('Financial Ratios not found', 'No point in this note has the exact heading "Financial Ratios". Rename a point to that heading, or use "Reset to Default Template".')
      return
    }
    if (!computeRatios(finData)) {
      tellDialog('Figures are not ready yet', 'Make sure a Trial Balance is open and has finished loading, then try again.')
      return
    }
    persist(refreshRatiosInNote(note, finData))
  }

  // T-047: finished in the VERA style (How to Fill sheet, blue headers, yellow input cells) — utils/veraExcel.js.
  const saveRatioWorkbook = async (wb, defaultPath, spec) => {
    const buf = await finishWorkbook(wb, spec)
    const result = await fsgApi?.saveFileDialog({ defaultPath, filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }] })
    if (result?.filePath && buf) {
      await fsgApi?.writeFile(result.filePath, Array.from(new Uint8Array(buf)))
      return true
    }
    return false
  }

  // T-043: the whole Policy as an Excel format — blank (with a worked example)
  // or filled with the current wording — and its upload, which rebuilds every
  // section after a confirmation. Sections are lettered (a), (b) ... by the app.
  const downloadPolicyFormat = async (filled) => {
    try {
      const eName = (entity?.name || 'Entity').replace(/[^A-Za-z0-9]+/g, '_')
      const wb = withoutLegacyPolicyGuide(filled ? buildPolicyFilledWorkbook(note) : buildPolicyBlankWorkbook())
      const saved = await saveRatioWorkbook(wb, filled ? `${eName}_Policy.xlsx` : 'Policy_Format.xlsx', policyExcelSpec(filled ? 'filled' : 'template'))
      if (saved) { setSaveStatus('Saved'); setTimeout(() => setSaveStatus(''), 1500) }
    } catch (e) { tellDialog('Download failed', e?.message || '') }
  }
  const uploadPolicyFormat = async () => {
    try {
      const result = await fsgApi?.openFileDialog({ filters: [{ name: 'Excel Workbook', extensions: ['xlsx', 'xls'] }], properties: ['openFile'] })
      const filePath = result?.filePaths?.[0]
      if (!filePath) return
      const bytes = await fsgApi?.readFile(filePath)
      const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' })
      const { points, warnings, errors, regulatoryStart: uploadedSplit } = parsePolicyWorkbook(wb, note)
      if (errors.length) { await tellDialog('The file could not be used', errors.slice(0, 8).join('\n')); return }
      const { ok } = await askDialog({
        title: 'Replace this year\'s policies?',
        text: [`The resulting note has ${points.length} section${points.length !== 1 ? 's' : ''}, replacing ordinary sections in the current note of ${note.points.length}. To keep a copy, cancel and download "Policy Format (Filled)" first.`,
          uploadedSplit !== undefined ? `${uploadedSplit < 0 ? points.length : uploadedSplit} Significant Accounting Policies; ${uploadedSplit < 0 ? 0 : points.length - uploadedSplit} Other Disclosures (Additional Regulatory Information).` : 'Older template: the existing heading-based split will be used.',
          'Existing Financial Ratios and Related Party disclosures are retained unchanged. The template can change their sequence; omitted sections are kept at the end of Additional Regulatory Information.',
          warnings.length ? `Note:\n${warnings.slice(0, 5).join('\n')}` : ''],
        list: [...points.slice(0, 12).map((p, i) => ({ label: `${noteLabel({ points, regulatoryStart: uploadedSplit }, i)} ${p.header}` })), ...(points.length > 12 ? [{ label: `and ${points.length - 12} more` }] : [])],
        confirmLabel: 'Replace', cancelLabel: 'Cancel', tone: 'warning',
      })
      if (!ok) return
      persist({ ...note, ...(entityNouns(entity).isCompany ? { policyTemplateVersion: COMPANY_POLICY_VERSION } : {}), regulatoryStart: uploadedSplit, points: points.map(p => ({ ...p, id: p.id || newPointId() })) })
      setSection(uploadedSplit === 0 ? 'regulatory' : 'policies')
      setActivePointId(null)
    } catch (e) { tellDialog('Upload failed', e?.message || '') }
  }

  // A blank, reusable template — just the 11 Particulars/Numerator/
  // Denominator rows, no figures — for filling in by hand or reusing on
  // another Company.
  const downloadRatioTemplate = async () => {
    try {
      const saved = await saveRatioWorkbook(buildRatioBlankTemplate(), 'Financial_Ratios_Template.xlsx', ratioExcelSpec('template'))
      if (saved) { setSaveStatus('Template saved'); setTimeout(() => setSaveStatus(''), 1500) }
    } catch (e) { tellDialog('Download failed', e?.message || '') }
  }

  // A snapshot of whatever the Financial Ratios point currently shows
  // (freshly computed or previously hand-edited) — for reviewing/adjusting
  // in Excel before uploading it back.
  const downloadRatioFilled = async () => {
    try {
      const eName = (entity?.name || 'Entity').replace(/[^A-Za-z0-9]+/g, '_')
      const saved = await saveRatioWorkbook(buildRatioFilledWorkbook(computeRatios(finData)), `${eName}_Financial_Ratios.xlsx`, ratioExcelSpec('filled'))
      if (saved) { setSaveStatus('Saved'); setTimeout(() => setSaveStatus(''), 1500) }
    } catch (e) { tellDialog('Download failed', e?.message || '') }
  }

  // Reads a filled-in workbook back and rebuilds ONLY the Financial Ratios
  // point from it — same scoped-replace as refreshRatios, so the rest of
  // the note (and anything typed into other points) is never touched.
  const uploadRatioTemplate = async () => {
    try {
      const result = await fsgApi?.openFileDialog({ filters: [{ name: 'Excel Workbook', extensions: ['xlsx', 'xls'] }], properties: ['openFile'] })
      const filePath = result?.filePaths?.[0]
      if (!filePath) return
      const bytes = await fsgApi?.readFile(filePath)
      const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' })
      const { rows: parsedRows, matched, unmatched, extraRows } = parseRatioWorkbook(wb)

      const idx = note.points.findIndex(pt => (pt.header || '').trim() === 'Financial Ratios')
      if (idx === -1) {
        tellDialog('Financial Ratios not found', 'No point in this note has the exact heading "Financial Ratios". Rename a point to that heading, or use "Reset to Default Template".')
        return
      }
      const rebuilt = defaultPointsCompany(entity, parsedRows).find(pt => pt.header === 'Financial Ratios')
      const points = note.points.map((pt, i) => i === idx ? { ...pt, contentHtml: rebuilt.contentHtml } : pt)
      persist({ ...note, points })

      let msg = `Uploaded \u2014 ${matched} of ${RATIO_ROWS_META.length} rows matched.`
      if (unmatched.length) msg += ` Not found in the file (left blank): ${unmatched.join(', ')}.`
      if (extraRows.length) msg += ` Ignored row(s) that don't match a known ratio: ${extraRows.join(', ')}.`
      await tellDialog('Ratios uploaded', msg, { tone: 'info' })
    } catch (e) { tellDialog('Upload failed', e?.message || '') }
  }

  // The index: choosing an entry brings its point to the top of the editor pane;
  // scrolling the editor marks the point in view in the index.
  const selectPoint = useCallback((id) => {
    const pane = pointsPaneRef.current
    const el = pane?.querySelector(`[data-point-id="${id}"]`)
    if (!pane || !el) return
    setActivePointId(id)
    scrollLock.current = Date.now() + 600   // the scroll that follows is ours: do not let it re-mark another point
    pane.scrollTop = el.offsetTop - 8   // the pane is `relative`, so offsetTop is measured from it
    el.classList.add('fsg-policy-flash')
    setTimeout(() => el.classList.remove('fsg-policy-flash'), 1200)
  }, [])

  const onPointsScroll = useCallback(() => {
    if (Date.now() < scrollLock.current) return
    const pane = pointsPaneRef.current
    if (!pane) return
    const nodes = pane.querySelectorAll('[data-point-id]')
    if (!nodes.length) return
    const line = pane.scrollTop + 24
    let current = nodes[0]
    for (const node of nodes) { if (node.offsetTop <= line) current = node; else break }
    // At the very bottom the last point is the one in view, even when it is short.
    if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2) current = nodes[nodes.length - 1]
    setActivePointId(current.dataset.pointId)
  }, [])

  // "/" opens the index search, as in the Tax Audit clause list; never while typing somewhere.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (!indexSearchRef.current) return
      e.preventDefault()
      indexSearchRef.current.focus()
      indexSearchRef.current.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  if (!activeTB) return <div className="flex items-center justify-center h-full text-gray-400 text-sm">Load a Trial Balance on the Trial Balance screen first.</div>
  // VERA Tools > Related Parties prepares the Related Party table; this brings
  // it into the Related Party point here (asks first, on screen). The time is
  // recorded on the working, so Financial Statement Review does not offer it again.
  const isCompanyNote = entityNouns(entity).isCompany
  const openRelatedPartiesCopy = async () => {
    try {
      const rp = await fsgApi?.getRelatedParties(entity.id, entityPeriodId)
      const table = preparedTable(rp, { isCompany: isCompanyNote })
      setRpCopy(table ? { stage: 'confirm', table, rp, target: relatedPartyTarget(note, { isCompany: isCompanyNote }) } : { stage: 'none' })
    } catch (err) {
      setRpCopy({ stage: 'failed', error: friendlyError(err) })
    }
  }
  const copyRelatedParties = async () => {
    const { table, rp } = rpCopy
    const { note: next, target } = withRelatedPartyTable(note, table.html, { isCompany: isCompanyNote })
    try {
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
      await fsgApi?.saveGeneralNotes(entity.id, entityPeriodId, next)
      setNote(next)
      setSaveStatus('Saved')
    } catch (err) {
      setRpCopy({ stage: 'failed', error: friendlyError(err) })
      return
    }
    try { await fsgApi?.saveRelatedParties(entity.id, entityPeriodId, { ...rp, sentAt: new Date().toISOString() }) } catch { /* copied; only the reminder may repeat */ }
    setRpCopy({ stage: 'done', table, target })
  }

  if (!note) return <div className="flex items-center justify-center h-full text-gray-400">Loading...</div>

  const primaryAuditor = auditors[0]
  const primarySignatory = signatories[0]
  const quickInsert = {
    entityName: entity?.name || '',
    auditorName: primaryAuditor ? `${primaryAuditor.firm_name || ''}${primaryAuditor.firm_name ? ', ' : ''}${primaryAuditor.name || ''}` : '',
    signatoryName: primarySignatory ? `${primarySignatory.name || ''}${primarySignatory.designation ? ' (' + primarySignatory.designation + ')' : ''}` : '',
  }

  // The points the open tab shows (all of them when the note has one section only).
  const showRegulatory = split >= 0 && section === 'regulatory'
  const rangeStart = showRegulatory ? split : 0
  const rangeEnd = split >= 0 && !showRegulatory ? split : note.points.length
  const visiblePoints = note.points.slice(rangeStart, rangeEnd)

  const toolBtn = 'px-2.5 py-1 border border-gray-300 text-gray-600 rounded bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 transition text-xs font-medium'

  return (
    <div className="flex flex-col h-full overflow-hidden bg-white">
      <div className="flex-shrink-0 bg-white border-b border-gray-300 px-6 py-4">
        <div className="flex justify-between items-center gap-3">
          <div className="flex items-center gap-2 flex-1">
            <span className="w-16 h-8 flex items-center justify-center text-xs font-bold border border-gray-300 rounded bg-gray-100 text-gray-700 shrink-0">
              Note {note.position === 'last' ? '(Last)' : '1'}
            </span>
            <input
              type="text"
              value={note.title}
              onChange={e => persist({ ...note, title: e.target.value })}
              className="flex-1 max-w-md px-2 py-1.5 text-sm font-bold border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder="Note title (e.g. Significant Accounting Policies)"
            />
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {/* Saves happen by themselves as you type. Only a failure is loud; otherwise a small grey tick that stays put. */}
            {saveStatus && (saveStatus.includes('Error')
              ? <span className="text-xs font-medium text-red-600">{saveStatus}</span>
              : <span className="text-[11px] text-gray-400 w-14 text-right" title="Changes are saved automatically">✓ {saveStatus}</span>)}
            <button onClick={addPoint} className="fsr-primary px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-sm font-medium">+ Add Point</button>
          </div>
        </div>
        {/* Toolbar: grouped and wrapping, so every action stays visible at any window width (was one long unwrapped row). */}
        <div className="fsg-policy-toolbar flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded border border-gray-200 bg-gray-50 px-2 py-1.5">
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mr-1">Policy Excel</span>
            <button
              onClick={() => downloadPolicyFormat(false)}
              title="Download a blank Policy format in Excel, with a worked example: one row per paragraph or bullet, under its section heading"
              className={`fsg-policy-blank ${toolBtn}`}
            >⬇ Blank</button>
            <button
              onClick={() => downloadPolicyFormat(true)}
              title="Download this Policy as it reads now, in the same Excel format, to edit or reuse for another client"
              className={`fsg-policy-filled ${toolBtn}`}
            >⬇ Filled</button>
            <button
              onClick={uploadPolicyFormat}
              title="Upload a filled Policy format: each Section heading becomes a section, lettered (a), (b), (c) ... automatically"
              className={`fsg-policy-upload ${toolBtn}`}
            >⬆ Upload</button>
          </div>
          {entityNouns(entity).isCompany && (
            <div className="flex flex-wrap items-center gap-1.5 rounded border border-gray-200 bg-gray-50 px-2 py-1.5">
              <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mr-1">Financial Ratios</span>
              <button
                onClick={refreshRatios}
                disabled={finLoading}
                title="Recompute only the Financial Ratios table's Current Year / Previous Year / Variance % from the financial statements — every other point is left exactly as it is"
                className={`${toolBtn} disabled:opacity-40`}
              >↻ Refresh from Financials</button>
              <button
                onClick={downloadRatioTemplate}
                title="Download a blank Financial Ratios workbook — just the 11 rows and column headers, no figures"
                className={toolBtn}
              >⬇ Blank</button>
              <button
                onClick={downloadRatioFilled}
                title="Download the Financial Ratios table exactly as it currently reads, to review or edit in Excel"
                className={toolBtn}
              >⬇ Filled</button>
              <button
                onClick={uploadRatioTemplate}
                title="Upload a filled-in Financial Ratios workbook — rebuilds only the Financial Ratios point from it, every other point is left exactly as it is"
                className={toolBtn}
              >⬆ Upload</button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 rounded border border-gray-200 bg-gray-50 px-2 py-1.5">
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mr-1">Related Parties</span>
            <button
              onClick={openRelatedPartiesCopy}
              title="Bring the Related Party table prepared in VERA Tools > Related Parties into the Related Party point (asks first)"
              className={`fsg-rp-copy ${toolBtn}`}
            >&#11015; Copy from VERA Tools</button>
          </div>
          <button
            onClick={resetToDefault}
            title="Reload the standard wording; a Company's saved Financial Ratios and Related Party disclosures are retained"
            className="px-2.5 py-1 border border-gray-300 text-gray-600 rounded bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition text-xs font-medium"
          >↺ Reset to Default Template</button>
        </div>
        <div className="flex items-center gap-4 mt-2">
          <span className="text-xs text-gray-500">
            {split >= 0
              ? `This whole section is a single note: the points of each tab are lettered (a), (b), (c)... and ${REGULATORY_HEADING} starts again at (a).`
              : 'This whole section is a single note, with every point below lettered (a), (b), (c)... within it.'}
          </span>
          <span className="text-xs font-medium text-gray-600">Place as</span>
          <div className="flex items-center gap-1 rounded border border-gray-300 overflow-hidden shrink-0">
            <button
              onClick={() => persist({ ...note, position: 'first' })}
              className={`px-2 py-1 text-[11px] font-medium transition ${(!note.position || note.position === 'first') ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              title="Occupies Note 1 — every other note (Share Capital, PPE, etc.) is pushed down to start from Note 2"
            >Note 1</button>
            <button
              onClick={() => persist({ ...note, position: 'last' })}
              className={`px-2 py-1 text-[11px] font-medium transition border-l border-gray-300 ${note.position === 'last' ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              title="Appended after every other note — everything else keeps its usual numbering unchanged"
            >Note (Last)</button>
          </div>
        </div>
        <div className="mt-1 text-[11px] text-gray-400">
          {primaryAuditor ? `Auditor: ${primaryAuditor.firm_name || primaryAuditor.name}` : ''} {primarySignatory ? `${primaryAuditor ? '· ' : ''}Signatory: ${primarySignatory.name}` : ''}
        </div>
      </div>

      {split >= 0 && (
        <div className="flex-shrink-0 flex gap-1 border-b border-gray-300 bg-gray-50 px-6 pt-2" role="tablist" aria-label="General Notes sections">
          {[
            { id: 'policies', label: 'Significant Accounting Policies', count: split },
            { id: 'regulatory', label: REGULATORY_HEADING, count: note.points.length - split },
          ].map(tab => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => { setSection(tab.id); setActivePointId(null); if (pointsPaneRef.current) pointsPaneRef.current.scrollTop = 0 }}
              className={`px-4 py-2 text-xs font-semibold rounded-t border border-b-0 transition ${section === tab.id ? 'bg-white text-blue-700 border-gray-300 -mb-px' : 'bg-gray-100 text-gray-600 border-transparent hover:bg-white'}`}
            >{tab.label} <span className="ml-1 text-[10px] font-normal text-gray-400">({tab.count})</span></button>
          ))}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
      <PolicyIndex
        points={visiblePoints}
        activeId={activePointId ?? visiblePoints[0]?.id}
        onSelect={selectPoint}
        onMove={(idx, dir, id) => {
          movePoint(idx + rangeStart, dir)
          // The moved point stays the active one and the editor follows it to its new place.
          setTimeout(() => selectPoint(id), 0)
        }}
        query={indexQuery}
        onQuery={setIndexQuery}
        searchRef={indexSearchRef}
      />
      <div ref={pointsPaneRef} onScroll={onPointsScroll} className="fsg-policy-points relative flex-1 min-w-0 overflow-y-auto p-6">
        {visiblePoints.map((pt, i) => {
          const idx = rangeStart + i
          return (
          <div key={pt.id} data-point-id={pt.id} className="rounded-lg transition-shadow">
          <Point
            point={pt}
            displayNum={noteLabel(note, idx)}
            onChange={(updated) => updatePoint(idx, updated)}
            onRemove={() => removePoint(idx)}
            onMove={(dir) => movePoint(idx, dir)}
            isFirst={i === 0}
            isLast={i === visiblePoints.length - 1}
            quickInsert={quickInsert}
          />
          </div>
          )
        })}
        {visiblePoints.length === 0 && (
          <div className="text-center text-gray-400 text-sm py-10">No points yet — click "+ Add Point" to start.</div>
        )}
      </div>
      </div>
      {rpCopy && <RelatedPartiesCopyDialog state={rpCopy} onCopy={copyRelatedParties} onClose={() => setRpCopy(null)} />}
    </div>
  )
}
