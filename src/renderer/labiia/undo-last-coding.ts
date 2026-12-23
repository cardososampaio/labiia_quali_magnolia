/**
 * Undo the last coding of one code (the code's right-click menu).
 *
 * It takes back what was last coded with that code, whatever was done with
 * other codes since; chosen again, it takes back the one before. Codings
 * applied together (coding every result of a query, say) go together, by
 * the same measure as Undo: changes less than half a second apart are one
 * step. Being an edit like any other, Ctrl+Z brings the codings back.
 */
import { useDocumentStore } from '../stores/document-store'
import { useProjectStore } from '../stores/project-store'
import type { PlainTextSelection, TextSource } from '../models/types'

/** The pause that separates two steps, as in stores/undo-store.ts. */
const SAME_STEP_MS = 500

export interface LastCoding {
  /** Guids of the codings to take back. */
  codings: Set<string>
  /** When the last of them was applied. */
  at: number
}

/** The last coding made with `codeGuid`, or null when there is none. Codings
 *  with no date (from some other programs' files) have no order, and are
 *  never taken for the last. */
export function lastCodingOf(sources: TextSource[], codeGuid: string): LastCoding | null {
  const dated: { guid: string; at: number }[] = []
  for (const s of sources) {
    for (const sel of s.selections) {
      for (const c of sel.codings) {
        if (c.codeGuid !== codeGuid) continue
        const at = Date.parse(c.creationDateTime ?? '')
        if (!Number.isNaN(at)) dated.push({ guid: c.guid, at })
      }
    }
  }
  if (!dated.length) return null
  dated.sort((a, b) => b.at - a.at)
  const codings = new Set<string>()
  let previous = dated[0].at
  for (const c of dated) {
    if (previous - c.at > SAME_STEP_MS) break
    codings.add(c.guid)
    previous = c.at
  }
  return { codings, at: dated[0].at }
}

/** Whether the passage was marked in the same step as the coding taken back:
 *  then it goes too, as with Undo. One marked before stays, without codes. */
function markedWith(sel: PlainTextSelection, last: LastCoding): boolean {
  const marked = Date.parse(sel.creationDateTime ?? '')
  const coded = sel.codings.filter((c) => last.codings.has(c.guid)).map((c) => Date.parse(c.creationDateTime ?? ''))
  return coded.some((at) => Math.abs(at - marked) <= SAME_STEP_MS)
}

/** Takes back the last coding made with the code. Returns how many codings that was. */
export function undoLastCoding(codeGuid: string): number {
  const last = lastCodingOf(useDocumentStore.getState().sources, codeGuid)
  if (!last) return 0
  useDocumentStore.setState((state) => ({
    sources: state.sources.map((s) => {
      if (!s.selections.some((sel) => sel.codings.some((c) => last.codings.has(c.guid)))) return s
      return {
        ...s,
        selections: s.selections.flatMap((sel) => {
          const codings = sel.codings.filter((c) => !last.codings.has(c.guid))
          if (codings.length === sel.codings.length) return [sel]
          return codings.length === 0 && markedWith(sel, last) ? [] : [{ ...sel, codings }]
        })
      }
    })
  }))
  useProjectStore.getState().markDirty()
  return last.codings.size
}
