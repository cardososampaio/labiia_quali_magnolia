import { describe, it, expect, beforeEach } from 'vitest'
import type { AnalysisInitData, Code, PlainTextSelection, Query, TextSource } from '../../src/renderer/models/types'
import type { DConn, DNode } from '../../src/renderer/utils/document-graph'
import { resolveDocGraph, resolveGraphCaseScope } from '../../src/renderer/utils/document-graph'
import { applySurveyCellScope, cellScopeOf, codeFrequencyInSource, columnData, countCodeInSource, docGraphDataOf } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildSurveyAwareColumns } from '../../src/renderer/components/Analysis/survey-grouping'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { cellOfColumns, narrowQueryToCell, queryForCell } from '../../src/renderer/utils/narrow-query'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { labiiaAnalysisData } from '../../src/renderer/labiia/system-codes/analysis-data'
import { analyticSources, analyticCodes } from '../../src/renderer/labiia/system-codes'
import { Reach } from '../../src/renderer/labiia/cases/reach'
import { buildUnits } from '../../src/renderer/labiia/units'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { assignSpeakers, caseForLabel, createCase, mergeCases, projectCases, setWholeDocuments } from '../../src/renderer/labiia/cases/edit'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

// A focus group (two participants and whoever moderates), an interview that
// is all Ana's but for the interviewer's questions, and a document no one
// speaks in. What a number counts, what it is a percentage of and what a
// click on it shows must be the same speech.

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const codes: Code[] = [code('SAUDE', 'Saúde'), { ...code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('BIA', 'Bia'), code('MOD', 'Moderadora')]), isCodable: false }]
let n = 0
const sel = (start: number, end: number, ...codeGuids: string[]): PlainTextSelection =>
  ({ guid: `S${++n}`, startPosition: start, endPosition: end, codings: codeGuids.map((c, i) => ({ guid: `S${n}-${i}`, codeGuid: c })) }) as PlainTextSelection

const GROUP = 'M: Como foi? Ana: O posto 😀 fechou. Bia: Foi longe. Ana: Muito.'
const at = (text: string, part: string, from = 0): [number, number] => {
  const i = text.indexOf(part, from)
  return [[...text.slice(0, i)].length, [...text.slice(0, i + part.length)].length]
}
const INTERVIEW = 'Quando? Em maio, no posto.'
const sources = (): TextSource[] => [
  { guid: 'GROUP', name: 'Grupo.txt', sourceType: 'text', selections: [
    sel(...at(GROUP, 'Como foi?'), 'MOD'), sel(...at(GROUP, 'O posto 😀 fechou.'), 'ANA'), sel(...at(GROUP, 'Foi longe.'), 'BIA'), sel(...at(GROUP, 'Muito.'), 'ANA'),
    sel(...at(GROUP, 'posto 😀'), 'SAUDE'),
    // From Bia's speech into Ana's last one.
    sel(...at(GROUP, 'longe. Ana: Muito'), 'SAUDE'),
    sel(...at(GROUP, 'Como'), 'SAUDE'),
    sel(...at(GROUP, 'Bia:'), 'SAUDE')
  ] },
  { guid: 'INTERVIEW', name: 'Entrevista.txt', sourceType: 'text', selections: [sel(...at(INTERVIEW, 'Quando?'), 'MOD'), sel(...at(INTERVIEW, 'posto'), 'SAUDE'), sel(...at(INTERVIEW, 'Quando'), 'SAUDE')] },
  { guid: 'LAW', name: 'Lei.txt', sourceType: 'text', selections: [sel(0, 2, 'SAUDE')] }
] as unknown as TextSource[]
const contents = { GROUP, INTERVIEW, LAW: 'Lei do posto.' }
const state = { ...EMPTY_DATA, cases: {
  ANA: { codeGuid: 'ANA', role: 'participant' as const, aliases: [], wholeSourceGuids: ['INTERVIEW'] },
  BIA: { codeGuid: 'BIA', role: 'participant' as const, aliases: [], wholeSourceGuids: [] },
  MOD: { codeGuid: 'MOD', role: 'moderator' as const, aliases: ['M'], wholeSourceGuids: [] }
} }
const tags = [{ guid: 'F', name: 'F', categoryGuid: 'G', value: 'F', memberSourceGuids: [], memberCodeGuids: ['ANA'] }, { guid: 'X', name: 'M', categoryGuid: 'G', value: 'M', memberSourceGuids: [], memberCodeGuids: ['BIA'] }]

