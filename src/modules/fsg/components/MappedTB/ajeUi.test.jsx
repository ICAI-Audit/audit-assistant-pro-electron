import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The Evidence Vault field's attach dialog reads the Vault through the database client, which needs a window.
vi.mock('@/hooks/useEvidenceFiles', () => ({ useEvidenceFiles: () => ({ files: [], loading: false, uploadFile: async () => null }) }))

import AJEDialog from './AJEDialog.jsx'
import AJERegister from './AJERegister.jsx'
import AfterUploadStrip from '../TrialBalance/AfterUploadStrip.jsx'
import ReimportNotice from '../TrialBalance/ReimportNotice.jsx'
import TBContextBar from '../shared/TBContextBar.jsx'

// Static renders of the screen parts of T-088: the first state of each, which is where the rules of the owner brief show.
const period = { id: 2, year_label: '2026-27', date_from: '2026-04-01', date_till: '2027-03-31' }
const ledgers = [{ key: 'sal', name: 'Salaries', tb_row_id: 1 }, { key: 'out', name: 'Outstanding Salaries', tb_row_id: 2 }]
const fake = (connected) => ({ available: () => connected, list: async () => [], saveDraft: async () => ({}), post: async () => ({}), reverse: async () => ({}), remove: async () => ({}) })
// The opening tag of the element carrying `attr` (attribute order is the renderer's, so tests look at the whole tag).
const tagWith = (html, attr) => (html.match(new RegExp('<[a-z]+[^>]*' + attr + '[^>]*>')) || [''])[0]
const dialog = (props = {}) => renderToStaticMarkup(
  <AJEDialog tb={{ id: 5 }} tbLabel="2026-27_v1" period={period} entries={[{ no: 'AJE-001' }, { no: 'AJE-002', status: 'draft' }]} ledgers={ledgers} api={fake(true)} {...props} />)

describe('Pass AJE dialog, first state', () => {
  const html = dialog()
  it('has a locked automatic number, the next in order', () => {
    const no = tagWith(html, 'id="aje-no"')
    expect(no).toContain('value="AJE-003"')
    expect(no).toContain('readonly=""')
  })
  it('dates the entry at the period end and limits the date to the period', () => {
    const date = tagWith(html, 'id="aje-date"')
    expect(date).toContain('value="2027-03-31"')
    expect(date).toContain('min="2026-04-01"')
    expect(date).toContain('max="2027-03-31"')
    expect(html).toContain('Allowed 01-04-2026 to 31-03-2027.')
  })
  it('lists the seven reasons and marks the reason required', () => {
    for (const r of ['Accrual', 'Prepayment', 'Provision', 'Depreciation', 'Reclass', 'Error correction', 'Reversal']) expect(html).toContain(`>${r}</option>`)
    expect(tagWith(html, 'id="aje-reason"')).toContain('aria-required="true"')
  })
  it('starts with one debit and one credit line and offers more of each', () => {
    expect((html.match(/data-line-side="dr"/g) || []).length).toBe(1)
    expect((html.match(/data-line-side="cr"/g) || []).length).toBe(1)
    expect(html).toContain('+ Debit line')
    expect(html).toContain('+ Credit line')
  })
  it('keeps Post disabled and says why', () => {
    expect(tagWith(html, 'data-testid="aje-post"')).toContain('disabled=""')
    expect(html).toContain('Post stays disabled')
    expect(html).toContain('Difference 0.00')
  })
  it('shows the keyboard keys', () => {
    expect(html).toContain('next field')
    expect(html).toContain('add line')
    expect(html).toContain('fill balancing amount')
    expect(html).toContain('post')
  })
  it('says the storage is not connected, and leaves Save draft off, when it is not', () => {
    const off = dialog({ api: fake(false) })
    expect(off).toContain('data-testid="aje-not-connected"')
    expect(html).not.toContain('data-testid="aje-not-connected"')
  })
  it('is read only for a posted entry and keeps the audit trail words', () => {
    const entry = { id: 1, no: 'AJE-001', status: 'posted', date: '2027-03-31', reason: 'Accrual', narration: 'x', passed_by: 'Prateek K', passed_at: '2026-12-02T07:32:00Z',
      lines: [{ side: 'dr', ledger_key: 'sal', ledger_name: 'Salaries', amount: 40000 }, { side: 'cr', ledger_key: 'out', ledger_name: 'Outstanding Salaries', amount: 40000 }] }
    const view = dialog({ mode: 'view', entry })
    expect(view).toContain('AJE-001 · Posted')
    expect(view).toContain('Passed by Prateek K')
    expect(view).toContain('never edited or deleted')
    expect(view).not.toContain('Post AJE')
    expect(view).toContain('Balanced')
  })
  it('a balanced draft is ready to post once it has a reason', () => {
    const entry = { id: 9, no: 'AJE-009', status: 'draft', date: '2027-03-31', reason: 'Accrual', narration: '',
      lines: [{ side: 'dr', ledger_key: 'sal', ledger_name: 'Salaries', amount: 40000 }, { side: 'cr', ledger_key: 'out', ledger_name: 'Outstanding Salaries', amount: 40000 }] }
    const ready = dialog({ mode: 'edit', entry })
    expect(ready).toContain('Balanced')
    expect(tagWith(ready, 'data-testid="aje-post"')).not.toContain('disabled=""')
  })
  it('shows an error on a zero amount and a warning for a bank ledger', () => {
    const entry = { id: 9, no: 'AJE-009', status: 'draft', date: '2027-03-31', reason: 'Accrual',
      lines: [{ side: 'dr', ledger_key: 'bank', ledger_name: 'Bank of India CC A/c', amount: 10 }, { side: 'cr', ledger_key: 'x', ledger_name: 'Interest Accrued', amount: 0 }] }
    const h = dialog({ mode: 'edit', entry })
    expect(h).toContain('Amount must be more than 0.00')
    expect(h).toContain('Bank ledger')
    expect(tagWith(h, 'data-testid="aje-post"')).toContain('disabled=""')
  })
})

