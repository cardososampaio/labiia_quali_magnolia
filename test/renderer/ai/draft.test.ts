import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('document', { documentElement: { getAttribute: () => '' } })
})

import type { AnalysisInitData } from '../../../src/renderer/models/types'
import { buildDisplayRows, type FrameworkMatrixConfig, type SummaryRowEntry } from '../../../src/renderer/components/Analysis/framework-matrix-model'
import { renderAnalysisItemHtml } from '../../../src/renderer/components/Analysis/report-analysis'
import { draftOf, draftPreview, draftSystem, draftUser, parseDraft, planDrafts, runDrafts, type DraftPlan } from '../../../src/renderer/labiia/ai/draft-run'
import { PART_CHARS } from '../../../src/renderer/labiia/ai/fill-run'
import { draftsByCell, refuseDraft, takeDraft, type CellDraft } from '../../../src/renderer/labiia/cell-citations/drafts'
import { labiiaData } from '../../../src/renderer/labiia/state/store'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useLogbookStore } from '../../../src/renderer/stores/logbook-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { startUndoAfresh, useUndoStore } from '../../../src/renderer/stores/undo-store'
import { buildAnalysisInitData } from '../../../src/renderer/utils/build-analysis-init-data'
import { approve, deny } from '../../../src/renderer/utils/ai/apply'
import { problemsOf, type DraftSummaryChange } from '../../../src/renderer/utils/ai/fill'
import { at, F1, focusGroup, MASKED, openProject, sel, SENSITIVE_PASSAGE, sensitiveInterview, source, type FixtureProject } from '../fixtures/projects'

// The AI drafts a cell from what the row's people say in it, and nothing
// else. It writes nowhere: the person takes the draft, or not.

const M = 'MATRIX'
const ROWS: SummaryRowEntry[] = [{ kind: 'case', caseGuid: 'P07' }, { kind: 'case', caseGuid: 'P08' }]
const config = (more: Partial<FrameworkMatrixConfig> = {}): FrameworkMatrixConfig => ({ rows: ROWS, codeGuids: ['X', 'Y'], summaries: { 'case:P08|X': 'Escrito à mão' }, collapsed: [], ...more })
const data = (): AnalysisInitData => buildAnalysisInitData('framework-matrix')
const open = (project: FixtureProject, c = config()): void => {
  openProject(project, [{ guid: M, toolType: 'framework-matrix', name: 'Matriz', config: c }])
  useAiStore.getState().setProjectAi(undefined)
  startUndoAfresh()
}
const planOf = (key: string, codeGuid = 'X', c = config(), hasText = false, onlyEmpty = false): DraftPlan => {
  const d = data()
  const row = buildDisplayRows(d, c, { expandAll: true }).find((r) => r.key === key)!
  return planDrafts(d, M, [{ row, codeGuid, hasText }], { onlyEmpty, language: 'pt' })
}
const sent = (plan: DraftPlan): string => plan.jobs.flatMap((j) => j.parts.map((_, i) => draftUser(plan, j, i))).join('\n')
const reply = (summary: string, quotes: string[], enough = true): string => JSON.stringify({ summary, quotes, enough })

const model = { service: 'openai' as const, model: 'modelo-x', effort: 'high' as const }
const quiet = { progress: () => undefined, cancelled: () => false }
const complete = vi.fn(async (..._: unknown[]) => '')
const ask = async (plan: DraftPlan, ...answers: string[]) => {
  complete.mockReset()
  for (const a of answers) complete.mockResolvedValueOnce(a)
  return runDrafts(plan, model, quiet)
}
const waiting = (cell = 'case:P07|X'): CellDraft[] => draftsByCell(useAiStore.getState().proposals, M).get(cell) ?? []
const place = { matrixGuid: M, cell: 'case:P07|X', name: 'Maria · Acesso' }
const matrix = (): string => JSON.stringify(useProjectStore.getState().savedAnalyses)

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = { ai: { complete } }
  open(focusGroup())
})

