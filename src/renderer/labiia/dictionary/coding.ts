/**
 * Turns what a dictionary found into codings: for each category, a code, and
 * around each place the expression itself, its sentence or its paragraph.
 *
 * Two places in the same paragraph make one passage, and a passage that
 * already has the code is not coded again. Everything is one change, so one
 * Undo takes it back.
 */
import type { AnalysisInitData, Code, QueryResult, TextSource } from '../../models/types'
import { t } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { codeColourPresetsFor, nextCodeColour } from '../../utils/code-colours'
import { sentenceSpans } from '../../utils/sentences'
import { within, type CellRef, type Stretch } from '../cases/reach'
import { beforeBulkChange } from '../snapshots/auto'
import { editRefused } from '../state/edit'
import { analyticCodes } from '../system-codes'
import { codeBatches } from '../text-match/code-results'
import { codePoints } from '../text-match/positions'
import { paragraphSpans } from '../units/context'
import { nameKey } from './model'
import type { Decisions, DictionaryResult, Occurrence } from './run'

export type Extent = 'expression' | 'sentence' | 'paragraph'

/** The code a category goes to: one there is, a new one, or none. */
export type Target = { kind: 'code'; guid: string } | { kind: 'new'; name: string } | { kind: 'none' }

export interface Passage {
  sourceGuid: string
  sourceName: string
  cell?: CellRef
  start: number
  end: number
  text: string
  /** It already has the code. */
  coded?: boolean
}

export interface CategoryPlan {
  /** In the result's list. */
  category: number
  target: Target
  passages: Passage[]
}

/** The sentences or paragraphs of a text, as code points. */
function spansOf(text: string, type: string, extent: 'sentence' | 'paragraph', layer: [number, number][] | undefined): Stretch[] {
  const paragraphs = layer?.map(([start, end]) => ({ start, end })) ?? paragraphSpans(text)
  if (extent === 'paragraph') return paragraphs
  if (type !== 'pdf') return sentenceSpans(text)
  // A PDF's text breaks at the end of each line of the page, in the middle of
  // sentences: they are looked for in the paragraph as one line.
  if (!layer) return sentenceSpans(text.replace(/\n(?!\s*\n)/g, ' '))
  const points = codePoints(text)
  return paragraphs.flatMap((p) =>
    sentenceSpans(points.slice(p.start, p.end).replace(/\n/g, ' ')).map((s) => ({ start: p.start + s.start, end: p.start + s.end })))
}

/** From the first unit the place touches to the last. */
function around(spans: Stretch[], start: number, end: number): Stretch {
  let lo = 0
  let hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (spans[mid].end <= start) lo = mid + 1
    else hi = mid
  }
  const first = spans[lo]
  if (!first || first.start >= end) return { start, end }
  let last = lo
  while (last + 1 < spans.length && spans[last + 1].start < end) last++
  return { start: Math.min(start, first.start), end: Math.max(end, spans[last].end) }
}

/** The part of `span` that is read around the place: a paragraph where two
 *  people speak is not all of the one whose speech was asked for. */
function readPart(lists: (Stretch[] | null)[], span: Stretch, o: Occurrence): Stretch {
  let out = span
  for (const list of lists) {
    if (!list) continue
    out = within(list, out.start, out.end).find((s) => s.start <= o.start && s.end >= o.end) ?? { start: o.start, end: o.end }
  }
  return out
}

export function chosenOccurrences(result: DictionaryResult, decisions: Decisions, pendingToo: boolean): Occurrence[] {
  return result.occurrences.filter((o) => {
    const decision = decisions[o.key]
    return decision === 'accepted' || (pendingToo && decision !== 'excluded')
  })
}

const placeKey = (p: { cell?: CellRef; start: number; end: number }): string =>
  `${p.cell ? `${p.cell.respondentId}\n${p.cell.questionId}\n` : ''}${p.start}:${p.end}`

