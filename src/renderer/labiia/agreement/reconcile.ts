/**
 * Reconciling coders: what each decision about a divergent passage leaves in
 * the open project, and the rewrite of a document's codings that does it.
 *
 * Nothing is written where positions can't be trusted: only documents the
 * open project has with the very text the coders coded.
 */
import type { Coding, PlainTextSelection, TextSource } from '../../models/types'
import {
  byTime, comparableText, segmentForSelection, surveyCells, touches,
  type CoderProject, type MatchedCode, type MatchedDoc, type Segment
} from '../../components/Analysis/intercoder/intercoder-model'
import { lineStartOffsets, timeRangeOfSpan } from '../../components/DocumentViewer/video-time-utils'
import type { Divergence, PassagePlace } from './divergences'

export type Choice =
  /** As one coder left it, with their limits. */
  | { kind: 'coder'; coder: number }
  | { kind: 'union' }
  | { kind: 'intersection' }
  /** Limits set word by word. */
  | { kind: 'adjusted'; start: number; end: number }
  | { kind: 'remove' }

export interface Span { start: number; end: number }

/** A passage to be left coded: where a selection is. */
export type Final = Pick<PlainTextSelection, 'startPosition' | 'endPosition' | 'surveyCell' | 'pdfRegion' | 'timeRange' | 'manuallyAnchored'>

// ── Limits ────────────────────────────────────────────────────────────

export function unionSpans(spans: readonly Span[]): Span[] {
  const out: Span[] = []
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else out.push({ start: s.start, end: s.end })
  }
  return out
}

/** What every one of the lists covers. */
export function intersectionSpans(lists: readonly (readonly Span[])[]): Span[] {
  let out = unionSpans(lists[0] ?? [])
  for (const list of lists.slice(1)) {
    const other = unionSpans(list)
    out = out.flatMap((a) => other.flatMap((b) => {
      const start = Math.max(a.start, b.start)
      const end = Math.min(a.end, b.end)
      return end > start ? [{ start, end }] : []
    }))
  }
  return out
}

/** The coders who coded the passage. */
export function codersOf(d: Divergence): number[] {
  return d.byCoder.flatMap((list, i) => (list?.length ? [i] : []))
}

const spansOf = (d: Divergence, coder: number): Span[] =>
  d.byCoder[coder]!.flatMap((x) => (x.seg.ch === 'region' ? [] : [{ start: x.seg.start, end: x.seg.end }]))

const shape = (s: PlainTextSelection): Final => ({
  startPosition: s.startPosition, endPosition: s.endPosition,
  ...(s.surveyCell ? { surveyCell: s.surveyCell } : {}),
  ...(s.pdfRegion ? { pdfRegion: s.pdfRegion } : {}),
  ...(s.timeRange ? { timeRange: s.timeRange } : {}),
  ...(s.manuallyAnchored ? { manuallyAnchored: true } : {})
})

/** Spans of text as passages: a coder's own where one has those limits. */
function textFinals(d: Divergence, spans: Span[]): Final[] {
  const all = d.byCoder.flatMap((list) => list ?? [])
  const cell = all[0]?.sel.surveyCell
  return spans.map((span) => {
    const same = all.find((x) => x.seg.ch === 'text' && x.seg.start === span.start && x.seg.end === span.end)
    return same ? shape(same.sel) : { startPosition: span.start, endPosition: span.end, ...(cell ? { surveyCell: cell } : {}) }
  })
}

/**
 * The passages a decision leaves coded, or null where it doesn't apply to
 * this divergence. Union, intersection and adjusted limits are for text:
 * times and regions are kept as one of the coders has them, or removed.
 */
export function finalsFor(d: Divergence, choice: Choice): Final[] | null {
  switch (choice.kind) {
    case 'remove': return []
    case 'coder': {
      const list = d.byCoder[choice.coder]
      return list?.length ? list.map((x) => shape(x.sel)) : null
    }
    case 'adjusted':
      return d.ch === 'text' && choice.end > choice.start ? textFinals(d, [{ start: choice.start, end: choice.end }]) : null
    default: {
      const coders = codersOf(d)
      if (d.ch !== 'text' || coders.length < 2) return null
      const lists = coders.map((i) => spansOf(d, i))
      const spans = choice.kind === 'union' ? unionSpans(lists.flat()) : intersectionSpans(lists)
      return spans.length ? textFinals(d, spans) : null
    }
  }
}

const WORD = /[\p{L}\p{M}\p{N}_]/u

