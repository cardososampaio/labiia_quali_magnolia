import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import type { AnalysisInitData } from '../../src/renderer/models/types'
import * as before from './fixtures/lexical-units-before'
import {
  caseUnits,
  documentUnits,
  lexicalUnitOf,
  lexicalUnitOptions,
  rowsWithoutText,
  tableUnitFor,
  unitsSignature
} from '../../src/renderer/components/Lexical/lexical-units'
import { buildUnits } from '../../src/renderer/labiia/units'
import { corpusText, toIramuteq } from '../../src/renderer/labiia/tabular-import/iramuteq-export'
import { corpusKey } from '../../src/helper/lexical/corpus/cache'
import { docVariable } from '../../src/helper/lexical/analyses/chd'
const emptyDocumentFilter = () => ({ sourceGuids: [], tagGuids: [], tagExcludeGuids: [] })

const cell = (respondentId: string, questionId: string, text: string) => ({ respondentId, questionId, text })

const data = {
  sources: [
    { guid: 'D', name: 'Entrevista.txt', sourceType: 'text' },
    { guid: 'S', name: 'Pesquisa Água.csv', sourceType: 'survey' },
    { guid: 'T', name: 'Outra.csv', sourceType: 'survey' }
  ],
  folders: [{ guid: 'F', name: 'São Paulo', parentGuid: null }],
  sourceFolder: { D: 'F' },
  categories: [{ guid: 'CID', name: 'Cidade', type: 'text' }, { guid: 'CID2', name: 'cidade!', type: 'text' }],
  tags: [
    { guid: 'sp', name: 'x', categoryGuid: 'CID', value: 'São Paulo' }, { guid: 'sp2', name: 'y', categoryGuid: 'CID', value: 'Sao Paulo' },
    { guid: 'rj', name: 'z', categoryGuid: 'CID2', value: 'Rio de Janeiro*' }
  ],
  tagMembers: { sp: ['D', 'S'] },
  respondentTagMembers: { sp2: [{ sourceGuid: 'S', id: 'r2' }], rj: [{ sourceGuid: 'S', id: 'r1' }] },
  sourceContents: { D: 'Uma entrevista.\n**** *nao_eh variável\n  -*nem tema\nfim **** no meio.', S: '', T: '' },
  surveyCodableCells: {
    S: [cell('r1', 'q1', 'água ruim 😀'), cell('r1', 'q2', 'muito cara'), cell('r2', 'q1', 'boa'), cell('r3', 'q1', '   ')],
    T: [cell('a', 'q1', 'primeiro'), cell('b', 'q1', 'segundo')]
  },
  // r4 answered nothing: no cell at all.
  surveyEntityLabels: {
    S: { respondents: { r1: 'Ana', r2: 'Ana', r3: 'Bia', r4: 'Caio' }, questions: { q1: 'O quê?', q2: 'Por quê?' } },
    T: { respondents: { a: 'A', b: 'B' }, questions: { q1: 'O quê?' } }
  },
  sourceSelections: {}
} as unknown as AnalysisInitData

const ALL = ['D', 'S', 'T']
const rows = new Set(['S'])

describe('a configuration saved before there was a text unit', () => {
  it('reads documents, with every spreadsheet as one text, whatever the project says now', () => {
    expect(lexicalUnitOf('documents', undefined)).toBe('document')
    expect(lexicalUnitOf('codes', undefined)).toBe('code')
    expect(tableUnitFor('S', { saved: true }, { S: { lexicalUnit: 'row' } })).toBe('whole')
  })

  it('gets the same texts, signature and cache key', () => {
    const now = documentUnits(data, ALL, new Set())
    const old = before.documentUnits(data, ALL)
    expect(JSON.stringify(now)).toBe(JSON.stringify(old))
    expect(JSON.stringify(unitsSignature(now.units))).toBe(JSON.stringify(old.units.map((u) => [u.id, u.variables, u.date])))
    const options = { language: 'pt', uceSize: 40 } as const
    expect(corpusKey(now.units, options)).toBe(corpusKey(old.units, options))
  })
})

