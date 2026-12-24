/**
 * How the person looks at query results: as the list or as a table, which
 * columns, how wide. These are viewing choices of the person at this
 * computer, not part of the project, so they stay in local storage, which the
 * popped-out Query Results window shares. Ordering and filters are of the
 * results on screen and are not kept after the program closes.
 */
import { create } from 'zustand'
import { i18n } from '../../i18n'
import type { ColumnDef, GridState, SortKey } from './columns'
import { applyGridState, chooseColumns, resolveColumnIds, visibleColumns, type ColumnChoice } from './grid-model'
import { isConcordance, kwicColumns, segmentColumns, type KwicWord, type QueryTableData } from './segment-columns'
import type { SegmentRow } from './segment-rows'

export type ResultsMode = 'list' | 'table'

const STORAGE_KEY = 'labiia.queryTable'

interface Saved {
  mode: ResultsMode
  /** Show searches as a concordance. */
  concordance: boolean
  columns?: ColumnChoice
  kwicColumns?: ColumnChoice
  kwicWord: KwicWord
  widths: Record<string, number>
}

const DEFAULTS: Saved = { mode: 'list', concordance: false, kwicWord: 1, widths: {} }

export function parseSaved(raw: string | null): Saved {
  if (!raw) return { ...DEFAULTS }
  try {
    const v = JSON.parse(raw) as Partial<Saved>
    const choice = (c: unknown): ColumnChoice | undefined => {
      const x = c as Partial<ColumnChoice> | undefined
      return Array.isArray(x?.shown) && Array.isArray(x?.hidden) ? { shown: x.shown, hidden: x.hidden } : undefined
    }
    return {
      mode: v.mode === 'table' ? 'table' : 'list',
      concordance: v.concordance === true,
      columns: choice(v.columns),
      kwicColumns: choice(v.kwicColumns),
      kwicWord: v.kwicWord === 2 || v.kwicWord === 3 ? v.kwicWord : 1,
      widths: v.widths && typeof v.widths === 'object' ? v.widths : {}
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function readSaved(): Saved {
  try { return parseSaved(localStorage.getItem(STORAGE_KEY)) } catch { return { ...DEFAULTS } }
}

export interface QueryTableState extends Saved {
  sort: SortKey[]
  kwicSort: SortKey[]
  filters: Record<string, string>
  /** The query the ordering and filters are of. */
  queryKey: string
  /** The results the popped-out window asked the rows of (to export the list). */
  askedFor: unknown
  setMode: (mode: ResultsMode) => void
  set: (patch: Partial<Saved & Pick<QueryTableState, 'sort' | 'kwicSort' | 'filters'>>) => void
  /** Another query's results start unfiltered: what was typed for the last
   *  one would hide rows without saying why. */
  forQuery: (key: string) => void
}

export const useQueryTableState = create<QueryTableState>((set, get) => {
  const save = (): void => {
    const { mode, concordance, columns, kwicColumns: kwic, kwicWord, widths } = get()
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode, concordance, columns, kwicColumns: kwic, kwicWord, widths }))
    } catch { /* viewing convenience only */ }
  }
  return {
    ...readSaved(),
    sort: [],
    kwicSort: [],
    filters: {},
    queryKey: '',
    askedFor: null,
    setMode: (mode) => { set({ mode }); save() },
    set: (patch) => { set(patch); save() },
    forQuery: (queryKey) => { if (get().queryKey !== queryKey) set({ queryKey, sort: [], kwicSort: [], filters: {} }) }
  }
})

// A choice made in one window shows up in the other.
try {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) useQueryTableState.setState(parseSaved(e.newValue))
  })
} catch { /* no window (tests, workers) */ }

export interface TableView {
  /** Whether the concordance can be, and is, shown. */
  concordanceOffered: boolean
  concordance: boolean
  columns: ColumnDef<SegmentRow>[]
  state: GridState
}

export function tableColumns(data: QueryTableData, concordance: boolean, word: KwicWord): ColumnDef<SegmentRow>[] {
  return concordance ? kwicColumns(word, data.rows) : segmentColumns(data)
}

/** The table as it is to be drawn (and exported). `made` are its columns,
 *  when the caller keeps them. */
export function tableView(data: QueryTableData, s: QueryTableState, made?: ColumnDef<SegmentRow>[]): TableView {
  const concordanceOffered = isConcordance(data.rows)
  const concordance = concordanceOffered && s.concordance
  const columns = made ?? tableColumns(data, concordance, s.kwicWord)
  return {
    concordanceOffered,
    concordance,
    columns,
    state: {
      columnIds: resolveColumnIds(columns, concordance ? s.kwicColumns : s.columns),
      sort: concordance ? s.kwicSort : s.sort,
      filters: s.filters,
      widths: s.widths
    }
  }
}

/** Keeps what the grid changed. */
export function keepGridState(view: TableView, next: GridState): void {
  const s = useQueryTableState.getState()
  const patch: Parameters<QueryTableState['set']>[0] = { filters: next.filters, widths: next.widths ?? {} }
  if (next.sort !== view.state.sort) patch[view.concordance ? 'kwicSort' : 'sort'] = next.sort
  if (next.columnIds !== view.state.columnIds) {
    const key = view.concordance ? 'kwicColumns' : 'columns'
    patch[key] = chooseColumns(view.columns, next.columnIds, s[key])
  }
  s.set(patch)
}

/** What an export of the results takes: the columns shown, in their order,
 *  and the rows as filtered and ordered on screen. With the list on screen
 *  there is no filter or order to follow. */
export function exportedTable(data: QueryTableData): { rows: SegmentRow[]; columns: ColumnDef<SegmentRow>[] } {
  const s = useQueryTableState.getState()
  const onScreen = s.mode === 'table'
  const view = tableView(data, onScreen ? s : { ...s, concordance: false, sort: [], filters: {} })
  return {
    rows: applyGridState(data.rows, view.columns, view.state, i18n.language),
    columns: visibleColumns(view.columns, view.state.columnIds)
  }
}
