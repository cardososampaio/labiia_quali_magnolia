/**
 * The rules of the grid, apart from how it is drawn: which rows are shown and
 * in what order, which columns, and what copying and pasting cells mean. The
 * screen and every export take their rows from here, so a file has what was
 * seen.
 */
import { formatDate, formatNumber } from '../../i18n'
import type { CellValue, ColumnDef, GridState, SortKey } from './columns'

export const MAX_SORT_KEYS = 3

/** For comparing without capitals or accents: "Ação" is found by "acao". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function cellText(value: CellValue): string {
  return value === null ? '' : String(value)
}

/** A cell as it reads on screen. Full dates in the interface's way. */
export function displayValue(value: CellValue, kind: ColumnDef<unknown>['kind']): string {
  if (value === null) return ''
  if (kind === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value))
    if (m) return formatDate(new Date(+m[1], +m[2] - 1, +m[3]))
  }
  if (kind === 'number' && typeof value === 'number') return formatNumber(value, { useGrouping: false, maximumFractionDigits: 6 })
  return String(value)
}

const isEmpty = (value: CellValue): boolean => value === null || value === ''

export function makeCollator(locale: string): Intl.Collator {
  return new Intl.Collator(locale || undefined, { sensitivity: 'base', numeric: true })
}

/** Two filled cells of a column. Numbers that are not numbers ("2; 3") come
 *  after those that are; ISO dates order as text does. */
function compareFilled(a: CellValue, b: CellValue, kind: ColumnDef<unknown>['kind'], collator: Intl.Collator): number {
  if (kind === 'number') {
    const na = typeof a === 'number'
    const nb = typeof b === 'number'
    if (na && nb) return (a as number) - (b as number)
    if (na !== nb) return na ? -1 : 1
  } else if (kind === 'date') {
    const sa = String(a)
    const sb = String(b)
    return sa < sb ? -1 : sa > sb ? 1 : 0
  }
  return collator.compare(String(a), String(b))
}

/** Rows ordered by up to three columns. Empty cells come last whichever the
 *  direction, and rows that are equal keep the order they came in. */
export function sortRows<R>(rows: R[], columns: ColumnDef<R>[], sort: SortKey[], locale: string): R[] {
  const byId = new Map(columns.map((c) => [c.id, c]))
  const keys = sort.slice(0, MAX_SORT_KEYS).flatMap((k) => {
    const column = byId.get(k.columnId)
    return column ? [{ column, sign: k.descending ? -1 : 1 }] : []
  })
  if (keys.length === 0 || rows.length < 2) return rows
  const collator = makeCollator(locale)
  // Each cell is read once, not at every comparison.
  const values = keys.map(({ column }) => rows.map(column.sortValue ?? column.get))
  const order = rows.map((_, i) => i)
  order.sort((i, j) => {
    for (let k = 0; k < keys.length; k++) {
      const a = values[k][i]
      const b = values[k][j]
      const ea = isEmpty(a)
      const eb = isEmpty(b)
      if (ea || eb) {
        if (ea && eb) continue
        return ea ? 1 : -1
      }
      const c = compareFilled(a, b, keys[k].column.kind, collator)
      if (c !== 0) return c * keys[k].sign
    }
    return i - j
  })
  return order.map((i) => rows[i])
}

/** Rows whose cells hold what is typed in each column's filter. A column with
 *  a closed list is filtered by one of its values; a cell with several values
 *  ("a; b") has each of them. Numbers and dates are found as they read on
 *  screen ("3,5", "09/03/2026") and as they are stored. */
export function filterRows<R>(rows: R[], columns: ColumnDef<R>[], filters: Record<string, string>): R[] {
  const active = columns.flatMap((column) => {
    const typed = filters[column.id]
    if (!typed) return []
    return [{ column, wanted: foldText(typed), exact: !!column.options }]
  })
  if (active.length === 0) return rows
  return rows.filter((row) =>
    active.every(({ column, wanted, exact }) => {
      const stored = column.get(row)
      const value = foldText(cellText(stored))
      if (exact) return value === wanted || value.split('; ').includes(wanted)
      return value.includes(wanted) || (column.kind !== 'text' && foldText(displayValue(stored, column.kind)).includes(wanted))
    }))
}

export function applyGridState<R>(rows: R[], columns: ColumnDef<R>[], state: Pick<GridState, 'sort' | 'filters'>, locale: string): R[] {
  return sortRows(filterRows(rows, columns, state.filters), columns, state.sort, locale)
}

/** The columns shown, in their order. */
export function visibleColumns<R>(columns: ColumnDef<R>[], columnIds: string[]): ColumnDef<R>[] {
  const byId = new Map(columns.map((c) => [c.id, c]))
  return columnIds.flatMap((id) => byId.get(id) ?? [])
}

/** A click on a heading: ascending, descending, not ordered by it. With
 *  `additive` (Shift) the other orderings stay, up to three. */
