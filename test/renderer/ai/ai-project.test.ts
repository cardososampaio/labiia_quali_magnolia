import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))

import { useProjectStore } from '../../../src/renderer/stores/project-store'
import {
  aiAfterSave,
  ensureProjectId,
  normalizeAi,
  rememberOpenedAi,
  restoreOpenedAi,
  updateAiAnalyses,
  withAi,
  type AnalysisIndex
} from '../../../src/renderer/labiia/ai/ai-project'

// A project file has no id of its own: the first AI analysis gives it one,
// which is saved with that project only, so every analysis knows which
// project it belongs to.

const open = { creatingUserGUID: 'u1', creationDateTime: '2026-12-05T10:00:00Z', filePath: 'C:\\p\\a.qdpx' }
const other = { creatingUserGUID: 'u2', creationDateTime: '2026-12-01T10:00:00Z', filePath: 'C:\\p\\b.qdpx' }
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function analysis(id: string, status: AnalysisIndex['status']): AnalysisIndex {
  return { id, kind: 'atr', createdAt: '2026-12-05T10:00:00Z', service: 'chatgpt', model: 'm', question: 'Q?', status, anonymize: false, proposalsDelivered: false }
}

beforeEach(() => {
  invoke.mockReset()
  rememberOpenedAi({ ...open })
  useProjectStore.setState({ ...open, isDirty: false, checkoutMarker: null, newerFormat: null })
})

describe('AI analyses in the project', () => {
  it('project id is created once and saved with the project', () => {
    expect(withAi({ project: { ...open } }).project).not.toHaveProperty('labiiaAi')
    const id = ensureProjectId()
    expect(id).toMatch(UUID_V4)
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(ensureProjectId()).toBe(id)
    expect(withAi({ project: { ...open } }).project.labiiaAi).toEqual({ projectId: id, analyses: [] })
    // Another project is saved without it.
    expect(withAi({ project: { ...other } }).project).not.toHaveProperty('labiiaAi')
  })

  it('a reopened project keeps its id and its analyses, never a folder sent by the window', () => {
    rememberOpenedAi({ ...open, labiiaAi: { projectId: 'p-1', analyses: [{ ...analysis('a1', 'done'), dir: 'C:\\x' }] } })
    expect(ensureProjectId()).toBe('p-1')
    updateAiAnalyses((list) => [...list, analysis('a2', 'running')])
    const saved = withAi({ project: { ...open } }).project.labiiaAi
    expect(saved.analyses.map((a: AnalysisIndex) => a.id)).toEqual(['a1', 'a2'])
    expect(saved.analyses[0]).not.toHaveProperty('dir')
  })

  it('reads only well-formed analyses from a file', () => {
    expect(normalizeAi({ analyses: [] })).toBeNull()
    const ai = normalizeAi({ projectId: 'p', analyses: [analysis('a1', 'done'), analysis('a1', 'done'), { id: '../x', kind: 'atr' }, { id: 'k', kind: 'x' }, 3, { ...analysis('t1', 'done'), kind: 'tf' }, { ...analysis('d1', 'done'), kind: 'ad' }] })
    expect(ai?.analyses.map((a) => `${a.id} ${a.kind}`)).toEqual(['a1 atr', 't1 tf', 'd1 ad'])
  })

  it('a restored analysis that was running becomes interrupted', async () => {
    rememberOpenedAi({ ...open, labiiaAi: { projectId: 'p-1', analyses: [analysis('a1', 'running'), analysis('a2', 'running'), analysis('a3', 'done')] } })
    invoke.mockResolvedValueOnce(['a1', 'a3'])
    expect(await restoreOpenedAi(open)).toEqual(['a1', 'a3'])
    expect(invoke).toHaveBeenCalledWith('ai_analysis_restore', { filePath: open.filePath, ids: ['a1', 'a2', 'a3'] })
    const statuses = withAi({ project: { ...open } }).project.labiiaAi.analyses.map((a: AnalysisIndex) => a.status)
    // a2 was not restored (its folder is on this machine): its status is left to the run itself.
    expect(statuses).toEqual(['interrupted', 'running', 'done'])
  })

  it('the AI index follows the project to its new path after Save As', () => {
    // A project known only by its path (no creator recorded).
    const byPath = { filePath: 'C:/p/velho.qdpx' }
    rememberOpenedAi({ ...byPath, labiiaAi: { projectId: 'p-1', analyses: [analysis('a1', 'done')] } })
    const data = { project: { ...byPath }, currentFilePath: byPath.filePath }
    expect(aiAfterSave(data, 'C:/p/novo.qdpx')).toBe('C:/p/novo.qdpx')
    const later = withAi({ project: { filePath: 'C:/p/novo.qdpx' } }).project.labiiaAi
    expect(later?.projectId).toBe('p-1')
    expect(later.analyses.map((a: AnalysisIndex) => a.id)).toEqual(['a1'])
    // A save that did not happen (cancelled, conflict) changes nothing.
    expect(aiAfterSave({ project: { filePath: 'C:/p/novo.qdpx' } }, null)).toBeNull()
    expect(withAi({ project: { filePath: 'C:/p/novo.qdpx' } }).project.labiiaAi?.projectId).toBe('p-1')
  })

  it('a project known only by its path keeps its index through saves as the window sends them', () => {
    // As collectProject builds it: no file path, no creator, no creation date.
    const collected = () => ({ name: 'P', creatingUserGUID: undefined, creationDateTime: undefined, codes: [] as unknown[] })
    rememberOpenedAi({ filePath: 'C:/p/velho.qdpx', labiiaAi: { projectId: 'p-1', analyses: [analysis('a1', 'done')] } })
    // A plain save sends the path as `filePath`.
    const save = { project: collected(), sourceContents: {}, filePath: 'C:/p/velho.qdpx' }
    expect(withAi(save).project.labiiaAi?.projectId).toBe('p-1')
    expect(aiAfterSave(save, 'C:/p/velho.qdpx')).toBe('C:/p/velho.qdpx')
    // Save As sends the current path as `currentFilePath`, and the index follows the new path.
    const saveAs = { project: collected(), sourceContents: {}, currentFilePath: 'C:/p/velho.qdpx' }
    expect(withAi(saveAs).project.labiiaAi?.projectId).toBe('p-1')
    aiAfterSave(saveAs, 'C:/p/novo.qdpx')
    const next = { project: collected(), sourceContents: {}, filePath: 'C:/p/novo.qdpx' }
    expect(withAi(next).project.labiiaAi?.analyses.map((a: AnalysisIndex) => a.id)).toEqual(['a1'])
    // Another file known only by its path does not get it.
    expect(withAi({ project: collected(), filePath: 'C:/p/outro.qdpx' }).project).not.toHaveProperty('labiiaAi')
  })

  it('a project without AI analyses asks nothing to restore', async () => {
    expect(await restoreOpenedAi(open)).toEqual([])
    expect(invoke).not.toHaveBeenCalled()
  })
})
