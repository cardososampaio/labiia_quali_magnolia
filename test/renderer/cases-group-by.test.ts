import { describe, it, expect, beforeAll, vi } from 'vitest'
import type { AnalysisInitData, AnalysisToolType, Code, PlainTextSelection, Query, TextSource, CodeCondition } from '../../src/renderer/models/types'
import type { DConn, DNode } from '../../src/renderer/utils/document-graph'
import {
  applySurveyCellScope, cellScopeOf, codeFrequencyInSource, codeRowTotal, columnScopedData, countCodeInSource,
  filteredSourcesOf, resultRowTotal, resultsInColumn
} from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildSurveyAwareColumns, type AnalysisColumn } from '../../src/renderer/components/Analysis/survey-grouping'
import { parseGroupByDrop, type GroupByEntry } from '../../src/renderer/components/Analysis/group-by'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { runResultsQueries } from '../../src/renderer/components/Analysis/ResultsInDocuments'
import { countWords, sourceTexts, wordCondition, wordFilter } from '../../src/renderer/components/Analysis/word-counts'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { cellOfColumns, narrowQueryToCell, queryForCell } from '../../src/renderer/utils/narrow-query'
import { anyCodeRow } from '../../src/renderer/labiia/any-code-frequency'
import { caseCategories, columnForQuery, totalOfCaseColumns } from '../../src/renderer/labiia/cases/group-choices'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { liveResolveFilter, useQueryStore } from '../../src/renderer/stores/query-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// The report's module reaches screens that ask the window about its platform.
vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

