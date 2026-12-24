import { describe, it, expect } from 'vitest'
import type { AnalysisInitData, PlainTextSelection } from '../../src/renderer/models/types'
import * as before from './fixtures/lexical-units-before'
import * as now from '../../src/renderer/components/Lexical/lexical-units'
import { buildUnits, variablesFor, type UnitOptions } from '../../src/renderer/labiia/units'

const sel = (start: number, end: number, codes: string[], extra: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid: `${start}-${end}-${codes}`, startPosition: start, endPosition: end, codings: codes.map((codeGuid) => ({ guid: codeGuid, codeGuid })), ...extra }) as PlainTextSelection
const cell = (respondentId: string, questionId: string) => ({ respondentId, questionId })

const GROUP = 'Ana: moro aqui 😀 há anos.\nMod: e você?\nBia: eu não.\nAna: ela veio depois.'
const span = (text: string, from = 0) => { const at = GROUP.indexOf(text, from); const start = [...GROUP.slice(0, at)].length; return [start, start + [...text].length] as const }

const data = {
  toolType: 'code-frequencies', theme: 'light',
  sources: [
    { guid: 'G', name: 'Grupo.txt', sourceType: 'text' }, { guid: 'M', name: 'Nota.md', sourceType: 'markdown' },
    { guid: 'S', name: 'Planilha.csv', sourceType: 'survey' }, { guid: 'I', name: 'Foto.png', sourceType: 'image' }, { guid: 'E', name: 'Vazio.txt', sourceType: 'text' }
  ],
  folders: [{ guid: 'F1', name: 'Bairro Água Verde', parentGuid: null }],
  sourceFolder: { G: 'F1', S: 'F1' },
  codes: [{ guid: 'A', name: 'Moradia', isCodable: true }, { guid: 'A1', name: 'Tempo', isCodable: true, parentGuid: 'A' }, { guid: 'Z', name: 'Só imagem', isCodable: true }],
  categories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }, { guid: 'DATA', name: 'Data', type: 'date' }],
  tags: [
    { guid: 'f', name: 'Sexo:F', categoryGuid: 'SEXO', value: 'F' }, { guid: 'm', name: 'Sexo:M', categoryGuid: 'SEXO', value: 'M' },
    { guid: 'd1', name: 'x', categoryGuid: 'DATA', value: '05/2021' }, { guid: 'd2', name: 'y', categoryGuid: 'DATA', value: '2019' }, { guid: 'solta', name: 'Piloto' }
  ],
  tagMembers: { solta: ['G', 'S'], d1: ['G', 'S'] },
  respondentTagMembers: { m: [{ sourceGuid: 'S', id: 'r1' }], d2: [{ sourceGuid: 'S', id: 'r2' }] },
  sourceContents: { G: GROUP, M: '# Título\n\nTexto com **negrito** e _itálico_.', S: 'id,fala\n1,x', I: 'lixo', E: '  ' },
  surveyCodableCells: { S: [{ ...cell('r1', 'q1'), text: 'gosto 😀 muito' }, { ...cell('r1', 'q2'), text: '' }, { ...cell('r2', 'q1'), text: 'não gosto' }, { ...cell('r2', 'q2'), text: 'talvez' }] },
  surveyEntityLabels: { S: { respondents: { r1: 'Respondente 1' }, questions: {} } },
  sourceSelections: {
    G: [sel(...span('moro aqui 😀 há anos.'), ['A']), sel(...span('há anos'), ['A1']), sel(...span('há anos'), ['A', 'A1'])],
    M: [sel(12, 40, ['A'])],
    S: [sel(6, 13, ['A1'], { surveyCell: cell('r1', 'q1') }), sel(0, 3, ['A'], { surveyCell: cell('gone', 'q1') })],
    I: [sel(0, 0, ['Z'], { pdfRegion: { page: 1, x: 0, y: 0, width: 1, height: 1 } }), sel(0, 3, ['A'])]
  }
} as unknown as AnalysisInitData

describe('the texts the lexical analyses always read', () => {
  const all = data.sources.map((s) => s.guid)
  it('are the same, character by character', () => {
    for (const chosen of [all, ['S', 'G'], ['I'], []]) {
      expect(JSON.stringify(now.documentUnits(data, chosen))).toBe(JSON.stringify(before.documentUnits(data, chosen)))
      for (const subcodes of [true, false]) {
        const codes = ['A', 'A1', 'Z', 'A', 'UNKNOWN']
        expect(now.codeUnits(data, chosen, codes, subcodes)).toEqual(before.codeUnits(data, chosen, codes, subcodes))
        expect(JSON.stringify(now.codeUnits(data, chosen, codes, subcodes).units.map((u) => [u.id, u.name, u.text, u.parts, u.variables])))
          .toBe(JSON.stringify(before.codeUnits(data, chosen, codes, subcodes).units.map((u) => [u.id, u.name, u.text, u.parts, u.variables])))
      }
    }
  })

  it('also in a project with nothing but documents', () => {
    const bare = { sources: data.sources, sourceContents: data.sourceContents } as AnalysisInitData
    expect(now.documentUnits(bare, all)).toEqual(before.documentUnits(bare, all))
  })
})

