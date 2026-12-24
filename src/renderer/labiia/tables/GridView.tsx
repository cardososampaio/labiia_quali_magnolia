/**
 * The grid of labiia_quali: any list of rows with any columns, drawing only
 * what is on screen, both ways, so 25 thousand rows cost what 30 do.
 *
 * The whole grid is one stop in the Tab order and follows the WAI-ARIA grid
 * pattern with `aria-activedescendant`: the current cell is remembered by row
 * and column, not by element, so it survives being scrolled out of sight.
 *
 *  arrows, Home, End, Page   move (with Shift, select the rows passed over)
 *  Ctrl+A                    select every row
 *  Space / Shift+Space       add the current row to the selection / select it
 *  Enter, F2                 change the cell; where it can't, Enter opens the row
 *  Delete                    empty the cells that can be changed; of whole
 *                            rows, those of the column in focus
 *  Ctrl+C, Ctrl+V            copy and paste, as spreadsheets do
 *
 * The grid changes nothing by itself: edits and pastes go to its owner.
 */
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../i18n'
import { useColumnWindow } from '../../utils/use-column-window'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'
import { Icon, faArrowDown, faArrowUp, faCheck, faChevronDown, faChevronUp, faColumns3, faListFilter } from '../../components/Icon'
import type { ColumnDef, GridState } from './columns'
import { HeadingMenu, type HeadingAction } from './HeadingMenu'
import {
  applyGridState, canEdit, cellText, displayValue, moveColumn, nextSort, parseTsv, planPaste, toTsv, visibleColumns,
  type GridCellValue
} from './grid-model'
import { copyRows, mayCopyMarked } from '../redaction/clipboard'
import './tables.css'

export { displayValue }

export const ROW_HEIGHT = 26
const GUTTER = 48
const HEAD_HEIGHT = 32
const FILTER_HEIGHT = 34
/** Rows drawn above and below the view. */
const OVERSCAN = 8
const MIN_WIDTH = 48

export interface GridViewProps<R> {
  rows: R[]
  /** Every column there is; `state.columnIds` says which are shown. */
  columns: ColumnDef<R>[]
  rowKey: (row: R) => string
  state: GridState
  onStateChange: (state: GridState) => void
  /** Double click or Enter on a cell that can't be changed. */
  onOpenRow?: (row: R, column: ColumnDef<R>) => void
  /** Cells that a single click opens, as a link does. */
  isLink?: (row: R, column: ColumnDef<R>) => boolean
  /** The selected rows, when the owner keeps them. */
  selectedKeys?: ReadonlySet<string>
  onSelectionChange?: (keys: Set<string>) => void
  onEditCell?: (row: R, column: ColumnDef<R>, value: string) => void
  /** Pasted or emptied cells (value ''), only of columns that can be changed. */
  onPasteCells?: (cells: GridCellValue<R>[]) => void
  /** Names the grid for assistive technology. */
  label: string
  emptyText: string
  /** Controls of the owner, beside the grid's own. */
  toolbar?: ReactNode
  /** Select and bring into view the first row that matches. A new `seq` asks again. */
  reveal?: { match: (row: R) => boolean; seq: number } | null
  /** Pixels; ROW_HEIGHT where the text is what matters and rows are many. */
  rowHeight?: number
  /** Gives each heading a menu, opened by its arrow, by a right click or by
   *  Alt+Down. What it returns for a column comes first there. */
  headingAction?: (column: ColumnDef<R>) => HeadingAction | undefined
}

function defaultWidth<R>(column: ColumnDef<R>): number {
  return column.width ?? (column.long ? 320 : column.kind === 'number' ? 80 : column.kind === 'date' ? 110 : 150)
}

interface Spot { key: string; columnId: string }
interface Editing extends Spot { value: string }