describe('what a spreadsheet is to an analysis', () => {
  const project = { S: { lexicalUnit: 'row' as const } }
  it('follows the project until the analysis has its own record', () => {
    expect(tableUnitFor('S', { saved: false }, project)).toBe('row')
    expect(tableUnitFor('T', { saved: false }, project)).toBe('whole')
    expect(tableUnitFor('S', { saved: true, tableUnits: { S: 'whole' } }, project)).toBe('whole')
    // A spreadsheet the saved analysis never read follows the project.
    expect(tableUnitFor('T', { saved: true, tableUnits: {} }, { T: { lexicalUnit: 'row' } })).toBe('row')
  })
})

describe('rows as texts', () => {
  const built = documentUnits(data, ALL, rows)

  it('gives one text per row with text, next to whole documents and spreadsheets', () => {
    expect(built.units.map((u) => [u.name, u.text])).toEqual([
      ['Entrevista.txt', data.sourceContents.D],
      ['Pesquisa Água.csv · Ana', 'água ruim 😀\nmuito cara'],
      // Two respondents of the same name are told apart.
      ['Pesquisa Água.csv · Ana (2)', 'boa'],
      ['Outra.csv', 'primeiro\nsegundo']
    ])
    expect(built.skipped).toEqual([])
    expect(built.units.every((u) => !u.id.includes('\u0000'))).toBe(true)
  })

  it('carries the variables of the respondent and of the spreadsheet', () => {
    expect(built.units[1].variables).toEqual(['*cidade_riodejaneiro', '*cidade_saopaulo'])
  })

  it('names the document variable after the spreadsheet, not the row', () => {
    const variables = built.units.filter((u) => u.row).map((u) => docVariable(u.document ?? u.name))
    expect(new Set(variables)).toEqual(new Set([docVariable('Pesquisa Água.csv')]))
  })

  it('counts the rows left out, answered with spaces only or not at all', () => {
    expect(rowsWithoutText(data, data, emptyDocumentFilter(), rows, built.units)).toBe(2)
  })

  it('counts only the empty rows the filter lets through', () => {
    const filter = { ...emptyDocumentFilter(), respondentScope: [{ sourceGuid: 'S', id: 'r1' }, { sourceGuid: 'S', id: 'r4' }] }
    const scoped = { ...data, surveyCodableCells: { ...data.surveyCodableCells, S: data.surveyCodableCells!.S.filter((c) => c.respondentId === 'r1') } }
    const units = documentUnits(scoped, ALL, rows).units
    expect(rowsWithoutText(data, scoped, filter, rows, units)).toBe(1)
  })

  it('changes the signature when the unit changes, and keeps it short', () => {
    const whole = unitsSignature(documentUnits(data, ALL).units)
    const byRow = unitsSignature(built.units)
    expect(JSON.stringify(byRow)).not.toBe(JSON.stringify(whole))
    expect(byRow).toMatchObject({ texts: 4 })
    expect(JSON.stringify(unitsSignature(documentUnits(data, ALL, new Set(['S', 'T'])).units))).not.toBe(JSON.stringify(byRow))
  })

  it('by respondent reads every spreadsheet by row', () => {
    const units = buildUnits(data, lexicalUnitOptions('respondent', ALL)).units
    expect(units).toHaveLength(5)
  })
})

describe('cases as texts', () => {
  const withCase = {
    ...data,
    labiia: {
      cases: [
        { codeGuid: 'C1', name: 'Dona Ana', role: 'participant', aliases: [], wholeSourceGuids: ['D'] },
        { codeGuid: 'C2', name: 'Ninguém', role: 'participant', aliases: [], wholeSourceGuids: [] }
      ],
      caseSelections: { S: [{ guid: '1', startPosition: 0, endPosition: 3, codings: [{ codeGuid: 'C1' }], surveyCell: { respondentId: 'r2', questionId: 'q1' } }] },
      codeTagMembers: {}, attributeMeta: {}
    }
  } as unknown as AnalysisInitData

  it('gathers what is each case, passage by passage, and lists the silent ones', () => {
    const { units, skipped } = caseUnits(withCase, ALL)
    expect(units).toHaveLength(1)
    expect(units[0]).toMatchObject({ name: 'Dona Ana', kind: 'code', parts: [data.sourceContents.D, 'boa'], variables: ['*caso_donaana'] })
    expect(skipped.map((s) => s.name)).toEqual(['Ninguém'])
  })
})

