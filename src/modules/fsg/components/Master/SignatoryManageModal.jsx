import { confirmDialog } from '../shared/FsgDialog'
import React, { useState, useEffect } from 'react'
import { useModalKeys } from '../../hooks/useModalKeys'
import { fsgApi } from '../../api.js'

// Default designation + ID-field label by constitution, per constitution_display
// (Individual/Proprietorship/Partnership all share numeric constitution=1, so
// the display string — not the numeric code — is what distinguishes them).
// idType is persisted so the exporters know WHICH identifier the number is,
// rather than assuming DIN and printing a partner's PAN under a "DIN:" label.
// An LLP may sign with either a DIN or an LLPIN, so it chooses; everyone else
// has exactly one applicable identifier.
function defaultsFor(constitutionDisplay) {
  const cd = (constitutionDisplay || '').toLowerCase()
  if (cd === 'individual')      return { designation: '',                  idLabel: 'PAN',   idType: 'PAN' }
  if (cd === 'proprietorship')  return { designation: 'Proprietor',        idLabel: 'PAN',   idType: 'PAN' }
  if (cd === 'partnership')     return { designation: 'Partner',           idLabel: 'PAN',   idType: 'PAN' }
  if (cd === 'llp')             return { designation: 'Designated Partner', idLabel: 'DIN / LLPIN', idType: 'DIN', choose: ['DIN', 'LLPIN'], required: true }
  if (cd === 'company')         return { designation: 'Director',          idLabel: 'DIN',   idType: 'DIN' }
  return { designation: '', idLabel: 'ID', idType: '' }
}

// T-146: the client's directors, partners, KMP and authorised signatories, from the Permanent File register
// (Client > Ownership & Management). Those ticked "Signs the financial statements" come first. Adding one copies its
// name, designation and DIN here, so nobody types them twice.
const REGISTER_KINDS = new Set(['director', 'kmp', 'partner', 'authorized_signatory'])
const KIND_LABEL = { director: 'Director', kmp: 'KMP', partner: 'Partner', authorized_signatory: 'Authorised signatory' }
function useRegisterPeople(clientId) {
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let off = false
    const request = window.electronAPI?.permanentFile?.request
    if (!clientId) { setPeople([]); setLoading(false); setError(''); return }
    if (!request) { setPeople([]); setLoading(false); setError('Client register is unavailable.'); return }
    setLoading(true)
    setError('')
    request({ action: 'history', clientId })
      .then(res => {
        if (off) return
        if (!res?.success || !Array.isArray(res.data?.history)) {
          throw new Error(res?.error || 'The client register could not be loaded.')
        }
        const today = new Date().toISOString().slice(0, 10)
        const rows = res.data.history
          .filter(r => REGISTER_KINDS.has(r.kind) && (r.effectiveUntil === null || r.effectiveUntil > today) && r.attributes?.name)
          .sort((a, b) => Number(!!b.attributes.signs_accounts) - Number(!!a.attributes.signs_accounts) || a.attributes.name.localeCompare(b.attributes.name))
        setPeople(rows)
      })
      .catch(e => {
        if (!off) {
          setPeople([])
          setError(e.message || 'The client register could not be loaded.')
        }
      })
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [clientId, revision])
  return { people, loading, error, retry: () => setRevision(value => value + 1) }
}

// PAN is captured because it is useful in Masters, but it is never printed on
// the statements — see utils/signatoryFormat.js.
const NOT_PRINTED = new Set(['PAN'])

