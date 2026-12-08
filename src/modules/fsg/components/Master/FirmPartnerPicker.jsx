import React, { useState, useEffect, useRef } from 'react'
import { getSQLiteClient } from '@/integrations/sqlite/client'
import { useAuth } from '@/contexts/AuthContext'
import { isAllowed } from '@/lib/permissions'
import { fsgApi } from '../../api.js'
import { Pencil } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { auditorFromGlobal } from '../shared/GlobalAuditorPicker'

// The Auditor of an auditee: choose the Audit Firm, then one of its partners.
//
// Firms come from two places: the firm set up in Settings > Firm (its partners are the active partners kept under Admin >
// Partners, a partner who has exited is left out) and any firms in the Global Auditor list (their signatories). Picking a
// partner hands back the same details as the other auditor picker, so the form saves it the same way:
//   onPick({ firm_name, frn, pan, name, designation, membership_number, membership_category } | null)
const OWN = 'own'
// The main process lets only an Admin write the firm and its partners; others see them read-only.
const READ_ONLY_NOTE = 'Read only. Only an Admin can change the firm details and partners (Settings > Firm profile and Partners).'

const hasLeft = (p) => Boolean(p.date_of_exit) && String(p.date_of_exit).slice(0, 10) <= new Date().toISOString().slice(0, 10)

