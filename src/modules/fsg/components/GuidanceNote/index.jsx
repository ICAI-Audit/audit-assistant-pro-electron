import React, { useEffect, useState } from 'react'

/**
 * Features > ICAI Guidance Note > NCE / LLP / Corporate (Non Ind AS).
 *
 * Shows the ICAI Guidance Note PDF for the chosen constitution, read-only,
 * inside the screen. The PDFs are served from public/fsg/guidance-notes/
 * (bundled with the app like the Schedule III format reference). When a file
 * is missing the screen says which file to place there instead of a blank frame.
 */
export const GUIDANCE_NOTES = {
  'GN: Guidance note FS of NCE': {
    title: 'Guidance Note on Financial Statements of Non-Corporate Entities',
    file: 'nce.pdf',
  },
  'GN: Guidance Note on FS of LLP': {
    title: 'Guidance Note on Financial Statements of Limited Liability Partnerships',
    file: 'llp.pdf',
  },
  'GN: Guidance Note on FS of Corporate (Non Ind AS)': {
    title: 'Guidance Note on Division I – Non Ind AS Schedule III to the Companies Act, 2013',
    file: 'division-1.pdf',
  },
}

const urlOf = (file) => `./fsg/guidance-notes/${file}`

export default function GuidanceNote({ item }) {
  const note = GUIDANCE_NOTES[item]
  const [state, setState] = useState('checking') // checking | ready | missing

  useEffect(() => {
    let live = true
    setState('checking')
    // The dev server answers an unknown path with index.html, so a plain "ok"
    // is not enough: an HTML answer means the PDF is not there.
    fetch(urlOf(note.file))
      .then(res => {
        const type = res.headers.get('content-type') || ''
        if (live) setState(res.ok && !type.includes('html') ? 'ready' : 'missing')
      })
      .catch(() => { if (live) setState('missing') })
    return () => { live = false }
  }, [item])

  return (
    <div className="flex flex-col h-full min-h-0 p-3 gap-2">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">{note.title}</h2>
          <p className="text-xs text-gray-500">Issued by the Institute of Chartered Accountants of India. Read-only reference.</p>
        </div>
        {state === 'ready' && (
          <a href={urlOf(note.file)} target="_blank" rel="noreferrer"
            className="px-2.5 py-1 text-xs rounded border border-gray-300 hover:bg-gray-50">
            Open in a separate window
          </a>
        )}
      </div>
      {state === 'checking' && <p className="text-sm text-gray-500">Loading…</p>}
      {state === 'missing' && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          The Guidance Note file is not installed. Place <b>{note.file}</b> in
          the folder <code>public/fsg/guidance-notes/</code> and rebuild the app.
        </div>
      )}
      {state === 'ready' && (
        <iframe src={`${urlOf(note.file)}#zoom=110`} title={note.title}
          className="flex-1 w-full border rounded" style={{ minHeight: 480 }} />
      )}
    </div>
  )
}
