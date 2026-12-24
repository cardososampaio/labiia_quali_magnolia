/**
 * A query's results as rows of a table: each passage with where it is, who
 * said it, its codes and cases, and the attribute values it inherits.
 *
 * A passage has the attributes of its document, of the respondent and the
 * question of its survey cell, and of the cases heard in it (cases/reach.ts,
 * the same rule the filters and the columns of cases follow).
 *
 * Everything looked up is indexed once, for the documents that have results:
 * nothing is searched again for each row.
 */
import type { Code, DocumentFolder, Memo, PlainTextSelection, QDASet, QueryResult, SurveyData, SurveyFormatData, TagCategory, TextSource, User } from '../../models/types'
import { t } from '../../i18n'
import { lineStartOffsets } from '../../components/DocumentViewer/video-time-utils'
import { stripFormatting } from '../../utils/strip-formatting'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { tagValue, valueKey } from '../attributes/subjects'
import { systemFamilies, SYSTEM_ROOT_GUID } from '../system-codes'
import type { CaseInfo, CaseRole } from '../state/model'
import { Reach, casePassages } from '../cases/reach'

export interface SegmentRow {
  id: string
  origin: 'coded' | 'match' | 'evidence'
  sourceGuid: string
  sourceName: string
  folderPath: string
  selectionGuid?: string
  /** Code points, in the document or in the survey cell. */
  start: number
  end: number
  line?: number
  page?: number
  timeStart?: number
  timeEnd?: number
  respondent?: { id: string; label: string }
  question?: { id: string; label: string }
  text: string
  contextBefore: string
  contextAfter: string
  /** The researcher's codes only. */
  codes: { guid: string; name: string; path: string }[]
  cases: { codeGuid: string; name: string; role: CaseRole }[]
  /** Attribute (category) guid → value, several joined by "; ". */
  attributes: Record<string, string>
  coder?: string
  codedAt?: string
  memo?: string
  matchedPattern?: string
  matchedForm?: string
  /** The texts as the positions count them, kept when `text` and the context
   *  show them without their formatting: an export that hides passages cuts
   *  these (labiia/redaction/table.ts). */
  raw?: { type: string; text: string; before: string; after: string }
}

export interface TableContext {
  sources: TextSource[]
  sourceContents: Record<string, string>
  /** The whole tree, with the system codes: they say who is speaking. */
  codes: Code[]
  tags: QDASet[]
  categories: TagCategory[]
  folders: DocumentFolder[]
  sourceFolder: Record<string, string>
  cases: Record<string, CaseInfo>
  memos: Memo[]
  users: User[]
}

// ── Stretches of a text ───────────────────────────────────────────────

interface Span<T> { start: number; end: number; value: T }
/** Stretches by where they start, with the furthest end up to each one, so a
 *  search stops as soon as nothing earlier can reach. */
interface Spans<T> { items: Span<T>[]; reach: number[] }

function spansOf<T>(items: Span<T>[]): Spans<T> {
  items.sort((a, b) => a.start - b.start || a.end - b.end)
  const reach: number[] = []
  let far = 0
  for (const s of items) reach.push((far = Math.max(far, s.end)))
  return { items, reach }
}

/** The first index whose start is past `position`. */
function after(starts: { start: number }[], position: number): number {
  let lo = 0
  let hi = starts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid].start <= position) lo = mid + 1
    else hi = mid
  }
  return lo
}

function overlapping<T>(spans: Spans<T> | undefined, start: number, end: number): T[] {
  if (!spans) return []
  const out: T[] = []
  for (let i = after(spans.items, end - 1) - 1; i >= 0 && spans.reach[i] > start; i--) {
    if (spans.items[i].end > start) out.push(spans.items[i].value)
  }
  return out.reverse()
}

// ── One document ──────────────────────────────────────────────────────

const cellKey = (c?: { respondentId: string; questionId: string }): string => (c ? `${c.respondentId}\u0000${c.questionId}` : '')

interface SourceIndex {
  source: TextSource
  type: string
  folderPath: string
  lineStarts?: number[]
  selections?: Map<string, PlainTextSelection>
  /** Cell ('' for the text itself) → the cases that speak there. */
  speech?: Map<string, Spans<string>>
  /** Where each case the document is of speaks: everywhere no one else does. */
  owners?: { codeGuid: string; reach: Reach }[]
  memos?: Map<string, Spans<string>>
  boxMemos: Memo[]
  respondents?: Map<string, string>
  questions?: Map<string, string>
}

function lineOf(starts: number[], position: number): number {
  // The last entry is the end of the text, not a line.
  let lo = 0
  let hi = starts.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= position) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The page holding a position, from where each page's text starts. */
