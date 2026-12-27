// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))

import { i18n, t } from '../../../src/renderer/i18n'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { aiFor, projectKey, rememberOpenedAi, restoreOpenedAi, useAiState, type AnalysisIndex } from '../../../src/renderer/labiia/ai/ai-project-state'
import { exportError, type AnalysisFile, type RunProgress, type RunSummary } from '../../../src/renderer/labiia/ai/ai-bridge'
import { requestAiResults, stopWatchingRuns, useAiResultsRequest } from '../../../src/renderer/labiia/ai/start-run'
import { refreshAiRuns, rescheduleLimitResumes, stopWatchingAiRuns, useAiRunsStore, watchAiRuns } from '../../../src/renderer/labiia/ai/ai-runs-store'
import { AiResultsTab, formatReturn, reasonText } from '../../../src/renderer/components/AI/Auto/AiResultsTab'
import { linkedPath } from '../../../src/renderer/components/AI/Auto/AiFileViewer'
import { CHATGPT_USAGE_URL } from '../../../src/renderer/labiia/ai/AiConnectionsDialog'
import { AI_RESULTS_TAB_ID, isAiResultsTab, isToolTab } from '../../../src/renderer/utils/tab-ids'

// AI Results lists the open project's AI analyses with what each is doing,
// offers only the actions its status allows, and shows the analysis's files
// without ever turning text written by the AI into live HTML.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT = { filePath: 'C:/pesquisa/projeto.qdpx', creatingUserGUID: 'u1', creationDateTime: '2026-01-01T00:00:00Z' }

let summaries: (RunSummary & { projectId?: string })[]
let files: Record<string, AnalysisFile[]>
let contents: Record<string, string>
let progress: ((p: RunProgress) => void) | null
let ai: ReturnType<typeof makeAi>
let opened: string[]

function makeAi() {
  return {
    runList: vi.fn(async (projectId: string) => summaries.filter((s) => (s.projectId ?? 'p1') === projectId)),
    analysisFiles: vi.fn(async (id: string) => files[id] ?? []),
    analysisReadAll: vi.fn(async (id: string, path: string) => contents[`${id}/${path}`] ?? ''),
    analysisRead: vi.fn(async (id: string, path: string, offset: number) => {
      const text = contents[`${id}/${path}`] ?? ''
      const part = text.slice(offset, offset + 60000)
      return { text: part, totalChars: text.length, nextOffset: offset + part.length < text.length ? offset + part.length : null }
    }),
    analysisDelete: vi.fn(async () => undefined),
    runPause: vi.fn(async () => undefined),
    runResume: vi.fn(async () => undefined),
    runCancel: vi.fn(async () => undefined),
    exportAllowed: vi.fn(async (_id: string, path: string) => !path.endsWith('anonimizacao.json')),
    exportFile: vi.fn(async (_id: string, path: string, format: string): Promise<string | null> => `D:/Saída/${path.split('/').pop()}.${format}`),
    exportAll: vi.fn(async (id: string, format: string): Promise<string | null> => (format === 'zip' ? `D:/Saída/${id}.zip` : `D:/Saída/${id}`)),
    onRunProgress: vi.fn((cb: (p: RunProgress) => void) => {
      progress = cb
      return () => { progress = null }
    })
  }
}

function entry(id: string, over: Partial<AnalysisIndex> = {}): AnalysisIndex {
  return {
    id,
    kind: 'atr',
    createdAt: '2026-12-05T10:00:00Z',
    service: 'openai',
    model: 'gpt-x',
    question: `Pergunta de ${id}`,
    status: 'done',
    anonymize: false,
    proposalsDelivered: false,
    ...over
  }
}

function summary(id: string, over: Partial<RunSummary> & { projectId?: string } = {}): RunSummary & { projectId?: string } {
  return { id, kind: 'atr', status: 'done', createdAt: '2026-12-05T10:00:00Z', service: 'openai', model: 'gpt-x', question: `Pergunta de ${id}`, calls: 3, files: 1, ...over }
}

function openProject(analyses: AnalysisIndex[], projectId = 'p1') {
  useAiState.setState({ owner: projectKey(PROJECT), ai: { projectId, analyses } })
}

let root: Root
let host: HTMLDivElement

const flush = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)) })

async function render() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(AiResultsTab)) })
  await flush()
}

async function unmount() {
  await act(async () => { root?.unmount() })
  host?.remove()
}

const buttons = (label: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent === label)
const button = (label: string) => buttons(label)[0] as HTMLButtonElement | undefined
const text = () => document.body.textContent ?? ''

async function click(b: HTMLElement) {
  act(() => { b.click() })
  await flush()
}

async function chooseRun(id: string) {
  await click(document.querySelector(`[data-run="${id}"]`) as HTMLElement)
}

async function chooseFile(name: string) {
  await click([...document.querySelectorAll('.labiia-ai-tree-file')].find((b) => b.textContent === name) as HTMLElement)
}

