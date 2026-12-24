/**
 * Draws only the rows of a long list that are on or near the screen, so that
 * the 25,000 rows of a spreadsheet open and scroll like 25 do. The rows left
 * out are stood in for by one spacer before and one after, as tall as they
 * would be: an estimate until a row has been drawn, then its own height.
 *
 * The list scrolls with whatever scrolls around it, and rows may differ in
 * height. A short list is drawn whole.
 *
 *   const rows = useWindowedRows(items.length, 60)
 *   <div ref={rows.listRef}>
 *     <div style={{ height: rows.before }} />
 *     {rows.indexes.map((i) => <div key={…} ref={rows.rowRef(i)} style={ROW_BOX}>…</div>)}
 *     <div style={{ height: rows.after }} />
 *   </div>
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

/** Up to this many rows, all are drawn. */
export const WINDOW_FROM = 200
/** Rows drawn beyond the view, on each side. */
const OVERSCAN = 6
/** Used until the view has been measured. */
const VIEW_HEIGHT = 900

/** Keeps a row's margins inside its box, so that its height is all it takes. */
export const ROW_BOX: CSSProperties = { display: 'flow-root' }

/** The first position whose end is past `y`. */
function positionAt(offsets: Float64Array, y: number): number {
  let lo = 0
  let hi = offsets.length - 2
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid + 1] <= y) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo)
}

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

export interface WindowedRows {
  /** Goes on the element whose top is the top of the first row. */
  listRef: (el: HTMLElement | null) => void
  /** The rows to draw, in order. */
  indexes: number[]
  /** The height of the rows left out above and below. */
  before: number
  after: number
  /** Goes on each drawn row, so that its height is known. */
  rowRef: (index: number) => (el: HTMLElement | null) => void
  /** Scrolls so that a row is in view, `top` pixels below the view's top. */
  scrollTo: (index: number, top?: number) => void
}

export function useWindowedRows(count: number, estimate: number): WindowedRows {
  const windowed = count > WINDOW_FROM
  const [list, setList] = useState<HTMLElement | null>(null)
  const [view, setView] = useState({ top: 0, height: VIEW_HEIGHT })
  const [version, setVersion] = useState(0)
  const heights = useRef(new Map<number, number>())
  const drawn = useRef(new Map<number, HTMLElement>())
  const refs = useRef(new Map<number, (el: HTMLElement | null) => void>())

  // Where each row begins: the sum of what comes before it.
  const offsets = useMemo(() => {
    if (!windowed) return new Float64Array(1)
    const out = new Float64Array(count + 1)
    for (let i = 0; i < count; i++) out[i + 1] = out[i] + (heights.current.get(i) ?? estimate)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` says the measured heights changed
  }, [windowed, count, estimate, version])

  // Follows the scrolling and the size of the pane around the list.
  useLayoutEffect(() => {
    if (!windowed || !list) return
    const scroller = scrollerOf(list)
    if (!scroller) return
    const read = () => {
      const top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top
      const height = scroller.clientHeight || VIEW_HEIGHT
      setView((v) => (v.top === top && v.height === height ? v : { top, height }))
    }
    read()
    scroller.addEventListener('scroll', read, { passive: true })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    resize?.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', read)
      resize?.disconnect()
    }
  }, [windowed, list])

  const measure = useCallback(() => {
    let changed = false
    for (const [index, el] of drawn.current) {
      const height = el.offsetHeight
      if (height > 0 && heights.current.get(index) !== height) {
        heights.current.set(index, height)
        changed = true
      }
    }
    if (changed) setVersion((v) => v + 1)
  }, [])

  // A row can change height on its own (a coding adds its labels).
  const observer = useRef<ResizeObserver | null>(null)
  if (windowed && !observer.current && typeof ResizeObserver !== 'undefined') observer.current = new ResizeObserver(measure)
  useLayoutEffect(() => () => observer.current?.disconnect(), [])
  useLayoutEffect(() => {
    if (windowed) measure()
  })

  // Inside a tree or a grid, one row stays in the Tab order even when the
  // one that had it has scrolled out.
  useLayoutEffect(() => {
    if (!windowed || !list) return
    const host = list.closest('[role="tree"], [role="grid"]')
    if (!host || host.querySelector('[tabindex="0"]')) return
    list.querySelector('[role="treeitem"], [data-grid-cell]')?.setAttribute('tabindex', '0')
  })

  const rowRef = useCallback((index: number) => {
    let ref = refs.current.get(index)
    if (!ref) {
      ref = (el: HTMLElement | null) => {
        const was = drawn.current.get(index)
        if (was && was !== el) observer.current?.unobserve(was)
        if (el) {
          drawn.current.set(index, el)
          observer.current?.observe(el)
        } else drawn.current.delete(index)
      }
      refs.current.set(index, ref)
    }
    return ref
  }, [])

  const scrollTo = useCallback((index: number, top = 0) => {
    if (!list || index < 0) return
    const scroller = scrollerOf(list)
    if (!scroller) return
    const row = drawn.current.get(index)
    const listTop = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    const at = row
      ? row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      : listTop + (windowed ? offsets[Math.min(index, count - 1)] : 0)
    scroller.scrollTop = Math.max(0, at - top)
  }, [list, windowed, offsets, count])

  let start = 0
  let end = count
  if (windowed) {
    start = Math.max(0, positionAt(offsets, view.top) - OVERSCAN)
    end = Math.min(count, positionAt(offsets, Math.max(0, view.top + view.height)) + 1 + OVERSCAN)
  }
  const indexes = Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i)

  return {
    listRef: setList,
    indexes,
    before: windowed ? offsets[start] : 0,
    after: windowed ? offsets[count] - offsets[end] : 0,
    rowRef,
    scrollTo
  }
}
