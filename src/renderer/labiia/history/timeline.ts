/**
 * One timeline out of the two histories of a project: what happened to the
 * codes (code-history-model.ts) and every other operation (ProjectEvent).
 * The two are stored apart, in their own formats, and only read together.
 */
import type { TFunction } from 'i18next'
import { formatDateTime } from '../../i18n'
import type { ColumnDef } from '../tables/columns'
import { type CodeHistory, type CodeRelation, type HistoryAction, type HistoryEntry } from '../code-history-model'
import { entryDetails, formatWhen, originLabel, relationChange, relationLabel } from '../code-history-export'
import type { EventScope, ProjectEvent } from '../state/model'
import { eventDetails, eventTitle } from './describe'

export type TimelineScope = 'code' | EventScope

export interface TimelineItem {
  id: string
  at: string
  /** The local day, "2026-03-09": what the list is grouped and limited by. */
  day: string
  user: string
  scope: TimelineScope
  /** For an entry of the codes' history, the kind of change. */
  action?: HistoryAction
  what: string
  /** How it came about, when it isn't an ordinary edit. */
  origin: string
  originFull: string
  undone: boolean
  /** On what: a code, a document, a case. */
  target: string
  path: string
  codeGuid?: string
  /** What changed and how many, as shown in the list. */
  change: string
  details: string
  before: string
  after: string
  counts: string
  justification: string
  /** Every code at the moment recording began or resumed. */
  codes?: { guid: string; path: string }[]
  /** Everything searched, in lower case. */
  search: string
}