describe('the IRaMuTeQ corpus', () => {
  const options = lexicalUnitOptions('document', ['D', 'S'], { rowSources: rows })
  const corpus = toIramuteq(data, buildUnits(data, options).units)

  it('writes a line of variables before each text, telling apart what sanitizing would join', () => {
    expect(corpus.split('\n').filter((l) => l.startsWith('****'))).toEqual([
      '**** *cidade_saopaulo *doc_entrevistatxt *pasta_saopaulo',
      // "cidade!" is another attribute than "Cidade".
      '**** *cidade2_riodejaneiro *cidade_saopaulo *doc_pesquisaaguacsv',
      // "Sao Paulo" is another value than "São Paulo".
      '**** *cidade_saopaulo *cidade_saopaulo2 *doc_pesquisaaguacsv'
    ])
  })

  it('keeps the text, only marking the lines that would cut the corpus', () => {
    expect(corpusText('a\r\n**** b\u2028  -*c\nd **** e -*f')).toBe('a\n· **** b\n·   -*c\nd **** e -*f')
  })

  it('names codes by their code', () => {
    const coded = {
      ...data, codes: [{ guid: 'c', name: 'Saúde pública', isCodable: true }],
      sourceSelections: { D: [{ guid: '1', startPosition: 0, endPosition: 3, codings: [{ codeGuid: 'c' }] }] }
    } as unknown as AnalysisInitData
    const units = buildUnits(coded, lexicalUnitOptions('code', ['D'], { codeGuids: ['c'] })).units
    expect(toIramuteq(coded, units)).toBe('**** *codigo_saudepublica\nUma\n')
  })

  // The same file is read back by crates/labiia-sheets (tests/exported_corpus.rs).
  it('is the file the importer is tested with', () => {
    expect(corpus).toBe(readFileSync('test/fixtures/iramuteq-export.txt', 'utf-8').replace(/\r\n/g, '\n'))
  })
})

describe('a spreadsheet of 25 thousand rows', () => {
  const n = 25_000
  const words = 'a água do bairro é cara e o posto de saúde fica longe demais para quem mora aqui '.repeat(3)
  const respondents = Array.from({ length: n }, (_, i) => `r${i}`)
  const big = {
    sources: [{ guid: 'S', name: 'Grande.csv', sourceType: 'survey' }],
    categories: [{ guid: 'G', name: 'Grupo', type: 'text' }],
    tags: Array.from({ length: 10 }, (_, k) => ({ guid: `t${k}`, name: `g${k}`, categoryGuid: 'G', value: `grupo ${k}` })),
    tagMembers: {},
    respondentTagMembers: Object.fromEntries(Array.from({ length: 10 }, (_, k) => [`t${k}`, respondents.filter((_, i) => i % 10 === k).map((id) => ({ sourceGuid: 'S', id }))])),
    sourceContents: {},
    surveyCodableCells: { S: respondents.flatMap((id) => [cell(id, 'q1', words), cell(id, 'q2', 'sim, muito 😀')]) },
    surveyEntityLabels: { S: { respondents: Object.fromEntries(respondents.map((id) => [id, `Pessoa ${id}`])), questions: { q1: 'a', q2: 'b' } } },
    sourceSelections: {}
  } as unknown as AnalysisInitData

  it('is turned into texts in seconds at most', () => {
    const time = <T>(label: string, run: () => T): T => {
      const from = performance.now()
      const out = run()
      console.log(`25k rows, ${label}: ${Math.round(performance.now() - from)} ms`)
      return out
    }
    const set = new Set(['S'])
    const built = time('texts', () => documentUnits(big, ['S'], set))
    time('empty rows', () => rowsWithoutText(big, big, emptyDocumentFilter(), set, built.units))
    time('signature', () => unitsSignature(built.units))
    time('IRaMuTeQ', () => toIramuteq(big, buildUnits(big, lexicalUnitOptions('respondent', ['S'])).units))
    expect(built.units).toHaveLength(n)
    expect(built.units[11].variables).toEqual(['*grupo_grupo1'])
  }, 60_000)
})
