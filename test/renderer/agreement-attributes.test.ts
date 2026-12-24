import { describe, it, expect } from 'vitest'
import { alphaShown, compareAttributes, nominalAlpha, nominalPair, type CoderAttributes } from '../../src/renderer/labiia/agreement/attribute-model'
import { matchDocuments, type CoderProject } from '../../src/renderer/components/Analysis/intercoder/intercoder-model'
import type { QDASet, TagCategory, TextSource } from '../../src/renderer/models/types'
import type { AttributeMeta } from '../../src/renderer/labiia/state/model'
import { subjectKey } from '../../src/renderer/labiia/attributes/subjects'

// Agreement on attributes: each attribute of one value is a nominal variable.

const pairs = (table: number[][]): [string, string][] =>
  table.flatMap((row, i) => row.flatMap((count, j) => Array.from({ length: count }, (): [string, string] => [`c${i}`, `c${j}`])))

describe('the figures', () => {
  it('Cohen’s kappa matches worked examples', () => {
    // 50 items: yes/yes 20, yes/no 5, no/yes 10, no/no 15 → po .70, pe .50, κ .40.
    expect(nominalPair(pairs([[20, 5], [10, 15]])).kappa).toBeCloseTo(0.4, 10)
    // Three categories, 100 items: po = .75; marginals .25 .45 .30 and .30 .45 .25,
    // pe = .075 + .2025 + .075 = .3525; κ = .3975 / .6475.
    const three = nominalPair(pairs([[20, 5, 0], [10, 30, 5], [0, 10, 20]]))
    expect(three.n).toBe(100)
    expect(three.percent).toBeCloseTo(0.7, 10)
    const rows = [25, 45, 30]
    const columns = [30, 45, 25]
    const pe = rows.reduce((s, r, i) => s + (r / 100) * (columns[i] / 100), 0)
    expect(three.kappa).toBeCloseTo((0.7 - pe) / (1 - pe), 10)
  })

  it('Krippendorff’s nominal alpha matches the published example with missing data', () => {
    // Krippendorff (2011), "Computing Krippendorff's Alpha-Reliability":
    // four observers, twelve units, some values missing → nominal α = 0.743.
    const _ = null
    const observers = [
      [1, 2, 3, 3, 2, 1, 4, 1, 2, _, _, _],
      [1, 2, 3, 3, 2, 2, 4, 1, 2, 5, _, 3],
      [_, 3, 3, 3, 2, 3, 4, 2, 2, 5, 1, _],
      [1, 2, 3, 3, 2, 4, 4, 1, 2, 5, 1, _]
    ]
    const units = observers[0].map((__, u) => observers.flatMap((o) => (o[u] === null ? [] : [String(o[u])])))
    expect(nominalAlpha(units)).toBeCloseTo(0.743, 3)
  })

  it('is undefined without variation or without pairs', () => {
    expect(nominalPair([['a', 'a'], ['a', 'a']])).toMatchObject({ percent: 1, kappa: null })
    expect(nominalPair([])).toMatchObject({ n: 0, percent: null, kappa: null })
    expect(nominalAlpha([['a', 'a'], ['a', 'a', 'a']])).toBeNull()
    expect(nominalAlpha([['a'], ['b']])).toBeNull()
  })
})

// ── Projects ──────────────────────────────────────────────────────────

const doc = (guid: string, name: string): TextSource => ({ guid, name, sourceType: 'text', selections: [] })
const category = (guid: string, name: string, type: TagCategory['type'] = 'text'): TagCategory => ({ guid, name, type })
const one: AttributeMeta = { cardinality: 'one' }

