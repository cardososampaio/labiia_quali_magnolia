/**
 * Regular expressions, run by RE2JS, which never backtracks. The pattern is
 * read as JavaScript writes it, with `\w`, `\s` and `\b` covering every
 * alphabet, and is searched one line (paragraph) at a time: `^` and `$` are
 * the paragraph's start and end. RE2 has no lookahead, lookbehind or
 * backreferences.
 *
 * RE2's own `\b` only knows unaccented letters, and it can't look around to
 * apply "whole word". So both are written into the line: marker characters
 * go where a word boundary or a word edge is, the expression asks for them,
 * and every character it reads may have markers before it. A match is then
 * never found and thrown away, which made one long line take the square of
 * its length.
 *
 * Finding every place can still cost that for a few expressions ("a.*z|a"),
 * so a search that takes far longer than its text justifies stops with an
 * error rather than holding the program or returning part of the results.
 */
import { RE2JS } from 're2js'
import { isWordEdge } from '../../utils/words'

export type PatternProblem = 'syntax' | 'lookaround' | 'backreference' | 'boundary' | 'unsupported' | 'tooLong' | 'tooSlow'

export class PatternError extends Error {
  constructor(readonly problem: PatternProblem, readonly detail = '') {
    super(`${problem}${detail ? `: ${detail}` : ''}`)
    this.name = 'PatternError'
  }
}

export const MAX_PATTERN = 1000
/** What a search may take beyond its share by length, and that share. */
const BASE_MS = 1200
const MS_PER_CHAR = 0.004

const WORD = '\\p{L}\\p{M}\\p{Nd}_'
const SPACE = '\\t\\n\\v\\f\\r \\x{a0}\\x{1680}\\x{2000}-\\x{200a}\\x{2028}\\x{2029}\\x{202f}\\x{205f}\\x{3000}\\x{feff}'
const IS_WORD = /^[\p{L}\p{M}\p{Nd}_]$/u

// The markers: U+E000 where `\b` holds, U+E001 where a whole word may start or end.
const MARKS = '\\x{e000}\\x{e001}'
const BOUNDARY = '\\x{e001}*\\x{e000}'
const WORD_EDGE = '\\x{e000}*\\x{e001}'
const OWN_MARKERS = /[\ue000\ue001]/g
const WORD_RUN = /[\p{L}\p{M}\p{Nd}_]+/gu

export interface Translation {
  source: string
  /** The pattern has a `\b`. */
  boundary: boolean
}

/** The pattern in RE2's syntax. With `marked`, for a line with markers in
 *  it; without, `\b` is left out, which finds every line that could match. */
