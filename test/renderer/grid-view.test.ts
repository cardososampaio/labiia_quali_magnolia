// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { useTranslation } from 'react-i18next'
import { i18n, t } from '../../src/renderer/i18n'
import { GridView, type GridViewProps } from '../../src/renderer/labiia/tables/GridView'
import type { ColumnDef, GridState } from '../../src/renderer/labiia/tables/columns'
import { QueryResultsTable } from '../../src/renderer/labiia/tables/QueryResultsTable'
import { useQueryTableData, useQueryWindowStamp } from '../../src/renderer/labiia/tables/query-table-data'
import { useMemoStore } from '../../src/renderer/stores/memo-store'
import { exportedTable, useQueryTableState } from '../../src/renderer/labiia/tables/query-table-state'
import type { SegmentRow } from '../../src/renderer/labiia/tables/segment-rows'

// The grid draws only what is in view, is worked from the keyboard, changes
// nothing by itself, and what is exported is what it shows.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement

async function render(element: React.ReactElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(element) })
}

afterEach(async () => {
  await act(async () => { root?.unmount() })
  host?.remove()
})

const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
const bodyRows = () => [...host.querySelectorAll<HTMLElement>('.labiia-grid-body-row')]
const cells = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('[role="gridcell"]')]
const texts = (col: number) => bodyRows().map((r) => cells(r)[col].textContent)

const press = async (key: string, more: KeyboardEventInit = {}, target: Element = grid()) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })) })
}
const mouse = async (target: Element, type: string, more: MouseEventInit = {}) => {
  await act(async () => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...more })) })
}
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const clipboard = async (kind: 'copy' | 'paste', text = '') => {
  let data = text
  const event = new Event(kind, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => data, setData: (_: string, v: string) => { data = v } } })
  await act(async () => { document.activeElement!.dispatchEvent(event) })
  return data
}

interface Row { id: string; name: string; city: string }
const people: Row[] = Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, name: `Pessoa ${i}`, city: i % 2 ? 'Natal' : 'Recife' }))
const columns: ColumnDef<Row>[] = [
  { id: 'name', header: () => 'Nome', get: (r) => r.name, kind: 'text', defaultVisible: true },
  { id: 'city', header: () => 'Cidade', get: (r) => r.city, kind: 'text', defaultVisible: true, editable: true }
]

function Harness(props: Partial<GridViewProps<Row>>) {
  const [state, setState] = useState<GridState>({ columnIds: ['name', 'city'], sort: [], filters: {} })
  return createElement(GridView<Row>, {
    rows: people, columns, rowKey: (r: Row) => r.id, state, onStateChange: setState, label: 'Pessoas', emptyText: 'Nada', ...props
  })
}

