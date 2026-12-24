/**
 * How a dictionary's terms are found in a text: word by word, whatever the
 * language.
 *
 * - A word is letters, digits and the apostrophes between them ("don't",
 *   "d'água"), so a term is never found inside another word.
 * - Capitals don't matter. Accents do, unless they are ignored.
 * - Words of an expression are found one after the other. A line break
 *   between them doesn't matter (a PDF breaks lines anywhere); punctuation, a
 *   blank line or another word in between does.
 * - A hyphen is part of an expression: "pré-escola" is not "pré escola".
 * - `*` is any number of letters, or none: "polít*".
 * - The English possessive doesn't hide a word: "government" is found in
 *   "government's".
 */
import { unaccented } from '../text-match/prepare'

type Gap = 'space' | 'hyphen' | 'break'

export interface Word {
  /** As compared: without capitals and, if asked, accents. */
  text: string
  /** UTF-16 places in the text. */
  start: number
  end: number
  /** What parts it from the word before. */
  gap: Gap
}

// Characters that show nothing (soft hyphen, zero width) may be inside a word.
const INVISIBLE = '\\u00AD\\u200B-\\u200D\\u2060\\uFEFF'
const words = (char: string): RegExp => new RegExp(`${char}(?:[${INVISIBLE}]*${char})*(?:['\u2019\u02BC]${char}(?:[${INVISIBLE}]*${char})*)*`, 'gu')
const WORD = words('[\\p{L}\\p{M}\\p{Nd}]')
const TERM_WORD = words('[\\p{L}\\p{M}\\p{Nd}*]')
const HIDDEN = new RegExp(`[${INVISIBLE}]`, 'g')
const PLAIN = /^[\x00-\x7f]*$/

export function foldWord(word: string, ignoreAccents: boolean): string {
  if (PLAIN.test(word)) return word.toLowerCase()
  const text = word.replace(HIDDEN, '').normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/[\u2019\u02BC]/g, "'")
  return ignoreAccents ? unaccented(text) : text
}

function gapOf(between: string, formatted: boolean): Gap {
  if (between === ' ') return 'space'
  // Marks of bold and italic are not between the words the person reads.
  const text = formatted ? between.replace(/[*_~`]+/g, '') : between
  if (/^[-\u2010-\u2013]$/.test(text)) return 'hyphen'
  return /^\s+$/.test(text) && !/\n\s*\n|\r\s*\r/.test(text) ? 'space' : 'break'
}

export function wordsOf(text: string, opts: { ignoreAccents: boolean; formatted?: boolean }): Word[] {
  const known = new Map<string, string>()
  const out: Word[] = []
  let last = 0
  for (const m of text.matchAll(WORD)) {
    let folded = known.get(m[0])
    if (folded === undefined) known.set(m[0], (folded = foldWord(m[0], opts.ignoreAccents)))
    const start = m.index!
    out.push({ text: folded, start, end: start + m[0].length, gap: out.length ? gapOf(text.slice(last, start), !!opts.formatted) : 'break' })
    last = start + m[0].length
  }
  return out
}

// ── Terms ─────────────────────────────────────────────────────────────

/** One word of a term: itself, or the pieces around each `*`. */
type Shape = string | string[]

export interface Pattern {
  words: Shape[]
  /** Between each word and the next. */
  gaps: Gap[]
}

/** Why a term can't be searched: it has punctuation, or only `*`. */
export type TermProblem = 'punctuation' | 'onlyWildcard'

export function readTerm(term: string, ignoreAccents: boolean): Pattern | TermProblem | null {
  const text = term.trim().replace(/^["“”«»]+|["“”«»]+$/g, '').trim()
  if (!text) return null
  const out: Pattern = { words: [], gaps: [] }
  let last = 0
  for (const m of text.matchAll(TERM_WORD)) {
    if (out.words.length) {
      const gap = gapOf(text.slice(last, m.index!), false)
      if (gap === 'break') return 'punctuation'
      out.gaps.push(gap)
    } else if (m.index! > 0) return 'punctuation'
    last = m.index! + m[0].length
    const word = foldWord(m[0], ignoreAccents)
    if (!/[^*]/.test(word)) return 'onlyWildcard'
    out.words.push(word.includes('*') ? word.split(/\*+/) : word)
  }
  return last === text.length ? out : 'punctuation'
}

function fits(word: string, shape: Shape): boolean {
  if (typeof shape === 'string') return word === shape
  const first = shape[0]
  const final = shape[shape.length - 1]
  if (word.length < first.length + final.length || !word.startsWith(first) || !word.endsWith(final)) return false
  // Each middle piece at its first place: a later one never helps.
  let at = first.length
  const end = word.length - final.length
  for (let i = 1; i < shape.length - 1; i++) {
    const found = word.indexOf(shape[i], at)
    if (found < 0 || found + shape[i].length > end) return false
    at = found + shape[i].length
  }
  return true
}

const possessive = (word: string): boolean => word.length > 2 && word.endsWith("'s")

/** The places of many patterns in a text. */
export class Finder {
  private readonly byWord = new Map<string, number[]>()
  private readonly wild: number[] = []
  private readonly starting = new Map<string, number[]>()

  constructor(private readonly patterns: readonly Pattern[]) {
    patterns.forEach((p, i) => {
      const first = p.words[0]
      if (typeof first !== 'string') { this.wild.push(i); return }
      const list = this.byWord.get(first)
      if (list) list.push(i)
      else this.byWord.set(first, [i])
    })
  }

  /** The patterns that may start at a word. The same words come again and
   *  again, so each is looked up once. */
  private startingAt(word: string): number[] {
    let found = this.starting.get(word)
    if (!found) {
      found = [...this.byWord.get(word) ?? []]
      const base = possessive(word) ? word.slice(0, -2) : undefined
      if (base !== undefined) for (const i of this.byWord.get(base) ?? []) if (this.patterns[i].words.length === 1) found.push(i)
      for (const i of this.wild) {
        const { words: shapes } = this.patterns[i]
        if (fits(word, shapes[0]) || (base !== undefined && shapes.length === 1 && fits(base, shapes[0]))) found.push(i)
      }
      this.starting.set(word, found)
    }
    return found
  }

  /** `visit` gets each pattern found, its first and last words and where it ends (UTF-16). */
  find(text: readonly Word[], visit: (pattern: number, first: number, last: number, end: number) => void): void {
    for (let i = 0; i < text.length; i++) {
      for (const p of this.startingAt(text[i].text)) {
        const { words: shapes, gaps } = this.patterns[p]
        const last = i + shapes.length - 1
        if (last >= text.length) continue
        let k = 1
        while (k < shapes.length - 1 && text[i + k].gap === gaps[k - 1] && fits(text[i + k].text, shapes[k])) k++
        if (k < shapes.length - 1) continue
        if (shapes.length > 1 && text[last].gap !== gaps[gaps.length - 1]) continue
        const word = text[last]
        if (fits(word.text, shapes[shapes.length - 1])) visit(p, i, last, word.end)
        else if (possessive(word.text) && fits(word.text.slice(0, -2), shapes[shapes.length - 1])) visit(p, i, last, word.end - 2)
      }
    }
  }
}