// A column of a case, or of a value of a characteristic of cases: the number
// in it, its percentage, the Total, the report and what a click shows must be
// the same speech.

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const codes: Code[] = [
  code('SAUDE', 'Saúde'), code('ESCOLA', 'Escola'),
  { ...code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana'), code('BIA', 'Bia'), code('MOD', 'Moderadora')]), isCodable: false }
]
const GROUP = 'M: Como foi o posto? Ana: O posto 😀 fechou. Bia: A escola e o posto. Ana: Muito posto.'
const INTERVIEW = 'Quando? Em maio, no posto da escola.'
const LAW = 'Lei do posto.'
const contents = { GROUP, INTERVIEW, LAW }
const at = (text: string, part: string, from = 0): [number, number] => {
  const i = text.indexOf(part, from)
  return [[...text.slice(0, i)].length, [...text.slice(0, i + part.length)].length]
}
let n = 0
const sel = ([start, end]: [number, number], ...codeGuids: string[]): PlainTextSelection =>
  ({ guid: `S${++n}`, startPosition: start, endPosition: end, codings: codeGuids.map((c, i) => ({ guid: `S${n}-${i}`, codeGuid: c })) }) as PlainTextSelection

const sources: TextSource[] = [
  { guid: 'GROUP', name: 'Grupo.txt', sourceType: 'text', selections: [
    sel(at(GROUP, 'Como foi o posto?'), 'MOD'), sel(at(GROUP, 'O posto 😀 fechou.'), 'ANA'), sel(at(GROUP, 'A escola e o posto.'), 'BIA'), sel(at(GROUP, 'Muito posto.'), 'ANA'),
    sel(at(GROUP, 'Como foi'), 'SAUDE'),
    sel(at(GROUP, 'o posto', GROUP.indexOf('A escola')), 'SAUDE'),
    sel(at(GROUP, 'posto 😀'), 'SAUDE'),
    // From Bia's speech into Ana's last one.
    sel(at(GROUP, 'posto. Ana: Muito'), 'SAUDE'),
    sel(at(GROUP, 'escola'), 'ESCOLA')
  ] },
  { guid: 'INTERVIEW', name: 'Entrevista.txt', sourceType: 'text', selections: [sel(at(INTERVIEW, 'Quando?'), 'MOD'), sel(at(INTERVIEW, 'posto'), 'SAUDE'), sel(at(INTERVIEW, 'escola'), 'ESCOLA')] },
  { guid: 'LAW', name: 'Lei.txt', sourceType: 'text', selections: [sel(at(LAW, 'posto'), 'SAUDE')] }
] as unknown as TextSource[]

const tag = (guid: string, categoryGuid: string, memberCodeGuids: string[], memberSourceGuids: string[] = []) =>
  ({ guid, name: guid, value: guid, categoryGuid, memberCodeGuids, memberSourceGuids })
const tags = [tag('F', 'G', ['ANA']), tag('Masc', 'G', ['BIA']), tag('Norte', 'H', [], ['GROUP']), tag('Sul', 'I', ['BIA'], ['LAW'])]
const categories = [{ guid: 'G', name: 'Gênero' }, { guid: 'H', name: 'Região' }, { guid: 'I', name: 'Zona' }]

const cases = {
  ANA: { codeGuid: 'ANA', role: 'participant' as const, aliases: [], wholeSourceGuids: ['INTERVIEW'] },
  BIA: { codeGuid: 'BIA', role: 'participant' as const, aliases: [], wholeSourceGuids: [] },
  MOD: { codeGuid: 'MOD', role: 'moderator' as const, aliases: ['M'], wholeSourceGuids: [] }
}

const box = (id: string, more: Partial<DNode>): DNode => ({ id, kind: 'case', x: 0, y: 0, ...more })
const graph = (node: DNode): { nodes: DNode[]; conns: DConn[] } =>
  ({ nodes: [node, { id: 'R', kind: 'result', x: 0, y: 0 }], conns: [{ id: 'r', from: node.id, to: 'R', toPort: 0 }] })
const PARTICIPANTS = { graph: graph(box('A', { caseMode: 'participants' })) }

const savedConfigs = () => {
  const groupBy: GroupByEntry[] = [{ kind: 'cases' }]
  return [
    { guid: 'CID', toolType: 'codes-in-documents' as AnalysisToolType, name: 'CID', config: { codeGuids: ['SAUDE', 'ESCOLA'], groupBy } },
    { guid: 'FREQ', toolType: 'code-frequencies' as AnalysisToolType, name: 'FREQ', config: { codeGuids: ['SAUDE', 'ESCOLA'], groupBy } },
    { guid: 'ORDER', toolType: 'code-orders' as AnalysisToolType, name: 'ORDER', config: { codeGuids: ['SAUDE', 'ESCOLA'], groupBy } },
    { guid: 'WORDS', toolType: 'word-frequencies' as AnalysisToolType, name: 'WORDS', config: { groupBy, includeWords: '', excludeWords: '' } },
    { guid: 'RES', toolType: 'results-in-documents' as AnalysisToolType, name: 'RES', config: { queryGuids: ['Q'], groupBy } }
  ]
}

const membership = { sourceMembersByTag: {}, respondentMembersByTag: {}, questionMembersByTag: {} }
const run = (query: Query | null) => (query ? executeQuery(query, sources, contents, codes, tags as never) : [])
const byCode = (codeGuid: string): CodeCondition => ({ type: 'code', codeGuid })

const BIA_ONLY: Query['documentFilter'] = { graph: graph(box('B', { caseGuids: ['BIA'] })) }

beforeAll(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes(codes)
  useTagStore.setState({ tags: tags as never, categories })
  useLabiiaState.setState({ data: { ...EMPTY_DATA, cases } })
  useDocumentStore.setState({ sources, sourceContents: contents, folders: [], sourceFolder: {} })
  useProjectStore.setState({ savedAnalyses: savedConfigs() as never })
  useQueryStore.setState({ savedQueries: [{ guid: 'Q', name: 'Saúde de Bia', query: { documentFilter: BIA_ONLY, codeCondition: byCode('SAUDE') } }] as never })
})

