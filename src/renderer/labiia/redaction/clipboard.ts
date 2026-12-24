/** Copying many rows of a table at once, with what is marked hidden if asked. */
import { displayValue, toTsv } from '../tables/grid-model'
import type { ColumnDef } from '../tables/columns'
import { askMask, mayHaveMarks } from './ask'
import { maskTable } from './table'

export const mayCopyMarked = (): boolean => mayHaveMarks()

export async function copyRows<R>(rows: R[], columns: ColumnDef<R>[], whole: string): Promise<void> {
  const mask = await askMask(false)
  if (mask === undefined) return
  let text = whole
  if (mask) {
    const table = maskTable(mask, { rows, columns, title: '' })
    text = toTsv(table.rows.map((row) => table.columns.map((c) => displayValue(c.get(row), c.kind))))
  }
  await navigator.clipboard.writeText(text)
}
