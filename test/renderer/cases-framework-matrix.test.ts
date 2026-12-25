import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData, Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import type { DocumentFilterState, DNode } from '../../src/renderer/utils/document-graph'
import { emptyDocumentFilter } from '../../src/renderer/utils/document-graph'
import { applySurveyCellScope, cellScopeOf, columnScopedData, countCodeInSource, filteredSourcesOf } from '../../src/renderer/components/Analysis/analysis-helpers'
import { frameworkRowsForColumns } from '../../src/renderer/components/Analysis/CodesInDocuments'
import {
  buildDisplayRows, countInScope, liveLeafKeys, mergeRowEntries, queryArgsForScope, summaryKey,
  type DisplayRow, type FrameworkMatrixConfig, type SummaryRowEntry
} from '../../src/renderer/components/Analysis/framework-matrix-model'
import type { GroupByEntry } from '../../src/renderer/components/Analysis/group-by'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { buildSurveyAwareColumns } from '../../src/renderer/components/Analysis/survey-grouping'
import { caseRowsFor, matrixWithJoinedCases } from '../../src/renderer/labiia/cases/matrix-rows'
import { readingNote, readingOf, withinReading } from '../../src/renderer/labiia/cases/matrix-reading'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { queryForCell } from '../../src/renderer/utils/narrow-query'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// The report's module reaches screens that ask the window about its platform.
vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

// Going from a table by participant to the Framework Matrix, the participant
// stays the unit: the same people, the same numbers, and behind each number
// only what that person said, even in a document they share with others.

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const PEOPLE = ['P07', 'P08', 'MOD']
const codeTree = (people: string[]): Code[] =>
  [code('X', 'X'), { ...code(SYSTEM_ROOT_GUID.cases, 'Casos', people.map((p) => code(p, p === 'MOD' ? 'Moderação' : p))), isCodable: false }]

const TALK = 'M: pergunta. P07: fala sete. P08: fala oito.'
const TEXTS: Record<string, string> = { F1: TALK, F2: TALK, LAW: 'Lei sem fala.' }
let n = 0
const sel = (text: string, part: string, ...cs: string[]): PlainTextSelection => {
  const startPosition = text.indexOf(part)
  n++
  return { guid: `S${n}`, startPosition, endPosition: startPosition + part.length, codings: cs.map((c) => ({ guid: `${c}${n}`, codeGuid: c })) } as PlainTextSelection
}

/** Two focus groups and a law. `coded`: the passages coded X in each. */
function project(coded: Record<string, string[]>, people = PEOPLE) {
  const speech = (g: string) => (g === 'LAW' ? [] : ([['pergunta.', 'MOD'], ['fala sete.', 'P07'], ['fala oito.', 'P08']] as const)
    .filter(([, who]) => people.includes(who)).map(([part, who]) => sel(TEXTS[g], part, who)))
  const sources = Object.keys(TEXTS).map((guid) =>
    ({ guid, name: guid, sourceType: 'text', selections: [...speech(guid), ...(coded[guid] ?? []).map((c) => sel(TEXTS[guid], c, 'X'))] })) as unknown as TextSource[]
  const cases = Object.fromEntries(people.map((g) =>
    [g, { codeGuid: g, role: g === 'MOD' ? 'moderator' as const : 'participant' as const, aliases: [], wholeSourceGuids: [] }]))
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes(codeTree(people))
  setTags({ Pai: ['P07'], Mãe: ['P08'] })
  useLabiiaState.setState({ data: { ...EMPTY_DATA, cases } })
  useDocumentStore.setState({ sources, sourceContents: TEXTS, folders: [], sourceFolder: {} })
}
function setTags(members: Record<string, string[]>) {
  useTagStore.setState({
    tags: Object.entries(members).map(([guid, memberCodeGuids]) => ({ guid, name: guid, value: guid, categoryGuid: 'PAPEL', memberCodeGuids, memberSourceGuids: [] })) as never,
    categories: [{ guid: 'PAPEL', name: 'Papel' }]
  })
}

const NO_TAGS = { sourceMembersByTag: {}, respondentMembersByTag: {}, questionMembersByTag: {} }
const withBox = (box: Partial<DNode>): DocumentFilterState => ({
  ...emptyDocumentFilter(),
  graph: { nodes: [{ id: 'A', kind: 'case', x: 0, y: 0, ...box }, { id: 'R', kind: 'result', x: 0, y: 0 }], conns: [{ id: 'r', from: 'A', to: 'R', toPort: 0 }] }
})

