/**
 * The text of a document as it is published: what is hidden replaced by its
 * mark, and each passage's place in the text that results. A mark may be
 * shorter or longer than what it hides, so every position after it moves; no
 * position of the original leaves this file.
 */
import type { HiddenSpan } from '../redaction/mask'
import { codePoints } from '../text-match/positions'

export interface PassageRange {
  id: string
  /** Code points in the original text. */
  start: number
  end: number
}

export interface Segment {
  text: string
  /** The passages that cover it, in the order they were given. */
  ids: string[]
}

export interface Published {
  segments: Segment[]
  /** Each passage's place in the published text, in code points. */
  ranges: Map<string, { start: number; end: number }>
}

/** Characters a page cannot hold become one that it can, one for one, so
 *  positions stay. */
export const publishable = (text: string): string => text.replace(/\u0000|\p{Surrogate}/gu, '\uFFFD')

/** The hidden stretch that position falls strictly inside of. */
function spanAround(spans: readonly HiddenSpan[], at: number): HiddenSpan | undefined {
  let low = 0
  let high = spans.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (spans[mid].end <= at) low = mid + 1
    else if (spans[mid].start >= at) high = mid - 1
    else return spans[mid]
  }
  return undefined
}

/**
 * `spans` are what is hidden, in order and apart (as Masker.spans gives
 * them). A mark stands for its whole stretch: a passage that covers part of
 * one covers the mark.
 */
export function publish(text: string, spans: readonly HiddenSpan[], passages: readonly PassageRange[]): Published {
  const at = codePoints(text)
  const length = at.length
  const clamp = (n: number): number => Math.max(0, Math.min(length, n))
  const starting = new Map<number, number[]>()
  const ending = new Map<number, number[]>()
  const cuts = new Set<number>([0, length])
  for (const s of spans) { cuts.add(s.start); cuts.add(s.end) }
  const placed = passages.map((p) => {
    const start = spanAround(spans, clamp(p.start))?.start ?? clamp(p.start)
    const end = spanAround(spans, clamp(p.end))?.end ?? clamp(p.end)
    return { id: p.id, start, end: Math.max(start, end) }
  })
  placed.forEach((p, i) => {
    if (p.end <= p.start) return
    cuts.add(p.start)
    cuts.add(p.end)
    ;(starting.get(p.start) ?? starting.set(p.start, []).get(p.start)!).push(i)
    ;(ending.get(p.end) ?? ending.set(p.end, []).get(p.end)!).push(i)
  })

  const hidden = new Map(spans.map((s) => [s.start, s]))
  const order = [...cuts].sort((a, b) => a - b)
  const published = new Map<number, number>()
  const active = new Set<number>()
  const segments: Segment[] = []
  let length2 = 0
  let lastKey = ''
  for (let i = 0; i < order.length; i++) {
    const from = order[i]
    published.set(from, length2)
    for (const p of ending.get(from) ?? []) active.delete(p)
    for (const p of starting.get(from) ?? []) active.add(p)
    const to = order[i + 1]
    if (to === undefined) break
    const span = hidden.get(from)
    const piece = publishable(span ? span.text : at.slice(from, to))
    length2 += span ? Array.from(piece).length : to - from
    const covering = [...active].sort((a, b) => a - b)
    const key = covering.join(' ')
    if (segments.length && key === lastKey) segments[segments.length - 1].text += piece
    else {
      segments.push({ text: piece, ids: covering.map((c) => placed[c].id) })
      lastKey = key
    }
  }

  const ranges = new Map<string, { start: number; end: number }>()
  for (const p of placed) {
    if (p.end > p.start) ranges.set(p.id, { start: published.get(p.start)!, end: published.get(p.end)! })
  }
  return { segments, ranges }
}

/**
 * The published text cut to the passages only: each run of touching or
 * overlapping passages is one excerpt, with its positions counted from its
 * own beginning.
 */
export function excerpts(all: Published): Published[] {
  const ranges = [...all.ranges].sort(([, a], [, b]) => a.start - b.start || a.end - b.end)
  const runs: { start: number; end: number; ids: string[] }[] = []
  for (const [id, r] of ranges) {
    const last = runs[runs.length - 1]
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end)
      last.ids.push(id)
    } else runs.push({ start: r.start, end: r.end, ids: [id] })
  }
  let next = 0
  let position = 0
  return runs.map((run) => {
    // Segments are cut at every passage's edge, so each is wholly in a run or out of it.
    while (next < all.segments.length && position < run.start) position += Array.from(all.segments[next++].text).length
    const segments: Segment[] = []
    while (next < all.segments.length && position < run.end) {
      position += Array.from(all.segments[next].text).length
      segments.push(all.segments[next++])
    }
    return {
      segments,
      ranges: new Map(run.ids.map((id) => {
        const r = all.ranges.get(id)!
        return [id, { start: r.start - run.start, end: r.end - run.start }]
      }))
    }
  })
}
