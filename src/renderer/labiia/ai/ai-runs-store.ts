/**
 * The open project's AI analyses as AI Results shows them.
 *
 * Three sources are joined, in this order of trust:
 * - the run's progress events (`ai-run-progress`), while the program is open;
 * - the analysis folders on this machine (`runList`), which say how each
 *   run stood when it last saved;
 * - the project's own index (`labiiaAi.analyses`), the only record of an
 *   analysis whose folder is not on this machine.
 *
 * The index keeps the latest status, so the project file says how each
 * analysis stood when it was saved. An index entry that says running while
 * no run is live here (the program closed, or the file was saved on another
 * computer) is corrected to interrupted.
 *
 * A run that hit a usage limit with a known time of return resumes by
 * itself 60 s after that time, while the program is open. ChatGPT's limit
 * gives no time, so those runs are resumed by hand.
 */
import { create } from 'zustand'
import { useMemo } from 'react'
import { t } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { projectMaskFingerprint } from '../redaction'
import { AI_RESULTS_TAB_ID } from '../../utils/tab-ids'
import type { RunProgress, RunSummary } from './ai-bridge'
import { updateAiAnalyses, useAiProject } from './ai-project'
import { aiFor, finishedOpeningAi, knownKind, projectKey, useAiState, type AnalysisIndex, type AnalysisKind, type AnalysisStatus } from './ai-project-state'
import { clearDeliveryFailures, deliverPendingAc } from './deliver'
import { refusalKey, useAiResultsRequest, useAiRunState } from './start-run'

const STATUSES: readonly AnalysisStatus[] = ['running', 'paused', 'limit', 'interrupted', 'done', 'error', 'cancelled']
/** How long after a limit's time of return the run resumes by itself. */
export const LIMIT_RESUME_DELAY_MS = 60_000
/** The longest wait a browser timer takes; longer waits are re-armed. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** How an analysis is shown: its status, or one of two cases with no status here. */
export type RunView = AnalysisStatus | 'unreadable' | 'elsewhere'

export interface AiRun extends RunSummary {
  kind: AnalysisKind | null
  view: RunView
  anonymize: boolean
  phase?: string
  lastFile?: string
  errorDetail?: string
  /** When the run last did something, as a time in milliseconds: the last
   *  event this window got, else the last save on disk. */
  lastActivityAt?: number
}

export function narrowStatus(status: string | null | undefined): AnalysisStatus | null {
  return typeof status === 'string' && (STATUSES as readonly string[]).includes(status) ? (status as AnalysisStatus) : null
}

/** The status an index entry should hold, given what this machine knows. */
function statusOf(a: Pick<AnalysisIndex, 'status'>, summary: RunSummary | undefined, live: RunProgress | undefined): AnalysisStatus {
  const fromLive = narrowStatus(live?.status)
  if (fromLive) return fromLive
  const fromDisk = narrowStatus(summary?.status)
  if (fromDisk) return fromDisk
  // Running, but no run here says so: it was cut off.
  return a.status === 'running' ? 'interrupted' : a.status
}

/**
 * The index corrected by what this machine knows, with the analyses of the
 * project found on disk but missing from it (a run started while another
 * project was opened). Returns the same array when nothing changes.
 */
export function reconcileIndex(index: AnalysisIndex[], summaries: RunSummary[], live: Record<string, RunProgress>): AnalysisIndex[] {
  const byId = new Map(summaries.map((s) => [s.id, s]))
  let changed = false
  const next = index.map((a) => {
    const status = statusOf(a, byId.get(a.id), live[a.id])
    if (status === a.status) return a
    changed = true
    return { ...a, status }
  })
  const known = new Set(index.map((a) => a.id))
  for (const s of summaries) {
    const kind = knownKind(s.kind)
    const status = narrowStatus(live[s.id]?.status) ?? narrowStatus(s.status)
    if (known.has(s.id) || !kind || !status) continue
    changed = true
    next.push({
      id: s.id,
      kind,
      createdAt: s.createdAt ?? '',
      service: s.service ?? '',
      model: s.model ?? '',
      question: s.question ?? '',
      status,
      anonymize: false,
      proposalsDelivered: false
    })
  }
  return changed ? next : index
}

function lastActivity(p: RunProgress | undefined, s: RunSummary | undefined): { lastActivityAt?: number } {
  if (p?.receivedAt) return { lastActivityAt: p.receivedAt }
  const saved = s?.updatedAt ? Date.parse(s.updatedAt) : NaN
  return Number.isNaN(saved) ? {} : { lastActivityAt: saved }
}

