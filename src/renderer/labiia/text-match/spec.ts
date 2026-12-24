/**
 * What a search looks for (see index.ts). Kept free of the matching code so
 * that the model types and the screens can name it.
 */
import type { CodeCondition } from '../../models/types'

export type MatchMode = 'literal' | 'wildcard' | 'regex' | 'lemma'
export type SearchLanguage = 'pt' | 'es' | 'en'

export interface MatchSpec {
  pattern: string
  mode: MatchMode
  caseSensitive?: boolean
  wholeWord?: boolean
  /** "acao" finds "ação" (and "ano" finds "año"). */
  foldAccents?: boolean
  /** The language of the inflections, in 'lemma'. */
  language?: SearchLanguage
}

export interface TextHit {
  /** Code point positions, as selections count. */
  start: number
  end: number
  /** The text found, as the document writes it. */
  form: string
}

/** What a text condition carries beyond the plain search. All optional:
 *  absent is the exact-text search. */
export interface MatchFields {
  mode?: MatchMode
  foldAccents?: boolean
  language?: SearchLanguage
  /** The inflections to look for, resolved when the query was built, so a
   *  saved query finds the same everywhere without the dictionaries. */
  forms?: string[]
  /** In 'lemma': the terms chosen among the similar ones, when the search is
   *  for several of them; `forms` then has all their inflections. */
  terms?: string[]
}

export type TextCondition = Extract<CodeCondition, { type: 'text' }>

/** Only the fields that mean something, so an exact-text search is saved as
 *  it always was. */
export function matchFields(from: MatchFields): MatchFields {
  const mode = from.mode && from.mode !== 'literal' ? from.mode : undefined
  return {
    ...(mode ? { mode } : {}),
    ...(from.foldAccents ? { foldAccents: true } : {}),
    ...(mode === 'lemma' ? { language: from.language, ...(from.forms?.length ? { forms: from.forms } : {}), ...(from.terms?.length ? { terms: from.terms } : {}) } : {})
  }
}

/** Whether a condition needs a matcher, or is the plain exact-text search. */
export function usesMatcher(cond: MatchFields): boolean {
  return (!!cond.mode && cond.mode !== 'literal') || !!cond.foldAccents
}
