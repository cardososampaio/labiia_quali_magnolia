/**
 * The attribute grid: documents, survey records or cases on the rows, their
 * attributes on the columns, filled in cell by cell, by pasting from a
 * spreadsheet or for all the selected rows at once.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { formatLocale } from '../../i18n'
import { Icon, faFile, faFileSpreadsheet, faHeadphones, faImage, faPlus, faSlidersHorizontal, faSparkles, faStickyNote, faVideo, type IconComponent } from '../../components/Icon'
import { SourceTypeTile, sourceTileKind, type SourceTileKind } from '../../components/DocumentBrowser/SourceTypeTile'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { isOpenProjectPath, useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { useLabiiaState } from '../state/store'
import { systemCodes } from '../system-codes'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import type { ColumnDef, GridState } from '../tables/columns'
import { applyGridState, chooseColumns, resolveColumnIds, type ColumnChoice, type GridCellValue } from '../tables/grid-model'
import { canEditProject } from '../tabular-import/attributes'
import { FillDialog, type FillRequest } from '../../components/AI/FillDialog'
import { AttributeDialog } from './AttributeDialog'
import { SheetUpdateDialog } from './SheetUpdateDialog'
import { applyEdits, type CellEdit, type EditAction } from './attribute-grid-actions'
import { ATTRIBUTE_COLUMN as ATTRIBUTE, choicesOf, exportColumns, gridColumns, gridLabels } from './attribute-grid-columns'
import { closeAttributeGrid, useAttributeGrid } from './attribute-grid-store'
import {
  caseSubjects, createValueIndex, documentSubjects, gridAttributes, planCell, respondentSubjects,
  shownLocale, type GridAttribute, type GridKind, type GridSubject, type InvalidReason
} from './attribute-grid-model'

export function AttributeGridDialog() {
  const open = useAttributeGrid((s) => s.open)
  return open ? <AttributeGridWindow /> : null
}

/** The columns shown and hidden, kept while the program is open. */
const columnChoices = new Map<GridKind, ColumnChoice>()

const INVALID_KEY: Record<InvalidReason, string> = { date: 'invalidDate', number: 'invalidNumber', boolean: 'invalidBoolean' }
const rowKey = (row: GridSubject): string => row.key

/** The same marks as in the Documents panel. */
const TILE_ICON: Partial<Record<SourceTileKind, IconComponent>> = { audio: faHeadphones, video: faVideo, image: faImage, note: faStickyNote }
const ATTRIBUTE_ROW = 32

type Look = Pick<GridState, 'sort' | 'filters' | 'widths'>
const PLAIN_LOOK: Look = { sort: [], filters: {} }

interface CellInput {
  row: GridSubject
  attribute: GridAttribute
  value: string
}

interface Pending {
  edits: CellEdit[]
  values: string[]
  action: EditAction
}

