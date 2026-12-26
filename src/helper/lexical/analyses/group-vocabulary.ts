/**
 * The vocabulary characteristic of each group: for every word, how often a
 * group uses it against how often all the others do, with Dunning's
 * log-likelihood (G²) on occurrences.
 *
 * The test takes every occurrence as independent, and speech is not: one
 * person who keeps saying a word makes it look like the group's. So each word
 * comes with how many people (or texts) of the group say it. As thousands of
 * words are tested at once, p is corrected for that (Benjamini-Hochberg).
 * A group with too few words gets no numbers at all.
 */
import type { PreparedCorpus } from '../corpus/prepare'
import type { Lexicon } from '../corpus/lexicon'
import { dunningLogLikelihood } from './keyword-associations'

/** The groups of each text, and whose text it is. A text with none is left out. */
export type TextGroupsOf = Record<string, { groups: string[]; who: string }>

export interface GroupTerm {
  term: string
  /** G² with a sign: positive when the group uses the word more than the others do. */
  g2: number
  /** Corrected for the number of comparisons. */
  p: number
  inGroup: number
  inOthers: number
  /** Occurrences the group would have if it used the word as everyone does. */
  expected: number
  /** How many times more (or less, when negative), as a base-2 logarithm. */
  logRatio: number
  /** People or texts of the group that use the word. */
  who: number
}

export interface GroupVocabulary {
  group: string
  /** Occurrences of every word the group says, and people or texts in it. */
  words: number
  otherWords: number
  who: number
  tooSmall: boolean
  more: GroupTerm[]
  less: GroupTerm[]
}

export interface GroupVocabularyOptions {
  groups: string[]
  of: TextGroupsOf
  minFreq: number
  minGroupWords: number
  topN: number
  useLemmas: boolean
  activeOnly: boolean
}

export type GroupVocabularyResult =
  | { groups: GroupVocabulary[]; terms: number; comparisons: number; forms: Record<string, string[]> }
  | { error: 'no-groups' | 'no-vocabulary' }

/** The probability of a chi-square with one degree of freedom at least this large. */
export function chiSquareP(g2: number): number {
  if (!(g2 > 0)) return 1
  const z = Math.sqrt(g2 / 2)
  const t = 1 / (1 + 0.5 * z)
  const poly = [-1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223, 0.17087277]
  return Math.min(1, t * Math.exp(-z * z + poly.reduceRight((sum, k) => sum * t + k, 0)))
}

/** Benjamini-Hochberg: of the words below 0.05, at most one in twenty is expected to be chance. */
export function correctedP(ps: number[]): number[] {
  const order = ps.map((_, i) => i).sort((a, b) => ps[b] - ps[a])
  const out = new Array<number>(ps.length)
  let least = 1
  order.forEach((i, k) => {
    least = Math.min(least, (ps[i] * ps.length) / (ps.length - k))
    out[i] = least
  })
  return out
}