/** The table, and the matrix that "Open as Framework Matrix" makes of it. */
function open(groupBy: GroupByEntry[], filter: DocumentFilterState = emptyDocumentFilter()) {
  const data = applySurveyCellScope(buildAnalysisInitData('codes-in-documents'), filter)
  const docs = filteredSourcesOf(data, filter)
  const { columns } = buildSurveyAwareColumns(groupBy, data, docs, new Map(data.sources.map((s) => [s.guid, s.name])))
  const read = columnScopedData(columns, data)
  const table = columns.filter((c) => !c.isSubtotal).map((c): [string, number] => [c.label, c.sourceGuids.reduce((a, g) => a + countCodeInSource(read.get(c.id)!, g, 'X'), 0)])
  const config: FrameworkMatrixConfig = { rows: frameworkRowsForColumns(columns, data, docs), codeGuids: ['X'], summaries: {}, collapsed: [], reading: readingOf(filter, data) }
  return { table, config }
}

/** The matrix as it is shown, after being saved and opened again. */
function matrix(config: FrameworkMatrixConfig) {
  const saved = JSON.parse(JSON.stringify(config)) as FrameworkMatrixConfig
  const data = applySurveyCellScope(buildAnalysisInitData('framework-matrix'), saved.reading ?? {})
  const rows = buildDisplayRows(data, saved)
  return { data, rows, counts: rows.map((r): [string, number] => [r.label, countInScope(data, r.scope, 'X')]), passages: rows.map((r) => [r.label, passages(data, r, saved)]) }
}

/** What a click on the cell brings. */
function passages(data: AnalysisInitData, row: DisplayRow, config: FrameworkMatrixConfig): string[] {
  const args = queryArgsForScope(row.scope)
  const within = args && withinReading(args.cellScope, cellScopeOf(config.reading ?? {}, undefined, data))
  const query = args && within && queryForCell({ documentFilter: {}, codeCondition: { type: 'code', codeGuid: 'X' } }, args.sourceGuids, within.cellScope, NO_TAGS, new Set())
  const { sources, sourceContents } = useDocumentStore.getState()
  return query ? executeQuery(query, sources, sourceContents, useCodeStore.getState().codes, []).map((r) => `${r.sourceGuid}: ${TEXTS[r.sourceGuid].slice(r.startPosition, r.endPosition)}`) : []
}

const BY_CASE: GroupByEntry[] = [{ kind: 'cases' }]
const BY_ROLE: GroupByEntry[] = [{ kind: 'caseCategory', categoryGuid: 'PAPEL' }]

describe('the matrix opened from a table by case', () => {
  beforeEach(() => project({ F1: ['sete', 'oito', 'pergunta'], F2: ['sete'] }))

  it('keeps each participant apart in a document they share', () => {
    project({ F1: ['sete', 'oito'], F2: ['sete'] }, ['P07', 'P08'])
    const { table, config } = open(BY_CASE)
    expect(table).toEqual([['P07', 2], ['P08', 1], ['Other', 0]])
    const m = matrix(config)
    expect(m.counts.slice(0, 2)).toEqual([['P07', 2], ['P08', 1]])
    expect(m.passages.slice(0, 2)).toEqual([['P07', ['F1: sete', 'F2: sete']], ['P08', ['F1: oito']]])
  })

  it('keeps a participant the code is not on, with none', () => {
    project({ F1: ['sete'], F2: ['sete'] }, ['P07', 'P08'])
    const { table, config } = open(BY_CASE)
    expect(table.slice(0, 2)).toEqual([['P07', 2], ['P08', 0]])
    expect(matrix(config).counts.slice(0, 2)).toEqual([['P07', 2], ['P08', 0]])
    expect(matrix(config).passages[1]).toEqual(['P08', []])
  })

  it('says in which documents each one speaks, and keeps documents without speech whole', () => {
    const rows = matrix(open(BY_CASE).config).rows
    expect(rows.map((r) => [r.key, r.detail])).toEqual([['case:P07', 'F1 and F2'], ['case:P08', 'F1 and F2'], ['case:MOD', 'F1 and F2'], ['doc:LAW', undefined]])
  })

  it('brings, for a passage across two speeches, the same passage to both', () => {
    project({ F1: ['sete. P08: fala'] })
    const { table, config } = open(BY_CASE)
    const m = matrix(config)
    expect(table.slice(0, 3)).toEqual([['P07', 1], ['P08', 1], ['Moderação', 0]])
    expect(m.counts.slice(0, 3)).toEqual(table.slice(0, 3))
    expect(m.passages[1]).toEqual(['P08', ['F1: sete. P08: fala']])
  })

  it('leaves the moderator out when the table does, also from rows of documents', () => {
    const participants = withBox({ caseMode: 'participants' })
    const byCase = open(BY_CASE, participants)
    expect(byCase.table).toEqual([['P07', 2], ['P08', 1]])
    expect(matrix(byCase.config).counts).toEqual(byCase.table)
    const byDocument = open([], participants)
    expect(byDocument.table).toEqual([['F1', 2], ['F2', 1]])
    const m = matrix(byDocument.config)
    expect(m.counts).toEqual(byDocument.table)
    expect(m.passages[0]).toEqual(['F1', ['F1: sete', 'F1: oito']])
    expect(readingNote(byDocument.config.reading, m.data)).toContain('participants')
    // Asked to read whole documents, it does.
    expect(matrix({ ...byDocument.config, reading: undefined }).counts).toEqual([['F1', 3], ['F2', 1]])
  })

  it('reads only the documents the table was limited to', () => {
    const filter: DocumentFilterState = { ...emptyDocumentFilter(), sourceGuids: ['F1'] }
    const { table, config } = open(BY_CASE, filter)
    expect(table).toEqual([['P07', 1], ['P08', 1], ['Moderação', 1]])
    expect(matrix(config).counts).toEqual(table)
    expect(config.reading).toBeUndefined()
  })
})