export function GridView<R>(props: GridViewProps<R>) {
  const { rows, columns, rowKey, state, onStateChange, onOpenRow, isLink, onEditCell, onPasteCells, label, emptyText, toolbar, headingAction, rowHeight = ROW_HEIGHT } = props
  const { t } = useTranslation()
  const id = useId()
  const language = i18n.language

  // eslint-disable-next-line react-hooks/exhaustive-deps -- widths and columns do not change which rows there are
  const view = useMemo(() => applyGridState(rows, columns, state, language), [rows, columns, state.sort, state.filters, language])
  const shown = useMemo(() => visibleColumns(columns, state.columnIds), [columns, state.columnIds])
  const keys = useMemo(() => view.map(rowKey), [view, rowKey])
  const indexOfKey = useMemo(() => new Map(keys.map((k, i) => [k, i])), [keys])

  // ── Widths and what is in view ────────────────────────────────────
  const [drag, setDrag] = useState<{ columnId: string; width: number } | null>(null)
  const widths = useMemo(
    () => shown.map((c) => (drag?.columnId === c.id ? drag.width : state.widths?.[c.id] ?? defaultWidth(c))),
    [shown, state.widths, drag]
  )
  const total = useMemo(() => widths.reduce((a, b) => a + b, GUTTER), [widths])
  const win = useColumnWindow(widths, 24)
  const pinnedWidth = shown[0]?.pinned ? widths[0] : 0
  const scroller = win.ref
  const [scroll, setScroll] = useState({ top: 0, height: 0 })
  /** Scrolled sideways: a line marks where the others pass under the pinned column. */
  const [aside, setAside] = useState(false)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let frame = 0
    const measure = (): void => {
      frame = 0
      setScroll((s) => (s.top === el.scrollTop && s.height === el.clientHeight ? s : { top: el.scrollTop, height: el.clientHeight }))
      setAside(el.scrollLeft !== 0)
    }
    const later = (): void => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    el.addEventListener('scroll', later, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', later)
      observer?.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [scroller])

  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtering = filtersOpen || Object.values(state.filters).some(Boolean)
  const headHeight = HEAD_HEIGHT + (filtering ? FILTER_HEIGHT : 0)
  // Before the box is measured (and where there is no layout) a screenful is drawn.
  const height = scroll.height || 600
  const first = Math.max(0, Math.floor(scroll.top / rowHeight) - OVERSCAN)
  const last = Math.min(view.length, Math.ceil((scroll.top + height) / rowHeight) + OVERSCAN)

  // ── Current cell and selection ────────────────────────────────────
  const [active, setActive] = useState<Spot | null>(null)
  const [anchor, setAnchor] = useState<Spot | null>(null)
  const [own, setOwn] = useState<ReadonlySet<string>>(new Set())
  /** Rows chosen as rows are copied whole, whatever the current cell. */
  const [wholeRows, setWholeRows] = useState(false)
  const selected = props.selectedKeys ?? own
  const select = useCallback((next: Set<string>) => {
    setOwn(next)
    props.onSelectionChange?.(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only this one of the props is used
  }, [props.onSelectionChange])

  const rowOf = (spot: Spot | null): number => (spot ? indexOfKey.get(spot.key) ?? -1 : -1)
  const columnOf = (spot: Spot | null): number => (spot ? shown.findIndex((c) => c.id === spot.columnId) : -1)
  const at = { row: rowOf(active), column: columnOf(active) }
  const from = { row: rowOf(anchor) < 0 ? at.row : rowOf(anchor), column: columnOf(anchor) < 0 ? at.column : columnOf(anchor) }

  const scrollTo = (r: number, c: number): void => {
    const el = scroller.current
    if (!el) return
    const top = r * rowHeight
    const room = (el.clientHeight || height) - headHeight
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + rowHeight > el.scrollTop + room) el.scrollTop = top + rowHeight - room
    let left = GUTTER
    for (let j = 0; j < c; j++) left += widths[j]
    // What stays at the left covers what passes under it; it is itself always in view.
    const covered = GUTTER + pinnedWidth
    if (c > 0 || !pinnedWidth) {
      if (left - covered < el.scrollLeft) el.scrollLeft = left - covered
      else if (el.clientWidth && left + widths[c] > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(left - covered, left + widths[c] - el.clientWidth)
    }
    setScroll((s) => (s.top === el.scrollTop ? s : { top: el.scrollTop, height: el.clientHeight }))
  }

  const goTo = (row: number, column: number, how: 'one' | 'extend' | 'toggle' | 'rows' | 'extendRows'): void => {
    if (view.length === 0 || shown.length === 0) return
    const r = Math.max(0, Math.min(view.length - 1, row))
    const c = Math.max(0, Math.min(shown.length - 1, column))
    const spot = { key: keys[r], columnId: shown[c].id }
    setActive(spot)
    if (how === 'extend' || how === 'extendRows') {
      const start = from.row < 0 ? r : from.row
      if (!anchor) setAnchor(spot)
      select(new Set(keys.slice(Math.min(start, r), Math.max(start, r) + 1)))
      if (how === 'extendRows') setWholeRows(true)
    } else {
      setAnchor(spot)
      if (how === 'toggle') {
        const next = new Set(selected)
        if (next.has(spot.key)) next.delete(spot.key)
        else next.add(spot.key)
        select(next)
      } else select(new Set([spot.key]))
      setWholeRows(how !== 'one')
    }
    scrollTo(r, c)
  }

  const revealed = useRef<number | null>(null)
  useEffect(() => {
    const asked = props.reveal
    if (!asked || asked.seq === revealed.current) return
    const r = view.findIndex(asked.match)
    if (r < 0) return
    revealed.current = asked.seq
    goTo(r, 0, 'one')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request, whatever else is drawn again
  }, [props.reveal?.seq, view])

  // ── Editing ───────────────────────────────────────────────────────
  const [editing, setEditing] = useState<Editing | null>(null)
  const editRef = useRef<Editing | null>(null)
  editRef.current = editing
  const editable = (r: number, c: number): boolean => !!onEditCell && !!view[r] && !!shown[c] && canEdit(shown[c], view[r])

  const startEditing = (r: number, c: number, typed?: string): void => {
    const column = shown[c]
    setActive({ key: keys[r], columnId: column.id })
    setEditing({ key: keys[r], columnId: column.id, value: typed ?? cellText(column.get(view[r])) })
  }

  /** Ends editing, keeping what was typed unless `keep` is false. */
  const endEditing = (keep: boolean): void => {
    const edit = editRef.current
    if (!edit) return
    editRef.current = null
    setEditing(null)
    if (!keep) return
    const r = indexOfKey.get(edit.key)
    const column = shown.find((c) => c.id === edit.columnId)
    if (r === undefined || !column) return
    if (edit.value !== cellText(column.get(view[r]))) onEditCell?.(view[r], column, edit.value)
  }

  /** The next cell that can be changed, after or before this one. */
  const nextEditable = (row: number, column: number, step: 1 | -1): [number, number] => {
    const n = shown.length
    for (let i = row * n + column + step, tries = 0; i >= 0 && i < view.length * n && tries < n * 2; i += step, tries++) {
      const r = Math.floor(i / n)
      if (editable(r, i % n)) return [r, i % n]
    }
    return [row, column]
  }

  const onEditorKey = (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key !== 'Enter' && e.key !== 'Escape' && e.key !== 'Tab') return
    e.preventDefault()
    const edit = editRef.current
    if (!edit) return
    const r = indexOfKey.get(edit.key) ?? 0
    const c = shown.findIndex((x) => x.id === edit.columnId)
    endEditing(e.key !== 'Escape')
    scroller.current?.focus()
    if (e.key === 'Enter') goTo(r + 1, c, 'one')
    else if (e.key === 'Tab') goTo(...nextEditable(r, c, e.shiftKey ? -1 : 1), 'one')
  }

  // ── Clipboard ─────────────────────────────────────────────────────
  const selectedRows = (): number[] => [...selected].flatMap((k) => indexOfKey.get(k) ?? []).sort((a, b) => a - b)
  const range = (a: number, b: number): number[] => Array.from({ length: Math.abs(a - b) + 1 }, (_, i) => Math.min(a, b) + i)

  /** The rows and columns a copy or a fill acts on. */
  const block = (): { rows: number[]; columns: number[] } => {
    if (at.row < 0) return { rows: selectedRows(), columns: shown.map((_, i) => i) }
    const chosen = selectedRows()
    if (wholeRows && chosen.length) return { rows: chosen, columns: shown.map((_, i) => i) }
    return { rows: chosen.length ? chosen : [at.row], columns: range(from.column, at.column) }
  }

  const clipboardText = (): string => {
    const b = block()
    return toTsv(b.rows.map((r) => b.columns.map((c) => displayValue(shown[c].get(view[r]), shown[c].kind))))
  }

  /** Several rows copied at once are an export: when the project marks
   *  something, it is asked about like the files are. */
  const askedCopy = (): boolean => {
    const b = block()
    if (b.rows.length < 2 || !mayCopyMarked()) return false
    void copyRows(b.rows.map((r) => view[r]), b.columns.map((c) => shown[c]), clipboardText())
    return true
  }

  const paste = (text: string): void => {
    if (!onPasteCells || at.row < 0) return
    const b = block()
    const start = { row: Math.min(...b.rows, at.row), column: Math.min(from.column, at.column) }
    const fill = wholeRows ? { rows: b.rows, columns: [at.column] } : b
    const cells = planPaste(parseTsv(text), view, shown, b.rows.length > 1 || b.columns.length > 1 ? start : at, fill)
    if (cells.length) onPasteCells(cells)
  }

  // Ctrl+C and Ctrl+V reach the document, not an element that holds no text.
  const clipboard = useRef({ clipboardText, paste, askedCopy })
  clipboard.current = { clipboardText, paste, askedCopy }
  useEffect(() => {
    const mine = (): boolean => !!scroller.current && document.activeElement === scroller.current
    const onCopy = (e: ClipboardEvent): void => {
      if (!mine() || !e.clipboardData) return
      e.preventDefault()
      if (clipboard.current.askedCopy()) return
      e.clipboardData.setData('text/plain', clipboard.current.clipboardText())
    }
    const onPaste = (e: ClipboardEvent): void => {
      if (!mine() || !e.clipboardData) return
      e.preventDefault()
      clipboard.current.paste(e.clipboardData.getData('text/plain'))
    }
    document.addEventListener('copy', onCopy)
    document.addEventListener('paste', onPaste)
    return () => {
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('paste', onPaste)
    }
  }, [scroller])

  // ── Keyboard ──────────────────────────────────────────────────────
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.target !== scroller.current) return
    const ctrl = e.ctrlKey || e.metaKey
    const page = Math.max(1, Math.floor((height - headHeight) / rowHeight) - 1)
    const r = Math.max(0, at.row)
    const c = Math.max(0, at.column)
    const how = e.shiftKey ? 'extend' : 'one'
    const move = (row: number, column: number): void => {
      e.preventDefault()
      e.stopPropagation()
      // The first key shows where one is.
      if (at.row < 0) goTo(0, 0, 'one')
      else goTo(row, column, how)
    }
    switch (e.key) {
      case 'ArrowDown': return move(ctrl ? view.length - 1 : r + 1, c)
      case 'ArrowUp': return move(ctrl ? 0 : r - 1, c)
      case 'ArrowRight': return move(r, ctrl ? shown.length - 1 : c + 1)
      case 'ArrowLeft': return move(r, ctrl ? 0 : c - 1)
      case 'PageDown': return move(r + page, c)
      case 'PageUp': return move(r - page, c)
      case 'Home': return move(ctrl ? 0 : r, 0)
      case 'End': return move(ctrl ? view.length - 1 : r, shown.length - 1)
    }
    if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      e.stopPropagation()
      select(new Set(keys))
      setWholeRows(true)
      return
    }
    if (at.row < 0 || at.column < 0) return
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      e.stopPropagation()
      if (editable(at.row, at.column)) startEditing(at.row, at.column)
      else if (e.key === 'Enter') onOpenRow?.(view[at.row], shown[at.column])
    } else if (e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      if (e.shiftKey) { select(new Set([keys[at.row]])); setWholeRows(true) }
      else goTo(at.row, at.column, 'toggle')
    } else if (e.key === 'Escape') {
      if (selected.size <= 1) return
      e.stopPropagation()
      select(new Set([keys[at.row]]))
      setWholeRows(false)
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && onPasteCells) {
      // Rows are also selected by their cells: emptying them takes away the
      // column in focus, never the attributes that were not pointed at.
      const b = wholeRows ? { rows: block().rows, columns: [at.column] } : block()
      const cells = planPaste([['']], view, shown, at, b)
      if (!cells.length) return
      e.preventDefault()
      e.stopPropagation()
      onPasteCells(cells)
    } else if (!ctrl && !e.altKey && e.key.length === 1 && editable(at.row, at.column) && !shown[at.column].options) {
      e.preventDefault()
      e.stopPropagation()
      startEditing(at.row, at.column, e.key)
    }
  }

  const onCellMouseDown = (e: MouseEvent, r: number, c: number): void => {
    if ((e.target as HTMLElement).closest('input, select')) return
    // No text selection dragged along with the rows.
    e.preventDefault()
    endEditing(true)
    scroller.current?.focus({ preventScroll: true })
    if (e.button === 2 && selected.has(keys[r])) return
    goTo(r, c, e.shiftKey ? 'extend' : e.ctrlKey || e.metaKey ? 'toggle' : 'one')
  }

  // Rows a filter hides are not acted on, so they are not counted.
  const chosenShown = useMemo(() => [...selected].reduce((n, k) => n + (indexOfKey.has(k) ? 1 : 0), 0), [selected, indexOfKey])

  // ── Columns ───────────────────────────────────────────────────────
  const change = (patch: Partial<GridState>): void => onStateChange({ ...state, ...patch })
  /** A column that leaves the screen takes its filter along: rows would stay
   *  hidden with nothing to say why. */
  const showColumns = (columnIds: string[]): void => {
    const hidden = new Set(state.columnIds.filter((x) => !columnIds.includes(x)))
    change({ columnIds, filters: Object.fromEntries(Object.entries(state.filters).filter(([x]) => !hidden.has(x))) })
  }
  const setWidth = (columnId: string, width: number): void =>
    change({ widths: { ...state.widths, [columnId]: Math.max(MIN_WIDTH, Math.round(width)) } })

  const startResize = (e: MouseEvent, columnId: string, width: number): void => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    let now = width
    const move = (ev: globalThis.MouseEvent): void => {
      now = Math.max(MIN_WIDTH, width + ev.clientX - startX)
      setDrag({ columnId, width: now })
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setDrag(null)
      if (now !== width) setWidth(columnId, now)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const reorder = (columnId: string, to: number): void => {
    const next = moveColumn(state.columnIds, state.columnIds.indexOf(columnId), to)
    if (next !== state.columnIds) change({ columnIds: next })
  }

  // ── A heading's menu ──────────────────────────────────────────────
  const [menu, setMenu] = useState<{ columnId: string; anchor: { x: number; y: number } } | null>(null)
  const menuColumn = menu ? shown.find((c) => c.id === menu.columnId) : undefined
  const menuOrder = menuColumn && state.sort.find((s) => s.columnId === menuColumn.id)
  const openMenu = (column: ColumnDef<R>, anchor: { x: number; y: number }): void => setMenu({ columnId: column.id, anchor })
  const headingOf = (columnId: string): HTMLElement | null | undefined =>
    [...(scroller.current?.querySelectorAll<HTMLElement>('[data-column]') ?? [])].find((h) => h.dataset.column === columnId)?.querySelector('button')
  /** The column whose filter gets the keyboard once the filters are drawn. */
  const [filterAsked, setFilterAsked] = useState<string | null>(null)
  useEffect(() => {
    if (!filterAsked) return
    setFilterAsked(null)
    const c = shown.findIndex((x) => x.id === filterAsked)
    scroller.current?.querySelector<HTMLElement>(`[aria-colindex="${c + 2}"] > .labiia-grid-filter`)?.focus()
  }, [filterAsked, shown, scroller])

  const onHeaderKey = (e: KeyboardEvent, column: ColumnDef<R>, c: number): void => {
    if (headingAction && e.altKey && e.key === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      const box = e.currentTarget.getBoundingClientRect()
      openMenu(column, { x: box.left, y: box.bottom })
      return
    }
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    if (e.altKey) setWidth(column.id, widths[c] + step * 20)
    else if (e.ctrlKey || e.metaKey) reorder(column.id, state.columnIds.indexOf(column.id) + step)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  // ── Drawing ───────────────────────────────────────────────────────
  const headRows = filtering ? 2 : 1
  // The pinned column is drawn wherever the others are scrolled to.
  const apart = pinnedWidth > 0 && win.start > 0
  const before = win.before - (apart ? pinnedWidth : 0)
  const after = win.after
  const drawn: { column: ColumnDef<R>; c: number }[] = shown.slice(win.start, win.end).map((column, k) => ({ column, c: win.start + k }))
  /** A row's cells in their places, with room for those that are not drawn. */
  const across = (cell: (column: ColumnDef<R>, c: number) => ReactNode): ReactNode => (
    <>
      {apart && cell(shown[0], 0)}
      {spacer(before)}
      {drawn.map((d) => cell(d.column, d.c))}
      {spacer(after)}
    </>
  )
  const place = (c: number) => ({ flex: `0 0 ${widths[c]}px`, ...(c === 0 && pinnedWidth ? { insetInlineStart: GUTTER } : {}) })
  const pinned = (c: number): string => (c === 0 && pinnedWidth ? ' pinned' : '')
  const spacer = (width: number) => (width > 0 ? <div aria-hidden="true" style={{ flex: `0 0 ${width}px` }} /> : null)
  const cellId = (r: number, c: number): string => `${id}-${r}-${c}`

  const indexes: number[] = []
  for (let r = first; r < last; r++) indexes.push(r)
  // The row being changed stays, however far it is scrolled, with what was typed.
  const editedRow = editing ? indexOfKey.get(editing.key) ?? -1 : -1
  if (editedRow >= 0 && (editedRow < first || editedRow >= last)) indexes.push(editedRow)

  const content = (column: ColumnDef<R>, text: string): ReactNode => {
    if (column.tone && text && !column.faint?.(text)) {
      return (
        <span className="labiia-grid-tags">
          {text.split('; ').map((value, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="labiia-grid-between">; </span>}
              <span className="labiia-grid-tag" data-tone={column.tone!(value)} dir="auto">{value}</span>
            </Fragment>
          ))}
        </span>
      )
    }
    return <span dir="auto">{text}</span>
  }

  const editor = (column: ColumnDef<R>): ReactNode => {
    const set = (value: string): void => {
      const next = { ...editRef.current!, value }
      editRef.current = next
      setEditing(next)
    }
    const common = {
      autoFocus: true,
      className: 'labiia-grid-editor',
      'aria-label': column.header(),
      value: editing!.value,
      onKeyDown: onEditorKey,
      onBlur: () => endEditing(true)
    }
    const options = column.options?.()
    if (!options) return <input {...common} type="text" onChange={(e) => set(e.target.value)} />
    return (
      <select {...common} onChange={(e) => set(e.target.value)}>
        <option value="">—</option>
        {!options.includes(editing!.value) && editing!.value && <option value={editing!.value}>{editing!.value}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    )
  }

  return (
    <div className="labiia-grid">
      <div className="labiia-grid-toolbar">
        {toolbar}
        <span className="labiia-grid-status" role="status">
          {view.length === rows.length
            ? t('labiia.tables.rows', { count: rows.length })
            : t('labiia.tables.rowsOf', { shown: view.length, count: rows.length })}
          {chosenShown > 1 ? ` · ${t('labiia.tables.selected', { count: chosenShown })}` : ''}
        </span>
        <button
          className="secondary labiia-grid-button"
          aria-pressed={filtering}
          onClick={() => {
            if (filtering) { setFiltersOpen(false); change({ filters: {} }) } else setFiltersOpen(true)
          }}
        >
          <Icon icon={faListFilter} />{t('labiia.tables.filters')}
        </button>
        <ColumnsMenu columns={columns} columnIds={state.columnIds} onChange={showColumns} />
      </div>

      <div
        ref={scroller}
        className={`labiia-grid-scroll${aside ? ' aside' : ''}`}
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-multiselectable="true"
        aria-rowcount={view.length + headRows}
        aria-colcount={shown.length + 1}
        aria-activedescendant={at.row >= first && at.row < last && ((at.column >= win.start && at.column < win.end) || (apart && at.column === 0)) ? cellId(at.row, at.column) : undefined}
        onKeyDown={onKeyDown}
      >
        <div role="rowgroup" className="labiia-grid-head" style={{ width: total }}>
          <div role="row" aria-rowindex={1} className="labiia-grid-row" style={{ height: HEAD_HEIGHT }}>
            <div role="columnheader" aria-colindex={1} className="labiia-grid-gutter" style={{ flex: `0 0 ${GUTTER}px` }} aria-label={t('labiia.tables.rowNumber')}>#</div>
            {across((column, c) => {
              const order = state.sort.findIndex((s) => s.columnId === column.id)
              const key = order < 0 ? undefined : state.sort[order]
              return (
                <div
                  key={column.id}
                  data-column={column.id}
                  role="columnheader"
                  aria-colindex={c + 2}
                  aria-sort={key ? (key.descending ? 'descending' : 'ascending') : 'none'}
                  className={`labiia-grid-heading${pinned(c)}${column.kind === 'number' ? ' number' : ''}`}
                  style={place(c)}
                  onContextMenu={headingAction && ((e) => {
                    e.preventDefault()
                    // From the keyboard it comes without a place.
                    const box = e.currentTarget.getBoundingClientRect()
                    openMenu(column, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left, y: box.bottom })
                  })}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData('application/x-labiia-column', column.id); e.dataTransfer.effectAllowed = 'move' }}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-labiia-column')) e.preventDefault() }}
                  onDrop={(e) => {
                    const moved = e.dataTransfer.getData('application/x-labiia-column')
                    if (!moved) return
                    e.preventDefault()
                    reorder(moved, state.columnIds.indexOf(column.id))
                  }}
                >
                  <button
                    type="button"
                    className="labiia-grid-sort"
                    title={[column.headingIcon?.label, t('labiia.tables.headerHint', { column: column.header() })].filter(Boolean).join('\n')}
                    aria-keyshortcuts={headingAction ? 'Alt+ArrowDown' : undefined}
                    onClick={(e) => change({ sort: nextSort(state.sort, column.id, e.shiftKey) })}
                    onKeyDown={(e) => onHeaderKey(e, column, c)}
                  >
                    {column.headingIcon && <Icon icon={column.headingIcon.icon} className="labiia-grid-kind" />}
                    <span className="labiia-grid-cut">{column.header()}</span>
                    {key && (
                      <span className="labiia-grid-order" aria-hidden="true">
                        <Icon icon={key.descending ? faArrowDown : faArrowUp} />
                        {state.sort.length > 1 ? order + 1 : ''}
                      </span>
                    )}
                  </button>
                  {headingAction && (
                    // The heading's button has the same menu for the keyboard.
                    <span
                      className="labiia-grid-more"
                      aria-hidden="true"
                      onClick={(e) => {
                        const box = e.currentTarget.closest('.labiia-grid-heading')!.getBoundingClientRect()
                        openMenu(column, { x: box.left, y: box.bottom })
                      }}
                    >
                      <Icon icon={faChevronDown} />
                    </span>
                  )}
                  <div className="labiia-grid-resize" aria-hidden="true" onMouseDown={(e) => startResize(e, column.id, widths[c])} />
                </div>
              )
            })}
          </div>
          {filtering && (
            <div role="row" aria-rowindex={2} className="labiia-grid-row" style={{ height: FILTER_HEIGHT }}>
              <div role="gridcell" aria-colindex={1} className="labiia-grid-gutter" style={{ flex: `0 0 ${GUTTER}px` }} />
              {across((column, c) => {
                const options = column.options?.()
                const common = {
                  className: 'labiia-grid-filter',
                  'aria-label': t('labiia.tables.filterOn', { column: column.header() }),
                  value: state.filters[column.id] ?? '',
                  onChange: (e: { target: { value: string } }) => change({ filters: { ...state.filters, [column.id]: e.target.value } })
                }
                return (
                  <div key={column.id} role="gridcell" aria-colindex={c + 2} className={`labiia-grid-cell${pinned(c)}`} style={place(c)}>
                    {options
                      ? <select {...common}><option value="">{t('labiia.tables.all')}</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                      : <input {...common} type="search" />}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div role="rowgroup" style={{ position: 'relative', height: view.length * rowHeight, width: total, minWidth: '100%' }}>
          {indexes.map((r) => {
            const row = view[r]
            const key = keys[r]
            const isSelected = selected.has(key)
            return (
              <div
                key={key}
                role="row"
                aria-rowindex={r + headRows + 1}
                aria-selected={isSelected}
                className={`labiia-grid-row labiia-grid-body-row${isSelected ? ' selected' : ''}`}
                style={{ position: 'absolute', top: r * rowHeight, height: rowHeight, width: total, minWidth: '100%' }}
              >
                <div
                  role="rowheader"
                  aria-colindex={1}
                  className="labiia-grid-gutter"
                  style={{ flex: `0 0 ${GUTTER}px` }}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    endEditing(true)
                    scroller.current?.focus({ preventScroll: true })
                    goTo(r, Math.max(0, at.column), e.shiftKey ? 'extendRows' : e.ctrlKey || e.metaKey ? 'toggle' : 'rows')
                  }}
                >
                  {r + 1}
                </div>
                {across((column, c) => {
                  const text = displayValue(column.get(row), column.kind)
                  const current = r === at.row && c === at.column
                  const isEditing = editing?.key === key && editing.columnId === column.id
                  const link = !!isLink?.(row, column)
                  return (
                    <div
                      key={column.id}
                      id={cellId(r, c)}
                      role="gridcell"
                      aria-colindex={c + 2}
                      aria-readonly={onEditCell ? !canEdit(column, row) : undefined}
                      className={`labiia-grid-cell${current ? ' current' : ''}${column.align === 'end' ? ' end' : ''}${column.align === 'center' || column.emphasis ? ' center' : ''}${column.emphasis ? ' emphasis' : ''}${column.kind === 'number' ? ' number' : ''}${column.kind === 'date' ? ' date' : ''}${text && column.faint?.(text) ? ' faint' : ''}${link ? ' link' : ''}${pinned(c)}`}
                      style={place(c)}
                      title={isEditing ? undefined : text || undefined}
                      onMouseDown={(e) => onCellMouseDown(e, r, c)}
                      onDoubleClick={() => {
                        if (editable(r, c)) startEditing(r, c)
                        else if (!link) onOpenRow?.(row, column)
                      }}
                      onClick={link ? (e) => { if (!e.shiftKey && !e.ctrlKey && !e.metaKey) onOpenRow?.(row, column) } : undefined}
                    >
                      {isEditing ? editor(column) : <>{column.mark?.(row)}{content(column, text)}</>}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        {view.length === 0 && <div className="labiia-grid-empty">{emptyText}</div>}
      </div>
      {menuColumn && menu && (
        <HeadingMenu
          name={menuColumn.header()}
          anchor={menu.anchor}
          order={menuOrder ? (menuOrder.descending ? 'descending' : 'ascending') : null}
          // One column always stays.
          canHide={state.columnIds.length > 1}
          action={headingAction?.(menuColumn)}
          onOrder={(order) => change({ sort: order ? [{ columnId: menuColumn.id, descending: order === 'descending' }] : [] })}
          onFilter={() => { setFiltersOpen(true); setFilterAsked(menuColumn.id) }}
          onHide={() => { showColumns(state.columnIds.filter((x) => x !== menuColumn.id)); scroller.current?.focus() }}
          onClose={(refocus) => { setMenu(null); if (refocus) headingOf(menuColumn.id)?.focus() }}
        />
      )}
    </div>
  )
}

/** Which columns are shown, and in what order. */
function ColumnsMenu<R>({ columns, columnIds, onChange }: { columns: ColumnDef<R>[]; columnIds: string[]; onChange: (ids: string[]) => void }) {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const menu = useClampedMenuPosition(anchor)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!anchor) return
    const down = (e: globalThis.MouseEvent): void => {
      const target = e.target as Node
      if (!menu.ref.current?.contains(target) && !button.current?.contains(target)) setAnchor(null)
    }
    const key = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      setAnchor(null)
      button.current?.focus()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [anchor, menu.ref])

  // The shown ones first, in their order, then the others.
  const ordered = [...visibleColumns(columns, columnIds), ...columns.filter((c) => !columnIds.includes(c.id))]

  return (
    <>
      <button
        ref={button}
        className="secondary labiia-grid-button"
        aria-expanded={anchor !== null}
        aria-haspopup="dialog"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAnchor(anchor ? null : { x: r.left, y: r.bottom + 2 })
        }}
      >
        <Icon icon={faColumns3} />{t('labiia.tables.columns')}
      </button>
      {anchor && (
        <div ref={menu.ref} className="context-menu labiia-grid-columns" style={{ left: menu.x, top: menu.y }} role="dialog" aria-label={t('labiia.tables.columns')}>
          {ordered.map((column) => {
            const i = columnIds.indexOf(column.id)
            const name = column.header()
            return (
              <div key={column.id} className="labiia-grid-columns-item">
                <label>
                  <input
                    type="checkbox"
                    checked={i >= 0}
                    // One column always stays.
                    disabled={i >= 0 && columnIds.length === 1}
                    onChange={() => onChange(i >= 0 ? columnIds.filter((x) => x !== column.id) : [...columnIds, column.id])}
                  />
                  <span className="labiia-grid-check" aria-hidden="true">{i >= 0 && <Icon icon={faCheck} />}</span>
                  <span className="labiia-grid-cut">{name}</span>
                </label>
                <button type="button" disabled={i <= 0} aria-label={t('labiia.tables.moveBefore', { column: name })} title={t('labiia.tables.moveBefore', { column: name })} onClick={() => onChange(moveColumn(columnIds, i, i - 1))}>
                  <Icon icon={faChevronUp} />
                </button>
                <button type="button" disabled={i < 0 || i === columnIds.length - 1} aria-label={t('labiia.tables.moveAfter', { column: name })} title={t('labiia.tables.moveAfter', { column: name })} onClick={() => onChange(moveColumn(columnIds, i, i + 1))}>
                  <Icon icon={faChevronDown} />
                </button>
              </div>
            )
          })}
          <div className="context-menu-separator" />
          <button type="button" className="labiia-grid-columns-reset" onClick={() => onChange(columns.filter((c) => c.defaultVisible).map((c) => c.id))}>
            {t('labiia.tables.defaultColumns')}
          </button>
        </div>
      )}
    </>
  )
}
