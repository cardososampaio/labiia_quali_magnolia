/**
 * What a field of a record says, as it is written on screen and read back.
 *
 * Numbers are stored with a decimal point and dates as "YYYY-MM-DD" (or
 * "YYYY-MM", "YYYY"); the screen writes both as the interface's language and
 * the computer's region do. "Not stated" and "does not apply" are answers of
 * their own, different from a field nobody filled in.
 *
 * `language` is the interface's language (i18n.language) or a locale.
 */
import { formatLocale, i18n, t } from '../../i18n'
import { valueKey } from '../attributes/subjects'
import { shownLocale } from '../attributes/attribute-grid-model'
import type { FieldDef, FieldValue } from '../state/model'
import { normalizeNumber, parseDate, type Locale } from '../tabular-import/values'
import { parseTagDate } from '../units'

export type AbsentAnswer = 'missing' | 'notApplicable'

/** The name of a state; no state is a field not filled in. */
export function stateName(state: FieldValue['state'] | undefined): string {
  return t(`labiia.records.state.${state ?? 'empty'}`)
}

const localeFor = (language: string): string => (language === i18n.language ? formatLocale() : language)

// Making a formatter costs far more than using one, and a table or a search
// writes thousands of values.
const locales = new Map<string, Locale>()
const dayFormats = new Map<string, Intl.DateTimeFormat>()

/** Decimal mark and order of day and month of the screen. */
export function screenLocale(language: string): Locale {
  const name = localeFor(language)
  let found = locales.get(name)
  if (!found) locales.set(name, (found = shownLocale(name)))
  return found
}

function dayFormat(language: string): Intl.DateTimeFormat {
  const name = localeFor(language)
  let found = dayFormats.get(name)
  if (!found) {
    dayFormats.set(name, (found = new Intl.DateTimeFormat(name, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC', calendar: 'gregory' })))
  }
  return found
}

/** One stored value as the screen writes it. What is no date or number (typed
 *  before the field changed its type) stays as it is. */
export function showOne(field: Pick<FieldDef, 'type'>, value: string, language: string): string {
  if (field.type === 'numeric') {
    return screenLocale(language).decimal === ',' && /^[+-]?\d+\.\d+%?$/.test(value) ? value.replace('.', ',') : value
  }
  if (field.type !== 'date') return value
  const iso = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  if (!iso || !iso[2]) return value
  if (!iso[3]) return `${iso[2]}/${iso[1]}`
  const [y, m, d] = [+iso[1], +iso[2], +iso[3]]
  return dayFormat(language).format(new Date(Date.UTC(y, m - 1, d)))
}

export function showValue(field: Pick<FieldDef, 'type'>, value: FieldValue | undefined, language: string): string {
  if (!value) return ''
  if (value.state !== 'filled') return stateName(value.state)
  return value.values.map((v) => showOne(field, v, language)).join('; ')
}

/** The words that stand for the two answers, in the three languages. */
const ABSENT_WORDS = new Map<string, AbsentAnswer>([
  ...['não consta', 'nao consta', 'no consta', 'not stated'].map((w) => [valueKey(w), 'missing'] as const),
  ...['não se aplica', 'nao se aplica', 'no aplica', 'no se aplica', 'not applicable'].map((w) => [valueKey(w), 'notApplicable'] as const)
])

export type ReadProblem = { problem: string }

/** One value as stored, or why the text can't be one. */
export function readOne(field: Pick<FieldDef, 'type' | 'listOptions'>, text: string, language: string): { value: string } | ReadProblem {
  const locale = screenLocale(language)
  const problem = (key: string): ReadProblem => ({ problem: t(`labiia.records.value.${key}`, { value: text }) })
  if (field.type === 'date') {
    const iso = parseDate(text, locale.dateOrder) ?? (/^\d{4}$/.test(text) ? parseTagDate(text) : undefined)
    return iso ? { value: iso } : problem('badDate')
  }
  if (field.type === 'numeric') {
    const number = normalizeNumber(text, locale.decimal) ?? normalizeNumber(text, locale.decimal === ',' ? '.' : ',')
    return number !== undefined ? { value: number } : problem('badNumber')
  }
  if (field.type === 'list') {
    const option = (field.listOptions ?? []).find((o) => valueKey(o) === valueKey(text))
    return option !== undefined ? { value: option } : problem('notInList')
  }
  return { value: text }
}

/** What typing `text` into a field says: nothing (the field is emptied), one
 *  of the answers, its values ("a; b" for several), or why it can't go in. */
export function readValue(field: FieldDef, text: string, language: string): FieldValue | undefined | ReadProblem {
  const whole = text.trim()
  if (!whole) return undefined
  const listed = field.type === 'list' && (field.listOptions ?? []).some((o) => valueKey(o) === valueKey(whole))
  const absent = listed ? undefined : ABSENT_WORDS.get(valueKey(whole))
  if (absent) return { state: absent }
  // An option may itself hold a ";".
  const parts = field.cardinality === 'many' && !listed ? whole.split(';').map((p) => p.trim()).filter(Boolean) : [whole]
  if (parts.length === 0) return undefined
  const values = new Map<string, string>()
  for (const part of parts) {
    const read = readOne(field, part, language)
    if ('problem' in read) return read
    values.set(valueKey(read.value), read.value)
  }
  return { state: 'filled', values: [...values.values()] }
}

export const isProblem = (read: FieldValue | undefined | ReadProblem): read is ReadProblem => !!read && 'problem' in read
