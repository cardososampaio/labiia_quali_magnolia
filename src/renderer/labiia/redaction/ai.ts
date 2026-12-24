/**
 * What an AI service or an AI app may receive of the project. Everything sent
 * to them is taken from here, so that nothing marked as sensitive and no term
 * of the list leaves in any field.
 *
 * - A text of a document (or of an answer) keeps every position: one block
 *   per hidden character, lines as they were. A quote of what was sent falls
 *   at the same place of the original.
 * - A document with a sensitive mark that has no text to replace (an area of
 *   a page or picture, a stretch of a recording) is not sent at all: what is
 *   under the mark can't be told from the rest of its text.
 * - A free text (a name, a description, the question, an attachment) has the
 *   terms replaced, and also the copies of sensitive passages quoted in it.
 *
 * The researcher's own screen and the project file keep the whole text.
 */
import type { AnalysisInitData, PlainTextSelection } from '../../models/types'
import { codePoints } from '../text-match/positions'
import { Masker, type MaskPlace } from './mask'

const BLOCK = '█'

/** Letters and digits of a sensitive passage from which a copy of it is
 *  hidden in free texts. A shorter one is often a common word, which masking
 *  in every name and description would give away more than it hides. */
export const COPY_MIN = 12

/** Spacing, accents and Markdown's marks: a quote in a memo may carry bold or
 *  quote marks the passage doesn't have. */
