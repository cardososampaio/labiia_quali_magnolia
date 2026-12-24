/**
 * The tabular import, without the screen: a grid of texts read from a file,
 * what each column is (guessed by `profileColumns`, changed by the person),
 * and what the project receives (`applyPlan`).
 *
 * A row becomes either a record of a survey source, as survey imports always
 * did, or a document of its own. In both, an attribute column gives real
 * characteristics to the record or document, so grouping, filtering and the
 * variables of the lexical analyses work with it.
 */
import type {
  SurveyColumn,
  SurveyColumnType,
  SurveyData,
  SurveyQuestion,
  SurveyQuestionType,
  SurveyRespondent,
  TagCategory,
  TagCategoryType
} from '../../models/types'
import { detectSurveyFormat } from '../../utils/survey/format-detect'
import { parseSurveyGrid } from '../../utils/survey/survey-parser'
import { cleanCellText } from '../../utils/survey/cell-text'
import { generateGuid } from '../../utils/guid'
import { t } from '../../i18n'
import { valueKey } from '../attributes/subjects'
import {
  asBoolean,
  booleanSpellings,
  detectDateOrder,
  detectDecimal,
  hasLeadingZero,
  localeOf,
  looksLikeDate,
  looksNumeric,
  normalizeNumber,
  parseDate,
  type DateOrder,
  type Decimal,
  type Locale
} from './values'

export type { DateOrder, Decimal, Locale } from './values'

export interface Grid {
  headerRows: string[][]
  rows: string[][]
  origin: 'csv' | 'xlsx' | 'iramuteq'
  /** IRaMuTeQ: the column that holds the texts. */
  textColumn?: number
}

export type RowTarget = 'records' | 'documents'
/** `metadata` is kept with the record without becoming a characteristic. */
export type ColumnRole = 'id' | 'name' | 'text' | 'attribute' | 'closed' | 'metadata' | 'ignore'

export interface ColumnPlan {
  index: number
  /** All the columns of a multiple-choice question, `index` first. */
  span?: number[]
  role: ColumnRole
  attributeType?: TagCategoryType
  attributeName?: string
  surveyType?: SurveyQuestionType
  cardinality?: 'one' | 'many'
  splitOn?: string
  /** A list of yes and no, shown as a checkbox. */
  boolean?: boolean
  decimal?: Decimal
  /** Left out while the dates read both ways and nobody has chosen. */
  dateOrder?: DateOrder
  ambiguousDate?: boolean
}

export interface ImportPlan {
  target: RowTarget
  name: string
  columns: ColumnPlan[]
  locale: Locale
  duplicates: 'skip' | 'replace' | 'add'
}

/** Above this many rows a table is advised instead of one document per row. */
export const DOCUMENTS_ADVISED_UP_TO = 2000

/** How the columns are first guessed: the two survey tools, a questionnaire
 *  from anywhere else (every column a question) or a table of data. */
export type Preset = 'surveymonkey' | 'microsoft-forms' | 'generic' | 'table'

export function detectPreset(rows: string[][]): Preset {
  const found = detectSurveyFormat(rows)
  return found.confident && found.format !== 'generic' ? found.format : 'table'
}

export function headerCountOf(preset: Preset): number {
  return preset === 'surveymonkey' ? 2 : 1
}

export function toGrid(rows: string[][], headerCount: number, origin: Grid['origin'], textColumn?: number): Grid {
  return {
    headerRows: rows.slice(0, headerCount),
    rows: rows.slice(headerCount),
    origin,
    ...(textColumn === undefined ? {} : { textColumn })
  }
}

/** A header cell on one line, without the HTML some survey tools put in it. */
export function cleanHeader(raw: string | undefined): string {
  return cleanCellText((raw ?? '').replace(/[\u0000-\u001f]+/g, ' '))
}