/** What a tool reads, under the filter chosen in From these documents. */
function screen(groupBy: GroupByEntry[], docFilter: Record<string, unknown> = {}, includeSubtotals = true) {
  const data = applySurveyCellScope(buildAnalysisInitData('codes-in-documents'), docFilter)
  const filtered = filteredSourcesOf(data, docFilter)
  const names = new Map(data.sources.map((s) => [s.guid, s.name]))
  const { columns } = buildSurveyAwareColumns(groupBy, data, filtered, names, { includeSubtotals })
  return { data, filtered, columns, colData: columnScopedData(columns, data), docFilter }
}
type Screen = ReturnType<typeof screen>

/** What the main window runs when a number is clicked. */
function clicked(s: Screen, condition: CodeCondition, over: { sourceGuids: string[]; caseScope?: AnalysisColumn['caseScope'] }) {
  const docs = over.sourceGuids.filter((g) => s.filtered.includes(g))
  return run(queryForCell({ documentFilter: {}, codeCondition: condition }, docs, cellScopeOf(s.docFilter, over, s.data), membership, new Set()))
}

const cell = (s: Screen, column: AnalysisColumn, codeGuid: string): number =>
  column.sourceGuids.reduce((sum, g) => sum + countCodeInSource(s.colData.get(column.id)!, g, codeGuid), 0)
const named = (s: Screen, label: string): AnalysisColumn => s.columns.find((c) => c.label === label)!

const GROUPINGS: [string, GroupByEntry[]][] = [['by case', [{ kind: 'cases' }]], ['by a characteristic of cases', [{ kind: 'caseCategory', categoryGuid: 'G' }]]]
const FILTERS: [string, Record<string, unknown>][] = [['the whole project', {}], ['participants only', PARTICIPANTS]]

describe.each(GROUPINGS)('codes in documents, %s', (_name, groupBy) => {
  it.each(FILTERS)('counts in each cell and Total what a click on it shows: %s', (_filter, docFilter) => {
    const s = screen(groupBy, docFilter)
    for (const codeGuid of ['SAUDE', 'ESCOLA']) {
      for (const column of s.columns) {
        expect(clicked(s, byCode(codeGuid), column), `${column.label} ${codeGuid}`).toHaveLength(cell(s, column, codeGuid))
      }
      const total = totalOfCaseColumns(s.columns)!
      expect(clicked(s, byCode(codeGuid), total), `Total ${codeGuid}`).toHaveLength(codeRowTotal(s.columns, s.colData, s.data, codeGuid))
    }
  })
})

describe('what the columns of cases hold', () => {
  it('counts a passage of two people in both columns and once in the Total, and leaves the moderator out of it', () => {
    const s = screen([{ kind: 'caseCategory', categoryGuid: 'G' }])
    // Ana: her "posto 😀", the passage across both, and the interview. Bia: the
    // passage across both and her "o posto". Then their subtotal, each once, and
    // Others: Lei has no case. The moderator has no value, and is in none.
    expect(s.columns.map((c) => cell(s, c, 'SAUDE'))).toEqual([3, 2, 4, 1])
    expect(codeRowTotal(s.columns, s.colData, s.data, 'SAUDE')).toBe(5)
  })

  it('keeps under "participants only" the same numbers for each participant', () => {
    const all = screen([{ kind: 'cases' }])
    const participants = screen([{ kind: 'cases' }], PARTICIPANTS)
    for (const label of ['Ana', 'Bia']) expect(cell(participants, named(participants, label), 'SAUDE')).toBe(cell(all, named(all, label), 'SAUDE'))
    expect(participants.columns.map((c) => c.label)).not.toContain('Moderadora')
  })

  it('has no Total of its own when no column is of cases', () => {
    expect(totalOfCaseColumns(screen([{ kind: 'category', categoryGuid: 'H' }]).columns)).toBeUndefined()
  })
})