describe('the grid', () => {
  it('draws a screenful of thousands of rows and says how many there are', async () => {
    await render(createElement(Harness))
    expect(bodyRows().length).toBeLessThan(60)
    expect(grid().getAttribute('aria-rowcount')).toBe('5001')
    expect(bodyRows()[0].getAttribute('aria-rowindex')).toBe('2')
  })

  it('moves and selects from the keyboard, and copies what is selected', async () => {
    await render(createElement(Harness))
    await act(async () => { grid().focus() })
    await press('ArrowDown') // shows where one is
    await press('ArrowDown')
    expect(document.getElementById(grid().getAttribute('aria-activedescendant')!)!.textContent).toBe('Pessoa 1')
    expect(await clipboard('copy')).toBe('Pessoa 1')
    await press('ArrowDown', { shiftKey: true })
    await press('ArrowRight', { shiftKey: true })
    expect(await clipboard('copy')).toBe('Pessoa 1\tNatal\nPessoa 2\tRecife')
    await press(' ', { shiftKey: true })
    expect(await clipboard('copy')).toBe('Pessoa 2\tRecife')
    expect(bodyRows().filter((r) => r.getAttribute('aria-selected') === 'true')).toHaveLength(1)
  })

  it('Enter opens a row from a cell that cannot be changed, and edits one that can', async () => {
    const onOpenRow = vi.fn()
    const onEditCell = vi.fn()
    await render(createElement(Harness, { onOpenRow, onEditCell }))
    await act(async () => { grid().focus() })
    await press('ArrowDown')
    await press('Enter')
    expect(onOpenRow).toHaveBeenCalledWith(people[0], columns[0])

    await press('ArrowRight')
    await press('F2')
    let input = host.querySelector<HTMLInputElement>('.labiia-grid-editor')!
    expect(input.value).toBe('Recife')
    await type(input, 'Olinda')
    await press('Escape', {}, input)
    expect(onEditCell).not.toHaveBeenCalled()
    expect(host.querySelector('.labiia-grid-editor')).toBeNull()

    await press('Enter')
    input = host.querySelector<HTMLInputElement>('.labiia-grid-editor')!
    await type(input, 'Olinda')
    await press('Tab', {}, input)
    expect(onEditCell).toHaveBeenCalledWith(people[0], columns[1], 'Olinda')
    // Tab goes on to the next cell that can be changed.
    expect(document.getElementById(grid().getAttribute('aria-activedescendant')!)!.textContent).toBe('Natal')
  })

  it('Delete on whole rows empties only the column in focus', async () => {
    const onPasteCells = vi.fn()
    await render(createElement(Harness, { onPasteCells }))
    await act(async () => { grid().focus() })
    await press('ArrowDown')
    await press(' ', { shiftKey: true })
    await press('Delete') // the focus is on the name, which cannot be changed
    expect(onPasteCells).not.toHaveBeenCalled()
  })

  it('hands pasted and emptied cells to its owner, only where they can change', async () => {
    const onPasteCells = vi.fn()
    await render(createElement(Harness, { onPasteCells }))
    await act(async () => { grid().focus() })
    await press('ArrowDown')
    await press('Delete') // the name cannot be changed
    expect(onPasteCells).not.toHaveBeenCalled()
    await clipboard('paste', 'X\tOlinda\nY\tCaruaru\n')
    expect(onPasteCells.mock.calls[0][0].map((c: { row: Row; value: string }) => [c.row.id, c.value])).toEqual([['p0', 'Olinda'], ['p1', 'Caruaru']])
    // One value fills the chosen column of every selected row.
    await press('ArrowRight')
    await press('ArrowDown', { shiftKey: true })
    await clipboard('paste', 'Olinda')
    expect(onPasteCells.mock.calls[1][0].map((c: { row: Row }) => c.row.id)).toEqual(['p0', 'p1'])
  })

  it('a heading orders, its filter narrows, and the columns menu hides', async () => {
    await render(createElement(Harness))
    const heading = () => [...host.querySelectorAll<HTMLButtonElement>('.labiia-grid-sort')]
    await mouse(heading()[0], 'click')
    await mouse(heading()[0], 'click')
    expect(texts(0)[0]).toBe('Pessoa 4999')
    expect(host.querySelector('[role="columnheader"][aria-sort="descending"]')!.textContent).toBe('Nome')

    const filtersButton = [...host.querySelectorAll('button')].find((b) => b.textContent === t('labiia.tables.filters'))!
    await mouse(filtersButton, 'click')
    await type(host.querySelector<HTMLInputElement>('.labiia-grid-filter')!, 'pessoa 499')
    expect(grid().getAttribute('aria-rowcount')).toBe(String(11 + 2))

    const columnsButton = [...host.querySelectorAll('button')].find((b) => b.textContent === t('labiia.tables.columns'))!
    await mouse(columnsButton, 'click')
    await mouse(document.querySelector('.labiia-grid-columns input')!, 'click')
    expect([...host.querySelectorAll('.labiia-grid-sort')].map((b) => b.textContent)).toEqual(['Cidade'])
  })
})