/** `values`: by attribute guid, the value of each item (a document or a case guid). */
function attributes(
  categories: TagCategory[], values: Record<string, Record<string, string>>,
  more: Partial<CoderAttributes> & { meta?: Record<string, AttributeMeta> } = {}
): CoderAttributes {
  const cases = more.cases ?? []
  const isCase = new Set(cases.map((c) => c.guid))
  const tags: QDASet[] = []
  for (const [categoryGuid, of] of Object.entries(values)) {
    for (const [item, value] of Object.entries(of)) {
      tags.push({
        guid: `${categoryGuid}-${item}`, name: value, value, categoryGuid,
        memberSourceGuids: isCase.has(item) ? [] : [item], memberCodeGuids: isCase.has(item) ? [item] : []
      })
    }
  }
  return { categories, tags, meta: Object.fromEntries(categories.map((c) => [c.guid, one])), cases, ...more }
}

const project = (id: string, sources: TextSource[], given: CoderAttributes, more: Partial<CoderProject> = {}): CoderProject =>
  ({ id, label: id, fileName: `${id}.qdpx`, filePath: id, codes: [], sources, sourceContents: Object.fromEntries(sources.map((s) => [s.guid, 'x'])), attributes: given, ...more })

const docs = ['d1', 'd2', 'd3', 'd4', 'd5'].map((g) => doc(g, `Entrevista ${g}`))
const compare = (projects: CoderProject[]) => compareAttributes(projects, matchDocuments(projects))
const names = (r: ReturnType<typeof compare>, at = 0) =>
  r.attributes[at].divergences.map((d) => [d.item.name, d.answers.map((a) => (a === undefined ? 'no item' : a === null ? 'empty' : a.absent ?? a.text))])

