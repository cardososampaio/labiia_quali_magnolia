/**
 * Analyses → Codes → New codes per document: the figure and the table of
 * model.ts, with the documents filter every analysis has.
 */
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { Icon, faChartSimple } from '../../components/Icon'
import { EditableTitleSuffix } from '../../components/EditableTitleSuffix'
import { DocumentsSection } from '../../components/Analysis/DocumentsSection'
import { documentFilterFromConfig } from '../../components/Analysis/documents-filter'
import { applySurveyCellScope, filteredSourcesOf } from '../../components/Analysis/analysis-helpers'
import { useLiveAnalysisData } from '../../components/Analysis/use-live-analysis-data'
import type { DocumentFilterState } from '../../components/DocumentSelector/DocumentSelector'
import { useToolDirtyState } from '../../hooks/use-tool-dirty-state'
import { useRegisterToolSave } from '../../hooks/use-register-tool-save'
import { useAnalysisTabsStore } from '../../stores/analysis-tabs-store'
import { generateGuid } from '../../utils/guid'
import { renameSavedAnalysis } from '../../utils/rename-saved-analysis'
import { reportExportFailure } from '../../utils/report-export-failure'
import { useThemeSvgColors } from '../../utils/use-theme-svg-colors'
import type { GridState } from '../tables/columns'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import { buildNewCodesSvg, PRINT_COLORS } from './chart'
import { chartWords, newCodesColumns } from './columns'
import { computeNewCodes, type NewCodesRow } from './model'
import '../clustering/clustering.css'
import './new-codes.css'

export interface SavedNewCodesConfig {
  docFilter?: DocumentFilterState
  guid?: string
  name?: string
}

interface InTabProps {
  onClose: () => void
  onSaved: (savedGuid: string, name: string) => void
  onDirtyChange?: (dirty: boolean) => void
  tabId?: string
}

const rowKey = (row: NewCodesRow): string => row.sourceGuid