export function translateRegex(pattern: string, marked = false): Translation {
  if (pattern.length > MAX_PATTERN) throw new PatternError('tooLong')
  let out = ''
  let boundary = false
  /** The class being read, or null outside one. */
  let set: string | null = null
  const atom = (a: string): string => (marked ? `(?:[${MARKS}]*${a})` : a)
  /** A class of everything but `members`, markers included. */
  const except = (members: string): string => `[^${marked ? MARKS : ''}${members}]`

  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    const rest = pattern.slice(i)
    if (c === '\\') {
      const next = pattern[i + 1]
      if (next === undefined) throw new PatternError('syntax', '\\')
      const inSet = set !== null
      let token = '\\' + next
      let consumed = 2
      let assertion = false
      if (next === 'b' && !inSet) {
        if (pattern[i + 2] === '^') throw new PatternError('boundary', '\\b^')
        boundary = true
        assertion = true
        // Twice in a row asks for the same place once.
        token = !marked ? '(?:)' : out.endsWith(BOUNDARY) ? '' : BOUNDARY
      } else if (next === 'B' && !inSet) throw new PatternError('boundary', '\\B')
      else if (next === 'k' || (next >= '1' && next <= '9')) throw new PatternError('backreference', token)
      else if (next === 'w' || next === 's') {
        const members = next === 'w' ? WORD : SPACE
        token = inSet ? members : `[${members}]`
      } else if (next === 'W' || next === 'S') {
        if (inSet) throw new PatternError('unsupported', `[\\${next}]`)
        token = except(next === 'W' ? WORD : SPACE)
      } else if (next === 'D' && !inSet) token = except('\\d')
      else if (next === 'u') {
        const hex = /^\\u(?:\{([0-9a-fA-F]+)\}|([0-9a-fA-F]{4}))/.exec(rest)
        if (!hex) throw new PatternError('syntax', '\\u')
        token = `\\x{${hex[1] ?? hex[2]}}`
        consumed = hex[0].length
      } else if (next === 'x' || next === 'p' || next === 'P') {
        const whole = (next === 'x' ? /^\\x(?:\{[0-9a-fA-F]+\}|[0-9a-fA-F]{2})/ : /^\\[pP](?:\{[^}]*\}|[A-Za-z])/).exec(rest)
        if (whole) {
          token = whole[0]
          consumed = token.length
          if (next === 'P' && !inSet && marked) token = except('\\p' + token.slice(2))
        }
      } else if (next === 'Q') {
        const end = pattern.indexOf('\\E', i + 2)
        const literal = pattern.slice(i + 2, end === -1 ? pattern.length : end)
        out += Array.from(literal, (ch) => atom(ch.replace(/[\\^$.*+?()[\]{}|]/, '\\$&'))).join('')
        i = (end === -1 ? pattern.length : end + 2) - 1
        continue
      } else if (next === 'A' || next === 'z') {
        assertion = true
        if (next === 'z' && marked) token = `(?:[${MARKS}]*\\z)`
      }
      if (inSet) set += token
      else out += assertion ? token : atom(token)
      i += consumed - 1
    } else if (set !== null) {
      const posix = /^\[:\^?[a-z]+:\]/.exec(rest)
      if (posix) {
        set += posix[0]
        i += posix[0].length - 1
      } else {
        set += c
        if (c === ']') {
          out += atom(set)
          set = null
        }
      }
    } else if (c === '[') {
      // A "]" first in a class is one of its characters.
      const open = /^\[\^?\]?/.exec(rest)![0]
      i += open.length - 1
      set = open
      if (marked && open.startsWith('[^')) {
        // The markers go first, so what was first stays a character.
        set = `[^${MARKS}${open.endsWith(']') ? '\\]' : ''}`
        if (pattern[i + 1] === '-') {
          set += '\\-'
          i++
        }
      }
    } else if (c === '(') {
      if (/^\(\?(=|!|<=|<!)/.test(rest)) throw new PatternError('lookaround', rest.slice(0, rest[2] === '<' ? 4 : 3))
      const flags = /^\(\?[a-zA-Z-]*[:)]/.exec(rest)
      const named = /^\(\?P?<[^>]*>/.exec(rest)
      // Groups capture nothing: only where a match is matters, and it is much faster.
      if (flags) {
        out += flags[0]
        i += flags[0].length - 1
      } else if (named) {
        out += '(?:'
        i += named[0].length - 1
      } else out += rest[1] === '?' ? '(' : '(?:'
    } else if (c === ')' || c === '|' || c === '*' || c === '+' || c === '?' || c === '^') out += c
    else if (c === '$') out += marked ? `(?:[${MARKS}]*$)` : c
    else if (c === '.') out += marked ? atom(except('\\n')) : c
    else if (c === '{') {
      const repeat = /^\{\d+(,\d*)?\}/.exec(rest)
      if (repeat) {
        out += repeat[0]
        i += repeat[0].length - 1
      } else out += marked ? atom('\\{') : c
    } else {
      const ch = String.fromCodePoint(pattern.codePointAt(i)!)
      out += atom(ch)
      i += ch.length - 1
    }
  }
  // An unclosed class is left for RE2 to report.
  return { source: out + (set ?? ''), boundary }
}

interface Span {
  start: number
  end: number
}

/** Letters and digits of the Latin alphabets, told apart without a RegExp:
 *  most positions of most texts are between two of these. */
const isLatin = (c: number): boolean =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || (c >= 0xc0 && c <= 0x24f && c !== 0xd7 && c !== 0xf7)