describe('rows by a characteristic of cases', () => {
  beforeEach(() => project({ F1: ['sete', 'oito', 'pergunta'], F2: ['sete'] }))

  it('has a row per value, with what its people say, and each of them inside', () => {
    const { table, config } = open(BY_ROLE)
    expect(table).toEqual([['Pai', 2], ['Mãe', 1], ['Other', 0]])
    const m = matrix(config)
    expect(m.rows.map((r) => [r.path, r.depth])).toEqual([
      ['casecat:PAPEL', 0], ['casecat:PAPEL/casetag:Pai', 1], ['casecat:PAPEL/casetag:Pai/case:P07', 2],
      ['casecat:PAPEL/casetag:Mãe', 1], ['casecat:PAPEL/casetag:Mãe/case:P08', 2], ['doc:LAW', 0]
    ])
    // The whole characteristic leaves out the moderator, who has no value.
    expect(m.counts.map(([, c]) => c)).toEqual([3, 2, 2, 1, 1, 0])
    expect(m.passages[3]).toEqual(['Mãe', ['F1: oito']])
  })

  it('makes a row of cases of a single value that only cases have', () => {
    const { table, config } = open([{ kind: 'tag', tagGuid: 'Pai' }])
    expect(table[0]).toEqual(['Pai', 2])
    expect(config.rows[0]).toMatchObject({ kind: 'caseTag', tagGuid: 'Pai' })
    expect(matrix(config).counts[0]).toEqual(['Pai', 2])
  })
})

describe('summaries when cases change', () => {
  const rows: SummaryRowEntry[] = [{ kind: 'case', codeGuid: 'P07', name: 'P07' }, { kind: 'caseTag', tagGuid: 'Pai', kept: ['case:P07'] }]
  const config: FrameworkMatrixConfig = { rows, codeGuids: ['X'], summaries: { [summaryKey('case:P07', 'X')]: 'resumo' }, collapsed: [] }
  beforeEach(() => project({ F1: ['sete'] }))

  it('keeps the row of a renamed case', () => {
    useCodeStore.getState().setCodes(codeTree(PEOPLE).map((c) => ({ ...c, children: c.children.map((x) => (x.guid === 'P07' ? { ...x, name: 'Rui' } : x)) })))
    expect(matrix(config).rows.map((r) => [r.label, r.key])).toEqual([['Rui', 'case:P07'], ['Pai', 'casetag:Pai'], ['Rui', 'case:P07']])
  })

  it('keeps the row of a deleted case, says so, and finds nothing in it', () => {
    project({ F1: ['sete'] }, ['P08', 'MOD'])
    const m = matrix(config)
    expect(m.rows.map((r) => [r.label, r.key, !!r.missing, r.orphanOf])).toEqual([
      ['P07', 'case:P07', true, undefined], ['Pai', 'casetag:Pai', false, undefined], ['Deleted case', 'case:P07', true, 'tag']
    ])
    expect(m.counts.map(([, c]) => c)).toEqual([0, 0, 0])
    expect(m.passages[0][1]).toEqual([])
  })

  it('keeps, marked, a case that lost the characteristic', () => {
    setTags({ Pai: [], Mãe: ['P07', 'P08'] })
    expect(matrix(config).rows.map((r) => [r.key, r.orphanOf])).toEqual([['case:P07', undefined], ['casetag:Pai', undefined], ['case:P07', 'tag']])
  })

  it('remembers members of a group by the cases it has now', () => {
    const data = buildAnalysisInitData('framework-matrix')
    expect(liveLeafKeys(data, { kind: 'caseCategory', categoryGuid: 'PAPEL' })).toEqual(['case:P07', 'case:P08'])
  })
})

