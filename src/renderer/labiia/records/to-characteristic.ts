/**
 * Copying one field of records to whom they are about, as a characteristic
 * (a participant's age taken from their profile record). Nothing is chosen for
 * the person: a subject whose records disagree is left as it is, and counted,
 * and so is one that would have a value replaced.
 */
import type { TagCategoryType } from '../../models/types'
import type { CellEdit } from '../attributes/attribute-grid-actions'
import type { GridAttribute } from '../attributes/attribute-grid-model'
import { subjectKey, valueKey } from '../attributes/subjects'
import type { AbsentState, ExtractionRecord, FieldDef, FieldType, SubjectRef } from '../state/model'
import { parseTagDate } from '../units'

/** The attribute type a new attribute made from a field has. */
export function attributeTypeFor(type: FieldType): TagCategoryType {
  return type === 'date' ? 'date' : type === 'numeric' ? 'numeric' : type === 'list' ? 'list' : 'text'
}

/** Whether a field's values can go into an existing attribute. A yes-or-no
 *  attribute keeps its two words, so it takes none. */
export function takes(attribute: { type: TagCategoryType; boolean?: unknown }, field: FieldType): boolean {
  if (attribute.boolean) return false
  if (attribute.type === 'text') return true
  if (attribute.type === 'list') return field === 'list' || field === 'text'
  return attribute.type === (field === 'numeric' ? 'numeric' : field === 'date' ? 'date' : null)
}

export interface CharacteristicPlan {
  edits: CellEdit[]
  /** Records about nobody, or about a kind of subject the attribute isn't for. */
  noSubject: number
  /** Records that say nothing in the field. */
  empty: number
  /** Subjects whose records say different things. */
  conflicting: number
  /** Subjects that had another value, which would be replaced. */
  replaced: number
  /** Subjects that already say the same. */
  unchanged: number
}

type Target = Pick<GridAttribute, 'guid' | 'values' | 'known' | 'many' | 'absent'> & { appliesTo?: SubjectRef['kind'][] }

export function planToCharacteristic(records: readonly ExtractionRecord[], field: FieldDef, attribute: Target): CharacteristicPlan {
  const plan: CharacteristicPlan = { edits: [], noSubject: 0, empty: 0, conflicting: 0, replaced: 0, unchanged: 0 }
  // A day the attribute already writes some way stays written that way.
  const days = new Map<string, string>()
  if (field.type === 'date') {
    for (const v of attribute.known.values()) {
      const day = parseTagDate(v)
      if (day !== undefined && !days.has(day)) days.set(day, v)
    }
  }
  const stored = (v: string): string => (field.type === 'date' ? days.get(v) : undefined) ?? attribute.known.get(valueKey(v)) ?? v

  const subjects = new Map<string, { ref: SubjectRef; said: string[][]; absent: AbsentState[] }>()
  for (const record of records) {
    const ref = record.about
    if (!ref || ref.kind === 'question' || (attribute.appliesTo?.length && !attribute.appliesTo.includes(ref.kind))) {
      plan.noSubject++
      continue
    }
    const value = record.values[field.guid]
    if (!value || (value.state === 'filled' && value.values.length === 0)) {
      plan.empty++
      continue
    }
    const key = subjectKey(ref)
    const entry = subjects.get(key) ?? { ref, said: [], absent: [] }
    if (value.state === 'filled') entry.said.push(value.values.map(stored))
    else entry.absent.push(value.state)
    subjects.set(key, entry)
  }

  const same = (a: readonly string[], b: readonly string[]): boolean => {
    const keys = new Set(a.map(valueKey))
    return keys.size === new Set(b.map(valueKey)).size && b.every((v) => keys.has(valueKey(v)))
  }
  for (const [key, { ref, said, absent }] of subjects) {
    const has = attribute.values.get(key) ?? []
    const edit = (change: CellEdit['change']): void => { plan.edits.push({ ref, categoryGuid: attribute.guid, change }) }
    if (said.length === 0) {
      // "Not stated" never wipes a value somebody gave.
      if (new Set(absent).size > 1) plan.conflicting++
      else if (has.length || attribute.absent[key] === absent[0]) plan.unchanged++
      else edit({ kind: 'absent', state: absent[0] })
      continue
    }
    if (attribute.many) {
      const all = new Map([...has, ...said.flat()].map((v) => [valueKey(v), v]))
      if (all.size === new Set(has.map(valueKey)).size) plan.unchanged++
      else edit({ kind: 'set', values: [...all.values()], newOptions: [] })
      continue
    }
    if (said.some((v) => v.length > 1 || !same(v, said[0]))) {
      plan.conflicting++
      continue
    }
    if (same(has, said[0])) {
      plan.unchanged++
      continue
    }
    if (has.length) plan.replaced++
    edit({ kind: 'set', values: said[0], newOptions: [] })
  }
  return plan
}