/** The analyses as listed: the index's, with what this machine knows of each. */
export function mergeRuns(index: AnalysisIndex[], summaries: RunSummary[], live: Record<string, RunProgress>): AiRun[] {
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const out: AiRun[] = reconcileIndex(index, summaries, live).map((a) => {
    const s = byId.get(a.id)
    const p = live[a.id]
    const status = statusOf(a, s, p)
    let view: RunView = status
    if (!p && s?.status === 'unreadable') view = 'unreadable'
    // No run state on this machine (no folder, or one brought back from the
    // project file): an unfinished analysis can only resume where it ran.
    else if (!p && (!s || s.status === null) && status !== 'done' && status !== 'cancelled') view = 'elsewhere'
    return {
      id: a.id,
      kind: a.kind,
      status,
      view,
      createdAt: a.createdAt || s?.createdAt || null,
      service: a.service || s?.service || null,
      model: a.model || s?.model || null,
      question: a.question || s?.question || null,
      calls: p?.calls ?? s?.calls ?? 0,
      files: p?.files ?? s?.files ?? 0,
      anonymize: a.anonymize,
      ...((p?.resetsAt ?? s?.resetsAt) ? { resetsAt: p?.resetsAt ?? s?.resetsAt } : {}),
      ...((p?.errorKey ?? s?.errorKey) ? { errorKey: p?.errorKey ?? s?.errorKey } : {}),
      ...(p?.errorDetail ? { errorDetail: p.errorDetail } : {}),
      ...(p?.phase ? { phase: p.phase } : {}),
      ...(p?.lastFile ? { lastFile: p.lastFile } : {}),
      ...((p?.detail ?? s?.detail) ? { detail: p?.detail ?? s?.detail } : {}),
      ...(s?.mode ? { mode: s.mode } : {}),
      ...lastActivity(p, s)
    }
  })
  return out.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id))
}

// ── The store ─────────────────────────────────────────────────────────

interface RunsState {
  /** The project the summaries belong to. */
  projectId: string | null
  summaries: RunSummary[]
  /** The last progress event of each run this session. */
  live: Record<string, RunProgress>
  /** The analysis shown in AI Results. */
  selected: string | null
}

export const useAiRunsStore = create<RunsState>(() => ({ projectId: null, summaries: [], live: {}, selected: null }))

/**
 * The progress known now. A run this window just started counts as running
 * before its first event arrives (its folder may not hold a state yet).
 */
function withStarted(live: Record<string, RunProgress>, started: Record<string, unknown>): Record<string, RunProgress> {
  const silent = Object.keys(started).filter((id) => !live[id])
  if (!silent.length) return live
  return { ...live, ...Object.fromEntries(silent.map((id) => [id, { id, status: 'running', calls: 0, files: 0 } as RunProgress])) }
}

function liveNow(): Record<string, RunProgress> {
  return withStarted(useAiRunsStore.getState().live, useAiRunState.getState().running)
}

/** The open project's analyses, and the last started of those running now (if any). */
export function useAiRuns(): { runs: AiRun[]; active?: string } {
  const ai = useAiProject()
  const projectId = useAiRunsStore((s) => s.projectId)
  const summaries = useAiRunsStore((s) => s.summaries)
  const live = useAiRunsStore((s) => s.live)
  const started = useAiRunState((s) => s.running)
  return useMemo(() => {
    if (!ai) return { runs: [] }
    const runs = mergeRuns(ai.analyses, projectId === ai.projectId ? summaries : [], withStarted(live, started))
    const active = runs.filter((r) => r.status === 'running').at(-1)?.id
    return active ? { runs, active } : { runs }
  }, [ai, projectId, summaries, live, started])
}

/** Writes the corrected statuses into the open project's index (marking it changed only then). */
function syncIndex(): void {
  const project = useProjectStore.getState()
  const ai = aiFor(project)
  if (!ai) return
  const { projectId, summaries } = useAiRunsStore.getState()
  const next = reconcileIndex(ai.analyses, projectId === ai.projectId ? summaries : [], liveNow())
  if (next !== ai.analyses) updateAiAnalyses(() => next)
}

/** Reads the open project's analyses on this machine again. */
export async function refreshAiRuns(): Promise<void> {
  const project = useProjectStore.getState()
  const ai = aiFor(project)
  if (!ai) {
    useAiRunsStore.setState({ projectId: null, summaries: [] })
    // No analyses in this project: no run of the previous one resumes by itself from here.
    for (const id of [...timers.keys()]) clearLimitResume(id)
    fired.clear()
    return
  }
  const owner = projectKey(project)
  let summaries: RunSummary[] = []
  try {
    summaries = (await window.api.ai.runList(ai.projectId)) ?? []
  } catch {
    summaries = []
  }
  // Another project was opened meanwhile: these are not its analyses.
  if (projectKey(useProjectStore.getState()) !== owner || aiFor(useProjectStore.getState())?.projectId !== ai.projectId) return
  useAiRunsStore.setState({ projectId: ai.projectId, summaries })
  syncIndex()
  rescheduleLimitResumes()
  // A content analysis that finished (now, or while its project was closed) goes to the Viewer.
  void deliverPendingAc(new Set(summaries.map((s) => s.id)))
}

