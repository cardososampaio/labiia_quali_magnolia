import { describe, it, expect, vi } from 'vitest'
import type { AnalysisInitData } from '../../src/renderer/models/types'
import { applySurveyCellScope, cellScopeOf, columnScopedData, countCodeInSource } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildSurveyAwareColumns } from '../../src/renderer/components/Analysis/survey-grouping'
import type { GroupByEntry } from '../../src/renderer/components/Analysis/group-by'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { comparedPassages, firstToCompare, groupedPassages } from '../../src/renderer/labiia/compare-passages/model'
import { OutputMask } from '../../src/renderer/labiia/redaction/output'
import { localSnapshot } from '../../src/renderer/labiia/redaction/ask'
import { maskTable } from '../../src/renderer/labiia/redaction/table'
import { focusGroup, institutionalRules, openProject, sensitiveInterview, MASKED, SENSITIVE_PASSAGE } from './fixtures/projects'

vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

function crosstab(groupBy: GroupByEntry[], filter: Parameters<typeof applySurveyCellScope>[1] = {}) {
  const everything: AnalysisInitData = buildAnalysisInitData('codes-in-documents')
  const data = applySurveyCellScope(everything, filter)
  const guids = data.sources.map((s) => s.guid)
  const { columns } = buildSurveyAwareColumns(groupBy, data, guids, new Map(data.sources.map((s) => [s.guid, s.name])))
  const scoped = columnScopedData(columns, data)
  return {
    columns,
    count: (code: string, id: string): number => { const c = columns.find((x) => x.id === id)!; return c.sourceGuids.reduce((n, g) => n + countCodeInSource(scoped.get(id) ?? data, g, code), 0) },
    compare: (codes: string[]) => comparedPassages(columns, codes, (c) => cellScopeOf(filter as never, c, data), everything)
  }
}
const BY_CASE = [{ kind: 'cases' }] as unknown as GroupByEntry[]

describe('passages read side by side', () => {
  it('are, column by column, as many as the table counts', () => {
    openProject(focusGroup())
    for (const groupBy of [[], BY_CASE]) {
      const { columns, count, compare } = crosstab(groupBy)
      expect(columns.length).toBeGreaterThan(1)
      const passages = compare(['X', 'Y'])
      for (const code of ['X', 'Y']) for (const c of columns) {
        expect(passages.filter((p) => p.codeGuid === code && p.columnId === c.id), `${code} in ${c.label}`).toHaveLength(count(code, c.id))
      }
    }
  })

  it('say who speaks and where, and keep two people of the same name apart', () => {
    openProject(focusGroup())
    const { columns, compare } = crosstab(BY_CASE)
    const passages = compare(['X'])
    const said = (guid: string): string[][] => groupedPassages(passages.filter((p) => !columns.find((c) => c.id === p.columnId)!.isSubtotal && p.who.length === 1 && p.who[0].guid === guid)).map((g) => [g.who[0].name, g.place, ...g.passages.map((p) => p.text)])
    expect(said('P07')).toEqual([['Maria', 'Grupo, rodada 1', 'longe'], ['Maria', 'Grupo, rodada 2', 'ônibus']])
    expect(said('P08')).toEqual([['Maria', 'Grupo, rodada 1', 'Perto']])
  })

  it('that two people speak in are once under both names in a document, and each one\'s part is told apart in their column', () => {
    openProject(focusGroup())
    const inDocument = crosstab([]).compare(['Y'])
    expect(inDocument).toHaveLength(1)
    expect(inDocument[0].who.map((w) => w.guid).sort()).toEqual(['P07', 'P08'])

    const byPerson = crosstab(BY_CASE).compare(['Y'])
    const parts = (guid: string) => byPerson.find((p) => p.who.length === 1 && p.who[0].guid === guid)!.parts.filter((x) => x.said).map((x) => x.text)
    expect(parts('P07')).toEqual(['é longe.'])
    expect(parts('P08')).toEqual(['Perto não'])
  })

  it('have the text around them, so what was coded can be told from it', () => {
    openProject(institutionalRules())
    const term = crosstab([]).compare(['B']).find((p) => p.sourceGuid === 'R4')!
    expect([term.contextBefore, term.text, term.contextAfter]).toEqual(['Art. 1 O pedido tem ', 'prazo', '.'])
  })

  it('leave with nothing of what is marked', async () => {
    openProject(sensitiveInterview())
    const passages = crosstab([]).compare(['X', 'HEALTH'])
    expect(passages.map((p) => p.text).join(' ')).toContain(MASKED)
    const table = maskTable(new OutputMask((await localSnapshot())!), {
      rows: passages, title: 'T',
      columns: (['text', 'contextBefore', 'contextAfter'] as const).map((id) => ({ id, header: () => id, get: (p: (typeof passages)[number]) => p[id], kind: 'text' as const, defaultVisible: true }))
        .concat({ id: 'text', header: () => 'who', get: (p) => p.who.map((w) => w.name).join(), kind: 'text', defaultVisible: true })
    })
    const written = table.rows.map((r) => table.columns.map((c) => c.get(r)).join(' ')).join(' ')
    expect(written).not.toContain(MASKED)
    expect(written).not.toContain(SENSITIVE_PASSAGE)
  })
})

it('starts with the columns that have something to read, and never with a subtotal', () => {
  const columns = [{ id: 'a' }, { id: 'all', isSubtotal: true }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }]
  expect(firstToCompare(columns, [0, 9, 2, 3, 0, 1])).toEqual(['b', 'c', 'e'])
  expect(firstToCompare(columns, [0, 1, 1, 0, 0, 0])).toEqual(['a', 'b', 'c'])
})
