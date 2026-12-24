/**
 * The table of records: one type at a time, a record on each row, its fields
 * on the columns, filled in cell by cell, by pasting from a spreadsheet or
 * for all the selected rows at once. It is exported as it is on screen.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import type { FieldDef, FieldValue } from '../state/model'
import { useLabiiaState } from '../state/store'
import { systemCodes } from '../system-codes'
import { ExportTableButton } from '../tables/ExportTableButton'
import type { MaskChoice } from '../redaction/ask'
import { maskRecordRows } from '../redaction/table'
import { GridView } from '../tables/GridView'
import type { ColumnDef, GridState } from '../tables/columns'
import { applyGridState, chooseColumns, resolveColumnIds, type ColumnChoice, type GridCellValue } from '../tables/grid-model'
import { RecordsDeleteDialog, RecordsMergeDialog } from './RecordsTableDialogs'
import { setFieldValues } from './edit'
import { isProblem, readValue, stateName } from './field-values'
import { goToEvidence } from './go-to-evidence'
import { FillDialog, type FillRequest } from '../../components/AI/FillDialog'
import { openNewRecord, openRecord, openRecordTypes } from './records-store'
import {
  FIELD_COLUMN, cellOptions, exportRecordColumns, recordColumns, recordRows, usedAttributes, type RecordRow
} from './records-table-model'

interface CellInput { row: RecordRow; field: FieldDef; text: string }

/** Kept while the program is open, by record type. */
const columnChoices = new Map<string, ColumnChoice>()
type Look = Pick<GridState, 'sort' | 'filters' | 'widths'>
const looks = new Map<string, Look>()
const PLAIN_LOOK: Look = { sort: [], filters: {} }
const rowKey = (row: RecordRow): string => row.key