/** The next place a word starts (for a passage's start) or ends (for its
 *  end), before or after `pos`. `points` are the text's code points. */
export function moveByWord(points: readonly string[], pos: number, edge: 'start' | 'end', step: -1 | 1): number {
  const at = (i: number): boolean => i >= 0 && i < points.length && WORD.test(points[i])
  const fits = (i: number): boolean => (edge === 'start' ? at(i) && !at(i - 1) : at(i - 1) && !at(i))
  for (let i = pos + step; i >= 0 && i <= points.length; i += step) {
    if (fits(i)) return i
  }
  return step < 0 ? 0 : points.length
}

// ── Where it can be written ───────────────────────────────────────────

export type Blocker = 'noDocument' | 'textDiffers'

export interface Target {
  /** The open project's document, when it can be written to. */
  sourceGuid: string | null
  blocker: Blocker | null
  /** The open project's code; null when it doesn't have it. */
  codeGuid: string | null
}

/** Finds documents and codes of the comparison in the open project: by guid,
 *  then by name (documents, with their type) or by path (codes), as they were
 *  matched among the coders. `open` is the open project as a coder, and
 *  `openCodes` the matching of its codes alone. */
export function targetFinder(open: CoderProject, openCodes: readonly MatchedCode[], coders: readonly CoderProject[]): (d: Pick<Divergence, 'doc' | 'code'>) => Target {
  const byGuid = new Map(open.sources.map((s) => [s.guid, s]))
  const codeByGuid = new Set(openCodes.map((c) => c.key))
  const codeByPath = new Map(openCodes.map((c) => [c.path, c.key]))
  const docs = new Map<MatchedDoc, Omit<Target, 'codeGuid'>>()
  const sourcesOf = coders.map((p) => new Map(p.sources.map((s) => [s.guid, s])))

  const findDoc = (doc: MatchedDoc): Omit<Target, 'codeGuid'> => {
    const members = Object.values(doc.members)
    const own = doc.members[open.id] ?? members.find((g) => byGuid.has(g))
    const candidates = own ? [byGuid.get(own)!] : open.sources.filter((s) => s.name === doc.name && (s.sourceType ?? 'text') === (doc.sourceType ?? 'text'))
    if (candidates.length === 0 || !candidates[0]) return { sourceGuid: null, blocker: 'noDocument' }
    const theirs = coders.flatMap((p, i) => {
      const s = sourcesOf[i].get(doc.members[p.id])
      return s ? [comparableText(p, s)] : []
    })
    const same = !doc.textDiffers && candidates.find((s) => {
      const mine = comparableText(open, s)
      return theirs.every((t) => t === mine)
    })
    return same ? { sourceGuid: same.guid, blocker: null } : { sourceGuid: null, blocker: 'textDiffers' }
  }

  return (d) => {
    let doc = docs.get(d.doc)
    if (!doc) docs.set(d.doc, (doc = findDoc(d.doc)))
    const known = d.code.members[open.id] ?? Object.values(d.code.members).find((g) => codeByGuid.has(g))
    return { ...doc, codeGuid: known ?? codeByPath.get(d.code.path) ?? null }
  }
}

// ── The open document ─────────────────────────────────────────────────

/** Two passages with the same key are at the same place. */
export function placeKey(s: Final): string {
  const cell = s.surveyCell ? `${s.surveyCell.respondentId}\u0000${s.surveyCell.questionId}` : ''
  const r = s.pdfRegion ? `${s.pdfRegion.page},${s.pdfRegion.x},${s.pdfRegion.y},${s.pdfRegion.width},${s.pdfRegion.height}` : ''
  const time = s.timeRange ? `${Math.round(s.timeRange.startTime * 1000)}-${Math.round(s.timeRange.endTime * 1000)}` : ''
  return `${cell}|${s.startPosition}:${s.endPosition}|${r}|${time}`
}

/** A place as a segment, for telling what overlaps it. */
function areaOf(place: PassagePlace): Segment {
  return place.ch === 'region'
    ? { ch: 'region', line: place.line, x: place.box!.x, y: place.box!.y, w: place.box!.w, h: place.box!.h }
    : { ch: place.ch, line: place.line, start: place.start, end: place.end }
}

/** A document's passages of some codes, ready to be asked which of them
 *  overlap a place. */
