/**
 * "Repetir codificação": where else in the project the words of a code's
 * passages appear, exactly and as whole words, outside what already has the
 * code. Nothing is coded here: the places are proposed.
 *
 * All the passages' words are looked for at once, in one reading of each
 * text (a tree of characters, followed from where a word can start), so the
 * time grows with the size of the project and not with passages × documents.
 * The work is done in slices, so the window keeps answering and the search
 * can be given up.
 *
 * Where several passages' words match at one place, the longest wins, and
 * the places found never overlap one another.
 */
import type { PlainTextSelection, SurveyFormatData, TextSource } from '../../models/types'
import { isWordEdge } from '../../utils/words'
import { buildCellText } from '../../utils/survey/cell-text'
import { foldCase, foldChar } from '../text-match/literal'
import { composed, prepareText, unaccented } from '../text-match/prepare'
import { codePoints } from '../text-match/positions'
import { hasCode, passagesOf } from '../split-code/passages'
import { cellKeyOf } from '../cases/reach'

export interface RepeatOptions {
  caseSensitive: boolean
  ignoreAccents: boolean
  /** Passages shorter than this are not looked for. */
  minWords: number
  minChars: number
}

export const DEFAULT_OPTIONS: RepeatOptions = { caseSensitive: false, ignoreAccents: false, minWords: 1, minChars: 4 }

/** Words looked for: those of one or more passages of the code. */
export interface Origin {
  text: string
  passages: number
}

/** A text that can be coded: a document, or one open answer of a survey. */
export interface TextSpace {
  source: TextSource
  surveyCell?: PlainTextSelection['surveyCell']
  text: string
}

export interface Repeat {
  id: string
  origin: number
  space: TextSpace
  /** UTF-16 positions in the space's text. */
  from: number
  to: number
  /** Code points, as selections count. */
  start: number
  end: number
}

export interface Repeats {
  origins: Origin[]
  repeats: Repeat[]
  /** Different passages' words left out for being too short. */
  tooShort: number
}

export interface SearchHooks {
  onProgress?: (done: number, total: number) => void
  cancelled?: () => boolean
}

/** What can be searched: documents and transcripts with text, and the open answers of surveys. */
export function textSpaces(sources: readonly TextSource[], contents: Record<string, string>): TextSpace[] {
  const out: TextSpace[] = []
  for (const source of sources) {
    if (source.sourceType === 'image') continue
    const survey = (source.formatData as SurveyFormatData | undefined)?.survey
    if (survey) {
      const open = survey.questions.filter((q) => q.type === 'open-ended')
      for (const respondent of survey.respondents) {
        for (const question of open) {
          const text = buildCellText(respondent.answers[question.id])
          if (text) out.push({ source, surveyCell: { respondentId: respondent.id, questionId: question.id }, text })
        }
      }
    } else {
      const text = contents[source.guid] ?? source.plainTextContent ?? ''
      if (text) out.push({ source, text })
    }
  }
  return out
}

/** Spaces and punctuation around a passage are not part of what it says. */
const EDGES = /^[\s\p{P}]+|[\s\p{P}]+$/gu
const WORDS = /[\p{L}\p{M}\p{N}]+(?:['\u2019-][\p{L}\p{M}\p{N}]+)*/gu

const transformOf = (o: RepeatOptions): ((s: string) => string) => (o.ignoreAccents ? unaccented : composed)

/** The form under which words are compared. */
function folded(text: string, options: RepeatOptions): string {
  const t = transformOf(options)(text)
  return options.caseSensitive ? t : Array.from(t, foldChar).join('')
}

const isSpace = (c: number): boolean => c === 32 || (c >= 9 && c <= 13) || (c >= 160 && /\s/.test(String.fromCharCode(c)))

/** The words to look for, as a tree of characters; node 0 is the root.
 *  Characters are numbered as they appear, which keeps the keys small (and
 *  the lookups fast); a character in none of the words leads nowhere. */
class Tree {
  private readonly next = new Map<number, number>()
  readonly ends = new Map<number, number>()
  private readonly letters = new Int32Array(65536)
  private count = 0
  private size = 1

  add(words: string, origin: number): void {
    let node = 0
    for (let i = 0; i < words.length; i++) {
      const c = words.charCodeAt(i)
      const letter = this.letters[c] || (this.letters[c] = ++this.count)
      const key = node * 65536 + letter
      let to = this.next.get(key)
      if (to === undefined) this.next.set(key, (to = this.size++))
      node = to
    }
    this.ends.set(node, origin)
  }

  /** Where `c` leads from a node, if anywhere. */
  step(node: number, c: number): number | undefined {
    const letter = this.letters[c]
    return letter ? this.next.get(node * 65536 + letter) : undefined
  }
}

const isPlainLetter = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57)

/** As isWordEdge, answered at once for the usual middle of a word. */
const edge = (text: string, i: number): boolean =>
  !(isPlainLetter(text.charCodeAt(i - 1)) && isPlainLetter(text.charCodeAt(i))) && isWordEdge(text, i)

interface Ranges { starts: number[]; reach: number[] }

/** Where the code already is, by document and answer. */
function applied(codeGuid: string, sources: readonly TextSource[]): Map<string, Ranges> {
  const spans = new Map<string, [number, number][]>()
  for (const source of sources) {
    for (const s of source.selections) {
      if (s.pdfRegion || s.endPosition <= s.startPosition || !hasCode(s, codeGuid)) continue
      const key = `${source.guid}\u0000${cellKeyOf(s.surveyCell)}`
      let list = spans.get(key)
      if (!list) spans.set(key, (list = []))
      list.push([s.startPosition, s.endPosition])
    }
  }
  return new Map([...spans].map(([key, list]) => {
    list.sort((a, b) => a[0] - b[0])
    let far = 0
    return [key, { starts: list.map((r) => r[0]), reach: list.map((r) => (far = Math.max(far, r[1]))) }]
  }))
}

/** Whether any range overlaps [start, end). */
function overlaps(ranges: Ranges | undefined, start: number, end: number): boolean {
  if (!ranges) return false
  let lo = 0
  let hi = ranges.starts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ranges.starts[mid] < end) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && ranges.reach[lo - 1] > start
}