describe('what is sent', () => {
  it('has only what the person of the row says', () => {
    const text = sent(planOf('case:P07'))
    expect(text).toContain('longe')
    expect(text).toContain('ônibus')
    expect(text).not.toContain('Perto')
  })

  it('comes in the order of the documents and of each text, however it was coded', () => {
    useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => ({ ...x, selections: [...x.selections, ...(x.guid === 'F1' ? [sel('EARLY', at(F1, 'A escola'), 'X')] : [])] })) }))
    const text = sent(planOf('case:P07'))
    const places = ['A escola', 'longe', 'ônibus'].map((w) => text.indexOf(w))
    expect(places).toEqual([...places].sort((a, b) => a - b))
    expect(places[0]).toBeGreaterThan(0)
  })

  it('leaves out what others say within the same passage', () => {
    // One passage over the speech of both.
    useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid !== 'F1' ? x : { ...x, selections: [...x.selections, sel('BOTH', [0, Array.from(s.sourceContents.F1).length], 'X')] })) }))
    const [seven, eight] = [sent(planOf('case:P07')), sent(planOf('case:P08'))]
    expect(seven).toContain('longe')
    expect(seven).not.toContain('Perto')
    expect(eight).toContain('Perto')
    expect(eight).not.toContain('longe')
  })

  it('tells the row and the theme apart from what can support the text, and never has what the person wrote', () => {
    const plan = planOf('case:P08', 'X', config(), true)
    const [context, passages] = sent(plan).split('## TRECHOS')
    expect(context).toContain('CONTEXTO (não sustenta a síntese)')
    expect(context).toContain('Acesso')
    expect(context).not.toContain('Perto')
    expect(passages).toContain('Perto')
    expect(sent(plan) + draftSystem(plan)).not.toContain('Escrito à mão')
  })

  it('is what the preview shows, to the letter', async () => {
    const plan = planOf('case:P07')
    const preview = draftPreview(plan)
    await ask(plan, reply('Maria depende do ônibus.', ['ônibus']))
    expect(complete.mock.calls.map((c) => [c[1], c[2]])).toEqual(preview.documents.map((d) => [preview.instructions, d.text]))
  })

  it('has nothing of what is marked, and no document marked on a page', () => {
    const c = config({ rows: [{ kind: 'doc', sourceGuid: 'S1' }], codeGuids: ['X', 'HEALTH'], summaries: {} })
    open(sensitiveInterview(), c)
    const all = sent(planOf('doc:S1', 'X', c)) + sent(planOf('doc:S1', 'HEALTH', c))
    expect(all).not.toContain(MASKED)
    expect(all).not.toContain(SENSITIVE_PASSAGE)
    // Hidden whole: nothing to go by, and the person is told.
    expect(planOf('doc:S1', 'HEALTH', c).noText).toHaveLength(1)
  })

  it('leaves out written cells when asked to, and cells with no passage always', () => {
    expect(planOf('case:P08', 'X', config(), true, true)).toMatchObject({ jobs: [], complete: 1, calls: 0 })
    expect(planOf('case:P08', 'NOT-THERE')).toMatchObject({ jobs: [], complete: 0, noText: [] })
  })
})

describe('what comes back', () => {
  const plan = () => planOf('case:P07')
  const made = (...replies: string[]): DraftSummaryChange => { const p = plan(); return draftOf(p, p.jobs[0], replies.map(parseDraft))! }

  it('an invented quote supports nothing, and the draft says so', () => {
    const draft = made(reply('Maria depende do ônibus.', ['ônibus', 'nunca saio de casa']))
    expect(draft.quotes.map((q) => [q.text, q.selectionGuid])).toEqual([['ônibus', 'F2-x-p07']])
    expect(draft.unfound).toEqual(['nunca saio de casa'])
    expect(problemsOf(draft)).toEqual(['quote'])
  })

  it('what another person said is not a quote of this cell', () => {
    expect(made(reply('Mora perto.', ['Perto'])).unfound).toEqual(['Perto'])
  })

  it('says when the passages are not enough', () => {
    const draft = made(reply('Só há uma menção.', [], false))
    expect(draft.insufficient).toBe(true)
    expect(problemsOf(draft)).toEqual([])
  })

  it('with hidden characters can never be approved', async () => {
    await ask(plan(), reply('Mora em ████.', ['ônibus']))
    expect(approve([waiting()[0].id])).toEqual({ applied: 0, failed: 1 })
  })

  it('half the passages make no draft', async () => {
    const long = 'Moro longe daqui. '.repeat(Math.ceil(PART_CHARS / 12))
    const c = config({ rows: [{ kind: 'doc', sourceGuid: 'LONG' }], summaries: {} })
    const project = focusGroup()
    open({ ...project, sources: [...project.sources, source('LONG', 'Longo', [sel('L', [0, long.length], 'X')])], contents: { ...project.contents, LONG: long } }, c)
    const p = planOf('doc:LONG', 'X', c)
    expect(p.calls).toBeGreaterThan(1)
    const report = await ask(p, reply('Longe.', ['Moro longe daqui.']), 'nada', 'nada')
    expect(report).toMatchObject({ proposals: 0, unanswered: 1 })
    const again = await ask(p, ...p.jobs[0].parts.map((_, i) => reply(`Parte ${i + 1}.`, ['Moro longe daqui.'])))
    expect(again.proposals).toBe(1)
    expect(waiting('doc:LONG|X')[0].change.text).toContain('Parte 1.\n\nParte 2.')
  })
})

