import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { similarTerms } from '../../src/helper/similar-terms'
import { countTerms, searchedDocument, type CountedDocument } from '../../src/renderer/labiia/similar-terms/count'
import { exampleOf, senseViews, termsSearch, typedTerms } from '../../src/renderer/labiia/similar-terms/model'
import { conditionMatcher, matchFields, type TextCondition } from '../../src/renderer/labiia/text-match'
import { describeText } from '../../src/renderer/labiia/text-match/describe'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import type { TextSource } from '../../src/renderer/models/types'

const resources = join(__dirname, '../../resources/lexical')

const source = (guid: string, text: string): TextSource =>
  ({ guid, name: guid, plainTextContent: text, selections: [] }) as unknown as TextSource

const sources = [
  source('a', 'Sinto uma fadiga enorme. As fadigas voltam e eu fico CANSADA.'),
  source('b', 'Muito esgotamento, e o mal-estar não passa. Cansaço.'),
  source('c', 'Nada a declarar sobre o fadigado.')
]
const documents = sources.map((s) => searchedDocument(s, undefined))

describe('typedTerms', () => {
  it('splits on commas and semicolons, keeping expressions whole', () => {
    expect(typedTerms(' cansaço,fadiga ; falta  de reconhecimento,, cansaço')).toEqual(['cansaço', 'fadiga', 'falta de reconhecimento'])
    expect(typedTerms('  ')).toEqual([])
  })
})

describe('countTerms', () => {
  it('counts whole words of any inflection, occurrences and documents', async () => {
    const counts = (await countTerms(documents, { fadiga: ['fadiga', 'fadigas'], cansado: ['cansado', 'cansada'], 'mal-estar': ['mal-estar'], sono: ['sono'] }))!
    expect(counts.get('fadiga')).toMatchObject({ occurrences: 2, documents: 1 })
    expect(counts.get('cansado')).toMatchObject({ occurrences: 1, documents: 1 })
    expect(counts.get('mal-estar')).toMatchObject({ occurrences: 1, documents: 1 })
    expect(counts.has('sono')).toBe(false)
    expect(exampleOf(counts.get('mal-estar')!.first)).toEqual({ before: 'Muito esgotamento, e o ', match: 'mal-estar', after: ' não passa. Cansaço.' })
  })

  it('finds an expression of several words across a line break, once', async () => {
    const counts = (await countTerms([{ name: 'x', texts: ['lavagem de\ndinheiro e lavagem de louça'] }], { 'lavagem de dinheiro': ['lavagem de dinheiro'] }))!
    expect(counts.get('lavagem de dinheiro')).toMatchObject({ occurrences: 1, documents: 1 })
  })

  it('reads only the open answers of a survey', async () => {
    const survey = {
      guid: 's', name: 's', selections: [], plainTextContent: 'fadiga',
      formatData: { survey: { questions: [{ id: 'q', type: 'open-ended' }, { id: 'n', type: 'single-choice' }], respondents: [{ id: 'r', answers: { q: 'muita fadiga', n: 'fadiga' } }] } }
    } as unknown as TextSource
    const counts = (await countTerms([searchedDocument(survey, 'fadiga')], { fadiga: ['fadiga'] }))!
    expect(counts.get('fadiga')!.occurrences).toBe(1)
  })

  it('gives nothing once cancelled', async () => {
    expect(await countTerms(documents, { fadiga: ['fadiga'] }, () => true)).toBeNull()
  })

  it('goes through 1,000 documents letting the interface in', async () => {
    const answer = similarTerms('pt', ['cansaço', 'medo'], resources)
    const sentence = 'Eu sinto muito cansaço e um certo pavor quando chega o fim do expediente na escola. '
    const many: CountedDocument[] = Array.from({ length: 1000 }, (_, i) => ({ name: String(i), texts: [sentence.repeat(120)] }))
    let turns = 0
    const tick = setInterval(() => turns++, 5)
    const started = performance.now()
    const counts = (await countTerms(many, answer.forms))!
    clearInterval(tick)
    console.log(`counted ${Object.keys(answer.forms).length} terms in ${(many[0].texts[0].length * 1000 / 1e6).toFixed(1)} MB in ${Math.round(performance.now() - started)} ms`)
    expect(counts.get('pavor')).toMatchObject({ occurrences: 120_000, documents: 1000 })
    expect(turns).toBeGreaterThan(0)
  }, 120_000)
})

describe('a search for similar terms', () => {
  const answer = similarTerms('pt', ['cansaço'], resources)
  const { searchText, fields } = termsSearch(answer, ['cansaço', 'fadiga', 'cansado'])
  const condition: TextCondition = { type: 'text', searchText, ...matchFields(fields) }

  it('puts first the senses the documents have, without ticking opposites', async () => {
    const counts = (await countTerms(documents, answer.forms))!
    const [first] = senseViews(answer, counts)
    expect(first.present.synonyms).toEqual(expect.arrayContaining(['fadiga', 'esgotamento']))
    expect(first.present.synonyms![0]).toBe('fadiga')
    expect(first.absent).toContain('estafa')
    expect(first.occurrences).toBeGreaterThan(0)
  })

  it('keeps the terms and their inflections when saved and opened again', () => {
    const saved = JSON.parse(JSON.stringify(condition)) as TextCondition
    expect(saved).toEqual(condition)
    expect(matchFields(saved)).toMatchObject({ mode: 'lemma', language: 'pt', terms: ['cansaço', 'fadiga', 'cansado'] })
    expect(saved.forms).toEqual(expect.arrayContaining(['cansaços', 'fadigas', 'cansada']))
    const found = executeQuery({ documentFilter: {}, codeCondition: saved }, sources, {}, [], [])
    expect(found.map((r) => r.matchedForm)).toEqual(['fadiga', 'fadigas', 'CANSADA', 'Cansaço'])
    expect(conditionMatcher(saved)!.spans('nada').length).toBe(0)
  })

  it('names the terms in the query, and only says how many when there are too many', () => {
    expect(describeText(condition)).toContain('"cansaço", "fadiga", "cansado"')
    const long = { ...condition, terms: Array.from({ length: 20 }, (_, i) => `t${i}`) }
    expect(describeText(long)).toContain('"t11"')
    expect(describeText(long)).not.toContain('"t12"')
    expect(describeText(long)).toContain('8')
  })

  it('leaves a search of another way without the terms', () => {
    expect(matchFields({ ...fields, mode: 'wildcard' })).toEqual({ mode: 'wildcard' })
  })
})