const SLICE_MS = 12

/** Returns null when given up. */
export async function findRepeats(
  codeGuid: string,
  sources: readonly TextSource[],
  contents: Record<string, string>,
  options: RepeatOptions,
  hooks: SearchHooks = {}
): Promise<Repeats | null> {
  const channel = new MessageChannel()
  try {
    return await search(channel, codeGuid, sources, contents, options, hooks)
  } finally {
    channel.port1.close()
  }
}

async function search(
  channel: MessageChannel,
  codeGuid: string,
  sources: readonly TextSource[],
  contents: Record<string, string>,
  options: RepeatOptions,
  hooks: SearchHooks
): Promise<Repeats | null> {
  let since = performance.now()
  // A message to itself is the shortest pause in which the window can draw and
  // answer (a timer of zero waits several milliseconds).
  const pause = (): Promise<void> => new Promise((resolve) => {
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(0)
  })
  /** Lets the window answer; false when the search was given up meanwhile. */
  const breathe = async (done: number, total: number): Promise<boolean> => {
    if (performance.now() - since >= SLICE_MS) {
      hooks.onProgress?.(done, total)
      await pause()
      since = performance.now()
    }
    return !hooks.cancelled?.()
  }

  const origins: Origin[] = []
  const known = new Map<string, number>()
  const short = new Set<string>()
  const tree = new Tree()
  for (const passage of passagesOf(codeGuid, sources, contents)) {
    const text = passage.text.replace(EDGES, '').replace(/\s+/g, ' ')
    if (!text) continue
    const key = folded(text, options)
    const found = known.get(key)
    if (found !== undefined) {
      origins[found].passages++
      continue
    }
    if (Array.from(text).length < options.minChars || (text.match(WORDS)?.length ?? 0) < options.minWords) {
      short.add(key)
      continue
    }
    known.set(key, origins.length)
    tree.add(key, origins.length)
    origins.push({ text, passages: 1 })
    if (!(await breathe(0, 0))) return null
  }

  const repeats: Repeat[] = []
  if (origins.length === 0) return { origins, repeats, tooShort: short.size }

  const has = applied(codeGuid, sources)
  const spaces = textSpaces(sources, contents)
  const transform = transformOf(options)
  const { ends } = tree
  for (let at = 0; at < spaces.length; at++) {
    if (!(await breathe(at, spaces.length))) return null
    const space = spaces[at]
    const prepared = prepareText(space.text, transform)
    const lower = options.caseSensitive ? null : foldCase(prepared.text)
    const hay = lower ? lower.folded : prepared.text
    const taken = has.get(`${space.source.guid}\u0000${cellKeyOf(space.surveyCell)}`)
    const n = hay.length
    for (let i = 0; i < n; i++) {
      if (!edge(hay, i)) continue
      let node = tree.step(0, hay.charCodeAt(i))
      if (node === undefined) continue
      let j = i + 1
      let end = -1
      let origin = 0
      for (;;) {
        const here = ends.get(node)
        if (here !== undefined && edge(hay, j)) { end = j; origin = here }
        if (j >= n) break
        let c = hay.charCodeAt(j)
        // Any run of spaces or line breaks is one space, as a PDF breaks its lines anywhere.
        if (isSpace(c)) {
          while (j + 1 < n && isSpace(hay.charCodeAt(j + 1))) j++
          c = 32
        }
        node = tree.step(node, c)
        if (node === undefined) break
        j++
      }
      if (end < 0) continue
      const from = prepared.start(lower ? lower.startAt[i] : i)
      const to = prepared.end(lower ? lower.endAt[end] : end)
      const points = codePoints(space.text)
      const start = points.toCp(from)
      const stop = points.toCp(to)
      if (overlaps(taken, start, stop)) continue
      repeats.push({ id: String(repeats.length), origin, space, from, to, start, end: stop })
      i = end - 1
    }
  }
  hooks.onProgress?.(spaces.length, spaces.length)
  return { origins, repeats, tooShort: short.size }
}
