/**
 * The rows of the results' table, made in the main window, which has the
 * project. The popped-out Query Results window has only what is sent to it,
 * so the rows travel to it ready, when it shows the table or is about to
 * export one.
 */
import { useMemo } from 'react'
import { i18n } from '../../i18n'
import type { QueryResult } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useMemoStore } from '../../stores/memo-store'
import { useProjectStore } from '../../stores/project-store'
import { useQueryStore } from '../../stores/query-store'
import { useTagStore } from '../../stores/tag-store'
import { labiiaData, useLabiiaState } from '../state/store'
import { rowsFromQueryResults, type TableContext } from './segment-rows'
import { attributeColumns, type QueryTableData } from './segment-columns'
import { useQueryTableState, type ResultsMode } from './query-table-state'

let cache: { inputs: unknown[]; data: QueryTableData } | null = null

/** What rows of passages are made from, as the project is now. */
export function tableContext(): TableContext {
  const { sources, sourceContents, folders, sourceFolder } = useDocumentStore.getState()
  const { tags, categories } = useTagStore.getState()
  return {
    sources, sourceContents, folders, sourceFolder, tags, categories, codes: useCodeStore.getState().codes,
    cases: labiiaData().cases, memos: useMemoStore.getState().memos, users: useProjectStore.getState().users
  }
}

/** The table of these results, made again only when something it shows changed. */
export function queryTableData(results: QueryResult[]): QueryTableData {
  const context = tableContext()
  const { sources, sourceContents, folders, sourceFolder, codes, tags, categories, memos, users, cases } = context
  const inputs = [results, sources, sourceContents, folders, sourceFolder, codes, tags, categories, memos, users, cases, i18n.language]
  if (cache && inputs.every((x, i) => x === cache!.inputs[i])) return cache.data
  const rows = rowsFromQueryResults(results, context)
  cache = { inputs, data: { rows, attributes: attributeColumns(rows, categories) } }
  return cache.data
}

/** A value that changes with anything the rows are made from. While no table
 *  needs them (`on` false) nothing is watched, so editing the project doesn't
 *  redraw whoever asks. */
function useProjectStamp(on: boolean): object {
  const sources = useDocumentStore((s) => on && s.sources)
  const sourceContents = useDocumentStore((s) => on && s.sourceContents)
  const folders = useDocumentStore((s) => on && s.folders)
  const sourceFolder = useDocumentStore((s) => on && s.sourceFolder)
  const codes = useCodeStore((s) => on && s.codes)
  const tags = useTagStore((s) => on && s.tags)
  const categories = useTagStore((s) => on && s.categories)
  const memos = useMemoStore((s) => on && s.memos)
  const users = useProjectStore((s) => on && s.users)
  const state = useLabiiaState((s) => on && s.data)
  // Row labels made here ("Respondent 3") are in the interface's language.
  const language = i18n.language
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object whenever one of these changes is the point
  return useMemo(() => ({}), [sources, sourceContents, folders, sourceFolder, codes, tags, categories, memos, users, state, language])
}

/** The table of the results on screen in the main window, when it is shown. */
export function useQueryTableData(results: QueryResult[]): { mode: ResultsMode; data: QueryTableData | undefined } {
  const mode = useQueryTableState((s) => s.mode)
  const stamp = useProjectStamp(mode === 'table')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the stamp says the project changed
  const data = useMemo(() => (mode === 'table' ? queryTableData(results) : undefined), [mode, results, stamp])
  return { mode, data }
}

// ── The popped-out window ─────────────────────────────────────────────

/** What makes the main window send the popped-out one its data again. */
export function useQueryWindowStamp(poppedOut: boolean): unknown[] {
  const mode = useQueryTableState((s) => s.mode)
  const askedFor = useQueryTableState((s) => s.askedFor)
  const results = useQueryStore((s) => s.results)
  const stamp = useProjectStamp(poppedOut && (mode === 'table' || askedFor === results))
  return [mode, askedFor, stamp]
}

/** The rows to send along with the results, or nothing when they aren't needed. */
export function queryWindowTable(results: QueryResult[]): QueryTableData | undefined {
  const { mode, askedFor } = useQueryTableState.getState()
  return mode === 'table' || askedFor === results ? queryTableData(results) : undefined
}

/** A message of the popped-out window about its view. */
export function onQueryWindowView(message: { mode?: ResultsMode; needsTable?: boolean }): void {
  if (message.mode) useQueryTableState.getState().setMode(message.mode)
  if (message.needsTable) useQueryTableState.setState({ askedFor: useQueryStore.getState().results })
}