export function groupVocabulary(c: PreparedCorpus, lex: Lexicon, o: GroupVocabularyOptions): GroupVocabularyResult {
  const index = new Map(o.groups.map((g, i) => [g, i]))
  const unitGroups = c.units.map((u) => [...new Set((o.of[u.id]?.groups ?? []).flatMap((g) => index.get(g) ?? []))])
  const size = o.groups.length

  // Each form's word, or -1 when it is not counted.
  const ids = new Map<string, number>()
  const words: string[] = []
  const wordOf = Array.from(c.forms, (form, f) => {
    const lemma = c.lemmas[c.formLemma[f]]
    if (o.activeOnly && (c.formAct[f] !== 1 || lex.isStopwordLike(form) || lex.isEnglishOnly(form, lemma))) return -1
    const word = o.useLemmas ? lemma : form
    if (o.activeOnly && lex.isStopwordLike(word)) return -1
    let id = ids.get(word)
    if (id === undefined) { ids.set(word, (id = words.length)); words.push(word) }
    return id
  })

  // Everything is counted over the texts that are in some group.
  const groupWords = new Array<number>(size).fill(0)
  const groupWho = o.groups.map(() => new Set<string>())
  const counts = o.groups.map(() => new Map<number, number>())
  const sayers = o.groups.map(() => new Map<number, Set<string>>())
  const totals = new Map<number, number>()
  let allWords = 0
  for (let s = 0; s < c.uceUnit.length; s++) {
    const u = c.uceUnit[s]
    const groups = unitGroups[u]
    if (groups.length === 0) continue
    const { who } = o.of[c.units[u].id]
    const length = c.uceStart[s + 1] - c.uceStart[s]
    allWords += length
    for (const g of groups) { groupWords[g] += length; groupWho[g].add(who) }
    for (let t = c.uceStart[s]; t < c.uceStart[s + 1]; t++) {
      const w = wordOf[c.tokens[t]]
      if (w < 0) continue
      totals.set(w, (totals.get(w) ?? 0) + 1)
      for (const g of groups) {
        counts[g].set(w, (counts[g].get(w) ?? 0) + 1)
        const said = sayers[g].get(w)
        if (said) said.add(who)
        else sayers[g].set(w, new Set([who]))
      }
    }
  }
  const present = o.groups.map((_, g) => g).filter((g) => groupWords[g] > 0)
  if (present.length < 2) return { error: 'no-groups' }
  const vocabulary = [...totals].filter(([, n]) => n >= Math.max(1, Math.round(o.minFreq)))
  if (vocabulary.length === 0) return { error: 'no-vocabulary' }

  const measured = present.map((g) => {
    const mine = groupWords[g]
    const others = allWords - mine
    const tooSmall = mine < o.minGroupWords || others < o.minGroupWords
    const terms = tooSmall ? [] : vocabulary.map(([w, total]): GroupTerm => {
      const inGroup = counts[g].get(w) ?? 0
      const inOthers = total - inGroup
      const g2 = Math.max(0, dunningLogLikelihood(inGroup, mine - inGroup, inOthers, others - inOthers))
      const more = inGroup / mine >= inOthers / others
      return {
        term: words[w], g2: more ? g2 : -g2, p: chiSquareP(g2), inGroup, inOthers, expected: (total * mine) / allWords,
        // Half an occurrence stands for none, so a word only one side uses still has a ratio.
        logRatio: Math.log2(((inGroup || 0.5) / mine) / ((inOthers || 0.5) / others)),
        who: sayers[g].get(w)?.size ?? 0
      }
    })
    return { g, mine, others, tooSmall, terms }
  })
  const tested = measured.flatMap((m) => m.terms)
  correctedP(tested.map((x) => x.p)).forEach((p, i) => { tested[i].p = p })

  const top = Math.max(1, Math.round(o.topN))
  const byStrength = (a: GroupTerm, b: GroupTerm): number => Math.abs(b.g2) - Math.abs(a.g2) || b.inGroup + b.inOthers - a.inGroup - a.inOthers || (a.term < b.term ? -1 : 1)
  const groups = measured.map(({ g, mine, others, tooSmall, terms }): GroupVocabulary => ({
    group: o.groups[g], words: mine, otherWords: others, who: groupWho[g].size, tooSmall,
    more: terms.filter((x) => x.g2 > 0).sort(byStrength).slice(0, top),
    less: terms.filter((x) => x.g2 < 0).sort(byStrength).slice(0, top)
  }))

  // How each word shown is written in the texts, to look for its passages.
  const forms: Record<string, string[]> = {}
  const shown = new Set(groups.flatMap((g) => [...g.more, ...g.less].map((x) => x.term)))
  wordOf.forEach((w, f) => { if (w >= 0 && shown.has(words[w])) (forms[words[w]] ??= []).push(c.forms[f]) })
  return { groups, terms: vocabulary.length, comparisons: tested.length, forms }
}
