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
