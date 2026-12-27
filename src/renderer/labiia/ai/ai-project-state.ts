/**
 * The project's AI analyses, as kept between opening and saving a project
 * file: an id for the project and an index of its analyses (`labiiaAi`).
 *
 * The index is saved in the project file with each analysis's working files
 * (see crates/magnolia-core/src/qdpx/labiia_ai.rs). It is tied to the project
 * it came from (who created it and when), so a new or another project starts
 * without one.
 *
 * This module is loaded with the platform bridge (platform/tauri-api.ts),
 * before the program's stores exist, so it must not import them; the screens
 * use ai-project.ts.
 */
import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import type { AnalysisKind } from './types'

export const AI_FIELD = 'labiiaAi'

export type { AnalysisKind }
export type AnalysisStatus = 'running' | 'paused' | 'limit' | 'interrupted' | 'done' | 'error' | 'cancelled'

export interface AnalysisIndex {
  id: string
  kind: AnalysisKind
  createdAt: string
  service: string
  model: string
  question: string
  status: AnalysisStatus
  anonymize: boolean
  proposalsDelivered: boolean
  /** What the delivery sent and left out (numbers only), kept with the project. */
  delivery?: DeliveryCounts
  /** The print of what was hidden when the analysis's corpus was written ('' for nothing). */
  mask?: string
  /** The language it was asked for in (analysis-language.ts). */
  language?: 'pt' | 'es' | 'en'
}

/** Counts of one delivery to the AI Assistance Viewer; never any text. */
export interface DeliveryCounts {
  codings: number
  codes: number
  notFound?: number
  counterEvidence?: number
  skipped?: { alreadyCoded: number; noMajority: number; invalid: number; noCategory?: number }
}

const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined)

/** Delivery counts read from a project file, or none when they are not well formed. */
export function normalizeDelivery(v: unknown): DeliveryCounts | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const codings = count(o.codings)
  const codes = count(o.codes)
  if (codings === undefined || codes === undefined) return undefined
  const out: DeliveryCounts = { codings, codes }
  if (count(o.notFound) !== undefined) out.notFound = count(o.notFound)
  if (count(o.counterEvidence) !== undefined) out.counterEvidence = count(o.counterEvidence)
  const s = o.skipped as Record<string, unknown> | undefined
  if (s && typeof s === 'object') {
    const [a, n, i] = [count(s.alreadyCoded), count(s.noMajority), count(s.invalid)]
    if (a !== undefined && n !== undefined && i !== undefined) out.skipped = { alreadyCoded: a, noMajority: n, invalid: i, ...(count(s.noCategory) ? { noCategory: count(s.noCategory) } : {}) }
  }
  return out
}

export interface LabiiaAi {
  projectId: string
  analyses: AnalysisIndex[]
}

type ProjectLike = { creatingUserGUID?: string; creationDateTime?: string; filePath?: string | null }

/** Which project an index belongs to: who created it and when (kept across Save As). */
export function projectKey(p: ProjectLike): string {
  return p.creatingUserGUID || p.creationDateTime ? `${p.creatingUserGUID ?? ''}|${p.creationDateTime ?? ''}` : `file:${p.filePath ?? ''}`
}

const ID = /^[A-Za-z0-9_-]{1,64}$/
const KINDS: readonly string[] = ['atr', 'ac', 'tf', 'ad'] satisfies AnalysisKind[]
/** A kind this version knows, or none. */
export const knownKind = (kind: unknown): AnalysisKind | null => (typeof kind === 'string' && KINDS.includes(kind) ? (kind as AnalysisKind) : null)
const STATUSES: readonly string[] = ['running', 'paused', 'limit', 'interrupted', 'done', 'error', 'cancelled']

/** An index read from a project file, keeping only well-formed analyses (each id once). */
export function normalizeAi(v: unknown): LabiiaAi | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { projectId?: unknown; analyses?: unknown }
  if (typeof o.projectId !== 'string' || !o.projectId) return null
  const seen = new Set<string>()
  const analyses: AnalysisIndex[] = []
  for (const a of Array.isArray(o.analyses) ? o.analyses : []) {
    if (!a || typeof a !== 'object') continue
    const x = a as Record<string, unknown>
    if (typeof x.id !== 'string' || !ID.test(x.id) || seen.has(x.id)) continue
    const kind = knownKind(x.kind)
    if (!kind) continue
    seen.add(x.id)
    const text = (k: string) => (typeof x[k] === 'string' ? (x[k] as string) : '')
    const delivery = normalizeDelivery(x.delivery)
    analyses.push({
      ...(delivery ? { delivery } : {}),
      ...(typeof x.mask === 'string' ? { mask: x.mask } : {}),
      ...(x.language === 'pt' || x.language === 'es' || x.language === 'en' ? { language: x.language } : {}),
      id: x.id,
      kind,
      createdAt: text('createdAt'),
      service: text('service'),
      model: text('model'),
      question: text('question'),
      status: (typeof x.status === 'string' && STATUSES.includes(x.status) ? x.status : 'interrupted') as AnalysisStatus,
      anonymize: x.anonymize === true,
      proposalsDelivered: x.proposalsDelivered === true
    })
  }
  return { projectId: o.projectId, analyses }
}

