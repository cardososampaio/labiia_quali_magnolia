/**
 * The one way the program finds text: exact, with wildcards, by regular
 * expression or by every inflection of a word. Used by the query engine and
 * by whatever else looks for text in documents.
 */
import { foldCase, nextTextMatch, foldChar } from './literal'
import { composed, prepareText, unaccented } from './prepare'
import { codePoints } from './positions'
import { regexSearch } from './regex'
import { wordPatternSource, WORD_CHAR } from './wildcard'
import type { MatchSpec, TextCondition, TextHit } from './spec'

export * from './spec'
export { PatternError, type PatternProblem } from './regex'

export interface Span {
  /** UTF-16 positions. */
  start: number
  end: number
}

export interface Matcher {
  /** The places found in `text`, in order and not overlapping. */
  spans(text: string, limit?: number): Span[]
}

/** A word as the word tools see it, apostrophes between letters included. */
const WORDS = new RegExp(`${WORD_CHAR}+(?:['\u2019][\\p{L}\\p{M}]+)*`, 'gu')
const ONE_WORD = new RegExp(`^${WORD_CHAR}+(?:['\u2019][\\p{L}\\p{M}]+)*$`, 'u')

/** Every span a global RegExp finds, empty ones left out. */
function regexpSpans(text: string, re: RegExp, limit: number): Span[] {
  const out: Span[] = []
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue
    out.push({ start: m.index!, end: m.index! + m[0].length })
    if (out.length >= limit) break
  }
  return out
}

/** Exact text, as the plain search matches it. */
function literalSearch(spec: MatchSpec, pattern: string): (text: string, limit: number) => Span[] {
  const needle = spec.caseSensitive ? pattern : Array.from(pattern, foldChar).join('')
  return (text, limit) => {
    const fold = spec.caseSensitive ? null : foldCase(text)
    const haystack = fold ? fold.folded : text
    const out: Span[] = []
    let pos = 0
    while (needle && out.length < limit) {
      const i = nextTextMatch(haystack, needle, spec.wholeWord, pos)
      if (i === -1) break
      out.push(fold ? { start: fold.startAt[i], end: fold.endAt[i + needle.length] } : { start: i, end: i + needle.length })
      pos = i + needle.length
    }
    return out
  }
}

/** Every word that is one of `forms`, and each form of more than one word. */
function formsSearch(forms: string[], caseSensitive: boolean | undefined, prepare: (s: string) => string): (text: string, limit: number) => Span[] {
  const key = (s: string): string => (caseSensitive ? s : s.toLowerCase())
  const words = new Set<string>()
  const phrases: RegExp[] = []
  for (const form of forms.map((f) => prepare(f).trim()).filter(Boolean)) {
    if (ONE_WORD.test(form)) words.add(key(form))
    else phrases.push(new RegExp(wordPatternSource(form, true), caseSensitive ? 'gu' : 'giu'))
  }
  return (text, limit) => {
    const out: Span[] = []
    for (const m of text.matchAll(WORDS)) {
      if (!words.has(key(m[0]))) continue
      out.push({ start: m.index!, end: m.index! + m[0].length })
      if (out.length >= limit) break
    }
    if (phrases.length === 0) return out
    const all = [...out, ...phrases.flatMap((re) => regexpSpans(text, re, limit))].sort((a, b) => a.start - b.start || b.end - a.end)
    let last = -1
    return all.filter((s) => (s.start < last ? false : ((last = s.end), true))).slice(0, limit)
  }
}

/** A matcher for `spec`. `forms` are the inflections already resolved, in
 *  'lemma' (without them the word matches only itself). Throws PatternError
 *  for an expression that can't be used. */
export function compile(spec: MatchSpec, forms?: string[]): Matcher {
  if (!spec.pattern.trim()) return { spans: () => [] }
  const transform = spec.foldAccents ? unaccented : composed
  let search: (text: string, limit: number) => Span[]
  if (spec.mode === 'regex') search = regexSearch(transform(spec.pattern), spec)
  else if (spec.mode === 'lemma') search = formsSearch(forms?.length ? forms : [spec.pattern], spec.caseSensitive, transform)
  else if (spec.mode === 'wildcard') {
    const re = new RegExp(wordPatternSource(transform(spec.pattern)), spec.caseSensitive ? 'gu' : 'giu')
    search = (text, limit) => regexpSpans(text, re, limit)
  } else if (spec.foldAccents) search = literalSearch(spec, unaccented(spec.pattern))
  // The plain search reads the document as it is.
  else return { spans: (text, limit = Infinity) => literalSearch(spec, spec.pattern)(text, limit) }
  return {
    spans(text, limit = Infinity) {
      const prepared = prepareText(text, transform)
      return search(prepared.text, limit).map((s) => ({ start: prepared.start(s.start), end: prepared.end(s.end) }))
    }
  }
}

export function findAll(matcher: Matcher, text: string): TextHit[] {
  const at = codePoints(text)
  return matcher.spans(text).map((s) => ({ start: at.toCp(s.start), end: at.toCp(s.end), form: text.slice(s.start, s.end) }))
}

export function specOfCondition(cond: TextCondition): MatchSpec {
  return {
    pattern: cond.searchText,
    mode: cond.mode ?? 'literal',
    caseSensitive: cond.caseSensitive,
    wholeWord: cond.wholeWord,
    foldAccents: cond.foldAccents,
    language: cond.language
  }
}

const compiled = new WeakMap<TextCondition, Matcher | null>()

/** A text condition's matcher, or null when its expression is invalid: that
 *  term then finds nothing, and the rest of the query still runs. */
export function conditionMatcher(cond: TextCondition): Matcher | null {
  let matcher = compiled.get(cond)
  if (matcher === undefined) {
    try {
      matcher = compile(specOfCondition(cond), cond.forms)
    } catch {
      matcher = null
    }
    compiled.set(cond, matcher)
  }
  return matcher
}

/** Whether all of `text` is one occurrence of the condition. */
export function isOccurrence(cond: TextCondition, text: string): boolean {
  const [hit] = conditionMatcher(cond)?.spans(text, 1) ?? []
  return !!hit && hit.start === 0 && hit.end === text.length
}
