import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { AnalysisInitData, Project } from '../../src/renderer/models/types'
import { buildDisplayRows, passagesInScope, type DisplayRow, type FrameworkMatrixConfig } from '../../src/renderer/components/Analysis/framework-matrix-model'
import { renderAnalysisItemHtml } from '../../src/renderer/components/Analysis/report-analysis'
import { collectProject } from '../../src/renderer/app/project-file'
import { mergeCases } from '../../src/renderer/labiia/cases/edit'
import { changeCitation, citePassage, dropCitations, moveCitations, removeCitation } from '../../src/renderer/labiia/cell-citations/edit'
import { withoutLooseCitations } from '../../src/renderer/labiia/cell-citations/loose'
import { changesSince, markOf } from '../../src/renderer/labiia/cell-citations/marks'
import { cellKeys, citationColumns, citationRows, type CitationRow } from '../../src/renderer/labiia/cell-citations/rows'
import { evidenceOf } from '../../src/renderer/labiia/records/evidence'
import { localSnapshot } from '../../src/renderer/labiia/redaction/ask'
import { OutputMask } from '../../src/renderer/labiia/redaction/output'
import { underMask } from '../../src/renderer/labiia/redaction/report'
import { maskTable } from '../../src/renderer/labiia/redaction/table'
import type { CitationRole } from '../../src/renderer/labiia/state/model'
import { labiiaData, loadLabiiaState, savedLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { reanchorEvidence } from '../../src/renderer/labiia/text-edit/evidence'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { diffProjects } from '../../src/renderer/utils/project-diff'
import { applyMerge, emptyApplyPlan } from '../../src/renderer/utils/project-diff-apply'
import { at, F1, focusGroup, MASKED, openProject, sel, SENSITIVE_PASSAGE, sensitiveInterview, type FixtureProject } from './fixtures/projects'

vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

const M = 'MATRIX'
const config = (more: Partial<FrameworkMatrixConfig> = {}): FrameworkMatrixConfig =>
  ({ rows: [{ kind: 'case', caseGuid: 'P07' }, { kind: 'case', caseGuid: 'P08' }], codeGuids: ['X', 'Y'], summaries: { 'case:P07|X': 'Falta transporte' }, collapsed: [], ...more })
const open = (project: FixtureProject, c = config()): void => openProject(project, [{ guid: M, toolType: 'framework-matrix', name: 'Matriz', config: c }])
const data = (): AnalysisInitData => buildAnalysisInitData('framework-matrix')
const documents = () => useDocumentStore.getState()
const selection = (guid: string) => { for (const source of documents().sources) { const s = source.selections.find((x) => x.guid === guid); if (s) return { source, s } } throw new Error(guid) }
const place = (cell: string) => ({ matrixGuid: M, cell, name: 'Maria · Acesso' })
const cite = (cell: string, guid: string, role: CitationRole = 'supports'): string => {
  const { source, s } = selection(guid)
  citePassage(place(cell), evidenceOf(source, s), role)
  return labiiaData().citations.at(-1)!.guid
}
const changeSelections = (sourceGuid: string, change: (list: ReturnType<typeof selection>['source']['selections']) => ReturnType<typeof selection>['source']['selections']): void =>
  useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === sourceGuid ? { ...x, selections: change(x.selections) } : x)) }))
const passagesOf = (rowKey: string, code = 'X') => passagesInScope(data(), buildDisplayRows(data(), config()).find((r: DisplayRow) => r.key === rowKey)!.scope, code)
const told = (rows: CitationRow[]) => rows.map((r) => [r.row, r.code, r.citation.role, r.line.text, r.state])

beforeEach(() => { open(focusGroup()); startUndoAfresh() })

