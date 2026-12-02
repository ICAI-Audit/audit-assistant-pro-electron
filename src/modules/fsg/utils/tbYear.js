// Which financial year a Trial Balance belongs to, and how that compares with the year selected in the top bar.
// Screen logic only (T-088): nothing here reads or writes the database.

const newer = (a, b) => (Number(a.tb_version) || 0) - (Number(b.tb_version) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0)

/** The financial period (entity_periods row) a Trial Balance is tied to, or null. */
export function periodOfTB(tb, periods) {
  if (!tb || tb.entity_period_id == null) return null
  return (periods || []).find(p => p.id === tb.entity_period_id) || null
}

/** "2025-26" for a Trial Balance, or '' when it has no financial year. */
export function yearLabelOfTB(tb, periods) {
  return periodOfTB(tb, periods)?.year_label || ''
}

/**
 * Year check: the Trial Balance on screen is for another year than the one selected.
 * Returns null when they agree (or nothing is known), else { tbYear, selectedYear, tbPeriodId, selectedPeriodId }.
 * Only warns; nothing is held back.
 */
export function yearMismatch(activeTB, periods, selectedPeriodId) {
  if (!activeTB || selectedPeriodId == null || activeTB.entity_period_id == null) return null
  if (activeTB.entity_period_id === selectedPeriodId) return null
  const sel = (periods || []).find(p => p.id === selectedPeriodId)
  return {
    tbYear: yearLabelOfTB(activeTB, periods) || 'another year',
    selectedYear: sel?.year_label || 'the selected year',
    tbPeriodId: activeTB.entity_period_id,
    selectedPeriodId,
  }
}

/** The Trial Balances of one financial year, newest version last. */
export function tbsOfPeriod(tbs, periodId) {
  return (tbs || []).filter(t => t.entity_period_id === periodId).sort(newer)
}

/**
 * The Trial Balance to open for a branch Auditee when the year changes: the latest version of the branch that was open,
 * else the latest version of the first branch, in the selected year. Null when that year has no Trial Balance.
 */
export function pickBranchTB(list, periodId, branchName = null) {
  const ofYear = tbsOfPeriod(list, periodId)
  if (!ofYear.length) return null
  const want = String(branchName || '').trim().toLowerCase()
  if (want) {
    const same = ofYear.filter(t => String(t.branch_name || '').trim().toLowerCase() === want)
    if (same.length) return same[same.length - 1]
  }
  const first = ofYear[0]
  const sameBranch = ofYear.filter(t => (t.branch_name || '') === (first.branch_name || ''))
  return sameBranch[sameBranch.length - 1]
}

/**
 * Previous Year choices: Trial Balances of other years (never the selected year's own), newest year first and, within a
 * year, newest version first. `periods` supply the year order.
 */
export function previousYearOptions(tbs, periods, selectedPeriodId, currentTBId = null) {
  const order = new Map((periods || []).map((p, i) => [p.id, String(p.date_from || '') || String(i)]))
  return (tbs || [])
    .filter(t => t.id !== currentTBId && t.entity_period_id !== selectedPeriodId)
    .sort((a, b) => {
      const ka = order.get(a.entity_period_id) || '', kb = order.get(b.entity_period_id) || ''
      if (ka !== kb) return ka < kb ? 1 : -1
      return -newer(a, b)
    })
}

// ── Group path ────────────────────────────────────────────────────────────────
// Tally exports the group chain in Parent, Group.$Parent and Group.$Parent.1 to .8. The top group is exported with a
// hidden control character that arrives as the text "&#4;" (or the character itself); it is not part of the name.
const CONTROL = /&#0*4;|[\u0000-\u001f]/g

/** One group name, cleaned for the screen. */
export function cleanGroupName(value) {
  return String(value ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim()
}

/** The group path of a ledger as a list, nearest group first: ['Sundry Debtors', 'Current Assets', 'Primary']. */
export function groupPathOf(row) {
  if (!row) return []
  const raw = [row.parent, row.group_parent, row.group_parent_1, row.group_parent_2, row.group_parent_3,
    row.group_parent_4, row.group_parent_5, row.group_parent_6, row.group_parent_7, row.group_parent_8]
  const out = []
  for (const v of raw) {
    const name = cleanGroupName(v)
    if (name && out[out.length - 1] !== name) out.push(name)
  }
  return out
}

/** The group path as one string for a cell: 'Sundry Debtors › Current Assets'. The top "Primary" group is left out. */
export function groupPathText(row, { withPrimary = false } = {}) {
  const path = groupPathOf(row)
  const shown = withPrimary ? path : path.filter((g, i) => !(i === path.length - 1 && /^primary$/i.test(g) && path.length > 1))
  return shown.join(' › ')
}
