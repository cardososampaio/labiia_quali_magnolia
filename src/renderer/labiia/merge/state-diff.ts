/**
 * Comparing what labiia_quali adds to two copies of a project: cases,
 * records and their types, and relations. Each is listed for review like the
 * codes and documents; the system codes that hold them are not listed among
 * the codes.
 *
 * What an attribute means goes with the attribute, and the mark of sensitive
 * passages with the code, so a difference there shows on those.
 */
import type { Code, Project, TextSource } from '../../models/types'
import type { DiffItem, MergeDiff } from '../../utils/project-diff'
import { SYSTEM_ROOT_GUID, systemCodes, type SystemFamily } from '../system-codes'
import { linkKey, normalizeState, type CaseInfo, type ExtractionRecord, type LabiiaData, type Link, type RecordType, type SubjectRef } from '../state/model'

export type StatePart = 'cases' | 'recordTypes' | 'records' | 'links'

export interface CaseEntry {
  code: Code
  parentGuid: string
  info: CaseInfo
}

export interface StateDiffItem extends DiffItem<unknown> {
  part: StatePart
  name: string
  color?: string
  /** Theirs: a case here with the same name or label, under another guid.
   *  The two copies probably made the same person separately. */
  sameNameAs?: { guid: string; name: string }
}

export interface StateComparison {
  items: StateDiffItem[]
  theirs: { codes: Code[]; sources: TextSource[]; data: LabiiaData }
  /** Documents whose text is not the same in both: a place in one is not a place in the other. */
  differentText: ReadonlySet<string>
  /** Documents each copy imported by itself: this one's guid, theirs. */
  samePairs: [mine: string, theirs: string][]
}

export function stateOf(project: Pick<Project, 'labiiaState'>): LabiiaData {
  return normalizeState(project.labiiaState).data
}

const nameKey = (name: string): string => name.normalize('NFC').trim().toLocaleLowerCase()

export const NO_INFO = (codeGuid: string): CaseInfo => ({ codeGuid, role: 'participant', aliases: [], wholeSourceGuids: [] })

/** The codes of a family with the code each is under, parents first. */
export function familyEntries(family: SystemFamily, codes: Code[]): Map<string, { code: Code; parentGuid: string }> {
  const out = new Map<string, { code: Code; parentGuid: string }>()
  const walk = (list: Code[], parentGuid: string): void => {
    for (const code of list) { out.set(code.guid, { code, parentGuid }); walk(code.children, code.guid) }
  }
  walk(systemCodes(family, codes), SYSTEM_ROOT_GUID[family])
  return out
}

function casesOf(codes: Code[], data: LabiiaData): Map<string, CaseEntry> {
  return new Map([...familyEntries('cases', codes)].map(([guid, e]) => [guid, { ...e, info: data.cases[guid] ?? NO_INFO(guid) }]))
}

/** Items for what is on one side only, or differs in one of `fields`. */
function compare<T>(part: StatePart, mine: Map<string, T>, theirs: Map<string, T>, fields: Record<string, (x: T) => unknown>, name: (x: T, side: 'mine' | 'theirs') => string): StateDiffItem[] {
  const items: StateDiffItem[] = []
  for (const guid of new Set([...mine.keys(), ...theirs.keys()])) {
    const m = mine.get(guid)
    const t = theirs.get(guid)
    if (m && t) {
      const changedFields = Object.keys(fields).filter((f) => JSON.stringify(fields[f](m)) !== JSON.stringify(fields[f](t)))
      if (changedFields.length > 0) items.push({ part, guid, bucket: 'bothDiffer', mine: m, theirs: t, changedFields, name: name(t, 'theirs') })
    } else if (m) items.push({ part, guid, bucket: 'onlyMine', mine: m, name: name(m, 'mine') })
    else items.push({ part, guid, bucket: 'onlyTheirs', theirs: t, name: name(t as T, 'theirs') })
  }
  return items
}

const byGuid = <T extends { guid: string }>(list: T[]): Map<string, T> => new Map(list.map((x) => [x.guid, x]))
const sorted = (list: string[]): string[] => [...list].sort()

function nameLookup(project: Project): (guid: string) => string {
  const names = new Map<string, string>()
  const walk = (list: Code[]): void => { for (const c of list) { names.set(c.guid, c.name); walk(c.children) } }
  walk(project.codes)
  for (const s of project.sources) names.set(s.guid, s.name)
  for (const c of project.tagCategories ?? []) names.set(c.guid, c.name)
  return (guid) => names.get(guid) ?? ''
}

const subjectGuid = (about: SubjectRef): string => (about.kind === 'case' ? about.codeGuid : about.sourceGuid)

