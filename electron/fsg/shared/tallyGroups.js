// T-122 (owner, 2 December 2026): Tally groups in the downloaded Mapped TB, read from the TOP down.
//
// A ledger's groups are stored bottom-up, as Tally gives them: Parent (the ledger's own group), Group Parent,
// Group Parent 1 ... 8, up to "Primary". Ledgers sit at different depths, so a main group such as Sales Accounts
// landed in Parent for some ledgers, Group Parent for others and Group Parent 1 for the rest: no single Excel
// filter gave its total. Here the chain is turned round: Tally Group 1 is always the main group directly under
// Primary (as on Tally's Balance Sheet and Profit & Loss), Tally Group 2 the sub-group beneath it, and so on down
// to the ledger's own group. "Primary" itself (sent by Tally with a hidden character, shown as "&#4; Primary") is
// left out. Nothing in the database changes; only the downloaded Excel uses this. Pure functions: also used by
// the renderer (Mapped TB (Remarks) download).

export const GROUP_COLUMNS = ['parent', 'group_parent', 'group_parent_1', 'group_parent_2', 'group_parent_3',
  'group_parent_4', 'group_parent_5', 'group_parent_6', 'group_parent_7', 'group_parent_8']

export const VERA_STOCK_GROUP = 'Stock Entry (VERA)'
export const VERA_ADDED_GROUP = 'Added in VERA'
export const NO_GROUP = '(No Tally group)'

// "&#4; Primary" -> "Primary": XML character references and control characters removed.
export const cleanGroupName = (v) => String(v ?? '')
  .replace(/&#x?[0-9a-f]+;/gi, '')
  .replace(/[\u0000-\u001f\u007f]/g, '')
  .replace(/\s+/g, ' ')
  .trim()

/** The ledger's Tally groups, main group first. Rows VERA itself added carry a label of their own. */
export function tallyGroupPath(row) {
  const nature = String(row?.upload_nature || '')
  if (nature.startsWith('Stock Entry') || nature === 'Opening Stock (Manual)') return [VERA_STOCK_GROUP]
  const bottomUp = GROUP_COLUMNS.map(c => cleanGroupName(row?.[c])).filter(Boolean)
  const primaryAt = bottomUp.findIndex(g => /^primary$/i.test(g))
  const chain = primaryAt >= 0 ? bottomUp.slice(0, primaryAt) : bottomUp
  const path = chain.reverse()
  if (path.length) return path
  if (nature === 'Manual Ledger') return [VERA_ADDED_GROUP]
  // A ledger directly under Primary (Tally's own Profit & Loss A/c) is a line of its own on Tally's Balance Sheet.
  if (primaryAt === 0 && cleanGroupName(row?.name)) return [cleanGroupName(row.name)]
  return [NO_GROUP]
}

/** Deepest path among the rows: the number of Tally Group columns to print (at least 1). */
export const groupDepth = (paths) => Math.max(1, ...paths.map(p => p.length))

/** { 'Tally Group 1': ..., 'Tally Group n': ... } for one ledger. */
export function groupColumns(path, depth) {
  const out = {}
  for (let i = 0; i < depth; i++) out[`Tally Group ${i + 1}`] = path[i] || ''
  return out
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const round2 = (n) => Math.round(n * 100) / 100

/**
 * Totals of every Tally group and sub-group, in tree order (a group, then its sub-groups), for the
 * "Tally Group Totals" sheet. items: [{ path, opening, debit, credit, closing }]; balances signed Cr + / Dr -.
 */
export function groupTotals(items) {
  const root = { children: new Map() }
  for (const it of items) {
    let node = root
    it.path.forEach((name, i) => {
      if (!node.children.has(name)) node.children.set(name, { name, level: i + 1, path: it.path.slice(0, i + 1), ledgers: 0, opening: 0, debit: 0, credit: 0, closing: 0, children: new Map() })
      node = node.children.get(name)
      node.ledgers++
      node.opening += num(it.opening); node.debit += num(it.debit); node.credit += num(it.credit); node.closing += num(it.closing)
    })
  }
  const out = []
  const walk = (node) => {
    for (const child of [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ level: child.level, name: child.name, path: child.path, ledgers: child.ledgers,
        opening: round2(child.opening), debit: round2(child.debit), credit: round2(child.credit), closing: round2(child.closing) })
      walk(child)
    }
  }
  walk(root)
  return out
}

/** Rows of the "Tally Group Totals" sheet (objects keyed by column heading). */
export function groupTotalsSheetRows(items, depth) {
  return groupTotals(items).map(t => ({
    'Level': t.level,
    'Tally Group': `${'    '.repeat(t.level - 1)}${t.name}`,
    ...groupColumns(t.path, depth),
    'Ledgers': t.ledgers,
    'Opening Balance': t.opening,
    'Debit': t.debit,
    'Credit': t.credit,
    'Closing Balance (as imported)': t.closing,
    'Closing (Dr)': t.closing < 0 ? round2(-t.closing) : null,
    'Closing (Cr)': t.closing > 0 ? t.closing : null,
  }))
}