beforeEach(() => {
  summaries = []
  files = {}
  contents = {}
  progress = null
  opened = []
  invoke.mockReset()
  ai = makeAi()
  ;(window as unknown as { api: unknown }).api = {
    platform: 'win32',
    ai,
    askConfirm: vi.fn(async () => true),
    showMessage: vi.fn(async () => undefined)
  }
  window.open = ((url: string) => { opened.push(url); return null }) as typeof window.open
  useProjectStore.setState({ ...PROJECT, isDirty: false })
  useDocumentStore.setState({ openTabs: [], viewedDocumentGuid: null })
  useAiState.setState({ owner: null, ai: null })
  useAiResultsRequest.setState({ runId: null, seq: 0 })
  stopWatchingRuns()
  stopWatchingAiRuns()
})

afterEach(async () => {
  vi.useRealTimers()
  await unmount()
  stopWatchingAiRuns()
  void i18n.changeLanguage('en')
})

describe('AI Results: the list', () => {
  it('results list shows only analyses of the open project', async () => {
    openProject([entry('a1'), entry('a2', { kind: 'ac' })])
    summaries = [summary('a1'), summary('a2', { kind: 'ac' }), summary('x9', { projectId: 'outro' })]
    await render()
    expect(ai.runList).toHaveBeenCalledWith('p1')
    const listed = [...document.querySelectorAll('[data-run]')].map((b) => b.getAttribute('data-run'))
    expect(listed).toEqual(['a1', 'a2'])
    expect(text()).toContain('Pergunta de a1')
    expect(text()).not.toContain('Pergunta de x9')
    // The index kept for another project is not this project's.
    await unmount()
    useAiState.setState({ owner: 'outro|projeto', ai: { projectId: 'p1', analyses: [entry('a1')] } })
    await render()
    expect(document.querySelectorAll('[data-run]').length).toBe(0)
    expect(text()).toContain(t('labiia.ai.results.empty'))
  })

  it('a run started while another project was open joins its own project when that project opens', async () => {
    openProject([entry('a1')])
    summaries = [summary('a1'), summary('a3', { status: 'paused' })]
    await render()
    expect([...document.querySelectorAll('[data-run]')].map((b) => b.getAttribute('data-run'))).toEqual(['a1', 'a3'])
    expect(aiFor(PROJECT)!.analyses.map((a) => [a.id, a.status])).toEqual([['a1', 'done'], ['a3', 'paused']])
  })

  it('a starting analysis request opens AI Results on it', async () => {
    openProject([entry('a1'), entry('a2')])
    watchAiRuns()
    requestAiResults('a1')
    await flush()
    expect(useDocumentStore.getState().openTabs).toContain(AI_RESULTS_TAB_ID)
    expect(useDocumentStore.getState().viewedDocumentGuid).toBe(AI_RESULTS_TAB_ID)
    expect(useAiRunsStore.getState().selected).toBe('a1')
    expect(isAiResultsTab(AI_RESULTS_TAB_ID) && isToolTab(AI_RESULTS_TAB_ID)).toBe(true)
  })
})

