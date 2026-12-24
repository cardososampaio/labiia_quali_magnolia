/**
 * Giving attributes to whatever can have them: documents, the rows and
 * questions of a spreadsheet, and cases.
 *
 * An attribute is a category of characteristics, and a value is one
 * characteristic of it (the same ones the Characteristics panel shows);
 * there is no second kind. A subject has a value by being a member of that
 * characteristic, in the list its kind has.
 *
 * Two values that differ only in capitals or in spaces around them are the
 * same value. The project file joins them when it is opened, so telling them
 * apart here would show two that become one the next day.
 */
import type { QDASet, TagCategory } from '../../models/types'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { generateGuid } from '../../utils/guid'
import { labiiaData } from '../state/store'
import type { SubjectRef } from '../state/model'

export type { SubjectRef } from '../state/model'

const SEP = '\u0000'

/** A text that identifies the subject. */
export function subjectKey(ref: SubjectRef): string {
  switch (ref.kind) {
    case 'document': return `document${SEP}${ref.sourceGuid}`
    case 'case': return `case${SEP}${ref.codeGuid}`
    default: return `${ref.kind}${SEP}${ref.sourceGuid}${SEP}${ref.id}`
  }
}

/** The same key for a subject whose code or document goes by another guid
 *  now; null when the subject is gone. */
export function subjectKeyPointedAt(key: string, to: (kind: SubjectRef['kind'], guid: string) => string | null): string | null {
  const [kind, guid, ...rest] = key.split(SEP)
  const next = to(kind as SubjectRef['kind'], guid)
  return next && [kind, next, ...rest].join(SEP)
}

/** Two values with the same key are the same value. */
export function valueKey(value: string): string {
  return value.normalize('NFC').trim().toLocaleLowerCase()
}

/** What a characteristic says of its members: its value, or its name when it has none. */
export function tagValue(tag: Pick<QDASet, 'name' | 'value'>): string {
  return tag.value ?? tag.name
}

/** Everything a characteristic was given to. */
export function membersOf(tag: QDASet): SubjectRef[] {
  return [
    ...tag.memberSourceGuids.map((sourceGuid): SubjectRef => ({ kind: 'document', sourceGuid })),
    ...(tag.memberSurveyRespondents ?? []).map((m): SubjectRef => ({ kind: 'respondent', ...m })),
    ...(tag.memberSurveyQuestions ?? []).map((m): SubjectRef => ({ kind: 'question', ...m })),
    ...(tag.memberCodeGuids ?? []).map((codeGuid): SubjectRef => ({ kind: 'case', codeGuid }))
  ]
}

export function subjectsOf(tagGuid: string): SubjectRef[] {
  const tag = useTagStore.getState().tags.find((t) => t.guid === tagGuid)
  return tag ? membersOf(tag) : []
}

function has(tag: QDASet, ref: SubjectRef): boolean {
  switch (ref.kind) {
    case 'document': return tag.memberSourceGuids.includes(ref.sourceGuid)
    case 'case': return (tag.memberCodeGuids ?? []).includes(ref.codeGuid)
    case 'respondent': return (tag.memberSurveyRespondents ?? []).some((m) => m.sourceGuid === ref.sourceGuid && m.id === ref.id)
    case 'question': return (tag.memberSurveyQuestions ?? []).some((m) => m.sourceGuid === ref.sourceGuid && m.id === ref.id)
  }
}

export function tagsOf(ref: SubjectRef): QDASet[] {
  return useTagStore.getState().tags.filter((t) => has(t, ref))
}

/** The subject's values, by attribute. */
export function valuesOf(ref: SubjectRef): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const tag of tagsOf(ref)) {
    if (tag.categoryGuid) out.set(tag.categoryGuid, [...(out.get(tag.categoryGuid) ?? []), tagValue(tag)])
  }
  return out
}

/** Whether a subject keeps one value of this attribute, a new one replacing the old. */
export function isSingleValued(categoryGuid: string): boolean {
  return labiiaData().attributeMeta[categoryGuid]?.cardinality === 'one'
}

/** A tag with members added and removed, in one pass over its lists. */
function withMembers(tag: QDASet, add: Map<string, SubjectRef>, remove: (key: string) => boolean): QDASet {
  const members = membersOf(tag)
  const kept = members.filter((m) => !remove(subjectKey(m)))
  const already = new Set(kept.map(subjectKey))
  const added = [...add].filter(([key]) => !already.has(key)).map(([, ref]) => ref)
  if (added.length === 0 && kept.length === members.length) return tag
  const all = [...kept, ...added]
  const entities = (kind: 'respondent' | 'question') =>
    all.flatMap((m) => (m.kind === kind ? [{ sourceGuid: m.sourceGuid, id: m.id }] : []))
  const respondents = entities('respondent')
  const questions = entities('question')
  return {
    ...tag,
    memberSourceGuids: all.flatMap((m) => (m.kind === 'document' ? [m.sourceGuid] : [])),
    memberCodeGuids: all.flatMap((m) => (m.kind === 'case' ? [m.codeGuid] : [])),
    ...(respondents.length || tag.memberSurveyRespondents ? { memberSurveyRespondents: respondents } : {}),
    ...(questions.length || tag.memberSurveyQuestions ? { memberSurveyQuestions: questions } : {})
  }
}

export interface Assignment {
  ref: SubjectRef
  categoryGuid: string
  value: string
}

/** Gives the values and, for the subjects in `replaced`, takes away the other
 *  values of those attributes: one pass over the tags, one change. */
