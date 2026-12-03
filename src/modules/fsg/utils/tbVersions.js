// T-071: versions of a Trial Balance within one financial year (and branch).
//
// Each upload for the same year and branch is a version: _v1, _v2, _v3. A
// fourth is refused until one of the three is deleted (the main process
// enforces this in tb.js claimTbVersion; this file only explains it first).
// The upload date and time are not part of a Trial Balance's name.
import { fsgApi } from '../api.js'
import { formatDisplayDateRange } from '../../../utils/displayDate.js'

/** "_v2", or '' for a Trial Balance without a version (no financial year). */
export function tbVersionSuffix(tb) {
  const v = Number(tb?.tb_version)
  return Number.isInteger(v) && v > 0 ? `_v${v}` : ''
}

// T-087: an Auditee with branches holds up to three versions of each branch's Trial Balance per year. These
// group them so a branch is shown (and consolidated) once, with its versions under it.
const branchKey = (t) => `${t?.entity_period_id ?? ''}|${String(t?.branch_name || '').trim().toLowerCase()}`
const newer = (a, b) => (Number(a.tb_version) || 0) - (Number(b.tb_version) || 0) || a.id - b.id
/** [{ key, branch, tbs (oldest version first), latest }] in the order the branches first appear. */
export function groupBranchVersions(tbs) {
  const groups = new Map()
  for (const t of tbs || []) {
    const k = branchKey(t)
    if (!groups.has(k)) groups.set(k, { key: k, branch: t.branch_name || '', tbs: [] })
    groups.get(k).tbs.push(t)
  }
  return [...groups.values()].map(g => { const sorted = [...g.tbs].sort(newer); return { ...g, tbs: sorted, latest: sorted[sorted.length - 1] } })
}
/** The latest version of each branch (and year): what the Consolidated view adds together by default. */
export const latestPerBranch = (tbs) => groupBranchVersions(tbs).map(g => g.latest)

/** The name a Trial Balance is shown by: "2024-25_v2 [Head Office]". */
export function tbDisplayName(tb) {
  if (!tb) return ''
  const base = tb.period ? formatDisplayDateRange(tb.period) : tb.filename || `Trial Balance #${tb.id}`
  return `${base}${tbVersionSuffix(tb)}${tb.branch_name ? ` [${tb.branch_name}]` : ''}`
}

/**
 * Before an upload: is there room for another version of this year (and
 * branch)? Shows the reason and the way out when there is not. Returns
 * { proceed, status }: status.next is the version the upload will take.
 */
export async function checkTbVersionRoom(entityPeriodId, branchName = '') {
  if (!entityPeriodId) return { proceed: true, status: null }
  let status
  try {
    status = await fsgApi.tbVersionStatus({ entityPeriodId, branchName: branchName || '' })
  } catch {
    return { proceed: true, status: null }   // the upload itself still enforces the rule
  }
  // Loaded when needed: scripts read this file without the screens.
  const tellDialog = async (...a) => (await import('../components/shared/FsgDialog.jsx')).tellDialog(...a)
  if (status.locked) {
    await tellDialog('This year is locked', 'No Trial Balance can be uploaded into a locked year. To upload, first untick Locked for this year on the Auditee page.')
    return { proceed: false, status }
  }
  if (status.full) {
    await tellDialog('No room for another version', [
      `${status.yearLabel || 'This financial year'}${branchName ? ` (branch ${branchName})` : ''} already has ${status.limit} Trial Balances, which is the most VERA keeps.`,
      'To upload a new one, open the version you no longer need in the Trial Balance list, delete it, and upload again.',
    ], { list: status.versions.map(v => ({ label: tbDisplayName(v), value: '' })) })
    return { proceed: false, status }
  }
  return { proceed: true, status }
}
