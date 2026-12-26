import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { Lexicon, type CorpusLanguage } from '../../src/helper/lexical/corpus/lexicon'
import { prepareCorpus } from '../../src/helper/lexical/corpus/prepare'
import { chiSquareP, correctedP, groupVocabulary, type GroupVocabulary, type GroupVocabularyOptions, type GroupTerm } from '../../src/helper/lexical/analyses/group-vocabulary'
import { groupVocabularyBars } from '../../src/helper/lexical/plot/group-vocabulary-figure'
import { runGroupVocabulary } from '../../src/helper/lexical/tests/group-vocabulary'
import { labelsFor } from '../../src/helper/lexical/labels'
import type { LexicalGroups } from '../../src/renderer/models/lexical-api'

const resources = join(__dirname, '..', '..', 'resources', 'lexical')
const lexicons = new Map<CorpusLanguage, Lexicon>()
const lexicon = (l: CorpusLanguage): Lexicon => lexicons.get(l) ?? lexicons.set(l, new Lexicon(l, resources)).get(l)!

/** Three people of the coast and two of the hills. Only the coast says "barco"; one person of the hills says "vinho" all the time. */
const say = (text: string, times: number): string => Array.from({ length: times }, () => text).join(' ')
const TEXTS = [
  { id: 'a', group: ['Litoral'], text: say('O barco saiu cedo e a escola ficou vazia.', 14) },
  { id: 'b', group: ['Litoral'], text: say('Meu barco leva a família para a escola.', 12) },
  { id: 'c', group: ['Litoral'], text: say('A família espera o barco na praia.', 10) },
  { id: 'd', group: ['Serra'], text: say('O vinho da serra é bom e a escola fica longe.', 15) },
  { id: 'e', group: ['Serra'], text: say('A família sobe a serra para ir à escola.', 15) }
]
const OPTIONS: Omit<GroupVocabularyOptions, 'groups' | 'of'> = { minFreq: 3, minGroupWords: 100, topN: 50, useLemmas: true, activeOnly: true }
const groupsOf = (texts: { id: string; group: string[]; who?: string }[]): LexicalGroups => ({
  names: [...new Set(texts.flatMap((x) => x.group))],
  of: Object.fromEntries(texts.filter((x) => x.group.length > 0).map((x) => [x.id, { groups: x.group, who: x.who ?? x.id }])),
  people: true
})
const corpusOf = (texts: { id: string; text: string }[], language: CorpusLanguage = 'pt') =>
  prepareCorpus(texts.map((x) => ({ id: x.id, name: x.id, text: x.text })), lexicon(language), { language, uceSize: 40, segmentCount: 'content' })
function run(texts: { id: string; group: string[]; text: string; who?: string }[] = TEXTS, more: Partial<GroupVocabularyOptions> = {}) {
  const { names, of } = groupsOf(texts)
  const res = groupVocabulary(corpusOf(texts), lexicon('pt'), { groups: names, of, ...OPTIONS, ...more })
  if ('error' in res) throw new Error(res.error)
  return res
}
const group = (all: GroupVocabulary[], name: string): GroupVocabulary => all.find((g) => g.group === name)!
const term = (list: GroupTerm[], word: string): GroupTerm => list.find((x) => x.term === word)!

describe('the vocabulary characteristic of each group', () => {
  it('puts a word only one group uses at the top of it, and of what the other uses less', () => {
    const { groups } = run()
    expect(group(groups, 'Litoral').more[0]).toMatchObject({ term: 'barco', inGroup: 36, inOthers: 0, who: 3 })
    expect(group(groups, 'Litoral').more[0].g2).toBeGreaterThan(0)
    expect(group(groups, 'Serra').less[0]).toMatchObject({ term: 'barco', inGroup: 0, inOthers: 36, who: 0 })
    expect(group(groups, 'Serra').less[0].g2).toBeLessThan(0)
  })

  it('gives the G² of a calculation made apart: 2·Σ O·ln(O/E) over the four cells', () => {
    const { groups } = run()
    for (const g of groups) for (const x of [...g.more, ...g.less]) {
      const table = [[x.inGroup, x.inOthers], [g.words - x.inGroup, g.otherWords - x.inOthers]]
      const rows = table.map((r) => r[0] + r[1])
      const columns = [g.words, g.otherWords]
      const all = g.words + g.otherWords
      let sum = 0
      table.forEach((r, i) => r.forEach((o, j) => { if (o > 0) sum += o * Math.log(o / ((rows[i] * columns[j]) / all)) }))
      expect(Math.abs(x.g2)).toBeCloseTo(2 * sum, 6)
      expect(x.expected).toBeCloseTo((rows[0] * g.words) / all, 8)
    }
  })

  it('says when a word is of one person only', () => {
    expect(term(group(run().groups, 'Serra').more, 'vinho')).toMatchObject({ inGroup: 15, who: 1 })
    // Two texts of the same person are one person.
    const same = TEXTS.map((x) => (x.group[0] === 'Litoral' ? { ...x, who: 'one' } : x))
    expect(group(run(same).groups, 'Litoral')).toMatchObject({ who: 1 })
    expect(term(group(run(same).groups, 'Litoral').more, 'barco').who).toBe(1)
  })

  it('gives a group with too few words no numbers', () => {
    const { groups } = run([...TEXTS, { id: 'f', group: ['Ilha'], text: 'O barco não veio hoje.' }])
    expect(group(groups, 'Ilha')).toMatchObject({ tooSmall: true, more: [], less: [] })
    expect(group(groups, 'Serra').tooSmall).toBe(false)
  })

  it('compares someone in two groups in each with all who are not in it, and leaves out who has no value', () => {
    const both = TEXTS.map((x) => (x.id === 'c' ? { ...x, group: ['Litoral', 'Serra'] } : x))
    const { groups } = run([...both, { id: 'z', group: [], text: say('O trem passou na praça.', 30) }])
    const [coast, hills] = [group(groups, 'Litoral'), group(groups, 'Serra')]
    expect(term(coast.more, 'barco')).toMatchObject({ inGroup: 36, inOthers: 0 })
    expect(term(hills.less, 'barco')).toMatchObject({ inGroup: 10, inOthers: 26 })
    expect(coast.words + coast.otherWords).toBe(hills.words + hills.otherWords)
    expect(groups.flatMap((g) => [...g.more, ...g.less]).some((x) => x.term === 'trem')).toBe(false)
  })

  it('does not compare one group with nothing', () => {
    const { of } = groupsOf(TEXTS.slice(0, 3))
    expect(groupVocabulary(corpusOf(TEXTS.slice(0, 3)), lexicon('pt'), { groups: ['Litoral'], of, ...OPTIONS })).toEqual({ error: 'no-groups' })
  })

  it('tells how each word is written in the texts', () => {
    const texts = [{ ...TEXTS[0], text: say('O barco saiu e os barcos voltaram com a escola.', 20) }, ...TEXTS.slice(3)]
    expect(run(texts).forms.barco.sort()).toEqual(['barco', 'barcos'])
  })
})

