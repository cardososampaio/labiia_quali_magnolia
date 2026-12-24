/** The cases of the open project, as the analyses see them. */
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { useLabiiaState } from '../state/store'
import { labiiaAnalysisData, type LabiiaAnalysisData } from '../system-codes/analysis-data'

let kept: { of: readonly unknown[]; value: LabiiaAnalysisData } | undefined

/** Worked out again only when something it reads has changed. */
export function currentCaseData(): LabiiaAnalysisData {
  const { codes } = useCodeStore.getState()
  const { sources } = useDocumentStore.getState()
  const { tags } = useTagStore.getState()
  const { data } = useLabiiaState.getState()
  const of = [codes, sources, tags, data]
  if (!kept || of.some((x, i) => x !== kept!.of[i])) kept = { of, value: labiiaAnalysisData(codes, sources, tags, data) }
  return kept.value
}
