/**
 * The import assistant for spreadsheets, CSV files and IRaMuTeQ corpora, in
 * four steps: the file and how it is read, what each row is, what each column
 * is, and a check of what the project will receive.
 */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurveyColumnType, SurveyFormatData, TagCategoryType } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { errorMessage } from '../../utils/error-message'
import { valueKey } from '../attributes/subjects'
import { labiiaData } from '../state/store'
import type { LexicalUnitOfTable } from '../state/model'
import { commitImport } from './commit'
import { readTable, toCsv, type ReadOptions, type ReadTable } from './reader'
import {
  DOCUMENTS_ADVISED_UP_TO,
  applySteps,
  cleanHeader,
  columnLabel,
  columnValues,
  defaultDecimal,
  detectPreset,
  effectiveRole,
  hasTooManyValues,
  headerCountOf,
  keptCells,
  profileColumns,
  toGrid,
  type ColumnPlan,
  type ColumnRole,
  type DateOrder,
  type Decimal,
  type Grid,
  type ImportOutcome,
  type ImportPlan,
  type Preset,
  type RowTarget
} from './model'
import { detectDateOrder, detectDecimal, localeOf } from './values'

export interface TabularFile {
  name: string
  extension?: string
  sheetToken: string
}

interface Props {
  file: TabularFile
  folderGuid?: string
  /** Cancelled, or done: `imported` says whether the project changed. */
  onClose: (imported: boolean) => void
  /** A corpus can also go in as the text file it is. */
  onImportAsDocument?: () => void
}

const STEPS = ['stepFile', 'stepRows', 'stepColumns', 'stepReview'] as const
const SAMPLE_ROWS = 8
const SAMPLE_COLUMNS = 30
/** Product names, the same in every language. */
const ENCODINGS = [['utf-8', 'UTF-8'], ['utf-16le', 'UTF-16 LE'], ['utf-16be', 'UTF-16 BE'], ['windows-1252', 'Windows-1252']]
/** What the reader splits a file of one column at: nothing a person types. */
const NO_DELIMITER = '\u001f'
const DELIMITERS = [[',', 'delimiterComma'], [';', 'delimiterSemicolon'], ['\t', 'delimiterTab'], ['|', 'delimiterPipe']]
const ROLE_KEY: Record<ColumnRole, string> = {
  id: 'roleId', name: 'roleName', text: 'roleText', attribute: 'roleAttribute',
  closed: 'roleClosed', metadata: 'roleMetadata', ignore: 'roleIgnore'
}

interface ColumnFacts {
  sample: string
  /** Some value has a comma or point between digits. */
  hasSeparator: boolean
  /** Nearly one value per row. */
  tooMany: boolean
}

/** The first values of a column, to tell what it holds. */
function sample(grid: Grid, column: ColumnPlan): string {
  const found: string[] = []
  for (const row of grid.rows) {
    const value = (column.span ?? [column.index]).map((i) => cleanHeader(row[i])).filter(Boolean).join(', ')
    if (value) found.push(value.length > 60 ? `${value.slice(0, 60)}…` : value)
    if (found.length === 3) break
  }
  return found.join(' · ')
}

