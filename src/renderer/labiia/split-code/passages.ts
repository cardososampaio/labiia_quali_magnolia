/**
 * The passages a code is applied to, as the tools of a code list them: each
 * with its words and where it is. A passage of a survey counts its positions
 * within its answer, so its words are read from the answer.
 */
import type { Code, PlainTextSelection, SurveyFormatData, TextSource } from '../../models/types'
import { t } from '../../i18n'
import { formatTime } from '../../components/DocumentViewer/video-time-utils'
import { textForSelection } from '../../utils/query-engine'
import { stripFormatting } from '../../utils/strip-formatting'
import { codePoints } from '../text-match/positions'

export interface CodePassage {
  source: TextSource
  selection: PlainTextSelection
  /** Its words; empty for an area of a page or a stretch of a recording without transcript. */
  text: string
}

export const hasCode = (selection: PlainTextSelection, codeGuid: string): boolean => selection.codings.some((c) => c.codeGuid === codeGuid)

/** The whole text a passage is part of: its document, or its survey answer. */
export const textAround = (source: TextSource, selection: Pick<PlainTextSelection, 'surveyCell'>, contents: Record<string, string>): string =>
  textForSelection(source, selection as PlainTextSelection, contents[source.guid] ?? source.plainTextContent ?? '')

/** The passages coded with the code itself (not with its subcodes), document by document, in reading order. */
export function passagesOf(codeGuid: string, sources: readonly TextSource[], contents: Record<string, string>): CodePassage[] {
  const out: CodePassage[] = []
  for (const source of sources) {
    const own = source.selections.filter((s) => hasCode(s, codeGuid)).sort((a, b) => a.startPosition - b.startPosition || a.endPosition - b.endPosition)
    for (const selection of own) {
      let text = ''
      if (!selection.pdfRegion && selection.endPosition > selection.startPosition) {
        text = codePoints(textAround(source, selection, contents)).slice(selection.startPosition, selection.endPosition)
      }
      out.push({ source, selection, text })
    }
  }
  return out
}

/** Text as it is read, without the marks of the document's format. */
export const readable = (source: TextSource, text: string): string =>
  text && source.sourceType && source.sourceType !== 'text' && source.sourceType !== 'survey' ? stripFormatting(text, source.sourceType) : text

const surveys = new WeakMap<object, { respondents: Map<string, string>; questions: Map<string, string> }>()

/** Who answered which question, for a passage of a survey. */
export function cellLabel(source: TextSource, cell: NonNullable<PlainTextSelection['surveyCell']>): string {
  const survey = (source.formatData as SurveyFormatData | undefined)?.survey
  if (!survey) return ''
  let known = surveys.get(survey)
  if (!known) {
    known = {
      respondents: new Map(survey.respondents.map((r, i) => [r.id, r.displayName || t('results.respondentN', { n: i + 1 })])),
      questions: new Map(survey.questions.map((q) => [q.id, q.text]))
    }
    surveys.set(survey, known)
  }
  return [known.respondents.get(cell.respondentId), known.questions.get(cell.questionId)].filter(Boolean).join(' · ')
}

/** Where a passage is, beyond its document's name. */
export function whereIs({ source, selection }: CodePassage): string {
  if (selection.surveyCell) return cellLabel(source, selection.surveyCell)
  if (selection.pdfRegion) return t('labiia.splitCode.area', { page: selection.pdfRegion.page })
  if (selection.timeRange) return `${formatTime(selection.timeRange.startTime)}–${formatTime(selection.timeRange.endTime)}`
  return ''
}

/** The subcodes of a code, by guid. */
export const childrenOf = (code: Code): Map<string, Code> => new Map(code.children.map((c) => [c.guid, c]))
