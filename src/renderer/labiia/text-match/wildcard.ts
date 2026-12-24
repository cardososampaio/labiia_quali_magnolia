/**
 * Wildcards: `*` is any number of letters and `?` one letter, inside a word,
 * and the whole word must match. Several words match consecutive words.
 * Every other character is itself.
 *
 * The expression it builds can't backtrack badly: what follows each `*` but
 * the last is taken at its first occurrence and never given back (the
 * lookahead with a backreference), which is where a glob match is anyway.
 */

/** A letter and the accents written after it. */
const ONE = '\\p{L}\\p{M}*'
const ANY = '[\\p{L}\\p{M}]*'
export const WORD_CHAR = '[\\p{L}\\p{M}\\p{Nd}]'
const IN_WORD = /[\p{L}\p{M}\p{Nd}*?]/u

/** Not inside a word: an apostrophe between letters is part of it. */
const WORD_START = `(?<!${WORD_CHAR}|\\p{L}['\u2019])`
const WORD_END = `(?!${WORD_CHAR}|['\u2019]\\p{L})`

const literal = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')

/** The source of a RegExp (flag `u`) for `pattern`. With `plain`, `*` and
 *  `?` are characters like the others. */
export function wordPatternSource(pattern: string, plain = false): string {
  const chars = Array.from(pattern.trim().replace(/\s+/g, ' '))
  if (chars.length === 0) return ''
  const segments: string[] = ['']
  chars.forEach((c, i) => {
    if (c === '*' && !plain) {
      if (chars[i - 1] !== '*') segments.push('')
      return
    }
    segments[segments.length - 1] += c === ' ' ? '\\s+' : c === '?' && !plain ? ONE : literal(c)
  })
  let source = segments[0]
  for (let i = 1; i < segments.length - 1; i++) source += `(?=(${ANY}?${segments[i]}))(?:\\${i})`
  if (segments.length > 1) source += ANY + segments[segments.length - 1]
  const edge = (c: string): boolean => (plain ? c !== '*' && c !== '?' && IN_WORD.test(c) : IN_WORD.test(c))
  return (edge(chars[0]) ? WORD_START : '') + source + (edge(chars[chars.length - 1]) ? WORD_END : '')
}
