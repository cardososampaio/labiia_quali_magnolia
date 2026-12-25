import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData, Query } from '../../src/renderer/models/types'
import { applySurveyCellScope, columnScopedData, countCodeInSource } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildSurveyAwareColumns } from '../../src/renderer/components/Analysis/survey-grouping'
import { buildDisplayRows, countInScope, entryKey, fullLabel, liveLeafKeys, queryArgsForScope, type DisplayRow, type FrameworkMatrixConfig, type SummaryRowEntry } from '../../src/renderer/components/Analysis/framework-matrix-model'
import type { GroupByEntry } from '../../src/renderer/components/Analysis/group-by'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { queryForCell } from '../../src/renderer/utils/narrow-query'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { deleteCases, mergeCases, renameCase } from '../../src/renderer/labiia/cases/edit'
import { cellText, namedByMatrix, rowsOfCaseColumns, rowsOfCases, sameRow, withCaseRows } from '../../src/renderer/labiia/cases/matrix-rows'
import { foldedWhenLarge } from '../../src/renderer/labiia/cases/matrix-size'
import { saidParts } from '../../src/renderer/labiia/cases/said-parts'
import { normalizeState } from '../../src/renderer/labiia/state/model'
import { labiiaData } from '../../src/renderer/labiia/state/store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { code, focusGroup, openProject, sel, source, type FixtureProject } from './fixtures/projects'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'

// The report's module reaches screens that ask the window about its platform.
vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

const data = (): AnalysisInitData => buildAnalysisInitData('framework-matrix')
const matrix = (rows: SummaryRowEntry[], more: Partial<FrameworkMatrixConfig> = {}): FrameworkMatrixConfig => ({ rows, codeGuids: ['X', 'Y'], summaries: {}, collapsed: [], ...more })
const rowsOf = (rows: SummaryRowEntry[], more: Partial<FrameworkMatrixConfig> = {}, d = data()): DisplayRow[] => buildDisplayRows(d, matrix(rows, more))
const person = (caseGuid: string, more = {}): SummaryRowEntry => ({ kind: 'case', caseGuid, ...more })
const counts = (rows: DisplayRow[], codeGuid = 'X', d = data()): number[] => rows.map((r) => countInScope(d, r.scope, codeGuid))
const numbers = (rows: DisplayRow[]): Record<string, number> => Object.fromEntries(rows.map((r) => [r.path, countInScope(data(), r.scope, 'X')]))

/** What a click on a cell lists. */
function opened(row: DisplayRow, codeGuid: string) {
  const args = queryArgsForScope(row.scope)
  if (!args) return []
  const query = { guid: 'Q', name: '', documentFilter: {}, codeCondition: { type: 'code', codeGuid } } as unknown as Query
  const narrowed = queryForCell(query, args.sourceGuids, args.cellScope, { respondentTagMembers: {}, questionTagMembers: {}, tagMembers: {} } as never, new Set())
  const { sources, sourceContents, sourceFolder, folders } = useDocumentStore.getState()
  return executeQuery(narrowed!, sources, sourceContents, useCodeStore.getState().flatCodes(), [], sourceFolder, folders)
}

beforeEach(() => { openProject(focusGroup()); startUndoAfresh() })