describe('AI Results: statuses and actions', () => {
  it('opening a project restores analyses missing on this machine', async () => {
    const project = { ...PROJECT, labiiaAi: { projectId: 'p1', analyses: [entry('r1', { status: 'running' }), entry('r2', { status: 'done' })] } }
    rememberOpenedAi(project)
    invoke.mockResolvedValueOnce(['r1', 'r2'])
    expect(await restoreOpenedAi(project)).toEqual(['r1', 'r2'])
    expect(invoke).toHaveBeenCalledWith('ai_analysis_restore', { filePath: PROJECT.filePath, ids: ['r1', 'r2'] })
    // Brought back from the file: the folders have no run state here.
    summaries = [summary('r1', { status: null }), summary('r2', { status: null })]
    await render()
    await chooseRun('r1')
    expect(text()).toContain(t('labiia.ai.results.status.elsewhere'))
    expect(aiFor(PROJECT)!.analyses.find((a) => a.id === 'r1')!.status).toBe('interrupted')
    // A finished analysis brought back is simply finished, with its files.
    files.r2 = [{ path: 'saida/relatorio.md', size: 10 }]
    await chooseRun('r2')
    expect(text()).toContain(t('labiia.ai.results.status.done'))
    expect(text()).not.toContain(t('labiia.ai.results.elsewhere'))
  })

  it('analyses restored when a project opens are listed at once, without waiting for another refresh', async () => {
    const project = { ...PROJECT, labiiaAi: { projectId: 'p1', analyses: [entry('r3', { kind: 'ac' })] } }
    rememberOpenedAi(project)
    openProject([entry('r3', { kind: 'ac' })])
    summaries = [summary('r3', { kind: 'ac', status: null })]
    invoke.mockResolvedValueOnce(['r3'])
    expect(await restoreOpenedAi(project)).toEqual(['r3'])
    await flush()
    expect(ai.runList).toHaveBeenCalledWith('p1')
    expect(useAiRunsStore.getState().summaries.map((s) => s.id)).toEqual(['r3'])
    // Nothing restored: no refresh is asked.
    ai.runList.mockClear()
    invoke.mockResolvedValueOnce([])
    await restoreOpenedAi(project)
    await flush()
    expect(ai.runList).not.toHaveBeenCalled()
  })

  it('running in the index with no live run here shows and is saved as interrupted', async () => {
    openProject([entry('s1', { status: 'running' })])
    // The program's reconcile already marked the folder's state interrupted.
    summaries = [summary('s1', { status: 'interrupted' })]
    await render()
    expect(text()).toContain(t('labiia.ai.results.status.interrupted'))
    expect(text()).not.toContain(t('labiia.ai.results.pause'))
    expect(aiFor(PROJECT)!.analyses[0].status).toBe('interrupted')
    expect(useProjectStore.getState().isDirty).toBe(true)
    await click(button(t('labiia.ai.results.resume'))!)
    expect(ai.runResume).toHaveBeenCalledWith('s1')
  })

  it('running shows its steps, what it is doing, its counts and time, with pause and cancel', async () => {
    openProject([entry('s2', { status: 'running' })])
    summaries = [summary('s2', { status: 'running' })]
    files.s2 = [
      { path: 'saida/00-constituicao-analitica.md', size: 1 },
      { path: 'saida/01-familiarizacao.md', size: 1 }
    ]
    await render()
    act(() =>
      progress!({
        id: 's2',
        status: 'running',
        calls: 7,
        files: 2,
        lastFile: 'saida/01-familiarizacao.md',
        detail: {
          activity: { kind: 'read', file: 'corpus/entrevista-12.txt', sub: 3 },
          read: { done: 12, total: 40 },
          quotes: { done: 118, total: 130 },
          activeMs: 72 * 60 * 1000
        }
      })
    )
    await flush()
    const steps = [...document.querySelectorAll('.labiia-ai-steps li')].map((li) => [li.textContent?.slice(1), li.getAttribute('data-state')])
    expect(steps.slice(0, 3)).toEqual([
      [t('labiia.ai.results.steps.f0'), 'done'],
      [t('labiia.ai.results.steps.f1'), 'done'],
      [t('labiia.ai.results.steps.f2'), 'current']
    ])
    const doing = t('labiia.ai.results.activity.read', { file: 'corpus/entrevista-12.txt' })
    expect(text()).toContain(t('labiia.ai.results.activity.bySub', { n: 3, text: doing }))
    expect(text()).toContain(t('labiia.ai.results.counts.read', { done: 12, total: 40 }))
    expect(text()).toContain(t('labiia.ai.results.counts.quotes', { done: 118, total: 130 }))
    expect(text()).toContain(t('labiia.ai.results.calls', { count: 7 }))
    expect(text()).toContain(t('labiia.ai.results.elapsed', { time: t('labiia.ai.results.time.hm', { h: 1, m: '12' }) }))
    expect(text()).toContain(t('labiia.ai.results.lastActivity', { ago: t('labiia.ai.results.time.s', { s: 0 }) }))
    expect(button(t('labiia.ai.results.delete'))!.disabled).toBe(true)
    await click(button(t('labiia.ai.results.pause'))!)
    expect(ai.runPause).toHaveBeenCalledWith('s2')
    await click(button(t('labiia.ai.results.cancel'))!)
    // The confirming button must not read like the dialog's own "Cancel", which keeps the analysis.
    expect(window.api.askConfirm).toHaveBeenCalledWith(t('labiia.ai.results.cancelConfirm'), t('labiia.ai.results.cancelConfirmOk'))
    expect(t('labiia.ai.results.cancelConfirmOk')).not.toBe(t('common.cancel'))
    expect(ai.runCancel).toHaveBeenCalledWith('s2')
    // The event's status is kept in the project's index.
    act(() => progress!({ id: 's2', status: 'paused', calls: 7, files: 2 }))
    await flush()
    expect(aiFor(PROJECT)!.analyses[0].status).toBe('paused')
  })

  it('two analyses at once each show their own progress, and pause or cancel acts on the one open', async () => {
    openProject([entry('t1', { kind: 'tf', status: 'running' }), entry('d1', { kind: 'ad', status: 'running' })])
    summaries = [summary('t1', { kind: 'tf', status: 'running' }), summary('d1', { kind: 'ad', status: 'running' })]
    await render()
    act(() => {
      progress!({ id: 't1', status: 'running', calls: 7, files: 2 })
      progress!({ id: 'd1', status: 'running', calls: 31, files: 5 })
    })
    await flush()
    const badges = () => [...document.querySelectorAll('.labiia-ai-results-badge')].map((b) => b.textContent)
    expect(badges()).toEqual([t('labiia.ai.results.status.running'), t('labiia.ai.results.status.running')])
    await chooseRun('t1')
    await click(button(t('labiia.ai.results.pause'))!)
    expect(ai.runPause.mock.calls).toEqual([['t1']])
    await chooseRun('d1')
    await click(button(t('labiia.ai.results.cancel'))!)
    expect(ai.runCancel.mock.calls).toEqual([['d1']])
    // One ends: only its own entry in the project changes.
    act(() => progress!({ id: 't1', status: 'paused', calls: 7, files: 2 }))
    const saved = useAiState.getState().ai!.analyses
    expect(saved.map((a) => [a.id, a.status])).toEqual([['t1', 'paused'], ['d1', 'running']])
  })

  it('a grounded theory and a discourse analysis show their own steps and bring in categories and theses', async () => {
    openProject([entry('t1', { status: 'done', kind: 'tf' }), entry('d1', { status: 'paused', kind: 'ad' }), entry('d2', { status: 'done', kind: 'ad' })])
    summaries = [
      summary('t1', { kind: 'tf', status: 'done', mode: 'essencial' }),
      summary('d1', { kind: 'ad', status: 'paused', mode: 'intensiva', detail: { phase: 'adEpisodes', activeMs: 1000 } }),
      summary('d2', { kind: 'ad', status: 'done', mode: 'panoramica' })
    ]
    await render()
    await chooseRun('t1')
    expect(document.querySelector('[data-run="t1"]')!.textContent).toContain(t('labiia.ai.results.kind.tf'))
    expect(button(t('labiia.ai.proposals.tf.bringThemes'))).toBeDefined()
    expect(button(t('labiia.ai.proposals.bringThemes'))).toBeUndefined()
    await chooseRun('d1')
    expect(document.querySelector('.labiia-ai-steps li[data-state="current"]')!.textContent).toContain(t('labiia.ai.results.steps.adEpisodes'))
    // Only a finished analysis has theses to bring in.
    expect(button(t('labiia.ai.proposals.ad.bringThemes'))).toBeUndefined()
    await chooseRun('d2')
    expect(button(t('labiia.ai.proposals.ad.bringThemes'))).toBeDefined()
  })

  it('a paused or finished run still shows where it stopped and how long it ran', async () => {
    openProject([entry('p1', { status: 'paused', kind: 'ac' }), entry('d1', { status: 'done' })])
    summaries = [
      summary('p1', { kind: 'ac', status: 'paused', mode: 'ai', detail: { phase: 'classify', units: { done: 240, total: 600 }, activeMs: 65_000 } }),
      summary('d1', { status: 'done', detail: { activeMs: 2 * 3600_000 + 5 * 60_000 } })
    ]
    await render()
    await chooseRun('p1')
    const current = document.querySelector('.labiia-ai-steps li[data-state="current"]')!
    expect(current.textContent).toContain(t('labiia.ai.results.steps.classify'))
    expect(current.getAttribute('title')).toBe(t('labiia.ai.results.stepStopped', { name: t('labiia.ai.results.steps.classify') }))
    expect(text()).toContain(t('labiia.ai.results.counts.units', { done: 240, total: 600 }))
    expect(text()).toContain(t('labiia.ai.results.timeSoFar', { time: t('labiia.ai.results.time.ms', { m: 1, s: '05' }) }))
    // Not running: no activity line and no "last activity".
    expect(document.querySelector('[data-testid="ai-activity"]')).toBeNull()
    await chooseRun('d1')
    expect(document.querySelectorAll('.labiia-ai-steps li[data-state="done"]').length).toBe(7)
    expect(text()).toContain(t('labiia.ai.results.duration', { time: t('labiia.ai.results.time.hm', { h: 2, m: '05' }) }))
  })

  it('limit with resetsAt shows the time and resumes by itself after it', async () => {
    const resetsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    openProject([entry('l1', { status: 'limit', service: 'opencode-go' })])
    summaries = [summary('l1', { status: 'limit', service: 'opencode-go', resetsAt })]
    await render()
    expect(text()).toContain(t('labiia.ai.results.limitUntil', { time: formatReturn(resetsAt) }))
    expect(text()).toContain(t('labiia.ai.results.limitAutoResume'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    rescheduleLimitResumes()
    // Counted from now, not from the start: showing the screen takes time too.
    vi.advanceTimersByTime(Date.parse(resetsAt) - Date.now() + 59_000)
    expect(ai.runResume).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2_000)
    expect(ai.runResume).toHaveBeenCalledWith('l1')
    expect(ai.runResume).toHaveBeenCalledTimes(1)
  })

  it('a limit that comes back with no room beside two analyses tries again later', async () => {
    const resetsAt = new Date(Date.now() + 1000).toISOString()
    openProject([entry('l4', { status: 'limit', service: 'opencode-go' })])
    summaries = [summary('l4', { status: 'limit', service: 'opencode-go', resetsAt })]
    ai.runResume.mockRejectedValueOnce('labiia.ai.tooManyRuns')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    watchAiRuns()
    await refreshAiRuns()
    await vi.advanceTimersByTimeAsync(62_000)
    expect(ai.runResume).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(61_000)
    expect(ai.runResume).toHaveBeenCalledTimes(2)
  })

  it('a limit resumes by itself only once, whatever refreshes before the next event', async () => {
    const resetsAt = new Date(Date.now() + 1000).toISOString()
    openProject([entry('l3', { status: 'limit', service: 'opencode-go' })])
    summaries = [summary('l3', { status: 'limit', service: 'opencode-go', resetsAt })]
    ai.runResume.mockRejectedValue(new Error('refused'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    watchAiRuns()
    await refreshAiRuns()
    vi.advanceTimersByTime(62_000)
    expect(ai.runResume).toHaveBeenCalledTimes(1)
    // Still listed as limited, with its time past, and the resume was refused.
    for (let i = 0; i < 3; i++) {
      await refreshAiRuns()
      vi.advanceTimersByTime(5_000)
    }
    expect(ai.runResume).toHaveBeenCalledTimes(1)
    // Left the limit, then reached a new one: that one resumes by itself again.
    progress!({ id: 'l3', status: 'running', calls: 1, files: 0 })
    const later = new Date(Date.now() + 1000).toISOString()
    summaries = [summary('l3', { status: 'limit', service: 'opencode-go', resetsAt: later })]
    useAiRunsStore.setState({ live: {} })
    await refreshAiRuns()
    vi.advanceTimersByTime(62_000)
    expect(ai.runResume).toHaveBeenCalledTimes(2)
  })

  it('a project without AI analyses stops the automatic resume of the previous project', async () => {
    const resetsAt = new Date(Date.now() + 1000).toISOString()
    openProject([entry('l4', { status: 'limit', service: 'opencode-go' })])
    summaries = [summary('l4', { status: 'limit', service: 'opencode-go', resetsAt })]
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    await refreshAiRuns()
    useAiState.setState({ owner: null, ai: null })
    await refreshAiRuns()
    vi.advanceTimersByTime(120_000)
    expect(ai.runResume).not.toHaveBeenCalled()
  })

  it('a reason is shown only from a known labiia key', () => {
    expect(reasonText('labiia.ai.connection.invalidKey')).toBe(t('labiia.ai.connection.invalidKey'))
    for (const bad of ['Provider said: boom', 'labiia.ai.nao.existe', 'labiia.ai.results.status', 'ai.review.title', undefined, 42]) {
      expect(reasonText(bad)).toBe(t('labiia.ai.run.failed'))
    }
  })

  it('chatgpt limit shows manage usage and no automatic resume', async () => {
    openProject([entry('l2', { status: 'limit', service: 'chatgpt' })])
    summaries = [summary('l2', { status: 'limit', service: 'chatgpt' })]
    await render()
    expect(text()).toContain(t('labiia.ai.results.limitPlan'))
    expect(text()).not.toContain(t('labiia.ai.results.limitAutoResume'))
    await click(button(t('labiia.ai.results.manageUsage'))!)
    expect(opened).toEqual([CHATGPT_USAGE_URL])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    rescheduleLimitResumes()
    vi.advanceTimersByTime(48 * 60 * 60 * 1000)
    expect(ai.runResume).not.toHaveBeenCalled()
    vi.useRealTimers()
    await click(button(t('labiia.ai.results.resume'))!)
    expect(ai.runResume).toHaveBeenCalledWith('l2')
  })

  it('error shows the reason and resume', async () => {
    openProject([entry('e1', { status: 'error' })])
    summaries = [summary('e1', { status: 'error', errorKey: 'labiia.ai.run.failed' })]
    await render()
    expect(text()).toContain(t('labiia.ai.run.failed'))
    expect(button(t('labiia.ai.results.resume'))).toBeDefined()
    // A key from an event follows the same rule: never shown as text of its own.
    act(() => progress!({ id: 'e1', status: 'error', calls: 3, files: 1, errorKey: 'Falha do provedor X' }))
    await flush()
    expect(text()).not.toContain('Falha do provedor X')
    expect(text()).toContain(t('labiia.ai.run.failed'))
  })

  it('interrupted elsewhere has no resume button', async () => {
    openProject([entry('o1', { status: 'paused' })])
    // No folder of it on this machine at all.
    summaries = []
    await render()
    expect(text()).toContain(t('labiia.ai.results.status.elsewhere'))
    expect(text()).toContain(t('labiia.ai.results.elsewhere'))
    expect(button(t('labiia.ai.results.resume'))).toBeUndefined()
    expect(button(t('labiia.ai.results.pause'))).toBeUndefined()
  })

  it('cancel asks first, because a cancelled analysis cannot be resumed', async () => {
    openProject([entry('c1', { status: 'running' })])
    summaries = [summary('c1', { status: 'running' })]
    await render()
    ;(window.api.askConfirm as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false)
    await click(button(t('labiia.ai.results.cancel'))!)
    expect(window.api.askConfirm).toHaveBeenCalledTimes(1)
    expect(ai.runCancel).not.toHaveBeenCalled()
    await click(button(t('labiia.ai.results.cancel'))!)
    expect(ai.runCancel).toHaveBeenCalledWith('c1')
  })

  it('a delete the program refuses because the run is live says to pause or cancel first, and keeps the analysis', async () => {
    openProject([entry('d3', { status: 'paused' })])
    summaries = [summary('d3', { status: 'paused' })]
    ai.analysisDelete.mockRejectedValueOnce('running')
    await render()
    await click(button(t('labiia.ai.results.delete'))!)
    expect(window.api.showMessage).toHaveBeenCalledWith(t('labiia.ai.results.deleteRunning'), 'error')
    expect(aiFor(PROJECT)!.analyses.map((a) => a.id)).toEqual(['d3'])
  })

  it('delete asks, removes the folder and takes the analysis out of the project', async () => {
    openProject([entry('d1'), entry('d2')])
    summaries = [summary('d1'), summary('d2')]
    await render()
    await chooseRun('d1')
    await click(button(t('labiia.ai.results.delete'))!)
    expect(window.api.askConfirm).toHaveBeenCalled()
    expect(ai.analysisDelete).toHaveBeenCalledWith('d1')
    expect(aiFor(PROJECT)!.analyses.map((a) => a.id)).toEqual(['d2'])
    // Said no: nothing is deleted.
    ;(window.api.askConfirm as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false)
    await click(button(t('labiia.ai.results.delete'))!)
    expect(ai.analysisDelete).toHaveBeenCalledTimes(1)
    expect(aiFor(PROJECT)!.analyses.map((a) => a.id)).toEqual(['d2'])
  })
})

describe('AI Results: the files', () => {
  it('markdown with script and html tags is rendered inert', async () => {
    openProject([entry('m1')])
    summaries = [summary('m1')]
    files.m1 = [{ path: 'saida/relatorio.md', size: 200 }]
    contents['m1/saida/relatorio.md'] =
      '# Relatório\n\n<script>window.__ran = 1</script>\n\n<img src="x" onerror="window.__ran = 2">\n\n<a href="javascript:window.__ran=3">link</a> **forte**\n\n<iframe src="https://example.com"></iframe>'
    await render()
    await chooseFile('relatorio.md')
    const viewer = document.querySelector('.labiia-ai-file')!
    expect(viewer.querySelector('h1')?.textContent).toBe('Relatório')
    expect(viewer.querySelector('strong')?.textContent).toBe('forte')
    expect(viewer.querySelector('script, iframe')).toBeNull()
    for (const el of viewer.querySelectorAll('*')) {
      for (const attr of el.getAttributeNames()) expect(attr.startsWith('on')).toBe(false)
      expect(el.getAttribute('href') ?? '').not.toMatch(/^javascript:/i)
    }
    expect((window as { __ran?: number }).__ran).toBeUndefined()
  })

  it('jsonl renders as a paged table', async () => {
    openProject([entry('j1', { kind: 'ac' })])
    summaries = [summary('j1', { kind: 'ac' })]
    files.j1 = [{ path: 'saida/classificacoes.jsonl', size: 9000 }]
    contents['j1/saida/classificacoes.jsonl'] = Array.from({ length: 450 }, (_, i) => JSON.stringify({ unidade: `U${i + 1}`, categoria: i % 2 ? 'Saúde' : 'Escola', votos: [1, 2] })).join('\n')
    await render()
    await chooseFile('classificacoes.jsonl')
    const headers = [...document.querySelectorAll('.labiia-ai-file-table th')].map((th) => th.textContent)
    expect(headers).toEqual(['unidade', 'categoria', 'votos'])
    const rows = () => [...document.querySelectorAll('.labiia-ai-file-table tbody tr')]
    expect(rows().length).toBe(200)
    expect(rows()[0].textContent).toContain('U1')
    expect(rows()[0].textContent).toContain('[1,2]')
    expect(text()).toContain(t('labiia.ai.results.rows', { from: 1, to: 200, total: 450 }))
    const next = () => document.querySelector('.labiia-ai-file-table')!.querySelectorAll('button')[1] as HTMLButtonElement
    await click(next())
    expect(rows()[0].textContent).toContain('U201')
    await click(next())
    expect(rows().length).toBe(50)
    expect(text()).toContain(t('labiia.ai.results.rows', { from: 401, to: 450, total: 450 }))
    expect(next().disabled).toBe(true)
  })

  it('a file over 2 MB is read in parts', async () => {
    openProject([entry('g1')])
    summaries = [summary('g1')]
    const big = 'a'.repeat(130_000)
    files.g1 = [{ path: 'saida/grande.txt', size: 3 * 1024 * 1024 }]
    contents['g1/saida/grande.txt'] = big
    await render()
    await chooseFile('grande.txt')
    expect(ai.analysisReadAll).not.toHaveBeenCalledWith('g1', 'saida/grande.txt')
    expect(ai.analysisRead).toHaveBeenCalledWith('g1', 'saida/grande.txt', 0)
    expect(text()).toContain(t('labiia.ai.results.part', { n: 1, total: 3 }))
    await click(button(t('labiia.ai.results.next'))!)
    expect(ai.analysisRead).toHaveBeenCalledWith('g1', 'saida/grande.txt', 60000)
    expect(text()).toContain(t('labiia.ai.results.part', { n: 2, total: 3 }))
  })

  it('previous follows the parts the backend gave', async () => {
    openProject([entry('g2')])
    summaries = [summary('g2')]
    const big = 'b'.repeat(130_000)
    files.g2 = [{ path: 'saida/grande.txt', size: 3 * 1024 * 1024 }]
    // Parts shorter than the usual size (the backend counts characters its own way).
    ai.analysisRead.mockImplementation(async (_id: string, _path: string, offset: number) => {
      const part = big.slice(offset, offset + 50_000)
      return { text: part, totalChars: big.length, nextOffset: offset + part.length < big.length ? offset + part.length : null }
    })
    await render()
    await chooseFile('grande.txt')
    await click(button(t('labiia.ai.results.next'))!)
    await click(button(t('labiia.ai.results.next'))!)
    expect(ai.analysisRead).toHaveBeenLastCalledWith('g2', 'saida/grande.txt', 100_000)
    expect(text()).toContain(t('labiia.ai.results.part', { n: 3, total: 3 }))
    expect(button(t('labiia.ai.results.next'))!.disabled).toBe(true)
    await click(button(t('labiia.ai.results.previous'))!)
    expect(ai.analysisRead).toHaveBeenLastCalledWith('g2', 'saida/grande.txt', 50_000)
    expect(text()).toContain(t('labiia.ai.results.part', { n: 2, total: 3 }))
    await click(button(t('labiia.ai.results.previous'))!)
    expect(ai.analysisRead).toHaveBeenLastCalledWith('g2', 'saida/grande.txt', 0)
    expect(button(t('labiia.ai.results.previous'))!.disabled).toBe(true)
  })

  it('the anonymisation table carries its warning', async () => {
    openProject([entry('n1', { anonymize: true })])
    summaries = [summary('n1')]
    files.n1 = [{ path: 'anonimizacao.json', size: 40 }]
    contents['n1/anonimizacao.json'] = '{"P1":"Maria"}'
    await render()
    await chooseFile('anonimizacao.json')
    expect(text()).toContain(t('labiia.ai.results.anonymizationWarning'))
    expect(document.querySelector('.labiia-ai-file-text')!.textContent).toBe('{\n  "P1": "Maria"\n}')
  })

  it('AVISOS.md is shown on top', async () => {
    openProject([entry('w1')])
    summaries = [summary('w1')]
    files.w1 = [
      { path: 'saida/relatorio.md', size: 10 },
      { path: 'saida/AVISOS.md', size: 30 }
    ]
    contents['w1/saida/AVISOS.md'] = '**Atenção:** duas citações não foram encontradas.'
    await render()
    const detail = document.querySelector('.labiia-ai-results-detail')!
    const warnings = detail.firstElementChild!
    expect(warnings.getAttribute('data-testid')).toBe('ai-warnings')
    expect(warnings.querySelector('strong')?.textContent).toBe('Atenção:')
    expect(warnings.textContent).toContain('duas citações não foram encontradas')
  })

  it('a relative link names a file of the analysis, never a place outside it', () => {
    expect(linkedPath('saida/relatorio.md', 'outro.md')).toBe('saida/outro.md')
    expect(linkedPath('saida/relatorio.md', './casos/a.md#parte')).toBe('saida/casos/a.md')
    expect(linkedPath('saida/relatorio.md', '../leitura.jsonl')).toBe('leitura.jsonl')
    expect(linkedPath('saida/relatorio.md', 'F2%20codigos.md?x=1')).toBe('saida/F2 codigos.md')
    for (const href of ['../../fora.md', '/etc/passwd', 'C:/x.md', 'file:///c:/x', 'https://example.test', '#parte', '', '%E0%A4%A']) {
      expect(linkedPath('saida/relatorio.md', href)).toBeNull()
    }
  })

  it('a link in the AI text never takes the window away: files open here, web links go outside', async () => {
    openProject([entry('k1')])
    summaries = [summary('k1')]
    files.k1 = [
      { path: 'saida/relatorio.md', size: 100 },
      { path: 'saida/outro.md', size: 10 },
      { path: 'saida/AVISOS.md', size: 30 }
    ]
    contents['k1/saida/relatorio.md'] = '[a](outro.md) [w](https://example.test) [h](#parte) [f](../../fora.md)'
    contents['k1/saida/outro.md'] = '# Outro'
    contents['k1/saida/AVISOS.md'] = 'Veja [o relatório](relatorio.md).'
    await render()
    await chooseFile('relatorio.md')
    const anchor = (label: string) => [...document.querySelectorAll('.labiia-ai-file a')].find((a) => a.textContent === label) as HTMLAnchorElement
    const press = async (a: HTMLElement): Promise<boolean> => {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true })
      let prevented = false
      // Stands in for the global handler: records the view's choice, then keeps jsdom from navigating.
      const outer = (ev: Event): void => { prevented = ev.defaultPrevented; ev.preventDefault() }
      document.addEventListener('click', outer)
      act(() => { a.dispatchEvent(e) })
      document.removeEventListener('click', outer)
      await flush()
      return prevented
    }
    // The program's global handler opens web links outside; this view leaves them alone.
    expect(await press(anchor('w'))).toBe(false)
    expect(await press(anchor('h'))).toBe(false)
    // A link leaving the analysis does nothing at all.
    expect(await press(anchor('f'))).toBe(true)
    expect(document.querySelector('.labiia-ai-file')!.getAttribute('data-path')).toBe('saida/relatorio.md')
    // A link to another file of the analysis opens it in the viewer.
    expect(await press(anchor('a'))).toBe(true)
    expect(document.querySelector('.labiia-ai-file')!.getAttribute('data-path')).toBe('saida/outro.md')
    // The same rule holds in the warnings shown on top.
    const warning = document.querySelector('[data-testid="ai-warnings"] a') as HTMLAnchorElement
    expect(await press(warning)).toBe(true)
    expect(document.querySelector('.labiia-ai-file')!.getAttribute('data-path')).toBe('saida/relatorio.md')
  })
})

// Export lives on screen: the open file as Word, text or the original, and
// a whole analysis to a folder or a zip. The backend opens the dialog, so a
// cancelled dialog comes back as null and nothing is said.
describe('AI Results: export', () => {
  const status = () => document.querySelector('[data-testid="ai-export-status"]')?.textContent ?? null

  async function showFile(id: string, path: string) {
    openProject([entry(id)])
    summaries = [summary(id)]
    files[id] = [{ path, size: 10 }]
    contents[`${id}/${path}`] = '# Relatório'
    await render()
    await chooseFile(path.split('/').pop()!)
  }

  it('the open file is exported in the chosen format and the place is shown', async () => {
    await showFile('e1', 'relatorio.md')
    expect(ai.exportAllowed).toHaveBeenCalledWith('e1', 'relatorio.md')
    await click(button(t('labiia.ai.export.docx'))!)
    expect(ai.exportFile).toHaveBeenLastCalledWith('e1', 'relatorio.md', 'docx')
    expect(status()).toBe(t('labiia.ai.export.savedFile', { path: 'D:/Saída/relatorio.md.docx' }))
    await click(button(t('labiia.ai.export.txt'))!)
    expect(ai.exportFile).toHaveBeenLastCalledWith('e1', 'relatorio.md', 'txt')
    await click(button(t('labiia.ai.export.original'))!)
    expect(ai.exportFile).toHaveBeenLastCalledWith('e1', 'relatorio.md', 'original')
  })

  it('a cancelled dialog writes nothing and says nothing', async () => {
    await showFile('e2', 'relatorio.md')
    ai.exportFile.mockResolvedValueOnce(null)
    await click(button(t('labiia.ai.export.docx'))!)
    expect(ai.exportFile).toHaveBeenCalledTimes(1)
    expect(status()).toBeNull()
    ai.exportAll.mockResolvedValueOnce(null)
    await click(button(t('labiia.ai.export.toFolder'))!)
    expect(ai.exportAll).toHaveBeenCalledTimes(1)
    expect(status()).toBeNull()
  })

  it('a file that is never exported has no export action', async () => {
    await showFile('e3', 'anonimizacao.json')
    expect(button(t('labiia.ai.export.docx'))).toBeUndefined()
    expect(document.querySelector('[data-testid="ai-file-export"]')).toBeNull()
    // The whole analysis can still be exported; the backend leaves the table out.
    expect(button(t('labiia.ai.export.toZip'))).toBeDefined()
  })

  it('a refusal that comes only with the export says so in place of the actions', async () => {
    await showFile('e7', 'relatorio.md')
    ai.exportFile.mockRejectedValueOnce(exportError('not-exportable', false))
    await click(button(t('labiia.ai.export.docx'))!)
    expect(button(t('labiia.ai.export.docx'))).toBeUndefined()
    expect(status()).toBe(t('labiia.ai.export.notExportable'))
  })

  it('export all to a zip calls the backend with zip and says where it went', async () => {
    openProject([entry('e4')])
    summaries = [summary('e4')]
    await render()
    expect(text()).toContain(t('labiia.ai.export.exportAll'))
    await click(button(t('labiia.ai.export.toZip'))!)
    expect(ai.exportAll).toHaveBeenCalledWith('e4', 'zip')
    expect(status()).toBe(t('labiia.ai.export.savedAll', { path: 'D:/Saída/e4.zip' }))
  })

  it('access denied shows the export text, and any other failure the general one', async () => {
    openProject([entry('e5')])
    summaries = [summary('e5')]
    await render()
    ai.exportAll.mockRejectedValueOnce(exportError('access-denied', false))
    await click(button(t('labiia.ai.export.toFolder'))!)
    expect(status()).toBe(t('labiia.ai.export.accessDenied'))
    expect(document.querySelector('[role="alert"]')).not.toBeNull()
    ai.exportAll.mockRejectedValueOnce('io-error')
    await click(button(t('labiia.ai.export.toZip'))!)
    expect(status()).toBe(t('labiia.ai.export.failed'))
  })

  it('export all waits while the analysis runs', async () => {
    openProject([entry('e6', { status: 'running' })])
    summaries = [summary('e6', { status: 'running' })]
    await render()
    expect(button(t('labiia.ai.export.toZip'))!.disabled).toBe(true)
  })
})
