/**
 * The passages that support records. A piece of evidence is a passage of the
 * document coded with the code of the record's type, so it follows edits to
 * the text, shows in the reader and can be found by queries. Its place and
 * words are also kept with the record, for when the passage itself goes.
 */
import type { Coding, PlainTextSelection, SurveyFormatData, TextSource } from '../../models/types'
import type { PendingSelection } from '../../stores/pending-selection-store'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { applyCodeToSelection } from '../../utils/apply-coding'
import { generateGuid } from '../../utils/guid'
import { codepointSlice } from '../../utils/unicode'
import { cellKeyOf } from '../cases/reach'
import type { EvidenceRef, ExtractionRecord } from '../state/model'

const samePlace = (e: EvidenceRef, s: PlainTextSelection): boolean =>
  !s.pdfRegion && !s.timeRange && s.startPosition === e.start && s.endPosition === e.end && cellKeyOf(s.surveyCell) === cellKeyOf(e.surveyCell)

function answerText(source: TextSource, cell: NonNullable<PlainTextSelection['surveyCell']>): string {
  const answer = (source.formatData as SurveyFormatData | undefined)?.survey?.respondents.find((r) => r.id === cell.respondentId)?.answers[cell.questionId]
  return Array.isArray(answer) ? answer.join('; ') : answer ?? ''
}

/** What a passage says; nothing for an area of a picture. */
export function passageText(source: TextSource, s: Pick<PlainTextSelection, 'startPosition' | 'endPosition' | 'surveyCell' | 'pdfRegion'>): string {
  if (s.pdfRegion || s.endPosition <= s.startPosition) return ''
  const whole = s.surveyCell ? answerText(source, s.surveyCell) : useDocumentStore.getState().sourceContents[source.guid] ?? ''
  return codepointSlice(whole, s.startPosition, s.endPosition)
}

export function evidenceOf(source: TextSource, s: PlainTextSelection): EvidenceRef {
  const text = passageText(source, s)
  return {
    sourceGuid: source.guid, selectionGuid: s.guid,
    ...(s.pdfRegion ? {} : { start: s.startPosition, end: s.endPosition }),
    ...(text ? { text } : {}), ...(s.surveyCell ? { surveyCell: s.surveyCell } : {})
  }
}

export interface EvidencePlace {
  source: TextSource
  /** Missing when the passage is no longer in the document as evidence. */
  selection?: PlainTextSelection
  text: string
}

/** The passage of `source` that is this evidence. After the text is edited the
 *  kept place may be somebody else's passage: at another identifier it is only
 *  this evidence if it still says the same. */
function selectionOf(e: EvidenceRef, source: TextSource, byGuid?: ReadonlyMap<string, PlainTextSelection>): PlainTextSelection | undefined {
  return (byGuid ? byGuid.get(e.selectionGuid) : source.selections.find((s) => s.guid === e.selectionGuid))
    ?? source.selections.find((s) => samePlace(e, s) && (!e.text || passageText(source, s) === e.text))
}

/** Where a piece of evidence is now. Null when its document is gone. */
export function placeOf(e: EvidenceRef, sources: readonly TextSource[] = useDocumentStore.getState().sources): EvidencePlace | null {
  const source = sources.find((s) => s.guid === e.sourceGuid)
  if (!source) return null
  const selection = selectionOf(e, source)
  return { source, selection, text: (selection && passageText(source, selection)) || e.text || '' }
}

/** Marks the selected passage as evidence: one piece for each survey answer selected. */
export function markEvidence(ps: PendingSelection, codeGuid: string): EvidenceRef[] {
  const before = new Map(sourceOf(ps.sourceGuid)?.selections.map((s) => [s.guid, s]))
  const had = new Set([...before.values()].filter((s) => has(s, codeGuid)).map((s) => s.guid))
  applyCodeToSelection(ps, codeGuid)
  const source = sourceOf(ps.sourceGuid)
  if (!source) return []
  const marked = source.selections.filter((s) => has(s, codeGuid) && (!had.has(s.guid) || isSelected(ps, s)))
  return marked.map((s) => evidenceOf(source, s))
}

const sourceOf = (guid: string): TextSource | undefined => useDocumentStore.getState().sources.find((s) => s.guid === guid)
const has = (s: PlainTextSelection, codeGuid: string): boolean => s.codings.some((c) => c.codeGuid === codeGuid)
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5

/** Whether a passage is exactly what is selected. */
function isSelected(ps: PendingSelection, s: PlainTextSelection): boolean {
  if (ps.kind === 'region') {
    const r = s.pdfRegion
    return !!r && r.page === ps.pdfRegion.page && near(r.x, ps.pdfRegion.x) && near(r.y, ps.pdfRegion.y) && near(r.width, ps.pdfRegion.width) && near(r.height, ps.pdfRegion.height)
  }
  if (ps.kind === 'survey-cell') {
    return ps.cells.some((c) => s.surveyCell?.respondentId === c.respondentId && s.surveyCell.questionId === c.questionId && s.startPosition === c.start && s.endPosition === c.end)
  }
  const time = ps.kind === 'time' ? ps : ps.timeRange
  if (time) return s.timeRange?.startTime === time.startTime && s.timeRange.endTime === time.endTime
  return ps.kind === 'text' && !s.pdfRegion && !s.timeRange && s.startPosition === ps.startCp && s.endPosition === ps.endCp
}

/** Marks passages already known by place (from a query, a table, a proposal), in one change. */
export function markPassages(passages: readonly EvidenceRef[], codeGuid: string): EvidenceRef[] {
  const bySource = new Map<string, EvidenceRef[]>()
  for (const p of passages) bySource.set(p.sourceGuid, [...(bySource.get(p.sourceGuid) ?? []), p])
  const out: EvidenceRef[] = []
  const creatingUser = useProjectStore.getState().creatingUserGUID
  const creationDateTime = new Date().toISOString()
  const sources = useDocumentStore.getState().sources.map((source) => {
    const own = bySource.get(source.guid)
    if (!own) return source
    const selections = [...source.selections]
    for (const p of own) {
      let i = selections.findIndex((s) => s.guid === p.selectionGuid)
      if (i < 0) i = selections.findIndex((s) => samePlace(p, s))
      if (i < 0) {
        if (p.start === undefined || p.end === undefined || p.end <= p.start) continue
        i = selections.push({
          guid: generateGuid(), name: (p.text ?? '').slice(0, 60), startPosition: p.start, endPosition: p.end, pdfRegion: undefined,
          surveyCell: p.surveyCell, creatingUser, creationDateTime, codings: []
        }) - 1
      }
      const coding: Coding = { guid: generateGuid(), codeGuid, creatingUser, creationDateTime }
      if (!has(selections[i], codeGuid)) selections[i] = { ...selections[i], codings: [...selections[i].codings, coding] }
      out.push(evidenceOf(source, selections[i]))
    }
    return { ...source, selections }
  })
  if (out.length > 0) {
    useDocumentStore.setState({ sources })
    useProjectStore.getState().markDirty()
  }
  return out
}

/** Takes the mark off passages that no record of that type uses any more. */
export function unmarkUnused(removed: readonly { evidence: EvidenceRef; codeGuid: string }[], records: readonly ExtractionRecord[], codeOfType: ReadonlyMap<string, string>): void {
  if (removed.length === 0) return
  const key = (codeGuid: string, selectionGuid: string): string => `${codeGuid}\u0000${selectionGuid}`
  const sources = useDocumentStore.getState().sources
  const byGuid = new Map(sources.map((s) => [s.guid, s]))
  const touched = new Set(removed.map((r) => r.evidence.sourceGuid))
  // Passages by identifier, indexed once: every record's evidence is looked up.
  const selections = new Map<string, Map<string, PlainTextSelection>>()
  const found = (e: EvidenceRef): string | undefined => {
    const source = byGuid.get(e.sourceGuid)
    if (!source) return undefined
    let own = selections.get(source.guid)
    if (!own) selections.set(source.guid, (own = new Map(source.selections.map((s) => [s.guid, s]))))
    return selectionOf(e, source, own)?.guid
  }
  const used = new Set(records.flatMap((r) => r.evidence.flatMap((e) => {
    if (!touched.has(e.sourceGuid)) return []
    const guid = found(e)
    return guid ? [key(codeOfType.get(r.typeGuid) ?? '', guid)] : []
  })))
  const off = new Map<string, Set<string>>()
  for (const { evidence, codeGuid } of removed) {
    const guid = found(evidence)
    if (guid && !used.has(key(codeGuid, guid))) off.set(guid, (off.get(guid) ?? new Set()).add(codeGuid))
  }
  if (off.size === 0) return
  useDocumentStore.setState({
    sources: sources.map((s) => (!touched.has(s.guid) || !s.selections.some((sel) => off.has(sel.guid)) ? s : {
      ...s,
      selections: s.selections.flatMap((sel) => {
        const codes = off.get(sel.guid)
        if (!codes) return [sel]
        const codings = sel.codings.filter((c) => !codes.has(c.codeGuid))
        return codings.length ? [{ ...sel, codings }] : []
      })
    }))
  })
  useProjectStore.getState().markDirty()
}
