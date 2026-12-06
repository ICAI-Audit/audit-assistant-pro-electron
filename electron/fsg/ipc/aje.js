// Year-End Adjustment Entries (AJE), T-088 phase 3. Approved by the owner on 2 December 2026
// (docs/proposals/aje-storage-proposal.md).
//
// Posting feeds the existing adjustment path: for each ledger the entry's Dr / Cr amounts are added to tb_rows.adj_debit /
// adj_credit, closing_balance = imported + adj_credit - adj_debit (the same UPDATE as mappedTB:setAdjustment) and one
// tb_adjustment_log row is written, so the Balance Sheet, P&L and Notes need no change. A posted entry is never edited or
// deleted: a reversal is a new, linked, posted entry on the opposite sides. A Draft changes no figure.
import { ipcMain } from '../ipc-registry.js'
import { createRequire } from 'node:module'
import { query, runInTransaction, getDB } from '../db/client.js'
import { currentUserId } from '../request-context.js'
import { STOCK_TAB_NATURES, STOCK_TAB_ADJUSTED } from '../shared/stockLedgers.js'
import { runMappingEngine, persistMappingResults } from '../services/mapping-engine.js'

const { carryFsAdjustmentLinks } = createRequire(import.meta.url)('../../evidence-links.cjs')

const REASONS = ['Accrual', 'Prepayment', 'Provision', 'Depreciation', 'Reclass', 'Error correction', 'Reversal']
const LOCK_MSG = 'This Financial Period is locked. Unlock it from the Master tab to make changes.'
const paise = (n) => Math.round(Number(n) * 100)
const isIso = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'))
const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max)
const day = (d) => String(d || '').slice(0, 10)
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`

async function tbContext(tbId) {
  const { rows: [tb] } = await query(
    `SELECT tb.id, tb.entity_period_id, ep.locked, ep.is_final, fp.date_from, fp.date_till
       FROM trial_balances tb
       LEFT JOIN entity_periods ep ON ep.id = tb.entity_period_id
       LEFT JOIN financial_periods fp ON fp.id = ep.financial_period_id
      WHERE tb.id = $1`, [tbId])
  if (!tb) throw new Error('Trial Balance not found.')
  if (tb.locked || tb.is_final) throw new Error(LOCK_MSG)
  return tb
}

const inPeriod = (date, tb) => isIso(date) && !!tb.date_from && !!tb.date_till && date >= day(tb.date_from) && date <= day(tb.date_till)

// The shape the screen expects (src/modules/fsg/utils/aje.js). Ledger keys match the screen's: code, else name, lower-cased.
function shape(e, lines) {
  return {
    id: e.id, tb_id: e.tb_id, seq: e.seq, no: e.aje_no, date: e.aje_date || '', narration: e.narration || '', reason: e.reason || '',
    status: e.status, reverses_id: e.reverses_aje_id ?? null, reversal_id: e.reversal_aje_id ?? null,
    attachment: e.attachment_name ? { name: e.attachment_name, path: e.attachment_path || null } : null,
    passed_by: e.passed_by_name || e.passed_by || '', passed_at: e.passed_at || '',
    reversed_by: e.reversed_by_name || e.reversed_by || '', reversed_at: e.reversed_at || '',
    lines: lines.map(l => ({
      side: l.side, tb_row_id: l.tb_row_id, ledger_name: l.ledger_name, amount: Number(l.amount),
      ledger_key: String(l.ledger_code || l.ledger_name || '').trim().toLowerCase(),
    })),
  }
}

async function entryWithLines(id) {
  const { rows: [e] } = await query(
    `SELECT a.*, pu.full_name AS passed_by_name, ru.full_name AS reversed_by_name
       FROM tb_aje a
       LEFT JOIN profiles pu ON pu.user_id = a.passed_by
       LEFT JOIN profiles ru ON ru.user_id = a.reversed_by
      WHERE a.id = $1`, [id])
  if (!e) return null
  const { rows: lines } = await query(
    `SELECT side, tb_row_id, ledger_name, ledger_code, amount FROM tb_aje_lines WHERE aje_id = $1 ORDER BY line_no`, [id])
  return shape(e, lines)
}

// Checks every line of a payload against the Trial Balance and returns the cleaned lines.
async function checkLines(tbId, rawLines, { allowBlankAmount = false } = {}) {
  if (!Array.isArray(rawLines) || rawLines.length > 500) throw new Error('The entry has no lines, or too many.')
  const out = []
  for (const l of rawLines) {
    const side = l?.side
    if (side !== 'dr' && side !== 'cr') throw new Error('Every line must be a debit or a credit.')
    let amount = Math.round(Number(l.amount) * 100) / 100
    if (allowBlankAmount && !(amount > 0)) amount = 0.01   // a Draft may hold a line whose amount is not entered yet; it is shown as entered
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Every amount must be more than 0.00.')
    if (amount > 1e13) throw new Error('An amount is too large.')
    const { rows: [row] } = await query(
      `SELECT tr.id, tr.name, tr.ledger_code, tr.upload_nature,
              EXISTS (SELECT 1 FROM mapped_tb m WHERE m.tb_row_id = tr.id AND m.tb_id = tr.tb_id) AS mapped,
              EXISTS (SELECT 1 FROM tb_rows tr LEFT JOIN mapped_tb mt ON mt.tb_row_id = tr.id AND mt.tb_id = tr.tb_id
                       WHERE tr.id = $1 AND ${STOCK_TAB_ADJUSTED}) AS stock_adjusted
         FROM tb_rows tr WHERE tr.id = $1 AND tr.tb_id = $2`, [l.tb_row_id, tbId])
    if (!row) throw new Error('A line names a ledger that is not in this Trial Balance.')
    if (STOCK_TAB_NATURES.includes(row.upload_nature) || row.stock_adjusted) {
      throw new Error(`"${row.name}" is a stock ledger maintained on the Stock tab - change the stock figures there, not by an entry.`)
    }
    out.push({ side, tb_row_id: row.id, ledger_name: row.name, ledger_code: row.ledger_code, amount, unmapped: !row.mapped })
  }
  return out
}

// A ledger with no mapped row (a zero-balance ledger Auto-Mapping left out) is mapped here, by the same rules as Auto-Mapping with
// zero-balance Included, in the posting's own transaction, so the statements see the entry. If no rule matches, the post is refused.
async function mapAtPosting(tbId, lines) {
  const ids = new Set(lines.filter(l => l.unmapped).map(l => l.tb_row_id))
  if (!ids.size) return
  const { rows: [tb] } = await query(
    `SELECT tb.id, e.constitution, e.business_type FROM trial_balances tb JOIN entities e ON e.id = tb.entity_id WHERE tb.id = $1`, [tbId])
  const { rows: [rsRow] } = await query(`SELECT rule_set_id FROM mapped_tb WHERE tb_id = $1 AND rule_set_id IS NOT NULL LIMIT 1`, [tbId])
  const rsId = rsRow ? rsRow.rule_set_id : (await query(`SELECT id FROM mapping_rule_sets WHERE is_default = 1 LIMIT 1`)).rows[0]?.id
  if (!rsId) throw new Error('No mapping rule set found for this Trial Balance. Map the ledger manually first (Mapped Trial Balance > Run Auto-Mapping).')
  const results = await runMappingEngine(tbId, rsId, tb.constitution, { businessType: tb.business_type || null })
  const picked = results.filter(r => ids.has(r.tb_row_id))
  for (const id of ids) {
    const r = picked.find(x => x.tb_row_id === id)
    if (!r || r.status === 'unmapped' || !r.mapping1_resultant) {
      const name = lines.find(l => l.tb_row_id === id)?.ledger_name
      throw new Error(`"${name}" has no mapping and no mapping rule matches it. Map it manually first (Mapped Trial Balance > Add Ledger or Override), then post again.`)
    }
  }
  await persistMappingResults(picked)
}

function checkPost(p, lines, tb) {
  if (!inPeriod(p.date, tb)) throw new Error('The date must fall inside the period of this Financial Year.')
  if (!REASONS.includes(p.reason)) throw new Error('Choose a reason.')
  if (!lines.some(l => l.side === 'dr') || !lines.some(l => l.side === 'cr')) throw new Error('Add at least one debit line and one credit line.')
  const dr = lines.filter(l => l.side === 'dr').reduce((s, l) => s + paise(l.amount), 0)
  const cr = lines.filter(l => l.side === 'cr').reduce((s, l) => s + paise(l.amount), 0)
  if (dr !== cr) throw new Error('Total debit and total credit must be equal to the paisa.')
}

// The same UPDATE and log row as applyAdjustment in mapped-tb.js, with the entry's amounts added to what is there.
async function applyToLedger(tbRowId, dr, cr) {
  const { rows: [r] } = await query(
    `SELECT id, tb_id, name, ledger_code, closing_balance, adj_debit, adj_credit,
            COALESCE(imported_closing_balance, closing_balance, 0) AS imp FROM tb_rows WHERE id = $1`, [tbRowId])
  const d = Math.round(((Number(r.adj_debit) || 0) + dr) * 100) / 100
  const c = Math.round(((Number(r.adj_credit) || 0) + cr) * 100) / 100
  await query(
    `UPDATE tb_rows SET imported_closing_balance = $2, adj_debit = $3, adj_credit = $4,
            closing_balance = $2 + COALESCE($4, 0) - COALESCE($3, 0) WHERE id = $1`, [r.id, r.imp, d, c])
  await query(
    `INSERT INTO tb_adjustment_log (tb_id, tb_row_id, ledger_name, ledger_code, old_adj_debit, old_adj_credit,
            new_adj_debit, new_adj_credit, closing_before, closing_after, changed_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [r.tb_id, r.id, r.name, r.ledger_code, r.adj_debit, r.adj_credit, d, c, r.closing_balance, Number(r.imp) + c - d, currentUserId()])
}

