/**
 * What a transparency report says, gathered from the project and made ready
 * to leave it: the page and the annotation file are both written from this,
 * so nothing that is not here can reach either of them. Everything here is
 * already as it will be published: sensitive passages and terms hidden,
 * people who coded numbered when asked, codes and documents left out gone.
 *
 * No position, length or name of the original may be added to the model.
 */
import type { Code, Memo, PlainTextSelection, SurveyFormatData, TextSource, User } from '../../models/types'
import type { AiProposal } from '../../stores/ai-store'
import { compareText, t } from '../../i18n'
import { buildCellText } from '../../utils/survey/cell-text'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import type { AnalysisIndex } from '../ai/ai-project-state'
import type { HistoryEntry } from '../code-history-model'
import { actionLabel, changeText, entryDetails } from '../code-history-export'
import { describeEvent } from '../history/describe'
import { Masker, type HiddenSpan, type MaskPlace } from '../redaction/mask'
import type { CaseInfo, CaseRole, ProjectEvent } from '../state/model'
import { analyticCodes, analyticSelections, systemCodes } from '../system-codes'
import { excerpts, publish, publishable, type Published, type Segment } from './publish'

export interface ReportData {
  projectName: string
  /** The whole tree, with the system codes: they say who the cases are. */
  codes: Code[]
  sources: TextSource[]
  contents: Record<string, string>
  memos: Memo[]
  users: User[]
  /** Guids of the users who are AI apps. */
  aiCoders: string[]
  cases: Record<string, CaseInfo>
  events: ProjectEvent[]
  codeHistory: HistoryEntry[]
  analyses: AnalysisIndex[]
  proposals: AiProposal[]
}

export interface ReportBlocks { memos: boolean; cases: boolean; ai: boolean; history: boolean }

export interface ReportOptions {
  documents: ReadonlySet<string>
  /** The researcher's codes that go into the report. */
  codes: ReadonlySet<string>
  /** Only the coded passages, without the rest of the documents. */
  excerptsOnly: boolean
  blocks: ReportBlocks
  hideAuthors: boolean
}

export interface ReportMemo { title: string; content: string; about?: string }

export interface ReportBlock {
  id: string
  /** The IRI of this piece of published text, which positions count from. */
  source: string
  heading?: string
  question?: string
  segments: Segment[]
  text: string
}

export interface ReportPassage {
  id: string
  number: number
  guid: string
  /** The block it is in, when it has text. */
  block?: string
  /** Code points in the block's text. */
  start?: number
  end?: number
  /** Where it is: a page, a stretch of time, a region. */
  place: string
  /** For what has no text: a page or a stretch of time, as W3C writes them. */
  fragment?: { kind: 'page' | 'time'; value: string }
  codes: string[]
  memos: ReportMemo[]
  memoWithheld: boolean
  authors: string[]
  date?: string
}

export type DocumentKind = 'text' | 'pdf' | 'transcript' | 'note' | 'survey' | 'image'

export interface ReportDocument {
  key: string
  guid: string
  name: string
  kind: DocumentKind
  blocks: ReportBlock[]
  passages: ReportPassage[]
  memos: ReportMemo[]
}

export interface ReportCode {
  key: string
  name: string
  color: string
  description: string
  passages: string[]
  documents: number
  /** Passages of the code and its subcodes, each counted once. */
  withSubcodes: number
  memos: ReportMemo[]
  children: ReportCode[]
}

export interface ReportCase { name: string; role: CaseRole; passages: number; documents: string[] }

export interface ReportAnalysis {
  kind: AnalysisIndex['kind']
  date: string
  service: string
  model: string
  question: string
  status: AnalysisIndex['status']
  language?: string
  anonymized: boolean
  masked?: boolean
  delivery?: { codes: number; codings: number }
}

export interface ReportProposals { model: string; approved: number; denied: number; pending: number; other: number }

export interface ReportHistoryItem { at: string; who: string; text: string; justification: string }

export interface ReportModel {
  title: string
  generatedAt: string
  excerptsOnly: boolean
  hideAuthors: boolean
  masked: boolean
  codes: ReportCode[]
  documents: ReportDocument[]
  projectMemos: ReportMemo[]
  cases: ReportCase[] | null
  ai: { analyses: ReportAnalysis[]; proposals: ReportProposals[] } | null
  history: ReportHistoryItem[] | null
  stats: { documents: number; passages: number; codes: number }
}

