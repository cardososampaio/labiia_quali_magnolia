/**
 * The choices of the "Similar terms" dialog: what was typed, which terms of
 * each sense are in the documents, and the search the accepted ones make.
 */
import type { SimilarGroup, SimilarSense, SimilarTerms } from '../../models/lexical-api'
import type { MatchFields } from '../text-match/spec'
import type { TermCount } from './count'

export const GROUPS: SimilarGroup[] = ['synonyms', 'narrower', 'broader', 'related', 'antonyms']

/** The words and expressions typed, separated by commas or semicolons. */
export function typedTerms(text: string): string[] {
  return [...new Set(text.split(/[,;\n]+/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean))]
}

export interface SenseView {
  sense: SimilarSense
  /** The terms of each group the documents have, the most frequent first. */
  present: Partial<Record<SimilarGroup, string[]>>
  /** Those no document has, of all groups but the antonyms. */
  absent: string[]
  occurrences: number
}

/** The senses with something in the documents first, the most found on top. */
export function senseViews(result: SimilarTerms, counts: Map<string, TermCount>): SenseView[] {
  const views = result.senses.map((sense): SenseView => {
    const present: SenseView['present'] = {}
    const absent: string[] = []
    let occurrences = 0
    for (const group of GROUPS) {
      const here = sense[group].filter((t) => counts.has(t))
      if (here.length) present[group] = here.sort((a, b) => counts.get(b)!.occurrences - counts.get(a)!.occurrences)
      // Opposites don't count: they are not what was looked for.
      if (group === 'antonyms') continue
      for (const t of here) occurrences += counts.get(t)!.occurrences
      absent.push(...sense[group].filter((t) => !counts.has(t)))
    }
    return { sense, present, absent, occurrences }
  })
  // Stable, so equal ones keep the order of the wordnet (most used first).
  return views.sort((a, b) => b.occurrences - a.occurrences)
}

/**
 * The text condition that looks for the accepted terms: the inflections of
 * them all, the terms kept so that the search says what it looks for.
 */
export function termsSearch(result: SimilarTerms, accepted: string[]): { searchText: string; fields: MatchFields } {
  const forms = new Set<string>()
  for (const term of accepted) for (const form of result.forms[term] ?? [term]) forms.add(form)
  return {
    searchText: accepted.join(', '),
    fields: { mode: 'lemma', language: result.language, terms: accepted, forms: [...forms], foldAccents: undefined }
  }
}

/** The text around an occurrence, on one line. */
export function exampleOf({ text, start, end }: TermCount['first'], around = 60): { before: string; match: string; after: string } {
  const flat = (s: string): string => s.replace(/\s+/g, ' ')
  const before = text.slice(Math.max(0, start - around), start)
  const after = text.slice(end, end + around)
  return {
    before: (start > around ? '…' : '') + flat(before),
    match: flat(text.slice(start, end)),
    after: flat(after) + (end + around < text.length ? '…' : '')
  }
}
