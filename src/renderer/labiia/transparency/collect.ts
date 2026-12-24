/** What a report is made from: the open project, as it is now. */
import { useAiStore } from '../../stores/ai-store'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useMemoStore } from '../../stores/memo-store'
import { useProjectStore } from '../../stores/project-store'
import { aiFor } from '../ai/ai-project-state'
import { historyFor } from '../code-history-model'
import { useLabiiaState } from '../state/store'
import type { ReportData } from './model'

export function projectReportData(): ReportData {
  const project = useProjectStore.getState()
  const { sources, sourceContents } = useDocumentStore.getState()
  const { data, events } = useLabiiaState.getState()
  const ai = useAiStore.getState()
  return {
    projectName: project.name,
    codes: useCodeStore.getState().codes,
    sources,
    contents: sourceContents,
    memos: useMemoStore.getState().memos,
    users: project.users,
    aiCoders: ai.coders ?? [],
    cases: data.cases,
    events,
    codeHistory: historyFor(project).entries,
    analyses: aiFor(project)?.analyses ?? [],
    proposals: ai.proposals
  }
}
