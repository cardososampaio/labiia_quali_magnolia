/**
 * The columns of a table of passages, and of its concordance (the term with
 * what comes before and after it). They are made from the rows themselves, so
 * the window that has only the rows (Query Results, popped out) makes the
 * same ones.
 */
import { t } from '../../i18n'
import { wordTokens } from '../../utils/words'
import { parseTagDate } from '../units'
import type { TagCategory } from '../../models/types'
import type { ColumnDef, ColumnKind, CellValue } from './columns'
import type { SegmentRow } from './segment-rows'

/** An attribute as a column: what travels to the window that lacks the project. */
export interface AttributeColumn {
  guid: string
  name: string
  kind: ColumnKind
}

export interface QueryTableData {
  rows: SegmentRow[]
  attributes: AttributeColumn[]
}

/** The attributes some row has a value of, in the project's order. */
export function attributeColumns(rows: SegmentRow[], categories: TagCategory[]): AttributeColumn[] {
  const used = new Set<string>()
  for (const row of rows) for (const guid in row.attributes) used.add(guid)
  return categories.filter((c) => used.has(c.guid)).map((c) => ({
    guid: c.guid, name: c.name, kind: c.type === 'numeric' ? 'number' : c.type === 'date' ? 'date' : 'text'
  }))
}

function attributeValue(raw: string | undefined, kind: ColumnKind): CellValue {
  if (raw === undefined) return null
  if (kind === 'number') {
    const n = Number(raw.trim().replace(',', '.'))
    return raw.trim() !== '' && Number.isFinite(n) ? n : raw
  }
  if (kind === 'date') return parseTagDate(raw) ?? raw
  return raw
}

