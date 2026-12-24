/**
 * The rules of the attribute grid, apart from how it is drawn: who has a row,
 * what each cell says, and what typing into one means.
 *
 * A cell shows the subject's own value only; nothing is inherited from the
 * document or the case it belongs to. A value that doesn't fit the attribute
 * (a date that doesn't exist, a word where a number goes) never goes in.
 */
import type { Code, DocumentFolder, QDASet, SurveyFormatData, TagCategory, TagCategoryType, TextSource } from '../../models/types'
import type { AbsentState, AttributeMeta, CaseInfo, CaseRole, SubjectRef } from '../state/model'
import type { CellValue } from '../tables/columns'
import { asBoolean, normalizeNumber, parseDate, sameValue, type Locale } from '../tabular-import/values'
import { parseTagDate } from '../units'
import { subjectKey, tagValue, valueKey } from './subjects'

export type GridKind = 'document' | 'respondent' | 'case'

export interface GridSubject {
  key: string
  ref: SubjectRef
  /** Stays the same whatever the subject is called: the document's or case's
   *  guid, the record's id. */
  id: string
  name: string
  type: string
  folder: string
  /** The record's identifier in the file it came from. */
  identifier: string
  /** Other labels a case is known by. */
  aliases?: string[]
}

export function documentSubjects(
  sources: readonly TextSource[],
  folders: readonly DocumentFolder[],
  sourceFolder: Readonly<Record<string, string>>,
  typeLabel: (source: TextSource) => string
): GridSubject[] {
  const byGuid = new Map(folders.map((f) => [f.guid, f]))
  const paths = new Map<string, string>()
  const path = (guid: string): string => {
    let found = paths.get(guid)
    if (found === undefined) {
      paths.set(guid, '') // a folder inside itself ends here
      const folder = byGuid.get(guid)
      const above = folder?.parentGuid ? path(folder.parentGuid) : ''
      found = folder ? (above ? `${above} / ${folder.name}` : folder.name) : ''
      paths.set(guid, found)
    }
    return found
  }
  // A spreadsheet's rows have a table of their own.
  return sources.filter((s) => s.sourceType !== 'survey').map((s) => {
    const ref: SubjectRef = { kind: 'document', sourceGuid: s.guid }
    return { key: subjectKey(ref), ref, id: s.guid, name: s.name, type: typeLabel(s), folder: path(sourceFolder[s.guid] ?? ''), identifier: '' }
  })
}

export function respondentSubjects(source: TextSource | undefined, typeLabel: string): GridSubject[] {
  const respondents = (source?.formatData as SurveyFormatData | undefined)?.survey?.respondents ?? []
  return respondents.map((r) => {
    const ref: SubjectRef = { kind: 'respondent', sourceGuid: source!.guid, id: r.id }
    return { key: subjectKey(ref), ref, id: r.id, name: r.displayName, type: typeLabel, folder: '', identifier: r.rawRespondentId ?? '' }
  })
}

export function caseSubjects(
  cases: readonly Code[],
  info: Readonly<Record<string, CaseInfo>>,
  roleLabel: (role: CaseRole) => string
): GridSubject[] {
  return cases.map((c) => {
    const ref: SubjectRef = { kind: 'case', codeGuid: c.guid }
    return {
      key: subjectKey(ref), ref, id: c.guid, name: c.name,
      type: roleLabel(info[c.guid]?.role ?? 'participant'), folder: '', identifier: '',
      aliases: info[c.guid]?.aliases ?? []
    }
  })
}

// ── The values there are ─────────────────────────────────────────────

export interface AttributeValues {
  /** Subject key → its values. */
  values: ReadonlyMap<string, string[]>
  /** Each value the attribute has, once: its key → as it is written. */
  known: ReadonlyMap<string, string>
}

const NONE: AttributeValues = { values: new Map(), known: new Map() }

function gather(tags: readonly QDASet[]): AttributeValues {
  const values = new Map<string, string[]>()
  const known = new Map<string, string>()
  for (const tag of tags) {
    const value = tagValue(tag)
    if (!known.has(valueKey(value))) known.set(valueKey(value), value)
    const give = (key: string): void => {
      const own = values.get(key)
      if (own) own.push(value)
      else values.set(key, [value])
    }
    for (const sourceGuid of tag.memberSourceGuids) give(subjectKey({ kind: 'document', sourceGuid }))
    for (const m of tag.memberSurveyRespondents ?? []) give(subjectKey({ kind: 'respondent', sourceGuid: m.sourceGuid, id: m.id }))
    for (const codeGuid of tag.memberCodeGuids ?? []) give(subjectKey({ kind: 'case', codeGuid }))
  }
  return { values, known }
}

