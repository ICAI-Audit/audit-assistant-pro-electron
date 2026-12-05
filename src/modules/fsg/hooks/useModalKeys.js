import { useEffect, useRef } from 'react'

const FOCUSABLE_SEL =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keyboard handling for modal dialogs.
 *
 * - Escape            → calls onClose
 * - Ctrl/Cmd + Enter  → calls onConfirm (if provided)
 * - Tab               → traps focus inside the container
 * - Auto-focuses the first input (or first focusable) on mount
 *
 * Attach the returned ref to the modal's inner content div (not the backdrop).
 *
 * @param {{ onClose: Function, onConfirm?: Function }} options
 * @returns {React.RefObject}
 */
export function useModalKeys({ onClose, onConfirm } = {}) {
  const containerRef = useRef(null)

  // Auto-focus first input or focusable element on mount
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const t = setTimeout(() => {
      const firstInput = el.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
      const firstFocusable = el.querySelector(FOCUSABLE_SEL)
      ;(firstInput || firstFocusable)?.focus()
    }, 40)
    return () => clearTimeout(t)
  }, [])

  // Escape / Ctrl+Enter / focus trap
  useEffect(() => {
    const handler = (e) => {
      // A key pressed inside another dialog or pop-up opened over this one (e.g. the Evidence Vault attach dialog,
      // which sits outside this modal's container) belongs to that dialog: it closes itself on Escape.
      const target = e.target instanceof Element ? e.target : null
      if (target && !containerRef.current?.contains(target) && target.closest('[role="dialog"], [role="alertdialog"]')) return

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose?.()
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        onConfirm?.()
        return
      }

      // Tab focus trap
      if (e.key === 'Tab') {
        const el = containerRef.current
        if (!el) return
        const nodes = [...el.querySelectorAll(FOCUSABLE_SEL)]
        if (nodes.length === 0) return
        const first = nodes[0]
        const last  = nodes[nodes.length - 1]
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus() }
        } else {
          if (document.activeElement === last)  { e.preventDefault(); first.focus() }
        }
      }
    }

    document.addEventListener('keydown', handler, { capture: true })
    return () => document.removeEventListener('keydown', handler, { capture: true })
  }, [onClose, onConfirm])

  return containerRef
}
