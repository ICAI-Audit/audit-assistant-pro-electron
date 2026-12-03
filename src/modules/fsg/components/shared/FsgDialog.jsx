import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertTriangle, Info } from 'lucide-react'

// T-131: VERA's own message window, in place of the plain Windows boxes (window.confirm / window.alert) of the upload.
// It is called like a function, so code that waits for an answer reads as before:
//   const { ok, checked } = await askDialog({ title, text, list, checkbox, confirmLabel })
// text: a string or a list of paragraphs. list: [{ label, value }]. choices: [{ label, detail }] (radio buttons).
// Without cancelLabel there is one button. Escape and the cross answer "cancel".

const BTN = 'fsr-keep rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700'

export function FsgDialog({ title, text = '', list = [], choices = [], checkbox = null, input = null, confirmLabel = 'OK', cancelLabel = null, tone = 'info', onAnswer }) {
  const [checked, setChecked] = useState(!!checkbox?.defaultChecked)
  const [choice, setChoice] = useState(0)
  const [value, setValue] = useState('')
  const boxRef = useRef(null)
  const okRef = useRef(null)
  const cancel = () => onAnswer({ ok: false, checked: false, choice, value: '' })

  // On window, ahead of the keyboard handling of a dialog open underneath (useModalKeys listens on document).
  useEffect(() => {
    ;(boxRef.current?.querySelector('input[type=text]') || okRef.current)?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); return }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.stopImmediatePropagation(); return }
      if (e.key !== 'Tab') return
      e.stopImmediatePropagation()
      const nodes = [...(boxRef.current?.querySelectorAll('button, input') || [])]
      const i = nodes.indexOf(document.activeElement)
      if (!nodes.length) return
      e.preventDefault()
      nodes[(i + (e.shiftKey ? nodes.length - 1 : 1)) % nodes.length].focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const Icon = tone === 'info' ? Info : AlertTriangle
  const paragraphs = (Array.isArray(text) ? text : [text]).filter(Boolean)
  return (
    <div className="modal-backdrop" style={{ zIndex: 9990 }}>
      <div ref={boxRef} role="alertdialog" aria-modal="true" aria-label={title} data-testid="fsg-dialog"
        className="modal-box !max-w-xl !p-0 mx-4 flex max-h-[85%] flex-col overflow-hidden">
        <div className="flex items-start gap-3.5 px-6 pb-3 pt-6">
          <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tone === 'info' ? 'bg-blue-50 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
            <Icon className="h-5 w-5" />
          </span>
          <h2 className="min-w-0 flex-1 self-center text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={cancel} aria-label="Close" className="fsr-keep text-xl leading-none text-slate-500 hover:text-slate-900">&times;</button>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto px-6 pb-5 text-sm text-slate-700">
          {paragraphs.map((p, i) => <p key={i} className="whitespace-pre-line leading-relaxed">{p}</p>)}
          {list.length > 0 && (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50">
              {list.map((r, i) => (
                <li key={i} className="flex items-center justify-between gap-4 px-4 py-2">
                  <span className="min-w-0 break-words text-slate-800">{r.label}</span>
                  {r.value != null && <span className="shrink-0 font-semibold text-slate-900">{r.value}</span>}
                </li>
              ))}
            </ul>
          )}
          {choices.map((c, i) => (
            <label key={i} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-2 ${choice === i ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}>
              <input type="radio" name="fsg-dialog-choice" className="mt-0.5" checked={choice === i} onChange={() => setChoice(i)} />
              <span className="min-w-0"><span className="block font-medium text-slate-900">{c.label}</span><span className="block text-slate-600">{c.detail}</span></span>
            </label>
          ))}
          {input && (
            <label className="block"><span className="mb-1 block font-medium text-slate-900">{input.label}</span>
              <input type="text" value={value} placeholder={input.placeholder || ''} onChange={e => setValue(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && value.trim()) { e.preventDefault(); onAnswer({ ok: true, checked, choice, value }) } }}
                className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900" />
            </label>
          )}
          {checkbox && (
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
              <input type="checkbox" className="mt-0.5" checked={checked} onChange={e => setChecked(e.target.checked)} />
              <span><span className="block font-medium text-slate-900">{checkbox.label}</span>{checkbox.detail && <span className="block text-slate-600">{checkbox.detail}</span>}</span>
            </label>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
          {cancelLabel && <button type="button" onClick={cancel} className={`${BTN} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>{cancelLabel}</button>}
          <button type="button" ref={okRef} onClick={() => onAnswer({ ok: true, checked, choice, value })} className={`${BTN} text-white hover:opacity-90`} style={{ background: 'var(--color-primary)' }}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

export function askDialog(options) {
  return new Promise((resolve) => {
    const before = document.activeElement
    const host = document.createElement('div')
    ;(document.querySelector('.fsg-root') || document.body).appendChild(host)
    const root = createRoot(host)
    let done = false
    const onAnswer = (answer) => {
      if (done) return
      done = true
      resolve(answer)
      setTimeout(() => { root.unmount(); host.remove(); before?.focus?.() }, 0)
    }
    root.render(<FsgDialog {...options} onAnswer={onAnswer} />)
  })
}

/** A yes / no question: true when the button is pressed. */
export const confirmDialog = async (title, text, confirmLabel = 'Continue') =>
  (await askDialog({ title, text, confirmLabel, cancelLabel: 'Cancel', tone: 'warning' })).ok

/** A message with one OK button. */
export const tellDialog = (title, text, extra = {}) => askDialog({ title, text, tone: 'warning', ...extra })