interface AiState {
  owner: string | null
  ai: LabiiaAi | null
}

export const useAiState = create<AiState>(() => ({ owner: null, ai: null }))

/** A project's AI index, or none when the kept index belongs to another project. */
export function aiFor(project: ProjectLike): LabiiaAi | null {
  const s = useAiState.getState()
  return s.owner === projectKey(project) ? s.ai : null
}

/**
 * The project whose file was read but whose stores the window is still
 * filling: nothing is delivered to it until `finishedOpeningAi`, because its
 * documents and its own proposals are not all there yet.
 */
let openingKey: string | null = null

/** Whether `project` is still being opened. */
export function aiProjectLoading(project: ProjectLike): boolean {
  return openingKey !== null && openingKey === projectKey(project)
}

/** The window has finished opening the project. */
export function finishedOpeningAi(): void {
  openingKey = null
}

/** A project file was opened: keep its AI index for it. */
export function rememberOpenedAi(project: any): void {
  if (!project || typeof project !== 'object') return
  openingKey = projectKey(project)
  useAiState.setState({ owner: projectKey(project), ai: normalizeAi(project[AI_FIELD]) })
}

/** The project about to be saved, with its AI index (only when it has one). */
/** What a save sends, as far as the AI index cares. */
type SaveLike = { project?: any; filePath?: string; currentFilePath?: string }

/**
 * The project being saved, with its file path. The window builds the saved
 * project without one (app/project-file.ts `collectProject`) and sends the
 * path beside it: `filePath` for a save, `currentFilePath` for Save As and
 * a copy. A project known only by its path is found by that path.
 */
function savedProject(data: SaveLike): ProjectLike {
  return { ...data.project, filePath: data.project.filePath ?? data.filePath ?? data.currentFilePath ?? null }
}

export function withAi<T extends SaveLike>(data: T): T {
  if (!data?.project || typeof data.project !== 'object') return data
  const ai = aiFor(savedProject(data))
  if (!ai) return data
  // The working folders are named by the program when it saves, never here.
  return { ...data, project: { ...data.project, [AI_FIELD]: { projectId: ai.projectId, analyses: ai.analyses.map((a) => ({ ...a })) } } }
}

/**
 * After a save: a project saved under a new path (Save As, a copy, the first
 * save) is still the same project, so its AI index follows it. A project
 * known only by its path would otherwise lose the index from the next save.
 * Returns the save's result unchanged.
 */
export function aiAfterSave<T extends SaveLike, R>(data: T, result: R): R {
  if (typeof result !== 'string' || !data?.project || typeof data.project !== 'object') return result
  const ai = aiFor(savedProject(data))
  if (ai) useAiState.setState({ owner: projectKey({ ...data.project, filePath: result }), ai })
  return result
}

/**
 * Analyses brought back from the project file. One that was running when the
 * file was saved cannot resume here, because its running state stays on the
 * machine that ran it: it becomes interrupted.
 */
export function markRestored(ai: LabiiaAi, restored: readonly string[]): LabiiaAi {
  const set = new Set(restored)
  return {
    ...ai,
    analyses: ai.analyses.map((a) => (set.has(a.id) && a.status === 'running' ? { ...a, status: 'interrupted' } : a))
  }
}

/**
 * After a project opens: the analyses whose working folder is not on this
 * machine are brought back from the project file. Returns the ids restored.
 */
export async function restoreOpenedAi(project: ProjectLike): Promise<string[]> {
  const ai = aiFor(project)
  const filePath = project.filePath
  if (!ai || !filePath || ai.analyses.length === 0) return []
  let restored: string[]
  try {
    restored = await invoke<string[]>('ai_analysis_restore', { filePath, ids: ai.analyses.map((a) => a.id) })
  } catch {
    return []
  }
  if (restored.length === 0) return restored
  // The project may have changed while the files were extracted.
  const now = aiFor(project)
  if (now) useAiState.setState({ owner: projectKey(project), ai: markRestored(now, restored) })
  // AI Results lists the restored analyses now, and a finished content
  // analysis among them is delivered as the project opens. Loaded on use:
  // the runs store itself depends on this module.
  void import('./ai-runs-store').then((m) => m.refreshAiRuns()).catch(() => undefined)
  return restored
}