describe('p', () => {
  it('is that of a chi-square with one degree of freedom', () => {
    // From the tables: 3.841 → 0.05, 6.635 → 0.01, 10.828 → 0.001.
    expect(chiSquareP(3.841459)).toBeCloseTo(0.05, 5)
    expect(chiSquareP(6.634897)).toBeCloseTo(0.01, 5)
    expect(chiSquareP(10.827566)).toBeCloseTo(0.001, 6)
    expect(chiSquareP(0)).toBe(1)
  })

  it('is corrected for how many words are compared, in the order they came', () => {
    // Worked by hand: 0.01·4/1, 0.02·4/2, 0.03·4/3 and 0.5·4/4, each no larger than the next.
    const out = correctedP([0.5, 0.01, 0.03, 0.02])
    ;[0.5, 0.04, 0.04, 0.04].forEach((p, i) => expect(out[i]).toBeCloseTo(p, 10))
  })
})

describe('what comes out of it', () => {
  const files = async (language: CorpusLanguage, groups = groupsOf(TEXTS), params = {}) => {
    const c = corpusOf(TEXTS, language)
    const out = await runGroupVocabulary({
      language, groups, key: 'k', resourcesDir: resources, params: { min_group_words: 100, ...params },
      worker: async (req: { options: GroupVocabularyOptions; people: boolean }) => {
        const res = groupVocabulary(c, lexicon(language), req.options)
        return 'error' in res ? res : { ...res, figure: groupVocabularyBars(res.groups, req.people, language) }
      }
    } as never)
    return { out, text: (name: string) => Buffer.from(out.files!.find((f) => f.name === name)!.data!, 'base64').toString('utf-8') }
  }

  it('is written in the language of the corpus, figure and table', async () => {
    for (const language of ['pt', 'en', 'es'] as const) {
      const L = labelsFor(language).groupVocabulary
      const { text } = await files(language)
      expect(JSON.parse(text('group_vocabulary_bars.json')).title).toBe(L.title)
      expect(text('group_vocabulary.csv').split('\n')[0]).toBe(L.columnsPeople.join(';'))
      expect(text('group_sizes.csv')).toContain(L.people)
    }
  })

  it('keeps a name with the separator in one cell', async () => {
    const odd = groupsOf(TEXTS.map((x) => ({ ...x, group: x.group.map((g) => (g === 'Serra' ? 'Serra; "alta"' : g)) })))
    const { text } = await files('pt', odd)
    expect(text('group_vocabulary.csv')).toContain('"Serra; ""alta""";mais;1;')
  })

  it('warns beside a word that is of one person', async () => {
    const line = (await files('pt')).text('group_vocabulary.csv').split('\n').find((l) => l.startsWith('Serra;mais') && l.includes(';vinho;'))!
    expect(line.endsWith(labelsFor('pt').groupVocabulary.onePerson)).toBe(true)
  })

  it('draws only what is unlikely to be chance', async () => {
    const { groups } = run()
    const drawn = groupVocabularyBars(groups, true).panels.flatMap((p) => ('bars' in p ? p.bars.map((b) => b.label) : []))
    const chance = groups.flatMap((g) => [...g.more, ...g.less]).filter((x) => x.p >= 0.05).map((x) => x.term)
    const clear = new Set(groups.flatMap((g) => [...g.more, ...g.less]).filter((x) => x.p < 0.05).map((x) => x.term))
    expect(drawn).toContain('barco')
    expect(drawn.filter((w) => chance.includes(w) && !clear.has(w))).toEqual([])
  })

  it('gives the two panels of a group one scale, and no place to a group with too little text', () => {
    const { groups } = run([...TEXTS, { id: 'f', group: ['Ilha'], text: 'O barco não veio hoje.' }])
    const { panels, rows } = groupVocabularyBars(groups, true)
    expect(rows).toBe(2)
    expect(JSON.stringify(panels)).not.toContain('Ilha')
    for (let i = 0; i < panels.length; i += 2) {
      const [more, less] = [panels[i], panels[i + 1]]
      if ('bars' in more && 'bars' in less) expect(more.xmax).toBe(less.xmax)
    }
  })

  it('asks for two groups', async () => {
    expect((await files('pt', groupsOf(TEXTS.slice(0, 3)))).out).toEqual({ error: 'no-groups' })
  })
})
