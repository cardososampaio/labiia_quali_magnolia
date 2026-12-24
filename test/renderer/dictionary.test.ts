import { describe, it, expect, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import type { AnalysisInitData, PlainTextSelection } from '../../src/renderer/models/types'
import { documentFilterFromConfig } from '../../src/renderer/components/Analysis/documents-filter'
import { DictionaryFileError, dictionaryFromJson, dictionaryFromRows, takeCategories } from '../../src/renderer/labiia/dictionary/import-file'
import { newCategory, readCategory, type Dictionary, type DictionaryOptions } from '../../src/renderer/labiia/dictionary/model'
import { readDocuments, type ReadingOptions } from '../../src/renderer/labiia/dictionary/reading'
import { matrixRows, runDictionary, signatureOf, termRows, type Decisions } from '../../src/renderer/labiia/dictionary/run'

// The counts below were made by hand from the texts written here.

const OPTIONS: DictionaryOptions = { ignoreAccents: false, longestOnly: false }
const everything = documentFilterFromConfig(undefined)
const dict = (terms: Record<string, string>): Dictionary => ({ categories: Object.entries(terms).map(([name, t]) => ({ id: name, name, terms: t })) })
const project = (texts: Record<string, string>, types: Record<string, string> = {}): AnalysisInitData => ({
  toolType: 'dictionary', theme: 'light', codes: [], tags: [], categories: [], tagMembers: {}, sourceSelections: {},
  sources: Object.keys(texts).map((guid) => ({ guid, name: guid, sourceType: types[guid] ?? 'text' })), sourceContents: texts
}) as unknown as AnalysisInitData
const run = (data: AnalysisInitData, dictionary: Dictionary, options: Partial<DictionaryOptions> = {}, reading: Partial<ReadingOptions> = {}) =>
  runDictionary(readDocuments(data, everything, { unit: 'document', ...reading }), dictionary, { ...OPTIONS, ...options })
/** What is found of `terms` in `text`, as written there. */
const found = (text: string, terms: string, options: Partial<DictionaryOptions> = {}, type = 'text'): string[] =>
  run(project({ T: text }, { T: type }), dict({ C: terms }), options).occurrences.map((o) => o.match)

describe('what a term finds', () => {
  it('whole words, without capitals, in Portuguese, Spanish and English', () => {
    expect(found('Urna, URNA e urnas. A minha urna1 é outra urna.', 'urna')).toEqual(['Urna', 'URNA', 'urna'])
    expect(found('El año pasado; un ano. Los años.', 'año')).toEqual(['año'])
    expect(found('Trust in the Government and trustees.', 'trust\ngovernment')).toEqual(['Trust', 'Government'])
  })

  it('accents count unless they are ignored', () => {
    expect(found('política politica POLÍTICA', 'política')).toEqual(['política', 'POLÍTICA'])
    expect(found('política politica', 'politica', { ignoreAccents: true })).toEqual(['política', 'politica'])
    expect(found('un ano y un año', 'ano', { ignoreAccents: true })).toEqual(['ano', 'año'])
    // An accent typed apart from its letter is the same accent.
    expect(found('poli\u0301tica', 'política')).toEqual(['poli\u0301tica'])
  })

  it('an asterisk is any letters, at the end, at the start or in the middle', () => {
    expect(found('política, políticos, polícia, geopolítica', 'polít*')).toEqual(['política', 'políticos'])
    expect(found('política e geopolítica', '*política')).toEqual(['política', 'geopolítica'])
    expect(found('desinformação informação desinflação', 'des*ção')).toEqual(['desinformação', 'desinflação'])
    expect(found('redes sociais, rede social, redes elétricas', 'rede* socia*')).toEqual(['redes sociais', 'rede social'])
    expect(found('aba', 'ab*ba')).toEqual([])
  })

  it('the apostrophe is part of the word, whichever way it is typed, and the possessive hides nothing', () => {
    expect(found("They don’t know. I don't. Don is here.", "don't")).toEqual(['don’t', "don't"])
    expect(found("The government's plan, the governments' plan.", 'government')).toEqual(['government'])
    expect(found("The local government's plan", 'local government')).toEqual(['local government'])
    expect(found("copo d'água", 'água')).toEqual([])
    expect(found("copo d'água", "d'água")).toEqual(["d'água"])
  })

  it('an expression has its words together, over a line break but not over punctuation, a blank line or another word', () => {
    expect(found('redes  sociais', 'redes sociais')).toEqual(['redes  sociais'])
    for (const line of ['\n', '\r\n', ' \n ']) expect(found(`redes${line}sociais`, 'redes sociais')).toHaveLength(1)
    for (const text of ['redes, sociais', 'redes\n\nsociais', 'redes\r\n\r\nsociais', 'redes muito sociais', 'redes 2 sociais']) expect(found(text, 'redes sociais')).toEqual([])
  })

  it('a hyphen tells expressions apart, and each side is still a word', () => {
    expect(found('pré-escola e pré escola', 'pré-escola')).toEqual(['pré-escola'])
    expect(found('pré-escola e pré escola', 'pré escola')).toEqual(['pré escola'])
    expect(found('pré-escola', 'escola')).toEqual(['escola'])
  })

  it('characters that cannot be seen do not hide a word, nor do the marks of bold', () => {
    expect(found('demo\u00ADcracia', 'democracia')).toEqual(['demo\u00ADcracia'])
    expect(found('**redes** sociais', 'redes sociais', {}, 'markdown')).toEqual(['redes** sociais'])
    expect(found('Straße', 'strasse')).toEqual(['Straße'])
  })

  it('says which terms cannot be searched', () => {
    expect(readCategory({ terms: 'bom, dia\n**\nsim; * *\n"entre aspas"' }, false)).toMatchObject({
      problems: [{ form: 'bom, dia', problem: 'punctuation' }, { form: '**', problem: 'onlyWildcard' }, { form: '* *', problem: 'onlyWildcard' }]
    })
    expect(found('entre aspas', '"entre aspas"')).toEqual(['entre aspas'])
  })
})

describe('counting', () => {
  it('the variants of a term are one term, and in one place it counts once', () => {
    const { occurrences } = run(project({ T: 'IA e inteligência artificial' }), dict({ C: 'inteligência artificial; IA; inteligência; artificial' }))
    expect(occurrences.map((o) => o.match)).toEqual(['IA', 'inteligência artificial'])
    // The same term on two lines is one.
    expect(run(project({ T: 'voto' }), dict({ C: 'voto\nVoto; votar\nvoto' })).occurrences).toHaveLength(1)
  })

  it('a term inside another counts too, or only the longest does', () => {
    const data = project({ T: 'democracia digital e democracia' })
    const d = dict({ Regime: 'democracia', Rede: 'democracia digital\ndigital' })
    expect(run(data, d).occurrences.map((o) => o.match)).toEqual(['democracia', 'democracia digital', 'digital', 'democracia'])
    expect(run(data, d, { longestOnly: true }).occurrences.map((o) => o.match)).toEqual(['democracia digital', 'democracia'])
    // The very same words in two categories belong to both.
    expect(run(data, dict({ A: 'democracia', B: 'democracia' }), { longestOnly: true }).occurrences).toHaveLength(4)
  })

  it('gives occurrences, different terms, words and totals per text, less what was excluded', () => {
    const result = run(project({ A: 'urna urna voto', B: 'nada aqui', C: 'voto' }), dict({ Eleição: 'urna\nvoto\nturno', Vazia: '' }))
    expect(result.categories.map((c) => c.name)).toEqual(['Eleição'])
    const rows = (d: Decisions) => matrixRows(result, d).map((r) => [r.label, r.words, r.cells[0].kept, r.cells[0].terms, r.total.found])
    expect(rows({})).toEqual([['A', 3, 3, 2, 3], ['B', 2, 0, 0, 0], ['C', 1, 1, 1, 1]])
    const [first, second] = result.occurrences
    expect(rows({ [first.key]: 'excluded', [second.key]: 'excluded' })[0]).toEqual(['A', 3, 1, 1, 3])
    expect(termRows(result, { [first.key]: 'excluded' }).map((r) => [r.term, r.found, r.kept, r.units])).toEqual([['urna', 2, 1, 1], ['voto', 2, 2, 2], ['turno', 0, 0, 0]])
  })

  it('places are counted in characters, as passages are, even after an emoji', () => {
    const [o] = run(project({ T: '😀😀 a escola' }), dict({ C: 'escola' })).occurrences
    expect([o.start, o.end]).toEqual([5, 11])
  })
})

describe('the review', () => {
  it('goes on being of the same places after another term is added or the text of another document changes', () => {
    const before = run(project({ A: 'urna voto urna' }), dict({ C: 'urna' }))
    const decisions: Decisions = { [before.occurrences[1].key]: 'excluded' }
    const after = run(project({ B: 'urna', A: 'urna voto urna' }), dict({ C: 'voto\nurna' }))
    expect(after.occurrences.filter((o) => decisions[o.key]).map((o) => [o.sourceGuid, o.start])).toEqual([['A', 10]])
    // Not of a place whose text is another now.
    const edited = run(project({ A: 'urna voto mesa urna' }), dict({ C: 'urna' }))
    expect(edited.occurrences.filter((o) => decisions[o.key])).toEqual([])
  })

  it('a result knows when the texts, the terms or the options are no longer its own', () => {
    const reading = (text: string) => readDocuments(project({ A: text }), everything, { unit: 'document' })
    const sign = (text: string, terms = 'urna', options = OPTIONS) => signatureOf(reading(text), dict({ C: terms }), options)
    expect(sign('urna')).toBe(sign('urna'))
    for (const other of [sign('urna.'), sign('urna', 'urnas'), sign('urna', 'urna', { ...OPTIONS, ignoreAccents: true })]) expect(other).not.toBe(sign('urna'))
    // A long text is not read again each time, but a change in it is seen.
    const long = 'palavra '.repeat(2000)
    expect(sign(long)).not.toBe(sign(`${long}x`))
  })
})

describe('what is read', () => {
  const TALK = 'Ana: a escola 😀 fechou.\nMod: que escola?\nBia: a escola da vila.'
  const at = (text: string): [number, number] => { const i = [...TALK.slice(0, TALK.indexOf(text))].length; return [i, i + [...text].length] }
  const sel = ([start, end]: [number, number], code: string, surveyCell?: { respondentId: string; questionId: string }): PlainTextSelection =>
    ({ guid: `${code}${start}`, startPosition: start, endPosition: end, codings: [{ guid: `${code}${start}c`, codeGuid: code }], ...(surveyCell ? { surveyCell } : {}) }) as PlainTextSelection
  const data = {
    ...project({ G: TALK, S: '', E: '  ' }, { S: 'survey' }),
    surveyCodableCells: { S: [
      { respondentId: 'r1', questionId: 'q1', text: 'a escola' }, { respondentId: 'r1', questionId: 'q2', text: 'é boa' }, { respondentId: 'r2', questionId: 'q1', text: 'escola escola' }
    ] },
    surveyEntityLabels: { S: { respondents: { r1: 'Um' }, questions: { q1: 'O quê?' } } },
    labiia: {
      cases: [
        { codeGuid: 'ANA', name: 'Ana', role: 'participant', aliases: [], wholeSourceGuids: [] },
        { codeGuid: 'BIA', name: 'Bia', role: 'participant', aliases: [], wholeSourceGuids: [] },
        { codeGuid: 'MOD', name: 'Moderação', role: 'moderator', aliases: [], wholeSourceGuids: [] }
      ],
      caseSelections: { G: [sel(at('a escola 😀 fechou.'), 'ANA'), sel(at('que escola?'), 'MOD'), sel(at('a escola da vila.'), 'BIA')] },
      codeTagMembers: {}, attributeMeta: {}
    }
  } as unknown as AnalysisInitData
  const escola = dict({ C: 'escola' })
  const rows = (reading: Partial<ReadingOptions>, filter = everything) => {
    const result = runDictionary(readDocuments(data, filter, { unit: 'document', ...reading }), escola, OPTIONS)
    return { rows: matrixRows(result, {}).map((r) => [r.label, r.words, r.total.found]), result }
  }

  it('documents, with every answer of a spreadsheet in its own; an empty one is told apart', () => {
    const { rows: found, result } = rows({})
    expect(found).toEqual([['G', 12, 3], ['S', 6, 3]])
    expect(result.reading.skipped).toBe(1)
    // An expression never goes from one answer to the next.
    expect(runDictionary(result.reading, dict({ C: 'escola é' }), OPTIONS).occurrences).toEqual([])
  })

  it('each row of a spreadsheet', () => {
    expect(rows({ unit: 'respondent' }).rows).toEqual([['G', 12, 3], ['S · Um', 4, 1], ['S · r2', 2, 2]])
  })

  it('each case, by what it says, with the places still those of the document', () => {
    const { rows: found, result } = rows({ unit: 'case' })
    expect(found).toEqual([['Ana', 3, 1], ['Bia', 4, 1], ['Moderação', 2, 1]])
    const chars = [...TALK]
    expect(result.occurrences.map((o) => chars.slice(o.start, o.end).join(''))).toEqual(['escola', 'escola', 'escola'])
    expect(rows({ unit: 'case', participantsOnly: true }).rows.map((r) => r[0])).toEqual(['Ana', 'Bia'])
  })

  it('only what participants say, or without the labels', () => {
    expect(rows({ participantsOnly: true }).rows).toEqual([['G', 7, 2]])
    // A conversation is told by names that come back.
    const talk = project({ T: 'Escola: oi.\nAna: a escola?\nEscola: sim.\nAna: a escola.\nEscola: tchau.\nAna: tchau.\n' })
    const count = (ignoreLabels: boolean) => matrixRows(run(talk, escola, {}, { ignoreLabels }), {}).map((r) => [r.words, r.total.found])
    expect(count(false)).toEqual([[14, 5]])
    expect(count(true)).toEqual([[8, 2]])
  })

  it('only the documents and the speech the filter leaves', () => {
    expect(rows({}, { ...everything, sourceGuids: ['S'] }).rows).toEqual([['S', 6, 3]])
    const bia = { ...everything, sourceGuids: ['G'], caseScope: { G: { cases: ['BIA'], owners: [] } } } as never
    expect(rows({}, bia).rows).toEqual([['G', 4, 1]])
  })
})

describe('a dictionary from a file', () => {
  const plain = (d: { categories: { name: string; terms: string }[] }) => d.categories.map((c) => [c.name, c.terms.split('\n')])

  it('reads the headings in the three languages, a variant per line or several in a cell', () => {
    for (const [category, term, variant] of [['Categoria', 'Termo', 'Variante'], ['categoría', 'TÉRMINO', 'variantes'], ['Category', 'term', 'Variant'], ['category_name', 'canonical', 'variant']]) {
      const read = dictionaryFromRows([[category, term, variant], ['Saúde', 'SUS', 'sistema único de saúde'], ['saúde', 'sus', 'saúde pública; posto'], ['', '', ''], ['Escola', 'aula', '']])
      expect(plain(read)).toEqual([['Saúde', ['SUS; sistema único de saúde; saúde pública; posto']], ['Escola', ['aula']]])
      expect(read.namesSearched).toBe(1)
    }
  })

  it('tells the lines it cannot use by their number, and files that are not dictionaries', () => {
    const read = dictionaryFromRows([[''], ['categoria', 'termo'], ['', 'voto'], ['Eleição', ''], ['Eleição', 'urna']])
    expect(read.problems).toEqual([{ line: 3, problem: 'noCategory' }, { line: 4, problem: 'noTerm' }])
    expect(plain(read)).toEqual([['Eleição', ['urna']]])
    expect(() => dictionaryFromRows([['nome', 'idade'], ['Ana', '3']])).toThrow(DictionaryFileError)
    expect(() => dictionaryFromRows([])).toThrow(DictionaryFileError)
    expect(() => dictionaryFromJson('{"a": 1}')).toThrow(DictionaryFileError)
  })

  it('reads the JSON of other versions', () => {
    const file = { schemaVersion: 1, categories: [{ id: 'c', name: 'Eleição', entries: [{ id: 'e', canonical: 'urna', variants: [{ id: 'v', rawText: 'urna' }, { id: 'w', rawText: 'urnas' }] }] }] }
    const read = dictionaryFromJson(JSON.stringify(file))
    expect(plain(read)).toEqual([['Eleição', ['urna; urnas']]])
    expect(read.namesSearched).toBe(0)
  })

  it('takes the place of the dictionary or joins it, and a category of the same name keeps its review', () => {
    const current: Dictionary = { categories: [{ id: 'old', name: 'Saúde', terms: 'SUS' }, { id: 'other', name: 'Outra', terms: 'x' }] }
    const read = [newCategory('saúde', 'posto'), newCategory('Nova', 'y')]
    expect(takeCategories(current, read, 'replace').categories.map((c) => [c.name, c.terms, c.id === 'old'])).toEqual([['saúde', 'posto', true], ['Nova', 'y', false]])
    expect(takeCategories(current, read, 'add').categories.map((c) => [c.name, c.terms])).toEqual([['Saúde', 'SUS\nposto'], ['Outra', 'x'], ['Nova', 'y']])
  })
})