/** `line` with the markers in it. Three of each: a match may end on one, and
 *  the next one start there asking both for a whole word and for its `\b`. */
function mark(line: string, boundaries: boolean, edges: boolean): string {
  const own = line.replace(OWN_MARKERS, '\ue002')
  if (!edges) return own.replace(WORD_RUN, '\ue000\ue000\ue000$&\ue000\ue000\ue000')
  const pieces: string[] = []
  let copied = 0
  let wordBefore = false
  for (let i = 0; i <= own.length; ) {
    const code = i < own.length ? own.codePointAt(i)! : -1
    const size = code > 0xffff ? 2 : 1
    const latin = isLatin(code)
    const word = boundaries && (latin || (code >= 0 && IS_WORD.test(String.fromCodePoint(code))))
    const b = boundaries && word !== wordBefore
    const w = !(latin && i > 0 && isLatin(own.charCodeAt(i - 1))) && isWordEdge(own, i)
    if (b || w) {
      pieces.push(own.slice(copied, i), (b && w ? '\ue000\ue001' : b ? '\ue000' : '\ue001').repeat(3))
      copied = i
    }
    wordBefore = word
    i += size
  }
  pieces.push(own.slice(copied))
  return pieces.join('')
}

/** A position in the marked line, less the markers before it. Asked in the
 *  order of the line, so the line is read once. */
function positions(marked: string): (i: number) => number {
  let at = 0
  let markers = 0
  return (i) => {
    for (; at < i; at++) {
      const c = marked.charCodeAt(at)
      if (c === 0xe000 || c === 0xe001) markers++
    }
    return i - markers
  }
}

/** The spans of `pattern` in a text, for text already composed or unaccented. */
export function regexSearch(
  pattern: string,
  options: { caseSensitive?: boolean; wholeWord?: boolean }
): (text: string, limit: number) => Span[] {
  const compile = (source: string): RE2JS => {
    try {
      return RE2JS.compile(source, options.caseSensitive ? 0 : RE2JS.CASE_INSENSITIVE)
    } catch (err) {
      throw new PatternError('syntax', err instanceof Error ? err.message.replace(/^error parsing regexp: /, '') : '')
    }
  }
  const plain = translateRegex(pattern)
  const quick = compile(plain.source)
  let marked: RE2JS | null = null
  if (plain.boundary || options.wholeWord) {
    const { source } = translateRegex(pattern, true)
    marked = compile(options.wholeWord ? `(?:^|${WORD_EDGE})(?:${source})(?:[${MARKS}]*$|${WORD_EDGE})` : source)
  }

  /** Time the last calls took beyond their share: texts read one after
   *  another in the same run count together. */
  let owed = 0
  let lastEnd = 0

  return (text, limit) => {
    const started = performance.now()
    if (started - lastEnd > 1000) owed = 0
    const share = text.length * MS_PER_CHAR
    const deadline = started + BASE_MS + share - owed
    const check = (): void => {
      if (performance.now() <= deadline) return
      owed = 0
      throw new PatternError('tooSlow')
    }
    const out: Span[] = []
    let from = 0
    while (from <= text.length && out.length < limit) {
      let to = text.indexOf('\n', from)
      if (to === -1) to = text.length
      const line = text.slice(from, text[to - 1] === '\r' && to > from ? to - 1 : to)
      // The yes-or-no test is far faster than finding the places, and most lines have none.
      if (quick.test(line)) {
        const read = marked ? mark(line, plain.boundary, !!options.wholeWord) : line
        const back = marked ? positions(read) : null
        const matcher = (marked ?? quick).matcher(read)
        while (out.length < limit && matcher.find()) {
          let start = matcher.start()
          let end = matcher.end()
          if (back) {
            start = back(start)
            end = back(end)
          }
          if (end > start) out.push({ start: from + start, end: from + end })
          check()
        }
      }
      check()
      from = to + 1
    }
    lastEnd = performance.now()
    owed = Math.max(0, owed + lastEnd - started - share)
    return out
  }
}