const docs = sources()
const data = (): AnalysisInitData => ({
  toolType: 'codes-in-documents', theme: 'light', folders: [], categories: [{ guid: 'G', name: 'Gênero' }], tags, tagMembers: {},
  codes: [{ guid: 'SAUDE', name: 'Saúde', isCodable: true }],
  sources: docs.map((s) => ({ guid: s.guid, name: s.name, sourceType: s.sourceType })), sourceContents: contents,
  sourceSelections: Object.fromEntries(analyticSources(docs, codes).map((s) => [s.guid, s.selections])),
  labiia: labiiaAnalysisData(codes, docs, tags as never, state)
}) as unknown as AnalysisInitData
const ALL = ['GROUP', 'INTERVIEW', 'LAW']
const membership = { sourceMembersByTag: {}, respondentMembersByTag: {}, questionMembersByTag: {} }
const run = (query: Query | null) => (query ? executeQuery(query, docs, contents, codes, tags as never) : [])
const SAUDE = { type: 'code', codeGuid: 'SAUDE' } as const

const box = (id: string, more: Partial<DNode>): DNode => ({ id, kind: 'case', x: 0, y: 0, ...more })
const graph = (nodes: DNode[], ops?: DNode['setOps']): { nodes: DNode[]; conns: DConn[] } => ops
  ? { nodes: [...nodes, { id: 'OP', kind: 'setOp', x: 0, y: 0, setOps: ops }, { id: 'R', kind: 'result', x: 0, y: 0 }],
    conns: [...nodes.map((b, i) => ({ id: `c${i}`, from: b.id, to: 'OP', toPort: i })), { id: 'r', from: 'OP', to: 'R', toPort: 0 }] }
  : { nodes: [...nodes, { id: 'R', kind: 'result', x: 0, y: 0 }], conns: [{ id: 'r', from: nodes[0].id, to: 'R', toPort: 0 }] }

describe('grouping by case', () => {
  const columnsBy = (entry: Parameters<typeof buildSurveyAwareColumns>[0][number], d = data()) =>
    buildSurveyAwareColumns([entry], d, ALL, new Map(d.sources.map((s) => [s.guid, s.name])))

  it('counts, in each column, the passages with any of that case\'s speech, and a click shows those', () => {
    const d = data()
    const { columns } = columnsBy({ kind: 'cases' })
    expect(columns.map((c) => c.label)).toEqual(['Ana', 'Bia', 'Moderadora', expect.any(String), expect.any(String)])
    const counted = columns.map((c) => c.sourceGuids.reduce((sum, g) => sum + countCodeInSource(columnData(c, d), g, 'SAUDE'), 0))
    // The passage on a label is of no one; the one across two speeches is of both.
    expect(counted).toEqual([3, 1, 2, 5, 1])
    columns.forEach((c, i) => {
      const query = queryForCell({ documentFilter: {}, codeCondition: SAUDE }, c.sourceGuids, cellScopeOf({}, c, d), membership, new Set())
      expect(run(query).length, c.label).toBe(counted[i])
      const narrowed = narrowQueryToCell({ documentFilter: {}, codeCondition: SAUDE }, { sourceGuids: c.sourceGuids, scope: { caseScope: c.caseScope } }, membership)
      expect(run(narrowed).length, c.label).toBe(counted[i])
    })
    // The columns together: everything but the passage on the label.
    const total = cellOfColumns(columns, undefined, membership)
    expect(run(narrowQueryToCell({ documentFilter: {}, codeCondition: SAUDE }, total, membership))).toHaveLength(6)
  })

  it('measures percentages against what the case says, not the document', () => {
    const [ana] = columnsBy({ kind: 'cases' }).columns
    const own = 'O posto 😀 fechou.Muito.'
    const covered = 'posto 😀Muito'
    expect(codeFrequencyInSource(columnData(ana, data()), 'GROUP', 'SAUDE')).toBeCloseTo(([...covered].length / [...own].length) * 100, 10)
    // Of the interview, all but the question is hers.
    expect(codeFrequencyInSource(columnData(ana, data()), 'INTERVIEW', 'SAUDE')).toBeCloseTo((5 / ([...INTERVIEW].length - 7)) * 100, 10)
  })

  it('gives a column of what its cases say to one characteristic that only cases have', () => {
    const { columns } = columnsBy({ kind: 'tag', tagGuid: 'F' })
    const byValue = columnsBy({ kind: 'caseCategory', categoryGuid: 'G' }).columns.find((c) => c.label === 'F')!
    const [own] = columns.filter((c) => c.label === 'F')
    expect(own.sourceGuids).toEqual(byValue.sourceGuids)
    expect(own.caseScope).toEqual(byValue.caseScope)
  })

  it('has a column for each value of a characteristic of cases', () => {
    const { columns, headerGroups } = columnsBy({ kind: 'caseCategory', categoryGuid: 'G' })
    expect(columns.slice(0, 2).map((c) => [c.label, c.sourceGuids])).toEqual([['F', ['GROUP', 'INTERVIEW']], ['M', ['GROUP']]])
    expect(headerGroups[0].label).toBe('Gênero')
  })

  it('under a filter, leaves out the cases the filter leaves out', () => {
    const d = applySurveyCellScope(data(), { graph: graph([box('A', { caseMode: 'participants' })]) })
    const { columns } = columnsBy({ kind: 'cases' }, d)
    expect(columns.filter((c) => !c.isSubtotal && c.id !== '__other').map((c) => c.label)).toEqual(['Ana', 'Bia'])
  })
})