describe('code frequencies by case', () => {
  const own = { GROUP: 'O posto 😀 fechou.Muito posto.', INTERVIEW: ' Em maio, no posto da escola.' }
  const size = (text: string) => [...text].length

  it('is a percentage of what the case says, averaged over the documents it speaks in', () => {
    const s = screen([{ kind: 'cases' }], {}, false)
    const ana = named(s, 'Ana')
    const value = ana.sourceGuids.reduce((sum, g) => sum + codeFrequencyInSource(s.colData.get(ana.id)!, g, 'SAUDE'), 0) / ana.sourceGuids.length
    const expected = ((size('posto 😀') + size('Muito')) / size(own.GROUP) + size('posto') / size(own.INTERVIEW)) / 2 * 100
    expect(value).toBeCloseTo(expected, 10)
  })

  it('measures "any code" over the same speech, overlaps once', () => {
    const s = screen([{ kind: 'cases' }], {}, false)
    const anyAna = anyCodeRow(s.columns, s.data, s.colData)[s.columns.indexOf(named(s, 'Ana'))]
    const expected = ((size('posto 😀') + size('Muito')) / size(own.GROUP) + (size('posto') + size('escola')) / size(own.INTERVIEW)) / 2 * 100
    expect(anyAna).toBeCloseTo(expected, 10)
  })
})

describe('code order by case', () => {
  it('places each passage within what the case says', () => {
    const s = screen([{ kind: 'cases' }], {}, false)
    for (const row of s.columns) {
      const data = s.colData.get(row.id)!
      for (const g of row.sourceGuids) {
        for (const passage of data.sourceSelections[g] ?? []) {
          expect(passage.startPosition).toBeGreaterThanOrEqual(0)
          expect(passage.endPosition).toBeLessThanOrEqual([...data.sourceContents[g]].length)
        }
      }
    }
  })
})

describe('word frequencies by case', () => {
  const words = (data: AnalysisInitData, guids: string[]) => countWords(guids.flatMap((g) => sourceTexts(data, g)), wordFilter('', '')).get('posto') ?? 0

  it.each(FILTERS)('counts for each case and overall what a search for the word finds: %s', (_filter, docFilter) => {
    const s = screen([{ kind: 'cases' }], docFilter)
    for (const series of s.columns) {
      expect(clicked(s, wordCondition('posto'), series), series.label).toHaveLength(words(s.colData.get(series.id)!, series.sourceGuids))
    }
    const total = totalOfCaseColumns(s.columns)!
    const counted = columnScopedData([{ id: 'T', caseScope: total.caseScope }], s.data).get('T')!
    expect(clicked(s, wordCondition('posto'), total)).toHaveLength(words(counted, total.sourceGuids))
  })
})

describe('results in documents by case, of a query that reads one case', () => {
  const query = (): Query => ({ documentFilter: BIA_ONLY, codeCondition: byCode('SAUDE') })

  it('counts in each cell and Total what both the query and the column read', () => {
    const { queryResults, queryScopes } = runResultsQueries(['Q'], new Map([['Q', { query: query() }]]), [])
    const results = queryResults.get('Q')!
    const data = buildAnalysisInitData('results-in-documents')
    const names = new Map(data.sources.map((s) => [s.guid, s.name]))
    const { columns } = buildSurveyAwareColumns([{ kind: 'cases' }], data, [...new Set(results.map((r) => r.sourceGuid))], names)
    const cells = columns.map((c) => columnForQuery(c, queryScopes.get('Q')))
    const click = (over: { sourceGuids: string[]; scope: Parameters<typeof narrowQueryToCell>[1]['scope'] }) =>
      run(narrowQueryToCell({ ...query(), documentFilter: liveResolveFilter(BIA_ONLY).documentFilter }, over, membership))
    columns.forEach((c, i) => {
      expect(click({ sourceGuids: c.sourceGuids, scope: { caseScope: c.caseScope } }), c.label).toHaveLength(resultsInColumn(results, cells[i], data).length)
    })
    // The passage that runs from Bia into Ana is not Ana's under a query of Bia.
    expect(columns.map((c, i) => [c.label, resultsInColumn(results, cells[i], data).length])).toContainEqual(['Ana', 0])
    const all = cellOfColumns(columns, undefined, membership)
    expect(click(all)).toHaveLength(resultRowTotal(results, cells, data))
  })
})