export function RecordsTableDialog({ typeGuid, onClose }: { typeGuid?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.records.table.${key}`, params ?? {})

  const data = useLabiiaState((s) => s.data)
  const sources = useDocumentStore((s) => s.sources)
  const sourceContents = useDocumentStore((s) => s.sourceContents)
  const codes = useCodeStore((s) => s.codes)
  const tags = useTagStore((s) => s.tags)
  const categories = useTagStore((s) => s.categories)
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const marker = useProjectStore((s) => s.checkoutMarker)
  const userName = usePreferencesStore((s) => s.userName)
  const readOnly = newerFormat || (!!marker && marker.userName !== userName.trim())

  const [chosenType, setType] = useState(typeGuid ?? '')
  const [aiFill, setAiFill] = useState<FillRequest | null>(null) // labiia_quali: "Fill with AI"
  useEffect(() => { if (typeGuid) setType(typeGuid) }, [typeGuid])
  const type = data.recordTypes.find((x) => x.guid === chosenType) ?? data.recordTypes[0]

  const [, setLookVersion] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<{ text: string; alert: boolean } | null>(null)
  const [asking, setAsking] = useState<{ kind: 'delete' | 'merge'; guids: string[] } | null>(null)
  const [fillGuid, setFillGuid] = useState('')
  const [fillValue, setFillValue] = useState('')
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!asking) dialog.current?.querySelector<HTMLElement>('[role="grid"], button')?.focus()
  }, [type?.guid, asking])

  const rows = useMemo(
    () => (type ? recordRows(type, data.records, { sources, sourceContents, cases: systemCodes('cases', codes), tags, categories }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names that stand in for what is gone follow the language
    [type, data.records, sources, sourceContents, codes, tags, categories, i18n.language]
  )
  const attributes = useMemo(() => usedAttributes(rows, categories), [rows, categories])
  const columns = useMemo(
    () => (type ? recordColumns(type, { language: i18n.language, readOnly, attributes }) : []),
    [type, i18n.language, readOnly, attributes]
  )

  const look = (type && looks.get(type.guid)) || PLAIN_LOOK
  const columnIds = resolveColumnIds(columns, type && columnChoices.get(type.guid))
  const state: GridState = { ...look, columnIds }
  const onStateChange = (next: GridState): void => {
    if (!type) return
    if (next.columnIds !== columnIds) columnChoices.set(type.guid, chooseColumns(columns, next.columnIds, columnChoices.get(type.guid)))
    looks.set(type.guid, { sort: next.sort, filters: next.filters, widths: next.widths })
    setLookVersion((v) => v + 1)
  }

  const viewRows = (): RecordRow[] => applyGridState(rows, columns, state, i18n.language)
  /** The selected rows that a filter isn't hiding: the only ones acted on. */
  const chosen = useMemo(() => {
    if (selected.size === 0) return []
    return applyGridState(rows, columns, state, i18n.language).filter((r) => selected.has(r.key))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- widths and hidden columns don't change which rows there are
  }, [selected, rows, columns, state.sort, state.filters, i18n.language])
  const only = chosen.length === 1 ? chosen[0] : undefined

  const fieldOf = (column: ColumnDef<RecordRow>): FieldDef | undefined =>
    type?.fields.find((f) => `${FIELD_COLUMN}${f.guid}` === column.id)

  /** Puts what was typed or pasted into the cells: what fits goes in as one
   *  change; what doesn't is said and left as it was. */
  const write = (cells: CellInput[], say: boolean): void => {
    const changes: { recordGuid: string; fieldGuid: string; value?: FieldValue }[] = []
    let refused: { cell: CellInput; why: string } | undefined
    let refusals = 0
    for (const cell of cells) {
      const read = readValue(cell.field, cell.text, i18n.language)
      if (isProblem(read)) {
        refusals++
        refused ??= { cell, why: read.problem }
        continue
      }
      changes.push({ recordGuid: cell.row.key, fieldGuid: cell.field.guid, value: read })
    }
    const changed = setFieldValues(changes)
    if (refused) {
      setNotice({
        alert: true,
        text: [
          tt('invalidAt', { subject: refused.cell.row.about || refused.cell.row.document, field: refused.cell.field.name, why: refused.why }),
          refusals > 1 ? tt('invalidMore', { count: refusals - 1 }) : ''
        ].filter(Boolean).join(' ')
      })
    } else setNotice(say && changed ? { alert: false, text: tt('changed', { count: changed }) } : null)
  }

  const editCell = (row: RecordRow, column: ColumnDef<RecordRow>, text: string): void => {
    const field = fieldOf(column)
    if (field) write([{ row, field, text }], false)
  }

  const paste = (cells: GridCellValue<RecordRow>[]): void => {
    const fields = new Map(type?.fields.map((f) => [`${FIELD_COLUMN}${f.guid}`, f]))
    write(cells.flatMap((c): CellInput[] => {
      const field = fields.get(c.column.id)
      return field ? [{ row: c.row, field, text: c.value }] : []
    }), true)
  }

  const fillField = type?.fields.find((f) => f.guid === fillGuid) ?? type?.fields[0]
  const fillChoices = fillField?.type === 'list' && fillField.cardinality === 'one' ? cellOptions(fillField) : undefined
  const fill = (text: string): void => {
    if (fillField) write(chosen.map((row) => ({ row, field: fillField, text })), true)
  }
  /** One of the two answers, or nothing, for the chosen field of every selected record. */
  const answer = (value: FieldValue | undefined): void => {
    if (!fillField) return
    const changed = setFieldValues(chosen.map((row) => ({ recordGuid: row.key, fieldGuid: fillField.guid, value })))
    setNotice(changed ? { alert: false, text: tt('changed', { count: changed }) } : null)
  }

  const show = (guid: string): void => {
    setType(guid)
    setSelected(new Set())
    setNotice(null)
    setFillGuid('')
    setFillValue('')
  }

  const toEvidence = (index: number): void => {
    const line = only?.passages()[index]
    if (!line) return
    if (goToEvidence(line.evidence)) onClose()
    else setNotice({ alert: true, text: tt('evidenceGone') })
  }

  const exported = (mask: MaskChoice) => ({
    rows: mask ? maskRecordRows(mask, viewRows()) : viewRows(), columns: exportRecordColumns(type!, columns, columnIds), title: type!.name
  })

  const onKeyDown = (e: KeyboardEvent): void => {
    // Delete and Backspace here never reach the window behind, which would
    // remove the selected documents.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    // In a filter or a field, Escape is that field's, not the whole window's.
    if (e.key === 'Escape' && !(e.target as HTMLElement).closest('.labiia-grid-columns, input, select')) {
      e.stopPropagation()
      onClose()
    }
  }

  const passages = only?.passages() ?? []

  return (
    <>
      <div className="modal-overlay">
        <div
          ref={dialog}
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="labiia-records-table-title"
          onKeyDown={onKeyDown}
          style={dialogStyle}
        >
          <h2 id="labiia-records-table-title" style={{ margin: 0 }}>{tt('title')}</h2>
          <div style={barStyle}>
            {type && (
              <label style={labelStyle}>
                {tt('type')}
                <select value={type.guid} onChange={(e) => show(e.target.value)} style={inputStyle}>
                  {data.recordTypes.map((x) => <option key={x.guid} value={x.guid}>{x.name}</option>)}
                </select>
              </label>
            )}
            <span style={{ flex: 1 }} />
            {type
              ? (
                <>
                  <button type="button" className="secondary" disabled={readOnly} onClick={() => openNewRecord({ typeGuid: type.guid })}>{tt('newRecord')}</button>
                  <button type="button" className="secondary" disabled={readOnly} onClick={() => openRecordTypes(type.guid)}>{tt('editType')}</button>
                  <ExportTableButton getTable={exported} disabled={rows.length === 0} />
                  <button type="button" className="secondary" disabled={readOnly} onClick={() => setAiFill({ kind: 'records', typeGuid: type.guid })}>{t('labiia.ai.fill.open')}</button>
                </>
              )
              : <button type="button" className="secondary" disabled={readOnly} onClick={() => openRecordTypes()}>{tt('newType')}</button>}
          </div>

          <p style={noteStyle}>{readOnly ? tt('readOnly') : !type ? tt('noTypes') : tt('hint')}</p>
          {notice && (
            <p role={notice.alert ? 'alert' : 'status'} className={notice.alert ? 'labiia-table-notice' : undefined} style={notice.alert ? undefined : noteStyle}>
              {notice.text}
            </p>
          )}

          <div style={gridStyle}>
            {type && (
              <GridView
                key={type.guid}
                rows={rows}
                columns={columns}
                rowKey={rowKey}
                state={state}
                onStateChange={onStateChange}
                selectedKeys={selected}
                onSelectionChange={setSelected}
                onEditCell={readOnly ? undefined : editCell}
                onPasteCells={readOnly ? undefined : paste}
                onOpenRow={(row) => openRecord(row.key)}
                label={tt('title')}
                emptyText={tt('empty')}
              />
            )}
          </div>

          {type && (
            <div style={barStyle}>
              <button type="button" className="secondary" disabled={!only} onClick={() => openRecord(only!.key)}>{tt('open')}</button>
              {passages.length > 1
                ? (
                  <select aria-label={tt('goToEvidence')} value="" onChange={(e) => e.target.value && toEvidence(Number(e.target.value))} style={{ ...inputStyle, maxWidth: 240 }}>
                    <option value="">{tt('goToEvidence')}…</option>
                    {passages.map((p, i) => <option key={p.evidence.selectionGuid} value={i}>{`${p.documentName}: ${p.text}`.slice(0, 80)}</option>)}
                  </select>
                )
                : <button type="button" className="secondary" disabled={passages.length === 0} onClick={() => toEvidence(0)}>{tt('goToEvidence')}</button>}
              {!readOnly && (
                <>
                  <button type="button" className="secondary" disabled={chosen.length < 2} onClick={() => setAsking({ kind: 'merge', guids: chosen.map((r) => r.key) })}>{tt('merge')}</button>
                  <button type="button" className="secondary" disabled={chosen.length === 0} onClick={() => setAsking({ kind: 'delete', guids: chosen.map((r) => r.key) })}>{tt('delete')}</button>
                </>
              )}
            </div>
          )}

          <div style={barStyle}>
            {!readOnly && fillField && (
              <>
                <select aria-label={tt('fillField')} value={fillField.guid} onChange={(e) => { setFillGuid(e.target.value); setFillValue('') }} style={inputStyle}>
                  {type!.fields.map((f) => <option key={f.guid} value={f.guid}>{f.name}</option>)}
                </select>
                {fillChoices
                  ? (
                    <select aria-label={tt('fillValue')} value={fillValue} onChange={(e) => setFillValue(e.target.value)} style={inputStyle}>
                      <option value="">—</option>
                      {fillChoices.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  )
                  : (
                    <input
                      type="text"
                      aria-label={tt('fillValue')}
                      placeholder={fillField.cardinality === 'many' ? tt('severalHint') : tt('fillValue')}
                      value={fillValue}
                      onChange={(e) => setFillValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && fillValue.trim()) fill(fillValue) }}
                      style={inputStyle}
                    />
                  )}
                <button type="button" className="secondary" disabled={chosen.length === 0 || !fillValue.trim()} onClick={() => fill(fillValue)}>{tt('fill')}</button>
                <button type="button" className="secondary" disabled={chosen.length === 0} onClick={() => answer({ state: 'missing' })}>{stateName('missing')}</button>
                <button type="button" className="secondary" disabled={chosen.length === 0} onClick={() => answer({ state: 'notApplicable' })}>{stateName('notApplicable')}</button>
                <button type="button" className="secondary" disabled={chosen.length === 0} onClick={() => answer(undefined)}>{tt('empty_field')}</button>
              </>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={onClose}>{t('common.done')}</button>
          </div>
        </div>
      </div>
      {aiFill && <FillDialog request={aiFill} onClose={(toViewer) => { setAiFill(null); if (toViewer) onClose() }} />}
      {asking?.kind === 'delete' && <RecordsDeleteDialog guids={asking.guids} onClose={() => { setAsking(null); setSelected(new Set()) }} />}
      {asking?.kind === 'merge' && <RecordsMergeDialog guids={asking.guids} rows={rows} onClose={(into) => { setAsking(null); if (into) setSelected(new Set([into])) }} />}
    </>
  )
}

const dialogStyle: CSSProperties = {
  width: '96vw', maxWidth: '96vw', height: '90vh', maxHeight: '92vh',
  display: 'flex', flexDirection: 'column', overflow: 'hidden', fontSize: 12
}
const barStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }
const labelStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6 }
const noteStyle: CSSProperties = { margin: '6px 0', color: 'var(--text-muted)' }
const inputStyle: CSSProperties = { fontSize: 12, padding: '4px 8px' }
const gridStyle: CSSProperties = { flex: 1, minHeight: 0, border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }
