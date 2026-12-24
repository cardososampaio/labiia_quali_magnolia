/**
 * What the project hides, taken as plain data when something is about to
 * leave: the codes' tree (names not needed), the list of terms, the sensitive
 * passages of each document and their texts. The window that holds the
 * project makes it; the others receive it (see windows.ts).
 *
 * A sensitive mark on an area of a PDF page or on a stretch of a recording
 * also marks the text under it or said in it, so that no written output shows
 * what the page or the sound would.
 */
import type { Code, PdfRegionSelection, PlainTextSelection, SurveyFormatData, TextSource } from '../../models/types'
import { buildCellText } from '../../utils/survey/cell-text'
import { lineStartOffsets } from '../../components/DocumentViewer/video-time-utils'
import type { RedactionState } from '../state/model'
import { codePoints } from '../text-match/positions'
import { COPY_MIN } from './ai'
import { sensitiveCodes, type MaskInput, type MaskSource } from './mask'

export interface MaskSnapshot extends MaskInput {
  sources: MaskSource[]
  /** The texts of the sensitive passages, to hide where they are quoted. */
  copies: string[]
  /** Every text of the documents (and open answers), by place: an excerpt
   *  cut out of one is masked as part of it, so that a name or a quote cut in
   *  two by the excerpt is still found. */
  texts?: Record<string, string>
}

export interface ProjectMarks {
  codes: readonly Code[]
  redaction: RedactionState
  sources: readonly TextSource[]
  contents: Record<string, string>
}

/** The stretches of a PDF's text under areas of its pages. */
export type RegionText = (source: TextSource, regions: PdfRegionSelection[]) => Promise<{ start: number; end: number }[]>

/** Whether there is anything to hide: without it, no export asks and every file is as before. */
export function hasMarks(codes: readonly Code[], redaction: RedactionState): boolean {
  return sensitiveCodes(codes, redaction).size > 0 || redaction.terms.some((t) => t.text.trim() !== '')
}

const families = (codes: readonly Code[]): Code[] =>
  codes.map((c) => ({ guid: c.guid, name: '', isCodable: true, children: families(c.children ?? []) }) as unknown as Code)

/** The lines of a transcript said within a stretch of time. */
function linesInTime(content: string, lineTimes: Record<string, number>, from: number, to: number): { start: number; end: number }[] {
  const offsets = lineStartOffsets(content)
  const out: { start: number; end: number }[] = []
  for (let i = 0; i + 1 < offsets.length; i++) {
    const time = lineTimes[String(i)]
    const end = offsets[i + 1] - 1
    if (time !== undefined && time >= from && time < to - 1e-4 && end > offsets[i]) out.push({ start: offsets[i], end })
  }
  return out
}

export async function takeSnapshot(project: ProjectMarks, regionText?: RegionText): Promise<MaskSnapshot | null> {
  const { codes, redaction, sources, contents } = project
  if (!hasMarks(codes, redaction)) return null
  const sensitive = sensitiveCodes(codes, redaction)
  const out: MaskSource[] = []
  const copies = new Set<string>()
  if (sensitive.size > 0) {
    for (const source of sources) {
      const marked = source.selections.filter((s) => s.codings.some((c) => sensitive.has(c.codeGuid)))
      if (marked.length === 0) continue
      const content = contents[source.guid] ?? ''
      const points = codePoints(content)
      const survey = (source.formatData as SurveyFormatData | undefined)?.survey
      const lineTimes = (source.formatData as { lineTimes?: Record<string, number> } | undefined)?.lineTimes
      const selections: PlainTextSelection[] = [...marked]
      const also = (spans: { start: number; end: number }[], from: PlainTextSelection): void => {
        for (const s of spans) {
          selections.push({ ...from, name: undefined, pdfRegion: undefined, timeRange: undefined, startPosition: s.start, endPosition: s.end })
          const text = points.slice(s.start, s.end)
          if (text.trim().length >= COPY_MIN) copies.add(text)
        }
      }
      const regions: { region: PdfRegionSelection; from: PlainTextSelection }[] = []
      for (const s of marked) {
        if (s.endPosition > s.startPosition) {
          const text = s.surveyCell
            ? codePoints(buildCellText(survey?.respondents.find((r) => r.id === s.surveyCell!.respondentId)?.answers[s.surveyCell.questionId]))
              .slice(s.startPosition, s.endPosition)
            : points.slice(s.startPosition, s.endPosition)
          if (text.trim().length >= COPY_MIN) copies.add(text)
        } else if (s.timeRange && lineTimes) {
          also(linesInTime(content, lineTimes, s.timeRange.startTime, s.timeRange.endTime), s)
        }
        if (s.pdfRegion && source.sourceType !== 'image') regions.push({ region: s.pdfRegion, from: s })
      }
      if (regions.length && regionText) {
        also(await regionText(source, regions.map((r) => r.region)), regions[0].from)
      }
      out.push({ guid: source.guid, selections })
    }
  }
  const texts: Record<string, string> = {}
  for (const source of sources) {
    const survey = (source.formatData as SurveyFormatData | undefined)?.survey
    if (!survey) {
      if (contents[source.guid]) texts[source.guid] = contents[source.guid]!
      continue
    }
    for (const q of survey.questions.filter((q) => q.type === 'open-ended')) {
      for (const r of survey.respondents) {
        const text = buildCellText(r.answers[q.id])
        if (text) texts[`${source.guid}\n${r.id}\n${q.id}`] = text
      }
    }
  }
  return { codes: families(codes), redaction, sources: out, copies: [...copies], texts }
}
