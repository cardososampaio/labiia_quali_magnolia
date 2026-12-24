/**
 * What the attribute grid does to the project. Each of these is one change:
 * one step of Undo and one entry in the history.
 */
import type { QDASet, TagCategory, TagCategoryType } from '../../models/types'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import type { AbsentState, AttributeMeta, SubjectRef } from '../state/model'
import { editLabiia, recordEvent } from '../state/edit'
import { labiiaData } from '../state/store'
import { canEditProject, ensureAttributes } from '../tabular-import/attributes'
import { asBoolean, detectDateOrder, detectDecimal, normalizeNumber, parseDate } from '../tabular-import/values'
import { parseTagDate } from '../units'
import { shownLocale, type CellChange, type GridKind } from './attribute-grid-model'
import type { SheetDiff } from './attribute-sheet'
import { membersOf, setManyValues, subjectKey, tagValue, valueKey } from './subjects'

export interface CellEdit {
  ref: SubjectRef
  categoryGuid: string
  change: CellChange
}

export type EditAction = 'edit' | 'paste' | 'fill' | 'update-from-sheet'

/** The "not informed" and "not applicable" marks: put where asked, and taken
 *  away from any cell that got a value or was emptied. */
function markAbsent(edits: readonly CellEdit[]): void {
  const byCategory = new Map<string, Map<string, AbsentState | undefined>>()
  for (const e of edits) {
    if (!byCategory.has(e.categoryGuid)) byCategory.set(e.categoryGuid, new Map())
    byCategory.get(e.categoryGuid)!.set(subjectKey(e.ref), e.change.kind === 'absent' ? e.change.state : undefined)
  }
  editLabiia((d) => {
    let meta = d.attributeMeta
    for (const [categoryGuid, cells] of byCategory) {
      const about = meta[categoryGuid]
      const absent = { ...about?.absent }
      let changed = false
      for (const [key, state] of cells) {
        if (absent[key] === state) continue
        if (state) absent[key] = state
        else delete absent[key]
        changed = true
      }
      if (!changed) continue
      const next: AttributeMeta = { ...(about ?? { cardinality: 'many' }), absent }
      if (Object.keys(absent).length === 0) delete next.absent
      meta = { ...meta, [categoryGuid]: next }
    }
    return { attributeMeta: meta }
  })
}

/** The values and the absent marks, in one change and without a history
 *  entry: for whoever records its own. */
export function writeValues(edits: readonly CellEdit[]): void {
  setManyValues(edits.map((e) => ({
    ref: e.ref, categoryGuid: e.categoryGuid, values: e.change.kind === 'set' ? e.change.values : []
  })))
  markAbsent(edits)
  useProjectStore.getState().markDirty()
}

/** False when nothing was changed: no edits, or a project open for reading. */
export function applyEdits(edits: readonly CellEdit[], action: EditAction): boolean {
  if (edits.length === 0 || !canEditProject()) return false
  writeValues(edits)
  const attributes = new Set(edits.map((e) => e.categoryGuid))
  const only = attributes.size === 1 ? useTagStore.getState().categories.find((c) => c.guid === edits[0].categoryGuid) : undefined
  recordEvent({
    scope: 'attribute',
    action,
    ...(only ? { target: { guid: only.guid, name: only.name } } : {}),
    counts: { values: edits.length, subjects: new Set(edits.map((e) => subjectKey(e.ref))).size }
  })
  return true
}

/** Applies the differences of a sheet, making the attributes its new columns
 *  ask for. */
export function applySheet(diffs: readonly SheetDiff[]): boolean {
  if (diffs.length === 0 || !canEditProject()) return false
  const names = [...new Set(diffs.flatMap((d) => (d.column.categoryGuid ? [] : [d.column.label])))]
  const made = ensureAttributes(names.map((name) => ({ name, type: 'text' as const, cardinality: 'one' as const })))
  const guidOf = new Map(names.map((name, i) => [name, made[i]]))
  return applyEdits(diffs.map((d) => ({
    ref: d.subject.ref, categoryGuid: d.column.categoryGuid ?? guidOf.get(d.column.label)!, change: d.change
  })), 'update-from-sheet')
}

// ── The attribute itself ─────────────────────────────────────────────

export type DraftType = TagCategoryType | 'yesno'

export interface AttributeDraft {
  name: string
  type: DraftType
  many: boolean
  options: string[]
  yes: string
  no: string
  description: string
  /** None listed, or all of them, means every subject. */
  appliesTo: GridKind[]
}