/**
 * Characteristics → who has which value, by attribute. An attribute whose
 * characteristics are the same as last time isn't gathered again, so changing
 * one cell costs one attribute, not all of them.
 */
export function createValueIndex(): (tags: readonly QDASet[]) => Map<string, AttributeValues> {
  const cache = new Map<string, { tags: QDASet[]; found: AttributeValues }>()
  return (tags) => {
    const byCategory = new Map<string, QDASet[]>()
    for (const tag of tags) {
      if (!tag.categoryGuid) continue
      const list = byCategory.get(tag.categoryGuid)
      if (list) list.push(tag)
      else byCategory.set(tag.categoryGuid, [tag])
    }
    const out = new Map<string, AttributeValues>()
    for (const [guid, list] of byCategory) {
      const before = cache.get(guid)
      const same = before && before.tags.length === list.length && before.tags.every((t, i) => t === list[i])
      const found = same ? before.found : gather(list)
      if (!same) cache.set(guid, { tags: list, found })
      out.set(guid, found)
    }
    return out
  }
}

// ── Attributes as columns ────────────────────────────────────────────

export interface GridAttribute extends AttributeValues {
  guid: string
  name: string
  type: TagCategoryType
  /** Whether a subject may have several values, written "a; b". */
  many: boolean
  /** The values of a closed list, in its order. */
  options: string[]
  /** Set for a list of yes and no: the two values as stored. */
  boolean?: { yes: string; no: string }
  /** Subjects the attribute was said to be unknown or not to apply to. */
  absent: Readonly<Record<string, AbsentState>>
}

export function gridAttributes(
  categories: readonly TagCategory[],
  meta: Readonly<Record<string, AttributeMeta>>,
  index: ReadonlyMap<string, AttributeValues>,
  kind: GridKind
): GridAttribute[] {
  return categories.flatMap((c): GridAttribute[] => {
    const about = meta[c.guid]
    if (about?.appliesTo?.length && !about.appliesTo.includes(kind)) return []
    const options = c.type === 'list' ? c.listOptions ?? [] : []
    const yes = about?.display === 'boolean' && options.length >= 2 ? about.trueOption ?? options[0] : undefined
    const no = yes === undefined ? undefined : options.find((o) => valueKey(o) !== valueKey(yes))
    return [{
      ...(index.get(c.guid) ?? NONE),
      guid: c.guid, name: c.name, type: c.type,
      many: about?.cardinality !== 'one' && no === undefined,
      options,
      ...(yes !== undefined && no !== undefined ? { boolean: { yes, no } } : {}),
      absent: about?.absent ?? {}
    }]
  })
}

/** The words the grid writes in the interface's language. */
export interface GridLabels {
  yes: string
  no: string
  missing: string
  notApplicable: string
}

/** How numbers and dates are written on screen: the interface's language in
 *  the computer's region (i18n's formatLocale). What is typed or pasted is
 *  read the same way, so a copied cell pasted back says what it said. */
export function shownLocale(formatting: string): Locale {
  const parts = new Intl.DateTimeFormat(formatting).formatToParts(new Date(2026, 2, 9))
  const at = (type: string): number => parts.findIndex((p) => p.type === type)
  return {
    decimal: new Intl.NumberFormat(formatting).format(1.5).includes(',') ? ',' : '.',
    dateOrder: at('day') < at('month') ? 'dmy' : 'mdy'
  }
}

/** How the two absent states are read back, whatever language a sheet was
 *  exported in. */
const ABSENT_WORDS = new Map<string, AbsentState>([
  ...['missing', 'não informado', 'não consta', 'no informado', 'no consta', 'not stated', 'not informed'].map((w) => [valueKey(w), 'missing'] as const),
  ...['notapplicable', 'não se aplica', 'no aplica', 'no se aplica', 'not applicable'].map((w) => [valueKey(w), 'notApplicable'] as const)
])

/** A number that stays the same number when a spreadsheet keeps it. */
const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/

/** Stored values as a cell shows and exports them. */
export function displayValues(attribute: GridAttribute, values: readonly string[], labels: GridLabels): CellValue {
  if (values.length === 0) return null
  const flags = attribute.boolean
  if (flags) {
    return values.map((v) => {
      const is = valueKey(v) === valueKey(flags.yes) ? true : valueKey(v) === valueKey(flags.no) ? false : asBoolean(v)
      return is === undefined ? v : is ? labels.yes : labels.no
    }).join('; ')
  }
  if (attribute.type === 'date') return values.map((v) => parseTagDate(v) ?? v).join('; ')
  if (attribute.type === 'numeric' && values.length === 1 && PLAIN_NUMBER.test(values[0])) return Number(values[0])
  return values.join('; ')
}