async function applyLines(lines, swap = false) {
  const per = new Map()
  for (const l of lines) {
    const side = swap ? (l.side === 'dr' ? 'cr' : 'dr') : l.side
    const cur = per.get(l.tb_row_id) || { dr: 0, cr: 0 }
    cur[side] += Number(l.amount)
    per.set(l.tb_row_id, cur)
  }
  for (const [rowId, s] of per) await applyToLedger(rowId, s.dr, s.cr)
}

// Inside the transaction, so two users cannot take the same number; drafts and reversals take numbers too and none is reused.
async function nextSeq(tbId) {
  const { rows: [m] } = await query(`SELECT COALESCE(MAX(seq), 0) AS m FROM tb_aje WHERE tb_id = $1`, [tbId])
  const seq = Number(m.m) + 1
  return { seq, no: 'AJE-' + String(seq).padStart(3, '0') }
}

async function writeLines(ajeId, lines) {
  let n = 0
  for (const l of lines) {
    await query(
      `INSERT INTO tb_aje_lines (aje_id, line_no, side, tb_row_id, ledger_name, ledger_code, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [ajeId, ++n, l.side, l.tb_row_id, l.ledger_name, l.ledger_code, l.amount])
  }
}

// T-141: support for an entry is an Evidence Vault file linked to it (place kind 'fs-adjustment'). A path on the user's
// disk is no longer taken from the screen: a new entry has none, and a draft keeps the one it had (shown as "Earlier
// reference", never opened).
const header = (p) => ({
  date: isIso(p.date) ? p.date : null,
  narration: clean(p.narration, 500),
  reason: REASONS.includes(p.reason) ? p.reason : null,
  attName: null,
  attPath: null,
})

async function draftOf(id, tbId) {
  const { rows: [cur] } = await query(`SELECT tb_id, status, attachment_name, attachment_path FROM tb_aje WHERE id = $1`, [id])
  if (!cur || cur.tb_id !== Number(tbId)) throw new Error('Entry not found.')
  if (cur.status !== 'draft') throw new Error('A posted entry is never edited.')
  return cur
}

/** The stored earlier reference of a draft, kept as it is (T-141). */
const keepEarlier = (h, cur) => Object.assign(h, { attName: cur.attachment_name ?? null, attPath: cur.attachment_path ?? null })

export function registerAjeHandlers() {
  ipcMain.handle('aje:list', async (_, tbId) => {
    const { rows } = await query(`SELECT id FROM tb_aje WHERE tb_id = $1 ORDER BY seq`, [tbId])
    const out = []
    for (const r of rows) out.push(await entryWithLines(r.id))
    return out
  })

  ipcMain.handle('aje:saveDraft', async (_, p = {}) => runInTransaction(async () => {
    const tb = await tbContext(p.tb_id)
    const lines = await checkLines(p.tb_id, (Array.isArray(p.lines) ? p.lines : []).filter(l => l?.tb_row_id), { allowBlankAmount: true })
    const h = header(p)
    if (h.date && !inPeriod(h.date, tb)) throw new Error('The date must fall inside the period of this Financial Year.')
    let id = p.id
    if (id) {
      keepEarlier(h, await draftOf(id, p.tb_id))
      await query(`UPDATE tb_aje SET aje_date=$2, narration=$3, reason=$4, attachment_name=$5, attachment_path=$6 WHERE id=$1`,
        [id, h.date, h.narration, h.reason, h.attName, h.attPath])
      await query(`DELETE FROM tb_aje_lines WHERE aje_id = $1`, [id])
    } else {
      const { seq, no } = await nextSeq(p.tb_id)
      const r = await query(
        `INSERT INTO tb_aje (tb_id, seq, aje_no, aje_date, narration, reason, status, attachment_name, attachment_path, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,'draft',$7,$8,$9) RETURNING id`,
        [p.tb_id, seq, no, h.date, h.narration, h.reason, h.attName, h.attPath, currentUserId()])
      id = r.rows[0].id
    }
    await writeLines(id, lines)
    return entryWithLines(id)
  }))

  ipcMain.handle('aje:post', async (_, p = {}) => runInTransaction(async () => {
    const tb = await tbContext(p.tb_id)
    const lines = await checkLines(p.tb_id, p.lines)
    checkPost(p, lines, tb)
    await mapAtPosting(p.tb_id, lines)
    const h = header(p)
    let id = p.id
    if (id) {
      keepEarlier(h, await draftOf(id, p.tb_id))
      await query(
        `UPDATE tb_aje SET aje_date=$2, narration=$3, reason=$4, attachment_name=$5, attachment_path=$6,
                status='posted', passed_by=$7, passed_at=${NOW} WHERE id=$1`,
        [id, h.date, h.narration, h.reason, h.attName, h.attPath, currentUserId()])
      await query(`DELETE FROM tb_aje_lines WHERE aje_id = $1`, [id])
    } else {
      const { seq, no } = await nextSeq(p.tb_id)
      const r = await query(
        `INSERT INTO tb_aje (tb_id, seq, aje_no, aje_date, narration, reason, status, attachment_name, attachment_path, created_by, passed_by, passed_at)
         VALUES ($1,$2,$3,$4,$5,$6,'posted',$7,$8,$9,$9,${NOW}) RETURNING id`,
        [p.tb_id, seq, no, h.date, h.narration, h.reason, h.attName, h.attPath, currentUserId()])
      id = r.rows[0].id
    }
    await writeLines(id, lines)
    await applyLines(lines)
    return entryWithLines(id)
  }))

  ipcMain.handle('aje:reverse', async (_, id, opts = {}) => runInTransaction(async () => {
    const { rows: [orig] } = await query(`SELECT * FROM tb_aje WHERE id = $1`, [id])
    if (!orig) throw new Error('Entry not found.')
    const tb = await tbContext(orig.tb_id)
    if (orig.status !== 'posted' || orig.reversal_aje_id || orig.reverses_aje_id) {
      throw new Error('Only a posted entry that has not been reversed can be reversed.')
    }
    const date = (opts && opts.date) || orig.aje_date
    if (!inPeriod(date, tb)) throw new Error('The date must fall inside the period of this Financial Year.')
    const { rows: lines } = await query(
      `SELECT side, tb_row_id, ledger_name, ledger_code, amount FROM tb_aje_lines WHERE aje_id = $1 ORDER BY line_no`, [id])
    const { seq, no } = await nextSeq(orig.tb_id)
    const r = await query(
      `INSERT INTO tb_aje (tb_id, seq, aje_no, aje_date, narration, reason, status, reverses_aje_id, created_by, passed_by, passed_at)
       VALUES ($1,$2,$3,$4,$5,'Reversal','posted',$6,$7,$7,${NOW}) RETURNING id`,
      [orig.tb_id, seq, no, date, `Reversal of ${orig.aje_no}`, id, currentUserId()])
    const newId = r.rows[0].id
    await writeLines(newId, lines.map(l => ({ ...l, side: l.side === 'dr' ? 'cr' : 'dr' })))
    await query(`UPDATE tb_aje SET status='reversed', reversal_aje_id=$2, reversed_by=$3, reversed_at=${NOW} WHERE id=$1`, [id, newId, currentUserId()])
    await applyLines(lines, true)
    return { original: await entryWithLines(id), reversal: await entryWithLines(newId) }
  }))

  // "Import and keep AJEs": copy the posted entries of the earlier version of the year (and branch) to the new version, keeping
  // numbers, reasons, dates, who passed / reversed them and the reversal links, then re-apply them to the new version's ledgers in
  // the same transaction (adjustment log rows as for a normal posting). Drafts are not carried. An entry whose ledger is not in
  // the new import is not carried - nor is the entry it is linked to - and is reported, never dropped silently.
  ipcMain.handle('aje:carry', async (_, fromTbId, toTbId) => runInTransaction(async () => {
    await tbContext(toTbId)
    const { rows: [pair] } = await query(
      `SELECT a.entity_period_id AS pa, b.entity_period_id AS pb, COALESCE(a.branch_name,'') AS ba, COALESCE(b.branch_name,'') AS bb, a.entity_id AS ea, b.entity_id AS eb
         FROM trial_balances a, trial_balances b WHERE a.id = $1 AND b.id = $2`, [fromTbId, toTbId])
    if (!pair || pair.ea !== pair.eb || pair.pa !== pair.pb || pair.ba !== pair.bb) throw new Error('AJEs can only be carried to another version of the same year and branch.')
    const { rows: [has] } = await query(`SELECT 1 AS x FROM tb_aje WHERE tb_id = $1 LIMIT 1`, [toTbId])
    if (has) throw new Error('The new version already has adjustment entries.')
    const { rows: olds } = await query(`SELECT * FROM tb_aje WHERE tb_id = $1 AND status <> 'draft' ORDER BY seq`, [fromTbId])
    const { rows: newRows } = await query(`SELECT id, name, ledger_code, upload_nature FROM tb_rows WHERE tb_id = $1`, [toTbId])
    const byCode = new Map(), byName = new Map()
    for (const r of newRows) {
      if (STOCK_TAB_NATURES.includes(r.upload_nature)) continue
      if (r.ledger_code && !byCode.has(r.ledger_code.trim().toLowerCase())) byCode.set(r.ledger_code.trim().toLowerCase(), r)
      if (!byName.has(r.name.trim().toLowerCase())) byName.set(r.name.trim().toLowerCase(), r)
    }
    const entries = []
    for (const o of olds) {
      const { rows: ls } = await query(`SELECT side, ledger_name, ledger_code, amount FROM tb_aje_lines WHERE aje_id = $1 ORDER BY line_no`, [o.id])
      const lines = [], missing = []
      for (const l of ls) {
        const t = (l.ledger_code && byCode.get(l.ledger_code.trim().toLowerCase())) || byName.get(String(l.ledger_name || '').trim().toLowerCase())
        if (t) lines.push({ side: l.side, tb_row_id: t.id, ledger_name: t.name, ledger_code: t.ledger_code, amount: Number(l.amount) })
        else missing.push(l.ledger_name)
      }
      entries.push({ o, lines, missing, skip: missing.length > 0 ? 'ledger not in the new import' : null })
    }
    // a reversal and the entry it cancels are carried together or not at all
    for (let changed = true; changed;) {
      changed = false
      for (const e of entries) {
        const link = e.o.reverses_aje_id || e.o.reversal_aje_id
        const partner = link && entries.find(x => x.o.id === link)
        if (partner && partner.skip && !e.skip) { e.skip = `linked to ${partner.o.aje_no}, which is not carried`; changed = true }
        if (link && !partner && !e.skip) { e.skip = 'linked entry is not carried'; changed = true }
      }
    }
    const carried = entries.filter(e => !e.skip)
    const allLines = carried.flatMap(e => e.lines)
    for (const l of allLines) {
      const { rows: [m] } = await query(`SELECT 1 AS x FROM mapped_tb WHERE tb_row_id = $1 AND tb_id = $2`, [l.tb_row_id, toTbId])
      l.unmapped = !m
    }
    await mapAtPosting(toTbId, allLines)
    const idMap = new Map()
    for (const e of carried) {
      const o = e.o
      const r = await query(
        `INSERT INTO tb_aje (tb_id, seq, aje_no, aje_date, narration, reason, status, attachment_name, attachment_path, created_by, created_at, passed_by, passed_at, reversed_by, reversed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        // Fix round 7 (M-4): the earlier reference travels by its name only (what "Earlier reference" shows), never a disk path.
        [toTbId, o.seq, o.aje_no, o.aje_date, o.narration, o.reason, o.status, o.attachment_name, null, o.created_by, o.created_at, o.passed_by, o.passed_at, o.reversed_by, o.reversed_at])
      idMap.set(o.id, r.rows[0].id)
      await writeLines(r.rows[0].id, e.lines)
      // T-141: the carried entry keeps its Evidence Vault files (same connection, inside this transaction).
      carryFsAdjustmentLinks(getDB(), o.id, r.rows[0].id)
    }
    for (const e of carried) {
      const o = e.o
      if (o.reverses_aje_id || o.reversal_aje_id) {
        await query(`UPDATE tb_aje SET reverses_aje_id = $2, reversal_aje_id = $3 WHERE id = $1`,
          [idMap.get(o.id), o.reverses_aje_id ? idMap.get(o.reverses_aje_id) : null, o.reversal_aje_id ? idMap.get(o.reversal_aje_id) : null])
      }
    }
    await applyLines(allLines)
    return {
      copied: carried.length,
      skipped: entries.filter(e => e.skip).map(e => ({ no: e.o.aje_no, reason: e.skip, ledgers: e.missing })),
    }
  }))

  ipcMain.handle('aje:delete', async (_, id) => runInTransaction(async () => {
    const { rows: [e] } = await query(`SELECT tb_id, status FROM tb_aje WHERE id = $1`, [id])
    if (!e) throw new Error('Entry not found.')
    await tbContext(e.tb_id)
    if (e.status !== 'draft') throw new Error('Only a Draft can be deleted. A posted entry is reversed, never deleted.')
    await query(`DELETE FROM tb_aje WHERE id = $1`, [id])
    return null
  }))
}
