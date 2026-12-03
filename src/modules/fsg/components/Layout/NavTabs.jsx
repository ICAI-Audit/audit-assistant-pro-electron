import React, { useRef, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { getPortalRoot } from '../../portalRoot.js'

/**
 * NavTabs — keyboard-friendly tab bar with dropdown groups.
 *
 * `groups` maps a top-level tab label to an array of child tab labels (a child may itself be a group).
 * Clicking a grouped top-level tab opens a dropdown of its children; clicking a child navigates to that leaf tab.
 *
 * The dropdown is rendered via a portal (fixed-positioned against the clicked button's own bounding rect) because the tab bar
 * itself scrolls horizontally, which clips an in-flow dropdown.
 *
 * Keyboard (the underlined letter of every menu item is its key):
 *   Ctrl+Shift+<letter of a top-level tab>   go to that tab; a tab with a dropdown opens it
 *   in an open dropdown:  <letter of an item>  choose it (an item with a list of its own opens that list)
 *                         Up / Down + Enter    move and choose;  Right / Left  enter / leave a list
 *                         Escape               closes the list, then the dropdown
 *   Escape (no dropdown or dialog open)        back to the screen that was open before (App.jsx)
 *   ArrowLeft / ArrowRight / Home / End        move between the top-level tabs
 */

// Top-level tab -> its key (Ctrl+Shift+key). Unique across the bar.
export const TOP_SHORTCUTS = {
  'Master': 'M',
  'TB': 'T',
  'Inventory': 'I',
  'Mapping': 'P',
  'Dep': 'D',
  'BS': 'B',
  'PL': 'L',
  'CFS': 'C',
  'Notes': 'N',
  'A/c Policy': 'O',   // T-057: formerly Policy
  'Annex': 'X',
  'Features': 'U',
  'Check Control': 'E',   // T-055: formerly Exception
  'Review Financials': 'F',
}

// Item -> its key, per dropdown (unique within the dropdown it is in)
const ITEM_SHORTCUTS = {
  'Master': { 'Auditee Details': 'A', 'Financial Period': 'F', 'Auditor': 'U', 'Signatory': 'S', 'Branch Master': 'B', 'Mapping Rules': 'M' },
  // The Trial Balance menu lists two screens. 'A' (Actual TB) and 'R' (Mapped TB (Remarks)) are no longer items but still work:
  // see ALIAS_SHORTCUTS.
  'TB': { 'Upload TB': 'U', 'Mapped TB': 'M' },
  'Mapping': { 'Rectification / Recategorisation': 'R', 'Mapped TB': 'M', 'Mapping Rules': 'U' },
  'Dep': { 'Dep (Books)': 'B', 'Dep (Income Tax)': 'I' },
  'Features': { 'ITR': 'I', 'Tax Computation': 'T', 'Deferred Tax': 'D', 'Ratio': 'R', 'Reco': 'C', 'Format': 'F', 'ICAI Guidance Note': 'G' },
  'Ratio': { 'Ratio: Form 26 (Old Name - 3CD)': 'F', 'Ratio: Company Additional Disclosure Ratio': 'C', 'Ratio: Analytical Ratios': 'A' },
  'ITR': { 'ITR: BS': 'B', 'ITR: PL': 'P', 'ITR: BS Details': 'D', 'ITR: PL Details': 'L' },
  'Format': { 'Format: Proprietorship': 'R', 'Format: Partnership': 'A', 'Format: LLP': 'L', 'Format: Company': 'C' },
  'ICAI Guidance Note': { 'GN: Guidance note FS of NCE': 'N', 'GN: Guidance Note on FS of LLP': 'L', 'GN: Guidance Note on FS of Corporate (Non Ind AS)': 'C' },
}

// Display names (T-088, owner request 27 Nov 2026). Internal keys ('TB', 'BS', ...) are unchanged: App.jsx, shortcuts and
// tests use the key (data-key). Full names are shown whenever the bar has room; when it would have to scroll, a few long
// names fall back to COMPACT_LABEL (the full name stays in the tooltip and the accessible name).
// Keys of screens that were merged into another: the letter still works in the open dropdown (Ctrl+Shift+T, then A or R).
const ALIAS_SHORTCUTS = { 'TB': { 'A': 'Actual TB', 'R': 'Mapped TB (Remarks)' } }

export const TAB_LABEL = {
  'TB': 'Trial Balance', 'Dep': 'Depreciation', 'BS': 'Balance Sheet', 'PL': 'Profit & Loss',
  'CFS': 'Cash Flow Statement', 'Annex': 'Annexures',
}
const COMPACT_LABEL = { ...TAB_LABEL, 'CFS': 'Cash Flow', 'Check Control': 'Checks' }
export const ITEM_LABEL = {
  'Upload TB': 'Trial Balance', 'Actual TB': 'Trial Balance', 'Mapped TB': 'Mapped Trial Balance',
  'Mapped TB (Remarks)': 'Mapped Trial Balance', 'Dep (Books)': 'Depreciation (Books)',
  'Dep (Income Tax)': 'Depreciation (Income Tax)',
}
export const labelOf = (key) => TAB_LABEL[key] || ITEM_LABEL[key] || key
const shown = (label) => labelOf(label).replace(/^[^:]+:\s*/, '')

// The label with its key underlined — a single inline span so it behaves as one flex item.
function KeyLabel({ text, k }) {
  if (!k) return <span>{text}</span>
  const idx = text.toUpperCase().indexOf(k)
  if (idx === -1) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, idx)}
      <u>{text[idx]}</u>
      {text.slice(idx + 1)}
    </span>
  )
}

