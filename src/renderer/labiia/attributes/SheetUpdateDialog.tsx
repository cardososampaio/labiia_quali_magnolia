/**
 * "Update with a spreadsheet": choose the file and how its rows find their
 * subjects, see every difference, then apply them all as one change.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { formatLocale, formatNumber } from '../../i18n'
import { errorMessage } from '../../utils/error-message'
import { GridView, displayValue } from '../tables/GridView'
import type { CellValue, ColumnDef, GridState } from '../tables/columns'
import { toGrid } from '../tabular-import/model'
import { readTable, releaseTable, type ReadTable } from '../tabular-import/reader'
import { applySheet } from './attribute-grid-actions'
import { beforeBulkChange } from '../snapshots/auto'
import type { GridAttribute, GridKind, GridLabels, GridSubject } from './attribute-grid-model'
import { guessMatch, planSheet, sheetColumns, type MatchBy, type SheetDiff } from './attribute-sheet'

interface Props {
  kind: GridKind
  subjects: GridSubject[]
  attributes: GridAttribute[]
  labels: GridLabels
  /** With how many values were changed, when any were. */
  onClose: (changed?: number) => void
}

const LISTED = 30
const diffKey = (d: SheetDiff): string => d.id

export function SheetUpdateDialog({ kind, subjects, attributes, labels, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.attributes.${key}`, params ?? {})

  const [file, setFile] = useState<{ name: string; token: string } | null>(null)
  const [sheet, setSheet] = useState<number | undefined>(undefined)
  const [table, setTable] = useState<ReadTable | null>(null)
  const [error, setError] = useState('')
  const [matchChoice, setMatch] = useState<{ column: number; by: MatchBy } | null>(null)
  /** Columns taken or left by the person; the others follow their default. */
  const [taken, setTaken] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [emptyClears, setEmptyClears] = useState(false)
  const [look, setLook] = useState<GridState>({ columnIds: ['subject', 'attribute', 'before', 'after', 'note'], sort: [], filters: {} })
  const token = useRef<string | null>(null)

  const keep = (next: string | null): void => {
    if (token.current) void releaseTable(token.current)
    token.current = next
  }
  useEffect(() => () => keep(null), [])

  const choose = async (): Promise<void> => {
    setError('')
    try {
      const picked = await window.api.importTextFile()
      if (!picked) return
      const files = Array.isArray(picked) ? picked : [picked]
      const found = files.find((f) => f.error === undefined && f.sheetToken)
      for (const f of files) if (f !== found && f.error === undefined && f.sheetToken) void releaseTable(f.sheetToken)
      if (!found || found.error !== undefined) {
        setError(files.find((f) => f.error !== undefined)?.error ?? tt('notASheet'))
        return
      }
      keep(found.sheetToken!)
      setTable(null)
      setSheet(undefined)
      setMatch(null)
      setTaken(new Map())
      setFile({ name: found.name, token: found.sheetToken! })
    } catch (e) {
      setError(tt('failed', { error: errorMessage(e) }))
    }
  }

  useEffect(() => {
    if (!file) return
    let stale = false
    readTable(file.token, sheet === undefined ? {} : { sheet }).then(
      (read) => { if (!stale) setTable(read) },
      (e) => { if (!stale) setError(tt('failed', { error: errorMessage(e) })) }
    )
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again for another file or sheet, not for new words
  }, [file, sheet])

  const grid = useMemo(
    () => (table ? toGrid(table.rows, 1, table.kind === 'workbook' ? 'xlsx' : 'csv') : null),
    [table]
  )
  const match = grid ? matchChoice ?? guessMatch(grid, kind) : null
  const candidates = useMemo(
    () => (grid && match ? sheetColumns(grid, match.column, attributes, kind) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `match` is made anew each time; its column is what counts
    [grid, match?.column, attributes, kind]
  )
  const isTaken = (index: number, known: boolean): boolean => taken.get(index) ?? known
  const plan = useMemo(() => (grid && match ? planSheet(grid, {
    kind, subjects, attributes, labels, emptyClears,
    matchColumn: match.column,
    matchBy: match.by,
    columns: candidates.filter((c) => isTaken(c.index, !!c.categoryGuid)),
    uiLanguage: formatLocale()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `match` by its parts; the kind comes with the candidates
  }) : null), [grid, match?.column, match?.by, candidates, taken, emptyClears, subjects, attributes, labels, i18n.language])

  const columns = useMemo((): ColumnDef<SheetDiff>[] => {
    const types = new Map(attributes.map((a) => [a.guid, a.type]))
    const shown = (diff: SheetDiff, value: CellValue): CellValue => {
      if (typeof value === 'number') return formatNumber(value, { useGrouping: false, maximumFractionDigits: 10 })
      return value !== null && types.get(diff.column.categoryGuid ?? '') === 'date' ? displayValue(value, 'date') : value
    }
    const column = (id: string, header: string, width: number, get: (d: SheetDiff) => CellValue): ColumnDef<SheetDiff> =>
      ({ id, header: () => header, get, kind: 'text', defaultVisible: true, width })
    return [
      column('subject', tt('subject'), 220, (d) => d.subject.name),
      column('attribute', tt('attribute'), 160, (d) => d.column.label),
      column('before', tt('before'), 180, (d) => shown(d, d.before)),
      column('after', tt('after'), 180, (d) => shown(d, d.after)),
      column('note', tt('note'), 180, (d) =>
        !d.column.categoryGuid ? tt('isNewAttribute') : d.change.kind === 'set' && d.change.newOptions.length ? tt('newInList') : null)
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` changes when `tt` would say something else
  }, [attributes, t, i18n.language])

  const listed = (items: string[]): string =>
    items.slice(0, LISTED).join(', ') + (items.length > LISTED ? '…' : '')

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="labiia-sheet-title"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' && !(e.target as HTMLElement).closest('.labiia-grid-columns')) onClose()
        }}
        style={dialogStyle}
      >
        <h2 id="labiia-sheet-title" style={{ margin: 0 }}>{tt(`sheetTitle_${kind}`)}</h2>
        <p style={noteStyle}>{tt('sheetIntro')}</p>
        <div style={barStyle}>
          <button type="button" className="secondary" autoFocus onClick={() => void choose()}>
            {tt(file ? 'otherFile' : 'chooseFile')}
          </button>
          {file && <span>{file.name}</span>}
          {file && !table && !error && <span role="status">{tt('reading')}</span>}
          {table && table.sheets.length > 1 && (
            <label style={barStyle}>
              {tt('sheet')}
              <select value={table.sheet} onChange={(e) => { setSheet(+e.target.value); setMatch(null); setTaken(new Map()) }}>
                {table.sheets.map((name, i) => <option key={name} value={i}>{name}</option>)}
              </select>
            </label>
          )}
          {grid && match && (
            <>
              <label style={barStyle}>
                {tt('matchColumn')}
                <select value={match.column} onChange={(e) => setMatch({ column: +e.target.value, by: match.by })}>
                  {(grid.headerRows[0] ?? []).map((header, i) => <option key={i} value={i}>{header || `#${i + 1}`}</option>)}
                </select>
              </label>
              <label style={barStyle}>
                {tt('matchBy')}
                <select value={match.by} onChange={(e) => setMatch({ column: match.column, by: e.target.value as MatchBy })}>
                  <option value="program">{tt('byProgram')}</option>
                  <option value="name">{tt('byName')}</option>
                  {kind !== 'case' && <option value="id">{tt('byId')}</option>}
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={emptyClears} onChange={(e) => setEmptyClears(e.target.checked)} />
                {tt('emptyClears')}
              </label>
            </>
          )}
        </div>
        {error && <p role="alert" className="labiia-table-notice">{error}</p>}

        {candidates.length > 0 && (
          <fieldset style={columnsStyle}>
            <legend>{tt('columnsToUpdate')}</legend>
            {candidates.map((c) => (
              <label key={c.index} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginInlineEnd: 14 }}>
                <input
                  type="checkbox"
                  checked={isTaken(c.index, !!c.categoryGuid)}
                  onChange={(e) => setTaken(new Map(taken).set(c.index, e.target.checked))}
                />
                {c.categoryGuid ? c.label : tt('asNewAttribute', { name: c.label })}
              </label>
            ))}
          </fieldset>
        )}

        {plan && (
          <>
            <p role="status" style={{ margin: '6px 0', fontWeight: 600 }}>
              {plan.diffs.length ? tt('differences', { count: plan.diffs.length }) : tt('noDifferences')}
            </p>
            <div style={gridStyle}>
              <GridView
                rows={plan.diffs}
                columns={columns}
                rowKey={diffKey}
                state={look}
                onStateChange={setLook}
                label={tt('differencesLabel')}
                emptyText={tt('noDifferences')}
              />
            </div>
            <div style={{ maxHeight: '16vh', overflowY: 'auto' }}>
              {plan.unmatched.length > 0 && (
                <p style={noteStyle}><strong>{tt('unmatched', { count: plan.unmatched.length })}:</strong> {listed(plan.unmatched)}</p>
              )}
              {plan.duplicated.length > 0 && (
                <p style={noteStyle}><strong>{tt('duplicated', { count: plan.duplicated.length })}:</strong> {listed(plan.duplicated)}</p>
              )}
              {plan.invalid.length > 0 && (
                <p style={noteStyle}>
                  <strong>{tt('invalidList', { count: plan.invalid.length })}:</strong>{' '}
                  {listed(plan.invalid.map((i) => `${i.subject} · ${i.column}: “${i.text}”`))}
                </p>
              )}
            </div>
          </>
        )}

        <div className="modal-actions" style={{ marginTop: 'auto', paddingTop: 10 }}>
          <button type="button" className="secondary" onClick={() => onClose()}>{t('common.cancel')}</button>
          <button
            type="button"
            disabled={!plan?.diffs.length}
            onClick={async () => {
              if (!plan) return
              await beforeBulkChange(t('labiia.snapshots.reason.spreadsheet'))
              if (applySheet(plan.diffs)) onClose(plan.diffs.length)
            }}
          >
            {tt('apply', { count: plan?.diffs.length ?? 0 })}
          </button>
        </div>
      </div>
    </div>
  )
}

const dialogStyle: CSSProperties = {
  width: 980, maxWidth: '94vw', height: '84vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', fontSize: 12
}
const barStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }
const noteStyle: CSSProperties = { margin: '4px 0', color: 'var(--text-muted)' }
const columnsStyle: CSSProperties = {
  border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '4px 10px', margin: '8px 0 0',
  maxHeight: '12vh', overflowY: 'auto'
}
const gridStyle: CSSProperties = { flex: 1, minHeight: 120, border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }
