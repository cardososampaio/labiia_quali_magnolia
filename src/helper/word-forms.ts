/**
 * All the inflections of a word, for the search: its lemmas in the lexical
 * dictionary (one line per form: form, lemma, class) and every form those
 * lemmas have, plus irregular-forms.ts. Only reads the dictionaries the
 * lexical analyses ship with; their lemmatisation is not touched.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { IRREGULAR_FORMS } from './irregular-forms'
import type { WordForms } from '../renderer/models/lexical-api'

type Language = WordForms['language']

const FILES: Record<Language, string> = { pt: 'lexique_pt.txt', es: 'lexique_sp.txt', en: 'lexique_en.txt' }

/** The dictionary's class for the words it leaves unlemmatised (English only). */
const UNLEMMATISED = 'sw'

const cache = new Map<string, string>()

function dictionary(dir: string, language: Language): string {
  const path = join(dir, FILES[language])
  let text = cache.get(path)
  if (text === undefined) {
    text = '\n' + readFileSync(path, 'utf-8').replace(/\r/g, '')
    cache.set(path, text)
  }
  return text
}

interface Entry {
  form: string
  lemmas: string[]
  gram: string
}

function* entries(text: string): Generator<Entry> {
  for (const m of text.matchAll(/\n([^\t\n]+)\t([^\t\n]*)\t?([^\t\n]*)/g)) {
    yield { form: m[1], lemmas: (m[2] || m[1]).split('|'), gram: m[3] }
  }
}

const unaccented = (s: string): string => s.normalize('NFD').replace(/\p{Mn}/gu, '')

/** The regular English inflections a word could have. A short word ending in
 *  consonant-vowel-consonant may double its last letter ("stopped"). */
function englishRegular(lemma: string): { plain: string[]; doubled: string[] } {
  if (lemma.length < 3) return { plain: [], doubled: [] }
  const plain = [lemma + 's', lemma + 'es', lemma + 'ed', lemma + 'ing']
  if (lemma.endsWith('e')) plain.push(lemma + 'd', lemma.slice(0, -1) + 'ing')
  if (/[^aeiou]y$/.test(lemma)) plain.push(lemma.slice(0, -1) + 'ies', lemma.slice(0, -1) + 'ied')
  const last = lemma.slice(-1)
  const doubled = /[^aeiou][aeiou][^aeiouwxy]$/.test(lemma) ? [lemma + last + 'ed', lemma + last + 'ing'] : []
  return { plain, doubled }
}

/** The words `form` could be a regular inflection of. */
function englishBases(form: string): string[] {
  const out: string[] = []
  const cut = (suffix: string, add = ''): void => {
    if (form.endsWith(suffix)) out.push(form.slice(0, -suffix.length) + add)
  }
  cut('s'); cut('es'); cut('ies', 'y'); cut('d'); cut('ed'); cut('ied', 'y'); cut('ing'); cut('ing', 'e')
  if (/(.)\1(ed|ing)$/.test(form)) out.push(form.replace(/.(ed|ing)$/, ''))
  return out.filter((b) => b.length >= 3)
}

/**
 * The inflections of `word`, the word itself included. `found` is false when
 * neither the dictionary nor the irregular forms know it: it then has only
 * itself. A word that belongs to two lemmas ("foi": ser and ir) brings both.
 */
export function wordForms(language: Language, word: string, dictionaryDir: string): WordForms {
  const wanted = word.normalize('NFC').trim().toLowerCase()
  const unknown: WordForms = { language, word: wanted, found: false, forms: wanted ? [wanted] : [] }
  if (!wanted || !(language in FILES) || /\s/.test(wanted)) return unknown

  const text = dictionary(dictionaryDir, language)
  const irregular = IRREGULAR_FORMS[language]
  const lemmas = new Set<string>()
  const lookUp = (matches: (form: string) => boolean): void => {
    for (const e of entries(text)) {
      const isForm = matches(e.form)
      // The word may also be a lemma that no line gives as a form.
      for (const l of e.lemmas) if (isForm || matches(l)) lemmas.add(l)
    }
    for (const [lemma, forms] of irregular) if (matches(lemma) || forms.some(matches)) lemmas.add(lemma)
  }
  lookUp((f) => f === wanted)
  // Spanish and English are often typed without the accents the dictionary has.
  if (lemmas.size === 0 && language !== 'pt') {
    const bare = unaccented(wanted)
    lookUp((f) => unaccented(f) === bare)
  }
  if (lemmas.size === 0) return unknown

  const forms = new Set<string>([wanted])
  // The unlemmatised words of the English dictionary: join a regular
  // inflection to its base ("uses" to "use") and the other way round.
  if (language === 'en') {
    const loose = new Set<string>()
    for (const e of entries(text)) if (e.gram === UNLEMMATISED) loose.add(e.form)
    if (loose.has(wanted) && lemmas.size === 1 && lemmas.has(wanted)) {
      for (const base of englishBases(wanted)) {
        const { plain, doubled } = englishRegular(base)
        if (loose.has(base) && (plain.includes(wanted) || doubled.includes(wanted))) lemmas.add(base)
      }
    }
    for (const lemma of lemmas) {
      const { plain, doubled } = englishRegular(lemma)
      const twice = doubled.filter((f) => loose.has(f))
      // Where "stopped" is a word, "stoped" is another one, not of "stop".
      const single = twice.length ? plain.filter((f) => !/(ed|ing)$/.test(f)) : plain
      for (const f of [...twice, ...single]) if (loose.has(f)) forms.add(f)
    }
  }

  for (const e of entries(text)) if (e.lemmas.some((l) => lemmas.has(l))) forms.add(e.form)
  for (const lemma of lemmas) {
    forms.add(lemma)
    for (const f of irregular.get(lemma) ?? []) forms.add(f)
  }
  return { language, word: wanted, found: true, forms: [...forms].sort((a, b) => a.localeCompare(b, language)) }
}

