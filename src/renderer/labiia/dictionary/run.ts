/**
 * Runs a dictionary over what was read. Each place where a term is counts
 * once for its category and term; the person's review is apart, and only
 * takes places out of the counts.
 */
import { codePoints } from '../text-match/positions'
import { within, type CellRef, type Stretch } from '../cases/reach'
import { stripFormatting } from '../../utils/strip-formatting'
import type { SourceType } from '../../models/types'
import type { Dictionary, DictionaryOptions, CompiledCategory } from './model'
import { compileDictionary } from './model'
import type { Reading, UnitRead } from './reading'
import { Finder, wordsOf } from './words'

export interface Occurrence {
  /** What a decision is kept by: the category and the place, with its text.
   *  The same place found by another term of the category has the same key. */
  key: string
  /** In the result's lists. */
  category: number
  term: number
  units: number[]
  /** In the reading's texts. */
  text: number
  sourceGuid: string
  cell?: CellRef
  /** Code points, in the document or in the answer. */
  start: number
  end: number
  match: string
}

export interface DictionaryResult {
  signature: string
  units: (UnitRead & { words: number })[]
  categories: CompiledCategory[]
  occurrences: Occurrence[]
  reading: Reading
}

export type Decision = 'accepted' | 'excluded'
export type Decisions = Record<string, Decision>

// ── What the result depends on ────────────────────────────────────────