export type AttributeProblem =
  | { error: 'name' | 'duplicate' | 'yesNo' | 'readOnly' }
  /** Values it already has that the new type or the single value can't keep. */
  | { error: 'values' | 'several'; count: number }

export function draftOf(categoryGuid: string | undefined, yes: string, no: string): AttributeDraft {
  const category = useTagStore.getState().categories.find((c) => c.guid === categoryGuid)
  const about = category ? labiiaData().attributeMeta[category.guid] : undefined
  const options = category?.listOptions ?? []
  const flags = about?.display === 'boolean' && options.length === 2
  const trueOption = flags ? about.trueOption ?? options[0] : yes
  return {
    name: category?.name ?? '',
    type: flags ? 'yesno' : category?.type ?? 'text',
    // A new attribute holds one value; one made elsewhere accepts several.
    many: category ? about?.cardinality !== 'one' && !flags : false,
    options,
    yes: trueOption,
    no: flags ? options.find((o) => valueKey(o) !== valueKey(trueOption)) ?? no : no,
    description: about?.description ?? '',
    appliesTo: (about?.appliesTo?.filter((k) => k !== 'question') as GridKind[] | undefined) ?? []
  }
}

/**
 * How each value the attribute has would be written in its new form, or
 * undefined for one that doesn't fit it. A date, a number or a yes-or-no is
 * stored one way, so that sorting, filtering and the analyses read it alike.
 */
function converter(
  draft: AttributeDraft, before: TagCategory, values: readonly string[], uiLanguage: string
): (value: string) => string | undefined {
  const spoken = shownLocale(uiLanguage)
  if (draft.type === 'yesno') {
    const words = [draft.yes, draft.no]
    const about = labiiaData().attributeMeta[before.guid]
    // The words it had as a yes-or-no are replaced by the new ones.
    const oldYes = about?.display === 'boolean' ? about.trueOption : undefined
    const oldNo = oldYes === undefined ? undefined : before.listOptions?.find((o) => valueKey(o) !== valueKey(oldYes))
    return (value) => {
      const own = words.find((w) => valueKey(w) === valueKey(value))
      if (own !== undefined) return own
      if (oldYes !== undefined && valueKey(value) === valueKey(oldYes)) return draft.yes
      if (oldNo !== undefined && valueKey(value) === valueKey(oldNo)) return draft.no
      const is = asBoolean(value)
      return is === undefined ? undefined : is ? draft.yes : draft.no
    }
  }
  if (draft.type === 'date') {
    if (before.type === 'date') return (value) => (parseTagDate(value) ?? parseDate(value, spoken.dateOrder)) === undefined ? undefined : value
    const found = detectDateOrder(values, spoken.dateOrder).order
    const order = found === 'ymd' ? spoken.dateOrder : found
    return (value) => parseDate(value, order) ?? parseTagDate(value)
  }
  if (draft.type === 'numeric') {
    const decimal = detectDecimal(values, spoken.decimal)
    const other = decimal === ',' ? '.' : ','
    // Already a number attribute: its values are stored as they should be.
    if (before.type === 'numeric') {
      return (value) => (normalizeNumber(value, '.') ?? normalizeNumber(value, ',')) === undefined ? undefined : value
    }
    return (value) => normalizeNumber(value, decimal) ?? normalizeNumber(value, other)
  }
  return (value) => value
}

/** The attribute's values rewritten; two that become the same are one, with
 *  the members of both. */
function rewriteValues(categoryGuid: string, convert: (value: string) => string | undefined): void {
  const { tags, setTags, categories } = useTagStore.getState()
  const name = categories.find((c) => c.guid === categoryGuid)?.name ?? ''
  const kept = new Map<string, QDASet>()
  let changed = false
  const next: (QDASet | string)[] = []
  for (const tag of tags) {
    const value = tag.categoryGuid === categoryGuid ? convert(tagValue(tag)) : undefined
    if (value === undefined) {
      next.push(tag)
      continue
    }
    const key = valueKey(value)
    const same = kept.get(key)
    if (!same) {
      const written = value === tagValue(tag) ? tag : { ...tag, value, name: `${name}:${value}` }
      changed ||= written !== tag
      kept.set(key, written)
      next.push(key)
      continue
    }
    changed = true
    const members = new Map([...membersOf(same), ...membersOf(tag)].map((ref) => [subjectKey(ref), ref]))
    const all = [...members.values()]
    const entities = (kind: 'respondent' | 'question') =>
      all.flatMap((m) => (m.kind === kind ? [{ sourceGuid: m.sourceGuid, id: m.id }] : []))
    kept.set(key, {
      ...same,
      memberSourceGuids: all.flatMap((m) => (m.kind === 'document' ? [m.sourceGuid] : [])),
      memberCodeGuids: all.flatMap((m) => (m.kind === 'case' ? [m.codeGuid] : [])),
      memberSurveyRespondents: entities('respondent'),
      memberSurveyQuestions: entities('question')
    })
  }
  if (changed) setTags(next.map((t) => (typeof t === 'string' ? kept.get(t)! : t)))
}

