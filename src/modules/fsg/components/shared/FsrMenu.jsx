import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getPortalRoot } from '../../portalRoot.js'

/** The chevron of every drop-down button: a drawn icon (not a text glyph, which sits low), flipped while its list is open. */
export function Chevron({ open = false, className = '' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
      className={`h-3 w-3 shrink-0 text-slate-500 transition-transform duration-150 ${open ? 'rotate-180' : ''} ${className}`}><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
  )
}
const Tick = () => (
  <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0 text-blue-700"><path d="M2.5 6.5 5 9l4.5-5.5" /></svg>
)
/** Class list of a plain drop-down button (height 32, one border, open and focus states). */
export const MENU_BUTTON = 'fsr-keep fsr-lift inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50 aria-expanded:border-blue-600 aria-expanded:bg-blue-50 aria-expanded:text-blue-900 disabled:opacity-40 disabled:shadow-none'

/**
 * One dropdown menu for toolbars and grid rows (T-088, screen only).
 *
 * The list is drawn through the module's portal root and placed against the button's own rectangle, so a grid or a scrolling
 * toolbar cannot clip it. Items: { label, onClick, hint, checked, danger, disabled, header, divider, key }.
 * `header` makes a small group heading, `divider` a rule; `checked` shows a tick (role menuitemcheckbox); `keepOpen` leaves the
 * menu open after the click (a list of columns to tick).
 * Keyboard: Enter / Space / ArrowDown opens, arrows and Home / End move, Escape closes and returns focus, Tab closes.
 *
 * `renderButton({ ref, open, toggle, props })` lets a caller draw its own trigger (a split button's chevron); otherwise a
 * plain button with `label` is drawn.
 */
export default function FsrMenu({
  label, ariaLabel, items, align = 'left', buttonClassName = '', title, disabled = false, testId,
  renderButton, width = 224, children, chevron = true,
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)

  const close = (refocus = true) => { setOpen(false); if (refocus) buttonRef.current?.focus() }
  const toggle = () => setOpen(v => !v)
  const focusables = () => [...(menuRef.current?.querySelectorAll('[role^="menuitem"]:not(:disabled)') || [])]

  useLayoutEffect(() => {
    if (!open) return
    const r = buttonRef.current?.getBoundingClientRect()
    if (!r) return
    const w = width
    let left = align === 'right' ? r.right - w : r.left
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
    setPos({ left, top: r.bottom + 4 })
  }, [open, align, width])

  useEffect(() => { if (open && pos) focusables()[0]?.focus() }, [open, !!pos])

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (menuRef.current?.contains(e.target) || buttonRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', onResize)
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('resize', onResize) }
  }, [open])

  const onMenuKeyDown = (e) => {
    const list = focusables()
    const i = list.indexOf(document.activeElement)
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus() }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus() }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus() }
    else if (e.key === 'Tab') { setOpen(false) }
  }

  const triggerProps = {
    type: 'button',
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-label': ariaLabel,
    title,
    disabled,
    onClick: (e) => { e.stopPropagation(); toggle() },
    onKeyDown: (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true) } },
  }

  return (
    <>
      {renderButton
        ? renderButton({ ref: buttonRef, open, toggle, props: triggerProps })
        : <button ref={buttonRef} data-testid={testId} {...triggerProps}
            className={buttonClassName || MENU_BUTTON}>
            {children ?? label}
            {chevron && <Chevron open={open} />}
          </button>}
      {open && pos && createPortal(
        <div ref={menuRef} role="menu" aria-label={ariaLabel || (typeof label === 'string' ? label : undefined)} onKeyDown={onMenuKeyDown}
          style={{ position: 'fixed', left: pos.left, top: pos.top, width }}
          className="z-50 max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl ring-1 ring-black/5">
          {items.map((it, i) => {
            if (it.divider) return <div key={it.key || `d${i}`} role="separator" className="my-1 border-t border-slate-200" />
            if (it.header) return <div key={it.key || `h${i}`} className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{it.header}</div>
            const role = it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'
            return (
              <button key={it.key || it.label} type="button" role={role} aria-checked={it.checked !== undefined ? !!it.checked : undefined}
                disabled={it.disabled} data-key={it.key}
                onClick={(e) => { e.stopPropagation(); if (!it.keepOpen) { setOpen(false); buttonRef.current?.focus() } it.onClick?.() }}
                className={`fsr-keep flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100 focus:bg-slate-100 focus:outline-none disabled:opacity-40 ${it.checked ? 'bg-blue-50 font-semibold text-blue-900' : ''} ${it.danger ? 'text-red-700' : 'text-slate-900'}`}>
                <span className="flex items-center gap-2">
                  {it.checked !== undefined && <span className="flex h-3 w-3 items-center justify-center">{it.checked ? <Tick /> : null}</span>}
                  {it.label}
                </span>
                {it.hint && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{it.hint}</span>}
              </button>
            )
          })}
        </div>,
        getPortalRoot()
      )}
    </>
  )
}
