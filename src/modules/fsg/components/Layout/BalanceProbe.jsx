import { useEffect } from 'react'
import { useFinancials } from '../../hooks/useFinancials'

// The Balance Sheet tab's colour needs to know whether the Balance Sheet matches before that tab is opened, so this reads the
// same financials the Balance Sheet screen reads and reports once: true (Equity & Liabilities equal Assets, within the
// ₹1 the screen allows), false, or null while there is nothing to judge. It draws nothing.
export default function BalanceProbe({ activeTB, prevTB, entity, activeRsId, onStatus }) {
  const { data, loading } = useFinancials(activeTB, prevTB, entity, activeRsId)
  const ready = !loading && !!data && Number.isFinite(data.totalEL) && Number.isFinite(data.totalAssets)
  const balanced = ready ? Math.abs(data.totalEL - data.totalAssets) <= 1 : null
  useEffect(() => { onStatus(balanced) }, [balanced, onStatus])
  useEffect(() => () => onStatus(null), [onStatus])
  return null
}
