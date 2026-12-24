/**
 * What a table shows and exports: one description of the columns serves the
 * grid on screen and every file format, so a file always has what was seen.
 */

import type { ReactNode } from 'react'
import type { IconComponent } from '../../components/Icon'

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
  /** Stays at the left while the others scroll sideways, for as long as it is
   *  the first column: it says whose row it is. */
  pinned?: boolean
  /** On screen only: a mark before the text of each cell. */
  mark?: (row: R) => ReactNode
  /** On screen only: what kind of column it is, before its heading. */
  headingIcon?: { icon: IconComponent; label: string }
  /** On screen only: draws each value ("a; b" is two) as a label. Gives the
   *  value's colour, 0 to 7, the same in every row; undefined for grey. */
  tone?: (value: string) => number | undefined
  /** On screen only: values that say there is no value, drawn back. */
  faint?: (text: string) => boolean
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