describe('the Case box', () => {
  const select = (g: ReturnType<typeof graph>) => {
    const d = data()
    return { docs: resolveDocGraph(g.nodes, g.conns, docGraphDataOf(d)), scope: resolveGraphCaseScope(g, docGraphDataOf(d)) }
  }
  const text = (g: ReturnType<typeof graph>) => {
    const d = applySurveyCellScope(data(), { graph: g })
    return Object.fromEntries(select(g).docs.map((guid) => [guid, d.sourceContents[guid]]))
  }
  const everything = box('ALL', { kind: 'allDocs' })

  it('chooses by characteristic, and a query under it finds only what those cases say', () => {
    const g = graph([box('A', { caseMode: 'attribute', tagCategoryGuid: 'G', tagGuid: 'F' })])
    const { docs: guids, scope } = select(g)
    expect(guids).toEqual(['GROUP', 'INTERVIEW'])
    expect(run({ documentFilter: { sourceGuids: guids, caseScope: scope }, codeCondition: SAUDE }).map((r) => r.matchedText))
      .toEqual(['posto 😀', 'longe. Ana: Muito', 'posto'])
  })

  it('subtracts a speech from the documents, which stay', () => {
    expect(text(graph([everything, box('M', { caseMode: 'moderators' })], ['subtract']))).toEqual({
      GROUP: 'M: \n Ana: O posto 😀 fechou. Bia: Foi longe. Ana: Muito.', INTERVIEW: ' Em maio, no posto.', LAW: 'Lei do posto.'
    })
  })

  it('intersects cases as cases, and adds a whole document to a speech in another', () => {
    expect(text(graph([box('A', { caseMode: 'attribute', tagCategoryGuid: 'G', tagGuid: 'F' }), box('B', { caseMode: 'participants' })], ['intersect'])))
      .toEqual({ GROUP: 'O posto 😀 fechou.\nMuito.', INTERVIEW: ' Em maio, no posto.' })
    expect(text(graph([box('A', { caseGuids: ['ANA'] }), box('B', { caseGuids: ['BIA'] })], ['intersect']))).toEqual({})
    expect(text(graph([box('D', { kind: 'docs', docGuids: ['LAW'] }), box('B', { caseGuids: ['BIA'] })], ['union'])))
      .toEqual({ LAW: 'Lei do posto.', GROUP: 'Foi longe.' })
  })

  it('reads the texts of cases from what the filter leaves', () => {
    const d = applySurveyCellScope(data(), { graph: graph([box('A', { caseMode: 'participants' })]) })
    const units = buildUnits(d, { unit: 'case', sourceGuids: ALL }).units
    expect(units.map((u) => [u.label, u.parts.map((p) => p.text)])).toEqual([['Ana', ['O posto 😀 fechou.', 'Muito.', ' Em maio, no posto.']], ['Bia', ['Foi longe.']]])
  })
})