export function nextSort(sort: SortKey[], columnId: string, additive: boolean): SortKey[] {
  const current = sort.find((k) => k.columnId === columnId)
  if (!additive) {
    if (!current || sort.length > 1) return [{ columnId, descending: false }]
    return current.descending ? [] : [{ columnId, descending: true }]
  }
  if (!current) return [...sort.slice(0, MAX_SORT_KEYS - 1), { columnId, descending: false }]
  if (!current.descending) return sort.map((k) => (k.columnId === columnId ? { columnId, descending: true } : k))
  return sort.filter((k) => k.columnId !== columnId)
}

export function moveColumn(columnIds: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || from >= columnIds.length) return columnIds
  const out = [...columnIds]
  const [moved] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(out.length, to)), 0, moved)
  return out
}

/** What was chosen about columns, kept between openings. A column in neither
 *  list is new to the person and follows its default. */
export interface ColumnChoice {
  shown: string[]
  hidden: string[]
}

export function resolveColumnIds<R>(columns: ColumnDef<R>[], choice: ColumnChoice | undefined): string[] {
  const usual = (): string[] => columns.filter((c) => c.defaultVisible).map((c) => c.id)
  if (!choice) return usual()
  const known = new Set(columns.map((c) => c.id))
  const out = choice.shown.filter((id) => known.has(id))
  const chosen = new Set([...choice.shown, ...choice.hidden])
  // A new column goes after the one it follows by default.
  columns.forEach((c, i) => {
    if (chosen.has(c.id) || !c.defaultVisible) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const before = out.indexOf(columns[j].id)
      if (before >= 0) { at = before + 1; break }
    }
    out.splice(at, 0, c.id)
  })
  // What was chosen may all be of another project or another kind of result.
  return out.length ? out : usual()
}

/** The choice after the person changes the columns. Columns this table
 *  doesn't have (another project's attributes, no page here) keep theirs. */
export function chooseColumns<R>(columns: ColumnDef<R>[], columnIds: string[], before: ColumnChoice | undefined): ColumnChoice {
  const here = new Set(columns.map((c) => c.id))
  const shown = new Set(columnIds)
  return {
    shown: [...columnIds, ...(before?.shown ?? []).filter((id) => !here.has(id))],
    hidden: [...columns.map((c) => c.id).filter((id) => !shown.has(id)), ...(before?.hidden ?? []).filter((id) => !here.has(id))]
  }
}

// ── Clipboard ─────────────────────────────────────────────────────────

/** Tab-separated, one line a row, as spreadsheets paste it. Tabs and line
 *  breaks inside a cell become spaces, so a cell stays a cell. */
export function toTsv(cells: string[][]): string {
  return cells.map((row) => row.map((c) => c.replace(/\s*[\t\r\n]+\s*/g, ' ')).join('\t')).join('\n')
}

/** What a spreadsheet copies: cells between tabs, rows on lines, and a cell
 *  holding either of those between quotes, with its quotes doubled. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const ch = text[i]
    if (ch === '"' && cell === '') {
      // Quoted only when the closing quote ends the cell: ‘"yes", he said’ is not.
      let j = i + 1
      let inside = ''
      while (j < n && !(text[j] === '"' && text[j + 1] !== '"')) {
        inside += text[j]
        j += text[j] === '"' ? 2 : 1
      }
      if (j < n && (j + 1 === n || '\t\r\n'.includes(text[j + 1]))) {
        cell = inside
        i = j + 1
        continue
      }
    }
    if (ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
    i++
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row) }
  return rows
}

export interface GridCellValue<R> {
  row: R
  column: ColumnDef<R>
  value: string
}

export function canEdit<R>(column: ColumnDef<R>, row: R): boolean {
  return typeof column.editable === 'function' ? column.editable(row) : !!column.editable
}

/**
 * Where pasted cells go. A block goes from the current cell on, over the rows
 * and columns as they are shown; a single value goes to every cell of the
 * selection (`fill`), which is how a column is filled at once. Cells that may
 * not be changed, and what falls outside the table, are left out.
 */
export function planPaste<R>(
  cells: string[][],
  rows: R[],
  columns: ColumnDef<R>[],
  at: { row: number; column: number },
  fill: { rows: number[]; columns: number[] }
): GridCellValue<R>[] {
  if (cells.length === 0) return []
  const out: GridCellValue<R>[] = []
  const put = (r: number, c: number, value: string): void => {
    const row = rows[r]
    const column = columns[c]
    if (row !== undefined && column && canEdit(column, row)) out.push({ row, column, value })
  }
  if (cells.length === 1 && cells[0].length === 1) {
    for (const r of fill.rows) for (const c of fill.columns) put(r, c, cells[0][0])
    return out
  }
  cells.forEach((line, i) => line.forEach((value, j) => put(at.row + i, at.column + j, value)))
  return out
}