describe('a row of the matrix for a case', () => {
  it('counts what the case says in every document, and opens exactly that', () => {
    const rows = rowsOf([person('P07'), person('P08')])
    expect(counts(rows)).toEqual([2, 1])
    expect(opened(rows[0], 'X').map((r) => r.selectionGuid)).toEqual(['F1-x-p07', 'F2-x-p07'])
    expect(opened(rows[1], 'X').map((r) => r.selectionGuid)).toEqual(['F1-x-p08'])
  })

  it('does not lend a case what only another says', () => {
    const project = focusGroup()
    project.sources[0].selections = project.sources[0].selections.filter((s) => s.guid !== 'F1-x-p08')
    openProject(project)
    const rows = rowsOf([person('P07'), person('P08')])
    expect(counts(rows)).toEqual([2, 0])
    expect(opened(rows[1], 'X')).toEqual([])
  })

  it('counts a passage of two people once for each, and shows in each which part is theirs', () => {
    const rows = rowsOf([person('P07'), person('P08')])
    expect(counts(rows, 'Y')).toEqual([1, 1])
    const said = rows.map((r) => saidParts(opened(r, 'Y')[0]).filter((p) => p.said).map((p) => p.text))
    expect(said).toEqual([['é longe.'], ['Perto não']])
    // The passage itself is not cut.
    expect(saidParts(opened(rows[0], 'Y')[0]).map((p) => p.text).join('')).toBe('é longe. P08: Perto não')
    // One that is all of one person's is not divided.
    expect(opened(rows[0], 'X')[0].said).toBeUndefined()
  })

  it('has a row for each document under it, when asked', () => {
    const rows = rowsOf([person('P07', { byDocument: true }), person('P08', { byDocument: true })])
    expect(numbers(rows)).toEqual({ 'case:P07': 2, 'case:P07/case-doc:P07:F1': 1, 'case:P07/case-doc:P07:F2': 1, 'case:P08': 1, 'case:P08/case-doc:P08:F1': 1 })
    expect(rowsOf([person('P07', { byDocument: true })], { collapsed: ['case:P07'] })).toHaveLength(1)
  })

  it('goes on showing a document something was written about after the documents are put away', () => {
    const rows = rowsOf([person('P07')], { summaries: { 'case-doc:P07:F2|X': 'mudou' } })
    expect(rows.map((r) => r.path)).toEqual(['case:P07', 'case:P07/case-doc:P07:F2'])
  })

  it('tells apart two people of the same name', () => {
    const rows = rowsOf([person('P07'), person('P08')])
    expect(rows.map(fullLabel)).toEqual(['Maria (P07)', 'Maria (P08)'])
    expect(new Set(rows.map((r) => r.key)).size).toBe(2)
  })
})

describe('the cases of a characteristic', () => {
  it('make a group that counts what they say together, each passage once', () => {
    const rows = rowsOf([{ kind: 'caseCategory', categoryGuid: 'ROLE' }])
    expect(rows.map((r) => [r.key, r.memberCount])).toEqual([['case-category:ROLE', 2], ['case-tag:STUDENT', 2], ['case:P07', undefined], ['case:P08', undefined]])
    expect(counts(rows)).toEqual([3, 3, 2, 1])
    expect(counts(rows, 'Y')).toEqual([1, 1, 1, 1])
    expect(opened(rows[0], 'Y')).toHaveLength(1)
  })

  it('a case with two values is in both, and once in the whole', () => {
    const rows = rowsOf([{ kind: 'caseCategory', categoryGuid: 'AREA' }])
    expect(numbers(rows)).toMatchObject({ 'case-category:AREA': 3, 'case-category:AREA/case-tag:NORTH': 3, 'case-category:AREA/case-tag:SOUTH': 2 })
    expect(rows[0].memberCount).toBe(2)
  })

  it('keep the text of a case that left the group', () => {
    const entry: SummaryRowEntry = { kind: 'caseTag', tagGuid: 'AGE-20', kept: ['case:P08'] }
    const rows = rowsOf([entry], { summaries: { 'case:P08|X': 'texto' } })
    expect(rows.map((r) => [r.key, r.orphanOf])).toEqual([['case-tag:AGE-20', undefined], ['case:P07', undefined], ['case:P08', 'caseTag']])
    expect(liveLeafKeys(data(), entry)).toEqual(['case:P07'])
  })
})