function SignatoryForm({
  entityId, constitutionDisplay, editing, registerPeople, hasRegisterPeople,
  registerLoading, registerError, onRetryRegister, onSaved, onCancel,
}) {
  const defaults = defaultsFor(constitutionDisplay)
  const [name, setName] = useState(editing?.name || '')
  const [designation, setDesignation] = useState(editing?.designation ?? defaults.designation)
  const [din, setDin] = useState(editing?.din || '')
  const [idType, setIdType] = useState(editing?.id_type || defaults.idType)
  const [selectedRegisterId, setSelectedRegisterId] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const selectRegisterPerson = (id) => {
    setSelectedRegisterId(id)
    const person = registerPeople.find(p => p.id === id)
    if (!person) return
    setName(person.attributes.name)
    setDesignation((person.attributes.designation || defaults.designation || KIND_LABEL[person.kind] || '').trim())
    setDin((person.attributes.din || '').trim())
    setIdType(defaults.idType || '')
  }

  const submit = async () => {
    setErr('')
    if (!name.trim()) { setErr('Name is required.'); return }
    if (defaults.required && !din.trim()) { setErr(`${idType || 'DIN'} is required for an LLP signatory.`); return }
    setSaving(true)
    try {
      const saved = await fsgApi?.saveSignatory({
        id: editing?.id, entity_id: entityId,
        name: name.trim(), designation: designation.trim(), din: din.trim(),
        id_type: idType || null,
      })
      onSaved(saved)
    } catch (e) {
      setErr(e.message || 'Failed to save.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="border border-slate-200 rounded-xl p-4 mb-3 bg-slate-50 overflow-y-auto min-h-0">
      <div className="text-xs font-semibold text-blue-900 mb-2">{editing ? 'Edit Signatory' : 'New Signing Authority'}</div>
      {!editing && (
        <div className="mb-3">
          <label htmlFor="signatory-client-person" className="block text-[10px] text-gray-500 mb-0.5">
            Select from Client Master (Ownership &amp; Management)
          </label>
          {registerLoading ? (
            <p className="text-xs text-gray-500 py-1">Loading the client register…</p>
          ) : registerError ? (
            <p role="alert" className="text-xs text-red-600 py-1">
              {registerError}{' '}
              <button type="button" onClick={onRetryRegister} className="underline">Retry</button>
            </p>
          ) : registerPeople.length > 0 ? (
            <select
              id="signatory-client-person"
              aria-label="Select from Client Master"
              value={selectedRegisterId}
              onChange={e => selectRegisterPerson(e.target.value)}
              className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs bg-white"
            >
              <option value="">Choose a current person…</option>
              {registerPeople.map(p => (
                <option key={p.id} value={p.id}>
                  {p.attributes.name} · {p.attributes.designation || KIND_LABEL[p.kind]}
                  {p.attributes.din ? ` · ${p.attributes.din}` : ''}
                  {p.attributes.signs_accounts ? ' · signs accounts' : ''}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-gray-500 py-1">
              {hasRegisterPeople
                ? 'All current people from the client register are already added. You can still enter details manually.'
                : 'No current eligible people found in the client register. You can still enter details manually.'}
            </p>
          )}
          <p className="text-[10px] text-gray-400 mt-0.5">Selecting copies the details here; it does not change the Client Master.</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <div className="col-span-2">
          <label className="block text-[10px] text-gray-500 mb-0.5">Name *</label>
          <input value={name} onChange={e => { setSelectedRegisterId(''); setName(e.target.value) }} className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs bg-white" autoFocus />
        </div>
        <div>
          <label className="block text-[10px] text-gray-500 mb-0.5">Designation</label>
          <input value={designation} onChange={e => { setSelectedRegisterId(''); setDesignation(e.target.value) }} placeholder={defaults.designation || '—'}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs bg-white" />
        </div>
        <div>
          <label className="block text-[10px] text-gray-500 mb-0.5">
            {defaults.idLabel}{defaults.required ? ' *' : ''}
          </label>
          <div className="flex gap-1">
            {defaults.choose && (
              <select value={idType} onChange={e => setIdType(e.target.value)}
                className="border border-gray-300 rounded px-1 py-1.5 text-xs bg-white">
                {defaults.choose.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            )}
            <input value={din} onChange={e => { setSelectedRegisterId(''); setDin(e.target.value) }} className="w-full border border-gray-300 rounded px-2 py-1.5 text-xs bg-white" />
          </div>
          {NOT_PRINTED.has(idType) && (
            <p className="text-[10px] text-gray-400 mt-0.5">Kept for reference — not printed on the statements.</p>
          )}
        </div>
      </div>
      {err && <p className="text-red-500 text-xs mb-2">{err}</p>}
      <div className="flex gap-2">
        <button onClick={onCancel} className="px-3 py-1.5 border border-gray-300 text-gray-600 rounded text-xs hover:bg-gray-50">Cancel</button>
        <button onClick={submit} disabled={saving} className="px-3 py-1.5 bg-blue-700 text-white rounded text-xs font-medium hover:bg-blue-800 disabled:opacity-40">
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </div>
  )
}

export default function SignatoryManageModal({ entity, startInCreate = false, onClose }) {
  const [signatories, setSignatories] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const containerRef = useModalKeys({ onClose })
  const defaults = defaultsFor(entity?.constitution_display)
  const register = useRegisterPeople(entity?.client_id)
  const registerPeople = register.people
  const sameName = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
  const notYetAdded = registerPeople.filter(p => !signatories.some(s => sameName(s.name, p.attributes.name)))
  const addFromRegister = async (p) => {
    setError('')
    try {
      await fsgApi?.saveSignatory({
        entity_id: entity.id,
        name: p.attributes.name.trim(),
        designation: (p.attributes.designation || defaults.designation || KIND_LABEL[p.kind] || '').trim(),
        din: (p.attributes.din || '').trim(),
        id_type: defaults.idType || null,
      })
      load()
    } catch (e) {
      setError(e.message || 'Failed to add.')
    }
  }

  const load = () => {
    if (!entity?.id) { setLoading(false); return }
    setLoading(true)
    fsgApi?.listSignatories(entity.id)
      .then(list => setSignatories(list || []))
      .catch(() => setError('Failed to load Signatories.'))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [entity?.id])
  useEffect(() => { if (startInCreate) setEditing({}) }, [startInCreate])

  const handleDelete = async (s) => {
    if (!(await confirmDialog('Remove this signatory?', `"${s.name}" will be removed.`, 'Remove'))) return
    setError('')
    try {
      await fsgApi?.deleteSignatory(s.id)
      setSignatories(prev => prev.filter(x => x.id !== s.id))
    } catch (e) {
      setError(e.message || 'Failed to delete.')
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="bg-white rounded-xl shadow-2xl p-6 flex flex-col"
        style={{ width: 'calc(35rem * var(--fsr-scale))', maxWidth: 'calc(100% - 2rem)', maxHeight: '82%' }}
        ref={containerRef}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fsg-signatories-title"
      >
        <div className="flex items-center justify-between mb-4 shrink-0">
          <h2 id="fsg-signatories-title" className="text-lg font-semibold text-slate-900">Signing Authorities{entity ? ` — ${entity.name}` : ''}</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-xl leading-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">&times;</button>
        </div>

        {!entity && <p className="text-gray-400 text-sm py-6 text-center">Select an Auditee first.</p>}

        {entity && (editing ? (
          <SignatoryForm
            entityId={entity.id}
            constitutionDisplay={entity.constitution_display}
            editing={editing.id ? editing : null}
            registerPeople={notYetAdded}
            hasRegisterPeople={registerPeople.length > 0}
            registerLoading={register.loading}
            registerError={register.error}
            onRetryRegister={register.retry}
            onSaved={() => { setEditing(null); load() }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <div className="flex items-center justify-end mb-3 shrink-0">
            <button
              onClick={() => setEditing({})}
              className="px-3 py-2 bg-blue-700 text-white rounded text-sm font-medium hover:bg-blue-800 whitespace-nowrap"
            >
              + Add Signatory
            </button>
          </div>
        ))}

        {error && <p className="text-red-500 text-xs mb-2 shrink-0">{error}</p>}

        {entity && !editing && notYetAdded.length > 0 && (
          <div className="mb-3 shrink-0 rounded-lg border border-blue-100 bg-blue-50/60 p-3">
            <div className="text-xs font-semibold text-blue-900 mb-1">From the client's register (Ownership &amp; Management)</div>
            <ul className="space-y-1">
              {notYetAdded.map(p => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate text-gray-700">
                    <span className="font-medium">{p.attributes.name}</span>
                    {' · '}{p.attributes.designation || KIND_LABEL[p.kind]}
                    {p.attributes.din ? ` · ${p.attributes.din}` : ''}
                    {p.attributes.signs_accounts ? ' · signs accounts' : ''}
                  </span>
                  <button onClick={() => addFromRegister(p)} className="shrink-0 px-2 py-1 border border-blue-300 rounded text-blue-800 hover:bg-white">Add</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {entity && !editing && register.loading && (
          <p className="mb-3 text-xs text-gray-500">Loading the client register…</p>
        )}
        {entity && !editing && register.error && (
          <p role="alert" className="mb-3 text-xs text-red-600">
            {register.error}{' '}
            <button type="button" onClick={register.retry} className="underline">Retry</button>
          </p>
        )}

        {entity && (
          <div className="flex-1 overflow-y-auto -mx-2 px-2">
            {loading ? (
              <p className="text-gray-400 text-sm py-6 text-center">Loading...</p>
            ) : signatories.length === 0 && !editing ? (
              <p className="text-gray-400 text-sm py-6 text-center">No signing authorities added yet.</p>
            ) : signatories.length === 0 ? null : (
              <ul className="divide-y divide-gray-100">
                {signatories.map(s => (
                  <li key={s.id} className="flex items-center justify-between py-2.5 px-1 hover:bg-gray-50 rounded">
                    <div>
                      <div className="text-sm font-medium text-gray-800">{s.name}</div>
                      <div className="text-xs text-gray-400">
                        {s.designation || '—'}{s.din ? ` · ${s.id_type || defaults.idType || defaults.idLabel}: ${s.din}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setEditing(s)} className="px-2 py-1 text-xs border border-gray-300 rounded text-gray-600 hover:bg-gray-50">Edit</button>
                      <button onClick={() => handleDelete(s)} className="px-2 py-1 text-xs border border-red-300 rounded text-red-700 hover:bg-red-50">Delete</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <p className="text-xs text-gray-400 text-center mt-3 shrink-0">Esc to close</p>
      </div>
    </div>
  )
}