/** The window has finished opening a project: its analyses are read again, and what is due (failed deliveries included) is delivered. */
export function aiProjectOpened(): void {
  finishedOpeningAi()
  clearDeliveryFailures()
  void refreshAiRuns()
}

/** Opening a project failed: no project is left waiting for its opening to end. */
export function aiProjectOpenFailed(): void {
  finishedOpeningAi()
}

// ── Resuming after a limit ────────────────────────────────────────────

const timers = new Map<string, () => void>()
/**
 * The limits whose automatic resume already fired (`id|resetsAt`): the run
 * still lists as `limit` until its next event, and a refresh in between
 * must not resume it again (nor retry a resume that was refused).
 */
const fired = new Set<string>()

const firedKey = (id: string, resetsAt: string) => `${id}|${resetsAt}`

/** A run that left its limit may resume by itself again at its next one. */
function forgetFired(id: string): void {
  for (const k of [...fired]) if (k.startsWith(`${id}|`)) fired.delete(k)
}

function clearLimitResume(id: string): void {
  timers.get(id)?.()
  timers.delete(id)
}

/** Whether a run is still waiting on its limit. */
function stillLimited(id: string): boolean {
  const { live, summaries } = useAiRunsStore.getState()
  const p = live[id]
  if (p) return p.status === 'limit'
  return summaries.find((s) => s.id === id)?.status === 'limit'
}

/** Resumes `id` 60 s after `resetsAt`, unless it stops waiting before. */
export function scheduleLimitResume(id: string, resetsAt: string): void {
  clearLimitResume(id)
  const at = Date.parse(resetsAt)
  if (Number.isNaN(at) || fired.has(firedKey(id, resetsAt))) return
  let target = at + LIMIT_RESUME_DELAY_MS
  const set = globalThis.setTimeout
  const clear = globalThis.clearTimeout
  const arm = (): void => {
    const wait = Math.max(0, Math.min(target - Date.now(), MAX_TIMER_MS))
    const handle = set(() => {
      if (Date.now() < target) return arm()
      timers.delete(id)
      // What is hidden has changed: the person decides whether the old corpus goes.
      if (!stillLimited(id) || corpusBeforeMask(id)) return
      fired.add(firedKey(id, resetsAt))
      void window.api.ai.runResume(id).catch((e) => {
        // No room beside the analyses in progress: tried again later.
        if (refusalKey(e) !== 'labiia.ai.tooManyRuns' || !stillLimited(id) || timers.has(id)) return
        fired.delete(firedKey(id, resetsAt))
        target = Date.now() + LIMIT_RESUME_DELAY_MS
        arm()
      })
    }, wait)
    timers.set(id, () => clear(handle))
  }
  arm()
}

/** Sets the timers again from what is known now (one per run waiting on a timed limit). */
export function rescheduleLimitResumes(): void {
  for (const id of [...timers.keys()]) clearLimitResume(id)
  const { live, summaries } = useAiRunsStore.getState()
  const waiting = new Map<string, string>()
  for (const s of summaries) {
    if (s.status === 'limit' && s.resetsAt) waiting.set(s.id, s.resetsAt)
    else if (!live[s.id]) forgetFired(s.id)
  }
  for (const p of Object.values(live)) {
    if (p.status === 'limit' && p.resetsAt) waiting.set(p.id, p.resetsAt)
    else {
      waiting.delete(p.id)
      forgetFired(p.id)
    }
  }
  for (const [id, resetsAt] of waiting) scheduleLimitResume(id, resetsAt)
}

// ── Following the runs ────────────────────────────────────────────────

function onProgress(p: RunProgress): void {
  const prev = useAiRunsStore.getState().live[p.id]
  // Running events may leave out the last file: the last one known stays.
  // The phase is not carried over: the thematic analysis's ends with its
  // anonymisation, and the event's detail always says the current one.
  const stamped: RunProgress = { ...p, receivedAt: Date.now() }
  const next: RunProgress =
    p.status === 'running' && prev?.status === 'running'
      ? { ...stamped, phase: p.detail ? p.phase : (p.phase ?? prev.phase), lastFile: p.lastFile ?? prev.lastFile }
      : stamped
  useAiRunsStore.setState((s) => ({ live: { ...s.live, [p.id]: next } }))
  if (p.status !== 'limit') forgetFired(p.id)
  if (p.status === 'limit' && p.resetsAt) scheduleLimitResume(p.id, p.resetsAt)
  else clearLimitResume(p.id)
  const ai = aiFor(useProjectStore.getState())
  const entry = ai?.analyses.find((a) => a.id === p.id)
  const status = narrowStatus(p.status)
  if (entry && status && entry.status !== status) updateAiAnalyses((list) => list.map((a) => (a.id === p.id ? { ...a, status } : a)))
  // A run that stopped has new files and numbers on disk.
  if (p.status !== 'running') void refreshAiRuns()
}

