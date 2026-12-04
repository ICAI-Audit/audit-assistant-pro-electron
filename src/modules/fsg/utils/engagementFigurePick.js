/** The latest version of a Trial Balance: the highest version, then the newest upload. */
export const latestVersion = (tbs) => [...(tbs || [])].sort((a, b) =>
  (Number(b.tb_version) || 0) - (Number(a.tb_version) || 0) || Number(b.id) - Number(a.id))[0] || null
