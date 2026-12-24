/**
 * How often each suggested term is in the documents, counted as the search
 * that would look for it counts (text-match): whole words, without case, over
 * a survey's open answers. One pass over the text for all terms together,
 * yielding to the interface between slices.
 */
import type { SurveyFormatData, TextSource } from '../../models/types'
import { buildCellText } from '../../utils/survey/cell-text'
import { composed } from '../text-match/prepare'
import { WORD_CHAR, wordPatternSource } from '../text-match/wildcard'

export interface TermCount {
  occurrences: number
  documents: number
  /** Where it first appears, to show it in context (UTF-16 positions). */
  first: { name: string; text: string; start: number; end: number }
}

export interface CountedDocument {
  name: string
  texts: string[]
}

/** What a text search reads of a source. */
export function searchedDocument(source: TextSource, content: string | undefined): CountedDocument {
  const survey = (source.formatData as SurveyFormatData | undefined)?.survey
  if (!survey) return { name: source.name, texts: [content ?? source.plainTextContent ?? ''] }
  const open = survey.questions.filter((q) => q.type === 'open-ended')
  return { name: source.name, texts: survey.respondents.flatMap((r) => open.map((q) => buildCellText(r.answers[q.id])).filter(Boolean)) }
}

const WORDS = new RegExp(`${WORD_CHAR}+(?:['\u2019][\\p{L}\\p{M}]+)*`, 'gu')
/** How long it works before letting the interface draw. */
const SLICE_MS = 30

/**
 * Counts the terms of `forms` (term -> its inflections). A term no document
 * has is left out. Null when `cancelled` says to stop.
 */
export async function countTerms(
  documents: CountedDocument[],
  forms: Record<string, string[]>,
  cancelled: () => boolean = () => false
): Promise<Map<string, TermCount> | null> {
  const words = new Map<string, string[]>() // a form of one word -> its terms
  const phrases = new Map<string, { term: string; re: RegExp }[]>() // first word -> forms of several
  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
    const list = map.get(key)
    if (list) list.push(value)
    else map.set(key, [value])
  }
  for (const [term, list] of Object.entries(forms)) {
    for (const form of new Set(list.map((f) => composed(f).trim().toLowerCase()))) {
      const [first] = form.match(WORDS) ?? []
      if (!first) continue
      if (first === form) push(words, form, term)
      else push(phrases, first, { term, re: new RegExp(wordPatternSource(form, true), 'yiu') })
    }
  }

  const out = new Map<string, TermCount>()
  const lastDocument = new Map<string, number>()
  let since = performance.now()
  for (let d = 0; d < documents.length; d++) {
    const { name, texts } = documents[d]
    // Where each term's last occurrence ends, so a term's forms don't count twice.
    for (const raw of texts) {
      const text = composed(raw)
      const ends = new Map<string, number>()
      const found = (term: string, start: number, end: number): void => {
        if (start < (ends.get(term) ?? 0)) return
        ends.set(term, end)
        let count = out.get(term)
        if (!count) out.set(term, (count = { occurrences: 0, documents: 0, first: { name, text, start, end } }))
        count.occurrences++
        if (lastDocument.get(term) !== d) {
          lastDocument.set(term, d)
          count.documents++
        }
      }
      let seen = 0
      for (const m of text.matchAll(WORDS)) {
        const word = m[0].toLowerCase()
        for (const term of words.get(word) ?? []) found(term, m.index!, m.index! + m[0].length)
        for (const { term, re } of phrases.get(word) ?? []) {
          re.lastIndex = m.index!
          const hit = re.exec(text)
          if (hit) found(term, hit.index, hit.index + hit[0].length)
        }
        if (++seen % 2000 === 0 && performance.now() - since > SLICE_MS) {
          await new Promise((resolve) => setTimeout(resolve))
          if (cancelled()) return null
          since = performance.now()
        }
      }
    }
    if (performance.now() - since > SLICE_MS) {
      await new Promise((resolve) => setTimeout(resolve))
      if (cancelled()) return null
      since = performance.now()
    }
  }
  return cancelled() ? null : out
}