describe('the person decides', () => {
  const drafted = async (quotes = ['longe', 'ônibus']): Promise<CellDraft> => {
    await ask(planOf('case:P07'), reply('Maria depende do ônibus.', quotes))
    return waiting()[0]
  }

  it('refusing changes nothing of the project', async () => {
    const [before, cited] = [matrix(), labiiaData().citations]
    const draft = await drafted()
    deny([draft.id])
    expect(waiting()).toEqual([])
    expect(matrix()).toBe(before)
    expect(labiiaData().citations).toBe(cited)
  })

  it('approving in the Viewer writes in no cell: the draft goes on waiting beside it', async () => {
    const before = matrix()
    const draft = await drafted()
    expect(approve([draft.id])).toEqual({ applied: 1, failed: 0 })
    expect(matrix()).toBe(before)
    expect(labiiaData().citations).toEqual([])
    expect(waiting().map((d) => d.status)).toEqual(['approved'])
    // Refused after all.
    refuseDraft(waiting()[0])
    expect(waiting()).toEqual([])
  })

  it('taking it gives the text and cites its passages, once, and one Undo takes them back', async () => {
    const draft = await drafted(['longe', 'longe', 'ônibus'])
    expect(takeDraft(place, draft, [])).toEqual({ text: 'Maria depende do ônibus.' })
    expect(labiiaData().citations.map((c) => [c.cell, c.role, c.evidence.selectionGuid])).toEqual([['case:P07|X', 'supports', 'F1-x-p07'], ['case:P07|X', 'supports', 'F2-x-p07']])
    expect(waiting()).toEqual([])
    expect(useLogbookStore.getState().entries.at(-1)?.content).toContain('Maria')
    useUndoStore.getState().undo()
    expect(labiiaData().citations).toEqual([])

    const second = await drafted()
    takeDraft(place, second, [])
    const cited = labiiaData().citations
    const third = await drafted()
    takeDraft(place, third, cited)
    expect(labiiaData().citations).toHaveLength(2)
  })

  it('a passage that changed meanwhile is not cited', async () => {
    const draft = await drafted()
    useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => ({ ...x, selections: x.selections.filter((q) => q.guid !== 'F1-x-p07') })) }))
    takeDraft(place, draft, [])
    expect(labiiaData().citations.map((c) => c.evidence.selectionGuid)).toEqual(['F2-x-p07'])
  })

  it('for a matrix that was deleted, says so', async () => {
    const draft = await drafted()
    useProjectStore.setState({ savedAnalyses: [] })
    expect(approve([draft.id])).toEqual({ applied: 0, failed: 1 })
    expect(useAiStore.getState().proposals[0].failure).toBeTruthy()
  })

  it('stays in the project when it is saved, with its quotes', async () => {
    const draft = await drafted()
    const saved = JSON.parse(JSON.stringify(useAiStore.getState().projectAi()))
    useAiStore.getState().setProjectAi(undefined)
    useAiStore.getState().setProjectAi(saved)
    expect(waiting()).toEqual([draft])
  })
})

it('the report says which texts are the AI\'s and not yet edited', () => {
  const html = (ai?: string): string => {
    open(focusGroup(), config({ written: { 'case:P08|X': { at: '2026-01-01T00:00:00Z', passages: {}, ...(ai ? { ai } : {}) } } }))
    return renderAnalysisItemHtml({ id: 'I', kind: 'analysis', refGuid: M, toolType: 'framework-matrix' }, 'a')
  }
  const [mine, theirs] = [html(), html('modelo-x')]
  expect(theirs).not.toBe(mine)
  expect(theirs.replace(/<div class="src">[^<]*<\/div>/, '')).toBe(mine)
})
