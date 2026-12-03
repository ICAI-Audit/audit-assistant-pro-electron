import { ipcMain } from '../ipc-registry.js'
import { userDataPath } from '../paths.js'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { query, runInTransaction } from '../db/client.js'
import { currentUserId } from '../request-context.js'
import tallyGuard from '../../tally-guard.cjs'
import { parseTBExcel, generateTBTemplate } from '../services/excel.js'
import { BOOKS_STOCK_LEDGERS_SQL, OPENING_STOCK_LEDGERS_SQL } from '../shared/stockLedgers.js'
import { checkTallyRunning, getTallyCompanies, listTallyCompanies, getTallyTrialBalance, getTallyLedgerMasters, parseTallyTBXml, parseTallyMasterXml, tcpPing, getTallyDataViaOdbc, getTallyStockTotals, resolveStockFigures, getTallyCompanyBooks, getTallyLedgerBalancesAsOf, periodiseTallyRows, dayBefore, isProfitAndLossLedger } from '../services/tally-odbc.js'

// T-070: the period an import reads from Tally. Both dates are required (the
// import screen asks for them); YYYY-MM-DD, From not after To.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const showDate = (iso) => iso ? iso.split('-').reverse().join('-') : ''
export function checkImportPeriod(period) {
  const from = period?.from, to = period?.to
  if (!from || !to) throw new Error('Enter both the From date and the To date of the period to import from Tally.')
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) throw new Error('The From and To dates must be real dates.')
  if (from > to) throw new Error(`The From date (${showDate(from)}) is after the To date (${showDate(to)}).`)
  return { from, to }
}

// A locked entity_period (Auditee ↔ FY) also blocks new TB uploads against
// it — locking fully freezes the period, not just existing categorisation.
async function assertEntityPeriodUnlocked(entityPeriodId) {
  if (!entityPeriodId) return
  const { rows: [row] } = await query(`SELECT locked FROM entity_periods WHERE id=$1`, [entityPeriodId])
  if (row?.locked) throw new Error('This Financial Period is locked. Unlock it from the Master tab to upload a new Trial Balance.')
}

// ── T-071: at most three versions of a Trial Balance per year and branch ────
// Each upload for the same financial year (and branch, for a client with
// branches) is a new version, _v1 to _v3. A fourth is refused until one of the
// three is deleted; the freed number is then reused (lowest first).
export const TB_VERSION_LIMIT = 3

// T-087 Branch Master. A branch is one name per Auditee, whatever its case or spacing ("Delhi", " delhi ").
export const cleanBranchName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim()
// Each branch with the Trial Balances that use it (tb_count) and how many of them sit in a locked or
// finalised year (locked_count) - the Branch Master screen allows rename / delete from these.
const SAME_BRANCH = `LOWER(TRIM(COALESCE(t.branch_name, ''))) = LOWER(b.name)`
export async function listBranchMaster(entityId) {
  const { rows } = await query(`SELECT b.id, b.name,
      (SELECT COUNT(*) FROM trial_balances t WHERE t.entity_id = b.entity_id AND ${SAME_BRANCH}) AS tb_count,
      (SELECT COUNT(*) FROM trial_balances t JOIN entity_periods ep ON ep.id = t.entity_period_id
         WHERE t.entity_id = b.entity_id AND ${SAME_BRANCH} AND (COALESCE(ep.locked, 0) <> 0 OR COALESCE(ep.is_final, 0) <> 0)) AS locked_count
    FROM fsg_branches b WHERE b.entity_id = $1 ORDER BY b.name COLLATE NOCASE`, [entityId])
  return rows.map(r => ({ ...r, tb_count: Number(r.tb_count) || 0, locked_count: Number(r.locked_count) || 0 }))
}
async function branchOf(entityId, id) {
  const hit = (await listBranchMaster(entityId)).find(b => Number(b.id) === Number(id))
  if (!hit) throw new Error('That branch is not on this Auditee\'s Branch Master.')
  return hit
}
// T-087: rename a branch - its Trial Balances take the new name, so their versions stay together.
export async function renameBranch(entityId, id, newName) {
  const name = cleanBranchName(newName)
  if (!name) throw new Error('Enter the new branch name.')
  const branch = await branchOf(entityId, id)
  if (branch.name === name) return { name }
  const clash = (await listBranchMaster(entityId)).find(b => Number(b.id) !== Number(id) && b.name.toLowerCase() === name.toLowerCase())
  if (clash) throw new Error(`A branch named "${clash.name}" already exists. Choose another name.`)
  if (branch.locked_count) throw new Error(`"${branch.name}" has ${branch.locked_count} Trial Balance${branch.locked_count > 1 ? 's' : ''} in a locked or finalised year, so it cannot be renamed. Unlock the year on the Master tab first.`)
  return runInTransaction(async () => {
    await query(`UPDATE trial_balances SET branch_name = $1 WHERE entity_id = $2 AND LOWER(TRIM(COALESCE(branch_name, ''))) = LOWER($3)`, [name, entityId, branch.name])
    await query(`UPDATE fsg_branches SET name = $1 WHERE id = $2 AND entity_id = $3`, [name, id, entityId])
    return { name }
  })
}
// Only a branch no Trial Balance uses can be deleted (its Trial Balances are deleted on TB > Upload TB first).
export async function deleteBranch(entityId, id) {
  const branch = await branchOf(entityId, id)
  if (branch.tb_count) throw new Error(`"${branch.name}" is used by ${branch.tb_count} Trial Balance${branch.tb_count > 1 ? 's' : ''}, so it cannot be deleted. Delete those Trial Balances on TB > Upload TB first, or rename the branch instead.`)
  await query(`DELETE FROM fsg_branches WHERE id = $1 AND entity_id = $2`, [id, entityId])
  return { ok: true }
}
// The master's spelling of this branch, adding it when new - used by every upload, so the version count
// (same year and branch) finds the earlier Trial Balances of the branch.
export async function canonicalBranch(entityId, name) {
  const clean = cleanBranchName(name)
  if (!clean || entityId == null) return clean
  const { rows: [hit] } = await query(`SELECT name FROM fsg_branches WHERE entity_id = $1 AND name = $2 COLLATE NOCASE`, [entityId, clean])
  if (hit) return hit.name
  await query(`INSERT OR IGNORE INTO fsg_branches (entity_id, name) VALUES ($1, $2)`, [entityId, clean])
  return clean
}

export async function tbVersionStatus(entityPeriodId, branchName = '') {
  if (!entityPeriodId) return { versions: [], next: 1, full: false, limit: TB_VERSION_LIMIT, yearLabel: '', locked: false }
  const branch = branchName || ''
  const { rows: versions } = await query(
    `SELECT id, tb_version, filename, period, row_count, branch_name
       FROM trial_balances WHERE entity_period_id = $1 AND COALESCE(branch_name, '') = $2
      ORDER BY tb_version, id`,
    [entityPeriodId, branch]
  )
  const { rows: [ep] } = await query(
    `SELECT ep.locked, fp.year_label FROM entity_periods ep
       LEFT JOIN financial_periods fp ON fp.id = ep.financial_period_id WHERE ep.id = $1`, [entityPeriodId])
  const used = new Set(versions.map(v => Number(v.tb_version)).filter(Boolean))
  let next = null
  for (let v = 1; v <= TB_VERSION_LIMIT; v++) if (!used.has(v)) { next = v; break }
  const full = versions.length >= TB_VERSION_LIMIT || next === null
  return { versions, next: full ? null : next, full, limit: TB_VERSION_LIMIT, yearLabel: ep?.year_label || '', locked: !!ep?.locked }
}

export function tbVersionLimitMessage({ versions = [], yearLabel = '' }, branchName = '') {
  const where = `${yearLabel || 'This financial year'}${branchName ? ` (branch ${branchName})` : ''}`
  const list = versions.map(v => v.tb_version
    ? `_v${v.tb_version}${v.filename ? ` (${v.filename})` : ''}`
    : (v.filename || `Trial Balance #${v.id}`)).join(', ')
  return `${where} already has ${TB_VERSION_LIMIT} Trial Balances: ${list}. ` +
    `Only ${TB_VERSION_LIMIT} versions are kept for a financial year. ` +
    'To upload another: on TB > Upload TB, select the version you no longer need, click "Delete TB", then upload again.'
}