const DEFAULT_COLOR = '#8a8f98'
/** A colour goes into the page's styles: nothing but a plain one does. */
const colorOf = (c: string | undefined): string => (c && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? c : DEFAULT_COLOR)

export const urn = (guid: string): string => `urn:uuid:${encodeURIComponent(guid.toLowerCase())}`

/** Replaces the whole word wherever it is written, whatever case and accents. */
function replacer(pairs: readonly { text: string; replacement: string }[]): (text: string) => string {
  const masker = new Masker({ codes: [], sources: [], redaction: { sensitiveCodeGuids: [], terms: [...pairs] } })
  return (text) => masker.free(text, 'people')
}

/**
 * How each person who coded is named. Numbered, a person keeps the number
 * from one report to the next: the project's list of users comes first, in
 * its order, and then whoever only appears in the history, by when they
 * first did.
 */
function authorship(data: ReportData, hide: boolean) {
  const users = new Map(data.users.map((u) => [u.guid, u.name?.trim() ?? '']))
  const ai = new Set(data.users.filter((u) => data.aiCoders.includes(u.guid)).map((u) => u.name?.trim() ?? ''))
  const labels = new Map<string, string>()
  const add = (name: string): void => {
    if (!name || labels.has(name)) return
    const n = labels.size + 1
    const app = ai.has(name) ? /\(AI: (.*)\)$/.exec(name)?.[1] ?? /^AI \((.*)\)$/.exec(name)?.[1] : undefined
    labels.set(name, !hide ? name
      : app ? t('labiia.transparency.coderAi', { number: n, app })
      : t('labiia.transparency.coder', { number: n }))
  }
  for (const name of users.values()) add(name)
  const dated = [...data.events, ...data.codeHistory].sort((a, b) => a.at.localeCompare(b.at))
  for (const e of dated) add(e.user.trim())
  return {
    labels,
    /** Who a user's guid, or a name, is. */
    of: (who: string | undefined): string => {
      if (!who) return ''
      const name = users.get(who) ?? (labels.has(who) ? who : '')
      return labels.get(name) ?? t('labiia.transparency.unknownCoder')
    },
    /** A person's name written in a memo or a description is numbered too. */
    inText: hide
      ? replacer([...labels].filter(([name]) => name.length > 1 && name !== 'User').map(([name, label]) => ({ text: name, replacement: label })))
      : (text: string) => text
  }
}

const two = (n: number): string => String(n).padStart(2, '0')
const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds))
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

function pageOf(offsets: readonly number[], at: number): number {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (offsets[mid] <= at) low = mid + 1
    else high = mid
  }
  return Math.max(1, low)
}

function kindOf(source: TextSource): DocumentKind {
  const type = source.sourceType ?? sourceTypeFromFilename(source.name)
  if (type === 'pdf' || type === 'note' || type === 'survey' || type === 'image') return type
  return type === 'audio' || type === 'video' ? 'transcript' : 'text'
}

const cellOf = (x: { surveyCell?: { respondentId: string; questionId: string } }): string =>
  x.surveyCell ? `${x.surveyCell.respondentId}\n${x.surveyCell.questionId}` : ''

const sameRegion = (a: PlainTextSelection['pdfRegion'], b: PlainTextSelection['pdfRegion']): boolean =>
  !!a && !!b && a.page === b.page && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

function group<T>(list: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) {
    const k = key(x)
    const known = out.get(k)
    if (known) known.push(x)
    else out.set(k, [x])
  }
  return out
}

/** A piece of text with its own positions: a document, or one answer. */
interface Piece {
  key: string
  place: MaskPlace
  text: string
  heading?: string
  question?: string
}

/** What the report asks of a mask: the project's own (terms and marks) or the
 *  one every export uses, which also finds sensitive passages quoted in memos. */
export interface ReportMask {
  readonly active: boolean
  readonly sensitive: ReadonlySet<string>
  hides(place: MaskPlace, start: number, end: number): boolean
  ranges(place: MaskPlace): HiddenSpan[]
  spans(place: MaskPlace, text: string, start?: number): HiddenSpan[]
  free(text: string, to: 'people'): string
}

/** The report of the chosen documents and codes. `mask` hides what the
 *  project marks as sensitive; null publishes everything as it is. */