/** Creates the attribute, or changes the one with this guid. Returns its guid,
 *  or why it couldn't be saved. */
export function saveAttribute(
  categoryGuid: string | undefined, draft: AttributeDraft, uiLanguage: string
): { guid: string } | AttributeProblem {
  if (!canEditProject()) return { error: 'readOnly' }
  const store = useTagStore.getState()
  const name = draft.name.trim()
  if (!name) return { error: 'name' }
  if (store.categories.some((c) => c.guid !== categoryGuid && valueKey(c.name) === valueKey(name))) return { error: 'duplicate' }
  const yes = draft.yes.trim()
  const no = draft.no.trim()
  if (draft.type === 'yesno' && (!yes || !no || valueKey(yes) === valueKey(no))) return { error: 'yesNo' }
  const many = draft.many && draft.type !== 'yesno'

  const before = store.categories.find((c) => c.guid === categoryGuid)
  const tags: QDASet[] = before ? store.tags.filter((t) => t.categoryGuid === before.guid) : []
  // Characteristics nobody has don't stand in the way of a change.
  const used = tags.filter((t) => membersOf(t).length > 0)
  const convert = before ? converter({ ...draft, yes, no }, before, used.map(tagValue), uiLanguage) : undefined
  if (convert) {
    const wrong = used.filter((t) => convert(tagValue(t)) === undefined).length
    if (wrong) return { error: 'values', count: wrong }
    if (!many) {
      const seen = new Set<string>()
      const twice = new Set<string>()
      for (const tag of used) {
        for (const ref of membersOf(tag)) {
          const key = subjectKey(ref)
          if (seen.has(key)) twice.add(key)
          seen.add(key)
        }
      }
      if (twice.size) return { error: 'several', count: twice.size }
    }
  }

  const type: TagCategoryType = draft.type === 'yesno' ? 'list' : draft.type
  let options: string[] | undefined
  if (draft.type === 'yesno') options = [yes, no]
  else if (type === 'list') {
    const listed = new Map<string, string>()
    // Values in use stay in the list they are turned into.
    for (const v of [...draft.options, ...used.map((t) => convert?.(tagValue(t)) ?? tagValue(t))]) {
      const key = valueKey(v)
      if (key && !listed.has(key)) listed.set(key, v.trim())
    }
    options = [...listed.values()]
  }

  let guid = before?.guid
  if (!guid) guid = store.createCategory(name, type, options)
  else {
    if (before!.name !== name) store.renameCategory(guid, name)
    if (before!.type !== type || options) {
      useTagStore.setState((s) => ({
        categories: s.categories.map((c) => (c.guid === guid ? { guid: c.guid, name: c.name, type, ...(options ? { listOptions: options } : {}) } : c))
      }))
    }
  }

  if (convert) rewriteValues(guid, convert)

  const description = draft.description.trim()
  const appliesTo = draft.appliesTo.length < 3 ? draft.appliesTo : []
  editLabiia((d) => {
    const next: AttributeMeta = { ...d.attributeMeta[guid!], cardinality: many ? 'many' : 'one' }
    if (description) next.description = description
    else delete next.description
    if (appliesTo.length) next.appliesTo = appliesTo
    else delete next.appliesTo
    if (draft.type === 'yesno') Object.assign(next, { display: 'boolean', trueOption: yes })
    else {
      delete next.display
      delete next.trueOption
    }
    return { attributeMeta: { ...d.attributeMeta, [guid!]: next } }
  })
  useProjectStore.getState().markDirty()
  recordEvent({ scope: 'attribute', action: before ? 'properties' : 'create', target: { guid, name } })
  return { guid }
}
