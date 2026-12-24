/**
 * Query results as a table, and the controls that lead to it: "List" or
 * "Table" and "Export" (Excel, Word, CSV). The pane and the popped-out window
 * use the same ones; each gives them the rows.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { GridView } from './GridView'
import { ExportTableButton } from './ExportTableButton'
import { isConcordance, type KwicWord, type QueryTableData } from './segment-columns'
import type { SegmentRow } from './segment-rows'
import { exportedTable, keepGridState, tableColumns, tableView, useQueryTableState, type ResultsMode } from './query-table-state'

interface ControlsProps {
  disabled?: boolean
  /** The export's title: the query's name. */
  title: string
  /** The rows of every result, asked for when exporting. */
  getData: () => QueryTableData
  onModeChange?: (mode: ResultsMode) => void
  /** The person is about to export: rows that have to be sent for can be asked now. */
  onExportIntent?: () => void
}

export function QueryViewControls({ disabled, title, getData, onModeChange, onExportIntent }: ControlsProps) {
  const { t } = useTranslation()
  const mode = useQueryTableState((s) => s.mode)
  const latest = useRef(getData)
  latest.current = getData
  const choose = (next: ResultsMode): void => {
    useQueryTableState.getState().setMode(next)
    onModeChange?.(next)
  }
  return (
    <>
      <div className="segmented labiia-results-view" role="group" aria-label={t('labiia.tables.view')}>
        {(['list', 'table'] as const).map((m) => (
          <button key={m} type="button" className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => choose(m)}>
            {t(m === 'list' ? 'labiia.tables.viewList' : 'labiia.tables.viewTable')}
          </button>
        ))}
      </div>
      <span className="labiia-results-export" onPointerEnter={onExportIntent} onFocus={onExportIntent}>
        <ExportTableButton
          disabled={disabled}
          getTable={() => ({ ...exportedTable(latest.current()), title })}
        />
      </span>
    </>
  )
}

interface TableProps {
  /** Undefined while the popped-out window waits for the rows. */
  data: QueryTableData | undefined
  /** Which query these are the results of. */
  queryKey: string
  /** Open the result at this place of the results. */
  onOpen: (index: number) => void
  /** A document whose results to bring into view (asked by the Results Map). */
  reveal?: { guid: string; seq: number } | null
  missingDocuments?: number
}

const rowKey = (r: SegmentRow): string => r.id

export function QueryResultsTable({ data, queryKey, onOpen, reveal, missingDocuments }: TableProps) {
  const { t } = useTranslation()
  useEffect(() => useQueryTableState.getState().forQuery(queryKey), [queryKey])
  if (!data) return <div className="labiia-grid-empty">{t('results.loading')}</div>
  return (
    <div className="labiia-table-host">
      {!!missingDocuments && <div className="labiia-table-notice">{t('results.missingDocs', { count: missingDocuments })}</div>}
      <ResultsGrid data={data} onOpen={onOpen} reveal={reveal} />
    </div>
  )
}

function ResultsGrid({ data, onOpen, reveal }: { data: QueryTableData; onOpen: (index: number) => void; reveal?: TableProps['reveal'] }) {
  const { t, i18n } = useTranslation()
  const s = useQueryTableState()
  const concordance = s.concordance && isConcordance(data.rows)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the headings are in the interface language
  const columns = useMemo(() => tableColumns(data, concordance, s.kwicWord), [data, concordance, s.kwicWord, i18n.language])
  const view = tableView(data, s, columns)
  const indexOf = useMemo(() => new Map(data.rows.map((r, i) => [r.id, i])), [data])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a request is the same while its number is
  const revealed = useMemo(() => reveal && { match: (r: SegmentRow) => r.sourceGuid === reveal.guid, seq: reveal.seq }, [reveal?.guid, reveal?.seq])

  const sorted = view.concordance ? s.kwicSort[0]?.columnId : undefined
  const orderValue = sorted === 'left' || sorted === 'right' ? `${sorted}:${s.kwicWord}` : ''

  return (
    <GridView
      rows={data.rows}
      columns={view.columns}
      rowKey={rowKey}
      state={view.state}
      onStateChange={(next) => keepGridState(view, next)}
      onOpenRow={(row) => onOpen(indexOf.get(row.id)!)}
      label={t(view.concordance ? 'labiia.tables.concordance' : 'labiia.tables.resultsTable')}
      emptyText={t('results.noMatches')}
      reveal={revealed}
      toolbar={view.concordanceOffered && (
        <>
          <button
            type="button"
            className="secondary labiia-grid-button"
            aria-pressed={view.concordance}
            title={t('labiia.tables.concordanceHint')}
            onClick={() => s.set({ concordance: !view.concordance })}
          >
            {t('labiia.tables.concordance')}
          </button>
          {view.concordance && (
            <select
              aria-label={t('labiia.tables.orderByWord')}
              value={orderValue}
              onChange={(e) => {
                const [side, word] = e.target.value.split(':')
                s.set(side
                  ? { kwicWord: Number(word) as KwicWord, kwicSort: [{ columnId: side, descending: false }] }
                  : { kwicSort: [] })
              }}
            >
              <option value="">{t('labiia.tables.orderDocument')}</option>
              {(['right', 'left'] as const).flatMap((side) => ([1, 2, 3] as const).map((word) => (
                <option key={`${side}:${word}`} value={`${side}:${word}`}>
                  {t(`labiia.tables.order.${side}${word}`)}
                </option>
              )))}
            </select>
          )}
        </>
      )}
    />
  )
}
