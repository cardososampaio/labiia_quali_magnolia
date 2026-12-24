/**
 * Codes thousands of query results in one step: one change to the documents
 * (so one Undo), one entry in the history and one of the recent codes.
 *
 * A result that is a coded passage gets the code, unless it has it. Any other
 * result with text (a text match, a sentence) becomes a passage first, in its
 * survey answer when it's in a survey (its positions are within that answer);
 * a passage already there with exactly those positions is used instead.
 */
import type { Coding, PlainTextSelection, QueryResult, TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useCodeStore } from '../../stores/code-store'
import { useProjectStore } from '../../stores/project-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useRecentCodesStore } from '../../stores/recent-codes-store'
import { lineStartOffsets, timeRangeOfSpan } from '../../components/DocumentViewer/video-time-utils'
import { generateGuid } from '../../utils/guid'
import { recordEvent } from '../state/edit'
import { analyticCodes } from '../system-codes'

/** A project saved by a newer version, or in use by someone else, can't be changed. */
function refused(): boolean {
  const project = useProjectStore.getState()
  const other = project.checkoutMarker && project.checkoutMarker.userName !== usePreferencesStore.getState().userName.trim()
  if (!project.newerFormat && !other) return false
  project.markDirty() // says why
  return true
}

const placeKey = (start: number, end: number, cell?: PlainTextSelection['surveyCell']): string =>
  `${cell ? `${cell.respondentId}\n${cell.questionId}\n` : ''}${start}:${end}`

/** How many passages got the code. */
export function codeResults(results: QueryResult[], codeGuid: string): number {
  if (results.length === 0 || refused()) return 0
  const state = useDocumentStore.getState()
  const bySource = new Map<string, QueryResult[]>()
  for (const r of results) {
    let list = bySource.get(r.sourceGuid)
    if (!list) bySource.set(r.sourceGuid, (list = []))
    list.push(r)
  }

  const creatingUser = useProjectStore.getState().creatingUserGUID
  const now = new Date().toISOString()
  const coding = (): Coding => ({ guid: generateGuid(), codeGuid, creatingUser, creationDateTime: now })
  let coded = 0

  const sources = state.sources.map((source): TextSource => {
    const mine = bySource.get(source.guid)
    if (!mine) return source
    const byGuid = new Map<string, number>()
    const byPlace = new Map<string, number>()
    const selections = [...source.selections]
    selections.forEach((s, i) => {
      byGuid.set(s.guid, i)
      if (!s.pdfRegion && s.endPosition > s.startPosition) byPlace.set(placeKey(s.startPosition, s.endPosition, s.surveyCell), i)
    })
    const lineTimes = source.sourceType === 'video' ? (source.formatData as { lineTimes?: Record<string, number> } | undefined)?.lineTimes : undefined
    const offsets = lineTimes && Object.keys(lineTimes).length > 0 ? lineStartOffsets(state.sourceContents[source.guid] ?? '') : undefined
    let changed = false

    for (const r of mine) {
      let index = byGuid.get(r.selectionGuid)
      if (index === undefined) {
        if (r.endPosition <= r.startPosition) continue
        const key = placeKey(r.startPosition, r.endPosition, r.surveyCell)
        index = byPlace.get(key)
        if (index === undefined) {
          const timeRange = offsets && !r.surveyCell ? timeRangeOfSpan(offsets, r.startPosition, r.endPosition, lineTimes!) : undefined
          index = selections.push({
            guid: generateGuid(),
            name: r.matchedText,
            startPosition: r.startPosition,
            endPosition: r.endPosition,
            pdfRegion: undefined,
            surveyCell: r.surveyCell,
            creatingUser,
            creationDateTime: now,
            codings: [],
            ...(timeRange ? { timeRange } : {})
          }) - 1
          byPlace.set(key, index)
        }
      }
      const selection = selections[index]
      if (selection.codings.some((c) => c.codeGuid === codeGuid)) continue
      selections[index] = { ...selection, codings: [...selection.codings, coding()] }
      coded++
      changed = true
    }
    return changed ? { ...source, selections } : source
  })

  if (coded === 0) return 0
  useDocumentStore.setState({ sources })
  useRecentCodesStore.getState().noteUsed(codeGuid)
  const code = analyticCodes(useCodeStore.getState().flatCodes()).find((c) => c.guid === codeGuid)
  recordEvent({ scope: 'coding-batch', action: 'code-results', target: { guid: codeGuid, name: code?.name }, counts: { passages: coded } })
  return coded
}
