import { ipcMain } from '../ipc-registry.js'
import { query } from '../db/client.js'

// Related Parties (VERA Tools > Related Parties): one JSON document per
// (entity, financial year), stored in related_party_workings.
//
//   rpLedgers  ledgers from the Trial Balance the CA marked as related parties
//   summary    count and value by voucher type for those ledgers, captured
//              from the related-party vouchers fetched from Tally, with their
//              source and time
//   vouchers   the related-party vouchers fetched from Tally (not fetched
//              again; a newly marked ledger is fetched and merged in)
//   worksheet  the CA's editable working: each party's name, the name shown
//              in the note (a copy of it until edited) and relationship, and transaction rows (extracted amount,
//              increase/decrease and the basis for the change)
//   sentAt     when the table last reached the Related Party note of A/c Policy
//
// Extracted figures are kept as captured; the CA's changes are stored beside
// them (adjustment + basis), never written over them.

function parseJsonColumn(v) {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') return v
  try { return JSON.parse(v) } catch (_) { return null }
}

const MAX_ROWS = 5000
const MAX_VOUCHER_LINES = 100000
const str = (v, max = 300) => String(v == null ? '' : v).slice(0, max)
const num = (v) => {
  if (v === null || v === undefined || v === '') return 0
  const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''))
  return Number.isFinite(x) ? x : 0
}
const arr = (a) => (Array.isArray(a) ? a.slice(0, MAX_ROWS) : [])
const isoOrNull = (v) => (typeof v === 'string' && v.length <= 40 ? v : null)

export function cleanRelatedParties(data) {
  const d = data && typeof data === 'object' ? data : {}
  const rpLedgers = arr(d.rpLedgers)
    .map((l) => ({ name: str(l?.name), parent: str(l?.parent) }))
    .filter((l) => l.name)

  let summary = null
  if (d.summary && typeof d.summary === 'object') {
    const s = d.summary
    summary = {
      capturedAt: isoOrNull(s.capturedAt),
      source: {
        company: str(s.source?.company, 200),
        from: str(s.source?.from, 20),
        to: str(s.source?.to, 20),
      },
      // The RP ledgers the summary was made for (it is remade when they
      // change) and when the day book it came from was fetched from Tally.
      ledgers: arr(s.ledgers).map((n) => str(n)).filter(Boolean),
      datasetLoadedAt: isoOrNull(s.datasetLoadedAt),
      // RP ledgers with no voucher in the fetched day book (balance only).
      unmatched: arr(s.unmatched).map((n) => str(n)).filter(Boolean),
      rows: arr(s.rows).map((r) => ({
        ledger: str(r?.ledger),
        voucherType: str(r?.voucherType, 120),
        count: Math.max(0, Math.round(num(r?.count))),
        debit: num(r?.debit),
        credit: num(r?.credit),
      })).filter((r) => r.ledger),
    }
  }

  let worksheet = null
  if (d.worksheet && typeof d.worksheet === 'object') {
    const w = d.worksheet
    worksheet = {
      builtAt: isoOrNull(w.builtAt),
      // Last change to the worksheet: Financial Statement Review offers to copy
      // the table into A/c Policy when this is later than sentAt.
      editedAt: isoOrNull(w.editedAt),
      parties: arr(w.parties).map((p) => ({
        id: str(p?.id, 60),
        ledger: str(p?.ledger),
        rpName: str(p?.rpName),
        name: str(p?.name),
        nameLinked: p?.nameLinked !== false,
        relation: str(p?.relation, 200),
      })).filter((p) => p.id),
      rows: arr(w.rows).map((r) => ({
        id: str(r?.id, 60),
        partyId: str(r?.partyId, 60),
        kind: r?.kind === 'balance' ? 'balance' : 'txn',
        voucherType: str(r?.voucherType, 120),
        side: r?.side === 'Dr' || r?.side === 'Cr' ? r.side : '',
        nature: str(r?.nature),
        extracted: num(r?.extracted),
        adjustment: num(r?.adjustment),
        basis: str(r?.basis, 500),
        manual: r?.manual === true,
        hidden: r?.hidden === true,
      })).filter((r) => r.id),
    }
  }

  // vouchers: the related-party vouchers fetched from Tally for this year (only
  // those ledgers' vouchers), kept so they are not fetched again; a newly marked
  // ledger is fetched and merged in. Too many lines: not kept (fetched again).
  let vouchers = null
  const v = d.vouchers
  if (v && typeof v === 'object' && Array.isArray(v.lines) && Array.isArray(v.ledgers) && v.lines.length <= MAX_VOUCHER_LINES) {
    vouchers = {
      source: { company: str(v.source?.company, 200), from: str(v.source?.from, 20), to: str(v.source?.to, 20) },
      fetchedAt: isoOrNull(v.fetchedAt),
      ledgers: v.ledgers.slice(0, MAX_ROWS).map((l) => ({ key: str(l?.key), name: str(l?.name), fetchedAt: isoOrNull(l?.fetchedAt) })).filter((l) => l.key),
      lines: v.lines.map((l) => ({
        voucherId: str(l?.voucherId, 120), date: str(l?.date, 10), voucherType: str(l?.voucherType, 120), voucherNo: str(l?.voucherNo, 60),
        party: str(l?.party), ledger: str(l?.ledger), amount: num(l?.amount), narration: str(l?.narration, 200),
      })).filter((l) => l.ledger),
    }
  }

  // sentAt: last time the table reached A/c Policy (posted, copied, or Yes on
  // the prompt). promptDeclinedAt: the worksheet version (editedAt) the CA
  // answered No for, so that version is not offered again.
  return { version: 1, rpLedgers, summary, worksheet, vouchers, sentAt: isoOrNull(d.sentAt), promptDeclinedAt: isoOrNull(d.promptDeclinedAt) }
}

export async function getRelatedParties(entityId, entityPeriodId) {
  if (!entityId || !entityPeriodId) return null
  const { rows } = await query(
    `SELECT data FROM related_party_workings WHERE entity_id = $1 AND entity_period_id = $2`,
    [entityId, entityPeriodId]
  )
  return rows[0] ? parseJsonColumn(rows[0].data) : null
}

export async function saveRelatedParties(entityId, entityPeriodId, data) {
  if (!entityId || !entityPeriodId) throw new Error('Missing entity/period')
  const clean = cleanRelatedParties(data)
  await query(
    `INSERT INTO related_party_workings (entity_id, entity_period_id, data, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT(entity_id, entity_period_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [entityId, entityPeriodId, JSON.stringify(clean)]
  )
  return { ok: true }
}

export function registerRelatedPartiesHandlers() {
  ipcMain.handle('relatedParties:get', async (_, entityId, entityPeriodId) => getRelatedParties(entityId, entityPeriodId))
  ipcMain.handle('relatedParties:save', async (_, entityId, entityPeriodId, data) => saveRelatedParties(entityId, entityPeriodId, data))
}
