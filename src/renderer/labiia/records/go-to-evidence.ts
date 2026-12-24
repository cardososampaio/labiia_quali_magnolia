/**
 * Opening a document where a piece of evidence is, by the same route a click
 * on a query result takes.
 *
 * The evidence is normally found by its passage. When the mark was lost (the
 * coding was removed, or the file was edited elsewhere), the kept words and
 * place are used instead.
 */
import type { PdfRegionSelection, SurveyFormatData, TextSource, TimeRange } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useSurveyViewStore } from '../../stores/survey-view-store'
import { codepointLength, codepointSlice } from '../../utils/unicode'
import type { EvidenceRef } from '../state/model'
import { placeOf } from './evidence'

interface Target {
  start: number
  end: number
  region?: PdfRegionSelection
  time?: TimeRange
}

/**
 * Shows the passage. False when there is nothing to show it by any more: the
 * document is gone, or it was opened but the words are no longer in it.
 */
export function goToEvidence(e: EvidenceRef): boolean {
  const place = placeOf(e)
  if (!place) return false
  const { source, selection } = place
  const cell = selection?.surveyCell ?? e.surveyCell
  const target: Target | null = selection
    ? { start: selection.startPosition, end: selection.endPosition, region: selection.pdfRegion, time: selection.timeRange }
    : lostPlace(source, e)
  const documents = useDocumentStore.getState()
  if (cell) {
    // A survey shows answers, not character positions: go to the answer.
    const survey = useSurveyViewStore.getState()
    survey.setView(source.guid, 'respondent', cell.respondentId)
    survey.setScrollTarget({ surveyGuid: source.guid, respondentId: cell.respondentId, questionId: cell.questionId })
    documents.viewDocument(source.guid)
  } else if (target) {
    documents.viewDocumentAt(source.guid, target.start, target.end, target.region, target.time)
  } else {
    documents.viewDocument(source.guid)
  }
  return target !== null
}

/** Where the kept words are now; null when they are not there. */
function lostPlace(source: TextSource, e: EvidenceRef): Target | null {
  const { start, end, text, surveyCell } = e
  // An area of a picture, or a stretch of a recording with no transcript,
  // keeps nothing to find it by.
  if (start === undefined || end === undefined || end <= start) return null
  let whole: string | undefined
  if (surveyCell) {
    const answer = (source.formatData as SurveyFormatData | undefined)?.survey?.respondents
      .find((r) => r.id === surveyCell.respondentId)?.answers[surveyCell.questionId]
    whole = Array.isArray(answer) ? answer.join('; ') : answer ?? ''
  } else {
    whole = useDocumentStore.getState().sourceContents[source.guid]
  }
  // Without the words, or without the text loaded, the place is all there is.
  if (!text || whole === undefined) return { start, end }
  if (codepointSlice(whole, start, end) === text) return { start, end }
  const at = nearest(whole, text, start)
  return at === null ? null : { start: at, end: at + codepointLength(text) }
}

/** The occurrence of `text` closest to the code point `at`. */
function nearest(whole: string, text: string, at: number): number | null {
  let best: number | null = null
  let points = 0
  let counted = 0
  for (let i = whole.indexOf(text); i >= 0; i = whole.indexOf(text, i + 1)) {
    points += codepointLength(whole.slice(counted, i))
    counted = i
    // Occurrences come in order: once they get farther, they stay farther.
    if (best !== null && Math.abs(points - at) >= Math.abs(best - at)) break
    best = points
  }
  return best
}
