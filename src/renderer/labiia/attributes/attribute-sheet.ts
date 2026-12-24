/**
 * Updating attributes from a spreadsheet, typically the grid exported and
 * changed outside the program: whose row each line is, and which cells say
 * something else than the project does. Nothing is changed here; the person
 * sees the differences first.
 */
import { columnLabel, cleanHeader, type Grid } from '../tabular-import/model'
import { detectDateOrder, detectDecimal, localeOf, type Locale } from '../tabular-import/values'
import {
  cellValue, displayValues, planCell, shownLocale,
  type CellChange, type GridAttribute, type GridKind, type GridLabels, type GridSubject, type InvalidReason
} from './attribute-grid-model'
import { valueKey } from './subjects'

/** The column of the exported sheet that says whose row it is, whatever the
 *  subjects are called. The same in every language. */
export const ID_COLUMN = 'labiia_id'

export type MatchBy = 'program' | 'name' | 'id'

/** The headers of the columns that only describe the subject, as the export
 *  writes them in any of the three languages. */
const NAME_HEADERS = ['nome', 'nombre', 'name']
const ID_HEADERS = ['identificador', 'identifier', 'id']
const TYPE_HEADERS = ['tipo', 'type']
const FOLDER_HEADERS = ['pasta', 'carpeta', 'folder']

const headerKeys = (grid: Grid): string[] => (grid.headerRows[0] ?? []).map((h) => valueKey(cleanHeader(h)))

export function guessMatch(grid: Grid, kind: GridKind): { column: number; by: MatchBy } {
  const headers = headerKeys(grid)
  const program = headers.indexOf(ID_COLUMN)
  if (program >= 0) return { column: program, by: 'program' }
  const name = headers.findIndex((h) => NAME_HEADERS.includes(h))
  if (name >= 0) return { column: name, by: 'name' }
  const id = kind === 'case' ? -1 : headers.findIndex((h) => ID_HEADERS.includes(h))
  return id >= 0 ? { column: id, by: 'id' } : { column: 0, by: 'name' }
}

/** The columns that hold what the export wrote about the subject itself, right
 *  after the identifier: never attributes, even when one has the same name. */
function descriptive(headers: string[], kind: GridKind): Set<number> {
  const out = new Set<number>()
  const start = headers.indexOf(ID_COLUMN)
  if (start < 0) return out
  out.add(start)
  const expected = [NAME_HEADERS, ...(kind === 'respondent' ? [ID_HEADERS] : []), TYPE_HEADERS, ...(kind === 'document' ? [FOLDER_HEADERS] : [])]
  let at = start + 1
  for (const words of expected) {
    if (!words.includes(headers[at])) continue
    out.add(at)
    at++
  }
  return out
}

export interface SheetColumn {
  index: number
  label: string
  /** Absent for a column that would become a new attribute. */
  categoryGuid?: string
}

/** The columns that can bring values: those named like an attribute, and the
 *  others, which the person may take as new attributes. */
export function sheetColumns(grid: Grid, matchColumn: number, attributes: readonly GridAttribute[], kind: GridKind): SheetColumn[] {
  const byName = new Map(attributes.map((a) => [valueKey(a.name), a.guid]))
  const skip = descriptive(headerKeys(grid), kind)
  return (grid.headerRows[0] ?? []).flatMap((header, index): SheetColumn[] => {
    if (index === matchColumn || skip.has(index) || !cleanHeader(header)) return []
    const label = columnLabel(grid, index)
    const categoryGuid = byName.get(valueKey(label))
    return [{ index, label, ...(categoryGuid ? { categoryGuid } : {}) }]
  })
}

export interface SheetDiff {
  id: string
  subject: GridSubject
  column: SheetColumn
  before: string | number | null
  after: string | number | null
  change: CellChange
}

export interface SheetPlan {
  diffs: SheetDiff[]
  /** Rows of the sheet that are nobody's. */
  unmatched: string[]
  /** Said by two rows, or shared by two subjects: left alone. */
  duplicated: string[]
  invalid: { subject: string; column: string; text: string; reason: InvalidReason }[]
}

export interface SheetOptions {
  kind: GridKind
  subjects: readonly GridSubject[]
  attributes: readonly GridAttribute[]
  matchColumn: number
  matchBy: MatchBy
  columns: readonly SheetColumn[]
  /** An empty cell takes the value away. Off, it changes nothing. */
  emptyClears: boolean
  uiLanguage: string
  labels: GridLabels
}