/** `paragraphs` are those of Word, RTF and ODT documents (ai/document-paragraphs.ts). */
export function planCoding(
  result: DictionaryResult, chosen: readonly Occurrence[], targets: ReadonlyMap<string, Target>, extent: Extent,
  paragraphs: AnalysisInitData['paragraphs'], sources: readonly TextSource[]
): CategoryPlan[] {
  const spans = new Map<number, Stretch[]>()
  const plans = result.categories.map((c, category): CategoryPlan => ({ category, target: targets.get(c.id) ?? { kind: 'none' }, passages: [] }))
  const seen = plans.map(() => new Set<string>())
  for (const o of chosen) {
    const plan = plans[o.category]
    if (plan.target.kind === 'none') continue
    const read = result.reading.texts[o.text]
    let place: Stretch = o
    if (extent !== 'expression') {
      let list = spans.get(o.text)
      if (!list) spans.set(o.text, (list = spansOf(read.text, read.sourceType, extent, read.cell ? undefined : paragraphs?.[o.sourceGuid])))
      place = readPart([read.counts, read.units.find((u) => u.unit === o.units[0])!.stretches], around(list, o.start, o.end), o)
    }
    const key = `${o.sourceGuid}\n${placeKey({ cell: o.cell, start: place.start, end: place.end })}`
    if (seen[o.category].has(key)) continue
    seen[o.category].add(key)
    plan.passages.push({
      sourceGuid: o.sourceGuid, sourceName: read.sourceName, cell: o.cell, start: place.start, end: place.end,
      text: codePoints(read.text).slice(place.start, place.end)
    })
  }

  const coded = new Map(sources.map((s) => [s.guid, s]))
  const places = new Map<string, Map<string, Set<string>>>()
  const codesAt = (guid: string): Map<string, Set<string>> => {
    let at = places.get(guid)
    if (!at) {
      places.set(guid, (at = new Map()))
      for (const s of coded.get(guid)?.selections ?? []) {
        if (s.pdfRegion) continue
        const key = placeKey({ cell: s.surveyCell, start: s.startPosition, end: s.endPosition })
        at.set(key, new Set([...at.get(key) ?? [], ...s.codings.map((c) => c.codeGuid)]))
      }
    }
    return at
  }
  for (const plan of plans) {
    const { target } = plan
    if (target.kind === 'code') for (const p of plan.passages) p.coded = !!codesAt(p.sourceGuid).get(placeKey(p))?.has(target.guid)
  }
  return plans
}

/** How many times a passage will get a code: two categories may go to the same one. */
export function newCodings(plans: readonly CategoryPlan[]): number {
  const all = new Set<string>()
  for (const { target, passages } of plans) {
    if (target.kind === 'none') continue
    const code = target.kind === 'code' ? target.guid : `new\n${nameKey(target.name)}`
    for (const p of passages) if (!p.coded) all.add(`${code}\n${p.sourceGuid}\n${placeKey(p)}`)
  }
  return all.size
}

/** The code with a category's name, or a new one of that name. */
export function suggestedTarget(name: string, codes: Code[]): Target {
  const same = analyticCodes(codes).find((c) => c.isCodable !== false && nameKey(c.name) === nameKey(name))
  return same ? { kind: 'code', guid: same.guid } : { kind: 'new', name: name.trim() }
}

/** How many times a passage got a code, and how many codes were used. */
export async function applyCoding(plans: readonly CategoryPlan[]): Promise<{ passages: number; codes: number }> {
  const wanted = plans.filter((p) => p.target.kind !== 'none' && p.passages.some((x) => !x.coded))
  if (!wanted.length || editRefused()) return { passages: 0, codes: 0 }
  await beforeBulkChange(t('labiia.snapshots.reason.codeAll'))
  if (editRefused()) return { passages: 0, codes: 0 }
  // The new codes and the codings follow one another at once: one step to undo.
  const presets = codeColourPresetsFor(usePreferencesStore.getState())
  const created = new Map<string, string>()
  const batches = wanted.map(({ target, passages }) => {
    let codeGuid = target.kind === 'code' ? target.guid : ''
    if (target.kind === 'new') {
      const store = useCodeStore.getState()
      const all = store.flatCodes()
      codeGuid = created.get(nameKey(target.name)) ?? store.addCode(target.name, nextCodeColour(presets, all[all.length - 1]?.color))
      created.set(nameKey(target.name), codeGuid)
    }
    return {
      codeGuid,
      results: passages.map((p): QueryResult => ({
        sourceGuid: p.sourceGuid, sourceName: p.sourceName, selectionGuid: '', startPosition: p.start, endPosition: p.end,
        matchedText: p.text, contextBefore: '', contextAfter: '', matchedCodes: [], ...(p.cell ? { surveyCell: p.cell } : {})
      }))
    }
  })
  const passages = codeBatches(batches, 'dictionary')
  return { passages, codes: new Set(batches.map((b) => b.codeGuid)).size }
}
