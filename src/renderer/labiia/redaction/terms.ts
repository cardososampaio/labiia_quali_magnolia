/** The list of terms: what was pasted into it, how often each one occurs, and
 *  the names the anonymisation of an AI analysis found. */
import { prepareText, unaccented } from '../text-match/prepare'
import { wordPatternSource } from '../text-match/wildcard'
import { eachMatch } from './mask'

export interface Term { text: string; replacement: string }

/** Two spellings that the mask finds alike are one term. */
export const termKey = (s: string): string => unaccented(s).toLowerCase().replace(/\s+/g, ' ').trim()

/** Lines of "term;substitute" (or separated by a tab, as a spreadsheet pastes). */
export function parseTermLines(text: string): Term[] {
  return text.split(/\r\n|\r|\n/).flatMap((line) => {
    const cut = line.search(/[;\t]/)
    const term = (cut < 0 ? line : line.slice(0, cut)).trim()
    return term ? [{ text: term, replacement: cut < 0 ? '' : line.slice(cut + 1).trim() }] : []
  })
}

/** The list with `added` in it: a term already there takes the new substitute. */
export function withTerms(list: readonly Term[], added: readonly Term[]): Term[] {
  const out = new Map(list.map((t) => [termKey(t.text), t]))
  for (const t of added) if (termKey(t.text)) out.set(termKey(t.text), t)
  return [...out.values()]
}

/** A substitute that has the term inside would bring it back. */
export const givesAway = (t: Term): boolean => !!t.replacement && termKey(t.replacement).includes(termKey(t.text))

/** How many times each term (by its key) occurs in the texts, found the way the mask finds it. */
export function countTerms(terms: readonly Term[], texts: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const t of terms) if (termKey(t.text)) counts.set(termKey(t.text), 0)
  if (counts.size === 0) return counts
  const longestFirst = [...counts.keys()].sort((a, b) => b.length - a.length)
  const re = new RegExp(longestFirst.map((t) => wordPatternSource(t, true)).join('|'), 'giu')
  for (const text of texts) {
    eachMatch(re, prepareText(text, unaccented).text, (match) => {
      const key = termKey(match)
      const n = counts.get(key)
      if (n !== undefined) counts.set(key, n + 1)
    })
  }
  return counts
}

export interface FoundName { name: string; substitute: string; kind: 'person' | 'place' | 'organisation' | 'contact' }

const CLASSES = [['PESSOA', 'person'], ['LOCAL', 'place'], ['ORG', 'organisation'], ['CONTATO', 'contact']] as const
const BATCH = 50
/** Spellings of one name the anonymiser numbers apart: [PESSOA_1.2]. */
const SPELLINGS = 5
/** A limit no analysis comes near, so a bad answer can't loop for ever. */
const MOST = 5000

/**
 * The names an analysis replaced, asked of the program a batch of substitutes
 * at a time: a substitute that comes back as itself was never used. The
 * numbering has no gaps, so a batch with nothing ends its class.
 */
export async function anonymisedNames(unanonymize: (texts: string[]) => Promise<string[]>): Promise<FoundName[]> {
  const out: FoundName[] = []
  for (const [marker, kind] of CLASSES) {
    for (let first = 1; first < MOST; first += BATCH) {
      const asked: string[] = []
      for (let n = first; n < first + BATCH; n++) {
        asked.push(`[${marker}_${n}]`)
        for (let v = 2; v <= SPELLINGS; v++) asked.push(`[${marker}_${n}.${v}]`)
      }
      const back = await unanonymize(asked)
      const found = asked.flatMap((substitute, i) => (back[i] && back[i] !== substitute ? [{ name: back[i], substitute, kind }] : []))
      out.push(...found)
      if (found.length === 0) break
    }
  }
  return out
}
