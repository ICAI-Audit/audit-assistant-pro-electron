import React, { useState, useEffect } from 'react'
import FirmPartnerPicker from './FirmPartnerPicker'
import BranchMaster from '../BranchMaster'
import { fsgApi } from '../../api.js'
import { formatDisplayDate } from '../../../../utils/displayDate.js'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ClientFormDialog } from '@/components/clients/ClientFormDialog'
import { getSQLiteClient } from '@/integrations/sqlite/client'

// The Category (Manufacturer / Trader / Service Provider / Others, one or more) is also the auditee's nature of business: one standard
// category is that business type, two or more are 'Mixed', and a category that is only 'Others' leaves the business type as it was.
const STANDARD = ['Manufacturer', 'Trader', 'Service Provider']
function businessTypeFrom(category, current) {
  const picked = [...(category?.categories || []).filter(c => STANDARD.includes(c)), ...(category?.others ? ['Others'] : [])]
  if (picked.length > 1) return 'Mixed'
  return picked.length === 1 && STANDARD.includes(picked[0]) ? picked[0] : current
}

// The client's constitution (as the client form keeps it) -> the Auditee's constitution and its code in Financial Statement Review.
// A constitution with no Financial Statement Review format (a trust, a society...) keeps what the auditee already has.
const FSR_CONSTITUTION = {
  company: { display: 'Company', code: 3 },
  private_limited_company: { display: 'Company', code: 3 },
  unlisted_public_company: { display: 'Company', code: 3 },
  llp: { display: 'LLP', code: 2 },
  partnership: { display: 'Partnership', code: 1 },
  proprietorship: { display: 'Proprietorship', code: 1 },
}

// Edit Auditee is the Edit Client screen (src/components/clients/ClientFormDialog.tsx): the same sections and fields, so a
// client reads and edits the same way wherever it is opened. This wrapper loads the auditee's client record, supplies the
// Financial Statement Review settings (Branches, Auditor, Financial periods) to that screen, and saves
// them after the client record is saved.
//
// ICAI VERA (T-019): an Auditee is a VERA client. The client record holds the identity fields; the auditee takes them from it
// (electron/fsg/index.js, applyClientFieldsToEntitySave). Financial years come from the client's engagements and are locked or
// unlocked on the Master page.
export default function AuditeeFormModal({ editing, onSaved, onClose }) {
  const [client, setClient] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [branchesOpen, setBranchesOpen] = useState(false)
  const [attached, setAttached] = useState([])            // existing entity_periods, shown read-only
  const [pickedAuditor, setPickedAuditor] = useState(null)
  const [currentAuditors, setCurrentAuditors] = useState([])

  useEffect(() => {
    let off = false
    if (!editing?.client_id) { setLoadError('This auditee is not linked to a client record, so it cannot be edited here.'); return }
    getSQLiteClient().from('clients').select('*').eq('id', editing.client_id).execute()
      .then(({ data }) => {
        if (off) return
        const row = Array.isArray(data) ? data[0] : data
        if (row) setClient(row); else setLoadError('The client record of this auditee could not be found.')
      })
      .catch(e => { if (!off) setLoadError(e?.message || 'The client record could not be loaded.') })
    if (editing?.id) {
      fsgApi?.listEntityPeriods(editing.id).then(list => { if (!off) setAttached(list || []) }).catch(() => {})
      fsgApi?.listAuditors(editing.id).then(list => { if (!off) setCurrentAuditors(list || []) }).catch(() => {})
    }
    return () => { off = true }
  }, [editing?.client_id, editing?.id])

  const afterSave = async ({ name, constitution, address, pan, cin, category }) => {
    const fsr = FSR_CONSTITUTION[constitution]
    const saved = await fsgApi.saveEntity({
      id: editing.id,
      name,
      constitution: fsr?.code ?? editing.constitution,
      constitution_display: fsr?.display ?? editing.constitution_display,
      business_type: businessTypeFrom(category, editing?.business_type || 'Trader'),
      address,
      cin: ['Company', 'LLP'].includes(fsr?.display) ? cin : '',
      pan,
    })
    // The auditor chosen from the firm's partners: added unless this auditee already has that person.
    if (pickedAuditor?.name && pickedAuditor?.membership_number &&
        !currentAuditors.some(a => (a.membership_number || '').trim() === pickedAuditor.membership_number.trim())) {
      await fsgApi?.saveAuditor({ entity_id: saved.id, ...pickedAuditor })
    }
    onSaved?.(saved)
  }

  if (!client) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) onClose?.() }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Client</DialogTitle>
            <DialogDescription>{editing?.name || ''}</DialogDescription>
          </DialogHeader>
          <p role={loadError ? 'alert' : undefined} className={loadError ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
            {loadError || 'Loading the client…'}
          </p>
          <div className="flex justify-end"><Button variant="outline" onClick={onClose}>Close</Button></div>
        </DialogContent>
      </Dialog>
    )
  }

  const extras = {
    branches: (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2.5">
          <p className="text-sm text-muted-foreground">The list above is the client's branch list. Here you can see which Trial Balances use each branch, and rename a branch that has Trial Balances.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setBranchesOpen(true)}>Trial Balances by branch</Button>
        </div>
        <Dialog open={branchesOpen} onOpenChange={setBranchesOpen}>
          <DialogContent className="max-w-2xl overflow-y-auto" style={{ maxHeight: "calc(var(--fsr-viewport-h, 100%) * 0.88)" }}>
            <DialogHeader>
              <DialogTitle>Branches of {editing?.name}</DialogTitle>
              <DialogDescription>Add, rename or delete the branches. Changes here are saved straight away.</DialogDescription>
            </DialogHeader>
            <BranchMaster entity={{ ...editing, has_branches: 1 }} embedded />
          </DialogContent>
        </Dialog>
      </div>
    ),
    auditor: (
      <div className="space-y-4">
        {currentAuditors.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Current: {currentAuditors.map(a => `${a.name}${a.firm_name ? ` (${a.firm_name})` : ''}`).join('; ')}
          </p>
        )}
        <FirmPartnerPicker onPick={setPickedAuditor} />
      </div>
    ),
    periods: (
      <div>
        {attached.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Financial periods">
            {attached.map(ep => (
              <li key={ep.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium" title={`${formatDisplayDate(ep.date_from)} – ${formatDisplayDate(ep.date_till)}`}>{ep.year_label}</span>
                <span className={ep.locked ? 'shrink-0 font-medium text-destructive' : 'shrink-0 text-muted-foreground'}>{ep.locked ? 'Locked' : 'Open'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Financial years come from this client's engagements in ICAI VERA.</p>
        )}
      </div>
    ),
  }

  return (
    <ClientFormDialog
      open
      onOpenChange={(o) => { if (!o) onClose?.() }}
      client={client}
      extras={extras}
      afterSave={afterSave}
      extrasDirty={!!pickedAuditor?.membership_number && !currentAuditors.some(a => (a.membership_number || '').trim() === pickedAuditor.membership_number.trim())}
    />
  )
}