/** Hours, minutes and seconds, all of one width, so text order is time order. */
export function clockTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`
}

const names = (list: { name: string }[]): string | null => (list.length ? list.map((x) => x.name).join('; ') : null)

export function segmentColumns(data: QueryTableData): ColumnDef<SegmentRow>[] {
  const has = {
    folder: false, line: false, page: false, time: false, respondent: false, question: false,
    cases: false, moderator: false, coder: false, codedAt: false, memo: false, pattern: false, form: false, codes: false
  }
  for (const r of data.rows) {
    has.folder ||= !!r.folderPath
    has.line ||= r.line !== undefined
    has.page ||= r.page !== undefined
    has.time ||= r.timeStart !== undefined
    has.respondent ||= !!r.respondent
    has.question ||= !!r.question
    has.cases ||= r.cases.length > 0
    has.moderator ||= r.cases.some((c) => c.role === 'moderator')
    has.codes ||= r.codes.length > 0
    has.coder ||= !!r.coder
    has.codedAt ||= !!r.codedAt
    has.memo ||= !!r.memo
    has.pattern ||= !!r.matchedPattern
    has.form ||= !!r.matchedForm
  }

  const out: ColumnDef<SegmentRow>[] = []
  const add = (when: boolean, id: string, header: string, get: ColumnDef<SegmentRow>['get'], more: Partial<ColumnDef<SegmentRow>> = {}): void => {
    if (when) out.push({ id, header: () => t(header), get, kind: 'text', defaultVisible: true, ...more })
  }
  add(true, 'document', 'labiia.tables.col.document', (r) => r.sourceName, { width: 180 })
  add(has.folder, 'folder', 'labiia.tables.col.folder', (r) => r.folderPath || null)
  add(has.line, 'line', 'labiia.tables.col.line', (r) => r.line ?? null, { kind: 'number', width: 70 })
  add(has.page, 'page', 'labiia.tables.col.page', (r) => r.page ?? null, { kind: 'number', width: 70 })
  add(has.time, 'time', 'labiia.tables.col.time', (r) => (r.timeStart === undefined ? null
    : r.timeEnd === undefined ? clockTime(r.timeStart) : `${clockTime(r.timeStart)}–${clockTime(r.timeEnd)}`), { width: 130 })
  add(has.respondent, 'respondent', 'labiia.tables.col.respondent', (r) => r.respondent?.label ?? null)
  add(has.question, 'question', 'labiia.tables.col.question', (r) => r.question?.label ?? null, { width: 200 })
  add(true, 'contextBefore', 'labiia.tables.col.before', (r) => r.contextBefore || null, { defaultVisible: false, long: true, align: 'end', width: 260 })
  add(true, 'text', 'labiia.tables.col.text', (r) => r.text || null, { long: true, width: 380 })
  add(true, 'contextAfter', 'labiia.tables.col.after', (r) => r.contextAfter || null, { defaultVisible: false, long: true, width: 260 })
  add(has.codes, 'codes', 'labiia.tables.col.codes', (r) => names(r.codes), { width: 180 })
  add(has.codes, 'codePaths', 'labiia.tables.col.codePaths', (r) => (r.codes.length ? r.codes.map((c) => c.path).join('; ') : null), { defaultVisible: false, width: 220 })
  add(has.cases, 'cases', 'labiia.tables.col.cases', (r) => names(r.cases))
  // Worth a column of its own when the moderator's speech is among the rows.
  add(has.cases, 'caseRole', 'labiia.tables.col.role', (r) => (r.cases.length
    ? [...new Set(r.cases.map((c) => t(c.role === 'moderator' ? 'labiia.cases.reader.moderator' : 'labiia.cases.reader.participant')))].join('; ')
    : null), { defaultVisible: has.moderator, width: 120 })
  for (const a of data.attributes) {
    out.push({
      id: `attr:${a.guid}`, header: () => a.name, get: (r) => attributeValue(r.attributes[a.guid], a.kind),
      kind: a.kind, defaultVisible: true, width: 120
    })
  }
  add(has.coder, 'coder', 'labiia.tables.col.coder', (r) => r.coder ?? null, { defaultVisible: false })
  add(has.codedAt, 'codedAt', 'labiia.tables.col.codedAt', (r) => r.codedAt ?? null, { kind: 'date', defaultVisible: false })
  add(has.memo, 'memo', 'labiia.tables.col.memo', (r) => r.memo ?? null, { long: true, width: 220 })
  add(has.pattern, 'pattern', 'labiia.tables.col.pattern', (r) => r.matchedPattern ?? null, { defaultVisible: false })
  add(has.form, 'form', 'labiia.tables.col.form', (r) => r.matchedForm ?? null, { defaultVisible: false })
  return out
}

// ── Concordance ───────────────────────────────────────────────────────

/** A concordance is offered when every row is an occurrence of a search. */
export function isConcordance(rows: SegmentRow[]): boolean {
  return rows.length > 0 && rows.every((r) => r.origin === 'match')
}

/** Which word from the term ordering by a side looks at first. */
export type KwicWord = 1 | 2 | 3

const WORD_END = /[\p{L}\p{M}\p{Nd}]$/u
const WORD_START = /^[\p{L}\p{M}\p{Nd}]/u
const oneLine = (text: string): string => text.replace(/\s+/g, ' ')

/** The words beside the term, nearest first. What completes a word the term
 *  is only part of ("escol" in "escolas") is not a word beside it. */
export function sideWords(row: Pick<SegmentRow, 'text' | 'contextBefore' | 'contextAfter'>, side: 'left' | 'right'): string[] {
  if (side === 'right') {
    const rest = WORD_END.test(row.text) ? row.contextAfter.replace(/^[\p{L}\p{M}\p{Nd}'’]+/u, '') : row.contextAfter
    return wordTokens(rest).map((w) => w.word)
  }
  const rest = WORD_START.test(row.text) ? row.contextBefore.replace(/[\p{L}\p{M}\p{Nd}'’]+$/u, '') : row.contextBefore
  return wordTokens(rest).map((w) => w.word).reverse()
}

/** The document, what comes before the term, the term and what comes after,
 *  and who said it when `rows` have cases. Ordering by a side compares its
 *  words from the chosen one outwards. */
export function kwicColumns(word: KwicWord, rows: SegmentRow[] = []): ColumnDef<SegmentRow>[] {
  const from = (side: 'left' | 'right') => (row: SegmentRow): CellValue =>
    sideWords(row, side).slice(word - 1, word + 2).join(' ') || null
  const column = (id: string, header: string, get: ColumnDef<SegmentRow>['get'], more: Partial<ColumnDef<SegmentRow>> = {}): ColumnDef<SegmentRow> =>
    ({ id, header: () => t(header), get, kind: 'text', defaultVisible: true, ...more })
  return [
    column('document', 'labiia.tables.col.document', (r) => r.sourceName, { width: 160 }),
    ...(rows.some((r) => r.cases.length) ? [column('cases', 'labiia.tables.col.cases', (r) => names(r.cases), { width: 110 })] : []),
    column('left', 'labiia.tables.col.left', (r) => oneLine(r.contextBefore), { sortValue: from('left'), align: 'end', long: true, width: 320 }),
    column('match', 'labiia.tables.col.match', (r) => oneLine(r.text), { emphasis: true, width: 150 }),
    column('right', 'labiia.tables.col.right', (r) => oneLine(r.contextAfter), { sortValue: from('right'), long: true, width: 320 })
  ]
}
