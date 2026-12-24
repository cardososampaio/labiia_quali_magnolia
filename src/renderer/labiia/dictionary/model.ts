/**
 * A dictionary: categories, each with its terms, as the person types them.
 *
 * One term per line, and after it, separated by ";", other ways of writing
 * the same thing. What is typed is kept as it is; it is read only to search
 * and to say what will be searched, so nothing changes under the person's
 * hands.
 */
import { generateGuid } from '../../utils/guid'
import { readTerm, type Pattern, type TermProblem } from './words'

export interface DictionaryCategory {
  id: string
  name: string
  /** One term per line: "term; variant; variant". */
  terms: string
}

export interface Dictionary {
  categories: DictionaryCategory[]
}

export interface DictionaryOptions {
  ignoreAccents: boolean
  /** Of two terms in the same place ("democracia" in "democracia digital"), only the longest counts. */
  longestOnly: boolean
}

export interface Term {
  /** The term as written: the first of its line. */
  label: string
  /** The term and its variants. */
  forms: string[]
}

export const newCategory = (name = '', terms = ''): DictionaryCategory => ({ id: generateGuid(), name, terms })

export const emptyDictionary = (): Dictionary => ({ categories: [newCategory()] })

/** For comparing names: without capitals and the spaces around them. */
export const nameKey = (name: string): string => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()

/** The terms of a category. The same term written on two lines is one, with the variants of both. */
export function termsOf(category: Pick<DictionaryCategory, 'terms'>): Term[] {
  const out = new Map<string, Term>()
  for (const line of category.terms.split(/\r?\n/)) {
    const forms = line.split(';').map((f) => f.trim()).filter(Boolean)
    if (forms.length === 0) continue
    const key = nameKey(forms[0])
    const same = out.get(key)
    if (!same) out.set(key, { label: forms[0], forms: distinct(forms) })
    else same.forms = distinct([...same.forms, ...forms])
  }
  return [...out.values()]
}

function distinct(forms: string[]): string[] {
  const seen = new Set<string>()
  return forms.filter((f) => !seen.has(nameKey(f)) && seen.add(nameKey(f)))
}

export interface CompiledTerm { category: number; term: number; pattern: Pattern }
export interface CompiledCategory { id: string; name: string; terms: Term[] }
export interface CompiledDictionary { categories: CompiledCategory[]; patterns: CompiledTerm[] }

/** What a category will search, and what in it can't be searched. */
export function readCategory(category: Pick<DictionaryCategory, 'terms'>, ignoreAccents: boolean): { terms: Term[]; patterns: { term: number; pattern: Pattern }[]; problems: { form: string; problem: TermProblem }[] } {
  const terms = termsOf(category)
  const patterns: { term: number; pattern: Pattern }[] = []
  const problems: { form: string; problem: TermProblem }[] = []
  terms.forEach((term, i) => {
    for (const form of term.forms) {
      const read = readTerm(form, ignoreAccents)
      if (typeof read === 'string') problems.push({ form, problem: read })
      else if (read) patterns.push({ term: i, pattern: read })
    }
  })
  return { terms, patterns, problems }
}

/** Categories with nothing to search are left out. */
export function compileDictionary(dictionary: Dictionary, ignoreAccents: boolean): CompiledDictionary {
  const out: CompiledDictionary = { categories: [], patterns: [] }
  for (const category of dictionary.categories) {
    const { terms, patterns } = readCategory(category, ignoreAccents)
    if (patterns.length === 0) continue
    const at = out.categories.push({ id: category.id, name: category.name.trim(), terms }) - 1
    for (const p of patterns) out.patterns.push({ category: at, ...p })
  }
  return out
}