export function buildReport(data: ReportData, options: ReportOptions, mask: ReportMask | null): ReportModel {
  const authors = authorship(data, options.hideAuthors)
  const free = (text: string | undefined): string => authors.inText(publishable(mask ? mask.free(text ?? '', 'people') : text ?? ''))

  // ── Codes ──
  const analytic = analyticCodes(data.codes)
  const byGuid = new Map<string, ReportCode>()
  const leftOut = new Set<string>()
  const leftOutNames = new Set<string>()
  let codeCount = 0
  const tree = (list: Code[]): ReportCode[] => list.flatMap((c) => {
    if (!options.codes.has(c.guid)) {
      leftOut.add(c.guid)
      leftOutNames.add(c.name)
      return tree(c.children ?? [])
    }
    const code: ReportCode = {
      key: `c${++codeCount}`, name: free(c.name), color: colorOf(c.color), description: free(c.description),
      passages: [], documents: 0, withSubcodes: 0, memos: [], children: []
    }
    byGuid.set(c.guid, code)
    code.children = tree(c.children ?? [])
    return [code]
  })
  const codes = tree(analytic)
  const byKey = new Map([...byGuid.values()].map((c) => [c.key, c]))
  const documentsOf = new Map<ReportCode, Set<string>>()

  // ── Documents ──
  const memosBySource = group(data.memos.filter((m) => m.type !== 'document' && m.sourceGuid), (m) => m.sourceGuid!)
  const documentMemos = new Map<string, Memo[]>()
  for (const m of data.memos) {
    if (m.type !== 'document') continue
    for (const guid of m.sourceGuids ?? []) (documentMemos.get(guid) ?? documentMemos.set(guid, []).get(guid)!).push(m)
  }
  const asMemo = (m: Memo, about?: string): ReportMemo => ({ title: free(m.title), content: free(m.content), ...(about ? { about } : {}) })

  let number = 0
  const chosen = data.sources
    .filter((s) => options.documents.has(s.guid))
    .map((source) => ({ source, name: free(source.name) }))
    .sort((a, b) => compareText(a.name, b.name))
  const documents: ReportDocument[] = []
  for (const { source, name } of chosen) {
    const kind = kindOf(source)
    const key = `d${documents.length + 1}`
    const all = analyticSelections(source.selections, data.codes)
    const bySelection = group(all, cellOf)
    const memos = options.blocks.memos ? memosBySource.get(source.guid) ?? [] : []
    const contentMemos = group(memos.filter((m) => m.type === 'content'), cellOf)
    const doc: ReportDocument = { key, guid: source.guid, name, kind, blocks: [], passages: [], memos: [] }
    const attached = new Set<Memo>()
    const publishedCells = new Set<string>()
    const publishedRespondents = new Set<string>()
    const publishedQuestions = new Set<string>()

    const pieces: Piece[] = []
    const survey = kind === 'survey' ? (source.formatData as SurveyFormatData | undefined)?.survey : undefined
    if (survey) {
      survey.respondents.forEach((respondent, i) => {
        // A respondent's name is a person's name: hidden with the rest.
        const heading = mask ? t('labiia.transparency.respondent', { number: i + 1 }) : free(respondent.displayName)
        for (const question of survey.questions) {
          const text = buildCellText(respondent.answers[question.id])
          if (!text) continue
          const cell = { respondentId: respondent.id, questionId: question.id }
          pieces.push({ key: cellOf({ surveyCell: cell }), place: { sourceGuid: source.guid, cell }, text, heading, question: free(question.text) })
        }
      })
    } else {
      const text = data.contents[source.guid] ?? source.plainTextContent ?? ''
      if (text) pieces.push({ key: '', place: { sourceGuid: source.guid }, text })
    }

    /** The passage in the report, or null when none of its codes is in it. */
    const passageOf = (s: PlainTextSelection, hasText: boolean, place: MaskPlace): ReportPassage | null => {
      const codings = s.codings.filter((c) => byGuid.has(c.codeGuid))
      if (codings.length === 0) return null
      const sensitive = !!mask && (s.codings.some((c) => mask.sensitive.has(c.codeGuid)) || (hasText && mask.hides(place, s.startPosition, s.endPosition)))
      let where = ''
      let fragment: ReportPassage['fragment']
      if (sensitive) {
        if (!hasText) where = t('labiia.transparency.sensitivePlace')
      } else if (s.timeRange) {
        const { startTime, endTime } = s.timeRange
        where = t('labiia.transparency.time', { from: clock(startTime), to: clock(endTime) })
        if (!hasText) fragment = { kind: 'time', value: `t=${startTime},${endTime}` }
      } else if (kind === 'image') {
        where = t('labiia.transparency.imageRegion')
      } else if (s.pdfRegion) {
        where = t('labiia.transparency.pageRegion', { page: s.pdfRegion.page })
        fragment = { kind: 'page', value: `page=${s.pdfRegion.page}` }
      } else if (kind === 'pdf' && source.formatData?.pdfPageOffsets?.length) {
        where = t('labiia.transparency.pdfPage', { page: pageOf(source.formatData.pdfPageOffsets, s.startPosition) })
      }

      const notes: ReportMemo[] = []
      let withheld = false
      for (const m of s.pdfRegion ? memos.filter((x) => sameRegion(x.pdfRegion, s.pdfRegion)) : hasText ? contentMemos.get(cellOf(s)) ?? [] : []) {
        const from = m.startPosition ?? 0
        const to = m.endPosition ?? 0
        if (!s.pdfRegion && (m.pdfRegion || from >= s.endPosition || to <= s.startPosition)) continue
        attached.add(m)
        // A memo on a sensitive passage may quote it: it stays in the project.
        if (sensitive || (mask && to > from && !m.pdfRegion && mask.hides(place, from, to))) withheld = true
        else notes.push(asMemo(m))
      }
      const n = ++number
      return {
        id: `p${n}`, number: n, guid: s.guid, place: where, ...(fragment ? { fragment } : {}),
        codes: [...new Set(codings.map((c) => byGuid.get(c.codeGuid)!.key))],
        memos: notes, memoWithheld: withheld,
        authors: [...new Set(codings.map((c) => authors.of(c.creatingUser ?? s.creatingUser)).filter(Boolean))],
        date: codings.map((c) => c.creationDateTime ?? s.creationDateTime ?? '').filter(Boolean).sort()[0]
      }
    }

    for (const piece of pieces) {
      const inPiece = (bySelection.get(piece.key) ?? [])
        .filter((s) => s.endPosition > s.startPosition && !s.pdfRegion)
        .sort((a, b) => a.startPosition - b.startPosition || a.endPosition - b.endPosition)
      const found = inPiece.flatMap((s) => {
        const passage = passageOf(s, true, piece.place)
        return passage ? [{ s, passage }] : []
      })
      if (options.excerptsOnly && found.length === 0) continue
      const spans = mask ? mask.spans(piece.place, piece.text, 0) : []
      const whole = publish(piece.text, spans, found.map(({ s, passage }) => ({ id: passage.id, start: s.startPosition, end: s.endPosition })))
      const parts: Published[] = options.excerptsOnly ? excerpts(whole) : [whole]
      parts.forEach((part, i) => {
        const id = `${key}-b${doc.blocks.length + 1}`
        const alone = !options.excerptsOnly && !piece.key
        doc.blocks.push({
          id, source: alone ? urn(source.guid) : `${urn(source.guid)}#${id}`,
          ...(piece.heading && i === 0 ? { heading: piece.heading } : {}),
          ...(piece.question && i === 0 ? { question: piece.question } : {}),
          segments: part.segments, text: part.segments.map((s) => s.text).join('')
        })
        for (const { passage } of found) {
          const range = part.ranges.get(passage.id)
          if (range) Object.assign(passage, { block: id, ...range })
        }
      })
      // A passage wholly inside what is not there to show has no text left.
      doc.passages.push(...found.map((f) => f.passage))
      publishedCells.add(piece.key)
      if (piece.place.cell) {
        publishedRespondents.add(piece.place.cell.respondentId)
        publishedQuestions.add(piece.place.cell.questionId)
      }
    }
    // What has no text of its own: a region of a page or image, a stretch of time.
    for (const s of all) {
      if (s.endPosition > s.startPosition && !s.pdfRegion) continue
      const passage = passageOf(s, false, { sourceGuid: source.guid, ...(s.surveyCell ? { cell: s.surveyCell } : {}) })
      if (passage) doc.passages.push(passage)
    }

    if (options.blocks.memos && (!options.excerptsOnly || doc.passages.length > 0)) {
      for (const m of documentMemos.get(source.guid) ?? []) doc.memos.push(asMemo(m))
      const respondentName = new Map((survey?.respondents ?? []).map((r, i) =>
        [r.id, mask ? t('labiia.transparency.respondent', { number: i + 1 }) : free(r.displayName)]))
      const questionText = new Map((survey?.questions ?? []).map((q) => [q.id, free(q.text)]))
      for (const m of memos) {
        if (m.type === 'survey-respondent' && m.respondentId && (!options.excerptsOnly || publishedRespondents.has(m.respondentId))) {
          doc.memos.push(asMemo(m, respondentName.get(m.respondentId)))
        } else if (m.type === 'survey-question' && m.questionGuid && (!options.excerptsOnly || publishedQuestions.has(m.questionGuid))) {
          doc.memos.push(asMemo(m, questionText.get(m.questionGuid)))
        } else if (m.type === 'survey-cell' && m.surveyCell && (!options.excerptsOnly || publishedCells.has(cellOf(m))) &&
          !(mask && mask.ranges({ sourceGuid: source.guid, cell: m.surveyCell }).length)) {
          doc.memos.push(asMemo(m, [respondentName.get(m.surveyCell.respondentId), questionText.get(m.surveyCell.questionId)].filter(Boolean).join(' · ')))
        } else if (m.type === 'content' && !options.excerptsOnly && !attached.has(m)) {
          // A memo on a passage nobody coded. One on a passage of a code left
          // out, or on a sensitive one, stays in the project.
          const from = m.startPosition ?? 0
          const to = m.endPosition ?? 0
          const coded = source.selections.some((s) => s.codings.length > 0 && cellOf(s) === cellOf(m) && s.startPosition < to && s.endPosition > from)
          const hidden = mask && mask.hides({ sourceGuid: source.guid, ...(m.surveyCell ? { cell: m.surveyCell } : {}) }, from, to)
          if (!m.pdfRegion && !coded && !hidden) doc.memos.push(asMemo(m, t('labiia.transparency.memoUncoded')))
        }
      }
    }

    for (const passage of doc.passages) {
      for (const codeKey of passage.codes) {
        const code = byKey.get(codeKey)!
        code.passages.push(passage.id)
        ;(documentsOf.get(code) ?? documentsOf.set(code, new Set()).get(code)!).add(key)
      }
    }
    if (options.excerptsOnly && doc.passages.length === 0 && doc.memos.length === 0) continue
    documents.push(doc)
  }

  const count = (code: ReportCode): Set<string> => {
    const own = new Set(code.passages)
    for (const child of code.children) for (const id of count(child)) own.add(id)
    code.withSubcodes = own.size
    code.documents = documentsOf.get(code)?.size ?? 0
    return own
  }
  codes.forEach(count)

  // ── Memos of codes and of the project ──
  const projectMemos: ReportMemo[] = []
  if (options.blocks.memos) {
    for (const m of data.memos) {
      if (m.type === 'project') projectMemos.push(asMemo(m))
      else if (m.type === 'code' && m.codeGuid) byGuid.get(m.codeGuid)?.memos.push(asMemo(m))
    }
  }

  return {
    title: free(data.projectName),
    generatedAt: new Date().toISOString(),
    excerptsOnly: options.excerptsOnly,
    hideAuthors: options.hideAuthors,
    // With nothing marked in the project nothing is hidden, and the file must
    // not say otherwise; a survey's respondents are numbered all the same.
    masked: !!mask && (mask.active || documents.some((d) => d.kind === 'survey')),
    codes,
    documents,
    projectMemos,
    cases: options.blocks.cases ? casesOf(data, documents, free) : null,
    ai: options.blocks.ai ? aiOf(data, free) : null,
    history: options.blocks.history ? historyOf(data, options, authors, free, leftOut, leftOutNames, byGuid) : null,
    stats: { documents: documents.length, passages: documents.reduce((n, d) => n + d.passages.length, 0), codes: codeCount }
  }
}