describe('passages cited in a cell', () => {
  it('come back with what each does, and their notes, after saving and reopening', () => {
    cite('case:P07|X', 'F1-x-p07')
    const second = cite('case:P07|X', 'F2-x-p07', 'contradicts')
    changeCitation(place('case:P07|X'), second, { note: '  Só na segunda rodada ' })
    const saved = JSON.parse(JSON.stringify(collectProject().labiiaState))
    loadLabiiaState(undefined)
    expect(labiiaData().citations).toEqual([])
    loadLabiiaState(saved)
    expect(told(citationRows(data(), config(), M))).toEqual([['Maria (P07)', 'Acesso', 'supports', 'longe', 'here'], ['Maria (P07)', 'Acesso', 'contradicts', 'ônibus', 'here']])
    expect(labiiaData().citations[1].note).toBe('Só na segunda rodada')
  })

  it('are one step of Undo each, and the history has no text of the documents', () => {
    const guid = cite('case:P07|X', 'F1-x-p07')
    changeCitation(place('case:P07|X'), guid, { role: 'qualifies' })
    changeCitation(place('case:P07|X'), guid, { role: 'qualifies' })
    removeCitation(place('case:P07|X'), guid)
    const { events } = useLabiiaState.getState()
    expect(events.map((e) => e.action)).toEqual(['create', 'properties', 'delete'])
    expect(JSON.stringify(events)).not.toContain('longe')
    cite('case:P07|X', 'F1-x-p07')
    useUndoStore.getState().undo()
    expect(labiiaData().citations).toEqual([])
  })

  it('leave the project with their matrix, and stay with one not saved yet', () => {
    cite('case:P07|X', 'F1-x-p07')
    const state = savedLabiiaState()
    expect(withoutLooseCitations(state, [{ guid: M } as never], [])).toBe(state)
    expect(withoutLooseCitations(state, [], [])!.citations).toEqual([])
    expect(withoutLooseCitations(state, [], [{ id: 'T', kind: 'analysis', toolType: 'framework-matrix', title: '', adhocConfig: { draftGuid: M } }])).toBe(state)
  })

  it('say when the passage left the cell, or is gone, without an error', () => {
    cite('case:P07|X', 'F1-x-p07')
    cite('case:P08|X', 'F1-x-p08')
    cite('case:P07|X', 'F2-x-p07')
    // Coded with something else, coded with nothing, and its document deleted.
    changeSelections('F1', (list) => list.filter((s) => s.guid !== 'F1-x-p08').map((s) => (s.guid === 'F1-x-p07' ? sel('F1-x-p07', at(F1, 'longe'), 'Y') : s)))
    useDocumentStore.setState((s) => ({ sources: s.sources.filter((x) => x.guid !== 'F2') }))
    expect(told(citationRows(data(), config(), M)).map(([, , , text, state]) => [text, state])).toEqual([['longe', 'outside'], ['ônibus', 'lost'], ['Perto', 'lost']])
  })

  it('follow the text when it is edited', () => {
    cite('case:P07|X', 'F1-x-p07')
    const before = 'Nota. '
    const content = before + F1
    reanchorEvidence('F1', content, (start, end) => ({ start: start + 6, end: end + 6 }))
    const { evidence } = labiiaData().citations[0]
    expect([...content].slice(evidence.start, evidence.end).join('')).toBe('longe')
  })

  it('are listed once when their row is in two groups', () => {
    const groups = config({ rows: [{ kind: 'caseCategory', categoryGuid: 'AREA' }] })
    cite('case:P07|X', 'F1-x-p07')
    expect(citationRows(data(), groups, M)).toHaveLength(1)
  })

  it('keep in the matrix a row that left its group, even with no text', () => {
    const c = config({ rows: [{ kind: 'caseTag', tagGuid: 'SOUTH', kept: ['case:P08'] }], summaries: {} })
    const keys = (cited?: Set<string>) => buildDisplayRows(data(), { ...c, cited }).map((r) => r.key)
    expect(keys()).toEqual(['case-tag:SOUTH', 'case:P07'])
    expect(keys(new Set(['case:P08|X']))).toEqual(['case-tag:SOUTH', 'case:P07', 'case:P08'])
  })

  it('of a merged case show in the row it became, and pass to it when its text does', () => {
    open(focusGroup(), config({ rows: [{ kind: 'caseCategory', categoryGuid: 'ROLE' }], summaries: {} }))
    cite('case:P08|X', 'F1-x-p08')
    mergeCases(['P08'], 'P07')
    const c = config({ rows: [{ kind: 'caseCategory', categoryGuid: 'ROLE' }], summaries: {} })
    expect(citationRows(data(), c, M).map((r) => r.line.text)).toEqual(['Perto'])
    const row = buildDisplayRows(data(), { ...c, cited: new Set(['case:P08|X']) }).find((r) => r.key === 'case:P07')!
    expect(cellKeys(row, 'X')).toEqual(['case:P07|X', 'case:P08|X'])
    moveCitations(M, 'case:P08|X', 'case:P07|X')
    expect(labiiaData().citations.map((x) => x.cell)).toEqual(['case:P07|X'])
  })

  it('go with the row or the column that is removed, in that matrix only', () => {
    cite('case:P07|X', 'F1-x-p07')
    cite('case:P08|X', 'F1-x-p08')
    citePassage({ ...place('case:P07|X'), matrixGuid: 'OTHER' }, labiiaData().citations[0].evidence, 'supports')
    dropCitations(M, 'Maria', (cell) => cell.startsWith('case:P07|'))
    expect(labiiaData().citations.map((c) => [c.matrixGuid, c.cell])).toEqual([[M, 'case:P08|X'], ['OTHER', 'case:P07|X']])
  })
})