const withCases = {
  ...data,
  tags: [...data.tags],
  labiia: {
    cases: [
      { codeGuid: 'ANA', name: 'Ana Lúcia', role: 'participant', aliases: [], wholeSourceGuids: ['M'] },
      { codeGuid: 'BIA', name: 'Bia', role: 'participant', aliases: [], wholeSourceGuids: [] },
      { codeGuid: 'MOD', name: 'Moderação', role: 'moderator', aliases: [], wholeSourceGuids: [] }
    ],
    caseSelections: {
      G: [
        sel(...span('ela veio depois.'), ['ANA']), sel(...span('moro aqui 😀 há anos.'), ['ANA']), sel(...span('aqui 😀'), ['ANA']),
        sel(...span('e você?'), ['MOD']), sel(...span('eu não.'), ['BIA'])
      ],
      S: [sel(0, 3, ['BIA'], { surveyCell: cell('r2', 'q1') })]
    },
    codeTagMembers: { f: ['ANA', 'BIA'] }, attributeMeta: {}
  }
} as unknown as AnalysisInitData

const units = (opts: Omit<UnitOptions, 'sourceGuids'> & { sourceGuids?: string[] }) =>
  buildUnits(withCases, { sourceGuids: ['G', 'M', 'S', 'I'], ...opts }).units.map((u) => [u.label, u.parts.map((p) => p.text), u.variables, u.date])

describe('other units of text', () => {
  it('a row of a spreadsheet is a text, with its own characteristics and the spreadsheet\'s', () => {
    expect(units({ unit: 'respondent', sourceGuids: ['S'] })).toEqual([
      ['Planilha.csv · Respondente 1', ['gosto 😀 muito'], ['*caracteristica_piloto', '*data_052021', '*pasta_bairroaguaverde', '*sexo_m'], '2021-05'],
      ['Planilha.csv · r2', ['não gosto', 'talvez'], ['*caracteristica_piloto', '*data_052021', '*data_2019', '*pasta_bairroaguaverde'], '2019']
    ])
    expect(units({ unit: 'respondent', sourceGuids: ['S'], surveyQuestions: [{ sourceGuid: 'S', id: 'q2' }] })).toEqual([
      ['Planilha.csv · r2', ['talvez'], expect.anything(), '2019']
    ])
  })

  it('a case is a text with all that person said, wherever it was', () => {
    expect(units({ unit: 'case' })).toEqual([
      ['Ana Lúcia', ['moro aqui 😀 há anos.', 'ela veio depois.', expect.stringContaining('Texto com negrito')], ['*caso_analucia', '*sexo_f'], undefined],
      ['Bia', ['eu não.', 'não'], ['*caso_bia', '*sexo_f'], undefined],
      ['Moderação', ['e você?'], ['*caso_moderacao'], undefined]
    ])
    expect(units({ unit: 'case-in-document', speech: { caseGuids: ['BIA'] } }).map(([label, parts, variables]) => [label, parts, variables])).toEqual([
      ['Bia · Grupo.txt', ['eu não.'], ['*caracteristica_piloto', '*caso_bia', '*data_052021', '*pasta_bairroaguaverde', '*sexo_f']],
      ['Bia · Planilha.csv', ['não'], ['*caracteristica_piloto', '*caso_bia', '*data_052021', '*pasta_bairroaguaverde', '*sexo_f']]
    ])
  })

  it('who moderates is left out when only participants are read', () => {
    const [group] = units({ unit: 'document', speech: 'participants', sourceGuids: ['G'] })
    expect(group[1]).toEqual(['moro aqui 😀 há anos.', 'eu não.', 'ela veio depois.'])
    // A code keeps only what they say of each passage.
    const long = { ...withCases, sourceSelections: { G: [sel(0, [...GROUP].length, ['A'])] } } as AnalysisInitData
    expect(buildUnits(long, { unit: 'code', codeGuids: ['A'], sourceGuids: ['G'], speech: { caseGuids: ['BIA'] } }).units[0].parts.map((p) => p.text)).toEqual(['eu não.'])
    // Nobody speaks in a document without cases: it is reported, not read whole.
    expect(buildUnits(data, { unit: 'document', sourceGuids: ['G'], speech: 'participants' })).toMatchObject({ units: [], skipped: [{ id: 'G', name: 'Grupo.txt' }] })
  })

  it('an interview that is one person\'s has that person\'s characteristics', () => {
    expect(variablesFor({ kind: 'document', sourceGuid: 'M' }, withCases).variables).toEqual(['*sexo_f'])
    expect(variablesFor({ kind: 'document', sourceGuid: 'G' }, withCases).variables).not.toContain('*sexo_f')
  })

  it('25 thousand rows take moments', () => {
    const rows = Array.from({ length: 25_000 }, (_, i) => ({ ...cell(`r${i}`, 'q1'), text: `resposta ${i}` }))
    const big = {
      ...data, surveyCodableCells: { S: rows },
      respondentTagMembers: { f: rows.filter((_, i) => i % 2).map((r) => ({ sourceGuid: 'S', id: r.respondentId })) },
      sourceSelections: { S: rows.map((r) => sel(0, 8, ['A'], { surveyCell: cell(r.respondentId, 'q1') })) }
    } as unknown as AnalysisInitData
    // Time spent by the processor, so a busy computer does not fail it.
    const start = process.cpuUsage()
    expect(buildUnits(big, { unit: 'respondent', sourceGuids: ['S'] }).units).toHaveLength(25_000)
    expect(buildUnits(big, { unit: 'code', codeGuids: ['A'], sourceGuids: ['S'] }).units[0].parts).toHaveLength(25_000)
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(4000)
  })
})
