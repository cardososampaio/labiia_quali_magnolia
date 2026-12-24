/**
 * What a table shows and exports: one description of the columns serves the
 * grid on screen and every file format, so a file always has what was seen.
 */

export type ColumnKind = 'text' | 'number' | 'date'

/** Dates are ISO ("2026-03-09", "2026-03" or "2026"); null is an empty cell. */
export type CellValue = string | number | null

export interface ColumnDef<R> {
  id: string
  /** Read when shown or exported, so it follows the interface's language. */
  header: () => string
  get: (row: R) => CellValue
  kind: ColumnKind
  defaultVisible: boolean
  /** Starting width, in pixels. */
  width?: number
  /** Long text: cut to one line in the grid and wrapped in Excel and Word. */
  long?: boolean
  /** Cells the researcher may change in the grid. */
  editable?: boolean | ((row: R) => boolean)
  /** The values offered when editing or filtering a cell of a closed list. */
  options?: () => string[]
  /** What ordering by this column compares, when it isn't what the cell shows. */
  sortValue?: (row: R) => CellValue
  /** Where the text sits in the grid; 'end' keeps its end in view when it is cut. */
  align?: 'start' | 'center' | 'end'
  /** Stands out from the columns around it (the term of a concordance). */
  emphasis?: boolean
}

export interface SortKey { columnId: string; descending: boolean }

/** How a table is being looked at. Kept by whoever shows it, so it survives closing and can be saved. */
export interface GridState {
  /** Visible columns, in order. */
  columnIds: string[]
  /** Up to three, the first one weighing most. */
  sort: SortKey[]
  /** What is typed in each column's filter. */
  filters: Record<string, string>
  widths?: Record<string, number>
}
