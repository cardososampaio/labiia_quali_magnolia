/**
 * Lexical analyses → Dictionary: what to read, the dictionary, and what was
 * found. The result is made when asked for, and again when a saved analysis
 * that had one is opened; a notice says when it no longer matches the texts
 * or the dictionary.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { Icon, faBook } from '../../components/Icon'
import { EditableTitleSuffix } from '../../components/EditableTitleSuffix'
import { DocumentsSection } from '../../components/Analysis/DocumentsSection'
import { SegmentedControl } from '../../components/Analysis/SegmentedControl'
import { filteredSourcesOf } from '../../components/Analysis/analysis-helpers'
import { useLiveAnalysisData } from '../../components/Analysis/use-live-analysis-data'
import { useToolDirtyState } from '../../hooks/use-tool-dirty-state'
import { useRegisterToolSave } from '../../hooks/use-register-tool-save'
import { useAnalysisTabsStore } from '../../stores/analysis-tabs-store'
import { errorMessage } from '../../utils/error-message'
import { generateGuid } from '../../utils/guid'
import { renameSavedAnalysis } from '../../utils/rename-saved-analysis'
import '../../components/Lexical/Lexical.css'
import '../clustering/clustering.css'
import './dictionary.css'
import { configOf, unitsOf, type DictionaryConfig, type SavedDictionaryConfig } from './config'
import { DictionaryEditor } from './DictionaryEditor'
import { DictionaryResults } from './DictionaryResults'
import { compileDictionary } from './model'
import { readDocuments, type DictionaryUnit } from './reading'
import { runDictionaryInSteps, signatureOf, type Decision, type DictionaryResult } from './run'

interface InTabProps {
  onClose: () => void
  onSaved: (savedGuid: string, name: string) => void
  onDirtyChange?: (dirty: boolean) => void
  tabId?: string
}

export function DictionaryTab({ data: snapshot, savedConfig, inTab }: {
  data: AnalysisInitData
  savedConfig?: SavedDictionaryConfig
  inTab?: InTabProps
}) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const live = useLiveAnalysisData()
  const [config, setConfig] = useState<DictionaryConfig>(() => configOf(savedConfig))
  const [analysisGuid] = useState(savedConfig?.guid ?? generateGuid())
  const [analysisName, setAnalysisName] = useState(savedConfig?.name ?? '')
  const [saveName, setSaveName] = useState<string | null>(null)
  const isExisting = !!savedConfig?.guid
  const change = useCallback((part: Partial<DictionaryConfig>) => setConfig((c) => ({ ...c, ...part })), [])

  const [initialBaseline] = useState(config)
  const { dirty, baseline, setBaseline } = useToolDirtyState(config, initialBaseline, inTab)

  // An unsaved tab is restored with the project.
  useEffect(() => {
    if (!isExisting && inTab?.tabId) useAnalysisTabsStore.getState().setConfig(inTab.tabId, config as unknown as Record<string, unknown>)
  }, [config, isExisting, inTab?.tabId])

  const handleRename = useCallback((name: string) => {
    setAnalysisName(name)
    renameSavedAnalysis(analysisGuid, name)
    inTab?.onSaved('', name)
  }, [analysisGuid, inTab])

  const handleSave = useCallback((name: string) => {
    setAnalysisName(name)
    setSaveName(null)
    window.api.sendAnalysisAction('save-analysis', { guid: analysisGuid, toolType: 'dictionary', name, config })
    setBaseline(config)
    if (inTab) inTab.onSaved(analysisGuid, name)
    else window.setTimeout(() => window.close(), 200)
  }, [analysisGuid, config, inTab, setBaseline])

  useRegisterToolSave(inTab?.tabId, () => {
    if (isExisting) {
      handleSave(analysisName)
      return true
    }
    setSaveName('')
    return false
  })

  // ── What is read ──
  const data = useMemo(() => ({ ...snapshot, ...live }), [snapshot, live])
  const { docFilter, unit, participantsOnly, ignoreLabels, dictionary, options } = config
  const sources = useMemo(() => filteredSourcesOf(data, docFilter), [data, docFilter])
  const reading = useMemo(() => readDocuments(data, docFilter, { unit, participantsOnly, ignoreLabels }), [data, docFilter, unit, participantsOnly, ignoreLabels])
  const units = useMemo(() => [...new Set([...unitsOf(data), unit])], [data, unit])
  const hasCases = !!data.labiia?.cases.length
  // Typing goes ahead of checking what changed.
  const settled = useDeferredValue(dictionary)
  const signature = useMemo(() => signatureOf(reading, settled, options), [reading, settled, options])
  const searchable = useMemo(() => compileDictionary(settled, options.ignoreAccents).patterns.length > 0, [settled, options.ignoreAccents])

  // ── Running ──
  const [result, setResult] = useState<DictionaryResult | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [changedSince, setChangedSince] = useState(false)
  const stop = useRef<(() => void) | null>(null)

  const run = useCallback(async (opening?: string): Promise<void> => {
    stop.current?.()
    let over = false
    stop.current = () => { over = true; setProgress(null) }
    setError('')
    setProgress({ done: 0, total: reading.texts.length })
    try {
      const found = await runDictionaryInSteps(reading, dictionary, options, {
        cancelled: () => over, onProgress: (done, total) => { if (!over) setProgress({ done, total }) }
      })
      if (!found || over) return
      setResult(found)
      setChangedSince(opening !== undefined && found.signature !== opening)
      // Opening a saved analysis is not a change to it.
      if (opening === undefined) change({ signature: found.signature })
    } catch (e) {
      if (!over) setError(errorMessage(e))
    }
    if (!over) setProgress(null)
  }, [reading, dictionary, options, change])

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    if (config.signature) void run(config.signature)
  }, [config.signature, run])
  // Taken off the screen, it stops; put back, it counts again.
  useEffect(() => () => { stop.current?.(); opened.current = false }, [])

  const stale = !!result && result.signature !== signature
  const decide = useCallback((keys: readonly string[], decision: Decision | null) => setConfig((c) => {
    const decisions = { ...c.decisions }
    for (const key of keys) { if (decision) decisions[key] = decision; else delete decisions[key] }
    return { ...c, decisions }
  }), [])

  const small = { fontSize: 11, padding: '4px 14px' }
  const option = (checked: boolean, label: string, help: string, onChange: (on: boolean) => void) => (
    <label className="labiia-dictionary-check" title={help}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )

  return (
    <div className="labiia-clustering-shell">
      <div className="labiia-clustering-header">
        <h2>
          <Icon icon={faBook} className="analysis-header-icon" style={{ fontSize: 16 }} />
          {tt('label')}{isExisting ? ':' : ''}
          {isExisting && <EditableTitleSuffix name={analysisName} onRename={handleRename} />}
        </h2>
        <div style={{ flex: 1 }} />
        <button type="button" className="secondary" style={small} onClick={() => (inTab ? inTab.onClose() : window.close())}>{t('common.close')}</button>
        {isExisting && dirty && (
          <button type="button" className="secondary" style={small} onClick={() => setConfig(baseline)}>{t('common.discardChanges')}</button>
        )}
        {isExisting ? (
          <button type="button" style={small} disabled={!dirty} onClick={() => handleSave(analysisName)}>{dirty ? t('analysis.update') : t('analysis.saved')}</button>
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

      <section className="labiia-clustering labiia-dictionary">
        <p className="labiia-dictionary-help">{tt('description')}</p>
        <DocumentsSection data={data} filter={docFilter} onChange={(next) => change({ docFilter: next })} filteredSourceGuids={sources} />

        <div className="analysis-section">
          <div className="labiia-cluster-controls">
            <span>{t('labiia.lexical.unit.title')}</span>
            <SegmentedControl<DictionaryUnit>
              label={t('labiia.lexical.unit.title')}
              value={unit}
              onChange={(next) => change({ unit: next })}
              options={units.map((value) => ({ value, label: t(`labiia.lexical.unit.${value}`) }))}
            />
            <span role="status" className="lex-muted">
              {t('labiia.lexical.unit.textsIn', { count: reading.units.length })}
              {reading.skipped > 0 && <> · {tt(unit === 'case' ? 'casesSkipped' : 'skipped', { count: reading.skipped })}</>}
            </span>
          </div>
          {(hasCases || participantsOnly || ignoreLabels) && <div className="labiia-cluster-controls">
            {(hasCases || participantsOnly) && option(!!participantsOnly, t('labiia.lexical.unit.participantsOnly'), t('labiia.lexical.unit.participantsOnlyHelp'), (on) => change({ participantsOnly: on }))}
            {(hasCases || ignoreLabels) && option(!!ignoreLabels, t('labiia.lexical.unit.ignoreLabels'), t('labiia.lexical.unit.ignoreLabelsHelp'), (on) => change({ ignoreLabels: on }))}
          </div>}
        </div>

        <div className="analysis-section">
          <h3>{tt('dictionary')}</h3>
          <DictionaryEditor dictionary={dictionary} ignoreAccents={options.ignoreAccents} name={analysisName || tt('dictionary')} onChange={(next) => change({ dictionary: next })} />
          <div className="labiia-dictionary-options">
            {option(options.ignoreAccents, tt('ignoreAccents'), tt('ignoreAccentsHelp'), (on) => change({ options: { ...options, ignoreAccents: on } }))}
            {options.ignoreAccents && <span className="lex-muted">{tt('ignoreAccentsHelp')}</span>}
            {option(options.longestOnly, tt('longestOnly'), tt('longestOnlyHelp'), (on) => change({ options: { ...options, longestOnly: on } }))}
            <span className="lex-muted">{tt('longestOnlyHelp')}</span>
          </div>
          <div className="labiia-cluster-controls">
            {progress ? (
              <>
                <span role="status">{tt('running', { done: progress.done, total: progress.total })}</span>
                <button type="button" className="secondary" onClick={() => stop.current?.()}>{t('common.cancel')}</button>
              </>
            ) : (
              <button type="button" className="lex-run" disabled={!searchable || !reading.units.length} onClick={() => void run()}>{tt(result ? 'runAgain' : 'run')}</button>
            )}
            {!searchable && <span className="lex-muted">{tt('nothingToSearch')}</span>}
          </div>
          {error && <p role="alert" className="lex-note lex-note-error">{error}</p>}
        </div>

        {result && (
          <div className="analysis-section">
            {stale && <p role="status" className="labiia-cluster-notice">{tt('stale')}</p>}
            {!stale && changedSince && <p role="status" className="labiia-cluster-notice">{tt('changedSince')}</p>}
            <DictionaryResults
              result={result}
              data={data}
              unit={unit}
              measure={config.measure}
              onMeasure={(measure) => change({ measure })}
              decisions={config.decisions}
              onDecide={decide}
              stale={stale}
              name={analysisName}
            />
          </div>
        )}
      </section>
    </div>
  )
}