describe('where a case speaks', () => {
  it('agrees, character by character, with the rule told plainly', () => {
    let seed = 7
    const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k
    for (let round = 0; round < 300; round++) {
      const who = ['A', 'B', 'C']
      const spoken = Array.from({ length: rnd(8) }, () => { const s = rnd(28); return sel(s, s + 1 + rnd(8), who[rnd(3)]) })
      const cases = who.filter(() => rnd(2))
      const owners = rnd(2) ? [who[rnd(3)]] : undefined
      const rest = !!rnd(2)
      const reach = Reach.of(spoken, { cases, rest, owners })
      for (let i = 0; i < 40; i++) {
        const here = spoken.filter((s) => s.startPosition <= i && i < s.endPosition).map((s) => s.codings[0].codeGuid)
        const expected = here.length > 0 ? here.some((c) => cases.includes(c)) : owners ? cases.includes(owners[0]) : rest
        expect(reach.has({ startPosition: i, endPosition: i + 1 }), `${round}:${i}`).toBe(expected)
      }
    }
  })
})

describe('giving turns to cases', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
    useCodeStore.getState().setCodes([code('SAUDE', 'Saúde')])
    useTagStore.setState({ tags: [], categories: [] })
    loadLabiiaState(undefined)
    const text = Array.from({ length: 2000 }, (_, i) => `P${i % 7}: fala`).join('\n')
    useDocumentStore.setState({ sources: [{ guid: 'DOC', name: 'Grupo', sourceType: 'text', selections: [sel(4, 8, 'SAUDE')] }] as unknown as TextSource[], sourceContents: { DOC: text }, folders: [], sourceFolder: {} })
    startUndoAfresh()
  })
  const choices = () => Array.from({ length: 7 }, (_, p) => ({
    label: `P${p}`, to: { name: p === 0 ? 'Moderadora' : `Pessoa ${p}` }, role: p === 0 ? 'moderator' as const : 'participant' as const,
    turns: Array.from({ length: 2000 }, (_, i) => i).filter((i) => i % 7 === p).map((i) => ({ start: i * 9 + 4, end: i * 9 + 8 }))
  }))

  it('takes 2 thousand turns in one step, which one Undo takes back, and keeps the researcher\'s codings', () => {
    expect(assignSpeakers('DOC', choices())).toEqual({ cases: 7, turns: 2000 })
    const { selections } = useDocumentStore.getState().sources[0]
    expect(selections).toHaveLength(2000)
    expect(selections[0].codings.map((c) => c.codeGuid)[0]).toBe('SAUDE')
    expect(projectCases().map((c) => [c.name, c.role, c.aliases])[0]).toEqual(['Moderadora', 'moderator', ['P0']])
    expect(analyticCodes(useCodeStore.getState().codes).map((c) => c.name)).toEqual(['Saúde'])
    expect(useLabiiaState.getState().events).toHaveLength(1)
    useUndoStore.getState().undo()
    expect(useDocumentStore.getState().sources[0].selections).toHaveLength(1)
    expect(projectCases()).toEqual([])
    expect(useLabiiaState.getState().data.cases).toEqual({})
  })

  it('corrects an earlier assignment instead of adding to it', () => {
    assignSpeakers('DOC', choices())
    const [first, second] = projectCases()
    assignSpeakers('DOC', [{ ...choices()[0], to: { codeGuid: second.codeGuid } }])
    const given = useDocumentStore.getState().sources[0].selections[0].codings.map((c) => c.codeGuid)
    expect(given).toEqual(['SAUDE', second.codeGuid])
    expect(given).not.toContain(first.codeGuid)
  })

  it('recognises the same person by name or by another label, and merging keeps both', () => {
    const ana = createCase('Ana Souza', { aliases: ['P1'] })!
    const other = createCase('Aninha')!
    setWholeDocuments(['DOC'], other)
    expect(caseForLabel('ANA  SOUZA', projectCases())?.codeGuid).toBe(ana)
    expect(caseForLabel('p1', projectCases())?.codeGuid).toBe(ana)
    mergeCases([ana, other], ana)
    expect(projectCases()).toEqual([expect.objectContaining({ codeGuid: ana, aliases: ['P1', 'Aninha'], wholeSourceGuids: ['DOC'] })])
    setWholeDocuments(['DOC'], null)
    expect(projectCases()[0].wholeSourceGuids).toEqual([])
  })
})