describe('coming from the crosstab', () => {
  const carried = (groupBy: GroupByEntry[], docFilter?: Parameters<typeof applySurveyCellScope>[1]) => {
    const whole = data()
    const d = docFilter ? applySurveyCellScope(whole, docFilter) : whole
    const { columns } = buildSurveyAwareColumns(groupBy, d, d.sources.map((s) => s.guid), new Map(), { includeSubtotals: true })
    const entries = rowsOfCaseColumns(columns, d, whole.labiia)
    const inColumn = (id: string): number => {
      const col = columns.find((c) => c.id === id)!
      const scoped = columnScopedData([col], d).get(col.id) ?? d
      return col.sourceGuids.reduce((n, g) => n + countCodeInSource(scoped, g, 'X'), 0)
    }
    return { columns, entries, inColumn }
  }

  it('gives each column of a case a row with the same number, the moderator with them', () => {
    const { entries, inColumn } = carried([{ kind: 'cases' }])
    expect([...entries.keys()]).toEqual(['case:P07', 'case:P08', 'case:MOD'])
    expect(counts(rowsOf([...entries.values()]))).toEqual([...entries.keys()].map(inColumn))
    // Nothing was left out, so a document coded later will be in the rows too.
    expect([...entries.values()].every((e) => e.kind === 'case' && !e.sourceGuids)).toBe(true)
  })

  it('gives a characteristic one entry, whose values have the numbers of the columns', () => {
    const { entries, inColumn, columns } = carried([{ kind: 'caseCategory', categoryGuid: 'AREA' }])
    expect([...entries.values()]).toEqual([{ kind: 'caseCategory', categoryGuid: 'AREA', name: 'Bairro' }])
    const byKey = numbers(rowsOf([...entries.values()]))
    for (const c of columns.filter((x) => x.caseScope && !x.isSubtotal)) expect(byKey[`case-category:AREA/case-tag:${c.id.split(':')[2]}`]).toBe(inColumn(c.id))
  })

  it('keeps to the documents the crosstab was limited to', () => {
    const whole = data()
    const { columns } = buildSurveyAwareColumns([{ kind: 'cases' }], whole, ['F1'], new Map(), { includeSubtotals: true })
    const entries = [...rowsOfCaseColumns(columns, whole, whole.labiia).values()]
    expect(entries[0]).toMatchObject({ caseGuid: 'P07', sourceGuids: ['F1'] })
    expect(counts(rowsOf(entries)).slice(0, 2)).toEqual([1, 1])
  })
})

describe('what is written stays with the person', () => {
  const written = { 'case:P07|X': 'sobre a P07', 'case:P08|X': 'sobre a P08' }

  it('when the case is renamed', () => {
    renameCase('P07', 'Joana')
    const [row] = rowsOf([person('P07', { name: 'Maria' })], { summaries: written })
    expect([row.label, cellText(written, row, 'X')]).toEqual(['Joana', 'sobre a P07'])
  })

  it('when it is deleted: the row says so and keeps the text', () => {
    deleteCases(['P08'])
    const [row] = rowsOf([person('P08', { name: 'Maria' })], { summaries: written })
    expect(row).toMatchObject({ label: 'Maria', missing: true })
    expect(cellText(written, row, 'X')).toBe('sobre a P08')
    expect(queryArgsForScope(row.scope)).toBeNull()
  })

  it('when it is merged: one row, with the texts of both, and undoing brings the two back', () => {
    const entries = [person('P07'), person('P08')]
    mergeCases(['P07', 'P08'], 'P07')
    expect(labiiaData().cases.P07.mergedFrom).toEqual(['P08'])
    const rows = rowsOf(entries, { summaries: written })
    expect(rows).toHaveLength(1)
    expect(counts(rows)).toEqual([3])
    expect(cellText(written, rows[0], 'X')).toBe('sobre a P07\nsobre a P08')
    useUndoStore.getState().undo()
    const back = rowsOf(entries, { summaries: written })
    expect(back.map((r) => cellText(written, r, 'X'))).toEqual(['sobre a P07', 'sobre a P08'])
  })

  it('when only the merged case had a row, and it is still in its place', () => {
    mergeCases(['P07', 'P08'], 'P07')
    const rows = rowsOf([{ kind: 'doc', sourceGuid: 'F1' }, person('P08')], { summaries: written })
    expect(rows.map((r) => [r.key, r.entryIndex])).toEqual([['doc:F1', 0], ['case:P07', 1]])
    expect(sameRow(data(), entryKey(person('P08')), 'case:P07')).toBe(true)
  })

  it('when the case it was merged into is merged too', () => {
    mergeCases(['P08', 'MOD'], 'MOD')
    mergeCases(['MOD', 'P07'], 'P07')
    expect(labiiaData().cases.P07.mergedFrom!.slice().sort()).toEqual(['MOD', 'P08'])
    expect(cellText(written, rowsOf([person('P08')], { summaries: written })[0], 'X')).toBe('sobre a P07\nsobre a P08')
  })

  it('and another copy is known to have written about a case only when it did', () => {
    const matrixWith = (config: unknown) => [{ toolType: 'framework-matrix', config }]
    expect(namedByMatrix(matrixWith(matrix([person('P07')])), 'P07')).toBe(true)
    expect(namedByMatrix(matrixWith(matrix([], { summaries: { 'case-doc:P07:F1|X': 'a' } })), 'P07')).toBe(true)
    expect(namedByMatrix(matrixWith(matrix([person('P08')])), 'P07')).toBe(false)
  })

  it('when the project is saved and opened again', () => {
    mergeCases(['P07', 'P08'], 'P07')
    const { data: read } = normalizeState(JSON.parse(JSON.stringify(labiiaData())))
    expect(read.cases.P07.mergedFrom).toEqual(['P08'])
    // A case that never was merged says nothing of it.
    expect('mergedFrom' in read.cases.MOD).toBe(false)
  })

  it('in the report, with the numbers of no one else', () => {
    openProject(focusGroup(), [{ guid: 'M', toolType: 'framework-matrix', name: 'Matriz', config: matrix([person('P07'), person('P08')], { summaries: written }) }])
    const html = renderAnalysisItemHtml({ id: 'I', kind: 'analysis', toolType: 'framework-matrix', refGuid: 'M', options: {} } as never, 'a')
    expect(html).toContain('Maria (P07)')
    expect(html).toContain('sobre a P08')
  })
})