function subjectsBy({ subjects, attributes, matchBy, kind }: SheetOptions): Map<string, GridSubject[]> {
  const out = new Map<string, GridSubject[]>()
  const add = (written: string, subject: GridSubject): void => {
    const key = valueKey(written)
    if (!key) return
    const list = out.get(key)
    if (!list) out.set(key, [subject])
    else if (!list.includes(subject)) list.push(subject)
  }
  // A document's identifier is what it has of the "ID" attribute.
  const ids = matchBy === 'id' && kind === 'document' ? attributes.find((a) => valueKey(a.name) === 'id')?.values : undefined
  for (const s of subjects) {
    if (matchBy === 'program') add(s.id, s)
    else if (matchBy === 'name') {
      add(s.name, s)
      for (const alias of s.aliases ?? []) add(alias, s)
    } else if (kind === 'document') for (const v of ids?.get(s.key) ?? []) add(v, s)
    else add(s.identifier, s)
  }
  return out
}

const NO_VALUES: GridAttribute = {
  guid: '', name: '', type: 'text', many: false, options: [], absent: {}, values: new Map(), known: new Map()
}

export function planSheet(grid: Grid, options: SheetOptions): SheetPlan {
  const { matchColumn, labels } = options
  // A spreadsheet on this computer orders day and month as its region does.
  const spoken: Locale = { ...localeOf(options.uiLanguage), dateOrder: shownLocale(options.uiLanguage).dateOrder }
  const ours = headerKeys(grid).includes(ID_COLUMN)
  const byGuid = new Map(options.attributes.map((a) => [a.guid, a]))
  const columns = options.columns.map((column) => {
    const attribute = (column.categoryGuid ? byGuid.get(column.categoryGuid) : undefined) ?? { ...NO_VALUES, name: column.label }
    const values = grid.rows.map((r) => r[column.index] ?? '')
    const locale: Locale = {
      decimal: detectDecimal(values, grid.origin === 'xlsx' ? '.' : spoken.decimal),
      dateOrder: detectDateOrder(values, spoken.dateOrder).order
    }
    return { column, attribute, locale }
  })

  const subjects = subjectsBy(options)
  const times = new Map<string, number>()
  for (const row of grid.rows) {
    const key = valueKey(row[matchColumn] ?? '')
    if (key) times.set(key, (times.get(key) ?? 0) + 1)
  }

  const plan: SheetPlan = { diffs: [], unmatched: [], duplicated: [], invalid: [] }
  const duplicated = new Set<string>()
  for (const row of grid.rows) {
    const written = (row[matchColumn] ?? '').trim()
    const key = valueKey(written)
    if (!key) continue
    const found = subjects.get(key)
    if (times.get(key)! > 1 || (found?.length ?? 0) > 1) {
      duplicated.add(written)
      continue
    }
    if (!found) {
      plan.unmatched.push(written)
      continue
    }
    const subject = found[0]
    for (const { column, attribute, locale } of columns) {
      const cell = (row[column.index] ?? '').trim()
      if (!cell && !options.emptyClears) continue
      // A spreadsheet that opens the exported CSV takes the zeros off the
      // front of a code; that is not somebody changing it.
      if (ours && grid.origin === 'csv' && attribute.type === 'text' && /^\d+$/.test(cell)) {
        const had = attribute.values.get(subject.key)
        if (had?.length === 1 && /^0+\d+$/.test(had[0]) && had[0].replace(/^0+(?=\d)/, '') === cell) continue
      }
      // The exported CSV writes numbers with a point; a comma was typed by hand.
      const read = ours && attribute.type === 'numeric' && !cell.includes(',') ? { ...locale, decimal: '.' as const } : locale
      const change = planCell(attribute, subject.key, cell, read, labels)
      if (change.kind === 'same') continue
      if (change.kind === 'invalid') {
        plan.invalid.push({ subject: subject.name, column: column.label, text: change.text, reason: change.reason })
        continue
      }
      plan.diffs.push({
        id: `${subject.key}\u0000${column.index}`,
        subject,
        column,
        before: cellValue(attribute, subject.key, labels),
        after: change.kind === 'set' ? displayValues(attribute, change.values, labels)
          : change.kind === 'absent' ? labels[change.state] : null,
        change
      })
    }
  }
  plan.duplicated = [...duplicated]
  return plan
}
