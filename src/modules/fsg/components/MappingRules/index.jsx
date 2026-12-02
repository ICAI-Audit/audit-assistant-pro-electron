import React, { useState, useEffect } from 'react'
import MenuPicker, { CONSTITUTION_ITEMS } from './MenuPicker'
import ModelFormat from './ModelFormat'
import MapSheetView from './MapSheetView'
import { fsgApi } from '../../api.js'

const SUB_TABS = [
  { id: 'Model Format', label: 'Model Format' },
  { id: 'Map 1',        label: 'Map 1' },
  { id: 'Map 2',        label: 'Map 2' },
  { id: 'Map 3',        label: 'Map 3' },
]

const CONSTITUTION_MAP = { 1: 'Individual/Prop./Partnership', 2: 'LLP', 3: 'Company' }

export default function MappingRules({ entity, activeRsId, onRsChange, onBack }) {
  const [subTab, setSubTab]       = useState('Model Format')
  const [sharedRsId, setSharedRsId] = useState(activeRsId)
  const [sharedConstitution, setSharedConstitution] = useState(entity?.constitution || 3)
  const [ruleSets, setRuleSets]   = useState([])

  // Keep rsId in sync with parent
  useEffect(() => {
    if (activeRsId) setSharedRsId(activeRsId)
  }, [activeRsId])

  // Keep constitution in sync with entity
  useEffect(() => {
    if (entity?.constitution) setSharedConstitution(entity.constitution)
  }, [entity])

  // Load rule sets for the Map 1/2/3 constitution + rsId toolbar
  useEffect(() => {
    if (!entity) return
    fsgApi?.getRuleSets(entity.id).then(rs => {
      setRuleSets(rs)
      if (!sharedRsId && rs.length) {
        const def = rs.find(r => r.is_default) || rs[0]
        setSharedRsId(def.id)
        onRsChange?.(def.id)
      }
    }).catch(() => {})
  }, [entity?.id])

  const handleRsChange = (id) => {
    setSharedRsId(id)
    onRsChange?.(id)
  }

  const isMapTab = subTab === 'Map 1' || subTab === 'Map 2' || subTab === 'Map 3'
  const mapType  = subTab === 'Map 1' ? 'map1' : subTab === 'Map 2' ? 'map2' : 'map3'

  return (
    <div className="flex flex-col h-full">
      {/* Sub-tab bar */}
      <div className="flex shrink-0 flex-nowrap items-end gap-x-0.5 border-b border-slate-200 bg-white px-4">
        {/* One row: the way back, the four tabs and, on the right, the controls of the open tab (Model Format sends its own here) */}
        {onBack && (
          <>
            <button type="button" onClick={onBack} className="fsr-keep mb-2 self-center whitespace-nowrap text-xs font-medium text-blue-700 hover:text-blue-900">← Back to Master</button>
            <span aria-hidden="true" className="mx-1 mb-2 h-4 w-px self-center bg-slate-300" />
          </>
        )}
        {SUB_TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`fsr-keep -mb-px border-b-2 px-2.5 py-2.5 text-sm transition-colors ${
              subTab === t.id
                ? 'fsr-tab-glow border-blue-700 font-semibold text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}

        {/* Shared Constitution + Rule Set selectors for Map 1/2/3 tabs */}
        {subTab === 'Model Format' && <div id="mr-toolbar-slot" className="ml-auto flex min-w-0 flex-nowrap items-center gap-1.5 pb-1.5" />}
        {isMapTab && (
          <div className="ml-auto flex items-center gap-2 pb-1.5">
            <MenuPicker label="Constitution" value={CONSTITUTION_ITEMS.find(([v]) => v === sharedConstitution)?.[1] || sharedConstitution} width={300}
              items={CONSTITUTION_ITEMS.map(([v, label]) => ({ key: 'c' + v, label, checked: sharedConstitution === v, onClick: () => setSharedConstitution(v) }))} />
            {ruleSets.length > 0 && (
              <MenuPicker label="Rule Set" value={ruleSets.find(r => r.id === sharedRsId)?.name || 'Default'} width={300}
                items={ruleSets.map(rs => ({ key: 'rs' + rs.id, label: rs.name, hint: rs.is_default ? 'Default' : '', checked: rs.id === sharedRsId, onClick: () => handleRsChange(rs.id) }))} />
            )}
          </div>
        )}
      </div>

      {/* Sub-tab content */}
      <div className="flex-1 overflow-hidden">
        {subTab === 'Model Format' && (
          <ModelFormat
            entity={entity}
            activeRsId={sharedRsId}
            onRsChange={handleRsChange}
          />
        )}
        {isMapTab && (
          <MapSheetView
            key={`${mapType}-${sharedRsId}-${sharedConstitution}`}
            mapType={mapType}
            rsId={sharedRsId}
            constitution={sharedConstitution}
          />
        )}
      </div>
    </div>
  )
}