export default function FirmPartnerPicker({ onPick }) {
  const db = getSQLiteClient()
  const [firms, setFirms] = useState([])      // [{ key, firm_name, frn, constitution, own }]
  const [people, setPeople] = useState([])
  const [firmKey, setFirmKey] = useState('')
  const [personId, setPersonId] = useState('')
  const personRef = useRef('')                            // the partner chosen, kept across a reload of the lists
  const [editPerson, setEditPerson] = useState(null)     // the partner whose details are being edited (from the pencil in the list)
  const [personListOpen, setPersonListOpen] = useState(false)
  const [peopleTick, setPeopleTick] = useState(0)
  const [loadErr, setLoadErr] = useState('')

  const loadFirms = async (keepKey) => {
    {
      try {
        const out = []
        const { data: own } = await db.from('firm_settings').select('*').execute()
        const f = Array.isArray(own) ? own[0] : own
        if (f?.firm_name) out.push({ key: OWN, firm_name: f.firm_name, frn: f.firm_registration_no || f.icai_unique_sl_no || '', constitution: f.constitution || '', own: true, raw: f })
        const global = (await fsgApi?.listAuditorFirms?.()) || []
        for (const g of global) out.push({ key: String(g.id), firm_name: g.firm_name, frn: g.frn || '', constitution: '', own: false, raw: g })
        setFirms(out)
        if (keepKey && out.some(x => x.key === keepKey)) setFirmKey(keepKey)
        else if (out.length === 1) setFirmKey(out[0].key)   // one firm: nothing to choose
      } catch (e) { setLoadErr(e?.message || 'Could not load the audit firms.') }
    }
  }
  useEffect(() => {
    loadFirms()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [editFirm, setEditFirm] = useState(null)      // the firm whose details are being edited (picked from the pencil in the list)
  const [firmListOpen, setFirmListOpen] = useState(false)

  const firm = firms.find(f => f.key === firmKey) || null

  useEffect(() => {
    let off = false
    const keep = personRef.current
    setPeople([])
    if (!firm) { setPersonId(''); personRef.current = ''; onPick?.(null); return () => { off = true } }
    ;(async () => {
      try {
        let list
        if (firm.own) {
          const { data } = await db.from('partners').select('*').execute()
          const designation = /propriet/i.test(firm.constitution) ? 'Proprietor' : 'Partner'
          list = (data || []).filter(p => p.is_active !== 0 && !hasLeft(p)).map(p => ({ id: p.id, name: p.name, designation, membership_number: p.membership_number || '', raw: p }))
        } else {
          list = ((await fsgApi?.listGlobalSignatories?.(firm.key)) || []).map(p => ({ ...p, raw: p }))
        }
        if (off) return
        setPeople(list)
        const still = keep && list.find(p => String(p.id) === keep)
        if (still) {                                      // the same partner, possibly with new details
          setPersonId(keep)
          onPick?.(auditorFromGlobal(firm, still))
        } else if (list.length === 1) {                   // a proprietor / sole partner: no second choice to make
          setPersonId(String(list[0].id)); personRef.current = String(list[0].id)
          onPick?.(auditorFromGlobal(firm, list[0]))
        } else { setPersonId(''); personRef.current = ''; onPick?.(null) }
      } catch (e) { if (!off) setLoadErr(e?.message || "Could not load the firm's partners.") }
    })()
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmKey, firms, peopleTick])

  const choosePerson = (id) => {
    setPersonId(id); personRef.current = id
    onPick?.(auditorFromGlobal(firm, people.find(p => String(p.id) === String(id))))
  }

  if (!loadErr && firms.length === 0) {
    return <p className="text-sm text-muted-foreground">No audit firm is set up yet. An Admin adds yours in Settings &gt; Firm profile; other firms are added through the Masters icon (top bar).</p>
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Audit Firm</Label>
        <Select value={firmKey} onValueChange={setFirmKey} open={firmListOpen} onOpenChange={setFirmListOpen}>
          <SelectTrigger aria-label="Audit firm"><SelectValue placeholder="Select firm">{firm?.firm_name}</SelectValue></SelectTrigger>
          <SelectContent>
            {firms.map(f => (
              <SelectItem key={f.key} value={f.key}>
                <span className="pr-8">
                  <span>{f.firm_name}</span>
                  {/* the pencil edits this firm; it must not also pick it */}
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`Edit ${f.firm_name}`}
                    title="Edit firm details"
                    onPointerDown={(e) => { e.preventDefault(); e.stopPropagation() }}
                    onPointerUp={(e) => { e.preventDefault(); e.stopPropagation() }}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setFirmListOpen(false); setEditFirm(f) }}
                    className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Partner / Proprietor</Label>
        <Select value={personId} onValueChange={choosePerson} disabled={!firm || people.length === 0} open={personListOpen} onOpenChange={setPersonListOpen}>
          <SelectTrigger aria-label="Partner or proprietor">
            <SelectValue placeholder={!firm ? 'Select the firm first' : people.length === 0 ? 'No partners in this firm' : 'Select partner'}>
              {people.find(p => String(p.id) === personId)?.name}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {people.map(p => (
              <SelectItem key={p.id} value={String(p.id)}>
                <span className="pr-8">
                  <span>{p.name}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`Edit ${p.name}`}
                    title="Edit details"
                    onPointerDown={(e) => { e.preventDefault(); e.stopPropagation() }}
                    onPointerUp={(e) => { e.preventDefault(); e.stopPropagation() }}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPersonListOpen(false); setEditPerson(p) }}
                    className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {loadErr && <p role="alert" className="text-xs text-destructive sm:col-span-2">{loadErr}</p>}
      {editPerson && firm && <PartnerEditDialog open firm={firm} person={editPerson} onClose={() => setEditPerson(null)} onSaved={() => { setEditPerson(null); setPeopleTick(t => t + 1) }} />}
      {editFirm && <FirmEditDialog open firm={editFirm} onClose={() => setEditFirm(null)} onSaved={() => { const k = editFirm.key; setEditFirm(null); loadFirms(firmKey || k) }} />}
    </div>
  )
}

// Edit a partner's details in place. A partner of the firm in Settings is saved with the partners kept under Settings > Partners (Admin only); a
// signatory of a Global Auditor list firm is saved to that list.
function PartnerEditDialog({ open, firm, person, onClose, onSaved }) {
  const db = getSQLiteClient()
  const { role, permissionOverrides } = useAuth()
  const readOnly = firm.own && !isAllowed(role, permissionOverrides, 'firm_setup')
  const raw = person.raw || {}
  const [form, setForm] = useState(firm.own
    ? { name: raw.name || '', membership_number: raw.membership_number || '', phone: raw.phone || '', email: raw.email || '', pan: raw.pan || '' }
    : { name: raw.name || '', designation: raw.designation || '', membership_number: raw.membership_number || '', email: raw.email || '', address: raw.address || '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm(v => ({ ...v, [k]: e.target.value }))

  const save = async () => {
    if (readOnly) return
    if (!String(form.name || '').trim()) { setError('Name is required.'); return }
    if (!String(form.membership_number || '').trim()) { setError('Membership number is required.'); return }
    if (form.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(form.pan.trim().toUpperCase())) { setError('PAN must be 5 letters, 4 digits and 1 letter.'); return }
    setSaving(true); setError('')
    try {
      if (firm.own) {
        const { error: err } = await db.from('partners').update({
          name: form.name.trim(), membership_number: form.membership_number.trim(),
          phone: form.phone.trim() || null, email: form.email.trim() || null, pan: form.pan.trim().toUpperCase() || null,
        }).eq('id', raw.id).execute()
        if (err) throw err
      } else {
        await fsgApi.saveGlobalSignatory({ ...raw, id: raw.id, firm_id: raw.firm_id || firm.key, name: form.name.trim(), designation: form.designation, membership_number: form.membership_number.trim(), email: form.email, address: form.address })
      }
      onSaved()
    } catch (e) { setError(e?.message || 'The partner could not be saved.') }
    finally { setSaving(false) }
  }

  const field = (label, key, props = {}) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input value={form[key] ?? ''} onChange={set(key)} disabled={readOnly} {...props} />
    </div>
  )
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{readOnly ? 'Partner details' : 'Edit partner'}</DialogTitle>
          <DialogDescription>{firm.own ? `A partner of ${firm.firm_name}, as kept under Settings > Partners.` : `A signatory of ${firm.firm_name} in the Global Auditor list.`}</DialogDescription>
        </DialogHeader>
        {readOnly && <p role="note" className="text-sm text-muted-foreground">{READ_ONLY_NOTE}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{field('Name *', 'name', { maxLength: 100, autoFocus: true })}</div>
          {field('Membership No *', 'membership_number', { maxLength: 12 })}
          {firm.own ? (
            <>
              {field('PAN', 'pan', { maxLength: 10 })}
              {field('Phone', 'phone')}
              {field('Email', 'email', { type: 'email' })}
            </>
          ) : (
            <>
              {field('Designation', 'designation')}
              {field('Email', 'email', { type: 'email' })}
              <div className="sm:col-span-2">{field('Address', 'address')}</div>
            </>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save partner'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Edit the details of the chosen firm in place. The firm set up in Settings > Firm is saved there (so Settings shows the change);
// a firm from the Global Auditor list is saved to that list.
function FirmEditDialog({ open, firm, onClose, onSaved }) {
  const db = getSQLiteClient()
  const { role, permissionOverrides } = useAuth()
  const readOnly = firm.own && !isAllowed(role, permissionOverrides, 'firm_setup')
  const raw = firm.raw || {}
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setError('')
    setForm(firm.own
      ? { firm_name: raw.firm_name || '', frn: raw.firm_registration_no || raw.icai_unique_sl_no || '', constitution: raw.constitution || '', no_of_partners: raw.no_of_partners ?? '', place: raw.place || '', address: raw.address || '' }
      : { firm_name: raw.firm_name || '', frn: raw.frn || '', pan: raw.pan || '', email: raw.email || '', address: raw.address || '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, firm.key])
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    if (readOnly) return
    if (!String(form.firm_name || '').trim()) { setError('Firm name is required.'); return }
    setSaving(true); setError('')
    try {
      if (firm.own) {
        const { error: err } = await db.from('firm_settings').update({
          firm_name: form.firm_name.trim(), firm_registration_no: form.frn.trim() || null, icai_unique_sl_no: form.frn.trim() || null,
          constitution: form.constitution || null, no_of_partners: form.no_of_partners === '' ? null : Number(form.no_of_partners),
          place: form.place.trim() || null, address: form.address.trim() || null,
        }).eq('id', raw.id).execute()
        if (err) throw err
      } else {
        await fsgApi.saveAuditorFirm({ id: raw.id, firm_name: form.firm_name.trim(), frn: form.frn.trim(), pan: form.pan, email: form.email, address: form.address })
      }
      onSaved()
    } catch (e) { setError(e?.message || 'The firm could not be saved.') }
    finally { setSaving(false) }
  }

  const field = (label, key, props = {}) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input value={form[key] ?? ''} onChange={set(key)} disabled={readOnly} {...props} />
    </div>
  )
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{readOnly ? 'Firm details' : 'Edit firm'}</DialogTitle>
          <DialogDescription>{firm.own ? 'These are the firm details in Settings > Firm profile.' : 'This firm is in the Global Auditor list.'}</DialogDescription>
        </DialogHeader>
        {readOnly && <p role="note" className="text-sm text-muted-foreground">{READ_ONLY_NOTE}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{field('Name of Firm *', 'firm_name', { maxLength: 100, autoFocus: true })}</div>
          {field('Firm Registration No (FRN)', 'frn', { maxLength: 12 })}
          {firm.own ? (
            <>
              <div className="space-y-1.5">
                <Label>Constitution</Label>
                <select value={form.constitution || ''} onChange={set('constitution')} disabled={readOnly} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Select</option>
                  {['Proprietorship', 'Partnership', 'LLP'].map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              {field('No of Partners', 'no_of_partners', { type: 'number', min: 1, max: 999 })}
              {field('Place', 'place', { maxLength: 60 })}
            </>
          ) : (
            <>
              {field('PAN', 'pan', { maxLength: 10 })}
              <div className="sm:col-span-2">{field('Email', 'email', { type: 'email' })}</div>
            </>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Address</Label>
            <Textarea value={form.address ?? ''} onChange={set('address')} disabled={readOnly} rows={2} maxLength={250} className="resize-none" />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save firm'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