// The version the next upload takes, or a refusal. Runs inside the upload's
// transaction, so two uploads cannot take the same number.
async function claimTbVersion(entityPeriodId, branchName) {
  if (!entityPeriodId) return null
  const status = await tbVersionStatus(entityPeriodId, branchName)
  if (status.full) throw new Error(tbVersionLimitMessage(status, branchName))
  return status.next
}

export function registerTBHandlers() {
  // ── List all entities ──────────────────────────────────────────────────────
  ipcMain.handle('entity:getAll', async () => {
    const { rows } = await query(`SELECT * FROM entities ORDER BY name`)
    return rows
  })

  ipcMain.handle('entity:save', async (_, e) => {
    // D5 (3 December 2026): whether an Auditee has branches follows its branch list (triggers in 10_fsg_tables.sql). A caller that
    // does not send the flag leaves it as it is.
    const hasBranches = e.has_branches === undefined ? null : (e.has_branches ? 1 : 0)
    const businessType = e.business_type || null
    const address = e.address || null
    const cin = e.cin || null
    // PAN is optional; when given it must be five letters, four digits, one letter
    const pan = String(e.pan == null ? '' : e.pan).toUpperCase().replace(/\s+/g, '') || null
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) throw new Error('PAN must be 10 characters: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).')
    if (e.id) {
      const { rows } = await query(
        `UPDATE entities SET name=$1, constitution=$2, constitution_display=$3, has_branches=COALESCE($4, has_branches), business_type=$5, address=$6, cin=$7, pan=$8, updated_at=now()
         WHERE id=$9 RETURNING *`,
        [e.name, e.constitution, e.constitution_display, hasBranches, businessType, address, cin, pan, e.id]
      )
      return rows[0]
    } else {
      const { rows } = await query(
        `INSERT INTO entities (name, constitution, constitution_display, has_branches, business_type, address, cin, pan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [e.name, e.constitution, e.constitution_display, hasBranches ?? 0, businessType, address, cin, pan]
      )
      return rows[0]
    }
  })

  ipcMain.handle('entity:delete', async (_, entityId) => {
    await query(`DELETE FROM entities WHERE id = $1`, [entityId])
    return { ok: true }
  })

  // ── List distinct branches for an entity ──────────────────────────────────
  // (each Trial Balance of a branch entity; tb_version lets the screens show the branch once with its versions)
  ipcMain.handle('tb:getBranches', async (_, entityId) => {
    const { rows } = await query(
      `SELECT id, branch_name, period, filename, row_count, entity_period_id, tb_version FROM trial_balances
       WHERE entity_id=$1 ORDER BY branch_name, id`,
      [entityId]
    )
    return rows
  })

  // ── T-087 Branch Master ─────────────────────────────────────────────────────
  ipcMain.handle('tb:listBranchMaster', async (_, entityId) => listBranchMaster(entityId))
  ipcMain.handle('tb:renameBranch', async (_, { entityId, id, name } = {}) => ({ ...(await renameBranch(entityId, id, name)), branches: await listBranchMaster(entityId) }))
  ipcMain.handle('tb:deleteBranch', async (_, { entityId, id } = {}) => { await deleteBranch(entityId, id); return { branches: await listBranchMaster(entityId) } })
  ipcMain.handle('tb:addBranch', async (_, { entityId, name } = {}) => {
    const clean = cleanBranchName(name)
    if (!clean) throw new Error('Enter the branch name.')
    return { name: await canonicalBranch(entityId, clean), branches: await listBranchMaster(entityId) }
  })

  // ── Trial Balance upload ───────────────────────────────────────────────────
  ipcMain.handle('tb:upload', async (_, { entityId, filePath, period, branchName, entityPeriodId }) => {
    await assertEntityPeriodUnlocked(entityPeriodId)
    const buffer = readFileSync(filePath)
    const tbRows = parseTBExcel(buffer)

    if (!tbRows.length) throw new Error('No data rows found in the Excel file.')

    // SQLite port: the header + row inserts run as one transaction (file was
    // read and parsed above; only query() is awaited inside).
    return runInTransaction(async () => {
    branchName = await canonicalBranch(entityId, branchName)
    const tbVersion = await claimTbVersion(entityPeriodId, branchName)
    const { rows: [tb] } = await query(
      `INSERT INTO trial_balances (entity_id, period, filename, row_count, branch_name, entity_period_id, tb_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [entityId, period || '', filePath.split(/[\\/]/).pop(), tbRows.length, branchName || '', entityPeriodId || null, tbVersion]
    )

    // Batch insert TB rows (chunked for performance)
    const CHUNK = 200
    for (let i = 0; i < tbRows.length; i += CHUNK) {
      const chunk = tbRows.slice(i, i + CHUNK)
      const values = []
      const params = []
      chunk.forEach((r, idx) => {
        // T-037: also keeps Group.$Parent.8 (ninth group level) and the TrialBalance (ALIE) column.
        const base = idx * 23
        values.push(`(${Array.from({ length: 23 }, (_, k) => `$${base + k + 1}`).join(',')})`)
        params.push(
          tb.id, r.period, r.branch, r.ledger_code, r.name,
          r.opening_balance, r.debit, r.credit, r.closing_balance,
          r.is_revenue, r.is_deemed_positive, r.trail_balance, r.parent,
          r.group_parent, r.group_parent_1, r.group_parent_2, r.group_parent_3,
          r.group_parent_4, r.group_parent_5, r.group_parent_6, r.group_parent_7,
          r.group_parent_8 ?? null, r.trial_balance_type ?? null
        )
      })
      await query(
        `INSERT INTO tb_rows (tb_id,period,branch,ledger_code,name,opening_balance,debit,credit,closing_balance,is_revenue,is_deemed_positive,trail_balance,parent,group_parent,group_parent_1,group_parent_2,group_parent_3,group_parent_4,group_parent_5,group_parent_6,group_parent_7,group_parent_8,trial_balance_type)
         VALUES ${values.join(',')}`,
        params
      )
    }

    return { tb, rowCount: tbRows.length }
    })
  })

  // ── Trial Balance upload (Tally dual-file format) ─────────────────────────
  // Accepts pre-parsed rows from the renderer (parseTallyTB + master join).
  // The renderer has already applied the system's sign convention via
  // buildTBRowsFromTally(), so this is just a DB persistence step.
  //
  // Opening-Stock handling (Tally only): when a ledger's name contains
  // "Opening Stock", we tag it with upload_nature='Opening Stock (Tally)'
  // so it gets:
  //   • auto-mapped to Expenses → Opening Stock (PL) → Opening Stock
  //     (so the value flows into PL "Changes in Stock in Trade")
  //   • excluded from the manual Opening Stock prompt later — total is
  //     already taken from the TB ledger value, only classification remains

  // ── ONE definition of "this row is the TB's Opening Stock" ────────────────
  // These predicates used to disagree with each other, and the disagreement
  // silently double-counted Opening Stock:
  //   * isOpeningStock() below tags ANY row containing "opening stock" (loose)
  //     as upload_nature='Opening Stock (Tally)', and auto-maps it into
  //     Opening Stock (PL).
  //   * the reconciliation guard and the Stock form's total matched only the
  //     EXACT name "Opening Stock" (strict).
  // So a client ledger called e.g. "Opening Stock A/c" was treated as opening
  // stock by the mapping engine, but was invisible to the guard — which then
  // inserted a second, reconciling 'Opening Stock (Manual)' row on top of it.
  // Both then flowed into Opening Stock (PL). Matching on the app's OWN tag as
  // well as the loose name keeps every site agreeing about the same rows.
  const OPENING_STOCK_RX = /opening\s*stock/i
  const PL_LEDGER_NATURE = 'Profit & Loss A/c (Tally)'
  const isOpeningStockLedgerRow = (r) =>
    r?.upload_nature === 'Opening Stock (Tally)' ||
    r?.upload_nature === 'Opening Stock (Manual)' ||
    OPENING_STOCK_RX.test((r?.name || '').trim())

  ipcMain.handle('tb:uploadTally', async (_, { entityId, period, fileName, tbRows, branchName, entityPeriodId, closingStockTotal, openingStockTotal, tallyCompany, plClosedToCapital }) => {
    await assertEntityPeriodUnlocked(entityPeriodId)
    if (!Array.isArray(tbRows) || !tbRows.length) {
      throw new Error('No data rows received from Tally TB parse.')
    }

    // Same regex the shared predicate above uses — one source of truth.
    const isOpeningStock = (name) => OPENING_STOCK_RX.test(name || '')

    // SQLite port: all inserts below run as one transaction (only query() is
    // awaited inside).
    return runInTransaction(async () => {
    branchName = await canonicalBranch(entityId, branchName)
    const tbVersion = await claimTbVersion(entityPeriodId, branchName)
    const { rows: [tb] } = await query(
      `INSERT INTO trial_balances (entity_id, period, filename, row_count, branch_name, entity_period_id, tally_closing_stock_total, tally_opening_stock_total, tally_company, pl_closed_to_capital, tb_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [entityId, period || '', fileName || 'Tally_TB.xlsx', tbRows.length, branchName || '', entityPeriodId || null, closingStockTotal || null, openingStockTotal || null, tallyCompany || null, plClosedToCapital ? 1 : 0, tbVersion]
    )

    // Insert tb_rows and remember which row IDs are Opening Stock so we can
    // auto-map them in a second pass.
    const openingStockRowIds = []
    // T-098: Tally's "Profit & Loss A/c" now arrives with its opening balance (profit brought forward) and the
    // period's own entries (tally-odbc.js). It is a Cr-natured balance-sheet ledger, never revenue; the mapping
    // engine's existing rule sends it to Reserves and surplus > Opening Profit & Loss.
    const isPLLedger = (name) => !plClosedToCapital && isProfitAndLossLedger(name)
    const CHUNK = 200
    for (let i = 0; i < tbRows.length; i += CHUNK) {
      const chunk = tbRows.slice(i, i + CHUNK)
      // Insert one-by-one to capture IDs for opening stock rows. The chunk is
      // small enough that round-trip cost is fine.
      for (const r0 of chunk) {
        const plRow = isPLLedger(r0.name)
        const r = plRow ? { ...r0, is_revenue: false, is_deemed_positive: false } : r0
        const uploadNature = plRow ? PL_LEDGER_NATURE : isOpeningStock(r.name) ? 'Opening Stock (Tally)' : null
        const { rows: [inserted] } = await query(
          `INSERT INTO tb_rows
            (tb_id,period,branch,ledger_code,name,opening_balance,debit,credit,closing_balance,
             is_revenue,is_deemed_positive,trail_balance,parent,group_parent,group_parent_1,
             group_parent_2,group_parent_3,group_parent_4,group_parent_5,group_parent_6,group_parent_7,
             group_parent_8,trial_balance_type,upload_nature)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
           RETURNING id, name`,
          [
            tb.id, r.period || '', r.branch || '', r.ledger_code || '', r.name,
            r.opening_balance || 0, r.debit || 0, r.credit || 0, r.closing_balance || 0,
            r.is_revenue, r.is_deemed_positive, r.trail_balance || 0, r.parent || '',
            r.group_parent || '', r.group_parent_1 || '', r.group_parent_2 || '',
            r.group_parent_3 || '', r.group_parent_4 || '', r.group_parent_5 || '',
            r.group_parent_6 || '', r.group_parent_7 || '',
            r.group_parent_8 || '', r.trial_balance_type || null,
            uploadNature,
          ]
        )
        if (uploadNature === 'Opening Stock (Tally)') openingStockRowIds.push(inserted.id)
      }
    }

    // Auto-map Opening Stock rows so they flow into PL > Changes in Stock in Trade.
    if (openingStockRowIds.length > 0) {
      const { rows: [defaultRs] } = await query(
        `SELECT id FROM mapping_rule_sets WHERE is_default=TRUE LIMIT 1`
      )
      const rsId = defaultRs?.id
      if (rsId) {
        const m1 = 'Opening Stock (PL)'
        const m2 = 'Opening Stock'
        const m3 = 'Opening Stock'
        const { rows: [lfRow] } = await query(
          `SELECT id FROM level_format
             WHERE rule_set_id = $1 AND level1 = $2 AND level2 = $3 AND level3 = $4 LIMIT 1`,
          [rsId, m1, m2, m3]
        )
        const lfId = lfRow?.id || null
        for (const tbRowId of openingStockRowIds) {
          await query(
            `INSERT INTO mapped_tb
               (tb_id, tb_row_id, rule_set_id, alie,
                mapping1_resultant, mapping2_resultant, mapping3_resultant,
                level_format_id, status, confidence, mapped_at, override_note)
             VALUES ($1, $2, $3, 'Expenses', $4, $5, $6, $7,
                     'user_approved', 'high', NOW(),
                     'Auto-routed from Tally Opening Stock ledger')
             ON CONFLICT (tb_id, tb_row_id) DO NOTHING`,
            [tb.id, tbRowId, rsId, m1, m2, m3, lfId]
          )
        }
      }
    }

    return { tb, rowCount: tbRows.length, openingStockRows: openingStockRowIds.length }
    })
  })

  // ── List TBs for an entity ─────────────────────────────────────────────────
  ipcMain.handle('tb:list', async (_, entityId) => {
    const { rows } = await query(
      `SELECT * FROM trial_balances WHERE entity_id=$1 ORDER BY uploaded_at DESC`,
      [entityId]
    )
    return rows
  })

  // ── List TBs for a specific Auditee↔FY (entity_period) ────────────────────
  // Drives the Financial Year badge: exactly one match auto-loads as
  // activeTB, zero prompts to upload, more than one prompts the user to
  // pick — see App.jsx's resolveTBForPeriod.
  ipcMain.handle('tb:listByEntityPeriod', async (_, entityPeriodId) => {
    if (!entityPeriodId) return []
    const { rows } = await query(
      `SELECT * FROM trial_balances WHERE entity_period_id=$1 ORDER BY uploaded_at DESC`,
      [entityPeriodId]
    )
    return rows
  })

  // ── T-071: which versions a year (and branch) already holds ───────────────
  // Read before an upload so the screen can explain a refusal before any file
  // is read; the upload itself enforces the same rule (claimTbVersion).
  ipcMain.handle('tb:versionStatus', async (_, { entityPeriodId, branchName } = {}) => {
    const status = await tbVersionStatus(entityPeriodId, branchName || '')
    return { ...status, message: status.full ? tbVersionLimitMessage(status, branchName || '') : '' }
  })

  // ── Get rows for a TB ──────────────────────────────────────────────────────
  // The Trial Balance as it was uploaded: closing_balance here is the IMPORTED
  // figure. Adjustments typed on the Mapped TB (adj_debit / adj_credit) revise the
  // closing balance everywhere else; the revised figure rides along beside it.
  ipcMain.handle('tb:rows', async (_, tbId) => {
    const { rows } = await query(
      `SELECT * FROM tb_rows WHERE tb_id=$1 ORDER BY id`,
      [tbId]
    )
    return rows.map(r => ({
      ...r,
      closing_balance: r.imported_closing_balance ?? r.closing_balance,
      revised_closing_balance: r.closing_balance,
    }))
  })

  // ── Download blank TB template ─────────────────────────────────────────────
  ipcMain.handle('tb:template', async () => {
    const buffer = generateTBTemplate()
    return Array.from(buffer)  // transfer as array over IPC
  })

  // ── Delete a trial balance (cascades to tb_rows + mapped_tb) ─────────────
  ipcMain.handle('tb:delete', async (_, tbId) => {
    // entity_periods.prev_tb_id has no ON DELETE clause, so any Auditee↔FY
    // that had this TB set as its comparative Previous Year TB would block
    // the delete with a FK violation — clear those references first.
    await query(`UPDATE entity_periods SET prev_tb_id = NULL WHERE prev_tb_id = $1`, [tbId])
    await query(`DELETE FROM trial_balances WHERE id = $1`, [tbId])
    return { ok: true }
  })

  // ── Save Opening/Closing Stock entries ────────────────────────────────────
  ipcMain.handle('tb:saveStock', async (_, { tbId, stockData }) => {
    // Get the TB's entity and rule_set_id for mapping inserts
    const { rows: [tbInfo] } = await query(
      `SELECT tb.id, e.constitution,
              (SELECT id FROM mapping_rule_sets WHERE is_default=TRUE LIMIT 1) as rule_set_id
       FROM trial_balances tb JOIN entities e ON e.id = tb.entity_id WHERE tb.id = $1`,
      [tbId]
    )
    const rsId = tbInfo?.rule_set_id

    // The Other-expenses head each of Stores & Spares / Loose Tools / Others is adjusted in (0.1.93), kept on the stock rows themselves
    // (tb_rows.stock_head - not mapped_tb, which a re-run of mapping rebuilds). `stockData.heads` is { category: head } as the Stock form
    // sends it. A caller that sends none (the Fill Details Excel upload) leaves the heads this Trial Balance already has exactly as they
    // are: they are read here, before the old stock rows go, and written onto the new ones.
    const HEAD_CATEGORIES = new Set(['Stores & Spares', 'Loose Tools', 'Others'])
    const cleanHead = (h) => String(h == null ? '' : h).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    const stockCategoryOf = (name) => {
      const m = /^(?:PY\s+)?(?:Opening Stock|Closing Stock(?:\s*-\s*(?:PL|BS))?)\s*-\s*(.+)$/i.exec(String(name || '').trim())
      return m ? m[1].trim() : ''
    }
    const { rows: keptHeadRows } = await query(
      `SELECT name, stock_head FROM tb_rows
       WHERE tb_id = $1 AND upload_nature IN ('Stock Entry', 'Stock Entry PY') AND stock_head IS NOT NULL AND stock_head <> ''
       ORDER BY id`,
      [tbId]
    )
    const keptHeads = {}
    for (const r of keptHeadRows) {
      const c = stockCategoryOf(r.name)
      if (c && !keptHeads[c]) keptHeads[c] = cleanHead(r.stock_head)
    }
    const givenHeads = {}
    for (const [c, h] of Object.entries((stockData && stockData.heads) || {})) {
      if (HEAD_CATEGORIES.has(c) && cleanHead(h)) givenHeads[c] = cleanHead(h)
    }
    const headFor = (category) => (HEAD_CATEGORIES.has(category) ? (givenHeads[category] || keptHeads[category] || null) : null)

    // Delete existing stock rows (cascade deletes mapped_tb entries).
    // 'Stock Entry PY' rows are the manually-typed Previous Year figures kept
    // on this SAME TB when there's no separate comparative TB to pull PY from
    // — plain disclosure data for the Stock form only, never mapped/routed
    // into the PL or BS (no mapped_tb entry is ever created for them).
    // 'Opening Stock (Manual)' is the single reconciling ledger row (see
    // below) that gets replaced on every save, same as the others.
    await query(
      `DELETE FROM tb_rows WHERE tb_id = $1 AND upload_nature IN ('Stock Entry', 'Stock Entry PY', 'Opening Stock (Manual)')`,
      [tbId]
    )

    // T-098 (owner, 1 December 2026): the stock entries go through the Adjustment columns - Adj Dr / Adj Cr and
    // the Revised closing balance - instead of being written straight into the closing balance, and the opening
    // column carries the opening stock once (it used to carry it twice: on the P&L "Opening Stock" row, which is a
    // current-year expense, and on the Balance Sheet row).
    //
    //   Opening Stock - <type>        (P&L)  opening nil   Adj Dr  opening stock
    //   Closing Stock - PL - <type>   (P&L)  opening nil   Adj Cr  closing stock
    //   Closing Stock - BS - <type>   (BS)   books carry no stock ledger: opening = opening stock (imported the same),
    //                                         Adj Dr closing stock, Adj Cr opening stock
    //                                        books carry one: opening nil, Adj Dr closing stock
    //
    // "Books carry a stock ledger" (shared/stockLedgers.js): Tally's Stock-in-Hand ledger such as "Closing Finished
    // Goods", or a ledger categorised as Inventories. It already holds the opening AND closing stock, so the
    // Balance Sheet rows here only re-state its closing by category: the ledger's closing is moved out to them by
    // an Adjustment on the ledger itself (Adj Cr), and its opening stays where it is - one opening figure, which
    // the Previous Year column of the Inventories note reads from that ledger. The 'Opening Stock (Manual)'
    // reconciling row is no longer added: with no stock ledger the Balance Sheet rows put the opening stock into
    // the opening column themselves.
    const opening = stockData.opening || {}
    const closing = stockData.closing || {}
    const allTypes = new Set([...Object.keys(opening), ...Object.keys(closing)])
    const num = (v) => parseFloat(v) || 0
    const totOpeningStock = Object.values(opening).reduce((sum, v) => sum + num(v), 0)
    const totClosingStock = Object.values(closing).reduce((sum, v) => sum + num(v), 0)

    const { rows: stockLedgers } = await query(BOOKS_STOCK_LEDGERS_SQL, [tbId])
    const booksCarryStock = stockLedgers.some(r => Math.abs(num(r.opening_balance)) >= 0.005 || Math.abs(num(r.imp)) >= 0.005)

    // The books stock ledgers: their closing moved out to the Stock tab's rows when the Stock tab gives a closing
    // figure, back to the imported figure otherwise. Each change goes into the adjustment log like a typed one.
    // T-128: a stock ledger standing at its opening value (the Tally import) is moved out for the opening stock too, and
    // so is the Trial Balance's own "Opening Stock" ledger, which the Opening Stock rows below re-state by category.
    const { rows: openingLedgers } = await query(OPENING_STOCK_LEDGERS_SQL, [tbId])
    for (const r of openingLedgers) {
      // The row VERA's Tally import adds (no Tally group) holds the opening stock in the opening column as well; the
      // Balance Sheet rows carry it there once the Stock tab is saved.
      if (r.upload_nature !== 'Opening Stock (Tally)' || r.parent) continue
      const ob = totOpeningStock > 0 && !booksCarryStock ? 0 : num(r.imp)
      if (num(r.opening_balance) !== ob) await query('UPDATE tb_rows SET opening_balance = $2 WHERE id = $1', [r.id, ob])
    }
    for (const r of [...stockLedgers, ...openingLedgers.map(x => ({ ...x, isOpening: true }))]) {
      const imp = num(r.imp)
      const atOpening = Math.abs(imp - num(r.opening_balance)) < 0.005
      const move = Math.abs(imp) >= 0.005 && (r.isOpening ? totOpeningStock > 0
        : booksCarryStock && (totClosingStock > 0 || (totOpeningStock > 0 && atOpening)))
      const d = move && imp > 0 ? imp : null      // a Cr balance is moved out by a debit
      const c = move && imp < 0 ? -imp : null     // a Dr balance (the usual) by a credit
      if (num(r.adj_debit) === num(d) && num(r.adj_credit) === num(c) && (r.adj_debit == null) === (d == null) && (r.adj_credit == null) === (c == null)) continue
      const after = imp + (c || 0) - (d || 0)
      await query(
        `UPDATE tb_rows SET imported_closing_balance = $2, adj_debit = $3, adj_credit = $4, closing_balance = $5 WHERE id = $1`,
        [r.id, imp, d, c, after]
      )
      await query(
        `INSERT INTO tb_adjustment_log
           (tb_id, tb_row_id, ledger_name, ledger_code, old_adj_debit, old_adj_credit, new_adj_debit, new_adj_credit, closing_before, closing_after, changed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [tbId, r.id, `${r.name} (Stock tab)`, r.ledger_code, r.adj_debit, r.adj_credit, d, c, r.closing_balance, after, currentUserId()]
      )
    }

    // [name, opening, imported closing, adj Dr, adj Cr, is_deemed_positive, alie, m1, m2, m3, category]
    // `category` (the exact Stock-form type — Raw Materials / Work in Progress /
    // Finished Goods / Stock-in-Trade / Stores & Spares / Loose Tools / Others /
    // Uncategorised Stock) is stored as mapped_tb.level5_value so
    // utils/inventorySplit.js can route each category to the right PL/BS
    // treatment (Cost of Materials Consumed / Changes in Inventories / Other
    // Expenses / Inventories note) without relying on manual Categorisation.
    const rows = []
    // Opening Stock — Expense (Debit nature): Adj Dr.
    for (const [type, value] of Object.entries(opening)) {
      const v = num(value)
      if (!v) continue
      rows.push([`Opening Stock - ${type}`, 0, 0, v, null, true,
                 'Expenses', 'Opening Stock (PL)', 'Opening Stock', 'Opening Stock', type])
    }
    // Closing Stock - PL: Income (Credit nature) — Adj Cr, only when there's an actual closing value.
    for (const [type, value] of Object.entries(closing)) {
      const v = num(value)
      if (!v) continue
      rows.push([`Closing Stock - PL - ${type}`, 0, 0, null, v, false,
                 'Income', 'Closing Stock (PL)', 'Closing Stock', 'Closing Stock', type])
    }
    // Closing Stock - BS: Asset (Debit nature) — one row per category with a figure (never when both are zero).
    // With no books stock ledger it carries the category's opening stock too (this year's opening = last year's
    // closing), so the Inventories note's Previous Year column reads straight off this row.
    for (const type of allTypes) {
      const openV  = num(opening[type])
      const closeV = num(closing[type])
      if (booksCarryStock) {
        if (!closeV) continue
        rows.push([`Closing Stock - BS - ${type}`, 0, 0, closeV, null, true,
                   'ASSETS', 'Current assets', 'Inventories', 'Closing Stock (BS)', type])
      } else {
        if (!openV && !closeV) continue
        rows.push([`Closing Stock - BS - ${type}`, -openV, -openV, closeV || null, openV || null, true,
                   'ASSETS', 'Current assets', 'Inventories', 'Closing Stock (BS)', type])
      }
    }

    // Insert tb_rows (closing = imported + Adj Cr - Adj Dr) and the corresponding mapped_tb entries
    for (const [name, ob, imp, adjDr, adjCr, deemed, alie, m1, m2, m3, category] of rows) {
      const cb = imp + (adjCr || 0) - (adjDr || 0)
      const { rows: [tbRow] } = await query(
        `INSERT INTO tb_rows (tb_id, name, opening_balance, imported_closing_balance, adj_debit, adj_credit, closing_balance,
                              upload_nature, is_deemed_positive, stock_head)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Stock Entry', $8, $9) RETURNING id`,
        [tbId, name, ob, imp, adjDr, adjCr, cb, deemed, headFor(category)]
      )

      // Find matching LevelFormat row
      let lfId = null
      if (rsId) {
        const { rows: [lfRow] } = await query(
          `SELECT id FROM level_format
           WHERE rule_set_id = $1 AND level1 = $2 AND level2 = $3 AND level3 = $4 LIMIT 1`,
          [rsId, m1, m2, m3]
        )
        if (lfRow) lfId = lfRow.id
      }

      // Insert mapped_tb entry so it shows in Mapped TB
      if (rsId) {
        await query(
          `INSERT INTO mapped_tb
             (tb_id, tb_row_id, rule_set_id, alie,
              mapping1_resultant, mapping2_resultant, mapping3_resultant,
              level5_value, level_format_id, status, confidence, mapped_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'user_approved', 'high', NOW())
           ON CONFLICT (tb_id, tb_row_id) DO NOTHING`,
          [tbId, tbRow.id, rsId, alie, m1, m2, m3, category, lfId]
        )
      }
    }

    // What is still unexplained in the opening column once the stock entries are in (the Stock form's banner
    // reads the same figure from tb:getOpeningStockCheck).
    const { rows: [lit] } = await query(
      `SELECT COALESCE(SUM(opening_balance), 0) AS total FROM tb_rows
        WHERE tb_id = $1 AND (upload_nature IS NULL OR upload_nature <> 'Stock Entry PY')`,
      [tbId]
    )
    const reconciliation = {
      attempted: !booksCarryStock && totOpeningStock > 0,
      insertedOpeningStock: false,
      booksCarryStock,
      residual: num(lit?.total),
    }

    // Manually-typed Previous Year figures (only used when no separate PY TB
    // is selected) — plain tb_rows, no mapped_tb entry, purely for the Stock
    // form's own PY columns and reconciliation.
    const pyOpening = stockData.pyOpening || {}
    const pyClosing = stockData.pyClosing || {}
    for (const [type, value] of Object.entries(pyOpening)) {
      const v = parseFloat(value)
      if (!v || v === 0) continue
      await query(
        `INSERT INTO tb_rows (tb_id, name, opening_balance, closing_balance, upload_nature, is_deemed_positive, stock_head)
         VALUES ($1, $2, 0, $3, 'Stock Entry PY', true, $4)`,
        [tbId, `PY Opening Stock - ${type}`, v * -1, headFor(type)]
      )
    }
    for (const [type, value] of Object.entries(pyClosing)) {
      const v = parseFloat(value)
      if (!v || v === 0) continue
      await query(
        `INSERT INTO tb_rows (tb_id, name, opening_balance, closing_balance, upload_nature, is_deemed_positive, stock_head)
         VALUES ($1, $2, 0, $3, 'Stock Entry PY', true, $4)`,
        [tbId, `PY Closing Stock - ${type}`, v * -1, headFor(type)]
      )
    }

    // Update row_count
    const { rows: [countRow] } = await query(`SELECT COUNT(*) as cnt FROM tb_rows WHERE tb_id = $1`, [tbId])
    await query(`UPDATE trial_balances SET row_count = $1 WHERE id = $2`, [parseInt(countRow.cnt), tbId])

    return { inserted: rows.length, reconciliation }
  })

  // ── Real Books / Zoho Books Format upload ─────────────────────────────────
  // Accepts pre-parsed rows from the renderer (parseRealBooksTB + master join, or
  // parseZohoTB + buildTBRowsFromZoho). No Opening Stock auto-routing — the
  // mapping engine handles it via hierarchy. Both formats hand over rows already
  // in the system's sign convention (Dr negative / Cr positive); this is only the
  // DB persistence step, one plain INSERT creating a NEW tb_id like every upload.
  const persistPreparedTB = async ({ entityId, period, fileName, tbRows, branchName, entityPeriodId, uploadNature, formatLabel, defaultFileName }) => {
    await assertEntityPeriodUnlocked(entityPeriodId)
    if (!Array.isArray(tbRows) || !tbRows.length) {
      throw new Error(`No data rows received from ${formatLabel} TB parse.`)
    }

    // SQLite port: all inserts below run as one transaction (only query() is
    // awaited inside).
    return runInTransaction(async () => {
    branchName = await canonicalBranch(entityId, branchName)
    const tbVersion = await claimTbVersion(entityPeriodId, branchName)
    const { rows: [tb] } = await query(
      `INSERT INTO trial_balances (entity_id, period, filename, row_count, branch_name, entity_period_id, tb_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [entityId, period || '', fileName || defaultFileName, tbRows.length, branchName || '', entityPeriodId || null, tbVersion]
    )

    const CHUNK = 200
    for (let i = 0; i < tbRows.length; i += CHUNK) {
      const chunk = tbRows.slice(i, i + CHUNK)
      for (const r of chunk) {
        await query(
          `INSERT INTO tb_rows
            (tb_id,period,branch,ledger_code,name,opening_balance,debit,credit,closing_balance,
             is_revenue,is_deemed_positive,trail_balance,parent,group_parent,group_parent_1,
             group_parent_2,group_parent_3,group_parent_4,group_parent_5,group_parent_6,group_parent_7,
             group_parent_8,trial_balance_type,upload_nature)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
          [
            tb.id, r.period || '', r.branch || '', r.ledger_code || '', r.name,
            r.opening_balance || 0, r.debit || 0, r.credit || 0, r.closing_balance || 0,
            r.is_revenue ?? null, r.is_deemed_positive ?? null, r.trail_balance || 0,
            r.parent || '', r.group_parent || '', r.group_parent_1 || '',
            r.group_parent_2 || '', r.group_parent_3 || '', r.group_parent_4 || '',
            r.group_parent_5 || '', r.group_parent_6 || '', r.group_parent_7 || '',
            r.group_parent_8 || '', r.trial_balance_type || null, uploadNature,
          ]
        )
      }
    }

    return { tb, rowCount: tbRows.length }
    })
  }

  ipcMain.handle('tb:uploadRealBooks', (_, args) => persistPreparedTB({
    ...args, uploadNature: 'Real Books Format', formatLabel: 'Real Books', defaultFileName: 'RealBooks_TB.xlsx',
  }))

  ipcMain.handle('tb:uploadZoho', (_, args) => persistPreparedTB({
    ...args, uploadNature: 'Zoho Format', formatLabel: 'Zoho', defaultFileName: 'Zoho_TB.xlsx',
  }))

  ipcMain.handle('tb:uploadBusy', (_, args) => persistPreparedTB({
    ...args, uploadNature: 'Busy Format', formatLabel: 'Busy', defaultFileName: 'Busy_TB.xlsx',
  }))

  // ── Get existing stock rows ───────────────────────────────────────────────
  ipcMain.handle('tb:getStockRows', async (_, tbId) => {
    const { rows } = await query(
      `SELECT id, name, opening_balance, closing_balance, stock_head FROM tb_rows
       WHERE tb_id = $1 AND upload_nature IN ('Stock Entry', 'Stock Entry PY') ORDER BY id`,
      [tbId]
    )
    return rows
  })

  // ── The Other-expenses heads the Stock tab offers for Stores & Spares / Loose Tools / Others ──
  // inTB: the lines of the Other expenses note this Trial Balance already has (Level 2 captions, with the expense each carries; the stock
  // rows themselves are left out). standard: the Other-expenses captions of the mapping the Trial Balance was mapped with, in the Level
  // Format's own order. Two small aggregate queries - never the ledgers themselves.
  ipcMain.handle('tb:getOtherExpenseHeads', async (_, tbId) => {
    // Nothing selected, or the Consolidated view (its "Trial Balance" is not a row of the database): nothing to offer.
    if (!tbId || !Number.isInteger(Number(tbId))) return { inTB: [], standard: [] }
    const { rows: [tbInfo] } = await query(
      `SELECT e.constitution FROM trial_balances tb JOIN entities e ON e.id = tb.entity_id WHERE tb.id = $1`, [tbId])
    const { rows: [mapped] } = await query(
      `SELECT rule_set_id FROM mapped_tb WHERE tb_id = $1 AND rule_set_id IS NOT NULL LIMIT 1`, [tbId])
    let ruleSetId = mapped?.rule_set_id
    if (!ruleSetId) {
      const { rows: [d] } = await query(`SELECT id FROM mapping_rule_sets WHERE is_default = TRUE LIMIT 1`)
      ruleSetId = d?.id
    }
    const { rows: inTB } = await query(
      `SELECT COALESCE(lf.level2, mt.mapping2_resultant) AS name, SUM(tr.closing_balance) AS total
         FROM mapped_tb mt
         JOIN tb_rows tr ON tr.id = mt.tb_row_id
         LEFT JOIN level_format lf ON lf.id = mt.level_format_id
        WHERE mt.tb_id = $1
          AND mt.status IN ('auto_high', 'auto_medium', 'auto_low', 'user_approved', 'user_override')
          AND lower(btrim(COALESCE(lf.level1, mt.mapping1_resultant, ''))) = 'other expenses'
          AND btrim(COALESCE(lf.level2, mt.mapping2_resultant, '')) <> ''
          AND COALESCE(lf.level2, mt.mapping2_resultant) NOT LIKE '%uncategorised%'
          AND COALESCE(lf.level2, mt.mapping2_resultant) NOT LIKE '%uncategorized%'
          AND (tr.upload_nature IS NULL OR tr.upload_nature NOT IN ('Stock Entry', 'Stock Entry PY', 'Opening Stock (Manual)'))
        GROUP BY 1
        ORDER BY MIN(lf.sort_order) NULLS LAST, 1`,
      [tbId]
    )
    let standard = []
    if (ruleSetId && tbInfo && tbInfo.constitution != null) {
      const r = await query(
        `SELECT level2 AS name FROM level_format
          WHERE rule_set_id = $1 AND constitution = $2 AND lower(btrim(level1)) = 'other expenses'
            AND level2 IS NOT NULL AND btrim(level2) <> '' AND level2 NOT LIKE '%uncategorised%' AND level2 NOT LIKE '%uncategorized%'
          GROUP BY level2 ORDER BY MIN(sort_order), level2`,
        [ruleSetId, tbInfo.constitution]
      )
      standard = r.rows.map(x => x.name)
    }
    // Expenses are stored as debits (negative): the figure offered is the expense itself, positive.
    return { inTB: inTB.map(r => ({ name: r.name, total: -(parseFloat(r.total) || 0) })), standard }
  })

  // ── Opening/Closing Stock litmus test ──────────────────────────────────────
  // Per the CA's rule: sum the TB's own Opening Balance column (excluding our
  // own Stock Entry rows). If it nets to ~zero (Dr = Cr), Opening Stock is
  // presumed to already be embedded in the TB as a real ledger — found by
  // matching a ledger literally named "Opening Stock" (same for Closing,
  // though that almost never appears in an uploaded TB). Its value is what
  // the Stock form's "Total as per Trial Balance" reconciliation column
  // should show, auto-computed rather than typed in.
  ipcMain.handle('tb:getOpeningStockCheck', async (_, tbId) => {
    if (!tbId) return null
    const { rows } = await query(
      `SELECT id, name, opening_balance, COALESCE(imported_closing_balance, closing_balance) AS closing_balance, is_deemed_positive, upload_nature FROM tb_rows
       WHERE tb_id = $1 AND (upload_nature IS NULL OR upload_nature NOT IN ('Stock Entry', 'Stock Entry PY'))`,
      [tbId]
    )
    // T-098: the Stock tab's rows are part of the Trial Balance now (posted through Adjustments, the opening stock
    // in the opening column once), so the opening litmus counts them; only the typed Previous Year rows stay out.
    const { rows: [stockOpening] } = await query(
      `SELECT COALESCE(SUM(opening_balance), 0) AS total,
              COUNT(*) FILTER (WHERE name LIKE 'Closing Stock - BS - %' AND ABS(opening_balance) >= 0.005) AS bs_with_opening,
              COALESCE(SUM(ABS(opening_balance)) FILTER (WHERE name LIKE 'Closing Stock - BS - %'), 0) AS bs_opening
         FROM tb_rows WHERE tb_id = $1 AND upload_nature = 'Stock Entry'`,
      [tbId]
    )
    const litmusTotal = rows.reduce((s, r) => s + (parseFloat(r.opening_balance) || 0), 0) + (parseFloat(stockOpening?.total) || 0)
    const displayVal = (r) => {
      const closeBal = parseFloat(r.closing_balance) || 0
      const openBal = parseFloat(r.opening_balance) || 0
      const raw = closeBal !== 0 ? closeBal : openBal
      return r.is_deemed_positive ? -raw : raw
    }
    const matchByName = (rx) => rows.filter(r => rx.test((r.name || '').trim()))
    // Never count a genuine "Opening Stock" ledger AND our own reconciling
    // copy of it — that reads as exactly double the real figure. The
    // reconciling row is a stand-in for a missing ledger, so it only counts
    // when no genuine one exists. saveStockEntries no longer creates that
    // situation, but TBs saved by an earlier build still carry both rows, and
    // they must display correctly without needing to be re-saved first.
    const allOpeningRows = rows.filter(isOpeningStockLedgerRow)
    const genuineOpeningRows = allOpeningRows.filter(r => r.upload_nature !== 'Opening Stock (Manual)')
    const openingRows = genuineOpeningRows.length ? genuineOpeningRows : allOpeningRows
    const closingRows = matchByName(/^closing stock$/i)

    // Was this "Opening Stock" ledger contributed by us (Stock form
    // reconciliation) rather than genuinely present in the source TB?
    // Distinguishes "never entered yet" from "entered, but still doesn't
    // fully reconcile" for the UI's warning banner.
    const { rows: [manualRow] } = await query(
      `SELECT id FROM tb_rows WHERE tb_id = $1 AND upload_nature = 'Opening Stock (Manual)' LIMIT 1`,
      [tbId]
    )

    // Closing Stock essentially never appears as a real TB ledger (Tally
    // computes it internally) — fall back to the aggregate figure pulled
    // straight from Tally's Stock Items at import time (see
    // getTallyStockTotals / tb:uploadTally), when no literal ledger match
    // exists and this TB actually came from a Tally ODBC import.
    const { rows: [tbRow] } = await query(
      `SELECT tally_closing_stock_total, tally_opening_stock_total FROM trial_balances WHERE id = $1`,
      [tbId]
    )
    const tallyClosingStockTotal = tbRow?.tally_closing_stock_total
    const tallyOpeningStockTotal = tbRow?.tally_opening_stock_total
    // A matching ledger counts only when it carries a figure. Tally keeps an "Opening Stock" ledger (Stock-in-Hand
    // group, zero balance) in many companies, while the real value sits in another Stock-in-Hand ledger ("Closing
    // Finished Goods") or the items. That empty ledger used to win over the figure resolved from Tally at import,
    // so "Total as per Trial Balance" read 0.00 for Opening Stock (owner report, 1 December 2026; TB 4).
    const hasFigure = (list) => list.some(r => Math.abs(displayVal(r)) >= 0.005)
    const closingFromLedger = closingRows.length > 0 && (hasFigure(closingRows) || tallyClosingStockTotal == null)
    // Next after the Tally figure (T-098): the books' own stock ledgers (Stock-in-Hand group / categorised as
    // Inventories, shared/stockLedgers.js) - their opening, and their closing as imported (the Stock tab may have
    // moved it out to its own rows by an adjustment). Mostly an Excel Trial Balance that keeps stock in a ledger.
    const { rows: stockLedgers } = await query(BOOKS_STOCK_LEDGERS_SQL, [tbId])
    const ledgerOpening = stockLedgers.reduce((s, r) => s + Math.abs(parseFloat(r.opening_balance) || 0), 0)
    const ledgerClosing = stockLedgers.reduce((s, r) => s + Math.abs(parseFloat(r.imp) || 0), 0)
    const embeddedClosingFromLedger = closingRows.reduce((s, r) => s + displayVal(r), 0)
    const embeddedClosing = closingFromLedger
      ? embeddedClosingFromLedger
      : tallyClosingStockTotal != null ? parseFloat(tallyClosingStockTotal)
        : ledgerClosing >= 0.005 ? ledgerClosing
          : embeddedClosingFromLedger

    // Opening Stock gets the same fallback as Closing above. A Tally TB that
    // already balances carries no Opening Stock ledger and no longer has one
    // injected, so without this the form's "Total as per Trial Balance" would
    // read 0.00 and show the CA's correctly-entered figure as a large red
    // difference. The figure resolved from Tally at import time is the right
    // reference to reconcile against, exactly as it is for Closing.
    const openingFromLedger = openingRows.length > 0 && (hasFigure(openingRows) || tallyOpeningStockTotal == null)
    const embeddedOpeningFromLedger = openingRows.reduce((s, r) => s + displayVal(r), 0)
    // Last, with no stock ledger at all: the opening stock the Stock tab itself put into the opening column (its
    // Balance Sheet rows) - the figure the reconciling 'Opening Stock (Manual)' row used to carry.
    const embeddedOpening = openingFromLedger
      ? embeddedOpeningFromLedger
      : tallyOpeningStockTotal != null ? parseFloat(tallyOpeningStockTotal)
        : ledgerOpening >= 0.005 ? ledgerOpening
          : parseFloat(stockOpening?.bs_opening) >= 0.005 ? parseFloat(stockOpening.bs_opening)
            : embeddedOpeningFromLedger

    return {
      litmusTotal,
      isBalanced: Math.abs(litmusTotal) < 1,
      // "Opening Stock was entered and pushed into the Trial Balance": the legacy reconciling row, or (T-098) the
      // Stock tab's Balance Sheet rows carrying it in the opening column.
      hasManualOpeningStock: !!manualRow || Number(stockOpening?.bs_with_opening) > 0,
      embeddedOpening,
      embeddedClosing,
      embeddedClosingFromTally: !closingFromLedger && tallyClosingStockTotal != null,
      embeddedOpeningFromTally: !openingFromLedger && tallyOpeningStockTotal != null,
      embeddedOpeningRows: openingFromLedger ? openingRows.map(r => ({ id: r.id, name: r.name })) : [],
      embeddedClosingRows: closingFromLedger ? closingRows.map(r => ({ id: r.id, name: r.name })) : [],
    }
  })

  // ── Insert a manual row ───────────────────────────────────────────────────
  ipcMain.handle('tb:insertManualRow', async (_, { tbId, rowData }) => {
    const { rows: [newRow] } = await query(
      `INSERT INTO tb_rows (tb_id, period, branch, ledger_code, name,
       opening_balance, debit, credit, closing_balance, upload_nature)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Manually Inserted')
       RETURNING *`,
      [tbId, rowData.period || '', rowData.branch || '', rowData.ledger_code || '',
       rowData.name, rowData.opening_balance || 0, rowData.debit || 0,
       rowData.credit || 0, rowData.closing_balance || 0]
    )
    // Update row_count
    const { rows: [countRow] } = await query(`SELECT COUNT(*) as cnt FROM tb_rows WHERE tb_id = $1`, [tbId])
    await query(`UPDATE trial_balances SET row_count = $1 WHERE id = $2`, [parseInt(countRow.cnt), tbId])
    return newRow
  })

  // ── Delete a single TB row (e.g. a stray manually-entered ledger) ─────────
  ipcMain.handle('tb:deleteRow', async (_, { tbId, rowId }) => {
    await query(`DELETE FROM tb_rows WHERE id = $1 AND tb_id = $2`, [rowId, tbId])
    const { rows: [countRow] } = await query(`SELECT COUNT(*) as cnt FROM tb_rows WHERE tb_id = $1`, [tbId])
    await query(`UPDATE trial_balances SET row_count = $1 WHERE id = $2`, [parseInt(countRow.cnt), tbId])
    return { ok: true }
  })

  // ── Get unique ledgers in a TB with their existing mappings ───────────────
  ipcMain.handle('tb:getLedgersForTB', async (_, tbId) => {
    // SQLite: use ROW_NUMBER() instead of DISTINCT ON
    const { rows } = await query(
      `SELECT name, mapping1_resultant, mapping2_resultant, mapping3_resultant,
              alie, level_format_id, is_deemed_positive
       FROM (
         SELECT tr.name,
                mt.mapping1_resultant, mt.mapping2_resultant, mt.mapping3_resultant,
                mt.alie, mt.level_format_id, tr.is_deemed_positive,
                ROW_NUMBER() OVER (PARTITION BY tr.name ORDER BY mt.id DESC NULLS LAST) AS rn
         FROM tb_rows tr
         LEFT JOIN mapped_tb mt ON mt.tb_row_id = tr.id
         WHERE tr.tb_id = $1 AND tr.name IS NOT NULL
       ) sub
       WHERE rn = 1
       ORDER BY name`,
      [tbId]
    )
    return rows
  })

  // T-082: the Journal Entry screen and its tb:saveJournalEntry route are removed (owner, 24 November 2026) - adjustments
  // are made on the Mapped TB. Ledgers an earlier version posted this way ('Journal Passed Manually') stay in their Trial
  // Balance and keep working (Mapped TB, statements, workings carry-over).

  // ── Tally Auto-Import (HTTP XML) ───────────────────────────────────────────
  function loadTallyConfig() {
    try {
      const p = userDataPath('tally-config.json')
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
    } catch (_) {}
    return { host: 'localhost', port: 9000 }
  }

  // S-12: Tally runs on this computer or another machine in the office network.
  function guardedTallyTarget(cfg) {
    const { host, port } = cfg || loadTallyConfig()
    tallyGuard.assertTallyHost(host)
    return { host, port: tallyGuard.parsePort(port, 9000) }
  }

  ipcMain.handle('tally:check', async (_, cfg) => {
    const { host, port } = guardedTallyTarget(cfg)
    return checkTallyRunning(host, port)
  })

  ipcMain.handle('tally:tcpPing', async (_, cfg) => {
    const { host, port } = guardedTallyTarget(cfg)
    return tcpPing(host, port)
  })

  ipcMain.handle('tally:companies', async (_, cfg) => {
    const { host, port } = guardedTallyTarget(cfg)
    return getTallyCompanies(host, port)
  })

  // Every company Tally currently has loaded — the import screen needs the
  // full list, not just the first, so the user can say which branch they are
  // importing when several are open at once.
  ipcMain.handle('tally:listCompanies', async (_, cfg) => {
    const { host, port } = guardedTallyTarget(cfg)
    return listTallyCompanies(host, port)
  })

  ipcMain.handle('tally:fetchTB', async (_, { host, port, keepPLLedger, company: chosenCompany, multipleCompanies = false, period: askedPeriod } = {}) => {
    const cfg = loadTallyConfig()
    const h = host || cfg.host
    const p = tallyGuard.parsePort(port || cfg.port, 9000)
    tallyGuard.assertTallyHost(h)
    // T-070: the dates are compulsory; every request below is made for them.
    const period = checkImportPeriod(askedPeriod)
    let httpErr = null
    try {
      // Resolve WHICH company we are importing, ONCE, and pin every subsequent
      // request to it. Tally can hold several companies open at the same time,
      // and a request that does not name one resolves against whatever Tally
      // considers current — not necessarily the SAME one for every request
      // type. That is how a branch import ended up with Branch 2's ledgers but
      // Branch 1's stock figures: the Ledger collection followed the selected
      // company while the StockItem collection answered from another. Pinning
      // removes the ambiguity instead of hoping the two agree.
      //
      // If the name cannot be read, company stays null and every request
      // behaves exactly as it did before — degraded, never worse.
      // The company to import is CHOSEN by the user when more than one is
      // loaded (see the import screen). Auto-detection is only a fallback for
      // the single-company case — with several loaded it picks whichever Tally
      // lists first, which is precisely how Branch 2's import ended up taking
      // Branch 1's stock.
      let company = chosenCompany || null
      if (!company) {
        try { company = (await getTallyCompanies(h, p))[0] || null } catch (_) {}
      }

      // T-070: the period must lie within the company's books. Before the date
      // the books begin, Tally holds no entries for this company.
      const books = await getTallyCompanyBooks(h, p, company)
      if (books.booksFrom && period.from < books.booksFrom) {
        throw new Error(
          `The books of "${company || 'the company open in Tally'}" begin on ${showDate(books.booksFrom)}, ` +
          `so Tally has no entries in this company for ${showDate(period.from)} to ${showDate(period.to)}. ` +
          'If that year was split into a separate company in Tally, open that company in Tally and import from it.'
        )
      }
      // A period starting after the books begin needs its opening balances
      // worked out (Tally's own opening field is the books' opening).
      const needsOpening = !books.booksFrom || period.from > books.booksFrom

      const [tbXml, masterXml] = await Promise.all([
        getTallyTrialBalance(h, p, company, period),
        getTallyLedgerMasters(h, p, company),
      ])

      // Debug dump — sign conventions have been wrong twice now from blind
      // XML-parsing guesses. Always save the exact raw response so it can be
      // inspected against real ledger figures instead of guessed at again.
      try {
        const dir = userDataPath('tally-debug')
        mkdirSync(dir, { recursive: true })
        const stamp = Date.now()
        writeFileSync(join(dir, `tb-raw-${stamp}.xml`), tbXml, 'utf8')
        writeFileSync(join(dir, `master-raw-${stamp}.xml`), masterXml, 'utf8')
      } catch { /* best-effort debug dump */ }

      let tbRows = parseTallyTBXml(tbXml, keepPLLedger)
      const masterData = parseTallyMasterXml(masterXml)
      let periodReport = null
      if (tbRows.length > 0 && needsOpening) {
        const asOf = dayBefore(period.from)
        const openingXml = await getTallyLedgerBalancesAsOf(h, p, company, asOf, books.booksFrom)
        try { writeFileSync(join(userDataPath('tally-debug'), `opening-raw-${Date.now()}.xml`), openingXml, 'utf8') } catch { /* best-effort debug dump */ }
        const done = periodiseTallyRows(tbRows, parseTallyTBXml(openingXml, keepPLLedger), masterData.ledgerMap)
        tbRows = done.rows
        periodReport = { ...done.report, openingAsOf: asOf }
      }
      // HTTP call can resolve with a response that superficially looks right
      // (e.g. an empty <LEDGER> collection) but parses to zero rows — that's
      // not a thrown error, so fall through to the ODBC path below instead
      // of returning an empty result.
      if (tbRows.length > 0) {
        // Opening/Closing Stock, resolved across all three sources Tally can
        // report them from (its own P&L first, then a manually-entered
        // Stock-in-Hand ledger, then item-level inventory valuation). Reading
        // only the Inventory Register — the old behaviour — silently produced
        // the wrong figure for every client who sets F11 "Integrate Accounts
        // and Inventory" to No and types the stock value in by hand.
        // Best-effort throughout; never blocks the import.
        const stockTotals = await resolveStockFigures(h, p, company, {
          ...period, booksFrom: books.booksFrom, openingAsOf: needsOpening ? dayBefore(period.from) : null,
        })
        return { tbRows, masterData, rawTBXml: tbXml.substring(0, 500), source: 'http_xml', stockTotals, company,
          period, periodApplied: true, booksFrom: books.booksFrom, periodReport }
      }
      httpErr = new Error(`HTTP XML export returned 0 ledger rows (${tbXml.substring(0, 180)})`)
    } catch (err) {
      // T-070: a period outside the company's books is the answer, not a
      // connection failure: the ODBC fallback must not run after it.
      if (/^The books of /.test(err?.message || '')) throw err
      httpErr = err
    }
    // The ODBC fallback below reads Tally's ODBC driver directly and has NO
    // way to name a company — it just answers for whatever Tally's ODBC
    // layer itself currently considers active, a notion that is separate
    // from (and not necessarily in sync with) the company the HTTP path
    // above was just scoped to. With only one company open that distinction
    // never matters (there is nothing else it could mean). With several open
    // and a specific one chosen, silently falling back here previously meant
    // an import could succeed while quietly reading a DIFFERENT company than
    // the one picked — no error, no warning, just the wrong company's data
    // labelled as a successful import. Refuse instead of guessing.
    if (multipleCompanies) {
      throw new Error(
        `${httpErr.message} — multiple companies are open in Tally and the network export failed for ` +
        `"${chosenCompany || 'the selected company'}", so the ODBC fallback was NOT used: it cannot target ` +
        `a specific company and could silently import a different one. Close every other company in Tally ` +
        `except the one you want, then retry.`
      )
    }
    try {
      const odbcData = await getTallyDataViaOdbc(h, p, keepPLLedger)
      // T-070: Tally's ODBC driver cannot be given dates: it answers for the
      // period open on Tally's screen. The screen must ask before using it.
      return { ...odbcData, source: 'odbc', httpError: httpErr.message, period, periodApplied: false }
    } catch (odbcErr) {
      throw new Error(`${httpErr.message} ODBC fallback also failed: ${odbcErr.message}`)
    }
  })
}