/** A short number that says whether a text is still the same. */
function hash(text: string, seed = 0): string {
  let a = 0xdeadbeef ^ seed
  let b = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** The hashes of long texts, which stay while everything around them changes. */
const hashes = new Map<string, { text: string; hash: string }>()
function textHash(guid: string, text: string): string {
  if (text.length < 5000) return hash(text)
  let known = hashes.get(guid)
  if (known?.text !== text) hashes.set(guid, (known = { text, hash: hash(text) }))
  return known.hash
}

const readings = new WeakMap<Reading, string>()
function readingHash(reading: Reading): string {
  let known = readings.get(reading)
  if (known === undefined) {
    const spans = (list: Stretch[] | null): string => list?.map((s) => `${s.start}-${s.end}`).join(',') ?? '*'
    const parts = reading.texts.map((t) =>
      [t.sourceGuid, t.cell?.respondentId, t.cell?.questionId, textHash(t.sourceGuid, t.text), spans(t.counts), t.units.map((u) => `${u.unit}:${spans(u.stretches)}`).join('/')].join('|'))
    readings.set(reading, (known = hash(JSON.stringify([parts, reading.units.map((u) => [u.id, u.label])]))))
  }
  return known
}

/** The same for the same texts, dictionary and options; anything that could change a count changes it. */
export function signatureOf(reading: Reading, dictionary: Dictionary, options: DictionaryOptions): string {
  const terms = dictionary.categories.map((c) => [c.id, c.name, c.terms])
  return hash(JSON.stringify([readingHash(reading), terms, options.ignoreAccents, options.longestOnly]))
}

// ── Finding ───────────────────────────────────────────────────────────

interface Hit { category: number; term: number; first: number; last: number; end: number }

/** Of hits that overlap, the one with more words, then the earlier. Those in
 *  exactly the same words stay together: none is more right than the other. */
function longest(hits: Hit[]): Hit[] {
  if (hits.length < 2) return hits
  const taken = new Map<number, string>()
  return [...hits].sort((a, b) => (b.last - b.first) - (a.last - a.first) || a.first - b.first).filter((h) => {
    const span = `${h.first}-${h.last}`
    for (let i = h.first; i <= h.last; i++) if ((taken.get(i) ?? span) !== span) return false
    for (let i = h.first; i <= h.last; i++) taken.set(i, span)
    return true
  })
}

function inside(list: Stretch[] | null, start: number, end: number): boolean {
  if (!list) return true
  const [only] = within(list, start, end)
  return !!only && only.start === start && only.end === end
}

/** A text at a time: whoever runs it may stop in between. Yields how many were read. */
function* find(reading: Reading, dictionary: Dictionary, options: DictionaryOptions): Generator<number, DictionaryResult> {
  const compiled = compileDictionary(dictionary, options.ignoreAccents)
  const finder = new Finder(compiled.patterns.map((p) => p.pattern))
  const counted = reading.units.map(() => 0)
  const occurrences: Occurrence[] = []

  for (let t = 0; t < reading.texts.length; t++) {
    const read = reading.texts[t]
    const formatted = read.sourceType === 'markdown' || read.sourceType === 'note'
    const words = wordsOf(read.text, { ignoreAccents: options.ignoreAccents, formatted })
    const points = codePoints(read.text)
    const partly = read.counts !== null || read.units.some((u) => u.stretches !== null)
    if (!partly) for (const u of read.units) counted[u.unit] += words.length
    else {
      for (const w of words) {
        const start = points.toCp(w.start)
        const end = points.toCp(w.end)
        if (inside(read.counts, start, end)) for (const u of read.units) if (inside(u.stretches, start, end)) counted[u.unit]++
      }
    }

    // The variants of one term are one thing: in the same place it counts once.
    const byTerm = new Map<string, Hit[]>()
    finder.find(words, (p, first, last, end) => {
      const { category, term } = compiled.patterns[p]
      const id = `${category}:${term}`
      let list = byTerm.get(id)
      if (!list) byTerm.set(id, (list = []))
      if (!list.some((h) => h.first === first && h.last === last)) list.push({ category, term, first, last, end })
    })
    let hits = [...byTerm.values()].flatMap(longest)
    if (options.longestOnly) hits = longest(hits)
    hits.sort((a, b) => a.first - b.first || a.last - b.last || a.category - b.category || a.term - b.term)

    for (const h of hits) {
      const start = points.toCp(words[h.first].start)
      const end = points.toCp(h.end)
      if (!inside(read.counts, start, end)) continue
      const units = read.units.filter((u) => inside(u.stretches, start, end)).map((u) => u.unit)
      if (units.length === 0) continue
      const match = read.text.slice(words[h.first].start, h.end)
      const cell = read.cell ? `${read.cell.respondentId}|${read.cell.questionId}` : ''
      occurrences.push({
        key: `${compiled.categories[h.category].id}|${read.sourceGuid}|${cell}|${start}-${end}|${hash(match.toLowerCase())}`,
        category: h.category, term: h.term, units, text: t, sourceGuid: read.sourceGuid, ...(read.cell ? { cell: read.cell } : {}), start, end, match
      })
    }
    yield t + 1
  }
  return {
    signature: signatureOf(reading, dictionary, options),
    units: reading.units.map((u, i) => ({ ...u, words: counted[i] })),
    categories: compiled.categories,
    occurrences,
    reading
  }
}

export function runDictionary(reading: Reading, dictionary: Dictionary, options: DictionaryOptions): DictionaryResult {
  const steps = find(reading, dictionary, options)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** The same, letting the window breathe. Null when given up. */
export async function runDictionaryInSteps(
  reading: Reading, dictionary: Dictionary, options: DictionaryOptions,
  watch: { cancelled: () => boolean; onProgress: (done: number, total: number) => void }
): Promise<DictionaryResult | null> {
  const steps = find(reading, dictionary, options)
  let last = performance.now()
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (performance.now() - last < 40) continue
    watch.onProgress(step.value, reading.texts.length)
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (watch.cancelled()) return null
    last = performance.now()
  }
}

// ── Tables ────────────────────────────────────────────────────────────

export interface Count {
  /** Everything found. */
  found: number
  /** Found, less what the review excluded. */
  kept: number
}

export interface MatrixRow {
  id: string
  label: string
  words: number
  total: Count
  /** By category, in the result's order; `terms` is how many different ones are kept. */
  cells: (Count & { terms: number })[]
}

export function matrixRows(result: DictionaryResult, decisions: Decisions): MatrixRow[] {
  const rows = result.units.map((u): MatrixRow => ({
    ...u, total: { found: 0, kept: 0 }, cells: result.categories.map(() => ({ found: 0, kept: 0, terms: 0 }))
  }))
  const seen = new Set<string>()
  for (const o of result.occurrences) {
    const kept = decisions[o.key] === 'excluded' ? 0 : 1
    for (const unit of o.units) {
      const row = rows[unit]
      const cell = row.cells[o.category]
      row.total.found++
      row.total.kept += kept
      cell.found++
      cell.kept += kept
      const term = `${unit}:${o.category}:${o.term}`
      if (kept && !seen.has(term)) {
        seen.add(term)
        cell.terms++
      }
    }
  }
  return rows
}

export interface TermRow extends Count {
  id: string
  category: string
  term: string
  /** In how many rows of the table it is, by what is kept. */
  units: number
  /** How it is written where it was found, the most common first. */
  forms: string[]
}

/** Every term of the dictionary, with zeros for those not found. `shown` says
 *  whether a place may be shown: the forms in hidden ones are not listed. */
export function termRows(result: DictionaryResult, decisions: Decisions, shown: (o: Occurrence) => boolean = () => true): TermRow[] {
  const rows = result.categories.map((c, ci) => c.terms.map((term, ti) => ({
    row: { id: `${ci}:${ti}`, category: c.name, term: term.label, found: 0, kept: 0, units: 0, forms: [] } as TermRow,
    units: new Set<number>(), forms: new Map<string, number>()
  })))
  for (const o of result.occurrences) {
    const at = rows[o.category][o.term]
    at.row.found++
    const read = result.reading.texts[o.text]
    if (shown(o)) {
      const form = stripFormatting(o.match, read.sourceType as SourceType).replace(/\s+/g, ' ').toLowerCase()
      at.forms.set(form, (at.forms.get(form) ?? 0) + 1)
    }
    if (decisions[o.key] === 'excluded') continue
    at.row.kept++
    for (const u of o.units) at.units.add(u)
  }
  return rows.flat().map(({ row, units, forms }) => ({
    ...row, units: units.size, forms: [...forms].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([form]) => form)
  }))
}
