/**
 * The open project's AI analyses, for the screens (see ai-project-state.ts
 * for how they are kept with the project file).
 *
 * A project file has no id of its own, so the first AI analysis gives the
 * project one (`labiiaAi.projectId`, a v4 uuid) and saves it with the
 * project; every analysis records it, so an analysis delivers its results
 * only to the project it started in.
 */
import { useProjectStore } from '../../stores/project-store'
import { aiFor, projectKey, useAiState, type AnalysisIndex, type LabiiaAi } from './ai-project-state'

export {
  AI_FIELD,
  aiAfterSave,
  markRestored,
  normalizeAi,
  rememberOpenedAi,
  restoreOpenedAi,
  withAi,
  type AnalysisIndex,
  type AnalysisKind,
  type AnalysisStatus,
  type LabiiaAi
} from './ai-project-state'

/** The open project's id for AI analyses, created (and the project marked changed) the first time. */
export function ensureProjectId(): string {
  const project = useProjectStore.getState()
  const current = aiFor(project)
  if (current) return current.projectId
  const projectId = crypto.randomUUID()
  useAiState.setState({ owner: projectKey(project), ai: { projectId, analyses: [] } })
  project.markDirty()
  return projectId
}

/** Changes the open project's list of analyses and marks the project changed. */
export function updateAiAnalyses(change: (analyses: AnalysisIndex[]) => AnalysisIndex[]): void {
  const projectId = ensureProjectId()
  const project = useProjectStore.getState()
  const analyses = change(aiFor(project)?.analyses ?? [])
  useAiState.setState({ owner: projectKey(project), ai: { projectId, analyses } })
  project.markDirty()
}

/** The open project's AI index (none until its first analysis). */
export function useAiProject(): LabiiaAi | null {
  const owner = useAiState((s) => s.owner)
  const ai = useAiState((s) => s.ai)
  const current = useProjectStore((s) => projectKey(s))
  return owner === current ? ai : null
}