const SKIPPED = /^[\s\p{M}*_~`>#\\]$/u

/** A text as copies are compared: no case, accents, spacing or Markdown marks,
 *  with the code point each character left comes from. */
function folded(text: string): { chars: string; from: number[] } {
  const from: number[] = []
  let chars = ''
  let i = 0
  for (const c of text) {
    if (!SKIPPED.test(c)) {
      // One UTF-16 unit for one unit, so that `from` keeps step with `chars`.
      const plain = c.normalize('NFD')[0]!.toLowerCase()
      chars += plain.length === c.length ? plain : c
      for (let k = 0; k < c.length; k++) from.push(i)
    }
    i++
  }
  return { chars, from }
}

/** Finds where free texts quote any of the passages: [from, to) in code points.
 *  Indexed by how each passage starts, so thousands cost no more than one. */
export function copyFinder(passages: Iterable<string>): (text: string) => [number, number][] {
  const starts = new Map<string, Set<string>>()
  for (const passage of passages) {
    const { chars } = folded(passage)
    if (chars.length < COPY_MIN) continue
    const key = chars.slice(0, COPY_MIN)
    let list = starts.get(key)
    if (!list) starts.set(key, (list = new Set()))
    list.add(chars)
  }
  return (text) => {
    if (starts.size === 0 || text.length < COPY_MIN) return []
    const { chars, from } = folded(text)
    const out: [number, number][] = []
    for (let i = 0; i + COPY_MIN <= chars.length; i++) {
      for (const passage of starts.get(chars.slice(i, i + COPY_MIN)) ?? []) {
        if (chars.startsWith(passage, i)) out.push([from[i]!, from[i + passage.length - 1]! + 1])
      }
    }
    return out
  }
}

/** Whether a text is nothing but what was hidden: there is nothing to send. */
export function onlyHidden(text: string): boolean {
  return text.includes(BLOCK) && !/[\p{L}\p{N}]/u.test(text)
}

/** Whether a document can't be sent: a sensitive mark on a page, an image or a
 *  recording, which has no text that could be replaced. */
export function excludedFromAi(masker: Masker, sourceGuid: string): boolean {
  return masker.hiddenSelections(sourceGuid).some((s) => !(s.endPosition > s.startPosition))
}

export type TextOf = (sourceGuid: string, cell?: MaskPlace['cell']) => string

export interface AiMask {
  /** False when the project hides nothing: every text comes back the same. */
  readonly active: boolean
  text(place: MaskPlace, text: string, start?: number): string
  free(text: string): string
  excluded(sourceGuid: string): boolean
}

/** The mask for what goes to an AI. `textOf` gives the original texts, to
 *  know the sensitive passages that free texts may quote. */
export function aiMask(masker: Masker, sourceGuids: readonly string[], textOf: TextOf): AiMask {
  let finder: ((text: string) => [number, number][]) | null = null
  const copies = (): ((text: string) => [number, number][]) => {
    if (finder) return finder
    const found = new Set<string>()
    for (const guid of sourceGuids) {
      // An answer's text is prepared once for all its passages.
      const texts = new Map<string, ReturnType<typeof codePoints>>()
      for (const s of masker.hiddenSelections(guid)) {
        if (!(s.endPosition > s.startPosition)) continue
        const key = s.surveyCell ? `${s.surveyCell.respondentId}\n${s.surveyCell.questionId}` : ''
        let at = texts.get(key)
        if (!at) texts.set(key, (at = codePoints(textOf(guid, s.surveyCell))))
        found.add(at.slice(s.startPosition, s.endPosition))
      }
    }
    return (finder = copyFinder(found))
  }
  // The terms and the copies are both looked for in the text as written, so
  // that hiding one does not keep the other from being found.
  const free = (text: string): string => {
    if (!masker.active || !text) return text
    const masked = masker.free(text, 'ai')
    const quoted = copies()(text)
    return quoted.length ? blockStretches(masked, quoted) : masked
  }
  return {
    active: masker.active,
    text: (place, text, start = 0) => masker.text(place, text, start, 'ai'),
    free,
    excluded: (guid) => excludedFromAi(masker, guid)
  }
}

/** The analyses' texts: a document's, or an answer's. */
export function textsOf(data: AnalysisInitData): TextOf {
  const cells = new Map<string, string>()
  for (const [guid, list] of Object.entries(data.surveyCodableCells ?? {})) {
    for (const c of list) cells.set(`${guid}\n${c.respondentId}\n${c.questionId}`, c.text)
  }
  return (guid, cell) => (cell ? cells.get(`${guid}\n${cell.respondentId}\n${cell.questionId}`) : data.sourceContents[guid]) ?? ''
}

export interface MaskedData {
  /** The project's data as it may be sent; the very same when nothing is hidden. */
  data: AnalysisInitData
  /** The documents left out whole, by guid. */
  excluded: string[]
}

const done = new WeakMap<Masker, WeakMap<AnalysisInitData, MaskedData>>()

/** A copy of the analyses' data with what is hidden taken out, keeping every
 *  position of the documents' texts. */
export function maskAnalysisData(data: AnalysisInitData, masker: Masker): MaskedData {
  if (!masker.active) return { data, excluded: [] }
  let byData = done.get(masker)
  if (!byData) done.set(masker, (byData = new WeakMap()))
  const known = byData.get(data)
  if (known) return known

  const mask = aiMask(masker, data.sources.map((s) => s.guid), textsOf(data))

  const excluded = data.sources.filter((s) => mask.excluded(s.guid)).map((s) => s.guid)
  const out = new Set(excluded)
  const surveys = new Set(data.sources.filter((s) => s.sourceType === 'survey').map((s) => s.guid))
  const free = (text: string): string => mask.free(text)
  const named = <T extends { name: string }>(list: T[]): T[] => list.map((x) => ({ ...x, name: free(x.name) }))

  const sourceContents: Record<string, string> = {}
  for (const [guid, text] of Object.entries(data.sourceContents)) {
    // A survey's raw table is never what is sent: its answers are.
    sourceContents[guid] = out.has(guid) || surveys.has(guid) ? '' : mask.text({ sourceGuid: guid }, text)
  }
  const surveyCodableCells: NonNullable<AnalysisInitData['surveyCodableCells']> = {}
  for (const [guid, list] of Object.entries(data.surveyCodableCells ?? {})) {
    surveyCodableCells[guid] = out.has(guid)
      ? []
      : list.map((c) => ({ ...c, text: mask.text({ sourceGuid: guid, cell: c }, c.text) }))
  }
  const sourceSelections: Record<string, PlainTextSelection[]> = {}
  for (const [guid, list] of Object.entries(data.sourceSelections ?? {})) {
    // A passage's name is the beginning of its text.
    sourceSelections[guid] = out.has(guid) ? [] : list.map((s) => ({ ...s, name: '' }))
  }
  const surveyEntityLabels: NonNullable<AnalysisInitData['surveyEntityLabels']> = {}
  for (const [guid, labels] of Object.entries(data.surveyEntityLabels ?? {})) {
    const all = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([id, text]) => [id, free(text)]))
    surveyEntityLabels[guid] = { respondents: all(labels.respondents), questions: all(labels.questions) }
  }

  const result: MaskedData = {
    excluded,
    data: {
      toolType: data.toolType,
      theme: data.theme,
      // A name that had to be masked gets the document's number: two of them would read alike.
      sources: data.sources.map((s, i) => {
        const name = free(s.name)
        return { guid: s.guid, sourceType: s.sourceType, name: name === s.name ? name : `${name} (${i + 1})` }
      }),
      folders: named(data.folders),
      sourceFolder: data.sourceFolder,
      codes: data.codes.map((c) => ({ ...c, name: free(c.name), description: c.description === undefined ? undefined : free(c.description) })),
      tags: data.tags.map((t) => ({ ...t, name: free(t.name), value: t.value === undefined ? undefined : free(t.value) })),
      categories: data.categories.map((c) => ({ ...c, name: free(c.name), listOptions: c.listOptions?.map(free) })),
      sourceContents,
      sourceSelections,
      tagMembers: data.tagMembers,
      respondentTagMembers: data.respondentTagMembers,
      questionTagMembers: data.questionTagMembers,
      surveyCodableCells,
      surveyEntityLabels
    }
  }
  byData.set(data, result)
  return result
}

/** A short print of what is hidden now ('' when nothing is): a corpus written
 *  under another one may hold what has to stay out. It carries no text. */
export function maskFingerprint(masker: Masker, sources: readonly { guid: string }[], terms: readonly { text: string }[]): string {
  if (!masker.active) return ''
  const marks = sources.flatMap((s) =>
    masker.hiddenSelections(s.guid).map((m) => `${s.guid}|${m.surveyCell?.respondentId ?? ''}|${m.surveyCell?.questionId ?? ''}|${m.startPosition}|${m.endPosition}`))
  const parts = [...terms.map((t) => `t:${t.text}`), ...[...masker.sensitive].map((g) => `c:${g}`), ...marks].sort()
  let a = 0x811c9dc5
  let b = 0x1000193
  for (const ch of parts.join('\n')) {
    const n = ch.codePointAt(0)!
    a = Math.imul(a ^ n, 0x01000193) >>> 0
    b = Math.imul(b ^ n, 0x85ebca6b) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

// ── Places of hidden characters in a stretch of text ──────────────────

/** Where `masked` hides characters of `original` (both the same stretch): [from, to) in code points. */
export function hiddenStretches(original: string, masked: string): [number, number][] {
  if (original === masked) return []
  const before = Array.from(original)
  const after = Array.from(masked)
  const out: [number, number][] = []
  for (let i = 0; i < after.length; i++) {
    if (after[i] !== BLOCK || before[i] === BLOCK) continue
    const last = out[out.length - 1]
    if (last && last[1] === i) last[1] = i + 1
    else out.push([i, i + 1])
  }
  return out
}

/** `text` with the given stretches blocked, as `hiddenStretches` found them. */
export function blockStretches(text: string, stretches: readonly (readonly [number, number])[]): string {
  if (stretches.length === 0) return text
  const chars = Array.from(text)
  for (const [from, to] of stretches) {
    for (let i = Math.max(0, from); i < Math.min(chars.length, to); i++) if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = BLOCK
  }
  return chars.join('')
}