function casesOf(data: ReportData, documents: ReportDocument[], free: (s: string) => string): ReportCase[] {
  const published = new Map(documents.map((d) => [d.guid, d.name]))
  const spoken = new Map<string, { passages: number; sources: Set<string> }>()
  const found = (guid: string) => spoken.get(guid) ?? spoken.set(guid, { passages: 0, sources: new Set() }).get(guid)!
  for (const source of data.sources) {
    if (!published.has(source.guid)) continue
    for (const sel of source.selections) {
      for (const coding of sel.codings) {
        const known = found(coding.codeGuid)
        known.passages++
        known.sources.add(source.guid)
      }
    }
  }
  return systemCodes('cases', data.codes).flatMap((c): ReportCase[] => {
    const info = data.cases[c.guid]
    const own = spoken.get(c.guid)
    const sources = new Set([...own?.sources ?? [], ...(info?.wholeSourceGuids ?? []).filter((g) => published.has(g))])
    if (sources.size === 0) return []
    return [{
      name: free(c.name), role: info?.role ?? 'participant', passages: own?.passages ?? 0,
      documents: [...sources].map((g) => published.get(g)!).sort(compareText)
    }]
  })
}

function aiOf(data: ReportData, free: (s: string) => string): NonNullable<ReportModel['ai']> {
  const analyses = [...data.analyses].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((a): ReportAnalysis => ({
    kind: a.kind, date: a.createdAt, service: a.service, model: a.model, question: free(a.question), status: a.status,
    anonymized: a.anonymize,
    ...(a.language ? { language: a.language } : {}),
    // The print of what was hidden from it: '' for nothing, absent for an
    // analysis from before this was kept.
    ...(a.mask !== undefined ? { masked: a.mask !== '' } : {}),
    ...(a.delivery ? { delivery: { codes: a.delivery.codes, codings: a.delivery.codings } } : {})
  }))
  const proposals = new Map<string, ReportProposals>()
  for (const p of data.proposals) {
    const row = proposals.get(p.model) ?? proposals.set(p.model, { model: free(p.model), approved: 0, denied: 0, pending: 0, other: 0 }).get(p.model)!
    if (p.status === 'approved' && !p.undone) row.approved++
    else if (p.status === 'denied') row.denied++
    else if (p.status === 'pending') row.pending++
    else row.other++
  }
  return { analyses, proposals: [...proposals.values()] }
}

