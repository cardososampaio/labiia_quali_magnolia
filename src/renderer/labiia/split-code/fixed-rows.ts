/**
 * A list of thousands of rows of one height, of which only those on screen
 * are drawn. `header` is the height of what stays fixed above the rows, in
 * the same scroller.
 */
import { useCallback, useEffect, useState } from 'react'

const OVERSCAN = 8
/** Used until the box has been measured (and where there is no layout). */
const VIEW_HEIGHT = 600

export function useFixedRows(count: number, rowHeight: number, header = 0) {
  const [el, ref] = useState<HTMLDivElement | null>(null)
  const [view, setView] = useState({ top: 0, height: VIEW_HEIGHT })

  useEffect(() => {
    if (!el) return
    const read = (): void => {
      const height = el.clientHeight || VIEW_HEIGHT
      setView((v) => (v.top === el.scrollTop && v.height === height ? v : { top: el.scrollTop, height }))
    }
    read()
    el.addEventListener('scroll', read, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      observer?.disconnect()
    }
  }, [el])

  const first = Math.max(0, Math.min(count, Math.floor(view.top / rowHeight) - OVERSCAN))
  const last = Math.min(count, Math.ceil((view.top + view.height) / rowHeight) + OVERSCAN)

  /** Scrolls so that the row is in sight. */
  const reveal = useCallback((index: number) => {
    if (!el || index < 0) return
    const top = index * rowHeight
    const room = (el.clientHeight || VIEW_HEIGHT) - header
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + rowHeight > el.scrollTop + room) el.scrollTop = top + rowHeight - room
    else return
    setView((v) => ({ ...v, top: el.scrollTop }))
  }, [el, rowHeight, header])

  const indexes = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i)
  return { ref, indexes, height: count * rowHeight, reveal, pageSize: Math.max(1, Math.floor((view.height - header) / rowHeight) - 1) }
}
