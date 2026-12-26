/**
 * The groups of texts a lexical analysis compares: the values of one
 * attribute. A text has the value of what it is (a case, a row, a document)
 * and, without one, that of what it is part of or whose it is.
 *
 * The names go as the person wrote them. The variables the other analyses
 * use drop accents and spaces, so two values could become one.
 */
import type { AnalysisInitData, CodeCondition } from '../../models/types'
import type { LexicalGroups } from '../../models/lexical-api'
import type { CellScope } from '../../utils/narrow-query'
import type { SubjectRef } from '../state/model'
import { tagValue, valueKey } from '../attributes/subjects'
import { casesHeard, scopeOfCases } from '../cases/scope'

/** What one text is. `inDocument`: where a case says it, for a text of one case in one document. */
export type TextSubject = { ref: SubjectRef; inDocument?: string }

/** Reads the ids lexical-units gives its texts; null for a code's text. */
export function subjectOfText(id: string, data: Pick<AnalysisInitData, 'sources'>): TextSubject | null {
  const row = id.indexOf('|row|')
  if (row > 0) return { ref: { kind: 'respondent', sourceGuid: id.slice(0, row), id: id.slice(row + 5) } }
  if (id.startsWith('case:')) {
    const [codeGuid, inDocument] = id.slice(5).split('|in|')
    return { ref: { kind: 'case', codeGuid }, ...(inDocument ? { inDocument } : {}) }
  }
  return data.sources.some((s) => s.guid === id) ? { ref: { kind: 'document', sourceGuid: id } } : null
}

/** The attribute's values on each kind of subject. */
function valuesOfCategory(data: AnalysisInitData, categoryGuid: string) {
  const names = new Map<string, string>()
  const documents = new Map<string, Set<string>>()
  const rows = new Map<string, Set<string>>()
  const cases = new Map<string, Set<string>>()
  const add = (to: Map<string, Set<string>>, key: string, value: string): void => { const own = to.get(key); if (own) own.add(value); else to.set(key, new Set([value])) }
  for (const tag of data.tags) {
    if (tag.categoryGuid !== categoryGuid) continue
    const value = tagValue(tag).trim()
    if (!value) continue
    // Two tags with the same value are one group.
    const key = valueKey(value)
    if (!names.has(key)) names.set(key, value)
    const name = names.get(key)!
    for (const g of data.tagMembers[tag.guid] ?? []) add(documents, g, name)
    for (const m of data.respondentTagMembers?.[tag.guid] ?? []) add(rows, `${m.sourceGuid}\u0000${m.id}`, name)
    for (const g of data.labiia?.codeTagMembers[tag.guid] ?? []) add(cases, g, name)
  }
  const ofDocument = (g: string): Set<string> | undefined => {
    const own = documents.get(g)
    if (own) return own
    const owners = (data.labiia?.cases ?? []).filter((c) => c.wholeSourceGuids.includes(g)).flatMap((c) => [...(cases.get(c.codeGuid) ?? [])])
    return owners.length > 0 ? new Set(owners) : undefined
  }
  return {
    names: [...names.values()],
    of({ ref, inDocument }: TextSubject): string[] {
      const found = ref.kind === 'case' ? cases.get(ref.codeGuid) ?? (inDocument ? documents.get(inDocument) : undefined)
        : ref.kind === 'document' ? ofDocument(ref.sourceGuid)
          : rows.get(`${ref.sourceGuid}\u0000${ref.id}`) ?? ofDocument(ref.sourceGuid)
      return [...(found ?? [])]
    }
  }
}

/** Whose text it is: what counts as one when the same person has several texts. */
function whoseIs({ ref }: TextSubject): string {
  return ref.kind === 'case' ? `case:${ref.codeGuid}` : ref.kind === 'document' ? ref.sourceGuid : `${ref.sourceGuid}|${ref.id}`
}

export function groupsOfTexts(data: AnalysisInitData, textIds: string[], categoryGuid: string): LexicalGroups & { without: number } {
  const values = valuesOfCategory(data, categoryGuid)
  const of: LexicalGroups['of'] = {}
  const used = new Set<string>()
  let without = 0
  let people = textIds.length > 0
  for (const id of textIds) {
    const subject = subjectOfText(id, data)
    if (!subject || subject.ref.kind === 'document') people = false
    const groups = subject ? values.of(subject) : []
    if (groups.length === 0) { without++; continue }
    of[id] = { groups, who: whoseIs(subject!) }
    for (const g of groups) used.add(g)
  }
  return { names: values.names.filter((n) => used.has(n)), of, people, without }
}

/** The attributes that split these texts in two groups or more. */
export function groupingAttributes(data: AnalysisInitData, textIds: string[]): { guid: string; name: string; groups: number }[] {
  return data.categories
    .map((c) => ({ guid: c.guid, name: c.name, groups: groupsOfTexts(data, textIds, c.guid).names.length }))
    .filter((c) => c.groups >= 2)
}

/** The groups with what is marked hidden from their names. Two names that had to
 *  be masked may read alike: the number keeps their groups apart. */
export function maskedGroups<T extends LexicalGroups>(groups: T, hide: (text: string) => string): T {
  const names = new Map(groups.names.map((n, i) => { const shown = hide(n); return [n, shown === n ? n : `${shown} (${i + 1})`] }))
  return {
    ...groups,
    names: [...names.values()],
    of: Object.fromEntries(Object.entries(groups.of).map(([id, x]) => [id, { ...x, groups: x.groups.map((g) => names.get(g)!) }]))
  }
}

/** The word as it is written in the texts: every form counted for it. */
export function wordInTexts(term: string, forms: string[] | undefined, language: 'pt' | 'en' | 'es'): CodeCondition {
  // The preparation joins the words of an expression with "_".
  const written = [...new Set([term, ...(forms ?? [])].map((f) => f.replace(/_/g, ' ')))]
  return { type: 'text', searchText: written[0], caseSensitive: false, wholeWord: true, mode: 'lemma', language, forms: written }
}

/** Where a group's texts are: its documents, and only its people in them. */
export function placeOfGroup(data: AnalysisInitData, groups: LexicalGroups, name: string): { sourceGuids: string[]; filter?: NonNullable<CellScope['filter']>; column?: NonNullable<CellScope['column']> } {
  const subjects = Object.entries(groups.of).filter(([, x]) => x.groups.includes(name)).flatMap(([id]) => subjectOfText(id, data) ?? [])
  const documents = new Set<string>()
  const respondents: { sourceGuid: string; id: string }[] = []
  const cases: string[] = []
  const inDocuments = new Set<string>()
  for (const { ref, inDocument } of subjects) {
    if (ref.kind === 'document') documents.add(ref.sourceGuid)
    else if (ref.kind === 'case') { cases.push(ref.codeGuid); if (inDocument) inDocuments.add(inDocument) }
    else if ('id' in ref) { documents.add(ref.sourceGuid); respondents.push({ sourceGuid: ref.sourceGuid, id: ref.id }) }
  }
  if (cases.length > 0) {
    const chosen = new Set(cases)
    const heard = data.sources.map((s) => s.guid).filter((g) => (inDocuments.size === 0 || inDocuments.has(g)) && casesHeard(data, g).some((c) => chosen.has(c)))
    return { sourceGuids: heard, column: { caseScope: scopeOfCases(data.labiia, cases, heard) } }
  }
  return { sourceGuids: [...documents], ...(respondents.length > 0 ? { filter: { respondentScope: respondents } } : {}) }
}