describe('comparing projects', () => {
  const kind = category('k', 'Tipo')

  it('lists the items answered differently and counts the figures by hand', () => {
    const a = project('A', docs, attributes([kind], { k: { d1: 'sim', d2: 'sim', d3: 'não', d4: 'não', d5: 'sim' } }))
    const b = project('B', docs, attributes([kind], { k: { d1: 'sim', d2: 'não', d3: 'não', d4: 'não' } }))
    const r = compare([a, b])
    const [x] = r.attributes
    expect(x.compared).toBe(4)
    expect(x.incomplete).toBe(1)
    // 4 items: sim/sim 1, sim/não 1, não/não 2 → po .75, pe = .5·.25 + .5·.75 = .5.
    expect(x.pairs[0]).toMatchObject({ n: 4, agree: 3, percent: 0.75 })
    expect(x.pairs[0].kappa).toBeCloseTo(0.5, 10)
    // Values pooled: sim 3, não 5; one discordant unit: α = 1 − 7·2 / (64 − 34).
    expect(x.alpha).toBeCloseTo(1 - 14 / 30, 10)
    expect(alphaShown(r)).toBe(true)
    expect(names(r)).toEqual([['Entrevista d2', ['sim', 'não']], ['Entrevista d5', ['sim', 'empty']]])
  })

  it('matches attributes by id and then by name, and leaves out those of several values', () => {
    const many = category('m', 'Temas')
    const a = project('A', docs, attributes([kind, many], { k: { d1: 'x' }, m: { d1: 'x' } }, { meta: { k: one, m: { cardinality: 'many' } } }))
    const b = project('B', docs, attributes([category('other', ' tipo ')], { other: { d1: 'X' } }))
    const r = compare([a, b])
    expect(r.attributes.map((x) => [x.name, x.compared, x.divergences.length])).toEqual([['Tipo', 1, 0]])
    expect(r.multiValued).toEqual(['Temas'])
  })

  it('compares an attribute that does not say how many values it takes when nothing has more than one', () => {
    const second = category('s', 'Local')
    const both = [kind, second]
    const a = project('A', docs, attributes(both, { k: { d1: 'x' }, s: { d1: 'rua' } }, { meta: {} }))
    const b = project('B', docs, attributes(both, { k: { d1: 'x' }, s: { d1: 'casa' } }, { meta: { s: { cardinality: 'many' } } }))
    const r = compare([a, b])
    expect(r.attributes.map((x) => x.name)).toEqual(['Tipo'])
    expect(r.multiValued).toEqual(['Local'])
  })

  it('treats “not stated” as an answer, and numbers by their value', () => {
    const age = category('n', 'Idade', 'numeric')
    const stated = (item: string): Record<string, AttributeMeta> => ({ n: { cardinality: 'one', absent: { [subjectKey({ kind: 'document', sourceGuid: item })]: 'missing' } } })
    const a = project('A', docs, attributes([age], { n: { d1: '30.0', d3: '41' } }, { meta: stated('d2') }))
    const b = project('B', docs, attributes([age], { n: { d1: '30', d2: '8' } }, { meta: stated('d3') }))
    const r = compare([a, b])
    expect(r.attributes[0].compared).toBe(3)
    expect(r.attributes[0].pairs[0].agree).toBe(1)
    expect(names(r)).toEqual([['Entrevista d2', ['missing', '8']], ['Entrevista d3', ['41', 'missing']]])
  })

  it('does not count a document one project lacks as a difference', () => {
    const a = project('A', docs, attributes([kind], { k: { d1: 'x', d5: 'y' } }))
    const b = project('B', docs.slice(0, 4), attributes([kind], { k: { d1: 'x' } }))
    const r = compare([a, b])
    expect(r.attributes[0]).toMatchObject({ compared: 1, incomplete: 0, divergences: [] })
  })

  it('matches cases and respondents of files that do not share ids', () => {
    const survey = (guid: string, respondents: [string, string, string?][]): TextSource => ({
      guid, name: 'Questionário', sourceType: 'survey', selections: [],
      formatData: { survey: { questions: [], respondents: respondents.map(([id, displayName, rawRespondentId]) => ({ id, displayName, rawRespondentId, answers: {} })) } } as never
    })
    const answers = (source: string, of: Record<string, string>): QDASet[] => Object.entries(of).map(([respondentId, value]) => (
      { guid: `${source}${respondentId}`, name: value, value, categoryGuid: 'k', memberSourceGuids: [], memberCodeGuids: [], memberSurveyRespondents: [{ sourceGuid: source, id: respondentId }] }
    ))
    const given = (source: string, respondents: Record<string, string>, cases: Record<string, string>, list: { guid: string; name: string }[]): CoderAttributes => {
      const made = attributes([kind], { k: cases }, { cases: list })
      return { ...made, tags: [...made.tags, ...answers(source, respondents)] }
    }
    const a = project('A', [survey('s1', [['1', 'Resp 1', 'R-1'], ['2', 'Resp 2', 'R-2']])],
      given('s1', { '1': 'x', '2': 'x' }, { ana: 'x' }, [{ guid: 'ana', name: 'Ana' }]))
    const b = project('B', [survey('s2', [['9', 'Outro nome', 'R-2'], ['8', 'Resp 1', 'R-1']])],
      given('s2', { '9': 'y', '8': 'x' }, { other: 'y' }, [{ guid: 'other', name: 'ANA' }]))
    const r = compare([a, b])
    expect(r.attributes[0].compared).toBe(3)
    expect(names(r)).toEqual([['Questionário · Resp 2', ['x', 'y']], ['Ana', ['x', 'y']]])
  })

  it('limits a coder who takes part in some documents to them, without cases', () => {
    const cases = [{ guid: 'ana', name: 'Ana' }]
    const a = project('A', docs, attributes([kind], { k: { d1: 'x', d2: 'x', ana: 'x' } }, { cases }))
    const b = project('B', docs, attributes([kind], { k: { d1: 'y', d2: 'y', ana: 'y' } }, { cases }), { filePath: null, documents: ['d1'] })
    const r = compare([a, b])
    expect(r.casesLeftOut).toBe(true)
    expect(names(r)).toEqual([['Entrevista d1', ['x', 'y']]])
  })

  it('leaves out a coder whose project says nothing about attributes', () => {
    const a = project('A', docs, attributes([kind], { k: { d1: 'x' } }))
    const b = project('B', docs, undefined as never)
    const r = compare([a, b])
    expect(r.coders.map((c) => c.id)).toEqual(['A'])
    expect(r.without).toEqual(['B'])
    expect(r.attributes).toEqual([])
  })
})
