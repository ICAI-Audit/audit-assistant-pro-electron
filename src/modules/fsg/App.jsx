import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import TopBar from './components/Layout/TopBar'
import { fsrPrefs } from '../../lib/fsrPrefs'
import NavTabs, { TOP_SHORTCUTS } from './components/Layout/NavTabs'
import BalanceProbe from './components/Layout/BalanceProbe'
import { ConsolidationContext } from './utils/consolidationSelection'
import { consolidatedPeriodOf } from './utils/consolidatedPeriod'
import SettingsModal from './components/shared/SettingsModal'
import BranchModeBar from './components/shared/BranchModeBar'
import AdjustmentNotice from './components/shared/AdjustmentNotice'
import LockBanner from './components/shared/LockBanner'
import { undo as undoCategorisation, redo as redoCategorisation, canUndo as canUndoCat, canRedo as canRedoCat, subscribeUndo, peekUndoLabel, peekRedoLabel } from './utils/undoManager'
import { fsgApi } from './api.js'
import { tbDisplayName } from './utils/tbVersions'
import { getPortalRoot } from './portalRoot.js'
import RelatedPartiesPrompt from './components/RelatedParties/RelatedPartiesPrompt'

// Each screen is loaded when it is first opened, so opening the module does not wait for all of them.
const Master = lazy(() => import('./components/Master'))
const BranchMaster = lazy(() => import('./components/BranchMaster'))
const UploadTB = lazy(() => import('./components/TrialBalance/UploadTB'))
const ActualTBTable = lazy(() => import('./components/TrialBalance/ActualTBTable'))
const StockPage = lazy(() => import('./components/Stock/StockPage'))
const MappingRules = lazy(() => import('./components/MappingRules'))
const MappedTB = lazy(() => import('./components/MappedTB'))
const MappedTBWithRemarks = lazy(() => import('./components/MappedTBWithRemarks'))
const Exceptions = lazy(() => import('./components/Exceptions'))
const ExceptionReport = lazy(() => import('./components/ExceptionReport'))
const DepreciationIT = lazy(() => import('./components/DepreciationIT'))
const DepreciationComp = lazy(() => import('./components/DepreciationComp'))
const BS = lazy(() => import('./components/BS'))
const PL = lazy(() => import('./components/PL'))
const CFS = lazy(() => import('./components/CFS'))
const TaxComputation = lazy(() => import('./components/TaxComputation'))
const DeferredTax = lazy(() => import('./components/DeferredTax'))
const Notes = lazy(() => import('./components/Notes'))
const Annexures = lazy(() => import('./components/Annexures'))
const ITR = lazy(() => import('./components/ITR'))
const Ratio = lazy(() => import('./components/Ratio'))
const Format = lazy(() => import('./components/Format'))
const GuidanceNote = lazy(() => import('./components/GuidanceNote'))
const GeneralNotes = lazy(() => import('./components/GeneralNotes'))
const GenerateFinancials = lazy(() => import('./components/GenerateFinancials'))

const THEME_KEY = 'vera-theme'

