// T-104 (owner, 1 December 2026): the Previous Year comes from a Previous Year Trial Balance or from Manual PY -
// never from this Trial Balance's own opening balances.
//
// With no Previous Year TB the statements used to read last year's figures off the current Trial Balance's
// opening-balance column (Balance Sheet, notes, annexures, the Inventories note, the Stock form). That column is
// this year's opening, not last year's audited statements, so it is no longer printed as the Previous Year:
//
//   - every row's opening balance is set to nil for the statements, and kept as `_cyOpening`, because the Cash
//     Flow Statement needs the opening balances to work out this year's movements (owner: keep them there -
//     attachCashFlowOpenings below);
//   - the Stock tab's rows take the Previous Year figures typed on the Stock tab (its "Previous Year" columns,
//     the 'Stock Entry PY' rows) - the inventory equivalent of Manual PY (owner): the Balance Sheet row the
//     PY closing stock, the P&L rows the PY opening and closing stock, by category;
//   - Manual PY (the Manual PY screen) then fills the rest, as before (applyManualPyOverrides, useFinancials.js).

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }

// { opening: { category: amount }, closing: { category: amount } } from tb:getStockRows' 'PY … Stock - <category>' rows.
export function typedStockPY(stockRows) {
  const out = { opening: {}, closing: {} }
  for (const r of stockRows || []) {
    const m = /^PY (Opening|Closing) Stock - (.+)$/i.exec(String(r?.name || '').trim())
    if (!m) continue
    const side = m[1].toLowerCase() === 'opening' ? 'opening' : 'closing'
    const cat = m[2].trim()
    out[side][cat] = (out[side][cat] || 0) + Math.abs(num(r.closing_balance))
  }
  return out
}

const STOCK_ROW = /^(Opening Stock|Closing Stock - PL|Closing Stock - BS) - (.+)$/i

// The rows the statements are built from when there is no Previous Year TB. Stored sign convention: Cr positive,
// Dr negative (Opening Stock and the Balance Sheet stock are Dr, the P&L Closing Stock Cr).
export function rowsWithoutOpeningAsPreviousYear(rows, stockPY = null) {
  const py = stockPY || { opening: {}, closing: {} }
  const out = (rows || []).map(r => {
    const base = { ...r, _cyOpening: r.opening_balance, opening_balance: '0' }
    if (r.upload_nature !== 'Stock Entry') return base
    const m = STOCK_ROW.exec(String(r.name || '').trim())
    if (!m) return base
    const kind = m[1].toLowerCase(), cat = (r.level5_value || m[2]).trim()
    const v = kind === 'opening stock' ? py.opening[cat] : py.closing[cat]
    if (!v) return base
    return { ...base, opening_balance: String(kind === 'closing stock - pl' ? v : -v) }
  })
  // A category typed for last year only (no row this year): its own Previous Year rows, modelled on a row of the
  // same kind this Trial Balance already has (same mapping), nil this year.
  const has = (kind, cat) => out.some(r => r.upload_nature === 'Stock Entry' && STOCK_ROW.exec(String(r.name || '').trim())?.[1].toLowerCase() === kind
    && (r.level5_value || STOCK_ROW.exec(String(r.name || '').trim())?.[2] || '').trim() === cat)
  const template = (kind) => out.find(r => r.upload_nature === 'Stock Entry' && STOCK_ROW.exec(String(r.name || '').trim())?.[1].toLowerCase() === kind)
  const add = (kind, label, cat, amount) => {
    if (!amount || has(kind, cat)) return
    const t = template(kind)
    if (!t) return
    const sign = kind === 'closing stock - pl' ? 1 : -1
    out.push({ ...t, id: `${t.id}-py-${kind}-${cat}`, tb_row_id: `${t.tb_row_id ?? t.id}-py-${kind}-${cat}`,
      name: `${label} - ${cat}`, level5_value: cat, closing_balance: '0', imported_closing_balance: '0',
      adj_debit: null, adj_credit: null, _cyOpening: '0', opening_balance: String(sign * amount) })
  }
  for (const [cat, v] of Object.entries(py.opening)) add('opening stock', 'Opening Stock', cat, v)
  for (const [cat, v] of Object.entries(py.closing)) {
    add('closing stock - pl', 'Closing Stock - PL', cat, v)
    add('closing stock - bs', 'Closing Stock - BS', cat, v)
  }
  return out
}

// The Cash Flow Statement's opening figure per Balance Sheet line: this year's opening balances, kept on the rows
// as `_cyOpening` (null when the rows still carry them - the line's prevTotal is then used, as before).
export function attachCashFlowOpenings(processed, amount) {
  if (!processed || typeof amount !== 'function') return processed
  for (const sec of [...(processed.elSections || []), ...(processed.assetSections || [])]) {
    for (const line of sec.lines || []) {
      const rows = line.rows || []
      if (!rows.some(r => r && r._cyOpening !== undefined)) continue
      line.cfOpening = rows.reduce((s, r) => s + amount({ ...r, opening_balance: r._cyOpening !== undefined ? r._cyOpening : r.opening_balance }, 'opening_balance'), 0)
    }
  }
  return processed
}