function historyOf(
  data: ReportData, options: ReportOptions, authors: ReturnType<typeof authorship>, free: (s: string) => string,
  leftOut: ReadonlySet<string>, leftOutNames: ReadonlySet<string>, included: ReadonlyMap<string, ReportCode>
): ReportHistoryItem[] {
  // The name of a code left out may be in the path of one that stayed.
  const kept = new Set(flat(analyticCodes(data.codes)).filter((c) => included.has(c.guid)).map((c) => c.name))
  const omit = replacer([...leftOutNames].filter((n) => !kept.has(n)).map((n) => ({ text: n, replacement: t('labiia.transparency.omittedCode') })))
  const words = (s: string | undefined): string => (s ? omit(free(s)) : '')
  const sources = new Set(data.sources.map((s) => s.guid))
  const outside = (guid: string | undefined): boolean => !!guid && (leftOut.has(guid) || (sources.has(guid) && !options.documents.has(guid)))

  const fromCodes = data.codeHistory.filter((e) => !(e.codeGuid && leftOut.has(e.codeGuid))).map((e): ReportHistoryItem => {
    const detail = [words(changeText(e)), words(entryDetails(e))].filter(Boolean).join(' · ')
    const subject = [actionLabel(e), words(e.codeName)].filter(Boolean).join(': ')
    return { at: e.at, who: authors.of(e.user.trim()), text: detail ? `${subject} (${detail})` : subject, justification: words(e.justification) }
  })
  const fromProject = data.events.map((e): ReportHistoryItem => {
    const name = e.target?.name && !outside(e.target.guid) ? words(e.target.name) : ''
    const value = (v: string | undefined): string | undefined =>
      v === undefined ? undefined : authors.labels.has(v) ? authors.labels.get(v)! : words(v)
    const shown: ProjectEvent = { ...e, target: name ? { name } : undefined, before: value(e.before), after: value(e.after) }
    return { at: e.at, who: authors.of(e.user.trim()), text: describeEvent(shown, t), justification: words(e.justification) }
  })
  return [...fromCodes, ...fromProject].sort((a, b) => a.at.localeCompare(b.at))
}

function flat(codes: Code[]): Code[] {
  return codes.flatMap((c) => [c, ...flat(c.children ?? [])])
}