describe('Pass AJE dialog, supporting files (T-141)', () => {
  const posted = { id: 7, no: 'AJE-007', status: 'posted', date: '2027-03-31', reason: 'Accrual', narration: 'x',
    attachment: { name: 'old-support.pdf', path: 'C:\\Users\\someone\\old-support.pdf' },
    lines: [{ side: 'dr', ledger_key: 'sal', ledger_name: 'Salaries', amount: 10 }, { side: 'cr', ledger_key: 'out', ledger_name: 'Outstanding Salaries', amount: 10 }] }
  it('a new entry says to save it first; there is no disk-file button any more', () => {
    const html = dialog({ engagementId: 'e1' })
    expect(html).toContain('Supporting files')
    expect(html).toContain('Save the entry, then open it again to attach files.')
    expect(html).not.toContain('Add document')
    expect(html).not.toContain('>Attach<')
  })
  it('a saved entry, also a posted one, has the Evidence Vault field; an earlier disk reference is plain text with no path', () => {
    const html = dialog({ mode: 'view', entry: posted, engagementId: 'e1' })
    expect(tagWith(html, 'data-testid="aje-evidence"')).toBeTruthy()
    expect(html).toContain('Supporting files')
    expect(html).toContain('Attach')
    expect(html).toContain('Earlier reference: old-support.pdf')
    expect(html).not.toContain('someone')
  })
  it('a locked or final year shows the files read only', () => {
    const html = dialog({ mode: 'view', entry: posted, engagementId: 'e1', period: { ...period, locked: 1 } })
    expect(html).toContain('Supporting files')
    expect(html).not.toContain('Attach')
  })
  it("without this client's assignment open nothing can be attached, and one plain line says so", () => {
    expect(dialog({ mode: 'view', entry: posted })).toMatch(/Open this client(&#x27;|')s assignment to attach files\./)
  })
})

describe('AJE register', () => {
  const entries = [
    { id: 1, no: 'AJE-001', date: '2027-03-31', narration: 'Depreciation', reason: 'Depreciation', status: 'posted', passed_by: 'Prateek K', passed_at: '2026-12-02T07:32:00Z', lines: [{ side: 'dr', amount: 120000 }, { side: 'cr', amount: 120000 }] },
    { id: 2, no: 'AJE-002', date: '2027-03-31', narration: 'Provision', reason: 'Accrual', status: 'reversed', reversal_id: 3, passed_by: 'Prateek K', reversed_by: 'Prateek K', lines: [{ side: 'dr', amount: 55000 }, { side: 'cr', amount: 55000 }] },
    { id: 3, no: 'AJE-003', date: '2027-03-31', narration: 'Reversal of AJE-002', reason: 'Reversal', status: 'posted', reverses_id: 2, lines: [{ side: 'dr', amount: 55000 }, { side: 'cr', amount: 55000 }] },
    { id: 4, no: 'AJE-004', date: '', narration: 'Prepaid insurance', reason: '', status: 'draft', lines: [{ side: 'dr', amount: 8400 }, { side: 'cr', amount: 8400 }] },
  ]
  const html = renderToStaticMarkup(<AJERegister entries={entries} period={period} api={fake(true)} />)
  it('has the register columns', () => {
    for (const h of ['AJE No.', 'Date', 'Narration', 'Reason', 'Amount', 'Status', 'Passed by', 'Reversed by', 'Action']) expect(html).toContain(`>${h}</th>`)
  })
  it('offers View everywhere, Reverse only on a posted entry that is not yet reversed, Edit and Delete only on drafts', () => {
    const rowOf = (no) => html.split(`data-aje-no="${no}"`)[1].split('</tr>')[0]
    expect(rowOf('AJE-001')).toContain('Reverse')
    expect(rowOf('AJE-001')).not.toContain('>Edit<')
    expect(rowOf('AJE-002')).not.toContain('>Reverse<')
    expect(rowOf('AJE-003')).not.toContain('>Reverse<')
    expect(rowOf('AJE-004')).toContain('>Edit<')
    expect(rowOf('AJE-004')).toContain('>Delete<')
    expect(rowOf('AJE-001')).not.toContain('>Delete<')
    for (const no of ['AJE-001', 'AJE-002', 'AJE-003', 'AJE-004']) expect(rowOf(no)).toContain('>View<')
  })
  it('shows the amount and the status of each entry', () => {
    expect(html).toContain('1,20,000.00')
    expect(html).toContain('>Reversed<')
    expect(html).toContain('>Draft<')
  })
})

describe('After upload strip', () => {
  const strip = { ledgers: 1141, mapped: 237, skipped: 904, balance: { opening: 23081587.44, closing: -5 }, stock: 'todo', carry: { state: 'todo', from: '2025-26_v1' } }
  const html = renderToStaticMarkup(<AfterUploadStrip strip={strip} />)
  it('says what happened in one strip', () => {
    expect(html).toContain('aria-label="After upload"')
    expect(html).toContain('Uploaded · 1,141 ledgers')
    expect(html).toContain('Auto-mapped · 237 ledgers')
    expect(html).toContain('904 zero-balance skipped')
    expect(html).toContain('Not balanced')
    expect(html).toContain('Open Stock')
    expect(html).toContain('Carry over')
    expect(html).toContain('Review Mapped Trial Balance')
  })
  it('draws nothing when there is no upload to report', () => {
    expect(renderToStaticMarkup(<AfterUploadStrip strip={null} />)).toBe('')
  })
})

describe('Re-import notice', () => {
  const entries = [{ no: 'AJE-001' }, { no: 'AJE-002' }, { no: 'AJE-003' }]
  const changes = [{ ledger_key: 'sal', ledger_name: 'Salaries', old: 1840000, now: 1890000, change: 50000, entries: [{ no: 'AJE-002' }] }]
  const html = renderToStaticMarkup(<ReimportNotice entries={entries} changes={changes} />)
  it('names the posted entries, the two choices and the ledgers that differ', () => {
    expect(html).toContain('already has 3 posted AJEs (AJE-001 to AJE-003)')
    expect(html).toContain('Cancel import')
    expect(html).toContain('Import and keep AJEs')
    expect(html).toContain('The 1 ledger below now differ')
    expect(html).toContain('+50,000.00')
  })
  it('keeps "Import and keep AJEs" off when carrying is not possible', () => {
    expect(renderToStaticMarkup(<ReimportNotice entries={entries} changes={[]} canKeep={false} />)).toMatch(/disabled=""[^>]*>Import and keep AJEs|Import and keep AJEs/)
  })
})

describe('Trial Balance context bar: Year check', () => {
  const periods = [period, { id: 1, year_label: '2025-26', date_from: '2025-04-01', date_till: '2026-03-31' }]
  const bar = (activeTB) => renderToStaticMarkup(
    <TBContextBar entity={{ id: 1 }} entityPeriods={periods} currentEntityPeriodId={2} activeTB={activeTB} prevTB={null} onPeriodChange={() => {}} />)
  it('warns, with both ways out, when the Trial Balance is for another year', () => {
    const html = bar({ id: 7, entity_period_id: 1, tb_version: 2, period: '2025-04-01 to 2026-03-31', row_count: 3 })
    expect(html).toContain('aria-label="Year check"')
    expect(html).toContain('This Trial Balance is for 2025-26, but you are working on 2026-27.')
    expect(html).toContain('Open the 2026-27 Trial Balance')
    expect(html).toContain('Use this as the Previous Year')
  })
  it('is silent when the years agree', () => {
    expect(bar({ id: 8, entity_period_id: 2, tb_version: 1, row_count: 3 })).not.toContain('Year check')
  })
  it('labels the three pickers', () => {
    const html = bar({ id: 8, entity_period_id: 2, tb_version: 1 })
    expect(html).toContain('aria-label="Year"')
    expect(html).toContain('aria-label="Trial Balance"')
    expect(html).toContain('aria-label="Previous Year"')
  })
})