/** What a column is called: its header, or both of them. */
export function columnLabel(grid: Grid, index: number): string {
  const first = grid.headerRows[0] ?? []
  let top = cleanHeader(first[index])
  if (grid.headerRows.length < 2) return top || t('surveyImport.emptyHeader')
  // A heading over several columns is written only above the first one.
  for (let i = index - 1; !top && i >= 0; i--) top = cleanHeader(first[i])
  const sub = cleanHeader(grid.headerRows[1][index])
  const parts = [top, /^(open-ended )?response$/i.test(sub) || sub === top ? '' : sub].filter(Boolean)
  return parts.join(' — ') || t('surveyImport.emptyHeader')
}

/** The tags survey tools leave in cells. Anything else between angle brackets,
 *  such as "<not informed>", is what the person wrote. */
const HTML_TAG = /<\/?(?:br|p|b|i|u|a|em|strong|span|div|font|ul|ol|li|sup|sub)(?:\s+[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s<>"']+))*\s*\/?>/gi

/** A cell on one line without markup, skipped for the usual cell that has
 *  nothing to clean: a large sheet has hundreds of thousands of them. */
function cleanCell(raw: string | undefined): string {
  const v = raw ?? ''
  if (!/[<&]|\s{2}|[^\S ]/.test(v)) return v.trim()
  // The brackets that are left are hidden from `cleanCellText`, which would
  // take them for tags.
  const kept = v.replace(HTML_TAG, ' ').replace(/</g, '\u0001').replace(/>/g, '\u0002')
  return cleanCellText(kept).replace(/\u0001/g, '<').replace(/\u0002/g, '>')
}

/** The decimal mark to assume when the values don't tell: a workbook stores
 *  its numbers with a point, whatever the language. */
export function defaultDecimal(origin: Grid['origin'], locale: Locale): Decimal {
  return origin === 'xlsx' ? '.' : locale.decimal
}

export function columnValues(grid: Grid, index: number): string[] {
  return grid.rows.map((row) => row[index] ?? '')
}

// ── Guessing what each column is ─────────────────────────────────────

const NAME_HEADER = /^(nome|name|nombre|participante|participant|t[ií]tulo|title)\b/i
const ID_HEADER = /^(id\b|.*\bid$|.*_id$|identificador|identifier|c[oó]digo|code|protocolo|matr[ií]cula)|^(n[ºo°.]|n[uú]mero|number)$/i
const TEXT_HEADER = /texto|text\b|respost|coment|resumo|abstract|conte[uú]do|content|opini|respuesta|resumen|answer|comment|body|descri/i

interface Profile {
  filled: number
  distinct: number
  averageLength: number
  averageWords: number
  numeric: boolean
  date: boolean
  spellings?: { yes?: string; no?: string }
  decimal: Decimal
  order: DateOrder
  ambiguous: boolean
}

function profileValues(values: string[], locale: Locale, origin: Grid['origin']): Profile {
  const filled = values.map((v) => v.trim()).filter(Boolean)
  const n = filled.length || 1
  let length = 0
  let words = 0
  let numbers = 0
  let dates = 0
  for (const v of filled) {
    length += v.length
    words += v.split(/\s+/).length
    if (looksNumeric(v)) numbers++
    else if (looksLikeDate(v)) dates++
  }
  const date = filled.length > 0 && dates / n >= 0.9
  const { order, ambiguous } = date ? detectDateOrder(filled, locale.dateOrder) : { order: locale.dateOrder, ambiguous: false }
  const numeric = filled.length > 0 && numbers / n >= 0.95 && !filled.some(hasLeadingZero)
  return {
    filled: filled.length,
    distinct: new Set(filled.map(valueKey)).size,
    averageLength: length / n,
    averageWords: words / n,
    numeric,
    date,
    spellings: date ? undefined : booleanSpellings(filled),
    decimal: detectDecimal(filled, defaultDecimal(origin, locale)),
    order,
    ambiguous
  }
}

/** Nearly a value per row: as characteristics it would make thousands of them. */
export function hasTooManyValues(values: readonly string[]): boolean {
  const filled = values.map((v) => v.trim()).filter(Boolean)
  return filled.length > 50 && new Set(filled.map(valueKey)).size > filled.length / 2
}

/** What the column would be if it were an attribute. */
function attributeGuess(p: Profile): Partial<ColumnPlan> {
  if (p.date) {
    return { attributeType: 'date', cardinality: 'one', ...(p.ambiguous ? { ambiguousDate: true } : { dateOrder: p.order }) }
  }
  if (p.spellings) return { attributeType: 'list', cardinality: 'one', boolean: true }
  if (p.numeric) return { attributeType: 'numeric', cardinality: 'one', decimal: p.decimal }
  const list = p.distinct <= 20 && p.distinct < p.filled / 2
  return { attributeType: list ? 'list' : 'text', cardinality: 'one' }
}

/** Several answers in a cell, separated by ";". */
function severalValues(values: string[], p: Profile): boolean {
  const filled = values.filter((v) => v.trim())
  if (filled.filter((v) => v.includes(';')).length < filled.length * 0.2) return false
  const parts = filled.flatMap((v) => v.split(';').map((x) => x.trim()).filter(Boolean))
  return parts.length > 0 && parts.reduce((s, x) => s + x.length, 0) / parts.length < 30
    && new Set(parts.map(valueKey)).size < p.distinct
}

function profileTable(grid: Grid, locale: Locale): ColumnPlan[] {
  const width = Math.max(0, ...grid.headerRows.map((r) => r.length))
  const taken = { id: false, name: false }
  return Array.from({ length: width }, (_, index): ColumnPlan => {
    const values = columnValues(grid, index)
    const p = profileValues(values, locale, grid.origin)
    const header = cleanHeader(grid.headerRows.map((r) => r[index]).filter(Boolean).pop())
    const many = severalValues(values, p)
    const column: ColumnPlan = {
      index,
      role: 'attribute',
      attributeName: columnLabel(grid, index),
      ...attributeGuess(p),
      ...(many ? { attributeType: 'list' as const, cardinality: 'many' as const, splitOn: ';', boolean: false } : {})
    }
    if (grid.origin === 'iramuteq') {
      if (index === grid.textColumn) column.role = 'text'
      else if (values.some((v) => v.includes('; '))) Object.assign(column, { cardinality: 'many', splitOn: ';' })
      return column
    }
    const textual = !many && !p.numeric && !p.date
      && (p.averageLength >= 30 || p.averageWords >= 5 || (TEXT_HEADER.test(header) && p.averageLength >= 15))
    if (p.filled === 0) column.role = 'ignore'
    else if (!taken.id && ID_HEADER.test(header) && !textual && p.distinct >= p.filled * 0.9) {
      column.role = 'id'
      taken.id = true
    } else if (!taken.name && NAME_HEADER.test(header) && !p.numeric && !textual) {
      column.role = 'name'
      taken.name = true
    } else if (textual) column.role = 'text'
    else if (!p.date && !p.numeric && !p.spellings && !many && hasTooManyValues(values)) {
      column.role = taken.id ? 'metadata' : 'id'
      taken.id = true
    }
    return column
  })
}

/** The survey presets read the columns exactly as the survey import always
 *  has: same types, same multiple-choice groups. */
function profileSurvey(grid: Grid, locale: Locale, preset: Exclude<Preset, 'table'>): ColumnPlan[] {
  const survey = parseSurveyGrid([...grid.headerRows, ...grid.rows], '', preset)
  const indexOf = new Map(survey.columns.map((c) => [c.id, c.index]))
  const metadata = new Set(survey.metadataColumnIds.map((id) => indexOf.get(id)))
  const lead = new Map(survey.questions.map((q) => [indexOf.get(q.columns[0].columnId), q]))
  const grouped = new Set(survey.questions.flatMap((q) => q.columns.slice(1).map((c) => indexOf.get(c.columnId))))
  return survey.columns.flatMap((c): ColumnPlan[] => {
    if (grouped.has(c.index)) return []
    const values = columnValues(grid, c.index)
    const base = { index: c.index, attributeName: columnLabel(grid, c.index), ...attributeGuess(profileValues(values, locale, grid.origin)) }
    if (metadata.has(c.index)) return [{ ...base, role: 'metadata' }]
    const q = lead.get(c.index)
    if (!q) return [{ ...base, role: 'ignore' }]
    const span = q.columns.length > 1 ? q.columns.map((x) => indexOf.get(x.columnId)!) : undefined
    return [{
      ...base,
      ...(span ? { span, attributeName: q.text, attributeType: 'list' as const, cardinality: 'many' as const, boolean: false } : {}),
      role: q.type === 'open-ended' ? 'text' : 'closed',
      surveyType: q.type
    }]
  })
}

export function profileColumns(grid: Grid, uiLanguage: string, preset?: Preset): ColumnPlan[] {
  const locale = localeOf(uiLanguage)
  const chosen = grid.origin === 'iramuteq' ? 'table' : preset ?? detectPreset([...grid.headerRows, ...grid.rows])
  // The two-row layout can't be read without its second row.
  if (chosen === 'table' || (chosen === 'surveymonkey' && grid.headerRows.length < 2)) return profileTable(grid, locale)
  return profileSurvey(grid, locale, chosen)
}

/** The role a column really has where the rows go: a document has no closed
 *  questions, and keeps nothing that isn't an attribute. */
export function effectiveRole(column: ColumnPlan, target: RowTarget): ColumnRole {
  if (target === 'records') return column.role
  if (column.role === 'closed') return 'attribute'
  return column.role === 'metadata' ? 'ignore' : column.role
}

/** The sheet as the project keeps it beside the table: without the columns the
 *  researcher ignored, which may hold what must not be there (names, documents). */
export function keptCells(grid: Grid, plan: ImportPlan): string[][] {
  const ignored = new Set(plan.columns.flatMap((c) => (effectiveRole(c, plan.target) === 'ignore' ? c.span ?? [c.index] : [])))
  const rows = [...grid.headerRows, ...grid.rows]
  return ignored.size === 0 ? rows : rows.map((row) => row.filter((_, i) => !ignored.has(i)))
}

// ── Applying the plan ────────────────────────────────────────────────

export interface ApplyContext {
  /** The project's attributes: one of the same name is used again. */
  categories?: readonly Pick<TagCategory, 'name' | 'type'>[]
  documentNames?: Iterable<string>
  /** Records already in the survey that rows are added to. */
  firstOrdinal?: number
}

export interface PlannedAttribute {
  name: string
  type: TagCategoryType
  cardinality: 'one' | 'many'
  /** The project has it already. */
  reused: boolean
  /** How yes and no are written, for a checkbox. */
  boolean?: { yes?: string; no?: string }
}

export interface ImportOutcome {
  survey?: SurveyData
  documents?: { name: string; content: string }[]
  attributes: PlannedAttribute[]
  /** `item` is the position of a respondent or document; `attribute` of an attribute. */
  assignments: { item: number; attribute: number; value: string }[]
  counts: { rows: number; items: number; duplicates: number; withoutText: number }
  /** Used columns with empty cells. */
  empties: { label: string; count: number }[]
  /** Values that are not the date or number their attribute asks for: kept as written. */
  unreadable: { label: string; count: number }[]
  /** The column that tells rows apart, when there is one. */
  identifier?: number
}

function identifierColumn(grid: Grid, columns: ColumnPlan[]): number | undefined {
  return (columns.find((c) => c.role === 'id')
    ?? columns.find((c) => c.role === 'metadata' && /^(respondent\s*)?id$/i.test(columnLabel(grid, c.index))))?.index
}

/** The rows that go in, in the order of the file. */
function keptRows(grid: Grid, identifier: number | undefined, duplicates: ImportPlan['duplicates']): { kept: number[]; repeated: number; blank: number } {
  // A blank line between rows is nobody. In a file of one column it can be
  // someone who didn't answer.
  const oneColumn = (grid.headerRows[0]?.length ?? 0) < 2
  const all = grid.rows.flatMap((row, i) => (oneColumn || row.some((c) => c.trim()) ? [i] : []))
  const blank = grid.rows.length - all.length
  if (identifier === undefined) return { kept: all, repeated: 0, blank }
  const first = new Map<string, number>()
  const last = new Map<string, number>()
  let repeated = 0
  for (const i of all) {
    const key = valueKey(grid.rows[i][identifier] ?? '')
    if (!key) continue
    if (first.has(key)) repeated++
    else first.set(key, i)
    last.set(key, i)
  }
  if (duplicates === 'add' || repeated === 0) return { kept: all, repeated, blank }
  const chosen = duplicates === 'skip' ? first : last
  return {
    kept: all.filter((i) => {
      const key = valueKey(grid.rows[i][identifier] ?? '')
      return !key || chosen.get(key) === i
    }),
    repeated,
    blank
  }
}

/** A name not used yet: "Name", "Name (2)", "Name (3)"… */
export function uniqueNamer(taken: Iterable<string> = []): (name: string) => string {
  const used = new Set<string>()
  for (const name of taken) used.add(valueKey(name))
  const next = new Map<string, number>()
  return (name) => {
    let candidate = name
    let n = next.get(valueKey(name)) ?? 2
    while (used.has(valueKey(candidate))) candidate = `${name} (${n++})`
    next.set(valueKey(name), n)
    used.add(valueKey(candidate))
    return candidate
  }
}

/** One attribute column: how its cells are read into values. */
interface AttributeColumn {
  column: ColumnPlan
  attribute: number
  label: string
  unreadable: number
  /** The option each column of a multiple-choice question stands for. */
  options?: string[]
}

const PROGRESS_EVERY = 2000

/** `applyPlan` in steps, yielding the share done, so a long import can show it. */
export function* applySteps(grid: Grid, plan: ImportPlan, context: ApplyContext = {}): Generator<number, ImportOutcome> {
  const columns = plan.columns.map((c) => ({ ...c, role: effectiveRole(c, plan.target) })).filter((c) => c.role !== 'ignore')
  const identifier = identifierColumn(grid, columns)
  const { kept, repeated, blank } = keptRows(grid, identifier, plan.duplicates)
  const header = (row: number, i: number): string => grid.headerRows[row]?.[i] ?? ''
  const optionLabel = (i: number): string =>
    grid.headerRows.length > 1 ? cleanHeader(header(1, i)) : t('surveyParse.response')
  const span = (c: ColumnPlan): number[] => c.span ?? [c.index]

  const existing = new Map((context.categories ?? []).map((c) => [valueKey(c.name), c]))
  const nameIn = uniqueNamer()
  const attributes: PlannedAttribute[] = []
  const attributeColumns: AttributeColumn[] = []
  for (const column of columns) {
    const isId = column.role === 'id' && plan.target === 'documents'
    if (column.role !== 'attribute' && !isId) continue
    const label = columnLabel(grid, column.index)
    const name = nameIn((isId ? 'ID' : (column.attributeName ?? label).trim()) || label)
    const before = existing.get(valueKey(name))
    const type = before?.type ?? (isId ? 'text' : column.attributeType ?? 'text')
    attributeColumns.push({
      column, label, unreadable: 0, attribute: attributes.length,
      ...(column.span ? { options: column.span.map((i) => cleanHeader(header(1, i)) || columnLabel(grid, i)) } : {})
    })
    attributes.push({
      name, type, reused: !!before,
      cardinality: column.span ? 'many' : column.cardinality ?? 'one',
      ...(column.boolean && type === 'list' ? { boolean: booleanSpellings(columnValues(grid, column.index)) } : {})
    })
  }

  const assignments: ImportOutcome['assignments'] = []
  const assign = (row: string[], item: number): void => {
    for (const a of attributeColumns) {
      const { column, attribute, options } = a
      const planned = attributes[attribute]
      if (options) {
        span(column).forEach((i, n) => {
          if ((row[i] ?? '').trim()) assignments.push({ item, attribute, value: options[n] })
        })
        continue
      }
      const cell = cleanCell(row[column.index])
      if (!cell) continue
      const parts = planned.cardinality === 'many' && column.splitOn
        ? cell.split(column.splitOn).map((v) => v.trim()).filter(Boolean)
        : [cell]
      for (let value of parts) {
        if (planned.type === 'date') {
          const date = parseDate(value, column.dateOrder ?? plan.locale.dateOrder)
          if (date) value = date
          else a.unreadable++
        } else if (planned.type === 'numeric') {
          const number = normalizeNumber(value, column.decimal ?? defaultDecimal(grid.origin, plan.locale))
          if (number !== undefined) value = number
          else a.unreadable++
        } else if (planned.boolean) {
          const said = asBoolean(value)
          if (said !== undefined) value = (said ? planned.boolean.yes : planned.boolean.no) ?? value
        }
        assignments.push({ item, attribute, value })
      }
    }
  }

  const emptyCells = new Map<number, number>()
  const countEmpties = (row: string[]): void => {
    for (const c of columns) {
      if (!span(c).some((i) => (row[i] ?? '').trim())) emptyCells.set(c.index, (emptyCells.get(c.index) ?? 0) + 1)
    }
  }

  const firstOf = (role: ColumnRole): ColumnPlan | undefined => columns.find((c) => c.role === role)
  const nameColumn = firstOf('name')
  const idColumn = firstOf('id')
  const cellOf = (row: string[], c: ColumnPlan | undefined): string => (c ? cleanCell(row[c.index]) : '')

  let survey: SurveyData | undefined
  let documents: ImportOutcome['documents']
  let withoutText = 0
  let step = 0

  if (plan.target === 'records') {
    const surveyColumns: SurveyColumn[] = []
    const questions: SurveyQuestion[] = []
    const metadata: { id: string; index: number; header: string }[] = []
    for (const column of columns) {
      if (column.role === 'attribute') continue
      const isQuestion = column.role === 'text' || column.role === 'closed'
      // A column switched from text to closed question is no longer open-ended.
      const closed = column.surveyType === 'open-ended' ? undefined : column.surveyType
      const type: SurveyColumnType = column.role === 'text' ? 'open-ended'
        : column.role === 'closed' ? closed ?? 'single-choice' : 'metadata'
      const made = span(column).map((i): SurveyColumn => ({
        id: generateGuid(),
        index: i,
        rawHeader: header(0, i),
        rawSubhead: header(1, i),
        cleanHeader: cleanHeader(header(0, i)),
        cleanSubhead: cleanHeader(header(1, i)),
        type
      }))
      surveyColumns.push(...made)
      if (isQuestion) {
        questions.push({
          id: generateGuid(),
          text: made[0].cleanHeader || columnLabel(grid, column.index),
          rawText: made[0].rawHeader,
          type: type as SurveyQuestionType,
          columns: made.map((c) => ({ columnId: c.id, optionLabel: optionLabel(c.index) }))
        })
      } else metadata.push({ id: made[0].id, index: column.index, header: made[0].cleanHeader })
    }
    surveyColumns.sort((a, b) => a.index - b.index)
    const indexOf = new Map(surveyColumns.map((c) => [c.id, c.index]))
    const named = (row: string[], pattern: RegExp): string => {
      for (const m of metadata) {
        const value = pattern.test(m.header) ? (row[m.index] ?? '').trim() : ''
        if (value) return value
      }
      return ''
    }

    const respondents: SurveyRespondent[] = []
    for (const ri of kept) {
      const row = grid.rows[ri]
      const values: Record<string, string> = {}
      for (const m of metadata) values[m.id] = row[m.index] ?? ''
      const answers: Record<string, string | string[]> = {}
      for (const q of questions) {
        if (q.type === 'multi-select') {
          answers[q.id] = q.columns.flatMap((c) => {
            const cell = (row[indexOf.get(c.columnId)!] ?? '').trim()
            return cell ? [c.optionLabel || cell] : []
          })
          continue
        }
        const i = indexOf.get(q.columns[0].columnId)!
        let answer = row[i] ?? ''
        // Stored with a decimal point: "3,14" would otherwise reach other programs as 314.
        if (q.type === 'numeric' && (columns.find((c) => c.index === i)?.decimal ?? defaultDecimal(grid.origin, plan.locale)) === ',') {
          answer = normalizeNumber(answer, ',') ?? answer
        }
        answers[q.id] = answer
      }
      const first = named(row, /^first\s*name$/i)
      const last = named(row, /^(last\s*name|lastname|surname)$/i)
      const rawRespondentId = cellOf(row, idColumn) || named(row, /^respondent\s*id$/i)
      const displayName = cellOf(row, nameColumn) || [first, last].filter(Boolean).join(' ') || cellOf(row, idColumn)
        // As text: a number would be written "1,234" or "1.234", and a
        // search for the row by its number would not find it.
        || t('surveyParse.respondentN', { n: String((context.firstOrdinal ?? 0) + ri + 1) })
      countEmpties(row)
      assign(row, respondents.length)
      respondents.push({
        id: generateGuid(),
        displayName,
        ...(rawRespondentId ? { rawRespondentId } : {}),
        metadata: values,
        answers
      })
      if (++step % PROGRESS_EVERY === 0) yield step / kept.length
    }
    survey = {
      name: plan.name,
      columns: surveyColumns,
      questions,
      metadataColumnIds: surveyColumns.filter((c) => c.type === 'metadata').map((c) => c.id),
      respondents
    }
  } else {
    const texts = columns.filter((c) => c.role === 'text')
    const labels = new Map(texts.map((c) => [c.index, columnLabel(grid, c.index)]))
    const name = uniqueNamer(context.documentNames)
    documents = []
    for (const ri of kept) {
      const row = grid.rows[ri]
      const parts = texts.flatMap((c) => {
        const body = (row[c.index] ?? '').replace(/\r\n?/g, '\n').trim()
        if (!body) return []
        return [texts.length > 1 ? `${labels.get(c.index)}\n${body}` : body]
      })
      if (++step % PROGRESS_EVERY === 0) yield step / kept.length
      if (parts.length === 0) {
        withoutText++
        continue
      }
      countEmpties(row)
      assign(row, documents.length)
      documents.push({
        name: name(cellOf(row, nameColumn) || cellOf(row, idColumn) || `${plan.name} ${ri + 1}`),
        content: parts.join('\n\n')
      })
    }
  }

  return {
    ...(survey ? { survey } : { documents }),
    attributes,
    assignments,
    counts: { rows: grid.rows.length - blank, items: (survey?.respondents ?? documents!).length, duplicates: repeated, withoutText },
    empties: columns.flatMap((c) => (emptyCells.get(c.index) ? [{ label: columnLabel(grid, c.index), count: emptyCells.get(c.index)! }] : [])),
    unreadable: attributeColumns.flatMap((a) => (a.unreadable ? [{ label: a.label, count: a.unreadable }] : [])),
    ...(identifier === undefined ? {} : { identifier })
  }
}

export function applyPlan(grid: Grid, plan: ImportPlan, context: ApplyContext = {}): ImportOutcome {
  const steps = applySteps(grid, plan, context)
  for (;;) {
    const next = steps.next()
    if (next.done) return next.value
  }
}