describe('adding cases as rows', () => {
  it('leaves whoever moderates out until asked for', () => {
    expect(rowsOfCases(data(), 'participant').map(entryKey)).toEqual(['case:P07', 'case:P08'])
    expect(rowsOfCases(data(), 'moderator').map(entryKey)).toEqual(['case:MOD'])
  })

  it('does not repeat a row, and opens or puts away its documents', () => {
    const plain = withCaseRows(data(), [{ kind: 'doc', sourceGuid: 'F1' }, person('P07', { kept: ['case-doc:P07:F1'] })], rowsOfCases(data(), 'participant', true))
    expect(plain.map(entryKey)).toEqual(['doc:F1', 'case:P07', 'case:P08'])
    expect(plain[1]).toMatchObject({ byDocument: true, kept: ['case-doc:P07:F1'] })
    expect(withCaseRows(data(), plain, rowsOfCases(data(), 'participant'))[1]).toMatchObject({ byDocument: undefined })
  })
})

describe('a large matrix', () => {
  /** 200 people in 40 groups of five, each speaking five times. */
  function large(): FixtureProject {
    const people = Array.from({ length: 200 }, (_, i) => `C${i}`)
    const contents: Record<string, string> = {}
    const sources = Array.from({ length: 40 }, (_, d) => {
      const text = 'fala '.repeat(25)
      contents[`D${d}`] = text
      return source(`D${d}`, `Grupo ${d}`, Array.from({ length: 25 }, (_, k) => [
        sel(`D${d}-s${k}`, [k * 5, k * 5 + 5], people[d * 5 + (k % 5)]), sel(`D${d}-x${k}`, [k * 5, k * 5 + 4], 'X')
      ]).flat())
    })
    return {
      contents, sources, categories: [], tags: [], codes: [code('X', 'Acesso'), code('Y', 'Y'), code(SYSTEM_ROOT_GUID.cases, 'Casos', people.map((g) => code(g, g)), false)],
      labiia: { ...EMPTY_DATA, cases: Object.fromEntries(people.map((codeGuid) => [codeGuid, { codeGuid, role: 'participant' as const, aliases: [], wholeSourceGuids: [] }])) }
    }
  }

  it('starts with its groups folded, and is ready without a wait', () => {
    openProject(large())
    const d = data()
    const config = matrix(rowsOfCases(d, 'participant', true), { codeGuids: ['X', 'Y', 'X2', 'Y2', 'Z'] })
    const start = performance.now()
    const collapsed = foldedWhenLarge(d, config)
    const rows = buildDisplayRows(d, { ...config, collapsed })
    const total = counts(rows, 'X', d).reduce((a, b) => a + b, 0)
    const ms = performance.now() - start
    expect(rows).toHaveLength(200)
    expect(total).toBe(1000)
    expect(ms).toBeLessThan(1000)
    // A small one is left as it is.
    openProject(focusGroup())
    expect(foldedWhenLarge(data(), matrix(rowsOfCases(data(), 'participant', true)))).toEqual([])
  })
})
