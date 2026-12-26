/**
 * Analyses → Codes → Code patterns: the combinations of model.ts, who has
 * each one, and the way back to what they said.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { Icon, faPuzzle } from '../../components/Icon'
import { EditableTitleSuffix } from '../../components/EditableTitleSuffix'
import { DocumentsSection } from '../../components/Analysis/DocumentsSection'
import { cellScopeOf } from '../../components/Analysis/analysis-helpers'
import { useLiveAnalysisData } from '../../components/Analysis/use-live-analysis-data'
import { ManualSelectButton } from '../../components/ItemPicker/ManualSelectButton'
import { useToolDirtyState } from '../../hooks/use-tool-dirty-state'
import { useRegisterToolSave } from '../../hooks/use-register-tool-save'
import { useAnalysisTabsStore } from '../../stores/analysis-tabs-store'
import { generateGuid } from '../../utils/guid'
import { renameSavedAnalysis } from '../../utils/rename-saved-analysis'
import { casesHeard, scopeOfCases } from '../cases/scope'
import type { GridState } from '../tables/columns'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import { expandCodes } from '../units'
import type { CodedUnit, Pattern, PatternMode, PatternUnit } from './model'
import { PatternMembers } from './PatternMembers'
import { patternColumns, patternName, patternNotices, readPatterns, unitsHeading, type PatternSettings } from './read'
import { settingsOf, type SavedPatternsConfig } from './settings'
import '../clustering/clustering.css'
import './code-patterns.css'

interface InTabProps {
  onClose: () => void
  onSaved: (savedGuid: string, name: string) => void
  onDirtyChange?: (dirty: boolean) => void
  tabId?: string
}

export function CodePatternsTab({ data: snapshot, savedConfig, inTab }: {
  data: AnalysisInitData
  savedConfig?: SavedPatternsConfig
  inTab?: InTabProps
}) {
  const { t, i18n } = useTranslation()
  const live = useLiveAnalysisData()
  const [settings, setSettings] = useState<PatternSettings>(() => settingsOf(savedConfig))
  const [picked, setPicked] = useState<string | null>(null)
  const [analysisGuid] = useState(savedConfig?.guid ?? generateGuid())
  const [analysisName, setAnalysisName] = useState(savedConfig?.name ?? '')
  const [saveName, setSaveName] = useState<string | null>(null)
  const isExisting = !!savedConfig?.guid
  const change = (part: Partial<PatternSettings>): void => setSettings((s) => ({ ...s, ...part }))

  const [initialBaseline] = useState(() => settingsOf(savedConfig))
  const { dirty, baseline, setBaseline } = useToolDirtyState(settings, initialBaseline, inTab)

  // An unsaved tab is restored with the project.
  useEffect(() => {
    if (!isExisting && inTab?.tabId) useAnalysisTabsStore.getState().setConfig(inTab.tabId, settings)
  }, [settings, isExisting, inTab?.tabId])

  const handleRename = useCallback((name: string) => {
    setAnalysisName(name)
    renameSavedAnalysis(analysisGuid, name)
    inTab?.onSaved('', name)
  }, [analysisGuid, inTab])

  const handleSave = useCallback((name: string) => {
    setAnalysisName(name)
    setSaveName(null)
    window.api.sendAnalysisAction('save-analysis', { guid: analysisGuid, toolType: 'code-patterns', name, config: settings })
    setBaseline(settings)
    if (inTab) inTab.onSaved(analysisGuid, name)
    else window.setTimeout(() => window.close(), 200)
  }, [analysisGuid, settings, inTab, setBaseline])

  useRegisterToolSave(inTab?.tabId, () => {
    if (isExisting) {
      handleSave(analysisName)
      return true
    }
    setSaveName('')
    return false
  })

  const data = useMemo(() => ({ ...snapshot, ...live }), [snapshot, live])
  const result = useMemo(() => readPatterns(data, settings), [data, settings])
  const { read, found, chosen, nameOf } = result
  // The words follow the interface's language.
  const columns = useMemo(() => patternColumns(settings, result), [settings, result, i18n.language]) // eslint-disable-line react-hooks/exhaustive-deps
  const [grid, setGrid] = useState<GridState>(() => ({ columnIds: ['pattern', 'units', 'percent', 'members'], sort: [], filters: {} }))

  const pattern = found.patterns.find((p) => p.key === picked)
  const members = useMemo(() => pattern?.unitIds.flatMap((id) => result.unitOf.get(id) ?? []) ?? [], [pattern, result])
  const hasCases = !!data.labiia?.cases.length || settings.unit === 'case'
  const hasSurvey = result.sourceGuids.some((g) => data.sources.find((s) => s.guid === g)?.sourceType === 'survey')

  /** The unit's passages with the codes of the combination, each one on its own. */
  const openMember = useCallback((of: Pattern, unit: CodedUnit) => {
    const codes = [...expandCodes(data, of.codes, settings.includeSubcodes)]
    const { place } = unit
    if ('caseGuid' in place) {
      const docs = result.sourceGuids.filter((g) => casesHeard(result.scoped, g).includes(place.caseGuid))
      window.api.sendAnalysisAction('run-codes-in-doc-query', codes, docs, cellScopeOf(settings.docFilter, { caseScope: scopeOfCases(data.labiia, [place.caseGuid], docs) }, result.scoped))
      return
    }
    const respondentRef = place.respondentId === undefined ? undefined : { sourceGuid: place.sourceGuid, id: place.respondentId }
    window.api.sendAnalysisAction('run-codes-in-doc-query', codes, [place.sourceGuid], cellScopeOf(settings.docFilter, { respondentRef }, result.scoped))
  }, [data, result, settings.docFilter, settings.includeSubcodes])

  const small = { fontSize: 11, padding: '4px 14px' }
  const title = t('labiia.patterns.label')
  const check = (key: 'includeSubcodes' | 'respondents' | 'showNone' | 'includeUncoded', label: string): JSX.Element => (
    <label>
      <input type="checkbox" checked={settings[key]} onChange={(e) => change({ [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  )

  return (
    <div className="labiia-clustering-shell labiia-patterns">
      <div className="labiia-clustering-header">
        <h2>
          <Icon icon={faPuzzle} className="analysis-header-icon" style={{ fontSize: 16 }} />
          {title}{isExisting ? ':' : ''}
          {isExisting && <EditableTitleSuffix name={analysisName} onRename={handleRename} />}
        </h2>
        <div style={{ flex: 1 }} />
        <button type="button" className="secondary" style={small} onClick={() => (inTab ? inTab.onClose() : window.close())}>
          {t('common.close')}
        </button>
        {isExisting && dirty && (
          <button type="button" className="secondary" style={small} onClick={() => setSettings(baseline)}>
            {t('common.discardChanges')}
          </button>
        )}
        {isExisting ? (
          <button type="button" style={small} disabled={!dirty} onClick={() => handleSave(analysisName)}>
            {dirty ? t('analysis.update') : t('analysis.saved')}
          </button>
        ) : (
          <button type="button" style={small} onClick={() => setSaveName('')}>{t('analysis.save')}</button>
        )}
        <div style={{ width: 36, flexShrink: 0 }} />
      </div>

      {saveName !== null && (
        <div className="modal-overlay">
          <form
            className="modal"
            onSubmit={(e) => { e.preventDefault(); handleSave(saveName.trim() || t('common.untitled')) }}
            onKeyDown={(e) => { if (e.key === 'Escape') setSaveName(null) }}
          >
            <h2>{t('analysis.save')}</h2>
            <input
              autoFocus
              type="text"
              value={saveName}
              placeholder={t('analysis.namePlaceholder')}
              aria-label={t('analysis.namePlaceholder')}
              style={{ width: '100%' }}
              onChange={(e) => setSaveName(e.target.value)}
            />
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => setSaveName(null)}>{t('common.cancel')}</button>
              <button type="submit">{t('common.save')}</button>
            </div>
          </form>
        </div>
      )}

      <section className="labiia-clustering">
        <DocumentsSection data={data} filter={settings.docFilter} onChange={(docFilter) => change({ docFilter })} filteredSourceGuids={result.sourceGuids} />
        <div className="analysis-section">
          <div className="labiia-cluster-controls">
            <ManualSelectButton
              data={data}
              kinds={['code']}
              label={t('labiia.clustering.chooseCodes')}
              onPicked={({ code }) => setSettings((s) => ({ ...s, selectedCodes: [...new Set([...s.selectedCodes, ...(code ?? []).map(({ guid }) => guid)])] }))}
            />
            {chosen.length > 0 && (
              <button type="button" className="secondary" onClick={() => change({ selectedCodes: [] })}>{t('labiia.clustering.clearCodes')}</button>
            )}
            {check('includeSubcodes', t('labiia.clustering.includeSubcodes'))}
          </div>
          {chosen.length > 0 && (
            <ul className="labiia-cluster-codes">
              {chosen.map((guid) => (
                <li key={guid}>
                  <button
                    type="button"
                    className="secondary"
                    title={t('labiia.clustering.removeCode', { name: nameOf(guid) })}
                    aria-label={t('labiia.clustering.removeCode', { name: nameOf(guid) })}
                    onClick={() => change({ selectedCodes: settings.selectedCodes.filter((c) => c !== guid) })}
                  >
                    {nameOf(guid)} ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {read.hierarchyOverlaps.length > 0 && (
            <p role="status" className="labiia-cluster-notice">
              {t('labiia.patterns.parentAndChild', { pairs: read.hierarchyOverlaps.map((o) => `${nameOf(o.ancestorGuid)} → ${nameOf(o.descendantGuid)}`).join(', ') })}
            </p>
          )}
          <div className="labiia-cluster-controls">
            <label>
              {t('labiia.patterns.unit')}
              <select value={settings.unit} onChange={(e) => change({ unit: e.target.value as PatternUnit })}>
                <option value="document">{t('labiia.patterns.unitDocument')}</option>
                {hasCases && <option value="case">{t('labiia.patterns.unitCase')}</option>}
              </select>
            </label>
            <label>
              {t('labiia.patterns.mode')}
              <select value={settings.mode} onChange={(e) => change({ mode: e.target.value as PatternMode })}>
                <option value="exact">{t('labiia.patterns.modeExact')}</option>
                <option value="contains">{t('labiia.patterns.modeContains')}</option>
              </select>
            </label>
            {settings.unit === 'document' && hasSurvey && check('respondents', t('labiia.patterns.respondents'))}
          </div>
          <div className="labiia-cluster-controls">
            {check('showNone', t('labiia.patterns.showNone'))}
            {check('includeUncoded', t('labiia.patterns.includeUncoded'))}
          </div>
          <p>{t(settings.unit === 'case' ? 'labiia.patterns.caseHelp' : 'labiia.patterns.documentHelp')}</p>

          {chosen.length === 0 ? (
            <p>{t('labiia.patterns.chooseFirst')}</p>
          ) : (
            <>
              <ul className="labiia-patterns-notices" role="status">
                {patternNotices(settings, result).map((n) => <li key={n}>{n}</li>)}
              </ul>
              <div className="labiia-patterns-table">
                <GridView
                  key={i18n.language}
                  rows={found.patterns}
                  columns={columns}
                  rowKey={(p) => p.key}
                  state={grid}
                  onStateChange={setGrid}
                  isLink={(_, c) => c.id === 'pattern'}
                  onOpenRow={(p) => setPicked(p.key)}
                  label={title}
                  emptyText={t('labiia.patterns.nothing')}
                  toolbar={
                    <ExportTableButton
                      className="secondary labiia-grid-button"
                      disabled={found.patterns.length === 0}
                      getTable={() => ({ rows: found.patterns, columns, title: `${title} · ${unitsHeading(settings)}`, fileName: analysisName || title })}
                    />
                  }
                />
              </div>
            </>
          )}
        </div>
        {pattern && (
          <PatternMembers key={pattern.key} pattern={pattern} name={patternName(pattern, nameOf)} units={members} onOpen={(u) => openMember(pattern, u)} />
        )}
      </section>
    </div>
  )
}