// Small chevron for tabs that open a menu (decorative; the button carries aria-haspopup / aria-expanded).
function Chevron({ open }) {
  return (
    <svg aria-hidden="true" className={`w-3 h-3 opacity-60 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 4.5 6 7.5 9 4.5" />
    </svg>
  )
}

const typing = () => {
  const el = document.activeElement
  const tag = (el?.tagName || '').toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || !!el?.isContentEditable
}

export default function NavTabs({ tabs, groups, active, onChange, openRequest, tabStatus }) {
  const btnRefs = useRef([])
  const navRef = useRef(null)
  const dropdownRef = useRef(null)
  const closeTimerRef = useRef(null)
  const [openGroup, setOpenGroup] = useState(null)
  const [compact, setCompact] = useState(false)
  const fullWidthRef = useRef(0)

  // Full names when they fit; compact names only when the full bar would scroll (measured, so it follows the window,
  // the VERA sidebar and the FSR scale).
  useEffect(() => {
    const nav = navRef.current
    if (!nav || typeof ResizeObserver === 'undefined') return undefined
    const check = () => setCompact((was) => {
      if (!was) { fullWidthRef.current = nav.scrollWidth; return nav.scrollWidth > nav.clientWidth + 1 }
      return fullWidthRef.current > nav.clientWidth + 1
    })
    const ro = new ResizeObserver(check)
    ro.observe(nav)
    check()
    return () => ro.disconnect()
  }, [])

  // Access-key underlines (the <u> in the labels) show only while Alt is held: the module root and its portal root get .fsr-alt.
  useEffect(() => {
    const set = (on) => {
      navRef.current?.closest('.fsg-root')?.classList.toggle('fsr-alt', on)
      getPortalRoot()?.classList.toggle('fsr-alt', on)
    }
    const onKey = (e) => { if (e.key === 'Alt') set(e.type === 'keydown') }
    const onBlur = () => set(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', onBlur)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); set(false) }
  }, [])
  const [openSub, setOpenSub] = useState(null)   // a dropdown item that is itself a group (Features > Format)
  const [hi, setHi] = useState(0)                // the highlighted item of the list the keyboard is in
  const [dropdownPos, setDropdownPos] = useState(null) // { left, top }

  useEffect(() => () => { if (closeTimerRef.current) clearTimeout(closeTimerRef.current) }, [])

  const openGroupAt = (tab, idx) => {
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null }
    const rect = btnRefs.current[idx]?.getBoundingClientRect()
    if (rect) setDropdownPos({ left: rect.left, top: rect.bottom })
    setOpenGroup(tab)
  }
  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => setOpenGroup(null), 150)
  }
  const cancelClose = () => {
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null }
  }

  // A top-level shortcut from App.jsx for a tab with a dropdown: open it, first item highlighted
  useEffect(() => {
    if (!openRequest || !openRequest.tab) return
    const idx = tabs.indexOf(openRequest.tab)
    if (idx < 0 || !groups?.[openRequest.tab]) return
    setOpenSub(null); setHi(0)
    openGroupAt(openRequest.tab, idx)
  }, [openRequest?.n])

  // Close the open dropdown on outside click
  useEffect(() => {
    if (!openGroup) return
    const onMouseDown = (e) => {
      if (
        navRef.current && !navRef.current.contains(e.target) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target)
      ) { setOpenGroup(null); setOpenSub(null) }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [openGroup])

  const holdsActive = (tab) => {
    const children = groups?.[tab]
    return children ? children.some(c => c === active || holdsActive(c)) : active === tab
  }
  const isTopActive = (tab) => holdsActive(tab)

  const handleTopClick = (tab, idx) => {
    const children = groups?.[tab]
    if (children) {
      setOpenSub(null); setHi(0)
      setOpenGroup(prev => {
        if (prev === tab) return null
        const rect = btnRefs.current[idx]?.getBoundingClientRect()
        if (rect) setDropdownPos({ left: rect.left, top: rect.bottom })
        return tab
      })
    } else {
      setOpenGroup(null)
      onChange(tab)
    }
  }

  const handleChildClick = (child) => {
    setOpenGroup(null)
    setOpenSub(null)
    onChange(child)
  }

  // Keys inside an open dropdown (letters, arrows, Enter, Escape)
  useEffect(() => {
    if (!openGroup) return
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (typing()) return
      const parent = openSub || openGroup
      const list = groups?.[parent] || []
      if (!list.length) return
      const k = e.key
      const choose = (item) => {
        if (groups?.[item]) { setOpenSub(item); setHi(0) } else handleChildClick(item)
      }
      if (k === 'Escape') {
        e.preventDefault()
        if (openSub) { setOpenSub(null); setHi(Math.max(0, (groups?.[openGroup] || []).indexOf(openSub))) }
        else { setOpenGroup(null) }
        return
      }
      if (k === 'ArrowDown') { e.preventDefault(); setHi(h => (h + 1) % list.length); return }
      if (k === 'ArrowUp')   { e.preventDefault(); setHi(h => (h - 1 + list.length) % list.length); return }
      if (k === 'Enter')     { e.preventDefault(); const item = list[Math.min(hi, list.length - 1)]; if (item) choose(item); return }
      if (k === 'ArrowRight') {
        const item = list[Math.min(hi, list.length - 1)]
        if (item && groups?.[item]) { e.preventDefault(); setOpenSub(item); setHi(0) }
        return
      }
      if (k === 'ArrowLeft' && openSub) { e.preventDefault(); setHi(Math.max(0, (groups?.[openGroup] || []).indexOf(openSub))); setOpenSub(null); return }
      if (k.length === 1) {
        const want = k.toUpperCase()
        const map = ITEM_SHORTCUTS[parent] || {}
        const item = list.find(c => map[c] === want) || ALIAS_SHORTCUTS[parent]?.[want]
        if (item) { e.preventDefault(); choose(item) }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [openGroup, openSub, hi, groups])

  const handleKeyDown = (e, idx) => {
    let nextIdx = null
    if      (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length
    else if (e.key === 'ArrowLeft')  nextIdx = (idx - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home')       nextIdx = 0
    else if (e.key === 'End')        nextIdx = tabs.length - 1

    if (nextIdx !== null) {
      e.preventDefault()
      setOpenGroup(null)
      btnRefs.current[nextIdx]?.focus()
    }
  }

  const openChildren = openGroup ? groups?.[openGroup] : null
  // The dropdown is 240 px wide (w-60) and a second-level list 288 px (w-72).
  const subOpensLeft = !!dropdownPos && typeof window !== 'undefined' && dropdownPos.left + 240 + 288 > window.innerWidth - 8
  const itemCls = (isActive, isHi) =>
    `w-full text-left px-4 py-2 text-sm transition flex items-center justify-between ${
      isHi ? 'bg-slate-100 text-slate-900' : isActive ? 'bg-slate-50 text-slate-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'
    }`

  return (
    <nav
      ref={navRef}
      role="tablist"
      aria-label="Main navigation"
      className="relative flex items-stretch gap-0.5 bg-white border-b border-slate-200 px-3 h-10 shrink-0 overflow-x-auto"
    >
      {tabs.map((tab, idx) => {
        const children = groups?.[tab]
        const topActive = isTopActive(tab)
        const key = TOP_SHORTCUTS[tab]
        return (
          <button
            key={tab}
            ref={el => (btnRefs.current[idx] = el)}
            role="tab"
            aria-selected={topActive}
            aria-haspopup={!!children}
            aria-expanded={children ? openGroup === tab : undefined}
            tabIndex={topActive ? 0 : -1}
            data-key={tab}
            aria-label={labelOf(tab)}
            title={`${labelOf(tab)} (Ctrl+Shift+${key || '?'})${tabStatus?.[tab] === 'ok' ? ' - balances' : tabStatus?.[tab] === 'bad' ? ' - does not balance' : ''}`}
            data-status={tabStatus?.[tab] || undefined}
            onClick={() => handleTopClick(tab, idx)}
            onMouseEnter={() => children && openGroupAt(tab, idx)}
            onMouseLeave={() => children && scheduleClose()}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`fsr-tab ${compact ? 'px-1.5' : 'px-2.5'} text-[13px] whitespace-nowrap transition-colors duration-150 flex items-center gap-1
              ${topActive ? 'tab-active' : 'tab-inactive'} ${tabStatus?.[tab] ? `tab-${tabStatus[tab]}` : ''}`}
          >
            <KeyLabel text={(compact ? COMPACT_LABEL[tab] : TAB_LABEL[tab]) || tab} k={key} />
            {children && <Chevron open={openGroup === tab} />}
          </button>
        )
      })}

      {openGroup && openChildren && dropdownPos && createPortal(
        <div
          ref={dropdownRef}
          role="menu"
          style={{ position: 'fixed', left: dropdownPos.left, top: dropdownPos.top }}
          className="bg-white border border-gray-200 rounded-lg shadow-lg z-50 w-60 py-1"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
          {openChildren.map((child, ci) => {
            const leaves = groups?.[child]
            const ck = ITEM_SHORTCUTS[openGroup]?.[child]
            const hiHere = !openSub && hi === ci
            // An item that is itself a group opens a second list beside it.
            if (leaves) {
              return (
                <div key={child} className="relative"
                  onMouseEnter={() => setOpenSub(child)} onMouseLeave={() => setOpenSub(null)}>
                  <button
                    role="menuitem"
                    data-key={child}
                    aria-haspopup="true"
                    aria-expanded={openSub === child}
                    onClick={() => setOpenSub(prev => (prev === child ? null : child))}
                    className={itemCls(holdsActive(child), hiHere || openSub === child)}
                  >
                    <KeyLabel text={labelOf(child)} k={ck} /><span className="text-[9px] opacity-70">▸</span>
                  </button>
                  {openSub === child && (
                    // T-054: a second-level list opens to the LEFT of the dropdown when the right side has no room
                    // (Features is near the right edge of the bar), so no item is cut off the screen.
                    <div role="menu" data-flip={subOpensLeft ? 'left' : 'right'}
                      className={`absolute ${subOpensLeft ? 'right-full mr-1' : 'left-full'} top-0 -mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-50 w-72 py-1`}>
                      {leaves.map((leaf, li) => (
                        <button
                          key={leaf}
                          role="menuitem"
                          data-key={leaf}
                          onClick={() => handleChildClick(leaf)}
                          className={itemCls(active === leaf, hi === li)}
                        >
                          <KeyLabel text={shown(leaf)} k={ITEM_SHORTCUTS[child]?.[leaf]} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            }
            return (
              <button
                key={child}
                role="menuitem"
                data-key={child}
                onClick={() => handleChildClick(child)}
                className={itemCls(active === child, hiHere)}
              >
                <KeyLabel text={labelOf(child)} k={ck} />
              </button>
            )
          })}
        </div>,
        getPortalRoot()
      )}
    </nav>
  )
}
