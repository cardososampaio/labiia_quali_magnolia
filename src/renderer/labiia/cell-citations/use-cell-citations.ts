/**
 * What a Framework Matrix knows of the passages behind its texts: which are
 * cited in each cell, and whether the cell's passages changed since its text
 * was written.
 */
import { useCallback, useMemo } from 'react'
import { buildDisplayRows, passagesInScope, type DisplayRow, type FrameworkMatrixConfig, type SummaryData } from '../../components/Analysis/framework-matrix-model'
import type { CodedPassage } from '../cases/matrix-rows'
import type { CellCitation } from '../state/model'
import { useLabiiaState } from '../state/store'
import { changesSince, type CellChanges } from './marks'
import { cellKeys, citationsByCell } from './rows'

export interface CellCitations {
  /** The cells that cite something. */
  cited: ReadonlySet<string>
  /** Cited in a cell, with what was cited for cases merged into its row's. */
  of: (row: Pick<DisplayRow, 'key' | 'absorbed'>, codeGuid: string) => CellCitation[]
  /** Everything the cell of a row covers, wherever in the matrix the row is. */
  passages: (rowKey: string, codeGuid: string) => CodedPassage[]
  changes: (rowKey: string, codeGuid: string) => CellChanges | null
}

/** The cells with a text in them, as one value that typing doesn't change. */
const written = (summaries: Record<string, string>): string => Object.keys(summaries).filter((k) => summaries[k].trim() !== '').join('\n')

export function useCellCitations(data: SummaryData, matrixGuid: string, config: Pick<FrameworkMatrixConfig, 'rows' | 'codeGuids' | 'summaries' | 'written'>): CellCitations {
  const citations = useLabiiaState((s) => s.data.citations)
  const { rows, codeGuids, summaries, written: marks } = config
  const byCell = useMemo(() => citationsByCell(citations, matrixGuid), [citations, matrixGuid])
  const cellsCited = [...byCell.keys()].join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- changing a role or a note cites the same cells
  const cited = useMemo(() => new Set(byCell.keys()), [cellsCited])
  const texts = written(summaries)

  // A row in two groups may cover less in one of them; its text is of all of it.
  const scopes = useMemo(() => {
    const out = new Map<string, DisplayRow['scope'][]>()
    for (const r of buildDisplayRows(data, { rows, codeGuids, summaries, collapsed: [], cited }, { expandAll: true })) {
      const list = out.get(r.key)
      if (list) list.push(r.scope)
      else out.set(r.key, [r.scope])
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- which cells have a text matters, not what it says
  }, [data, rows, codeGuids, texts, cited])
  const found = useMemo(() => new Map<string, CodedPassage[]>(), [scopes]) // eslint-disable-line react-hooks/exhaustive-deps

  const passages = useCallback((rowKey: string, codeGuid: string): CodedPassage[] => {
    const key = `${rowKey}|${codeGuid}`
    let list = found.get(key)
    if (!list) {
      const once = new Map((scopes.get(rowKey) ?? []).flatMap((s) => passagesInScope(data, s, codeGuid)).map((p) => [p.selection.guid, p]))
      found.set(key, (list = [...once.values()]))
    }
    return list
  }, [data, scopes, found])

  const changed = useMemo(() => {
    const out = new Map<string, CellChanges>()
    for (const [cell, mark] of Object.entries(marks ?? {})) {
      const cut = cell.lastIndexOf('|')
      const rowKey = cell.slice(0, cut)
      if (!scopes.has(rowKey)) continue
      const changes = changesSince(mark, passages(rowKey, cell.slice(cut + 1)))
      if (changes) out.set(cell, changes)
    }
    return out
  }, [marks, scopes, passages])

  return {
    cited,
    of: useCallback((row, codeGuid) => cellKeys(row, codeGuid).flatMap((k) => byCell.get(k) ?? []), [byCell]),
    passages,
    changes: useCallback((rowKey, codeGuid) => changed.get(`${rowKey}|${codeGuid}`) ?? null, [changed])
  }
}
