/**
 * "Similar terms" for the search: for each word the person types, the senses
 * the wordnet of that language has for it, each with its synonyms and close
 * neighbours, and the inflections of them all. Suggestions only: the person
 * chooses. The index is built by scripts/build-synonyms.mjs (format there)
 * and read only when a search asks for it.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { brotliDecompressSync } from 'zlib'
import { formsOfLemmas, lemmasOf, wordForms, type WordClass } from './word-forms'
import type { SimilarGroup, SimilarSense, SimilarTerms, WordForms } from '../renderer/models/lexical-api'

type Language = WordForms['language']

/** In the order of the index's columns; a term in two groups stays in the first. */
export const SIMILAR_GROUPS: SimilarGroup[] = ['synonyms', 'narrower', 'broader', 'related', 'antonyms']
/** Words asked at once, and senses listed for one of them. */
const MOST_WORDS = 20
const MOST_SENSES = 40

interface Index {
  /** One sense per line. */
  lines: string[]
  /** "|lemma|lemma|" of each line. */
  keys: string[]
}

const cache = new Map<string, Index>()

function index(dir: string, language: Language): Index {
  const path = join(dir, `${language}.syn.br`)
  let out = cache.get(path)
  if (!out) {
    const text = brotliDecompressSync(readFileSync(path)).toString('utf-8')
    const lines = text.split('\n').filter((l) => l.includes('\t') && !l.startsWith('#'))
    out = { lines, keys: lines.map((l) => `|${l.split('\t', 2)[1]}|`) }
    cache.set(path, out)
  }
  return out
}

const unaccented = (s: string): string => s.normalize('NFD').replace(/\p{Mn}/gu, '')
const clean = (s: string): string => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

/** The lines of the senses of any of `candidates`, those of the first one first. */
function sensesOf({ keys }: Index, candidates: string[], same: (s: string) => string): number[] {
  const out = new Set<number>()
  for (const candidate of candidates) {
    const wanted = `|${same(candidate)}|`
    for (let i = 0; i < keys.length; i++) if (same(keys[i]).includes(wanted)) out.add(i)
  }
  return [...out]
}

export function similarTerms(language: Language, terms: string[], resourcesDir: string): SimilarTerms {
  const dictionaries = join(resourcesDir, 'dictionaries')
  const data = index(join(resourcesDir, 'synonyms'), language)
  const typed = [...new Set(terms.map(clean).filter(Boolean))].slice(0, MOST_WORDS)

  const found = typed.map((word) => {
    const phrase = word.includes(' ')
    // "medos" and "cansada" are looked up as "medo" and "cansado" too.
    const candidates = phrase ? [word] : [...new Set([word, ...lemmasOf(language, word, dictionaries)])]
    let lines = sensesOf(data, candidates, (s) => s)
    // Typed without accents ("cansaco"): the word is then the one the index has.
    if (lines.length === 0) {
      lines = sensesOf(data, [word], unaccented)
      const written = lines.length ? data.keys[lines[0]].split('|').find((l) => unaccented(l) === unaccented(word)) : undefined
      if (written) return { word: written, candidates: [written], lines }
    }
    return { word, candidates, lines }
  })

  // The words themselves, and their lemmas, are not suggestions.
  const own = new Set(found.flatMap((f) => f.candidates.map(unaccented)))
  const classes = new Map<string, Set<WordClass>>()
  const senses: SimilarSense[] = []
  const seen = new Set<string>()
  for (const { word, lines } of new Map(found.map((f) => [f.word, f])).values()) {
    let count = 0
    for (const line of lines) {
      if (count === MOST_SENSES) break
      const [pos, lemmas, definition, ...neighbours] = data.lines[line].split('\t')
      const sense: SimilarSense = { of: word, pos: pos as WordClass, synonyms: [], narrower: [], broader: [], related: [], antonyms: [] }
      if (definition) sense.definition = definition
      const taken = new Set<string>()
      const add = (group: SimilarGroup, lemma: string, cls: string): void => {
        if (own.has(unaccented(lemma)) || taken.has(lemma)) return
        taken.add(lemma)
        sense[group].push(lemma)
        let set = classes.get(lemma)
        if (!set) classes.set(lemma, (set = new Set()))
        set.add(cls as WordClass)
      }
      for (const lemma of lemmas.split('|')) add('synonyms', lemma, pos)
      SIMILAR_GROUPS.slice(1).forEach((group, g) => {
        for (const id of neighbours[g] ? neighbours[g].split(',') : []) {
          const [cls, others] = data.lines[parseInt(id, 36)].split('\t', 2)
          for (const lemma of others.split('|')) add(group, lemma, cls)
        }
      })
      // Two senses with the same terms are one to whoever is choosing terms.
      const signature = `${word}\n${SIMILAR_GROUPS.map((g) => [...sense[g]].sort().join('|')).join('\n')}`
      if (taken.size === 0 || seen.has(signature)) continue
      seen.add(signature)
      senses.push(sense)
      count++
    }
  }

  const forms: Record<string, string[]> = Object.fromEntries(formsOfLemmas(language, classes, dictionaries))
  // "cansaco" and "cansaço" typed together are one word.
  const unique = [...new Map(found.map((f) => [f.word, f])).values()]
  const words = unique.map(({ word, lines }) => {
    const phrase = word.includes(' ')
    forms[word] = phrase ? [word] : wordForms(language, word, dictionaries).forms
    const known = lines.length > 0
    // An expression the wordnet doesn't have can be looked up word by word.
    const parts = phrase && !known ? word.split(' ').filter((p) => p.length > 2) : undefined
    return { word, known, ...(parts?.length ? { parts } : {}) }
  })
  return { language, words, senses, forms }
}