export function dayKey(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const searched = (parts: (string | undefined)[]): string => parts.filter(Boolean).join('\n').toLocaleLowerCase()

function codeItem(e: HistoryEntry, relation: CodeRelation | null): TimelineItem {
  const change = relationChange(e, relation)
  const details = entryDetails(e)
  const ordinary = e.origin === 'edit' || e.origin === 'undo' || e.origin === 'redo'
  const item: Omit<TimelineItem, 'search'> = {
    id: e.id, at: e.at, day: dayKey(e.at), user: e.user, scope: 'code', action: e.action,
    what: relationLabel(e, relation),
    origin: ordinary ? '' : originLabel(e),
    originFull: originLabel(e),
    undone: e.origin === 'undo' || e.origin === 'redo',
    target: e.codeName ?? '',
    path: e.path ?? '',
    codeGuid: e.codeGuid,
    change,
    details,
    before: e.before ?? '',
    after: e.action === 'merged' ? e.targetName ?? '' : e.after ?? '',
    counts: e.codes ? '' : details,
    justification: e.justification ?? '',
    codes: e.codes
  }
  return {
    ...item,
    search: searched([item.what, item.target, item.path, e.before, e.after, e.targetName, e.user, e.justification, ...(e.codes ?? []).map((c) => c.path)])
  }
}

/** Where an operation of the project's history came from, in words. */
function eventOrigin(e: ProjectEvent, t: TFunction): string {
  return e.origin === 'merge' ? t('labiia.codeHistory.origin.projectMerge')
    : e.origin === 'edit' || e.origin === 'undo' || e.origin === 'redo' ? t(`labiia.codeHistory.origin.${e.origin}`)
      : t(`labiia.timeline.origin.${e.origin}`)
}

function eventItem(e: ProjectEvent, t: TFunction): TimelineItem {
  const undone = e.origin === 'undo' || e.origin === 'redo'
  const title = eventTitle(e, t)
  const what = undone ? t(e.origin === 'undo' ? 'labiia.codeHistory.undone' : 'labiia.codeHistory.redone', { action: title }) : title
  // The parts apart, each worded as the description words them.
  const bare = { ...e, target: undefined, counts: undefined, before: undefined, after: undefined }
  const before = e.before ? eventDetails({ ...bare, before: e.before }, t) : ''
  const after = e.after ? eventDetails({ ...bare, after: e.after }, t) : ''
  const counts = eventDetails({ ...bare, counts: e.counts }, t)
  const target = e.target?.name ?? ''
  const item: Omit<TimelineItem, 'search'> = {
    id: e.id, at: e.at, day: dayKey(e.at), user: e.user, scope: e.scope,
    what,
    origin: e.origin === 'edit' || undone ? '' : eventOrigin(e, t),
    originFull: eventOrigin(e, t),
    undone,
    target,
    path: '',
    codeGuid: e.target?.guid,
    change: eventDetails({ ...e, target: undefined }, t),
    details: '',
    before,
    after,
    counts,
    justification: e.justification ?? ''
  }
  return { ...item, search: searched([what, target, before, after, counts, e.user, e.justification]) }
}

// One entry is worded once per language: a new justification makes a new
// entry, and only that one is worded again.
const worded = new WeakMap<object, { language: string; item: TimelineItem }>()
function once(entry: object, language: string, make: () => TimelineItem): TimelineItem {
  const kept = worded.get(entry)
  if (kept?.language === language) return kept.item
  const item = make()
  worded.set(entry, { language, item })
  return item
}

// Thousands of operations say the same few things ("Case created", "1
// passage"), and wording a count is slow: each is worded once per language.
const said = new Map<string, Map<string, string>>()
function remembering(t: TFunction, language: string): TFunction {
  let texts = said.get(language)
  if (!texts) said.set(language, (texts = new Map()))
  return ((key: string, options?: Record<string, unknown>) => {
    const id = options ? `${key} ${JSON.stringify(options)}` : key
    let text = texts.get(id)
    if (text === undefined) {
      if (texts.size > 5000) texts.clear()
      texts.set(id, (text = t(key, options ?? {}) as unknown as string))
    }
    return text
  }) as unknown as TFunction
}

/**
 * Both histories as one list, oldest first. With `relationOf`, only what
 * concerns one code: its entries, each said as that code sees it, and the
 * operations made on it (`codeGuids`).
 */
export function buildTimeline(
  history: CodeHistory,
  events: readonly ProjectEvent[],
  t: TFunction,
  language: string,
  focus?: { relationOf: (e: HistoryEntry) => CodeRelation | null; codeGuids: ReadonlySet<string> }
): TimelineItem[] {
  const out: TimelineItem[] = []
  const word = remembering(t, language)
  for (const e of history.entries) {
    if (!focus) {
      out.push(once(e, language, () => codeItem(e, null)))
      continue
    }
    const relation = focus.relationOf(e)
    if (relation !== null) out.push(codeItem(e, relation))
  }
  for (const e of events) {
    if (focus && !focus.codeGuids.has(e.target?.guid ?? '')) continue
    out.push(once(e, language, () => eventItem(e, word)))
  }
  // Stable: entries of the same instant keep the order they were recorded in.
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

export interface TimelineFilters {
  scope: TimelineScope | ''
  user: string | null
  /** Local days, "2026-03-09"; empty for no limit. */
  from: string
  to: string
  query: string
  action: HistoryAction | ''
}

export const NO_FILTERS: TimelineFilters = { scope: '', user: null, from: '', to: '', query: '', action: '' }

export function filterTimeline(items: readonly TimelineItem[], f: TimelineFilters): TimelineItem[] {
  const q = f.query.trim().toLocaleLowerCase()
  return items.filter((i) =>
    (!f.scope || i.scope === f.scope) &&
    (f.user === null || i.user === f.user) &&
    (!f.from || i.day >= f.from) &&
    (!f.to || i.day <= f.to) &&
    (!f.action || i.action === f.action) &&
    (!q || i.search.includes(q)))
}

export type TimelineRow = { type: 'day'; key: string; day: string; at: string } | { type: 'item'; key: string; item: TimelineItem }

/** The list as it is drawn: a heading before the first entry of each day. */
export function groupByDay(items: readonly TimelineItem[]): TimelineRow[] {
  const rows: TimelineRow[] = []
  let day = ''
  for (const item of items) {
    if (item.day !== day) {
      day = item.day
      rows.push({ type: 'day', key: `day:${day}:${item.id}`, day, at: item.at })
    }
    rows.push({ type: 'item', key: item.id, item })
  }
  return rows
}

export function dayLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : formatDateTime(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function timeLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : formatDateTime(d, { hour: '2-digit', minute: '2-digit' })
}

/** Spreadsheet programs read a cell starting with = + @ as a formula. */
const cell = (v: string): string => (/^[=+@]/.test(v) ? `'${v}` : v.replace(/\r\n?/g, '\n'))

/** The columns of the exported file: the date twice, to be sorted and to be read. */
export function timelineColumns(t: TFunction): ColumnDef<TimelineItem>[] {
  const column = (id: string, header: string, get: (i: TimelineItem) => string, width: number, long = false): ColumnDef<TimelineItem> =>
    ({ id, header: () => t(header), get: (i) => cell(get(i)), kind: 'text', defaultVisible: true, width, long })
  return [
    column('at', 'labiia.timeline.column.iso', (i) => i.at, 190),
    column('date', 'labiia.codeHistory.column.date', (i) => formatWhen(i.at), 130),
    column('user', 'labiia.codeHistory.column.user', (i) => i.user, 120),
    column('what', 'labiia.timeline.column.what', (i) => i.what, 200),
    column('target', 'labiia.timeline.column.target', (i) => i.target, 180),
    column('path', 'labiia.codeHistory.column.path', (i) => (i.path === i.target ? '' : i.path), 200),
    column('before', 'labiia.codeHistory.column.before', (i) => i.before, 160, true),
    column('after', 'labiia.codeHistory.column.after', (i) => i.after, 160, true),
    column('counts', 'labiia.timeline.column.counts', (i) => (i.codes ? i.codes.map((c) => c.path).join(' | ') : i.counts), 160, true),
    column('justification', 'labiia.codeHistory.column.justification', (i) => i.justification, 240, true),
    column('origin', 'labiia.codeHistory.column.origin', (i) => i.originFull, 140)
  ]
}
