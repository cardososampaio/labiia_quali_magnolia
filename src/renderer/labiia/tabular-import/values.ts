/**
 * Numbers, dates and yes/no as people write them in spreadsheets, and the one
 * form each is stored in, so sorting, filtering and exporting read them.
 */
import { parseTagDate } from '../units'
import { valueKey } from '../attributes/subjects'

export type Decimal = ',' | '.'
export type DateOrder = 'dmy' | 'mdy' | 'ymd'

export interface Locale {
  decimal: Decimal
  dateOrder: DateOrder
}

/** What a language writes by default: Portuguese and Spanish use a decimal
 *  comma and the day before the month; English the opposite. */
export function localeOf(uiLanguage: string): Locale {
  return uiLanguage.startsWith('en') ? { decimal: '.', dateOrder: 'mdy' } : { decimal: ',', dateOrder: 'dmy' }
}

// ── Numbers ──────────────────────────────────────────────────────────

const NUMBER: Record<Decimal, RegExp> = {
  ',': /^[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?%?$/,
  '.': /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/
}

/** The number with a decimal point and no thousands separators, or undefined
 *  when the text isn't a number written that way. A percent sign stays. */
export function normalizeNumber(raw: string, decimal: Decimal): string | undefined {
  const v = raw.trim().replace(/\s+%$/, '%')
  if (!NUMBER[decimal].test(v)) return undefined
  return decimal === ',' ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '')
}

/** "00123" is a code: read as a number it would lose its zeros. */
export const hasLeadingZero = (raw: string): boolean => /^[+-]?0\d/.test(raw.trim())

/** A number in either writing. Long runs of digits and leading zeros are
 *  codes (a phone, a postcode), not quantities. */
export function looksNumeric(raw: string): boolean {
  const v = raw.trim()
  if (/^\d{11,}$/.test(v) || /^\+\d{8,}$/.test(v) || hasLeadingZero(v)) return false
  return normalizeNumber(v, '.') !== undefined || normalizeNumber(v, ',') !== undefined
}

/**
 * Which separator a column uses for decimals. A value that can only be read
 * one way decides; "1,234" alone can be read both ways, so then the language
 * decides. A workbook stores its numbers with a point, whatever the language.
 */
export function detectDecimal(values: Iterable<string>, fallback: Decimal): Decimal {
  let comma = 0
  let point = 0
  for (const raw of values) {
    const v = raw.trim().replace(/%$/, '')
    if (!/[.,]/.test(v)) continue
    const asComma = normalizeNumber(v, ',') !== undefined
    const asPoint = normalizeNumber(v, '.') !== undefined
    if (asComma && !asPoint) comma++
    else if (asPoint && !asComma) point++
  }
  return comma > point ? ',' : point > comma ? '.' : fallback
}

// ── Dates ────────────────────────────────────────────────────────────

const TIME = String.raw`(?:[ T]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]\.?\s*m\.?)?(?:Z|[+-]\d{2}:?\d{2})?)?`
const YMD = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${TIME}$`, 'i')
const XXY = new RegExp(String.raw`^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})${TIME}$`, 'i')
const PARTIAL = /^(\d{1,2}[/.-]\d{4}|\d{4}-\d{1,2})$/

/** Two digits as spreadsheets read them: 00 to 29 are this century. */
const fullYear = (y: string): string => (y.length === 4 ? y : `${+y < 30 ? 20 : 19}${y}`)

/** The date as "YYYY-MM-DD" (or "YYYY-MM"), without the time of day. */
export function parseDate(raw: string, order: DateOrder): string | undefined {
  const v = raw.trim()
  let m = YMD.exec(v)
  if (m) return parseTagDate(`${m[1]}-${m[2]}-${m[3]}`)
  m = XXY.exec(v)
  if (m) {
    const [day, month] = order === 'mdy' ? [m[3], m[1]] : [m[1], m[3]]
    return parseTagDate(`${fullYear(m[4])}-${month}-${day}`)
  }
  return PARTIAL.test(v) ? parseTagDate(v) : undefined
}

export function looksLikeDate(raw: string): boolean {
  return parseDate(raw, 'dmy') !== undefined || parseDate(raw, 'mdy') !== undefined
}

/** The order of day and month the values show. `ambiguous` when every one of
 *  them reads both ways (no day above 12). */
export function detectDateOrder(values: Iterable<string>, fallback: DateOrder): { order: DateOrder; ambiguous: boolean } {
  let dmy = 0
  let mdy = 0
  let either = 0
  for (const raw of values) {
    const m = XXY.exec(raw.trim())
    if (!m) continue
    const a = +m[1]
    const b = +m[3]
    if (a > 12) dmy++
    else if (b > 12) mdy++
    else if (a !== b) either++
  }
  if (dmy > mdy) return { order: 'dmy', ambiguous: false }
  if (mdy > dmy) return { order: 'mdy', ambiguous: false }
  return either > 0 ? { order: fallback, ambiguous: true } : { order: 'ymd', ambiguous: false }
}

// ── Yes and no ───────────────────────────────────────────────────────

const YES = new Set(['sim', 's', 'si', 'yes', 'y', 'true', 'verdadeiro', 'verdadero', '1'])
const NO = new Set(['nao', 'n', 'no', 'false', 'falso', '0'])

/** true or false when the text says yes or no in one of the three languages. */
export function asBoolean(raw: string): boolean | undefined {
  const v = raw.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return YES.has(v) ? true : NO.has(v) ? false : undefined
}

/** For a column of yes and no: how each is written most often, so "S", "Sim"
 *  and "sim" become one value. Undefined when the column is something else. */
export function booleanSpellings(values: Iterable<string>): { yes?: string; no?: string } | undefined {
  const counts = [new Map<string, number>(), new Map<string, number>()]
  let onlyDigits = true
  let any = false
  for (const raw of values) {
    const v = raw.trim()
    if (!v) continue
    const b = asBoolean(v)
    if (b === undefined) return undefined
    any = true
    if (v !== '0' && v !== '1') onlyDigits = false
    const map = counts[b ? 0 : 1]
    map.set(v, (map.get(v) ?? 0) + 1)
  }
  // A column of only ones is a count, not an answer.
  if (!any || (onlyDigits && (counts[0].size === 0 || counts[1].size === 0))) return undefined
  const most = (map: Map<string, number>): string | undefined =>
    [...map].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]?.[0]
  return { yes: most(counts[0]), no: most(counts[1]) }
}

/** Whether what a sheet says is what is already stored, for an attribute of
 *  this type: the same date or number written another way is no change. */
export function sameValue(stored: string, written: string, type: 'text' | 'date' | 'numeric' | 'list', locale: Locale): boolean {
  if (valueKey(stored) === valueKey(written)) return true
  if (type === 'date') {
    const x = parseTagDate(stored) ?? parseDate(stored, locale.dateOrder)
    return x !== undefined && x === (parseDate(written, locale.dateOrder) ?? parseTagDate(written))
  }
  if (type === 'numeric') {
    // Stored values have a decimal point; the sheet's have its own separator.
    const read = (v: string, first: Decimal, then: Decimal): number =>
      Number((normalizeNumber(v, first) ?? normalizeNumber(v, then) ?? 'x').replace(/%$/, ''))
    const x = read(stored, '.', locale.decimal)
    return Number.isFinite(x) && x === read(written, locale.decimal, locale.decimal === ',' ? '.' : ',')
  }
  return false
}