function AttributeGridWindow() {
  const { t, i18n } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.attributes.${key}`, params ?? {})

  const sources = useDocumentStore((s) => s.sources)
  const folders = useDocumentStore((s) => s.folders)
  const sourceFolder = useDocumentStore((s) => s.sourceFolder)
  const tags = useTagStore((s) => s.tags)
  const categories = useTagStore((s) => s.categories)
  const codes = useCodeStore((s) => s.codes)
  const data = useLabiiaState((s) => s.data)
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const marker = useProjectStore((s) => s.checkoutMarker)
  const userName = usePreferencesStore((s) => s.userName)
  const readOnly = newerFormat || (!!marker && marker.userName !== userName.trim())

  const [startCase] = useState(() => useAttributeGrid.getState().caseGuid)
  const [chosenKind, setKind] = useState<GridKind>(startCase ? 'case' : 'document')
  const reveal = useMemo(
    () => (startCase ? { match: (r: GridSubject) => r.ref.kind === 'case' && r.ref.codeGuid === startCase, seq: 1 } : null),
    [startCase]
  )
  const [surveyGuid, setSurveyGuid] = useState('')
  const [looks, setLooks] = useState<Partial<Record<GridKind, Look>>>({})
  const [, setColumnsVersion] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<{ text: string; alert: boolean } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [properties, setProperties] = useState<{ guid?: string } | null>(null)
  const [updating, setUpdating] = useState(false)
  const [aiFill, setAiFill] = useState<FillRequest | null>(null)
  const [fillGuid, setFillGuid] = useState('')
  const [fillValue, setFillValue] = useState('')
  const dialog = useRef<HTMLDivElement>(null)

  const surveys = useMemo(() => sources.filter((s) => s.sourceType === 'survey'), [sources])
  const survey = surveys.find((s) => s.guid === surveyGuid) ?? surveys[0]
  const cases = useMemo(() => systemCodes('cases', codes), [codes])
  const kind: GridKind = (chosenKind === 'respondent' && !survey) || (chosenKind === 'case' && cases.length === 0)
    ? 'document' : chosenKind

  const labels = useMemo(gridLabels, [t, i18n.language])

  const subjects = useMemo((): GridSubject[] => {
    if (kind === 'respondent') return respondentSubjects(survey, t('labiia.attributes.respondent'))
    if (kind === 'case') return caseSubjects(cases, data.cases, (role) => t(`labiia.attributes.${role}`))
    return documentSubjects(sources, folders, sourceFolder, (s) => t(`merge.sourceType.${s.sourceType ?? 'text'}`))
  }, [kind, survey, cases, data.cases, sources, folders, sourceFolder, t])

  const [indexOf] = useState(createValueIndex)
  const index = useMemo(() => indexOf(tags), [indexOf, tags])
  const attributes = useMemo(
    () => gridAttributes(categories, data.attributeMeta, index, kind),
    [categories, data.attributeMeta, index, kind]
  )

  const typeOf = useMemo(() => new Map(sources.map((s) => [s.guid, s.sourceType ?? 'text'])), [sources])
  const mark = useCallback((row: GridSubject) => {
    if (row.ref.kind !== 'document') return null
    const tile = sourceTileKind(row.name, typeOf.get(row.ref.sourceGuid) ?? 'text')
    return <SourceTypeTile kind={tile} icon={TILE_ICON[tile] ?? faFile} />
  }, [typeOf])
  const columns = useMemo(
    () => gridColumns(kind, attributes, labels, readOnly, mark),
    [kind, attributes, labels, readOnly, mark]
  )

  const look = looks[kind] ?? PLAIN_LOOK
  const columnIds = resolveColumnIds(columns, columnChoices.get(kind))
  const state: GridState = { ...look, columnIds }
  const onStateChange = (next: GridState): void => {
    if (next.columnIds !== columnIds) {
      columnChoices.set(kind, chooseColumns(columns, next.columnIds, columnChoices.get(kind)))
      setColumnsVersion((v) => v + 1)
    }
    setLooks((all) => ({ ...all, [kind]: { sort: next.sort, filters: next.filters, widths: next.widths } }))
  }

  // Back to the grid also when a dialog over it closes, or the keyboard is lost.
  const covered = !!properties || updating || !!aiFill
  useEffect(() => {
    if (!covered) dialog.current?.querySelector<HTMLElement>('[role="grid"]')?.focus()
  }, [kind, survey?.guid, covered])

  // What is being done here belongs to the project it was opened on.
  const opened = useRef(useProjectStore.getState())
  const filePath = useProjectStore((s) => s.filePath)
  const createdAt = useProjectStore((s) => s.creationDateTime)
  useEffect(() => {
    // A first save or Save As gives the same project another path.
    if (!isOpenProjectPath(opened.current.filePath) || createdAt !== opened.current.creationDateTime) closeAttributeGrid()
  }, [filePath, createdAt])

  const show = (change: () => void): void => {
    change()
    setSelected(new Set())
    setNotice(null)
    setPending(null)
    setFillGuid('')
    setFillValue('')
  }

  /** Puts what was typed or pasted into the cells: what fits goes in as one
   *  change; new values of a closed list wait to be confirmed. */
  const write = (cells: CellInput[], action: EditAction): void => {
    if (!canEditProject()) return
    const locale = shownLocale(formatLocale())
    const edits: CellEdit[] = []
    const fresh = new Set<string>()
    let refused: { cell: CellInput; reason: InvalidReason; text: string } | undefined
    let refusals = 0
    for (const cell of cells) {
      const plan = planCell(cell.attribute, cell.row.key, cell.value, locale, labels)
      if (plan.kind === 'same') continue
      if (plan.kind === 'invalid') {
        refusals++
        refused ??= { cell, reason: plan.reason, text: plan.text }
        continue
      }
      edits.push({ ref: cell.row.ref, categoryGuid: cell.attribute.guid, change: plan })
      if (plan.kind === 'set') for (const v of plan.newOptions) fresh.add(`${cell.attribute.name}: ${v}`)
    }
    setNotice(refused
      ? {
          alert: true,
          text: [
            tt('invalidAt', {
              subject: refused.cell.row.name,
              attribute: refused.cell.attribute.name,
              why: tt(INVALID_KEY[refused.reason], { text: refused.text })
            }),
            refusals > 1 ? tt('invalidMore', { count: refusals - 1 }) : ''
          ].filter(Boolean).join(' ')
        }
      : null)
    if (fresh.size) setPending({ edits, values: [...fresh], action })
    else {
      setPending(null)
      if (applyEdits(edits, action) && action !== 'edit' && !refused) {
        setNotice({ alert: false, text: tt('changed', { count: edits.length }) })
      }
    }
  }

  const settlePending = (withNew: boolean): void => {
    if (!pending) return
    const edits = withNew ? pending.edits : pending.edits.flatMap((e): CellEdit[] => {
      if (e.change.kind !== 'set' || e.change.newOptions.length === 0) return [e]
      const fresh = new Set(e.change.newOptions)
      const values = e.change.values.filter((v) => !fresh.has(v))
      return values.length ? [{ ...e, change: { kind: 'set', values, newOptions: [] } }] : []
    })
    setPending(null)
    applyEdits(edits, pending.action)
  }

  const attributeOf = (column: ColumnDef<GridSubject>): GridAttribute | undefined =>
    attributes.find((a) => `${ATTRIBUTE}${a.guid}` === column.id)

  const editCell = (row: GridSubject, column: ColumnDef<GridSubject>, value: string): void => {
    const attribute = attributeOf(column)
    if (attribute) write([{ row, attribute, value }], 'edit')
  }

  const paste = (cells: GridCellValue<GridSubject>[]): void => {
    const byColumn = new Map(attributes.map((a) => [`${ATTRIBUTE}${a.guid}`, a]))
    write(cells.flatMap((c): CellInput[] => {
      const attribute = byColumn.get(c.column.id)
      return attribute ? [{ row: c.row, attribute, value: c.value }] : []
    }), 'paste')
  }

  const fillAttribute = attributes.find((a) => a.guid === fillGuid) ?? attributes[0]
  const fillChoices = fillAttribute && fillAttribute.type === 'list' && !fillAttribute.many
    ? choicesOf(fillAttribute, labels) : undefined
  const viewRows = (): GridSubject[] => applyGridState(subjects, columns, state, i18n.language)
  const fill = (): void => {
    if (!fillAttribute || !fillValue.trim()) return
    write(viewRows().filter((r) => selected.has(r.key)).map((row) => ({ row, attribute: fillAttribute, value: fillValue })), 'fill')
  }

  const headingAction = (column: ColumnDef<GridSubject>) => {
    const attribute = readOnly ? undefined : attributeOf(column)
    return attribute && { label: tt('editAttribute'), icon: faSlidersHorizontal, run: () => setProperties({ guid: attribute.guid }) }
  }

  // The selected rows, or all those in view, and the attributes on show for them.
  const askFill = (): void => {
    const rows = viewRows()
    const chosen = rows.filter((r) => selected.has(r.key))
    setAiFill({ kind: 'attributes', subjects: (chosen.length ? chosen : rows).map((r) => r.ref), categoryGuids: attributes.map((a) => a.guid) })
  }
  const exported = () => ({ rows: viewRows(), columns: exportColumns(columns, columnIds), title: tt('exportTitle') })

  const onKeyDown = (e: KeyboardEvent): void => {
    // Delete and Backspace here never reach the window behind, which would
    // remove the selected documents.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    // In a filter or a field, Escape is that field's, not the whole window's.
    if (e.key === 'Escape' && !(e.target as HTMLElement).closest('.labiia-grid-columns, input, select')) {
      e.stopPropagation()
      closeAttributeGrid()
    }
  }

  // With documents only there is nothing to choose between.
  const kinds: [GridKind, string][] = [
    ['document', tt('documents')],
    ...(survey ? [['respondent', tt('respondents')] as [GridKind, string]] : []),
    ...(cases.length > 0 ? [['case', tt('cases')] as [GridKind, string]] : [])
  ]
  const toolbar = (
    <>
      <button type="button" className="secondary" disabled={readOnly} onClick={() => setProperties({})}><Icon icon={faPlus} />{tt('newAttribute')}</button>
      <button type="button" className="secondary" disabled={readOnly || subjects.length === 0 || attributes.length === 0} onClick={askFill}>
        <Icon icon={faSparkles} />{t('labiia.ai.fill.open')}
      </button>
      <button type="button" className="secondary" disabled={readOnly || subjects.length === 0} onClick={() => setUpdating(true)}>
        <Icon icon={faFileSpreadsheet} />{tt('update')}
      </button>
      <ExportTableButton getTable={exported} disabled={subjects.length === 0} />
    </>
  )

  return (
    <>
      <div className="modal-overlay">
        <div
          ref={dialog}
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="labiia-attribute-grid-title"
          onKeyDown={onKeyDown}
          style={dialogStyle}
        >
          <div className="labiia-attributes-head">
            <h2 id="labiia-attribute-grid-title">{tt('title')}</h2>
            {kinds.length > 1 && (
              <div className="segmented" role="group" aria-label={tt('show')}>
                {kinds.map(([id, name]) => (
                  <button key={id} type="button" className={kind === id ? 'active' : ''} aria-pressed={kind === id} onClick={() => show(() => setKind(id))}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            {kind === 'respondent' && (
              <select aria-label={tt('survey')} value={survey?.guid ?? ''} onChange={(e) => show(() => setSurveyGuid(e.target.value))}>
                {surveys.map((s) => <option key={s.guid} value={s.guid}>{s.name}</option>)}
              </select>
            )}
          </div>

          {(readOnly || attributes.length === 0) && <p style={noteStyle}>{readOnly ? tt('readOnly') : tt('noAttributes')}</p>}
          {notice && (
            <p role={notice.alert ? 'alert' : 'status'} className={notice.alert ? 'labiia-table-notice' : undefined} style={notice.alert ? undefined : noteStyle}>
              {notice.text}
            </p>
          )}
          {pending && (
            <div role="alert" className="labiia-table-notice" style={barStyle}>
              <span style={{ flex: 1 }}>{tt('newOptions', { list: pending.values.slice(0, 8).join(', ') + (pending.values.length > 8 ? '…' : '') })}</span>
              <button type="button" onClick={() => settlePending(true)}>{tt('addOptions')}</button>
              <button type="button" className="secondary" onClick={() => settlePending(false)}>{tt('skipOptions')}</button>
              <button type="button" className="secondary" onClick={() => setPending(null)}>{t('common.cancel')}</button>
            </div>
          )}

          <div className="labiia-attributes-grid">
            <GridView
              key={`${kind}:${kind === 'respondent' ? survey?.guid : ''}`}
              rows={subjects}
              columns={columns}
              rowKey={rowKey}
              state={state}
              onStateChange={onStateChange}
              selectedKeys={selected}
              onSelectionChange={setSelected}
              onEditCell={readOnly ? undefined : editCell}
              onPasteCells={readOnly ? undefined : paste}
              label={tt('title')}
              emptyText={tt('empty')}
              reveal={kind === 'case' ? reveal : null}
              toolbar={toolbar}
              rowHeight={ATTRIBUTE_ROW}
              headingAction={headingAction}
            />
          </div>

          <div className="labiia-attributes-foot">
            {!readOnly && fillAttribute && selected.size === 0 && <span className="labiia-attributes-hint">{tt('hint')}</span>}
            {!readOnly && fillAttribute && selected.size > 0 && (
              <div className="labiia-attributes-fill" role="group" aria-label={tt('fill')}>
                <span className="labiia-attributes-count">{t('labiia.tables.selected', { count: selected.size })}</span>
                <select aria-label={tt('fillAttribute')} value={fillAttribute.guid} onChange={(e) => { setFillGuid(e.target.value); setFillValue('') }}>
                  {attributes.map((a) => <option key={a.guid} value={a.guid}>{a.name}</option>)}
                </select>
                {fillChoices
                  ? (
                    <select aria-label={tt('fillValue')} value={fillValue} onChange={(e) => setFillValue(e.target.value)}>
                      <option value="">—</option>
                      {fillChoices.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  )
                  : (
                    <input
                      type="text"
                      aria-label={tt('fillValue')}
                      placeholder={fillAttribute.many ? tt('severalHint') : tt('fillValue')}
                      value={fillValue}
                      onChange={(e) => setFillValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') fill() }}
                    />
                  )}
                <button type="button" className="secondary" disabled={!fillValue.trim()} onClick={fill}>{tt('fill')}</button>
              </div>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={closeAttributeGrid}>{t('common.done')}</button>
          </div>
        </div>
      </div>
      {properties && (
        <AttributeDialog
          categoryGuid={properties.guid}
          onClose={() => setProperties(null)}
        />
      )}
      {aiFill && <FillDialog request={aiFill} onClose={(toViewer) => { setAiFill(null); if (toViewer) closeAttributeGrid() }} />}
      {updating && (
        <SheetUpdateDialog
          kind={kind}
          subjects={subjects}
          attributes={attributes}
          labels={labels}
          onClose={(changed) => {
            setUpdating(false)
            if (changed) setNotice({ alert: false, text: tt('applied', { count: changed }) })
          }}
        />
      )}
    </>
  )
}

const dialogStyle: CSSProperties = {
  width: '96vw', maxWidth: '96vw', height: '90vh', maxHeight: '92vh',
  display: 'flex', flexDirection: 'column', overflow: 'hidden', fontSize: 12
}
const barStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }
const noteStyle: CSSProperties = { margin: '6px 0', color: 'var(--text-muted)' }