export function TabularImportWizard({ file, folderGuid, onClose, onImportAsDocument }: Props) {
  const { t, i18n } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.tabular.${key}`, params ?? {})

  const [step, setStep] = useState(0)
  const [options, setOptions] = useState<ReadOptions>({})
  const [table, setTable] = useState<ReadTable | null>(null)
  const [reading, setReading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [presetChoice, setPreset] = useState<Preset | null>(null)
  const [headerChoice, setHeaderCount] = useState<number | null>(null)
  const [target, setTarget] = useState<RowTarget>('records')
  const [name, setName] = useState(() => file.name.replace(/\.[^.]+$/, ''))
  const [appendTo, setAppendTo] = useState('')
  const [edited, setEdited] = useState<{ base: ColumnPlan[]; columns: ColumnPlan[] } | null>(null)
  const [duplicatesChoice, setDuplicates] = useState<ImportPlan['duplicates'] | null>(null)
  const [lexicalUnit, setLexicalUnit] = useState<LexicalUnitOfTable | null>(null)
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)
  const [progress, setProgress] = useState(0)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    let stale = false
    setReading(true)
    setError(null)
    readTable(file.sheetToken, options).then(
      (read) => { if (!stale) { setTable(read); setReading(false) } },
      // What was read before stays, so that the choice can be undone.
      (e) => { if (!stale) { setError(errorMessage(e)); setReading(false) } }
    )
    return () => { stale = true }
  }, [file.sheetToken, options])

  const corpus = table?.kind === 'iramuteq'
  const preset: Preset = presetChoice ?? (table && !corpus ? detectPreset(table.rows) : 'table')
  const headerCount = corpus ? 1 : preset === 'surveymonkey' ? 2 : headerChoice ?? headerCountOf(preset)

  const grid = useMemo((): Grid | null => {
    if (!table) return null
    let rows = table.rows
    if (table.kind === 'iramuteq' && rows.length) {
      const header = [...rows[0]]
      if (table.textColumn !== undefined) header[table.textColumn] = t('labiia.tabular.iramuteqText')
      if (table.themeColumn !== undefined) header[table.themeColumn] = t('labiia.tabular.iramuteqTheme')
      rows = [header, ...rows.slice(1)]
    }
    const origin = table.kind === 'workbook' ? 'xlsx' : table.kind === 'iramuteq' ? 'iramuteq' : 'csv'
    return toGrid(rows, headerCount, origin, table.textColumn)
  }, [table, headerCount, t])

  const profiled = useMemo((): ColumnPlan[] => {
    if (!grid) return []
    try {
      return profileColumns(grid, i18n.language, preset)
    } catch {
      return profileColumns(grid, i18n.language, 'table')
    }
  }, [grid, preset, i18n.language])
  const columns = edited?.base === profiled ? edited.columns : profiled

  // Read once per column, not at every keystroke: a sheet can have 25 thousand rows.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another sheet starts them over
  const facts = useMemo(() => new Map<number, ColumnFacts>(), [grid])
  const factsOf = (column: ColumnPlan): ColumnFacts => {
    let found = facts.get(column.index)
    if (!found && grid) {
      const values = grid.rows.map((r) => r[column.index] ?? '')
      found = {
        sample: sample(grid, column),
        hasSeparator: values.some((v) => /\d[.,]\d/.test(v)),
        tooMany: hasTooManyValues(values)
      }
      facts.set(column.index, found)
    }
    return found ?? { sample: '', hasSeparator: false, tooMany: false }
  }

  const surveys = useDocumentStore((s) => s.sources).filter((s) => s.sourceType === 'survey')
  const appendSource = target === 'records' ? surveys.find((s) => s.guid === appendTo) : undefined
  const duplicates = duplicatesChoice ?? (appendSource ? 'skip' : 'add')

  const plan = useMemo((): ImportPlan => ({
    target, name: name.trim() || file.name, columns, locale: localeOf(i18n.language), duplicates
  }), [target, name, file.name, columns, i18n.language, duplicates])

  const effective = columns.map((c) => ({ column: c, role: effectiveRole(c, target) }))
  const used = effective.filter((c) => c.role !== 'ignore')
  const hasText = effective.some((c) => c.role === 'text')
  const undatedColumn = used.some((c) => c.role === 'attribute' && c.column.attributeType === 'date' && !c.column.dateOrder)
  const blocked = !grid || grid.rows.length === 0 ? null
    : target === 'documents' && !hasText ? 'needText'
      : used.length === 0 ? 'needColumn'
        : undatedColumn ? 'chooseDates' : null

  // What the project will receive, worked out in steps so the window keeps
  // answering with a large file.
  useEffect(() => {
    if (step !== 3 || !grid) return
    let stale = false
    setOutcome(null)
    setProgress(0)
    const existing = (appendSource?.formatData as SurveyFormatData | undefined)?.survey
    const steps = applySteps(grid, plan, {
      categories: useTagStore.getState().categories,
      documentNames: useDocumentStore.getState().sources.map((s) => s.name),
      ...(existing ? { firstOrdinal: existing.respondents.length } : {})
    })
    const run = (): void => {
      if (stale) return
      try {
        const next = steps.next()
        if (next.done) setOutcome(next.value)
        else {
          setProgress(next.value)
          setTimeout(run)
        }
      } catch (e) {
        setError(errorMessage(e))
      }
    }
    setTimeout(run)
    return () => { stale = true }
  }, [step, grid, plan, appendSource])

  const askLexical = target === 'records' && hasText && !(appendSource && labiiaData().tables[appendSource.guid])
  const canImport = !!outcome && outcome.counts.items > 0 && !importing && (!askLexical || lexicalUnit !== null)

  const runImport = (): void => {
    if (!outcome || !grid) return
    setImporting(true)
    // Painted first: writing a large import takes a moment.
    setTimeout(() => {
      try {
        const done = commitImport(outcome, plan, {
          folderGuid,
          ...(askLexical && lexicalUnit ? { lexicalUnit } : {}),
          ...(appendSource ? { appendTo: appendSource.guid } : {}),
          csv: target === 'records' ? toCsv(keptCells(grid, plan)) : ''
        })
        if (!done) return setImporting(false)
        const a = done.appended
        if (a) {
          const kept = a.keptCoded ? ` ${tt('keptCoded', { count: a.keptCoded })}` : ''
          void window.api.showMessage(tt('appendResult', { added: a.added, replaced: a.replaced, skipped: a.skipped }) + kept, 'info')
        }
        onClose(true)
      } catch (e) {
        setError(errorMessage(e))
        setImporting(false)
      }
    }, 30)
  }

  const change = (index: number, patch: Partial<ColumnPlan>): void => {
    // Only one column identifies the rows and only one names them.
    const single = patch.role === 'id' || patch.role === 'name' ? patch.role : undefined
    setEdited({
      base: profiled,
      columns: columns.map((c): ColumnPlan => c.index === index ? { ...c, ...patch }
        : single && c.role === single ? { ...c, role: 'metadata' } : c)
    })
  }

  /** A type chosen by hand reads the column as the first guess would have. */
  const changeType = (column: ColumnPlan, type: string): void => {
    if (!grid) return
    if (type === 'yesno') return change(column.index, { attributeType: 'list', boolean: true })
    const values = columnValues(grid, column.index)
    const locale = localeOf(i18n.language)
    const patch: Partial<ColumnPlan> = { attributeType: type as TagCategoryType, boolean: false }
    if (type === 'numeric') patch.decimal = detectDecimal(values, defaultDecimal(grid.origin, locale))
    if (type === 'date') {
      const { order, ambiguous } = detectDateOrder(values, locale.dateOrder)
      patch.dateOrder = ambiguous ? undefined : order
      patch.ambiguousDate = ambiguous
    }
    change(column.index, patch)
  }

  const select = (label: string, value: string, onChange: (v: string) => void, choices: [string, string][], visible = true) => (
    <label style={fieldStyle}>
      {visible && <span style={labelStyle}>{label}</span>}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={inputStyle}>
        {choices.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )

  const radio = (group: string, checked: boolean, onChange: () => void, title: string, help?: string) => (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '4px 0' }}>
      <input type="radio" name={group} checked={checked} onChange={onChange} />
      <span>
        <span style={{ fontWeight: 500 }}>{title}</span>
        {help && <span style={{ display: 'block', color: 'var(--text-muted)' }}>{help}</span>}
      </span>
    </label>
  )

  const fileStep = table && grid && (
    <>
      <p style={noteStyle}>{tt('size', { rows: grid.rows.length, columns: grid.headerRows[0]?.length ?? 0 })}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
        {table.sheets.length > 1 && select(tt('sheet'), String(table.sheet), (v) => setOptions({ ...options, sheet: +v }),
          table.sheets.map((s, i) => [String(i), s]))}
        {table.kind === 'delimited' && select(tt('delimiter'), table.delimiter ?? NO_DELIMITER, (v) => setOptions({ ...options, delimiter: v }), [
          ...DELIMITERS.map(([v, key]): [string, string] => [v, tt(key)]),
          [NO_DELIMITER, tt('delimiterNone')]
        ])}
        {table.encoding && select(tt('encoding'), table.encoding, (v) => setOptions({ ...options, encoding: v }), ENCODINGS as [string, string][])}
        {!corpus && select(tt('preset'), preset, (v) => { setPreset(v as Preset); setHeaderCount(null) }, [
          ['table', tt('presetTable')], ['generic', tt('presetGeneric')], ['surveymonkey', 'SurveyMonkey'], ['microsoft-forms', 'Microsoft Forms']
        ])}
        {!corpus && preset !== 'surveymonkey' && preset !== 'microsoft-forms' && select(tt('headerRows'), String(headerCount), (v) => setHeaderCount(+v), [['1', '1'], ['2', '2']])}
      </div>
      {corpus && (
        <p style={noteStyle}>
          {tt('corpusNote')}{' '}
          {onImportAsDocument && <button type="button" className="secondary" onClick={onImportAsDocument}>{tt('asDocument')}</button>}
        </p>
      )}
      <div style={scrollStyle} tabIndex={0} role="region" aria-label={tt('sample')}>
        <table style={tableStyle}>
          <thead>
            {grid.headerRows.map((row, r) => (
              <tr key={r} style={{ background: 'var(--bg-secondary)' }}>
                {row.slice(0, SAMPLE_COLUMNS).map((cell, i) => <th key={i} style={thStyle}>{cell}</th>)}
              </tr>
            ))}
          </thead>
          <tbody>
            {grid.rows.slice(0, SAMPLE_ROWS).map((row, r) => (
              <tr key={r} style={{ borderTop: '1px solid var(--border-color)' }}>
                {row.slice(0, SAMPLE_COLUMNS).map((cell, i) => <td key={i} style={cellStyle} title={cell}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )

  const rowsStep = grid && (
    <>
      <fieldset style={fieldsetStyle}>
        <legend>{tt('rowsQuestion')}</legend>
        {radio('target', target === 'records', () => setTarget('records'), tt('records'),
          `${tt('recordsHelp')} ${tt('advised', { limit: DOCUMENTS_ADVISED_UP_TO })}`)}
        {radio('target', target === 'documents', () => setTarget('documents'), tt('documents'), tt('documentsHelp'))}
      </fieldset>
      {target === 'documents' && grid.rows.length > DOCUMENTS_ADVISED_UP_TO && (
        <p role="alert" style={warningStyle}>{tt('tooManyDocuments', { rows: grid.rows.length })}</p>
      )}
      {target === 'records' && surveys.length > 0 && select(tt('appendLabel'), appendTo, setAppendTo, [
        ['', tt('appendNew')], ...surveys.map((s): [string, string] => [s.guid, tt('appendTo', { name: s.name })])
      ])}
      {!appendSource && (
        <label style={{ ...fieldStyle, marginTop: 10 }}>
          <span style={labelStyle}>{tt(target === 'records' ? 'tableName' : 'folderName')}</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
        </label>
      )}
    </>
  )

  const roles: ColumnRole[] = target === 'records'
    ? ['text', 'closed', 'attribute', 'id', 'name', 'metadata', 'ignore']
    : ['text', 'attribute', 'id', 'name', 'ignore']

  const columnDetails = (column: ColumnPlan, role: ColumnRole, label: string) => {
    if (!grid) return null
    const decimalSelect = (show: boolean) => show && factsOf(column).hasSeparator &&
      select(`${tt('decimal')}: ${label}`, column.decimal ?? defaultDecimal(grid.origin, plan.locale), (v) => change(column.index, { decimal: v as Decimal }), [
        [',', tt('decimalComma')], ['.', tt('decimalPoint')]
      ], false)
    if (role === 'closed') {
      if (column.span) return null
      const kind = column.surveyType ?? 'single-choice'
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {select(`${tt('questionType')}: ${label}`, kind, (v) => change(column.index, { surveyType: v as Exclude<SurveyColumnType, 'metadata' | 'skip'> }), [
            ['single-choice', t('survey.type.singleChoice')], ['numeric', t('survey.type.numeric')],
            ...(kind === 'multi-select' ? [['multi-select', t('survey.type.multiSelect')] as [string, string]] : [])
          ], false)}
          {decimalSelect(kind === 'numeric')}
        </div>
      )
    }
    if (role !== 'attribute') return null
    const type = column.boolean ? 'yesno' : column.attributeType ?? 'text'
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <input type="text" aria-label={`${tt('attributeName')}: ${label}`} value={column.attributeName ?? ''}
          onChange={(e) => change(column.index, { attributeName: e.target.value })} style={{ ...inputStyle, width: 160 }} />
        {select(`${tt('type')}: ${label}`, type, (v) => changeType(column, v), [
          ['text', tt('typeText')], ['list', tt('typeList')], ['numeric', tt('typeNumber')], ['date', tt('typeDate')], ['yesno', tt('typeYesNo')]
        ], false)}
        {type === 'date' && select(`${tt('dateOrder')}: ${label}`, column.dateOrder ?? '', (v) => change(column.index, { dateOrder: (v || undefined) as DateOrder | undefined }), [
          ...(column.dateOrder ? [] : [['', tt('orderChoose')] as [string, string]]),
          ['dmy', tt('orderDmy')], ['mdy', tt('orderMdy')], ['ymd', tt('orderYmd')]
        ], false)}
        {decimalSelect(type === 'numeric')}
        {!column.span && !column.boolean && (type === 'text' || type === 'list') && (
          <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={column.cardinality === 'many'}
              onChange={(e) => change(column.index, e.target.checked ? { cardinality: 'many', splitOn: ';' } : { cardinality: 'one', splitOn: undefined })} />
            {tt('several')}
          </label>
        )}
        {column.ambiguousDate && !column.dateOrder && type === 'date' && <span role="alert" style={warningStyle}>{tt('ambiguous')}</span>}
        {!column.span && !column.boolean && (type === 'text' || type === 'list') && column.cardinality !== 'many' && factsOf(column).tooMany && (
          <span role="alert" style={warningStyle}>{tt('tooManyValues')}</span>
        )}
      </div>
    )
  }

  const columnsStep = grid && (
    <div style={scrollStyle}>
      <table style={tableStyle}>
        <thead>
          <tr style={{ background: 'var(--bg-secondary)' }}>
            <th style={thStyle}>{tt('column')}</th>
            <th style={thStyle}>{tt('role')}</th>
            <th style={{ ...thStyle, width: '100%' }}>{tt('details')}</th>
          </tr>
        </thead>
        <tbody>
          {effective.map(({ column, role }) => {
            const label = column.span ? column.attributeName ?? columnLabel(grid, column.index) : columnLabel(grid, column.index)
            const allowed = column.span ? roles.filter((r) => r === 'closed' || r === 'attribute' || r === 'ignore') : roles
            return (
              <tr key={column.index} style={{ borderTop: '1px solid var(--border-color)', background: role === 'ignore' ? 'var(--bg-tertiary)' : undefined }}>
                <td style={{ ...cellStyle, whiteSpace: 'normal', minWidth: 180 }}>
                  <div style={{ fontWeight: 500 }}>{label}</div>
                  <div style={{ color: 'var(--text-muted)' }}>{factsOf(column).sample || '—'}</div>
                </td>
                <td style={cellStyle}>
                  {select(`${tt('role')}: ${label}`, role, (v) => change(column.index, { role: v as ColumnRole }),
                    allowed.map((r) => [r, tt(ROLE_KEY[r])]), false)}
                </td>
                <td style={{ ...cellStyle, whiteSpace: 'normal', maxWidth: 'none' }}>{columnDetails(column, role, label)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  const listed = (items: { label: string; count: number }[]): string =>
    items.slice(0, 12).map((e) => `${e.label} (${e.count})`).join(', ') + (items.length > 12 ? '…' : '')
  const known = new Set(useTagStore.getState().categories.map((c) => valueKey(c.name)))
  const created = outcome?.attributes.filter((a) => !known.has(valueKey(a.name))).map((a) => a.name) ?? []
  const reused = outcome?.attributes.filter((a) => known.has(valueKey(a.name))).map((a) => a.name) ?? []

  const reviewStep = !outcome
    ? <p role="status">{tt('preparing', { percent: Math.round(progress * 100) })}</p>
    : (
      <div style={{ overflowY: 'auto' }}>
        <p style={{ fontWeight: 500 }}>{tt(target === 'records' ? 'willRecords' : 'willDocuments', { count: outcome.counts.items })}</p>
        {outcome.counts.withoutText > 0 && <p>{tt('withoutText', { count: outcome.counts.withoutText })}</p>}
        {outcome.empties.length > 0 && <p>{tt('emptyCells', { list: listed(outcome.empties) })}</p>}
        {outcome.unreadable.length > 0 && <p style={warningStyle}>{tt('unreadable', { list: listed(outcome.unreadable) })}</p>}
        {outcome.identifier !== undefined && (outcome.counts.duplicates > 0 || appendSource) && (
          <fieldset style={fieldsetStyle}>
            <legend>{tt(appendSource ? 'duplicatesAppend' : 'duplicates', { count: outcome.counts.duplicates })}</legend>
            {(['skip', 'replace', 'add'] as const).map((d) => (
              <span key={d} style={{ marginInlineEnd: 16, display: 'inline-block' }}>
                {radio('duplicates', duplicates === d, () => setDuplicates(d), tt(d === 'skip' ? 'dupSkip' : d === 'replace' ? 'dupReplace' : 'dupAdd'))}
              </span>
            ))}
          </fieldset>
        )}
        {created.length > 0 && <p>{tt('attributesNew', { list: created.join(', ') })}</p>}
        {reused.length > 0 && <p>{tt('attributesReused', { list: reused.join(', ') })}</p>}
        {outcome.attributes.length === 0 && <p>{tt('noAttributes')}</p>}
        {askLexical && (
          <fieldset style={fieldsetStyle} aria-required="true">
            <legend>{tt('lexicalQuestion')}</legend>
            {radio('lexical', lexicalUnit === 'row', () => setLexicalUnit('row'), tt('lexicalRow'))}
            {radio('lexical', lexicalUnit === 'whole', () => setLexicalUnit('whole'), tt('lexicalWhole'))}
            {lexicalUnit === null && <p style={noteStyle}>{tt('lexicalRequired')}</p>}
          </fieldset>
        )}
      </div>
    )

  const title = tt(corpus ? 'titleCorpus' : 'title')
  return (
    <div className="modal-overlay">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tabular-import-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape' && !importing) onClose(false) }}
        style={{ width: 900, maxWidth: '94vw', height: '80vh', display: 'flex', flexDirection: 'column', fontSize: 12 }}
      >
        <h2 id="tabular-import-title" style={{ margin: 0 }}>{title}</h2>
        <p style={noteStyle}>{file.name} — {tt('stepOf', { n: step + 1, step: tt(STEPS[step]) })}</p>
        {error && <p role="alert" style={warningStyle}>{tt('failed', { error })}</p>}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
          {reading && <p role="status">{tt('reading')}</p>}
          {!reading && step === 0 && fileStep}
          {step === 1 && rowsStep}
          {step === 2 && columnsStep}
          {step === 3 && reviewStep}
        </div>
        {blocked && step >= 2 && <p role="alert" style={warningStyle}>{tt(blocked)}</p>}
        {!reading && grid && grid.rows.length === 0 && <p role="alert" style={warningStyle}>{tt('noRows')}</p>}
        <div className="modal-actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="secondary" autoFocus disabled={importing} onClick={() => onClose(false)}>{t('common.cancel')}</button>
          {step > 0 && <button type="button" className="secondary" disabled={importing} onClick={() => setStep(step - 1)}>{tt('back')}</button>}
          {step < 3
            ? <button type="button" disabled={reading || !grid || grid.rows.length === 0 || (step === 2 && !!blocked)} onClick={() => setStep(step + 1)}>{tt('next')}</button>
            : <button type="button" disabled={!canImport || !!blocked} onClick={runImport}>{tt(importing ? 'importing' : 'import')}</button>}
        </div>
      </div>
    </div>
  )
}

const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 }
const labelStyle: React.CSSProperties = { fontSize: 11, color: 'var(--text-secondary)' }
const inputStyle: React.CSSProperties = { fontSize: 12, padding: '4px 8px' }
const noteStyle: React.CSSProperties = { marginTop: 4, marginBottom: 8, color: 'var(--text-muted)' }
const warningStyle: React.CSSProperties = { color: 'var(--danger, #b00)', margin: '4px 0' }
const fieldsetStyle: React.CSSProperties = { border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '6px 12px', margin: '8px 0' }
const scrollStyle: React.CSSProperties = { flex: 1, minHeight: 120, overflow: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 12 }
const thStyle: React.CSSProperties = {
  textAlign: 'start', padding: '6px 10px', borderBottom: '1px solid var(--border-color)', fontWeight: 600,
  fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: 'var(--bg-secondary)'
}
const cellStyle: React.CSSProperties = { padding: '6px 10px', verticalAlign: 'top', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