export function cellValue(attribute: GridAttribute, key: string, labels: GridLabels): CellValue {
  const values = attribute.values.get(key)
  if (values?.length) return displayValues(attribute, values, labels)
  const state = attribute.absent[key]
  return state ? labels[state] : null
}

// ── What typing into a cell means ────────────────────────────────────

export type InvalidReason = 'date' | 'number' | 'boolean'

export type CellChange =
  | { kind: 'set'; values: string[]; /** Values the closed list doesn't have yet. */ newOptions: string[] }
  | { kind: 'clear' }
  | { kind: 'absent'; state: AbsentState }

export type CellPlan = CellChange | { kind: 'same' } | { kind: 'invalid'; reason: InvalidReason; text: string }

const SAME: CellPlan = { kind: 'same' }

const datesCache = new WeakMap<ReadonlyMap<string, string>, Map<string, string>>()

/** A day the attribute already has keeps the way it is written there, so it
 *  stays one value; a new one is stored as "YYYY-MM-DD", the form every part
 *  of the program reads alike. */
function storedDate(iso: string, known: ReadonlyMap<string, string>): string {
  let byDay = datesCache.get(known)
  if (!byDay) {
    byDay = new Map()
    for (const v of known.values()) {
      const day = parseTagDate(v)
      if (day !== undefined && !byDay.has(day)) byDay.set(day, v)
    }
    datesCache.set(known, byDay)
  }
  return byDay.get(iso) ?? iso
}

function readValue(
  attribute: GridAttribute, current: readonly string[], part: string, locale: Locale
): { value: string } | { reason: InvalidReason } {
  const had = current.find((v) => sameValue(v, part, attribute.type, locale))
  if (had !== undefined) return { value: had }
  const option = attribute.options.find((o) => valueKey(o) === valueKey(part))
  if (attribute.boolean) {
    if (option !== undefined) return { value: option }
    const is = asBoolean(part)
    return is === undefined ? { reason: 'boolean' } : { value: is ? attribute.boolean.yes : attribute.boolean.no }
  }
  if (attribute.type === 'date') {
    const iso = parseDate(part, locale.dateOrder) ?? (/^\d{4}$/.test(part) ? parseTagDate(part) : undefined)
    return iso === undefined ? { reason: 'date' } : { value: storedDate(iso, attribute.known) }
  }
  if (attribute.type === 'numeric') {
    const number = normalizeNumber(part, locale.decimal) ?? normalizeNumber(part, locale.decimal === ',' ? '.' : ',')
    return number === undefined ? { reason: 'number' } : { value: number }
  }
  return { value: option ?? attribute.known.get(valueKey(part)) ?? part }
}

/** What the subject's cell becomes if `written` is put in it. */
export function planCell(attribute: GridAttribute, key: string, written: string, locale: Locale, labels: GridLabels): CellPlan {
  const current = attribute.values.get(key) ?? []
  const state = current.length ? undefined : attribute.absent[key]
  const text = written.trim()
  if (!text) return current.length || state ? { kind: 'clear' } : SAME
  const shown = cellValue(attribute, key, labels)
  // A number is compared as a number: "1.125" may be written for another one.
  if (typeof shown === 'string' && valueKey(shown) === valueKey(text)) return SAME

  const listed = (v: string): boolean =>
    attribute.known.has(valueKey(v)) || attribute.options.some((o) => valueKey(o) === valueKey(v))
  const absent = ABSENT_WORDS.get(valueKey(text))
  if (absent && !listed(text)) return state === absent ? SAME : { kind: 'absent', state: absent }

  // A value the attribute already has may itself hold a ";".
  const split = attribute.many && !attribute.known.has(valueKey(text))
  const parts = split ? text.split(';').map((p) => p.trim()).filter(Boolean) : [text]
  if (parts.length === 0) return current.length || state ? { kind: 'clear' } : SAME
  const values: string[] = []
  const newOptions: string[] = []
  const taken = new Set<string>()
  for (const part of parts) {
    const read = readValue(attribute, current, part, locale)
    if ('reason' in read) return { kind: 'invalid', reason: read.reason, text: part }
    if (taken.has(valueKey(read.value))) continue
    taken.add(valueKey(read.value))
    values.push(read.value)
    if (attribute.type === 'list' && !attribute.boolean && !listed(read.value)) newOptions.push(read.value)
  }
  if (values.length === current.length && current.every((v) => taken.has(valueKey(v)))) return SAME
  return { kind: 'set', values, newOptions }
}