export function passageIndex(source: TextSource, content: string, codeGuids: ReadonlySet<string>): (codeGuid: string, place: PassagePlace) => number[] {
  const byCode = new Map<string, { at: number; seg: Segment }[]>()
  source.selections.forEach((sel, at) => {
    const mine = sel.codings.filter((c) => codeGuids.has(c.codeGuid))
    if (mine.length === 0) return
    const seg = segmentForSelection(source, content, sel)
    if (!seg) return
    for (const code of new Set(mine.map((c) => c.codeGuid))) {
      let list = byCode.get(code)
      if (!list) byCode.set(code, (list = []))
      list.push({ at, seg })
    }
  })
  return (codeGuid, place) => {
    const area = areaOf(place)
    return (byCode.get(codeGuid) ?? []).flatMap(({ at, seg }) => (touches(place.ch === 'time' ? byTime(seg) : seg, area) ? [at] : []))
  }
}

export interface SourceOp {
  codeGuid: string
  place: PassagePlace
  finals: Final[]
}

/**
 * The document with each decided passage as decided: codings of the code that
 * overlap the passage and aren't among the final ones go, the final ones that
 * aren't there come. A coding that already is as decided is left as it was,
 * and other codes of the same passages are never touched. All removals come
 * before all additions, so one decision never undoes another's.
 */
export function rewriteSelections(
  source: TextSource, content: string, ops: readonly SourceOp[], make: { guid: () => string; user: string | undefined; now: string }
): { selections: PlainTextSelection[]; changes: { added: number; removed: number }[] } {
  const changes = ops.map(() => ({ added: 0, removed: 0 }))
  const find = passageIndex(source, content, new Set(ops.map((o) => o.codeGuid)))
  const work = [...source.selections]
  const byPlace = new Map<string, number>()
  work.forEach((s, i) => { const k = placeKey(s); if (!byPlace.has(k) || s.codings.length > 0) byPlace.set(k, i) })
  const wanted = new Set(ops.flatMap((o) => o.finals.map((f) => `${o.codeGuid}\u0001${placeKey(f)}`)))
  const has = (i: number, code: string): boolean => work[i].codings.some((c) => c.codeGuid === code)
  const emptied = new Set<number>()

  ops.forEach((op, k) => {
    for (const i of find(op.codeGuid, op.place)) {
      if (wanted.has(`${op.codeGuid}\u0001${placeKey(work[i])}`) || !has(i, op.codeGuid)) continue
      work[i] = { ...work[i], codings: work[i].codings.filter((c) => c.codeGuid !== op.codeGuid) }
      if (work[i].codings.length === 0) emptied.add(i)
      changes[k].removed++
    }
  })

  let cellTexts: Record<string, string> | undefined
  let points: string[] | undefined
  const lineTimes = (source.formatData as { lineTimes?: Record<string, number> } | undefined)?.lineTimes
  const offsets = source.sourceType === 'video' && lineTimes && Object.keys(lineTimes).length > 0 ? lineStartOffsets(content) : undefined
  const nameOf = (f: Final): string => {
    const cell = f.surveyCell && `cell:${f.surveyCell.respondentId}:${f.surveyCell.questionId}`
    const text = cell ? Array.from((cellTexts ??= surveyCells(source))[cell] ?? '') : (points ??= Array.from(content))
    return text.slice(f.startPosition, Math.min(f.endPosition, f.startPosition + 60)).join('')
  }

  ops.forEach((op, k) => {
    for (const final of op.finals) {
      const key = placeKey(final)
      const at = byPlace.get(key)
      if (at !== undefined && has(at, op.codeGuid)) continue
      const coding: Coding = { guid: make.guid(), codeGuid: op.codeGuid, creatingUser: make.user, creationDateTime: make.now }
      changes[k].added++
      if (at !== undefined) {
        work[at] = { ...work[at], codings: [...work[at].codings, coding] }
        continue
      }
      // A transcript passage made from new limits gets the time of its lines.
      const timeRange = final.timeRange ?? (offsets && !final.surveyCell && !final.pdfRegion ? timeRangeOfSpan(offsets, final.startPosition, final.endPosition, lineTimes!) : undefined)
      byPlace.set(key, work.push({
        guid: make.guid(), name: nameOf(final), ...final, ...(timeRange ? { timeRange } : {}),
        creatingUser: make.user, creationDateTime: make.now, codings: [coding]
      }) - 1)
    }
  })

  if (changes.every((c) => c.added === 0 && c.removed === 0)) return { selections: source.selections, changes }
  return { selections: work.filter((s, i) => !emptied.has(i) || s.codings.length > 0), changes }
}
