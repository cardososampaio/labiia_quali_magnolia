/**
 * What the passages of a cell were when its summary was written, so that
 * whoever comes back to it knows if something changed since. Only which
 * passages and where, never their words.
 *
 * A passage that only moved, because the text before it was edited, is the
 * same passage. One whose length changed is not: its words did.
 */
import type { CodedPassage } from '../cases/matrix-rows'

export interface CellMark {
  /** When the summary was last written or reviewed. */
  at: string
  /** Document → its passages, each as its guid and its place. */
  passages: Record<string, string[]>
  /** The model that wrote the text, until the person changes it. */
  ai?: string
}

export interface CellChanges { entered: number; left: number; altered: number }

const rounded = (n: number): number => Math.round(n * 10) / 10

function placeOf({ selection: s }: CodedPassage): string {
  if (s.pdfRegion) return `p${s.pdfRegion.page}:${[s.pdfRegion.x, s.pdfRegion.y, s.pdfRegion.width, s.pdfRegion.height].map(rounded).join(',')}`
  if (s.timeRange) return `t${rounded(s.timeRange.startTime)}-${rounded(s.timeRange.endTime)}`
  return `${s.startPosition}-${s.endPosition}`
}

/** An answer has positions of its own, so its place says which answer it is. */
const placeKey = (p: CodedPassage): string =>
  p.selection.surveyCell ? `${placeOf(p)}/${p.selection.surveyCell.respondentId}/${p.selection.surveyCell.questionId}` : placeOf(p)

export function markOf(passages: readonly CodedPassage[], at: string = new Date().toISOString()): CellMark {
  const out: Record<string, string[]> = {}
  const seen = new Set<string>()
  for (const p of passages) {
    if (seen.has(p.selection.guid)) continue
    seen.add(p.selection.guid)
    ;(out[p.sourceGuid] ??= []).push(`${p.selection.guid}@${placeKey(p)}`)
  }
  return { at, passages: out }
}

/** The length of a passage of text; an area or a stretch of a recording is all in its place. */
function size(place: string): string {
  const text = /^(\d+)-(\d+)/.exec(place)
  return text ? String(Number(text[2]) - Number(text[1])) : place
}

/** What is different now, or null when nothing is. */
export function changesSince(mark: CellMark, passages: readonly CodedPassage[]): CellChanges | null {
  const now = markOf(passages).passages
  const changes: CellChanges = { entered: 0, left: 0, altered: 0 }
  for (const source of new Set([...Object.keys(mark.passages), ...Object.keys(now)])) {
    const split = (list: string[] = []): Map<string, string> => new Map(list.map((x) => [x.slice(0, x.indexOf('@')), x.slice(x.indexOf('@') + 1)]))
    const before = split(mark.passages[source])
    const after = split(now[source])
    for (const [guid, place] of before) {
      const there = after.get(guid)
      if (there === undefined) continue
      if (size(there) !== size(place)) changes.altered++
      before.delete(guid)
      after.delete(guid)
    }
    // Copies of a project that were joined give a passage another guid.
    const places = new Map([...after].map(([guid, place]) => [place, guid]))
    for (const [guid, place] of before) {
      const other = places.get(place)
      if (other === undefined) continue
      places.delete(place)
      before.delete(guid)
      after.delete(other)
    }
    changes.left += before.size
    changes.entered += after.size
  }
  return changes.entered + changes.left + changes.altered > 0 ? changes : null
}
