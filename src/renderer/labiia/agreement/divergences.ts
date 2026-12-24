/**
 * The passages where coders differ, one by one: what there is to reconcile.
 * The same grouping and the same test of agreement as the passages shown for
 * a pair (passagesFor), taken over all the coders at once.
 */
import {
  codePlaced, intervalCoverage, regionCoverage, segmentsMatch, touches,
  type Channel, type CoderProject, type MatchedCode, type MatchedDoc, type Measure, type PlacedSegment, type Segment
} from '../../components/Analysis/intercoder/intercoder-model'

export interface PassagePlace {
  ch: Channel
  line: string
  /** Intervals: the span of all the coders' segments; regions: top and bottom. */
  start: number
  end: number
  box?: { x: number; y: number; w: number; h: number }
}

export interface Divergence extends PassagePlace {
  id: string
  doc: MatchedDoc
  code: MatchedCode
  /** By coder, in the order of the projects; null where their project lacks the document. */
  byCoder: (PlacedSegment[] | null)[]
}

interface Owned { placed: PlacedSegment; coder: number }

/** Segments that overlap, directly or through others, are one passage. */
function passages(items: Owned[]): Owned[][] {
  const lines = new Map<string, Owned[]>()
  for (const item of items) {
    const key = `${item.placed.seg.ch}\u0000${item.placed.seg.line}`
    const list = lines.get(key)
    if (list) list.push(item)
    else lines.set(key, [item])
  }
  const out: Owned[][] = []
  for (const list of lines.values()) {
    const first = list[0].placed.seg
    if (first.ch !== 'region') {
      const interval = (x: Owned) => x.placed.seg as Extract<Segment, { ch: 'text' | 'time' }>
      list.sort((a, b) => interval(a).start - interval(b).start)
      let group: Owned[] = []
      let end = -Infinity
      for (const item of list) {
        if (interval(item).start >= end && group.length) { out.push(group); group = [] }
        group.push(item)
        end = group.length === 1 ? interval(item).end : Math.max(end, interval(item).end)
      }
      if (group.length) out.push(group)
      continue
    }
    // Regions of one page are few.
    const groups: Owned[][] = []
    for (const item of list) {
      const hit = groups.filter((g) => g.some((x) => touches(x.placed.seg, item.placed.seg)))
      const merged = [item, ...hit.flat()]
      for (const g of hit) groups.splice(groups.indexOf(g), 1)
      groups.push(merged)
    }
    out.push(...groups)
  }
  return out
}

/** Whether everyone who has the document coded the passage the same way. */
function agreed(byCoder: (PlacedSegment[] | null)[], region: boolean, measure: Measure, threshold: number): boolean {
  const present = byCoder.flatMap((list) => (list ? [list.map((x) => x.seg)] : []))
  if (measure === 'characters') {
    const all = 2 ** present.length - 1
    return (region ? regionCoverage(present) : intervalCoverage(present)).every((p) => p.mask === all)
  }
  return present.every((a) => present.every((b) => a === b || a.every((s) => b.some((t) => segmentsMatch(s, t, threshold)))))
}

export function placeOf(segs: Segment[]): PassagePlace {
  const { ch, line } = segs[0]
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of segs) {
    if (s.ch === 'region') {
      x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.w); y1 = Math.max(y1, s.y + s.h)
    } else {
      y0 = Math.min(y0, s.start); y1 = Math.max(y1, s.end)
    }
  }
  return { ch, line, start: y0, end: y1, ...(ch === 'region' ? { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } } : {}) }
}

const CHANNEL: Record<Channel, number> = { text: 0, time: 1, region: 2 }
const page = (line: string): number => Number(line.slice(1)) || 0

/** In the order of the documents, the codes and the place in the document.
 *  `docs` are those compared (a document only one coder has has nothing to
 *  reconcile). */
export function divergencesFor(
  coders: CoderProject[], docs: readonly MatchedDoc[], codes: readonly MatchedCode[], measure: Measure, threshold: number
): Divergence[] {
  const out: Divergence[] = []
  for (const doc of docs) {
    const present = coders.map((p) => !!doc.members[p.id])
    if (present.filter(Boolean).length < 2) continue
    for (const code of codes) {
      const items = codePlaced(coders, doc, code).flatMap((list, coder) => list.map((placed): Owned => ({ placed, coder })))
      if (items.length === 0) continue
      const found: Divergence[] = []
      for (const group of passages(items)) {
        const byCoder: (PlacedSegment[] | null)[] = present.map((has) => (has ? [] : null))
        for (const x of group) byCoder[x.coder]!.push(x.placed)
        const place = placeOf(group.map((x) => x.placed.seg))
        if (agreed(byCoder, place.ch === 'region', measure, threshold)) continue
        const at = place.box ? `${place.box.x},${place.box.y},${place.box.w},${place.box.h}` : `${place.start}:${place.end}`
        found.push({ ...place, id: `${doc.key}|${code.key}|${place.ch}|${place.line}|${at}`, doc, code, byCoder })
      }
      found.sort((a, b) =>
        a.ch !== b.ch ? CHANNEL[a.ch] - CHANNEL[b.ch]
          : a.line !== b.line ? (a.ch === 'region' ? page(a.line) - page(b.line) : a.line < b.line ? -1 : 1)
            : a.start - b.start)
      for (const d of found) out.push(d)
    }
  }
  return out
}