// Top-level menu bar (T-045): Master > TB > Inventory > Mapping > Dep > BS > PL > CFS > Notes > Policy > Annex > Features > Exception > Review Financials
// 'Master', 'TB' and 'Mapping' are dropdown groups (hover/click,
// or their Ctrl+Shift mnemonic). Master's dropdown mirrors its own page
// sections — Auditee Details, Financial Period, Auditor, Signatory, Mapping
// Rules — each jumping straight to that section (see Master/index.jsx's
// LEAF_MODAL_TYPE). Trial Balance embeds Upload TB / Actual TB / Mapped TB /
// Mapped TB (Remarks). (Journal Entry was removed in T-082: adjustments are made on the Mapped TB.) Mapping groups the mapping workflow —
// Rectification / Recategorisation (renamed from the old standalone
// "Categorisation" tab) / Mapped TB / Mapping Rules. "Mapped TB" and
// "Mapping Rules" are deliberately reachable from two groups (Trial
// Balance / Master respectively, as well as from Mapping) — same leaf
// label, same render case, just listed in more than one dropdown.
// Screens whose figures come from the Trial Balance's closing balances: they say when those are revised by Adjustments.
const ADJUSTMENT_NOTICE_TABS = new Set([
  'BS', 'PL', 'CFS', 'Notes', 'Annex', 'Reco', 'Check Control', 'Review Financials', 'Ratio: Form 26 (Old Name - 3CD)', 'Ratio: Company Additional Disclosure Ratio', 'Ratio: Analytical Ratios', 'Inventory',
  'Dep (Books)', 'Dep (Income Tax)', 'Tax Computation', 'Deferred Tax', 'ITR: BS', 'ITR: PL', 'ITR: BS Details', 'ITR: PL Details',
  'Rectification / Recategorisation', 'Mapped TB (Remarks)',
])
// T-035: screens that hold the year's data show the lock banner when that year
// is locked or final (Mapped TB and Rectification render their own).
const LOCK_BANNER_TABS = new Set([
  'Upload TB', 'Actual TB', 'Mapped TB (Remarks)', 'Inventory',
  'Dep (Books)', 'Dep (Income Tax)', 'BS', 'PL', 'CFS', 'Notes', 'A/c Policy', 'Annex', 'Reco',
  'Tax Computation', 'Deferred Tax', 'Ratio: Form 26 (Old Name - 3CD)', 'Ratio: Company Additional Disclosure Ratio', 'Ratio: Analytical Ratios', 'ITR: BS', 'ITR: PL', 'ITR: BS Details', 'ITR: PL Details',
  'Check Control', 'Review Financials',
])
// T-038: "General Notes" is shown as "Policy" (Ctrl+Shift+O); PPE removed from Features.
// T-045: Trial Balance shown as TB, Stock as Inventory, Annex & Reco as Annex (its reconciliation moved to Features > Reco), Generate Financials as Review Financials.
// T-088 (owner, 27 Nov 2026): no Master tab. The Auditee button in the top bar opens the Auditee page, which holds the items of TAB_GROUPS.Master
// (TopBar.jsx) and its page; Ctrl+Shift+M opens that page.
const TABS = ['TB', 'Inventory', 'Mapping', 'Dep', 'BS', 'PL', 'CFS', 'Notes', 'A/c Policy', 'Annex', 'Features', 'Check Control', 'Review Financials']
// ICAI VERA: the Auditee is the engagement's client and the Financial Year comes
// from the engagement, so Master has no Financial Period leaf (T-019).
const TAB_GROUPS = {
  'Master': ['Auditee Details', 'Auditor', 'Signatory', 'Branch Master', 'Mapping Rules'],
  'TB': ['Upload TB', 'Actual TB', 'Mapped TB', 'Mapped TB (Remarks)'],
  'Mapping': ['Rectification / Recategorisation', 'Mapped TB', 'Mapping Rules'],
  // T-036: Dep (Comp) shown as Dep (Books), Dep (IT) as Dep (Income Tax); Dep (Old) removed.
  'Dep': ['Dep (Books)', 'Dep (Income Tax)'],
  // Features submenu with ITR, Ratio
  'Features': ['ITR', 'Tax Computation', 'Deferred Tax', 'Ratio', 'Reco', 'Format', 'ICAI Guidance Note'],
  // T-049: Ratio is a group of three screens (Form 3CD shown as Form 26 (Old Name - 3CD)).
  'Ratio': ['Ratio: Form 26 (Old Name - 3CD)', 'Ratio: Company Additional Disclosure Ratio', 'Ratio: Analytical Ratios'],
  // Blank Schedule III format (BS, P&L, notes, Fill Details) per constitution.
  'Format': ['Format: Proprietorship', 'Format: Partnership', 'Format: LLP', 'Format: Company'],
  // T-093: ICAI Guidance Notes (PDF reference) per constitution.
  'ICAI Guidance Note': ['GN: Guidance note FS of NCE', 'GN: Guidance Note on FS of LLP', 'GN: Guidance Note on FS of Corporate (Non Ind AS)'],
  // ITR-format BS/PL editable form (opens the layout matching the entity's
  // constitution — Individual/HUF/Proprietorship, Partnership/LLP, or Company).
  // Leaf labels are prefixed "ITR: " so they can't collide with the Schedule III
  // 'BS'/'PL' tabs' own switch cases below.
  'ITR': ['ITR: BS', 'ITR: PL', 'ITR: BS Details', 'ITR: PL Details'],
}
// ICAI VERA hosts this screen inside one window: FSG_Bharat's "New window"
// pop-outs, PostgreSQL connection gate and window-title handling are not used.
// `context` comes from fsg:context:open for the selected VERA engagement:
// { entity, entityPeriodId, engagement, client, financialPeriod }.
export default function App({ context, initialTab }) {
  // initialTab: ICAI VERA can open a given tab (?tab=policy opens A/c Policy).
  const [activeTab, setActiveTab]     = useState(initialTab || 'Upload TB')
  const [entity, setEntity]           = useState(null)
  // Bumped when the Related Parties prompt copies into A/c Policy, so an open A/c Policy reloads the note.
  const [policyKey, setPolicyKey]     = useState(0)
  const [activeTB, setActiveTB]       = useState(null)
  const [prevTB, setPrevTB]           = useState(null)   // previous year TB
  const [highlightNote, setHighlightNote] = useState(null) // note number to jump to in Notes tab
  const [annexureTarget, setAnnexureTarget] = useState(null) // { noteNum, subnote, key } to jump to in Annexures tab
  const [activeRsId, setActiveRsId]   = useState(null)
  const [bsBalanced, setBsBalanced]   = useState(null)   // null: nothing to judge yet; the Balance Sheet tab is green / light red from it
  const dbOk = true   // the database is VERA's local SQLite store
  const rootRef = useRef(null)
  const [showSettings, setShowSettings] = useState(false)
  const [theme, setTheme]             = useState(() => localStorage.getItem(THEME_KEY) || 'blue')
  const [numFormat, setNumFormat]     = useState(() => localStorage.getItem('vera-numFormat') || 'as_is')

  // ── Financial Year ↔ Trial Balance linkage ───────────────────────────────
  // Every TB is compulsorily tied to one Auditee↔FY (entity_period_id).
  // Picking a period in the TopBar's FY badge resolves and loads whichever
  // TB belongs to it — automatically if there's exactly one (no repeated
  // "select a TB" prompting once it's been done once), asking only when
  // there's a genuine ambiguity (more than one TB for that period) or
  // nothing uploaded yet for it at all.
  const [entityPeriods, setEntityPeriods]           = useState([])
  const [currentEntityPeriodId, setCurrentEntityPeriodId] = useState(null)
  const [tbChoicePrompt, setTbChoicePrompt]         = useState(null) // { tbs: [...] } when >1 TB matches a period
  const [noTBForPeriod, setNoTBForPeriod]           = useState(false)

  const resolveTBForPeriod = useCallback(async (entityPeriodId) => {
    setTbChoicePrompt(null)
    setNoTBForPeriod(false)
    setPrevTB(null)
    if (!entityPeriodId) { setActiveTB(null); return }
    let resolvedActiveTBId = null
    try {
      const tbs = await fsgApi?.getTBsForEntityPeriod(entityPeriodId) || []
      if (tbs.length === 1) {
        setActiveTB(tbs[0])
        resolvedActiveTBId = tbs[0].id
      } else if (tbs.length === 0) {
        setActiveTB(null)
        setNoTBForPeriod(true)
      } else {
        setActiveTB(null)
        setTbChoicePrompt({ entityPeriodId, tbs })
      }
    } catch {
      setActiveTB(null)
    }
    // Restore whichever TB was previously picked as "Previous Year" for this
    // exact Auditee↔FY (persisted in entity_periods.prev_tb_id), so switching
    // the FY badge away and back doesn't force a re-pick every time. Still
    // guarded against prevTB === activeTB — the collision this used to avoid
    // by unconditionally nulling instead of restoring per-period.
    try {
      const ep = await fsgApi?.getEntityPeriod(entityPeriodId)
      if (ep?.prev_tb_id && ep.prev_tb_id !== resolvedActiveTBId && entity?.id) {
        const allTBs = await fsgApi?.getTBList(entity.id) || []
        const found = allTBs.find(t => t.id === ep.prev_tb_id)
        if (found) setPrevTB(found)
      }
    } catch {}
  }, [entity?.id])

  const handleEntityPeriodChange = useCallback((newId) => {
    setCurrentEntityPeriodId(newId)
    resolveTBForPeriod(newId)
  }, [resolveTBForPeriod])

  // Wraps setPrevTB so a manual pick (via PYTBSelector on any screen) is also
  // persisted per Auditee↔FY — see resolveTBForPeriod's restore logic above.
  const handlePrevTBChange = useCallback((tb) => {
    setPrevTB(tb)
    if (currentEntityPeriodId) {
      fsgApi?.setEntityPeriodPrevTB(currentEntityPeriodId, tb?.id || null).catch(() => {})
    }
  }, [currentEntityPeriodId])

  // ── Branch mode state ────────────────────────────────────────────────────
  // fsMode: 'single' | 'consolidated' | 'columnar'
  const [fsMode, setFsMode]                   = useState('single')
  const [branchTBList, setBranchTBList]       = useState([])
  const [selectedBranchTBId, setSelectedBranchTBId] = useState(null)

  // Apply the theme to this module's own containers (not VERA's <body>) and persist
  useEffect(() => {
    rootRef.current?.setAttribute('data-theme', theme)
    getPortalRoot().setAttribute('data-theme', theme)
    try { localStorage.setItem(THEME_KEY, theme) } catch { /* not remembered */ }
  }, [theme])

  // Presentation preferences (full report heading, density) are mirrored onto the module root and its dialog/menu portal root.
  useEffect(() => {
    const unbindRoot = fsrPrefs.bind(rootRef.current)
    const unbindPortal = fsrPrefs.bind(getPortalRoot())
    return () => { unbindRoot(); unbindPortal(); fsrPrefs.setFocus(false) }
  }, [])

  // Esc leaves Focus mode first, before the "Esc goes back to the previous screen" rule below sees the key.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && fsrPrefs.getFocus()) { e.stopImmediatePropagation(); e.preventDefault(); fsrPrefs.setFocus(false) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  useEffect(() => {
    try { localStorage.setItem('vera-numFormat', numFormat) } catch { /* not remembered */ }
  }, [numFormat])

  // Open the engagement's client and financial year.
  useEffect(() => {
    if (context?.entity) handleEntityChange(context.entity, context.entityPeriodId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context?.entity?.id, context?.entityPeriodId])

  // ── Keyboard ─────────────────────────────────────────────────────────────
  // Ctrl+Shift+<key of a top-level tab> goes to that tab; a tab with a dropdown opens it, and the underlined letter of an item chooses
  // it (NavTabs.jsx). Escape, with no dropdown or dialog open, goes back to the screen that was open before.
  const [menuRequest, setMenuRequest] = useState(null)
  const [consKey, setConsKey] = useState(0)   // bumped when the Trial Balances ticked for the Consolidated view change
  const TAB_OF_KEY = {}
  for (const [tab, k] of Object.entries(TOP_SHORTCUTS)) TAB_OF_KEY[k] = tab

  // Registered in the capture phase so that a handled key is marked
  // (preventDefault) before ICAI VERA's own global navigation shortcuts see it.
  useEffect(() => {
    const handler = (e) => {
      const ctrl = e.ctrlKey || e.metaKey
      if (!ctrl || !e.shiftKey || e.altKey) return
      // Don't trigger if user is typing in input/textarea (preserve native copy/paste/undo)
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      const tab = TAB_OF_KEY[(e.key || '').toUpperCase()]
      if (!tab) return
      e.preventDefault()
      if (tab === 'Master') setActiveTab('Auditee Details')   // T-088: no Master tab; the Auditee page
      else if (TAB_GROUPS[tab]) setMenuRequest({ tab, n: Date.now() })
      else setActiveTab(tab)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [])

  // The screens visited, so Escape can step back
  const histRef = useRef({ last: activeTab, stack: [], skip: false })
  useEffect(() => {
    const h = histRef.current
    if (h.skip) { h.skip = false; h.last = activeTab; return }
    if (h.last !== activeTab) {
      h.stack.push(h.last)
      if (h.stack.length > 30) h.stack.shift()
      h.last = activeTab
    }
  }, [activeTab])

  useEffect(() => {
    const onEscape = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const el = document.activeElement
      const tag = (el?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return   // Escape there belongs to the field
      // a dropdown menu or a dialog is open: Escape belongs to it
      if (document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"], .modal-backdrop, .fixed.inset-0')) return
      const h = histRef.current
      while (h.stack.length && h.stack[h.stack.length - 1] === h.last) h.stack.pop()
      if (!h.stack.length) return
      const prev = h.stack.pop()
      h.skip = true
      e.preventDefault()
      setActiveTab(prev)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [])

  // Categorisation undo/redo via Ctrl+Z / Ctrl+Y
  const [, _bumpUndoUI] = useState(0)
  useEffect(() => subscribeUndo(() => _bumpUndoUI(t => t + 1)), [])
  useEffect(() => {
    const handler = async (e) => {
      // Only trigger when no input/textarea is focused (so user editing fields
      // can still use native Ctrl+Z/Y in their text)
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      const ctrl = e.ctrlKey || e.metaKey
      if (!ctrl) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) {
        if (canUndoCat()) {
          e.preventDefault()
          const action = await undoCategorisation()
          if (action) setUndoStatus(`↶ Undone: ${action.label}`)
        }
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        if (canRedoCat()) {
          e.preventDefault()
          const action = await redoCategorisation()
          if (action) setUndoStatus(`↷ Redone: ${action.label}`)
        }
      }
    }
    // Capture phase: see the Ctrl+Shift handler above (Ctrl+Y is also a VERA shortcut).
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [])

  const [undoStatus, setUndoStatus] = useState('')
  useEffect(() => {
    if (!undoStatus) return
    const t = setTimeout(() => setUndoStatus(''), 3000)
    return () => clearTimeout(t)
  }, [undoStatus])

  // The open tab is drawn again from the database when this key changes.
  const [refreshKey] = useState(0)

  // `preferredPeriodId`: the engagement's financial year (ICAI VERA). Without
  // it the latest financial year is opened, as in FSG_Bharat.
  const handleEntityChange = useCallback(async (e, preferredPeriodId = null) => {
    setEntity(e)
    setActiveTB(null)
    setPrevTB(null)
    setFsMode('single')
    setBranchTBList([])
    setSelectedBranchTBId(null)
    setEntityPeriods([])
    setCurrentEntityPeriodId(null)
    setTbChoicePrompt(null)
    setNoTBForPeriod(false)
    if (e?.id) {
      try {
        const ruleSets = await fsgApi?.getRuleSets(e.id)
        const def = ruleSets?.find(r => r.is_default) || ruleSets?.[0]
        if (def) setActiveRsId(def.id)
      } catch {}
      // Load branch TB list for branch entities
      if (e.has_branches) {
        try {
          const list = await fsgApi?.getBranches(e.id)
          setBranchTBList(list || [])
          if (list?.length) setSelectedBranchTBId(list[0].id)
        } catch {}
        // Also load Financial Periods for the FY badge — branch entities still
        // have a FY selected via entity_periods, just not a single TB (that's
        // resolved per-branch above instead of via resolveTBForPeriod).
        try {
          const periods = await fsgApi?.listEntityPeriods(e.id) || []
          setEntityPeriods(periods)
          const preferred = periods.find(p => p.id === preferredPeriodId)
          if (preferred || periods.length) setCurrentEntityPeriodId((preferred || periods[0]).id)
        } catch {}
      } else {
        // Non-branch entities: resolve the latest FY's TB automatically —
        // branch entities keep their existing BranchModeBar-driven TB
        // selection (one TB per branch per period is normal there, so the
        // "more than one TB for this period" prompt below would fire for
        // essentially every branch entity and just get in the way).
        try {
          const periods = await fsgApi?.listEntityPeriods(e.id) || []
          setEntityPeriods(periods)
          if (periods.length) {
            const latest = periods.find(p => p.id === preferredPeriodId) || periods[0]  // ordered by date_from DESC
            setCurrentEntityPeriodId(latest.id)
            resolveTBForPeriod(latest.id)
          }
        } catch {}
      }
    }
  }, [resolveTBForPeriod])

  // Refresh branchTBList after a TB is uploaded/deleted in the ActualTB tab
  const refreshBranchTBList = useCallback(async () => {
    if (!entity?.id || !entity?.has_branches) return
    try {
      const list = await fsgApi?.getBranches(entity.id)
      setBranchTBList(list || [])
    } catch {}
  }, [entity?.id, entity?.has_branches])

  // Compute the TB that view-tabs (BS/PL/Notes/Annexures) will actually see
  const BRANCH_VIEW_TABS = new Set(['BS', 'PL', 'Notes', 'Annex', 'Reco'])
  // Working tabs also show per-branch data but don't support consolidated/columnar modes
  // 'Dep (Books)' (formerly Dep (Comp)) was missing here, so on a branch entity that
  // tab never received the selected branch TB and showed "Load a Trial
  // Balance" although one was loaded (fixed 0.1.16).
  const BRANCH_WORK_TABS = new Set(['Mapped TB', 'Mapped TB (Remarks)', 'Rectification / Recategorisation', 'Dep', 'Dep (Books)', 'Dep (Income Tax)', 'Inventory', 'Actual TB', 'Check Control', 'ITR: BS', 'ITR: PL', 'ITR: BS Details', 'ITR: PL Details'])
  // Tabs that offer a "Consolidated (all branches)" pill: one depreciation
  // schedule for the whole entity instead of one per branch (see utils/depStore.js).
  const DEP_CONSOL_TABS = new Set(['Dep (Books)', 'Dep (Income Tax)'])
  const isBranchViewTab = BRANCH_VIEW_TABS.has(activeTab)
  const isBranchWorkTab = BRANCH_WORK_TABS.has(activeTab)
  const isBranchEntity = !!entity?.has_branches

  // Virtual consolidated TB: id='__consolidated__' tells useFinancials to fetch entity-level rows
  const consolidatedVirtualTB = entity ? { id: '__consolidated__', entity_id: entity.id, entity_period_id: currentEntityPeriodId, period: consolidatedPeriodOf(branchTBList, currentEntityPeriodId), consKey } : null
  const consolidationCtx = { entityId: entity?.id ?? null, entityPeriodId: currentEntityPeriodId, consKey, bump: () => setConsKey(k => k + 1) }

  // Policy (formerly General Notes, with the Financial Ratios) and the Cash Flow Statement belong to the entity as a whole: for an Auditee with branches they
  // are always the Consolidated ones, never a branch's.
  const ENTITY_LEVEL_TABS = new Set(['A/c Policy', 'CFS', 'Tax Computation', 'Deferred Tax'])
  const ITR_TABS = new Set(['ITR: BS', 'ITR: PL', 'ITR: BS Details', 'ITR: PL Details'])
  const isEntityLevelTab = isBranchEntity && ENTITY_LEVEL_TABS.has(activeTab)

  // activeTBForDisplay: what financial/working tabs see
  let activeTBForDisplay = activeTB
  if (isEntityLevelTab) {
    activeTBForDisplay = consolidatedVirtualTB
  } else if (isBranchEntity && (isBranchViewTab || isBranchWorkTab)) {
    // The Exception tab shows the Consolidated mode switch too, so it must see
    // the virtual consolidated TB in that mode (its inter-branch / GST /
    // consolidated-depreciation checks only exist there).
    if ((isBranchViewTab || activeTab === 'Check Control') && fsMode === 'consolidated') {
      activeTBForDisplay = consolidatedVirtualTB
    } else if (DEP_CONSOL_TABS.has(activeTab) && selectedBranchTBId === '__consolidated__') {
      activeTBForDisplay = consolidatedVirtualTB
    } else {
      // single / columnar / work tabs: show selected branch TB (a tab that has
      // no consolidated pill falls back to the first branch when the
      // consolidated pill is the current selection)
      // The ITR is one form for the whole Auditee: always kept against the first branch's Trial Balance, whichever branch was last picked
      const branchTB = ITR_TABS.has(activeTab) ? branchTBList[0] : branchTBList.find(t => t.id === selectedBranchTBId)
        || (selectedBranchTBId === '__consolidated__' ? branchTBList[0] : null)
      if (branchTB) activeTBForDisplay = branchTB
    }
  }

  // Called from BS/PL when user clicks a note number
  const handleNoteClick = useCallback((noteNum) => {
    setHighlightNote(noteNum)
    setActiveTab('Notes')
  }, [])

  // Called from Notes when user clicks a sub-note line's "→ Annexure" link
  const handleAnnexureClick = useCallback((noteNum, subnote) => {
    setAnnexureTarget({ noteNum, subnote, key: Date.now() })
    setActiveTab('Annex')
  }, [])

  // Called from BS/PL/Notes' "Fix" buttons — instead of opening the old
  // stripped-down FixCategorisationModal, jump straight to the full
  // Rectification / Recategorisation screen pre-scoped to just the ledgers
  // for whichever category/segment was clicked (same `filter` shape already
  // used by mappedTB:findByFilter — alie / mapping1_resultant /
  // mapping2_resultant / mapping3_resultant / level5_unclassified /
  // uncategorised / level1Pattern), so the CA gets every feature of that
  // screen (bulk apply, PY toggle, Diagnose, undo/redo, etc.) instead of a
  // cut-down dialog.
  const [rectificationFilter, setRectificationFilter] = useState(null)
  // T-121: opts.tbId - the branch Trial Balance the ledgers belong to (a Recategorise opened from the Consolidated
  // Annexures): Rectification is a per-branch screen, so that branch is selected first.
  const handleFixClick = useCallback((filter, title, opts) => {
    if (opts?.tbId) setSelectedBranchTBId(opts.tbId)
    setRectificationFilter({ ...filter, title, key: Date.now() })
    setActiveTab('Rectification / Recategorisation')
  }, [])
  // The scope belongs to that one Fix. Left in place it was applied again the next time
  // Recategorisation was opened from the Mapping menu (or after switching entity / TB) and
  // showed a fully-fixed category as "No exceptions".
  useEffect(() => {
    if (activeTab !== 'Rectification / Recategorisation') setRectificationFilter(null)
  }, [activeTab])

  // Called from Notes' "Changes in Inventories" / "Cost of Materials
  // Consumed" notes — these are auto-computed from Stock tab entries (see
  // utils/inventorySplit.js), not separately Fill-Details-editable, so their
  // action button sends the CA straight to the single place that's actually
  // editable.
  const handleGoToStock = useCallback(() => setActiveTab('Inventory'), [])

  // When a TB is loaded/deleted in ActualTB, also refresh branch list
  const handleTBLoaded = useCallback((tb) => {
    setActiveTB(tb)
    setTbChoicePrompt(null)
    setNoTBForPeriod(false)
    // Keep the FY badge in sync with whichever TB just became active — a
    // fresh upload (compulsorily tied to a period, see UploadTB.jsx) or a
    // pick from the "more than one TB for this period" prompt should both
    // be reflected there, not just changes made via the badge itself.
    if (tb?.entity_period_id && tb.entity_period_id !== currentEntityPeriodId) {
      setCurrentEntityPeriodId(tb.entity_period_id)
    }
    if (entity?.has_branches && tb) {
      setSelectedBranchTBId(tb.id)
      refreshBranchTBList()
    }
  }, [entity?.has_branches, refreshBranchTBList, currentEntityPeriodId])

  const renderTab = () => {
    if (!dbOk) return null
    switch (activeTab) {
      case 'Auditee Details':
      case 'Auditor':
      case 'Signatory':
        return (
          <Master
            entity={entity}
            onEntityChange={(e) => handleEntityChange(e, currentEntityPeriodId)}
            onOpenMappingRules={() => setActiveTab('Mapping Rules')}
            activeLeaf={activeTab}
            onPeriodLockChange={(id, locked) => setEntityPeriods(prev => prev.map(p => p.id === id ? { ...p, locked } : p))}
            onBranchesChanged={refreshBranchTBList}
          />
        )
      // T-087: the branches of an Auditee with branches (rename / delete); the upload screens' Branch list
      case 'Branch Master':
        return <BranchMaster entity={entity} onChanged={refreshBranchTBList} />
      case 'Upload TB':
        return (
          <UploadTB
            entity={entity}
            activeTB={activeTB}
            activeRsId={activeRsId}
            onTBLoaded={handleTBLoaded}
            onGoToStock={() => setActiveTab('Inventory')}
          />
        )
      case 'Actual TB':
        return (
          <ActualTBTable
            entity={entity}
            activeTB={activeTB}
          />
        )
      case 'Inventory':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <StockPage
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={prevTB}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'Mapping Rules':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="flex items-center px-4 py-1.5 bg-blue-50 border-b border-blue-100 shrink-0">
              <button
                onClick={() => setActiveTab('Auditee Details')}
                className="text-xs text-blue-700 hover:text-blue-900 font-medium"
              >← Back to Master</button>
            </div>
            <MappingRules
              entity={entity}
              activeRsId={activeRsId}
              onRsChange={setActiveRsId}
            />
          </div>
        )
      case 'Mapped TB':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <MappedTB
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={prevTB}
              onPrevTBChange={handlePrevTBChange}
              activeRsId={activeRsId}
              numFormat={numFormat}
              onNumFormatChange={setNumFormat}
              onOpenMappingRules={() => setActiveTab('Mapping Rules')}
            />
          </div>
        )
      case 'Mapped TB (Remarks)':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <MappedTBWithRemarks
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={prevTB}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'Rectification / Recategorisation':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <Exceptions
              entity={entity}
              activeTB={activeTBForDisplay}
              activeRsId={activeRsId}
              prevTB={prevTB}
              onPrevTBChange={handlePrevTBChange}
              initialFilter={rectificationFilter}
            />
          </div>
        )
      case 'Dep (Books)':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes allowConsolidated fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <DepreciationComp
              entity={entity}
              activeTB={activeTBForDisplay}
            />
          </div>
        )
      case 'Dep (Income Tax)':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar hideModes allowConsolidated fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <DepreciationIT
              entity={entity}
              activeTB={activeTBForDisplay}
            />
          </div>
        )
      case 'BS':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <BS
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={fsMode === 'consolidated' ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
              onNoteClick={handleNoteClick}
              onFixNavigate={handleFixClick}
            />
          </div>
        )
      case 'PL':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <PL
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={fsMode === 'consolidated' ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
              onNoteClick={handleNoteClick}
              onFixNavigate={handleFixClick}
            />
          </div>
        )
      case 'Deferred Tax':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] text-blue-800">
                🔀 <strong>Consolidated</strong> deferred tax — the Profit &amp; Loss, Balance Sheet and depreciation schedules of all branches together.
              </div>
            )}
            <DeferredTax
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={null}
              activeRsId={activeRsId}
            />
          </div>
        )
      case 'Tax Computation':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] text-blue-800">
                🔀 <strong>Consolidated</strong> computation — Profit before tax and the other figures are those of all branches together.
              </div>
            )}
            <TaxComputation
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={null}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'CFS':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] text-blue-800">
                🔀 <strong>Consolidated</strong> Cash Flow Statement — all branches summed, drawn from the Consolidated Balance Sheet and Profit &amp; Loss.
              </div>
            )}
            <CFS
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={(fsMode === 'consolidated' || isBranchEntity) ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'Notes':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <Notes
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={fsMode === 'consolidated' ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
              highlightNote={highlightNote}
              onHighlightClear={() => setHighlightNote(null)}
              onGoToAnnexure={handleAnnexureClick}
              onGoToStock={handleGoToStock}
              onFixNavigate={handleFixClick}
            />
          </div>
        )
      case 'Annex':
      case 'Reco':
        // T-045: one screen component, two views — Annex (ledger annexures) and
        // Features > Reco (Trade Payables / Receivables reconciliation).
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <Annexures
              key={activeTab}
              view={activeTab === 'Reco' ? 'reco' : 'annex'}
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={fsMode === 'consolidated' ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
              jumpTarget={annexureTarget}
              onJumpHandled={() => setAnnexureTarget(null)}
              onFixNavigate={handleFixClick}
            />
          </div>
        )
      case 'ITR: BS':
      case 'ITR: PL':
      case 'ITR: BS Details':
      case 'ITR: PL Details':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <div className="px-4 py-1.5 text-xs bg-blue-50 border-b border-blue-200 text-blue-800">
                ITR of the Auditee as a whole: figures are pulled from the Consolidated BS, PL and Notes of all branches.
              </div>
            )}
            <ITR
              entity={entity}
              activeTB={activeTBForDisplay}
              activeRsId={activeRsId}
              activeLeaf={activeTab}
            />
          </div>
        )
      case 'Format: Proprietorship':
      case 'Format: Partnership':
      case 'Format: LLP':
      case 'Format: Company':
        return <Format key={activeTab} kind={activeTab.replace(/^Format:\s*/, '')} />
      case 'GN: Guidance note FS of NCE':
      case 'GN: Guidance Note on FS of LLP':
      case 'GN: Guidance Note on FS of Corporate (Non Ind AS)':
        return <GuidanceNote key={activeTab} item={activeTab} />
      case 'Ratio':
      case 'Ratio: Form 26 (Old Name - 3CD)':
      case 'Ratio: Company Additional Disclosure Ratio':
      case 'Ratio: Analytical Ratios':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            <Ratio
              view={activeTab === 'Ratio: Company Additional Disclosure Ratio' ? 'statutory' : activeTab === 'Ratio: Analytical Ratios' ? 'analytical' : 'form26'}
              entity={entity}
              activeTB={activeTB}
              prevTB={prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'Check Control':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <BranchModeBar fsMode={fsMode} onFsModeChange={setFsMode}
                branchTBList={branchTBList} selectedBranchTBId={selectedBranchTBId}
                onBranchSelect={setSelectedBranchTBId} />
            )}
            <ExceptionReport
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={fsMode === 'consolidated' ? null : prevTB}
              activeRsId={activeRsId}
              onPrevTBChange={handlePrevTBChange}
            />
          </div>
        )
      case 'Review Financials':
        return (
          <GenerateFinancials
            entity={entity}
            activeTB={activeTB}
            prevTB={prevTB}
            activeRsId={activeRsId}
            numFormat={numFormat}
            onNumFormatChange={setNumFormat}
            fsMode={fsMode}
            onFsModeChange={setFsMode}
            branchTBList={branchTBList}
            selectedBranchTBId={selectedBranchTBId}
            onBranchSelect={setSelectedBranchTBId}
          />
        )
      case 'A/c Policy':
        return (
          <div className="flex flex-col h-full overflow-hidden">
            {isBranchEntity && (
              <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-[11px] text-blue-800">
                🔀 <strong>Consolidated</strong> A/c Policy — the Financial Ratios are worked out from the Consolidated Balance Sheet and Profit &amp; Loss.
              </div>
            )}
            <GeneralNotes
              key={policyKey}
              entity={entity}
              activeTB={activeTBForDisplay}
              prevTB={(fsMode === 'consolidated' || isBranchEntity) ? null : prevTB}
              activeRsId={activeRsId}
            />
          </div>
        )
      default:
        return (
          <div className="flex-1 flex items-center justify-center text-gray-400 text-lg">
            {activeTab} — coming soon
          </div>
        )
    }
  }

  return (
    <ConsolidationContext.Provider value={consolidationCtx}>
    <div ref={rootRef} className="fsg-root flex flex-col h-full bg-white overflow-hidden" data-theme={theme}>
      <TopBar
        entity={entity}
        engagement={context?.engagement}
        activeTab={activeTab}
        onOpenMaster={(leaf) => setActiveTab(leaf || 'Auditee Details')}
        masterItems={TAB_GROUPS.Master}
        onSettings={() => setShowSettings(true)}
        theme={theme}
        onThemeChange={setTheme}
        entityPeriods={entityPeriods}
        currentEntityPeriodId={currentEntityPeriodId}
        onEntityPeriodChange={handleEntityPeriodChange}
      />

      {dbOk && <NavTabs tabs={TABS} groups={TAB_GROUPS} active={activeTab} onChange={setActiveTab} openRequest={menuRequest}
        tabStatus={bsBalanced === null ? undefined : { BS: bsBalanced ? 'ok' : 'bad' }} />}
      {dbOk && activeTBForDisplay && (
        <BalanceProbe activeTB={activeTBForDisplay} prevTB={fsMode === 'consolidated' ? null : prevTB} entity={entity} activeRsId={activeRsId} onStatus={setBsBalanced} />
      )}

      {dbOk && !entity?.has_branches && noTBForPeriod && !['Upload TB', 'Auditee Details', 'Auditor', 'Signatory', 'Branch Master', 'Mapping Rules'].includes(activeTab) && (
        <div className="flex items-center gap-3 px-4 py-2 bg-amber-50 border-b border-amber-200 text-amber-800 text-sm shrink-0">
          <span>No Trial Balance uploaded yet for {entityPeriods.find(p => p.id === currentEntityPeriodId)?.year_label || 'this Financial Year'}.</span>
          <button
            onClick={() => setActiveTab('Upload TB')}
            className="px-2.5 py-1 text-xs rounded bg-amber-600 text-white font-medium hover:bg-amber-700 transition"
          >Upload now</button>
        </div>
      )}

      {dbOk && activeTBForDisplay && LOCK_BANNER_TABS.has(activeTab) && (
        <LockBanner entity={entity} activeTB={activeTBForDisplay} refreshKey={activeTab} />
      )}

      {dbOk && activeTBForDisplay && ADJUSTMENT_NOTICE_TABS.has(activeTab) && (
        <AdjustmentNotice entity={entity} activeTB={activeTBForDisplay} prevTB={prevTB} refreshKey={activeTab} onOpen={() => setActiveTab('Mapped TB')} />
      )}

      <div className="flex-1 overflow-hidden" key={refreshKey}>
        <Suspense fallback={<div role="status" className="flex h-full items-center justify-center text-sm text-gray-400">Loading…</div>}>
          {renderTab()}
        </Suspense>
      </div>

      {tbChoicePrompt && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl w-[30rem] max-w-[calc(100%-2rem)] p-5">
            <h3 className="font-bold text-blue-900 text-sm mb-1">More than one Trial Balance for this Financial Year</h3>
            <p className="text-xs text-gray-500 mb-3">Pick which one to work with — you can switch again later from the Financial Year badge.</p>
            <div className="max-h-72 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100">
              {tbChoicePrompt.tbs.map(tb => (
                <button
                  key={tb.id}
                  onClick={() => handleTBLoaded(tb)}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition"
                >
                  {/* T-071: shown by version (_v1 to _v3); the upload date and time are not shown */}
                  <div className="font-medium text-gray-800">{tbDisplayName(tb)}</div>
                  <div className="text-xs text-gray-400">{tb.filename ? `${tb.filename} · ` : ''}{tb.row_count || 0} ledgers</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => { setTbChoicePrompt(null); setActiveTab('Upload TB') }}
                className="px-3 py-1.5 text-xs border border-gray-300 rounded text-gray-600 hover:bg-gray-50"
              >Upload another instead</button>
              <button
                onClick={() => setTbChoicePrompt(null)}
                className="px-3 py-1.5 text-xs border border-gray-300 rounded text-gray-600 hover:bg-gray-50"
              >Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Undo/Redo toast */}
      {undoStatus && (
        <div className="fixed bottom-4 right-4 px-3 py-2 rounded shadow-lg bg-blue-700 text-white text-xs font-medium z-50">
          {undoStatus}
        </div>
      )}

      {showSettings && (
        <SettingsModal onClose={() => setShowSettings(false)} />
      )}

      {/* VERA Tools > Related Parties: offer to copy a prepared table that A/c Policy does not have yet (Yes / No / Maybe later). */}
      {entity && currentEntityPeriodId && (
        <RelatedPartiesPrompt
          entity={entity}
          entityPeriodId={currentEntityPeriodId}
          onCopied={() => setPolicyKey((k) => k + 1)}
          onOpenPolicy={() => setActiveTab('A/c Policy')}
        />
      )}
    </div>
    </ConsolidationContext.Provider>
  )
}