export function NewCodesTab({ data: snapshot, savedConfig, inTab }: {
  data: AnalysisInitData
  savedConfig?: SavedNewCodesConfig
  inTab?: InTabProps
}) {
  const { t, i18n } = useTranslation()
  const live = useLiveAnalysisData()
  const themeColors = useThemeSvgColors()
  const [filter, setFilter] = useState<DocumentFilterState>(() => documentFilterFromConfig(savedConfig))
  const [analysisGuid] = useState(savedConfig?.guid ?? generateGuid())
  const [analysisName, setAnalysisName] = useState(savedConfig?.name ?? '')
  const [saveName, setSaveName] = useState<string | null>(null)
  const isExisting = !!savedConfig?.guid

  const currentConfig = useMemo(() => ({ docFilter: filter }), [filter])
  const [initialBaseline] = useState(() => ({ docFilter: documentFilterFromConfig(savedConfig) }))
  const { dirty, baseline, setBaseline } = useToolDirtyState(currentConfig, initialBaseline, inTab)

  // An unsaved tab is restored with the project.
  useEffect(() => {
    if (!isExisting && inTab?.tabId) useAnalysisTabsStore.getState().setConfig(inTab.tabId, currentConfig)
  }, [currentConfig, isExisting, inTab?.tabId])

  const handleRename = useCallback((name: string) => {
    setAnalysisName(name)
    renameSavedAnalysis(analysisGuid, name)
    inTab?.onSaved('', name)
  }, [analysisGuid, inTab])

  const handleSave = useCallback((name: string) => {
    setAnalysisName(name)
    setSaveName(null)
    window.api.sendAnalysisAction('save-analysis', { guid: analysisGuid, toolType: 'new-codes', name, config: currentConfig })
    setBaseline(currentConfig)
    if (inTab) inTab.onSaved(analysisGuid, name)
    else window.setTimeout(() => window.close(), 200)
  }, [analysisGuid, currentConfig, inTab, setBaseline])

  useRegisterToolSave(inTab?.tabId, () => {
    if (isExisting) {
      handleSave(analysisName)
      return true
    }
    setSaveName('')
    return false
  })

  const data = useMemo(() => ({ ...snapshot, ...live }), [snapshot, live])
  const scoped = useMemo(() => applySurveyCellScope(data, filter), [data, filter])
  const sources = useMemo(() => filteredSourcesOf(data, filter), [data, filter])
  const result = useMemo(() => computeNewCodes(scoped, sources, i18n.language), [scoped, sources, i18n.language])

  // The words follow the interface's language.
  const columns = useMemo(() => newCodesColumns(), [i18n.language]) // eslint-disable-line react-hooks/exhaustive-deps
  const words = useMemo(() => chartWords(), [i18n.language]) // eslint-disable-line react-hooks/exhaustive-deps
  const [grid, setGrid] = useState<GridState>(() => ({ columnIds: newCodesColumns().map((c) => c.id), sort: [], filters: {} }))
  const [reveal, setReveal] = useState<{ match: (row: NewCodesRow) => boolean; seq: number } | null>(null)

  const chart = useMemo(
    () => buildNewCodesSvg(result, { text: themeColors.textPrimary, muted: themeColors.textMuted, grid: themeColors.borderColor }, words),
    [result, themeColors, words]
  )

  /** A document clicked in the figure is shown in the table. */
  const onChartClick = (e: MouseEvent): void => {
    const at = (e.target as Element).getAttribute('data-row')
    const row = at === null ? undefined : result.rows[Number(at)]
    if (row) setReveal((old) => ({ match: (r) => r.sourceGuid === row.sourceGuid, seq: (old?.seq ?? 0) + 1 }))
  }

  const exportFigure = (): void => {
    window.api.exportSvg(buildNewCodesSvg(result, PRINT_COLORS, words, '#ffffff'), 'new-codes.svg').catch(reportExportFailure)
  }

  const small = { fontSize: 11, padding: '4px 14px' }
  const title = t('labiia.newCodes.label')

  return (
    <div className="labiia-clustering-shell">
      <div className="labiia-clustering-header">
        <h2>
          <Icon icon={faChartSimple} className="analysis-header-icon" style={{ fontSize: 16 }} />
          {title}{isExisting ? ':' : ''}
          {isExisting && <EditableTitleSuffix name={analysisName} onRename={handleRename} />}
        </h2>
        <div style={{ flex: 1 }} />
        <button type="button" className="secondary" style={small} onClick={() => (inTab ? inTab.onClose() : window.close())}>
          {t('common.close')}
        </button>
        {isExisting && dirty && (
          <button type="button" className="secondary" style={small} onClick={() => setFilter(baseline.docFilter)}>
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
        <DocumentsSection data={data} filter={filter} onChange={setFilter} filteredSourceGuids={sources} />
        <div className="analysis-section">
          <p className="labiia-newcodes-notice">{t('labiia.newCodes.help')} <strong>{t('labiia.newCodes.notSaturation')}</strong></p>
          {result.undatedDocuments > 0 && (
            <p role="status" className="labiia-cluster-notice">{t('labiia.newCodes.undatedNotice', { count: result.undatedDocuments })}</p>
          )}
          {result.uncodedDocuments > 0 && (
            <p role="status" className="labiia-newcodes-notice">{t('labiia.newCodes.uncodedNotice', { count: result.uncodedDocuments })}</p>
          )}
          {result.rows.length === 0 ? (
            <p>{t('labiia.newCodes.nothing')}</p>
          ) : (
            <>
              <div className="labiia-cluster-controls">
                <button type="button" className="secondary" onClick={exportFigure}>{t('analysis.exportSvg')}</button>
              </div>
              <div
                className="labiia-newcodes-chart"
                role="img"
                aria-label={t('labiia.newCodes.figure', { codes: result.codeCount, documents: result.rows.length })}
                onClick={onChartClick}
                // Built by chart.ts, which escapes every name.
                dangerouslySetInnerHTML={{ __html: chart }}
              />
              <div className="labiia-newcodes-table">
                <GridView
                  key={i18n.language}
                  rows={result.rows}
                  columns={columns}
                  rowKey={rowKey}
                  state={grid}
                  onStateChange={setGrid}
                  label={title}
                  emptyText={t('labiia.newCodes.nothing')}
                  reveal={reveal}
                  toolbar={
                    <ExportTableButton
                      className="secondary labiia-grid-button"
                      getTable={() => ({ rows: result.rows, columns, title, fileName: analysisName || title })}
                    />
                  }
                />
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