/** The lemmas the dictionary and the irregular forms give a word. */
export function lemmasOf(language: Language, word: string, dictionaryDir: string): string[] {
  const out = new Set<string>()
  const start = `\n${word}\t`
  const text = dictionary(dictionaryDir, language)
  for (let at = text.indexOf(start); at !== -1; at = text.indexOf(start, at + 1)) {
    const end = text.indexOf('\n', at + 1)
    const [, lemmas] = text.slice(at + 1, end === -1 ? undefined : end).split('\t')
    for (const l of (lemmas || word).split('|')) out.add(l)
  }
  for (const [lemma, forms] of IRREGULAR_FORMS[language]) if (forms.includes(word)) out.add(lemma)
  return [...out]
}

/** The class of a sense (noun, verb, adjective, adverb) and the dictionary's. */
export type WordClass = 'n' | 'v' | 'a' | 'r'
const DICTIONARY_CLASS: Record<WordClass, RegExp> = { n: /^nom/, v: /^(ver|aux)/, a: /^adj/, r: /^adv/ }

/**
 * The inflections of many words at once, each word being a lemma of the given
 * classes, in one pass over the dictionary. Narrower than `wordForms` on
 * purpose: a noun or an adjective doesn't bring the verb it may also be a form
 * of. A word the dictionary only knows as a form of another lemma ("cansado",
 * of "cansar") gets its gender and number.
 */
export function formsOfLemmas(language: Language, words: Map<string, Set<WordClass>>, dictionaryDir: string): Map<string, string[]> {
  const same = new Map<string, Set<string>>()
  const other = new Map<string, Set<string>>()
  const variants = new Map<string, string>() // candidate form -> word
  for (const word of words.keys()) {
    if (/\s/.test(word)) continue
    const candidates = word.endsWith('o') ? ['a', 'os', 'as'].map((e) => word.slice(0, -1) + e) : [word + 's', word + 'es']
    for (const c of candidates) variants.set(c, word)
  }
  const present = new Set<string>()
  const loose = new Set<string>()
  const add = (map: Map<string, Set<string>>, key: string, value: string): void => {
    let set = map.get(key)
    if (!set) map.set(key, (set = new Set()))
    set.add(value)
  }
  for (const e of entries(dictionary(dictionaryDir, language))) {
    if (e.gram === UNLEMMATISED) loose.add(e.form)
    if (variants.has(e.form)) present.add(e.form)
    for (const lemma of e.lemmas) {
      const classes = words.get(lemma)
      if (!classes) continue
      // The English dictionary's classes are unreliable ("tired" is a noun).
      const fits = language === 'en' || [...classes].some((c) => DICTIONARY_CLASS[c].test(e.gram))
      add(fits ? same : other, lemma, e.form)
    }
  }

  const out = new Map<string, string[]>()
  for (const [word, classes] of words) {
    const forms = new Set<string>([word])
    const found = same.get(word) ?? other.get(word)
    if (found) for (const f of found) forms.add(f)
    if (language === 'en') {
      if ((classes.has('n') || classes.has('v')) && !/\s/.test(word)) {
        const { plain, doubled } = englishRegular(word)
        const twice = doubled.filter((f) => loose.has(f))
        const single = twice.length ? plain.filter((f) => !/(ed|ing)$/.test(f)) : plain
        for (const f of [...twice, ...single]) if (loose.has(f)) forms.add(f)
      }
    } else if (!found && (classes.has('a') || classes.has('n'))) {
      for (const [candidate, of] of variants) if (of === word && present.has(candidate)) forms.add(candidate)
    }
    // Irregular verbs and plurals.
    if (classes.has('v') || (language === 'en' && classes.has('n'))) for (const f of IRREGULAR_FORMS[language].get(word) ?? []) forms.add(f)
    out.set(word, [...forms])
  }
  return out
}