function pageOf(offsets: number[], position: number): number {
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (offsets[mid] <= position) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}

function speechOf(source: TextSource, caseCodes: ReadonlySet<string>): Map<string, Spans<string>> {
  const by = new Map<string, Span<string>[]>()
  for (const s of source.selections) {
    if (s.endPosition <= s.startPosition) continue
    for (const coding of s.codings) {
      if (!caseCodes.has(coding.codeGuid)) continue
      const key = cellKey(s.surveyCell)
      let list = by.get(key)
      if (!list) by.set(key, (list = []))
      list.push({ start: s.startPosition, end: s.endPosition, value: coding.codeGuid })
    }
  }
  return new Map([...by].map(([k, v]) => [k, spansOf(v)]))
}

/** The day, where the person is, of a date and time as the file has it. */
function dayOf(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

function codePaths(codes: Code[]): Map<string, { name: string; path: string }> {
  const hidden = systemFamilies(codes)
  const out = new Map<string, { name: string; path: string }>()
  const walk = (list: Code[], above: string): void => {
    for (const c of list) {
      if (hidden.has(c.guid)) continue
      const path = above ? `${above} › ${c.name}` : c.name
      out.set(c.guid, { name: c.name, path })
      walk(c.children, path)
    }
  }
  walk(codes, '')
  return out
}

/** The codes that hold cases, with their names. */
function caseNames(codes: Code[]): Map<string, string> {
  const families = systemFamilies(codes)
  const out = new Map<string, string>()
  const walk = (list: Code[]): void => {
    for (const c of list) {
      if (c.guid !== SYSTEM_ROOT_GUID.cases && families.get(c.guid) === 'cases') out.set(c.guid, c.name)
      walk(c.children)
    }
  }
  if (families.size) walk(codes)
  return out
}

// ── Rows ──────────────────────────────────────────────────────────────

export function rowsFromQueryResults(results: QueryResult[], ctx: TableContext): SegmentRow[] {
  const paths = codePaths(ctx.codes)
  const cases = caseNames(ctx.codes)
  const caseCodes = new Set(cases.keys())
  const wholeCases = new Map<string, string[]>()
  for (const c of Object.values(ctx.cases)) {
    if (!cases.has(c.codeGuid)) continue
    for (const g of c.wholeSourceGuids) wholeCases.set(g, [...(wholeCases.get(g) ?? []), c.codeGuid])
  }
  const userName = new Map(ctx.users.map((u) => [u.guid, u.name]))
  const folderById = new Map(ctx.folders.map((f) => [f.guid, f]))
  const folderPath = (guid: string | undefined): string => {
    const names: string[] = []
    const seen = new Set<string>()
    for (let f = guid ? folderById.get(guid) : undefined; f && !seen.has(f.guid); f = f.parentGuid ? folderById.get(f.parentGuid) : undefined) {
      seen.add(f.guid)
      names.unshift(f.name)
    }
    return names.join(' / ')
  }

  const sourceById = new Map(ctx.sources.map((s) => [s.guid, s]))
  const memosBySource = new Map<string, Memo[]>()
  for (const m of ctx.memos) {
    if (m.type !== 'content' || !m.sourceGuid) continue
    let list = memosBySource.get(m.sourceGuid)
    if (!list) memosBySource.set(m.sourceGuid, (list = []))
    list.push(m)
  }

  const indexes = new Map<string, SourceIndex>()
  const indexOf = (result: QueryResult): SourceIndex => {
    let index = indexes.get(result.sourceGuid)
    if (index) return index
    const source = sourceById.get(result.sourceGuid) ?? { guid: result.sourceGuid, name: result.sourceName, selections: [] }
    const memos = memosBySource.get(source.guid) ?? []
    const byCell = new Map<string, Span<string>[]>()
    for (const m of memos) {
      if (m.pdfRegion) continue
      const key = cellKey(m.surveyCell)
      let list = byCell.get(key)
      if (!list) byCell.set(key, (list = []))
      list.push({ start: m.startPosition ?? 0, end: m.endPosition ?? 0, value: memoText(m) })
    }
    index = {
      source,
      type: source.sourceType ?? sourceTypeFromFilename(source.name),
      folderPath: folderPath(ctx.sourceFolder[source.guid]),
      memos: new Map([...byCell].map(([k, v]) => [k, spansOf(v)])),
      boxMemos: memos.filter((m) => m.pdfRegion)
    }
    const survey = (source.formatData as SurveyFormatData | undefined)?.survey as SurveyData | undefined
    if (survey) {
      index.respondents = new Map(survey.respondents.map((r, i) => [r.id, r.displayName || t('results.respondentN', { n: i + 1 })]))
      index.questions = new Map(survey.questions.map((q) => [q.id, q.text]))
    }
    indexes.set(result.sourceGuid, index)
    return index
  }

  const seen = new Map<string, number>()
  const rows = results.map((r): SegmentRow => {
    const index = indexOf(r)
    const { source, type } = index
    index.selections ??= new Map(source.selections.map((s) => [s.guid, s]))
    const selection = index.selections.get(r.selectionGuid)
    const region = selection?.pdfRegion
    const cell = r.surveyCell ?? selection?.surveyCell

    const time = r.timeRange ? `@${r.timeRange.startTime}-${r.timeRange.endTime}` : ''
    const base = `${r.sourceGuid}:${r.selectionGuid}:${r.startPosition}-${r.endPosition}${time}`
    const again = seen.get(base) ?? 0
    seen.set(base, again + 1)

    const plain = (text: string): string => (text && type !== 'text' ? stripFormatting(text, type as never) : text)
    const codes = r.matchedCodes.flatMap((c) => {
      const known = paths.get(c.guid)
      return known ? [{ guid: c.guid, ...known }] : []
    })

    const row: SegmentRow = {
      id: again ? `${base}#${again}` : base,
      // Both are what the query engine calls an occurrence it found itself.
      origin: /^text-(match|span)-/.test(r.selectionGuid) ? 'match' : 'coded',
      sourceGuid: r.sourceGuid,
      sourceName: r.sourceName,
      folderPath: index.folderPath,
      selectionGuid: selection ? r.selectionGuid : undefined,
      start: r.startPosition,
      end: r.endPosition,
      text: plain(r.matchedText),
      contextBefore: plain(r.contextBefore),
      contextAfter: plain(r.contextAfter),
      codes,
      cases: [],
      attributes: {}
    }
    if (row.text !== r.matchedText || row.contextBefore !== r.contextBefore || row.contextAfter !== r.contextAfter) {
      row.raw = { type, text: r.matchedText, before: r.contextBefore, after: r.contextAfter }
    }

    // ── Where ──
    const hasText = r.endPosition > r.startPosition
    if (cell) {
      row.respondent = { id: cell.respondentId, label: index.respondents?.get(cell.respondentId) ?? cell.respondentId }
      row.question = { id: cell.questionId, label: index.questions?.get(cell.questionId) ?? cell.questionId }
    } else if (type === 'pdf') {
      const offsets = source.formatData?.pdfPageOffsets
      if (region) row.page = region.page
      else if (offsets?.length) row.page = pageOf(offsets, r.startPosition)
    } else if (type !== 'image' && type !== 'survey') {
      const media = type === 'audio' || type === 'video'
      if (hasText) {
        index.lineStarts ??= lineStartOffsets(ctx.sourceContents[source.guid] ?? source.plainTextContent ?? '')
        row.line = lineOf(index.lineStarts, r.startPosition) + 1
      }
      if (media) {
        const times = source.formatData?.lineTimes as Record<string, number> | undefined
        if (r.timeRange) {
          row.timeStart = r.timeRange.startTime
          row.timeEnd = r.timeRange.endTime
        } else if (hasText && times && index.lineStarts) {
          // The times of the lines the passage runs over.
          const first = lineOf(index.lineStarts, r.startPosition)
          const last = lineOf(index.lineStarts, r.endPosition - 1)
          const start = times[String(first)]
          if (start !== undefined) {
            row.timeStart = start
            row.timeEnd = times[String(last + 1)] ?? (source.formatData?.duration as number | undefined) ?? times[String(last)]
          }
        }
      }
    }

    // ── Who ──
    if (caseCodes.size) {
      const speaking = new Set<string>()
      const owners = wholeCases.get(source.guid) ?? []
      if (hasText && !region) {
        index.speech ??= speechOf(source, caseCodes)
        for (const g of overlapping(index.speech.get(cellKey(cell)), r.startPosition, r.endPosition)) speaking.add(g)
        if (owners.length && !index.owners) {
          const spoken = casePassages(source.selections, (g) => caseCodes.has(g))
          index.owners = owners.map((codeGuid) => ({ codeGuid, reach: Reach.of(spoken, { cases: [codeGuid], owners }) }))
        }
        const at = { startPosition: r.startPosition, endPosition: r.endPosition, surveyCell: cell }
        for (const o of index.owners ?? []) if (o.reach.has(at)) speaking.add(o.codeGuid)
      } else {
        // An area of a page or a stretch of time says nothing of who speaks:
        // it is of whoever the document is of.
        for (const g of owners) speaking.add(g)
      }
      row.cases = [...speaking].map((codeGuid) => ({ codeGuid, name: cases.get(codeGuid)!, role: ctx.cases[codeGuid]?.role ?? 'participant' }))
    }

    // ── Who coded it, and the notes on it ──
    if (selection) {
      const wanted = new Set(codes.map((c) => c.guid))
      const codings = selection.codings.filter((c) => wanted.has(c.codeGuid))
      const coders = new Set(codings.flatMap((c) => (c.creatingUser ? [userName.get(c.creatingUser) ?? c.creatingUser] : [])))
      if (coders.size) row.coder = [...coders].join('; ')
      const dates = codings.flatMap((c) => (c.creationDateTime ? [c.creationDateTime] : [])).sort()
      if (dates.length) row.codedAt = dayOf(dates[0])
    }
    const notes = region
      ? index.boxMemos.filter((m) => m.pdfRegion!.page === region.page && m.pdfRegion!.x === region.x && m.pdfRegion!.y === region.y &&
          m.pdfRegion!.width === region.width && m.pdfRegion!.height === region.height).map(memoText)
      : hasText ? overlapping(index.memos?.get(cellKey(cell)), r.startPosition, r.endPosition) : []
    const memo = notes.filter(Boolean).join('\n')
    if (memo) row.memo = memo

    const { matchedPattern, matchedForm } = r as QueryResult & { matchedPattern?: string; matchedForm?: string }
    if (matchedPattern) row.matchedPattern = matchedPattern
    if (matchedForm) row.matchedForm = matchedForm
    return row
  })

  inheritAttributes(rows, ctx.tags, ctx.categories)
  return rows
}

function memoText(memo: Memo): string {
  return [memo.title, memo.content].map((s) => s?.trim()).filter(Boolean).join(': ')
}

/** Gives each row the values of everything it is part of. The characteristics
 *  are read once, keeping only the subjects that have rows. */
function inheritAttributes(rows: SegmentRow[], tags: QDASet[], categories: TagCategory[]): void {
  const known = new Set(categories.map((c) => c.guid))
  type Values = [categoryGuid: string, value: string][]
  // Subjects with rows: documents, cases, and the respondents and questions of each spreadsheet.
  const documents = new Map<string, Values>()
  const cases = new Map<string, Values>()
  const respondents = new Map<string, Map<string, Values>>()
  const questions = new Map<string, Map<string, Values>>()
  const wantEntity = (map: Map<string, Map<string, Values>>, sourceGuid: string, id: string): void => {
    let by = map.get(sourceGuid)
    if (!by) map.set(sourceGuid, (by = new Map()))
    if (!by.has(id)) by.set(id, [])
  }
  for (const row of rows) {
    if (!documents.has(row.sourceGuid)) documents.set(row.sourceGuid, [])
    for (const c of row.cases) if (!cases.has(c.codeGuid)) cases.set(c.codeGuid, [])
    if (row.respondent) wantEntity(respondents, row.sourceGuid, row.respondent.id)
    if (row.question) wantEntity(questions, row.sourceGuid, row.question.id)
  }

  for (const tag of tags) {
    const category = tag.categoryGuid
    const value = tagValue(tag)?.trim()
    if (!category || !known.has(category) || !value) continue
    const pair: Values[number] = [category, value]
    for (const g of tag.memberSourceGuids) documents.get(g)?.push(pair)
    for (const g of tag.memberCodeGuids ?? []) cases.get(g)?.push(pair)
    for (const m of tag.memberSurveyRespondents ?? []) respondents.get(m.sourceGuid)?.get(m.id)?.push(pair)
    for (const m of tag.memberSurveyQuestions ?? []) questions.get(m.sourceGuid)?.get(m.id)?.push(pair)
  }

  // Rows of the same document, respondent, question and cases share one answer.
  const resolved = new Map<string, Record<string, string>>()
  for (const row of rows) {
    const key = [row.sourceGuid, row.respondent?.id ?? '', row.question?.id ?? '', ...row.cases.map((c) => c.codeGuid)].join('\u0000')
    let attributes = resolved.get(key)
    if (!attributes) {
      const values = new Map<string, Map<string, string>>()
      const take = (list: Values | undefined): void => {
        for (const [category, value] of list ?? []) {
          let own = values.get(category)
          if (!own) values.set(category, (own = new Map()))
          own.set(valueKey(value), value)
        }
      }
      take(documents.get(row.sourceGuid))
      if (row.respondent) take(respondents.get(row.sourceGuid)?.get(row.respondent.id))
      if (row.question) take(questions.get(row.sourceGuid)?.get(row.question.id))
      for (const c of row.cases) take(cases.get(c.codeGuid))
      attributes = Object.fromEntries([...values].map(([category, own]) => [category, [...own.values()].join('; ')]))
      resolved.set(key, attributes)
    }
    row.attributes = attributes
  }
}
