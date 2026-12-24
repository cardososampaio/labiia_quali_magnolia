/** The result of a dictionary analysis: the table, the passages with their review, and the terms. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { formatNumber } from '../../i18n'
import { SegmentedControl } from '../../components/Analysis/SegmentedControl'
import { useDocumentStore } from '../../stores/document-store'
import { useSurveyViewStore } from '../../stores/survey-view-store'
import type { GridState } from '../tables/columns'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import { applyGridState, visibleColumns } from '../tables/grid-model'
import { CodeDialog } from './CodeDialog'
import { matrixRows, termRows, type Decision, type Decisions, type DictionaryResult, type MatrixRow, type TermRow } from './run'
import {
  MEASURES, categoryOfColumn, matrixColumns, passageColumns, passageRows, termColumns,
  type Measure, type PassageRow
} from './tables'

type View = 'table' | 'passages' | 'terms'
const VIEWS: readonly View[] = ['table', 'passages', 'terms']
const NO_LOOK: GridState = { columnIds: [], sort: [], filters: {} }
const rowId = (row: { id: string }): string => row.id

export function openPassage(row: Pick<PassageRow, 'sourceGuid' | 'start' | 'end' | 'respondent' | 'question'>): void {
  if (row.respondent && row.question) {
    const view = useSurveyViewStore.getState()
    view.setView(row.sourceGuid, 'respondent', row.respondent.id)
    view.setScrollTarget({ surveyGuid: row.sourceGuid, respondentId: row.respondent.id, questionId: row.question.id })
  }
  useDocumentStore.getState().viewDocumentAt(row.sourceGuid, row.start, row.end)
}

export function DictionaryResults({ result, data, unit, measure, onMeasure, decisions, onDecide, stale, name }: {
  result: DictionaryResult
  data: AnalysisInitData
  unit: string
  measure: Measure
  onMeasure: (measure: Measure) => void
  decisions: Decisions
  /** `null` puts the places back among those to review. */
  onDecide: (keys: readonly string[], decision: Decision | null) => void
  /** The texts or the dictionary are no longer those of the result. */
  stale: boolean
  name: string
}) {
  const { t, i18n } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const [view, setView] = useState<View>('table')
  const [looks, setLooks] = useState<Record<View, GridState>>({ table: NO_LOOK, passages: NO_LOOK, terms: NO_LOOK })
  /** The cell of the table whose passages are being seen. */
  const [only, setOnly] = useState<{ unit: string; category?: string } | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [coding, setCoding] = useState(false)
  const [message, setMessage] = useState('')
  const language = i18n.language

  const counts = useMemo(() => {
    let accepted = 0
    let excluded = 0
    for (const o of result.occurrences) {
      if (decisions[o.key] === 'accepted') accepted++
      else if (decisions[o.key] === 'excluded') excluded++
    }
    return { accepted, excluded, pending: result.occurrences.length - accepted - excluded }
  }, [result, decisions])
  const reviewed = counts.excluded > 0
  const withAny = useMemo(() => new Set(result.occurrences.flatMap((o) => o.units)).size, [result])

  // The headings follow the interface's language.
  /* eslint-disable react-hooks/exhaustive-deps */
  const tableColumns = useMemo(() => matrixColumns(result, measure, reviewed), [result, measure, reviewed, language])
  const table = useMemo(() => matrixRows(result, decisions), [result, decisions])
  const placeColumns = useMemo(() => passageColumns(result, unit), [result, unit, language])
  const places = useMemo(() => passageRows(result, decisions, data.surveyEntityLabels), [result, decisions, data.surveyEntityLabels, language])
  const wordColumns = useMemo(() => termColumns(reviewed), [reviewed, language])
  const terms = useMemo(() => termRows(result, decisions), [result, decisions])
  /* eslint-enable react-hooks/exhaustive-deps */

  // A new run may bring other categories: columns nobody chose are all shown.
  const lookOf = (which: View, columns: { id: string }[]): GridState => {
    const look = looks[which]
    const chosen = look.columnIds.filter((id) => columns.some((c) => c.id === id))
    return chosen.length ? { ...look, columnIds: chosen } : { ...look, columnIds: columns.map((c) => c.id) }
  }
  const setLook = (which: View, columns: { id: string }[]) => (next: GridState): void => {
    // While every column is shown in its order, there is no choice to keep.
    const all = columns.map((c) => c.id).join('\n') === next.columnIds.join('\n')
    setLooks((old) => ({ ...old, [which]: all ? { ...next, columnIds: [] } : next }))
  }

  const seen = useMemo(() => {
    if (!only) return places
    const at = result.units.findIndex((u) => u.id === only.unit)
    return places.filter((p) => p.units.includes(at) && (only.category === undefined || result.categories[p.category].id === only.category))
  }, [places, only, result])
  const placesLook = lookOf('passages', placeColumns)
  const listed = useMemo(
    () => (view === 'passages' ? applyGridState(seen, placeColumns, placesLook, language) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- which columns are shown doesn't change the rows
    [view, seen, placeColumns, looks.passages.filters, looks.passages.sort, language]
  )
  const chosen = useMemo(() => listed.filter((r) => selected.has(r.id)), [listed, selected])
  const acting = chosen.length ? chosen : listed

  const openCell = (row: MatrixRow, columnId: string): void => {
    const category = categoryOfColumn(columnId)
    setOnly({ unit: row.id, ...(category === undefined ? {} : { category: result.categories[category].id }) })
    setSelected(new Set())
    setLooks((old) => ({ ...old, passages: { ...old.passages, filters: {} } }))
    setView('passages')
  }
  const isNumber = (row: MatrixRow, columnId: string): boolean => {
    const category = categoryOfColumn(columnId)
    return category !== undefined ? row.cells[category].found > 0 : (columnId === 'total' || columnId === 'found') && row.total.found > 0
  }

  const decide = (decision: Decision | null): void => onDecide(acting.map((r) => r.key), decision)
  const label = (action: string): string => tt(`review.${action}${chosen.length ? 'Selected' : 'Listed'}`, { count: acting.length })
  const onlyName = only && [
    result.units.find((u) => u.id === only.unit)?.label,
    only.category === undefined ? undefined : result.categories.find((c) => c.id === only.category)?.name || tt('unnamed')
  ].filter(Boolean).join(' · ')
  const title = name || tt('label')

  return (
    <>
      <p role="status" className="labiia-dictionary-summary">
        {tt('summary', { count: result.occurrences.length, found: formatNumber(result.occurrences.length), texts: withAny, of: result.units.length })}
        {result.occurrences.length > 0 && <> · {tt('reviewed', { accepted: counts.accepted, excluded: counts.excluded, pending: counts.pending })}</>}
      </p>
      <div className="labiia-cluster-controls">
        <SegmentedControl<View> label={tt('view.label')} value={view} onChange={setView} options={VIEWS.map((value) => ({ value, label: tt(`view.${value}`) }))} />
        {view === 'table' && (
          <label>
            {tt('measure.title')}
            <select value={measure} onChange={(e) => onMeasure(e.target.value as Measure)}>
              {MEASURES.map((m) => <option key={m} value={m}>{tt(`measure.${m}`)}</option>)}
            </select>
          </label>
        )}
        {/* What is coded is what is seen now: a result of other texts could mark the wrong places. */}
        <button type="button" disabled={stale || !result.occurrences.length} title={stale ? tt('staleCode') : undefined} onClick={() => { setMessage(''); setCoding(true) }}>
          {tt('code.open')}
        </button>
        {message && <span role="status">{message}</span>}
      </div>

      {view === 'table' && (
        <>
          <p className="lex-muted">{tt(`measureHelp.${measure}`)} {tt('tableHelp')}</p>
          <div className="labiia-dictionary-grid">
            <GridView<MatrixRow>
              key={`table ${language}`}
              rows={table}
              columns={tableColumns}
              rowKey={rowId}
              state={lookOf('table', tableColumns)}
              onStateChange={setLook('table', tableColumns)}
              isLink={(row, column) => isNumber(row, column.id)}
              onOpenRow={(row, column) => { if (isNumber(row, column.id)) openCell(row, column.id) }}
              label={title}
              emptyText={tt('nothing')}
              toolbar={
                <ExportTableButton
                  className="secondary labiia-grid-button"
                  getTable={() => {
                    const state = lookOf('table', tableColumns)
                    return { rows: applyGridState(table, tableColumns, state, language), columns: visibleColumns(tableColumns, state.columnIds), title }
                  }}
                />
              }
            />
          </div>
        </>
      )}

      {view === 'passages' && (
        <>
          <div className="labiia-cluster-controls labiia-dictionary-review">
            <button type="button" className="secondary" disabled={!acting.length} onClick={() => decide('accepted')}>{label('accept')}</button>
            <button type="button" className="secondary" disabled={!acting.length} onClick={() => decide('excluded')}>{label('exclude')}</button>
            <button type="button" className="secondary" disabled={!acting.some((r) => r.decision)} onClick={() => decide(null)}>{label('clear')}</button>
            <button type="button" className="secondary" disabled={chosen.length !== 1} title={tt('review.openHelp')} onClick={() => openPassage(chosen[0])}>{tt('review.open')}</button>
            {only && (
              <span className="lex-chip">
                {tt('onlyOf', { name: onlyName })}
                <button type="button" className="lex-chip-x" title={tt('showAll')} aria-label={tt('showAll')} onClick={() => setOnly(null)}>×</button>
              </span>
            )}
          </div>
          <p className="lex-muted">{tt('passagesHelp')}</p>
          <div className="labiia-dictionary-grid">
            <GridView<PassageRow>
              key={`passages ${language}`}
              rows={seen}
              columns={placeColumns}
              rowKey={rowId}
              state={placesLook}
              onStateChange={setLook('passages', placeColumns)}
              selectedKeys={selected}
              onSelectionChange={setSelected}
              onOpenRow={openPassage}
              label={tt('view.passages')}
              emptyText={tt('noPassages')}
              toolbar={
                <ExportTableButton
                  className="secondary labiia-grid-button"
                  getTable={() => ({ rows: listed, columns: visibleColumns(placeColumns, placesLook.columnIds), title: `${title} - ${tt('view.passages')}` })}
                />
              }
            />
          </div>
        </>
      )}

      {view === 'terms' && (
        <div className="labiia-dictionary-grid">
          <GridView<TermRow>
            key={`terms ${language}`}
            rows={terms}
            columns={wordColumns}
            rowKey={rowId}
            state={lookOf('terms', wordColumns)}
            onStateChange={setLook('terms', wordColumns)}
            label={tt('view.terms')}
            emptyText={tt('nothing')}
            toolbar={
              <ExportTableButton
                className="secondary labiia-grid-button"
                getTable={(mask) => {
                  const state = lookOf('terms', wordColumns)
                  // A form found only in a hidden passage is part of what is hidden.
                  const rows = mask
                    ? termRows(result, decisions, (o) => mask.text({ sourceGuid: o.sourceGuid, cell: o.cell }, o.match, o.start) === o.match)
                    : terms
                  return { rows: applyGridState(rows, wordColumns, state, language), columns: visibleColumns(wordColumns, state.columnIds), title: `${title} - ${tt('view.terms')}` }
                }}
              />
            }
          />
        </div>
      )}

      {coding && (
        <CodeDialog
          result={result}
          decisions={decisions}
          data={data}
          onClose={() => setCoding(false)}
          onDone={(done) => { setCoding(false); setMessage(tt('code.done', { count: done.passages, codes: done.codes })) }}
        />
      )}
    </>
  )
}