describe('what is not on screen does not act', () => {
  const button = (key: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === t(`labiia.tables.${key}`))!

  it('hiding a column drops its filter', async () => {
    await render(createElement(Harness))
    await mouse(button('filters'), 'click')
    await type(host.querySelectorAll<HTMLInputElement>('.labiia-grid-filter')[0], 'pessoa 499')
    expect(grid().getAttribute('aria-rowcount')).toBe(String(11 + 2))
    await mouse(button('columns'), 'click')
    await mouse(document.querySelector('.labiia-grid-columns input')!, 'click')
    expect(grid().getAttribute('aria-rowcount')).toBe(String(5000 + 2))
  })

  it('rows a filter hides are not counted as selected', async () => {
    await render(createElement(Harness))
    grid().focus()
    await press('a', { ctrlKey: true })
    await mouse(button('filters'), 'click')
    await type(host.querySelectorAll<HTMLInputElement>('.labiia-grid-filter')[0], 'pessoa 499')
    expect(host.querySelector('[role="status"]')!.textContent).toContain(t('labiia.tables.selected', { count: 11 }))
  })

  it('with the list on screen, a change that only the table shows draws nothing again', async () => {
    useQueryTableState.setState({ mode: 'list', askedFor: null })
    let renders = 0
    const results: never[] = []
    function Probe() {
      renders++
      useQueryTableData(results)
      useQueryWindowStamp(true)
      return null
    }
    await render(createElement(Probe))
    await act(async () => { useMemoStore.setState({ memos: [] }) })
    expect(renders).toBe(1)
  })
})

describe('rows made in the interface’s language', () => {
  it('are made again when the language changes', async () => {
    useQueryTableState.setState({ mode: 'table' })
    const results: never[] = []
    let data: unknown
    function Probe() {
      useTranslation()
      data = useQueryTableData(results).data
      return null
    }
    await render(createElement(Probe))
    const before = data
    try {
      await act(async () => { await i18n.changeLanguage('es') })
      expect(data).not.toBe(before)
    } finally {
      await act(async () => { await i18n.changeLanguage('en') })
    }
  })
})

const row = (i: number, more: Partial<SegmentRow>): SegmentRow => ({
  id: `r${i}`, origin: 'match', sourceGuid: 'D', sourceName: 'D.txt', folderPath: '', start: i, end: i + 1, line: i + 1,
  text: 'fila', contextBefore: 'na ', contextAfter: ' do posto', codes: [], cases: [], attributes: {}, ...more
})

describe('query results as a table', () => {
  const data = { rows: [row(0, { contextAfter: ' zebra' }), row(1, { contextAfter: ' abelha' })], attributes: [] }
  beforeEach(() => {
    localStorage.clear()
    useQueryTableState.setState({ mode: 'table', concordance: false, columns: undefined, kwicColumns: undefined, widths: {}, sort: [], kwicSort: [], filters: {}, queryKey: '' })
  })

  it('opens the result of a row, at its place in the results, and exports what is shown', async () => {
    const onOpen = vi.fn()
    await render(createElement(QueryResultsTable, { data, queryKey: 'q', onOpen }))
    const concordance = [...host.querySelectorAll('button')].find((b) => b.textContent === t('labiia.tables.concordance'))!
    await mouse(concordance, 'click')
    expect([...host.querySelectorAll('.labiia-grid-sort')].map((b) => b.textContent))
      .toEqual(['document', 'left', 'match', 'right'].map((c) => t(`labiia.tables.col.${c}`)))
    const select = host.querySelector('select')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'right:1')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(texts(3).map((x) => x!.trim())).toEqual(['abelha', 'zebra'])
    await mouse(cells(bodyRows()[0])[0], 'dblclick')
    expect(onOpen).toHaveBeenCalledWith(1)

    const exported = exportedTable(data)
    expect(exported.columns.map((c) => c.id)).toEqual(['document', 'left', 'match', 'right'])
    expect(exported.rows.map((r) => r.id)).toEqual(['r1', 'r0'])
  })

  it('a new query starts without the last one’s filters', async () => {
    useQueryTableState.setState({ filters: { text: 'nada' }, queryKey: 'before' })
    await render(createElement(QueryResultsTable, { data, queryKey: 'after', onOpen: () => {} }))
    expect(bodyRows()).toHaveLength(2)
  })

  it('remembers the view and the columns, not the filters', () => {
    useQueryTableState.getState().setMode('table')
    useQueryTableState.getState().set({ columns: { shown: ['text'], hidden: ['document'] }, filters: { text: 'x' } })
    const saved = JSON.parse(localStorage.getItem('labiia.queryTable')!)
    expect(saved).toMatchObject({ mode: 'table', columns: { shown: ['text'] } })
    expect(saved.filters).toBeUndefined()
  })
})
