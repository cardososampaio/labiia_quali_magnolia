import { Fragment, type ReactNode } from 'react'
import { ROW_BOX, WINDOW_FROM, useWindowedRows } from './windowed-rows'

/** A list of any length: with thousands of items, only the rows near the
 *  screen are drawn (see windowed-rows). A short one is drawn as it is. */
export function WindowedList<T>({ items, estimate, keyOf, render }: {
  items: readonly T[]
  /** The usual height of a row, in pixels. */
  estimate: number
  keyOf: (item: T) => string
  render: (item: T, index: number) => ReactNode
}) {
  const rows = useWindowedRows(items.length, estimate)
  if (items.length <= WINDOW_FROM) return <>{items.map((item, i) => <Fragment key={keyOf(item)}>{render(item, i)}</Fragment>)}</>
  return (
    <div ref={rows.listRef}>
      <div style={{ height: rows.before }} aria-hidden="true" />
      {rows.indexes.map((i) => (
        <div key={keyOf(items[i])} ref={rows.rowRef(i)} style={ROW_BOX}>{render(items[i], i)}</div>
      ))}
      <div style={{ height: rows.after }} aria-hidden="true" />
    </div>
  )
}
