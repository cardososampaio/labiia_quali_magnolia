import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData } from '../../src/renderer/models/types'
import { applySurveyCellScope, columnScopedData } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildSurveyAwareColumns } from '../../src/renderer/components/Analysis/survey-grouping'
import type { GroupByEntry } from '../../src/renderer/components/Analysis/group-by'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { countCases, withoutValue, type CasesCell } from '../../src/renderer/labiia/cases/count-cases'
import { shortCount, writtenCount } from '../../src/renderer/labiia/cases/count-cases-text'
import { peopleByCodeTable } from '../../src/renderer/labiia/cases/people-by-code'
import { scopeOfCases } from '../../src/renderer/labiia/cases/scope'
import { tableData } from '../../src/renderer/labiia/tables/export'
import { maskTable } from '../../src/renderer/labiia/redaction/table'
import { localSnapshot } from '../../src/renderer/labiia/redaction/ask'
import { OutputMask } from '../../src/renderer/labiia/redaction/output'
import { i18n } from '../../src/renderer/i18n'
import { focusGroup, institutionalRules, MASKED, openProject, SENSITIVE_PASSAGE, sensitiveInterview } from './fixtures/projects'

// The report's module reaches screens that ask the window about its platform.
vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

beforeEach(async () => { await i18n.changeLanguage('pt-BR') })

const project = (): AnalysisInitData => buildAnalysisInitData('codes-in-documents')

function grid(groupBy: GroupByEntry[], codes = ['X', 'Y'], data = project()) {
  const sources = data.sources.map((s) => s.guid)
  const { columns } = buildSurveyAwareColumns(groupBy, data, sources, new Map(data.sources.map((s) => [s.guid, s.name])))
  return { columns, ...countCases(data, columns, columnScopedData(columns, data), codes) }
}
const who = (cell: CasesCell): string[] => cell.people.map((p) => p.caseGuid)
const byCategory = (categoryGuid: string): GroupByEntry => ({ kind: 'caseCategory', categoryGuid }) as GroupByEntry

describe('counting people', () => {
  beforeEach(() => openProject(focusGroup()))

  it('counts people and not names: two called the same are two', () => {
    const { cells, columns } = grid([byCategory('ROLE')])
    const student = columns.findIndex((c) => c.label.includes('Estudante'))
    expect(who(cells[0][student])).toEqual(['P07', 'P08'])
    expect(writtenCount(cells[0][student])).toBe('2 de 2')
  })

  it('counts of those who speak there, without whoever moderates', () => {
    const { cells, rowTotals } = grid([])
    expect(cells[0].map(shortCount)).toEqual(['2/2', '1/1'])
    expect(cells[1].map(shortCount)).toEqual(['2/2', '0/1'])
    expect(rowTotals.map(shortCount)).toEqual(['2/2', '2/2'])
  })

  it('counts someone in two groups in both, and once in the total', () => {
    const { cells, columns, rowTotals, total } = grid([byCategory('AREA')])
    const at = (label: string): CasesCell => cells[0][columns.findIndex((c) => !c.isSubtotal && c.label.includes(label))]
    expect(who(at('Norte'))).toEqual(['P07', 'P08'])
    expect(who(at('Sul'))).toEqual(['P07'])
    expect(rowTotals[0].people).toEqual([{ caseGuid: 'P07', passages: 2 }, { caseGuid: 'P08', passages: 1 }])
    expect(shortCount(total)).toBe('2/2')
  })

  it('says who has no value of the characteristic instead of counting a zero', () => {
    const groupBy = [byCategory('AGE')]
    const { cells, columns } = grid(groupBy)
    expect(shortCount(cells[0][columns.findIndex((c) => c.label.includes('20'))])).toBe('1/1')
    expect(withoutValue(project(), groupBy, ['F1', 'F2'])).toMatchObject([{ name: 'Idade', missing: ['P08'], notApplicable: [] }])
    // P08 does not speak in the second round.
    expect(withoutValue(project(), groupBy, ['F2'])).toEqual([])
  })

  it('leaves the cell empty where nobody speaks', () => {
    const data = project()
    const none = countCases({ ...data, labiia: { ...data.labiia!, cases: data.labiia!.cases.filter((c) => c.role !== 'participant') } }, [{ id: 'a', sourceGuids: ['F1'] }], new Map(), ['X'])
    expect(shortCount(none.cells[0][0])).toBe('–')
    expect(writtenCount(none.cells[0][0])).toBe('')
  })

  it('counts the same under a filter by case, where the text was cut to their speech', () => {
    const data = project()
    const only = applySurveyCellScope(data, { caseScope: scopeOfCases(data.labiia, ['P08'], ['F1']) })
    const { cells } = countCases(only, [{ id: 'a', sourceGuids: ['F1'] }], new Map(), ['X', 'Y'])
    expect(cells.map(([c]) => who(c))).toEqual([['P08'], ['P08']])
    expect(cells[0][0].eligible).toEqual(['P08'])
  })

  it('counts whole documents of an institution as what it says', () => {
    openProject(institutionalRules())
    const { rowTotals } = grid([], ['A', 'B', 'C'])
    expect(rowTotals.map(who)).toEqual([['CITY', 'STATE'], ['CITY', 'STATE'], ['CITY']])
  })

  it('is what the report shows, with the measure in words', () => {
    openProject(focusGroup(), [{ guid: 'CID', toolType: 'codes-in-documents', name: 'C', config: { codeGuids: ['X', 'Y'], groupBy: [byCategory('AGE')], docFilter: {}, measure: 'cases' } }])
    const html = renderAnalysisItemHtml({ id: 'I', kind: 'analysis', toolType: 'codes-in-documents', refGuid: 'CID', options: {} } as never, 'a')
    expect(html).toContain('1/1')
    expect(html.match(/report-note/g)).toHaveLength(2)
    expect(html).toContain('Idade')
  })
})

describe('the table with a row for each participant and code', () => {
  const written = (names: boolean) => {
    const data = project()
    const { rows, columns, title } = peopleByCodeTable(data, data.sources.map((s) => s.guid), ['X', 'Y'].filter((c) => data.codes.some((k) => k.guid === c)), names)
    return tableData(rows, columns, title)
  }

  it('has everyone who speaks, also without the code, and says when a value is missing', () => {
    openProject(focusGroup())
    const { rows, columns } = written(false)
    expect(rows).toHaveLength(4)
    const column = (name: string) => rows.map((r) => r[columns.findIndex((c) => c.header === name)])
    expect(new Set(column('Idade')).size).toBe(2)
    expect(column('Idade')).not.toContain(null)
    expect(column('Bairro')[0]).toBe('Norte; Sul')
    expect(rows.map((r) => r.slice(-2))).toEqual([[1, 2], [1, 1], [1, 1], [1, 1]])
  })

  it('has the names only when asked for, and never a passage', () => {
    openProject(sensitiveInterview())
    expect(JSON.stringify(written(false))).not.toContain(MASKED)
    expect(JSON.stringify(written(true))).toContain(MASKED)
    expect(JSON.stringify(written(true))).not.toContain(SENSITIVE_PASSAGE)
  })

  it('hides a marked name when the person asks for the table masked', async () => {
    openProject(sensitiveInterview())
    const data = project()
    const table = maskTable(new OutputMask((await localSnapshot())!), peopleByCodeTable(data, ['S1'], ['X'], true))
    expect(JSON.stringify(tableData(table.rows, table.columns, table.title))).not.toContain(MASKED)
  })
})
