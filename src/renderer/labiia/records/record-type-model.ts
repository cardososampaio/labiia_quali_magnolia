/**
 * The rules of the record type editor: what keeps a type from being saved,
 * and what a change to its fields means for the records already filled in.
 * A field that changes type loses nothing: what no longer fits is counted and
 * said, and stays until somebody corrects it.
 */
import { valueKey } from '../attributes/subjects'
import type { ExtractionRecord, FieldDef } from '../state/model'
import { parseTagDate } from '../units'

export type DraftProblem = 'name' | 'fieldName' | 'sameField' | 'options'

/** Why the type can't be saved as it is. */
export function draftProblems(name: string, fields: readonly FieldDef[]): DraftProblem[] {
  const found = new Set<DraftProblem>()
  if (!name.trim()) found.add('name')
  const names = new Set<string>()
  for (const f of fields) {
    const key = valueKey(f.name)
    if (!key) found.add('fieldName')
    else if (names.has(key)) found.add('sameField')
    names.add(key)
    if (f.type === 'list' && !(f.listOptions ?? []).some((o) => o.trim())) found.add('options')
  }
  return [...found]
}

/** How many records of the type say something in this field. */
export function recordsUsing(records: readonly ExtractionRecord[], typeGuid: string, fieldGuid: string): number {
  return records.reduce((n, r) => n + (r.typeGuid === typeGuid && r.values[fieldGuid] ? 1 : 0), 0)
}

function fits(field: FieldDef, options: ReadonlySet<string>, value: string): boolean {
  if (field.type === 'date') return parseTagDate(value) === value
  if (field.type === 'numeric') return /^[+-]?\d+(\.\d+)?%?$/.test(value)
  if (field.type === 'list') return options.has(valueKey(value))
  return true
}

/** How many records have a value the field, as now defined, couldn't take. */
export function recordsNotFitting(records: readonly ExtractionRecord[], typeGuid: string, field: FieldDef): number {
  const options = new Set((field.listOptions ?? []).map(valueKey))
  return records.reduce((n, r) => {
    const value = r.typeGuid === typeGuid ? r.values[field.guid] : undefined
    if (value?.state !== 'filled') return n
    const wrong = (field.cardinality === 'one' && value.values.length > 1) || value.values.some((v) => !fits(field, options, v))
    return n + (wrong ? 1 : 0)
  }, 0)
}

/** The other type's fields, added after these; one with a name already here
 *  stays as it is here. */
export function copiedFields(fields: readonly FieldDef[], from: readonly FieldDef[], newGuid: () => string): FieldDef[] {
  const taken = new Set(fields.map((f) => valueKey(f.name)))
  return [
    ...fields,
    ...from.filter((f) => !taken.has(valueKey(f.name))).map((f) => ({ ...f, guid: newGuid(), ...(f.listOptions ? { listOptions: [...f.listOptions] } : {}) }))
  ]
}

export function movedField<T>(fields: readonly T[], from: number, to: number): T[] {
  const next = [...fields]
  if (from < 0 || from >= next.length) return next
  const [one] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, one)
  return next
}