describe('what is written out', () => {
  it('has nothing of what is marked, in the table and in the report', async () => {
    const c = config({ rows: [{ kind: 'doc', sourceGuid: 'S1' }], codeGuids: ['X', 'HEALTH'], summaries: {} })
    open(sensitiveInterview(), c)
    cite('doc:S1|X', 'S1-name')
    const health = cite('doc:S1|HEALTH', 'S1-health', 'contradicts')
    changeCitation(place('doc:S1|HEALTH'), health, { note: `Dito por ${MASKED}` })
    const written = (mask: OutputMask | null): string => {
      const rows = citationRows(data(), c, M, mask)
      const table = { rows, columns: citationColumns(rows), title: 'T' }
      const out = mask ? maskTable(mask, table) : table
      return out.rows.map((r) => out.columns.map((x) => x.get(r)).join(' ')).join('\n')
    }
    expect(written(null)).toContain(SENSITIVE_PASSAGE)
    expect(written(null)).toContain(MASKED)
    const mask = new OutputMask((await localSnapshot())!)
    const item = { id: 'I', kind: 'analysis' as const, refGuid: M, toolType: 'framework-matrix' as const, options: { citations: true } }
    for (const text of [written(mask), mask.markup(underMask(mask, () => renderAnalysisItemHtml(item, 'a')))]) {
      expect(text).not.toContain(MASKED)
      expect(text).not.toContain(SENSITIVE_PASSAGE)
    }
  })

  it('is the report as it always was until the citations are asked for', () => {
    const item = { id: 'I', kind: 'analysis' as const, refGuid: M, toolType: 'framework-matrix' as const, options: {} }
    const before = renderAnalysisItemHtml(item, 'a')
    cite('case:P07|X', 'F1-x-p07', 'contradicts')
    expect(renderAnalysisItemHtml(item, 'a')).toBe(before)
    expect(renderAnalysisItemHtml({ ...item, options: { citations: true } }, 'a')).toContain('longe')
  })
})

describe('changed since it was written', () => {
  it('a passage coded, uncoded or edited shows; one that only moved does not', () => {
    const mark = markOf(passagesOf('case:P07'), '2026-01-02T00:00:00Z')
    expect(JSON.stringify(mark)).not.toContain('longe')
    expect(changesSince(mark, passagesOf('case:P07'))).toBeNull()

    changeSelections('F1', (list) => list.map((s) => ({ ...s, startPosition: s.startPosition + 9, endPosition: s.endPosition + 9 })))
    expect(changesSince(mark, passagesOf('case:P07'))).toBeNull()
    changeSelections('F1', (list) => list.map((s) => (s.guid === 'F1-x-p07' ? { ...s, endPosition: s.endPosition + 1 } : s)))
    expect(changesSince(mark, passagesOf('case:P07'))).toEqual({ entered: 0, left: 0, altered: 1 })

    open(focusGroup())
    changeSelections('F1', (list) => [...list.filter((s) => s.guid !== 'F1-x-p07'), sel('NEW', at(F1, 'falta ônibus'), 'X')])
    expect(changesSince(mark, passagesOf('case:P07'))).toEqual({ entered: 1, left: 1, altered: 0 })
    expect(changesSince(mark, passagesOf('case:P08'))).not.toBeNull()
  })

  it('a passage that has another identifier in the same place is the same', () => {
    const mark = markOf(passagesOf('case:P07'))
    changeSelections('F1', (list) => list.map((s) => (s.guid === 'F1-x-p07' ? { ...s, guid: 'JOINED' } : s)))
    expect(changesSince(mark, passagesOf('case:P07'))).toBeNull()
  })
})

describe('joining two copies', () => {
  const side = (citations: unknown[]): Project => ({
    ...collectProject(), labiiaState: { ...savedLabiiaState(), format: 1, events: [], citations }
  }) as unknown as Project

  it('offers a matrix that differs only in what it cites, and takes theirs without losing mine', () => {
    cite('case:P07|X', 'F1-x-p07')
    const mine = labiiaData().citations
    const shared = { ...mine[0], guid: 'T1', role: 'qualifies' as const }
    const theirs = { ...mine[0], guid: 'T2', cell: 'case:P07|X', evidence: { ...mine[0].evidence, sourceGuid: 'F2', selectionGuid: 'F2-x-p07', text: 'ônibus', ...((s) => ({ start: s.startPosition, end: s.endPosition }))(selection('F2-x-p07').s) } }
    cite('case:P08|X', 'F1-x-p08')
    const { sourceContents } = documents()
    const diff = diffProjects({ project: side(labiiaData().citations), sourceContents }, { project: side([shared, theirs]), sourceContents })
    expect(diff.savedAnalyses.map((i) => [i.guid, i.bucket])).toEqual([[M, 'bothDiffer']])
    applyMerge({ ...emptyApplyPlan(), savedAnalyses: diff.savedAnalyses, labiia: { comparison: diff.labiia!, items: [], apart: new Set() } })
    expect(labiiaData().citations.map((c) => [c.cell, c.evidence.selectionGuid, c.role]).sort()).toEqual([
      ['case:P07|X', 'F1-x-p07', 'qualifies'], ['case:P07|X', 'F2-x-p07', 'supports'], ['case:P08|X', 'F1-x-p08', 'supports']
    ])
  })

  it('offers nothing when both cite the same', () => {
    cite('case:P07|X', 'F1-x-p07')
    const { sourceContents } = documents()
    const same = { project: side(labiiaData().citations), sourceContents }
    expect(diffProjects(same, same).savedAnalyses).toEqual([])
  })
})