let stops: Array<() => void> = []

/**
 * Follows the runs and the open project (once per window): progress events,
 * a project being opened (its analyses are read and reconciled), and
 * requests to show AI Results on an analysis.
 */
export function watchAiRuns(): void {
  if (stops.length || typeof window === 'undefined' || !window.api?.ai) return
  stops.push(window.api.ai.onRunProgress(onProgress))
  stops.push(
    useAiState.subscribe((s, prev) => {
      if (s.owner !== prev.owner || s.ai?.projectId !== prev.ai?.projectId) void refreshAiRuns()
    })
  )
  // The index is kept as the file opens, before the window takes the project.
  stops.push(
    useProjectStore.subscribe((s, prev) => {
      if (projectKey(s) !== projectKey(prev)) void refreshAiRuns()
    })
  )
  let seq = useAiResultsRequest.getState().seq
  stops.push(
    useAiResultsRequest.subscribe((s) => {
      if (s.seq <= seq) return
      seq = s.seq
      openAiResults(s.runId ?? undefined)
    })
  )
  void refreshAiRuns()
}

/** Stops following (a window closing, or a test starting over). */
export function stopWatchingAiRuns(): void {
  for (const stop of stops) stop()
  stops = []
  for (const id of [...timers.keys()]) clearLimitResume(id)
  fired.clear()
  useAiRunsStore.setState({ projectId: null, summaries: [], live: {}, selected: null })
}

/** Opens AI Results, on `runId` when given. */
export function openAiResults(runId?: string): void {
  if (runId) useAiRunsStore.setState({ selected: runId })
  useDocumentStore.getState().openToolTab(AI_RESULTS_TAB_ID)
  void refreshAiRuns()
}

// ── Actions ───────────────────────────────────────────────────────────

/**
 * Whether what is hidden has changed since the analysis's corpus was written:
 * resuming sends that corpus as it is, which may hold what now has to stay out.
 */
export function corpusBeforeMask(id: string): boolean {
  const entry = aiFor(useProjectStore.getState())?.analyses.find((a) => a.id === id)
  if (!entry) return false
  const now = projectMaskFingerprint()
  return now !== '' && entry.mask !== now
}

/** Runs one action on an analysis; a failure is told in the interface language, never in the backend's words. */
export async function runAction(action: 'pause' | 'resume' | 'cancel', id: string): Promise<void> {
  const api = window.api.ai
  // A cancelled analysis can never be resumed, so Cancel asks first; Pause is the way to stop for now.
  if (action === 'cancel' && !(await window.api.askConfirm(t('labiia.ai.results.cancelConfirm'), t('labiia.ai.results.cancelConfirmOk')))) return
  if (action === 'resume' && corpusBeforeMask(id) && !(await window.api.askConfirm(t('labiia.ai.results.maskResumeConfirm'), t('labiia.ai.results.maskResumeOk')))) return
  try {
    if (action === 'pause') await api.runPause(id)
    else if (action === 'resume') await api.runResume(id)
    else await api.runCancel(id)
  } catch (e) {
    void window.api.showMessage?.(t(refusalKey(e) ?? 'labiia.ai.results.actionFailed'), 'error')
  }
  void refreshAiRuns()
}

/**
 * Deletes an analysis after asking: its folder on this machine goes (none
 * is fine), and it leaves the project's index. Returns whether it was deleted.
 */
export async function deleteAnalysis(id: string): Promise<boolean> {
  if (!(await window.api.askConfirm(t('labiia.ai.results.deleteConfirm'), t('labiia.ai.results.delete')))) return false
  try {
    await window.api.ai.analysisDelete(id)
  } catch (e) {
    // The program refuses while the run is live: it has to be paused or cancelled first.
    const running = e === 'running' || (e instanceof Error && e.message === 'running')
    void window.api.showMessage?.(t(running ? 'labiia.ai.results.deleteRunning' : 'labiia.ai.results.deleteFailed'), 'error')
    return false
  }
  clearLimitResume(id)
  useAiRunsStore.setState((s) => {
    const live = { ...s.live }
    delete live[id]
    return { live, summaries: s.summaries.filter((x) => x.id !== id), selected: s.selected === id ? null : s.selected }
  })
  if (aiFor(useProjectStore.getState())?.analyses.some((a) => a.id === id)) updateAiAnalyses((list) => list.filter((a) => a.id !== id))
  return true
}
