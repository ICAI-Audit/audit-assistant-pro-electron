// T-098: the books' own stock ledgers, and the stock entries the Stock tab posts through Adjustments.
//
// A "books stock ledger" is a Trial Balance ledger that already holds the stock: Tally's Stock-in-Hand group
// (F11 "Integrate Accounts and Inventory" = No keeps the value there, e.g. "Closing Finished Goods"), or any
// ledger categorised as Inventories. It is the same set processRows() (useFinancials.js) drops from the Balance
// Sheet once the Stock tab has bifurcated the stock, found here on the database side.
//
// When the Stock tab is saved, its entries go through the Adjustment columns (adj_debit / adj_credit, Revised
// closing balance) instead of being written straight into the closing balance, and a books stock ledger's
// closing is moved out to the Stock tab's categorised rows by an adjustment on that ledger. Both kinds are
// "stock adjustments": made by the Stock tab, changed there, and kept apart from the CA's own adjustments in
// the Adjustment summary (they complete a Tally Trial Balance whose stock movement Tally computes internally,
// so they need not balance among themselves).

export const STOCK_TAB_NATURES = ['Stock Entry', 'Stock Entry PY', 'Opening Stock (Manual)']

// Natures that are never a books stock ledger: the Stock tab's own rows, Tally's (usually empty) "Opening
// Stock" ledger, which belongs to the P&L, and ledgers added on the Mapped TB.
const NOT_A_STOCK_LEDGER = [...STOCK_TAB_NATURES, 'Opening Stock (Tally)', 'Manual Ledger']
const quoted = NOT_A_STOCK_LEDGER.map(n => `'${n.replace(/'/g, "''")}'`).join(', ')

// SQL condition on tb_rows `tr` LEFT JOINed to its mapped_tb `mt`.
export const IS_BOOKS_STOCK_LEDGER = `(
  (tr.upload_nature IS NULL OR tr.upload_nature NOT IN (${quoted}))
  AND (lower(COALESCE(tr.parent, '')) LIKE '%stock%in%hand%'
       OR (COALESCE(mt.alie, '') = 'ASSETS' AND lower(trim(COALESCE(mt.mapping2_resultant, ''))) = 'inventories'))
)`

// The books stock ledgers of one Trial Balance ($1), with their imported closing balance.
export const BOOKS_STOCK_LEDGERS_SQL = `
  SELECT tr.id, tr.tb_id, tr.name, tr.ledger_code, tr.opening_balance, tr.closing_balance,
         tr.adj_debit, tr.adj_credit, COALESCE(tr.imported_closing_balance, tr.closing_balance, 0) AS imp
    FROM tb_rows tr
    LEFT JOIN mapped_tb mt ON mt.tb_row_id = tr.id AND mt.tb_id = tr.tb_id
   WHERE tr.tb_id = $1 AND ${IS_BOOKS_STOCK_LEDGER}
   ORDER BY tr.id`

// T-128: the Trial Balance's own "Opening Stock" ledger (a P&L charge). The Stock tab's Opening Stock rows re-state it by
// category, so its closing is moved out to them by an adjustment - otherwise the opening stock stands in the Revised
// Trial Balance twice. SQL condition on tb_rows `tr` LEFT JOINed to mapped_tb `mt`.
const notOpening = [...STOCK_TAB_NATURES, 'Manual Ledger'].map(n => `'${n}'`).join(', ')
export const IS_OPENING_STOCK_LEDGER = `(
  (tr.upload_nature IS NULL OR tr.upload_nature NOT IN (${notOpening}))
  AND (tr.upload_nature = 'Opening Stock (Tally)' OR lower(trim(COALESCE(mt.mapping1_resultant, ''))) = 'opening stock (pl)')
  AND NOT ${IS_BOOKS_STOCK_LEDGER}
)`

export const OPENING_STOCK_LEDGERS_SQL = `
  SELECT tr.id, tr.tb_id, tr.name, tr.ledger_code, tr.opening_balance, tr.closing_balance, tr.upload_nature, tr.parent,
         tr.adj_debit, tr.adj_credit, COALESCE(tr.imported_closing_balance, tr.closing_balance, 0) AS imp
    FROM tb_rows tr
    LEFT JOIN mapped_tb mt ON mt.tb_row_id = tr.id AND mt.tb_id = tr.tb_id
   WHERE tr.tb_id = $1 AND ${IS_OPENING_STOCK_LEDGER}
   ORDER BY tr.id`

// A row whose adjustment the Stock tab makes: its own rows, and a books stock ledger (or the Opening Stock ledger) of a
// Trial Balance the Stock tab has posted to. SQL condition on tb_rows `tr` LEFT JOINed to mapped_tb `mt`.
export const STOCK_TAB_ADJUSTED = `(tr.upload_nature = 'Stock Entry' OR ((${IS_BOOKS_STOCK_LEDGER} OR ${IS_OPENING_STOCK_LEDGER})
  AND EXISTS (SELECT 1 FROM tb_rows se WHERE se.tb_id = tr.tb_id AND se.upload_nature = 'Stock Entry')))`

// T-128: Tally's own Trial Balance carries a Stock-in-Hand ledger at its OPENING value (the closing stock enters only
// through the P&L and the Balance Sheet), but the ledger's balance read from Tally is the closing stock value, so the
// imported Trial Balance was out by opening less closing stock. The ledgers are put back at their opening value, only
// when that brings the Trial Balance nearer to nil (books that post the closing stock by a journal are left alone).
// rows: the import rows (balances Cr +, Dr -). Changes them in place; returns what it did, for the import message.
const GROUP_COLS = ['parent', 'group_parent', 'group_parent_1', 'group_parent_2', 'group_parent_3', 'group_parent_4',
  'group_parent_5', 'group_parent_6', 'group_parent_7', 'group_parent_8']
export function stockLedgersAtOpening(rows) {
  const n = (v) => Number(v) || 0
  const stock = (rows || []).filter(r => GROUP_COLS.some(c => /stock[\s-]*in[\s-]*hand/i.test(String(r[c] || ''))))
  const openingSum = stock.reduce((s, r) => s + n(r.opening_balance), 0)
  const closingSum = stock.reduce((s, r) => s + n(r.closing_balance), 0)
  const before = (rows || []).reduce((s, r) => s + n(r.closing_balance), 0)
  const after = before - closingSum + openingSum
  if (!stock.length || Math.abs(openingSum - closingSum) < 0.005 || Math.abs(after) > Math.abs(before) - 0.005) {
    return { applied: false, ledgers: 0, closingStock: Math.abs(closingSum) }
  }
  for (const r of stock) {
    r.closing_balance = n(r.opening_balance)
    r.debit = 0
    r.credit = 0
  }
  return { applied: true, ledgers: stock.length, closingStock: Math.abs(closingSum) }
}
