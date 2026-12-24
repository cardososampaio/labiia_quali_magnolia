import { describe, it, expect } from 'vitest'
import { i18n } from '../../src/renderer/i18n'
import type { ColumnDef } from '../../src/renderer/labiia/tables/columns'
import {
  applyGridState, chooseColumns, nextSort, parseTsv, planPaste, resolveColumnIds, toTsv
} from '../../src/renderer/labiia/tables/grid-model'

interface Row { name: string; n: number | string | null; day: string | null; tags: string | null }

const column = (id: keyof Row, more: Partial<ColumnDef<Row>> = {}): ColumnDef<Row> =>
  ({ id, header: () => id, get: (r) => r[id], kind: 'text', defaultVisible: true, ...more })

const columns = [
  column('name'),
  column('n', { kind: 'number', editable: true }),
  column('day', { kind: 'date' }),
  column('tags', { options: () => ['Rural', 'Urbana'] })
]

const rows: Row[] = [
  { name: 'item 10', n: 10, day: '2026-03-09', tags: 'Urbana' },
  { name: 'Ítem 2', n: null, day: '2025', tags: null },
  { name: 'item 9', n: 9, day: null, tags: 'Rural; Urbana' },
  { name: 'ação', n: '2; 3', day: '2026-03', tags: 'Rural' }
]

const view = (sort: { columnId: string; descending: boolean }[], filters: Record<string, string> = {}) =>
  applyGridState(rows, columns, { sort, filters }, 'pt-BR').map((r) => r.name)

describe('ordering rows', () => {
  it('orders text by the language, with numbers inside it as numbers', () => {
    expect(view([{ columnId: 'name', descending: false }])).toEqual(['ação', 'Ítem 2', 'item 9', 'item 10'])
  })

  it('keeps empty cells last in either direction, and values that are not numbers after numbers', () => {
    expect(view([{ columnId: 'n', descending: false }])).toEqual(['item 9', 'item 10', 'ação', 'Ítem 2'])
    expect(view([{ columnId: 'n', descending: true }])).toEqual(['ação', 'item 10', 'item 9', 'Ítem 2'])
  })

  it('orders dates of different precision by time', () => {
    expect(view([{ columnId: 'day', descending: false }])).toEqual(['Ítem 2', 'ação', 'item 10', 'item 9'])
  })

  it('lets the next key decide what the first leaves equal', () => {
    const list: Row[] = [
      { name: 'b', n: 1, day: null, tags: 'x' },
      { name: 'a', n: 2, day: null, tags: 'x' },
      { name: 'c', n: 0, day: null, tags: 'a' }
    ]
    const sorted = applyGridState(list, columns, { sort: [{ columnId: 'tags', descending: false }, { columnId: 'name', descending: false }], filters: {} }, 'en')
    expect(sorted.map((r) => r.name)).toEqual(['c', 'a', 'b'])
  })

  it('a click cycles one column; Shift adds up to three', () => {
    let sort = nextSort([], 'a', false)
    expect(sort).toEqual([{ columnId: 'a', descending: false }])
    sort = nextSort(sort, 'a', false)
    expect(sort).toEqual([{ columnId: 'a', descending: true }])
    expect(nextSort(sort, 'a', false)).toEqual([])
    for (const id of ['b', 'c', 'd']) sort = nextSort(sort, id, true)
    expect(sort.map((k) => k.columnId)).toEqual(['a', 'b', 'd'])
    expect(nextSort(sort, 'c', false)).toEqual([{ columnId: 'c', descending: false }])
  })
})

describe('filtering rows', () => {
  it('ignores capitals and accents', () => {
    expect(view([], { name: 'ACAO' })).toEqual(['ação'])
    expect(view([], { name: 'item' })).toEqual(['item 10', 'Ítem 2', 'item 9'])
  })

  it('takes a whole value of a closed list, one of several in a cell', () => {
    expect(view([], { tags: 'Rural' })).toEqual(['item 9', 'ação'])
    expect(view([], { tags: 'ural' })).toEqual([])
  })
})

describe('filtering by what is read on screen', () => {
  it('finds numbers and dates as the interface writes them, and as they are stored', async () => {
    await i18n.changeLanguage('pt-BR')
    try {
      const some = [{ name: 'a', n: 3.5, day: '2026-03-09', tags: null }, { name: 'b', n: 4, day: '2026-04-10', tags: null }]
      const found = (filters: Record<string, string>) => applyGridState(some, columns, { sort: [], filters }, 'pt-BR').map((r) => r.name)
      expect(found({ n: '3,5' })).toEqual(['a'])
      expect(found({ n: '3.5' })).toEqual(['a'])
      expect(found({ day: '09/03' })).toEqual(['a'])
      expect(found({ day: '2026-03' })).toEqual(['a'])
    } finally {
      await i18n.changeLanguage('en')
    }
  })
})

describe('which columns are shown', () => {
  it('shows the usual ones rather than none when everything chosen is gone', () => {
    const shown = resolveColumnIds(columns, { shown: ['attr:gone'], hidden: ['name', 'n', 'day', 'tags'] })
    expect(shown).toEqual(['name', 'n', 'day', 'tags'])
  })

  const some = [column('name'), column('n'), column('day', { defaultVisible: false }), column('tags')]

  it('follows the defaults until the person chooses, and then their order', () => {
    expect(resolveColumnIds(some, undefined)).toEqual(['name', 'n', 'tags'])
    const choice = chooseColumns(some, ['tags', 'name'], undefined)
    expect(resolveColumnIds(some, choice)).toEqual(['tags', 'name'])
  })

  it('a column new to the person appears where it belongs; one not in this table keeps its place in the choice', () => {
    const before = chooseColumns([column('name'), column('tags')], ['name'], undefined)
    expect(resolveColumnIds(some, before)).toEqual(['name', 'n'])
    const after = chooseColumns([column('name')], ['name'], { shown: ['attr:x', 'name'], hidden: ['n'] })
    expect(after.shown).toContain('attr:x')
    expect(after.hidden).toContain('n')
  })
})

describe('copying and pasting', () => {
  it('a line break inside a cell does not break the table', () => {
    expect(toTsv([['um\ndois', 'a\tb']])).toBe('um dois\ta b')
  })

  it('reads what spreadsheets copy, quotes included', () => {
    expect(parseTsv('a\t"duas\nlinhas"\r\n"com ""aspas"""\tfim\r\n')).toEqual([['a', 'duas\nlinhas'], ['com "aspas"', 'fim']])
    expect(parseTsv('"sim", disse\tx')).toEqual([['"sim", disse', 'x']])
    expect(parseTsv('a\t\n')).toEqual([['a', '']])
  })

  it('a single value fills the selection; a block goes from the current cell, only into cells that can change', () => {
    const fill = planPaste([['7']], rows, columns, { row: 0, column: 1 }, { rows: [0, 2], columns: [1] })
    expect(fill.map((c) => [c.row.name, c.column.id, c.value])).toEqual([['item 10', 'n', '7'], ['item 9', 'n', '7']])
    const block = planPaste([['x', '1'], ['y', '2'], ['z', '3']], rows, columns, { row: 2, column: 0 }, { rows: [2], columns: [0] })
    // The name column can't be changed, and there are only four rows.
    expect(block.map((c) => [c.row.name, c.column.id, c.value])).toEqual([['item 9', 'n', '1'], ['ação', 'n', '2']])
  })
})