describe('what is dragged to "Grouped by"', () => {
  const drop = (mime: string, value: string) => parseGroupByDrop(
    { dataTransfer: { types: [mime], getData: (type: string) => (type === mime ? value : '') } } as unknown as React.DragEvent,
    buildAnalysisInitData('codes-in-documents')
  ).map((e) => e.kind)
  const category = (categoryGuid: string) => drop('application/x-magnolia-category', JSON.stringify({ categoryGuid }))

  it('tells cases, their characteristics and those of documents apart', () => {
    expect(drop('application/x-labiia-cases', '["ANA"]')).toEqual(['cases'])
    expect(category('G')).toEqual(['caseCategory'])
    expect(category('H')).toEqual(['category'])
    expect(category('I')).toEqual(['caseCategory', 'category'])
    expect(caseCategories(buildAnalysisInitData('codes-in-documents')).map((c) => c.guid)).toEqual(['G', 'I'])
  })
})

describe('the report', () => {
  const html = (guid: string, toolType: AnalysisToolType) =>
    renderAnalysisItemHtml({ id: guid, kind: 'analysis', refGuid: guid, toolType, options: {} } as never, 'a')
  /** The counts (or, of Code Frequencies, the percentages) in the table row
   *  that names `name`, in order. */
  const row = (table: string, name: string, percentages = false): number[] => {
    const found = table.split('<tr').find((r) => r.includes(`>${name}</td>`))!
    return [...found.split(`>${name}</td>`)[1].matchAll(percentages ? />([\d.]+)%</g : />(\d+)</g)].map((m) => Number(m[1]))
  }

  it('gives the counts of Codes in Documents as on screen', () => {
    const s = screen([{ kind: 'cases' }])
    // Every column, the subtotal of the cases among them, then the Total.
    const counted = s.columns.map((c) => cell(s, c, 'SAUDE'))
    expect(row(html('CID', 'codes-in-documents'), 'Saúde')).toEqual([...counted, codeRowTotal(s.columns, s.colData, s.data, 'SAUDE')])
  })

  it('gives the percentages of Code Frequencies as on screen', () => {
    const s = screen([{ kind: 'cases' }], {}, false)
    const percent = s.columns.map((c) => c.sourceGuids.reduce((sum, g) => sum + codeFrequencyInSource(s.colData.get(c.id)!, g, 'SAUDE'), 0) / c.sourceGuids.length)
    const out = html('FREQ', 'code-frequencies')
    const shown = row(out, 'Saúde', true)
    expect(shown).toHaveLength(percent.length)
    shown.forEach((v, i) => expect(v).toBeCloseTo(percent[i], 0))
    const any = row(out, 'Any code', true)
    expect(any).toHaveLength(percent.length)
    any.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(shown[i]))
  })

  it('lists in Code Order only what each case says', () => {
    const s = screen([{ kind: 'cases' }], {}, false)
    const chips = html('ORDER', 'code-orders').split('<tr').filter((r) => r.includes('co-seq'))
    for (const column of s.columns) {
      const found = chips.find((r) => r.includes(`>${column.label}</td>`))!
      expect(found.split('co-chip').length - 1, column.label).toBe(cell(s, column, 'SAUDE') + cell(s, column, 'ESCOLA'))
    }
  })

  it('counts the words of each case and overall as on screen', () => {
    const s = screen([{ kind: 'cases' }])
    const values = row(html('WORDS', 'word-frequencies'), 'posto')
    const each = s.columns.map((c) => clicked(s, wordCondition('posto'), c).length)
    expect(values).toEqual([...each, clicked(s, wordCondition('posto'), totalOfCaseColumns(s.columns)!).length])
  })

  it('counts the results of a query in each case as on screen', () => {
    const values = row(html('RES', 'results-in-documents'), 'Saúde de Bia')
    // Ana, Bia, the moderator and the Total.
    expect(values.slice(0, 4)).toEqual([0, 2, 0, 2])
  })
})