describe('a matrix of another copy, whose cases are joined with the ones here', () => {
  const join = new Map([['THEIRS', 'P07']])
  const theirs: FrameworkMatrixConfig = {
    rows: [{ kind: 'case', codeGuid: 'THEIRS' }, { kind: 'caseTag', tagGuid: 'Pai', kept: ['case:THEIRS'] }],
    codeGuids: ['X'], summaries: { 'case:THEIRS|X': 'resumo' }, collapsed: []
  }

  it('keeps their rows and summaries under the case that stays', () => {
    expect(matrixWithJoinedCases(theirs, join)).toEqual({
      ...theirs,
      rows: [{ kind: 'case', codeGuid: 'P07' }, { kind: 'caseTag', tagGuid: 'Pai', kept: ['case:P07'] }],
      summaries: { 'case:P07|X': 'resumo' }
    })
  })

  it('never writes a summary over another', () => {
    const both = { ...theirs, summaries: { ...theirs.summaries, 'case:P07|X': 'outro' } }
    expect(matrixWithJoinedCases(both, join)).toBe(both)
    expect(matrixWithJoinedCases(theirs, new Map())).toBe(theirs)
  })
})

describe('adding rows of cases', () => {
  beforeEach(() => project({ F1: ['sete'] }))

  it('adds everyone heard, or only the cases dragged, once each', () => {
    const data = buildAnalysisInitData('framework-matrix')
    const all = caseRowsFor({ kind: 'cases' }, data)
    expect(all.map((r) => r.name)).toEqual(['P07', 'P08', 'Moderação'])
    expect(caseRowsFor({ kind: 'cases' }, data, ['P08']).map((r) => r.name)).toEqual(['P08'])
    expect(mergeRowEntries(all, caseRowsFor({ kind: 'cases' }, data, ['P08']))).toBe(all)
  })

  it('leaves a characteristic documents also have as one of documents', () => {
    useTagStore.setState((s) => ({ tags: s.tags.map((x) => ({ ...x, memberSourceGuids: ['F1'] })) }))
    expect(caseRowsFor({ kind: 'tag', tagGuid: 'Pai' }, buildAnalysisInitData('framework-matrix'))).toEqual([])
  })
})

describe('what a matrix already had', () => {
  it('reads a matrix saved with rows of documents as before', () => {
    project({ F1: ['sete', 'oito', 'pergunta'] })
    const old: FrameworkMatrixConfig = { rows: [{ kind: 'doc', sourceGuid: 'F1' }], codeGuids: ['X'], summaries: {}, collapsed: [] }
    expect(matrix(old).counts).toEqual([['F1', 3]])
    expect(open([]).config).not.toHaveProperty('rows.0.codeGuid')
  })

  it('keeps a notebook shown as one column, with its notes inside', () => {
    project({ F1: ['sete'], F2: ['sete'] })
    useDocumentStore.setState({ folders: [{ guid: 'NB', name: 'Diário', kind: 'notebook' }] as never, sourceFolder: { F1: 'NB', F2: 'NB' } })
    const { table, config } = open([{ kind: 'folder', folderGuid: 'NB' }])
    expect(table).toContainEqual(['Diário', 2])
    expect(matrix(config).counts).toEqual(expect.arrayContaining([['Diário', 2], ['F1', 1], ['F2', 1]]))
  })
})

describe('the report', () => {
  it('has a row per case, with its summary, and says what the matrix leaves out', () => {
    project({ F1: ['sete'] })
    const { config } = open(BY_CASE, withBox({ caseMode: 'participants' }))
    const saved = { ...config, summaries: { [summaryKey('case:P08', 'X')]: 'Oito discorda.' } }
    useProjectStore.setState({ savedAnalyses: [{ guid: 'M', toolType: 'framework-matrix', name: 'M', config: saved }] as never })
    const html = renderAnalysisItemHtml({ id: 'M', kind: 'analysis', refGuid: 'M', toolType: 'framework-matrix', options: {} } as never, 'a')
    const row = html.split('<tr').find((r) => r.includes('P08'))!
    expect(row).toContain('P08 (F1 and F2)')
    expect(row).toContain('Oito discorda.')
    expect(html).not.toContain('Moderação')
    expect(html).toContain('This matrix reads only part of the documents')
  })
})

describe('within what the matrix reads', () => {
  const q = (id: string) => ({ sourceGuid: 'S', id })
  it('limits a respondent or question row, and finds nothing in one left out', () => {
    const reading = { filter: { questionScope: [q('q1')] } }
    expect(withinReading({ filter: { respondentScope: [q('r1')] } }, reading)).toEqual({ cellScope: { filter: { respondentScope: [q('r1')], questionScope: [q('q1')] } } })
    expect(withinReading({ filter: { questionScope: [q('q2')] } }, reading)).toBeNull()
    expect(withinReading({ column: { tagGuids: ['T'] } }, undefined)).toEqual({ cellScope: { column: { tagGuids: ['T'] } } })
  })
})