function change(assignments: Iterable<Assignment>, replaced: ReadonlyMap<string, ReadonlySet<string>>): void {
  const store = useTagStore.getState()
  const categories = new Map(store.categories.map((c) => [c.guid, c]))

  // The characteristics there are, by attribute and value; new ones join them.
  const tagByValue = new Map<string, Map<string, QDASet>>()
  for (const tag of store.tags) {
    if (!tag.categoryGuid) continue
    if (!tagByValue.has(tag.categoryGuid)) tagByValue.set(tag.categoryGuid, new Map())
    const values = tagByValue.get(tag.categoryGuid)!
    const key = valueKey(tagValue(tag))
    if (!values.has(key)) values.set(key, tag)
  }

  const add = new Map<string, Map<string, SubjectRef>>()
  const give = (tagGuid: string, key: string, ref: SubjectRef): void => {
    if (!add.has(tagGuid)) add.set(tagGuid, new Map())
    add.get(tagGuid)!.set(key, ref)
  }
  /** Attributes of one value: the one each subject ends up with. */
  const only = new Map<string, Map<string, { tag: string; ref: SubjectRef }>>()
  const created: QDASet[] = []
  const newOptions = new Map<string, string[]>()
  const single = new Map<string, boolean>()

  for (const { ref, categoryGuid, value } of assignments) {
    const category = categories.get(categoryGuid)
    const text = value.trim()
    if (!category || !text) continue
    if (!tagByValue.has(categoryGuid)) tagByValue.set(categoryGuid, new Map())
    const values = tagByValue.get(categoryGuid)!
    let tag = values.get(valueKey(text))
    if (!tag) {
      tag = { guid: generateGuid(), name: `${category.name}:${text}`, categoryGuid, value: text, memberSourceGuids: [], memberCodeGuids: [] }
      values.set(valueKey(text), tag)
      created.push(tag)
      if (category.type === 'list' && !(category.listOptions ?? []).some((o) => valueKey(o) === valueKey(text))) {
        if (!newOptions.has(categoryGuid)) newOptions.set(categoryGuid, [])
        newOptions.get(categoryGuid)!.push(text)
      }
    }
    const key = subjectKey(ref)
    if (!single.has(categoryGuid)) single.set(categoryGuid, isSingleValued(categoryGuid))
    if (single.get(categoryGuid)) {
      if (!only.has(categoryGuid)) only.set(categoryGuid, new Map())
      only.get(categoryGuid)!.set(key, { tag: tag.guid, ref })
    } else give(tag.guid, key, ref)
  }
  for (const subjects of only.values()) {
    for (const [key, { tag, ref }] of subjects) give(tag, key, ref)
  }

  const NO_REFS = new Map<string, SubjectRef>()
  let changed = created.length > 0
  const tags = [...store.tags, ...created].map((tag) => {
    const winners = tag.categoryGuid ? only.get(tag.categoryGuid) : undefined
    const cleared = tag.categoryGuid ? replaced.get(tag.categoryGuid) : undefined
    const added = add.get(tag.guid)
    if (!added && !winners && !cleared) return tag
    const next = withMembers(tag, added ?? NO_REFS, (key) => {
      const winner = winners?.get(key)
      return winner ? winner.tag !== tag.guid : !!cleared?.has(key) && !added?.has(key)
    })
    if (next !== tag) changed = true
    return next
  })
  if (!changed) return
  store.setTags(tags)
  if (newOptions.size > 0) {
    store.setCategories(store.categories.map((c): TagCategory =>
      newOptions.has(c.guid) ? { ...c, listOptions: [...(c.listOptions ?? []), ...newOptions.get(c.guid)!] } : c))
  }
  useProjectStore.getState().markDirty()
}

/**
 * Gives many values at once, as an import or a whole column of the grid
 * does: thousands of rows take one pass and one change to the project.
 * Values that don't exist yet are made, as options too for a list. An empty
 * value and an attribute the project doesn't have are skipped.
 */
export function assignMany(assignments: Iterable<Assignment>): void {
  change(assignments, new Map())
}

/** Sets exactly these values of an attribute on each subject; none takes
 *  them all away. All in one change. */
export function setManyValues(entries: readonly { ref: SubjectRef; categoryGuid: string; values: readonly string[] }[]): void {
  const replaced = new Map<string, Set<string>>()
  for (const { ref, categoryGuid } of entries) {
    if (!replaced.has(categoryGuid)) replaced.set(categoryGuid, new Set())
    replaced.get(categoryGuid)!.add(subjectKey(ref))
  }
  change(entries.flatMap(({ ref, categoryGuid, values }) => values.map((value) => ({ ref, categoryGuid, value }))), replaced)
}

export function setValue(ref: SubjectRef, categoryGuid: string, value: string): void {
  assignMany([{ ref, categoryGuid, value }])
}

/** Takes one value of an attribute off a subject, or all of them. The
 *  characteristic itself stays, for the others that have it. */
export function clearValue(ref: SubjectRef, categoryGuid: string, value?: string): void {
  const store = useTagStore.getState()
  const key = new Set([subjectKey(ref)])
  let changed = false
  const tags = store.tags.map((tag) => {
    if (tag.categoryGuid !== categoryGuid || (value !== undefined && valueKey(tagValue(tag)) !== valueKey(value))) return tag
    const next = withMembers(tag, new Map(), (k) => key.has(k))
    if (next !== tag) changed = true
    return next
  })
  if (!changed) return
  store.setTags(tags)
  useProjectStore.getState().markDirty()
}