export function compareState(mine: Project, theirs: Project, codings: MergeDiff['codings']): StateComparison {
  const own = stateOf(mine)
  const other = stateOf(theirs)
  const lookup = { mine: nameLookup(mine), theirs: nameLookup(theirs) }

  const myCases = casesOf(mine.codes, own)
  const theirCases = casesOf(theirs.codes, other)
  const cases = compare('cases', myCases, theirCases, {
    name: (c) => c.code.name,
    color: (c) => c.code.color,
    description: (c) => c.code.description,
    parent: (c) => c.parentGuid,
    role: (c) => c.info.role,
    aliases: (c) => sorted(c.info.aliases),
    wholeSourceGuids: (c) => sorted(c.info.wholeSourceGuids)
  }, (c) => c.code.name)
  // A case of theirs that this copy may have made by itself. One that both
  // copies have is somebody else there, whatever the name.
  const known = new Map<string, { guid: string; name: string }>()
  for (const [guid, c] of myCases) {
    if (theirCases.has(guid)) continue
    for (const label of [c.code.name, ...c.info.aliases]) if (!known.has(nameKey(label))) known.set(nameKey(label), { guid, name: c.code.name })
  }
  for (const item of cases) {
    const c = (item.theirs ?? item.mine) as CaseEntry
    item.color = c.code.color
    if (item.bucket !== 'onlyTheirs') continue
    const label = [c.code.name, ...c.info.aliases].find((l) => known.has(nameKey(l)))
    if (label !== undefined) item.sameNameAs = known.get(nameKey(label))
  }

  const typeNames = { mine: byGuid(own.recordTypes), theirs: byGuid(other.recordTypes) }
  const evidence = (r: ExtractionRecord): unknown =>
    r.evidence.map((e) => (e.start === undefined ? e : { sourceGuid: e.sourceGuid, start: e.start, end: e.end, cell: e.surveyCell }))

  const myLinks = new Set(own.links.map(linkKey))
  const theirLinks = new Set(other.links.map(linkKey))
  const myLinkGuids = new Set(own.links.map((l) => l.guid))
  const theirLinkGuids = new Set(other.links.map((l) => l.guid))

  const items = [
    ...cases,
    ...compare<RecordType>('recordTypes', byGuid(own.recordTypes), byGuid(other.recordTypes), {
      name: (t) => t.name, description: (t) => t.description, fields: (t) => t.fields
    }, (t) => t.name),
    ...compare<ExtractionRecord>('records', byGuid(own.records), byGuid(other.records), {
      type: (r) => r.typeGuid, about: (r) => r.about, values: (r) => Object.entries(r.values).sort(([a], [b]) => (a < b ? -1 : 1)), note: (r) => r.note, evidence
    }, (r, side) => [typeNames[side].get(r.typeGuid)?.name, r.about && lookup[side](subjectGuid(r.about))].filter(Boolean).join(': ')),
    // The same relation made in both copies is one relation.
    ...compare<Link>('links',
      byGuid(own.links.filter((l) => theirLinkGuids.has(l.guid) || !theirLinks.has(linkKey(l)))),
      byGuid(other.links.filter((l) => myLinkGuids.has(l.guid) || !myLinks.has(linkKey(l)))),
      { ends: linkKey, comment: (l) => l.comment },
      (l, side) => `${lookup[side](l.from.guid)} → ${lookup[side](l.to.guid)}`)
  ]
  return {
    items,
    theirs: { codes: theirs.codes, sources: theirs.sources, data: other },
    differentText: new Set(codings.filter((c) => c.coarse).map((c) => c.sourceGuid)),
    samePairs: []
  }
}

/** Lists the attributes and codes that both copies have and that differ only
 *  in what labiia_quali says of them. */
export function noteOwnDifferences(diff: MergeDiff, mine: Project, theirs: Project): void {
  const own = stateOf(mine)
  const other = stateOf(theirs)
  const theirCategories = byGuid(theirs.tagCategories ?? [])
  const listed = new Set(diff.tagCategories.map((i) => i.guid))
  for (const m of mine.tagCategories ?? []) {
    const t = theirCategories.get(m.guid)
    const meta = other.attributeMeta[m.guid]
    if (!t || !meta || listed.has(m.guid) || JSON.stringify(meta) === JSON.stringify(own.attributeMeta[m.guid])) continue
    diff.tagCategories.push({ guid: m.guid, bucket: 'bothDiffer', mine: m, theirs: t, changedFields: [] })
  }

  // Only a mark that protects more is offered: merging never uncovers what
  // this copy keeps covered.
  const covered = new Set(own.redaction.sensitiveCodeGuids)
  const newlyCovered = new Set(other.redaction.sensitiveCodeGuids.filter((g) => !covered.has(g)))
  if (newlyCovered.size === 0) return
  const listedCodes = new Set(diff.codes.map((i) => i.guid))
  const flat = (codes: Code[], out = new Map<string, Code>()): Map<string, Code> => {
    for (const c of codes) { out.set(c.guid, c); flat(c.children, out) }
    return out
  }
  const mineCodes = flat(mine.codes)
  for (const [guid, t] of flat(theirs.codes)) {
    const m = mineCodes.get(guid)
    if (m && newlyCovered.has(guid) && !listedCodes.has(guid)) diff.codes.push({ guid, bucket: 'bothDiffer', mine: m, theirs: t, changedFields: [] })
  }
}
