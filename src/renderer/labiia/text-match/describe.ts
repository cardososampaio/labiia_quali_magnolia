/**
 * A text condition in words, for query names, the builder and reports, and
 * why an expression can't be used. Apart from index.ts so that the query
 * worker doesn't load the interface's translations.
 */
import { t } from '../../i18n'
import { compile, PatternError } from './index'
import type { MatchFields, MatchSpec } from './spec'

interface Described extends MatchFields {
  searchText?: string
  sentences?: boolean
}

/** Terms named in a search for several; beyond these, how many more. */
const TERMS_NAMED = 12

function describeTerms(terms: string[]): string {
  const named = terms.slice(0, TERMS_NAMED).map((term) => `"${term}"`).join(', ')
  const more = terms.length - TERMS_NAMED
  return t('labiia.search.desc.terms', { terms: more > 0 ? t('labiia.search.desc.more', { terms: named, n: more }) : named })
}

export function describeText(cond: Described): string {
  const text = cond.searchText ?? ''
  const mode = cond.mode && cond.mode !== 'literal' ? cond.mode : undefined
  if (!mode && !cond.foldAccents) return cond.sentences ? t('queryDesc.sentencesWith', { text }) : `"${text}"`
  let base = mode ? t(`labiia.search.desc.${mode}`, { text }) : `"${text}"`
  if (mode === 'lemma' && cond.terms?.length) base = describeTerms(cond.terms)
  if (cond.foldAccents) base = t('labiia.search.desc.noAccents', { base })
  return cond.sentences ? t('labiia.search.desc.sentences', { base }) : base
}

/** What is wrong with a search, in the interface's language, or null. */
export function patternProblem(spec: MatchSpec): string | null {
  try {
    compile(spec)
    return null
  } catch (err) {
    if (err instanceof PatternError) return t(`labiia.search.error.${err.problem}`, { detail: err.detail })
    return t('labiia.search.error.syntax', { detail: err instanceof Error ? err.message : String(err) })
  }
}
