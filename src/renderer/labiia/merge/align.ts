/**
 * Making two copies speak of the same things, and putting together what each
 * says of them.
 *
 * Two researchers may create the same field or the same kind of relation each
 * on their own copy: under different identifiers they would show twice. And
 * taking the other copy's version of a record or a type never throws away
 * what only this copy has filled in.
 */
import { linkTypeName, linkTypeOf, linkTypes } from '../links/edit'
import type { EvidenceRef, ExtractionRecord, FieldDef, FieldValue, LabiiaData, Link, LinkEnd, RecordType } from '../state/model'

export const nameKey = (name: string): string => name.normalize('NFC').trim().toLocaleLowerCase()

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Their fields that are fields here under another identifier: same name and
 *  same type, neither side having the other's identifier. */
export function fieldMap(mine: RecordType, theirs: RecordType): Map<string, string> {
  const theirGuids = new Set(theirs.fields.map((f) => f.guid))
  const myGuids = new Set(mine.fields.map((f) => f.guid))
  const free = new Map(mine.fields.filter((f) => !theirGuids.has(f.guid)).map((f) => [`${f.type}\u0000${nameKey(f.name)}`, f.guid]))
  const out = new Map<string, string>()
  for (const f of theirs.fields) {
    if (myGuids.has(f.guid)) continue
    const key = `${f.type}\u0000${nameKey(f.name)}`
    const guid = free.get(key)
    if (guid) { out.set(f.guid, guid); free.delete(key) }
  }
  return out
}

export const renameFields = (type: RecordType, map: ReadonlyMap<string, string>): RecordType =>
  map.size ? { ...type, fields: type.fields.map((f) => ({ ...f, guid: map.get(f.guid) ?? f.guid })) } : type

export const renameValues = (record: ExtractionRecord, map: ReadonlyMap<string, string>): ExtractionRecord =>
  map.size ? { ...record, values: Object.fromEntries(Object.entries(record.values).map(([f, v]) => [map.get(f) ?? f, v])) } : record

/** Their data with this copy's identifiers where the two made the same field
 *  or the same kind of relation separately. */
export function alignTheirs(mine: LabiiaData, theirs: LabiiaData): LabiiaData {
  const myTypes = new Map(mine.recordTypes.map((t) => [t.guid, t]))
  const fields = new Map<string, Map<string, string>>()
  for (const t of theirs.recordTypes) {
    const own = myTypes.get(t.guid)
    if (own) fields.set(t.guid, fieldMap(own, t))
  }

  const known = new Map(linkTypes(mine).map((t) => [`${t.direction}\u0000${nameKey(linkTypeName(t))}`, t.guid]))
  const kinds = new Map<string, string>()
  for (const t of theirs.linkTypes) {
    if (linkTypeOf(t.guid, mine)) continue
    const guid = known.get(`${t.direction}\u0000${nameKey(linkTypeName(t))}`)
    if (guid) kinds.set(t.guid, guid)
  }

  return {
    ...theirs,
    recordTypes: theirs.recordTypes.map((t) => renameFields(t, fields.get(t.guid) ?? new Map())),
    records: theirs.records.map((r) => renameValues(r, fields.get(r.typeGuid) ?? new Map())),
    linkTypes: theirs.linkTypes.filter((t) => !kinds.has(t.guid)),
    links: theirs.links.map((l) => (kinds.has(l.typeGuid) ? { ...l, typeGuid: kinds.get(l.typeGuid)! } : l))
  }
}

const endKey = (e: LinkEnd): string => `${e.kind}|${e.guid}`

/** What makes two relations the same one: of a kind without direction,
 *  whichever way round each copy drew it. */
export function linkIdentity(l: Link, data: Pick<LabiiaData, 'linkTypes'>): string {
  const ends = [endKey(l.from), endKey(l.to)]
  if (linkTypeOf(l.typeGuid, data as LabiiaData)?.direction !== 'directed') ends.sort()
  return `${l.typeGuid}|${ends.join('|')}`
}

/** Their type taken into this copy's.
 *  `theirs`: the researcher takes their definitions;
 *  `all`: the two were made separately and become one, this copy's names;
 *  `used`: only what the records that come need. */
export function mergedType(mine: RecordType, theirs: RecordType, mode: 'theirs' | 'all' | 'used', brought: readonly ExtractionRecord[]): RecordType {
  const filled = new Set<string>()
  const words = new Set<string>()
  for (const r of brought) {
    for (const [field, value] of Object.entries(r.values)) {
      filled.add(field)
      if (value.state === 'filled') for (const v of value.values) words.add(`${field}\u0000${v}`)
    }
  }
  const theirFields = new Map(theirs.fields.map((f) => [f.guid, f]))
  const myFields = new Map(mine.fields.map((f) => [f.guid, f]))
  /** A closed list keeps every option either copy's values may use. */
  const options = (base: FieldDef, extra: FieldDef, wanted: (option: string) => boolean): FieldDef => {
    if (base.type !== 'list' || extra.type !== 'list') return base
    const have = base.listOptions ?? []
    const more = (extra.listOptions ?? []).filter((o) => !have.includes(o) && wanted(o))
    return more.length ? { ...base, listOptions: [...have, ...more] } : base
  }
  const all = (): boolean => true
  if (mode === 'theirs') {
    return {
      ...theirs, codeGuid: mine.codeGuid,
      fields: [
        ...theirs.fields.map((f) => { const own = myFields.get(f.guid); return own ? options(f, own, all) : f }),
        ...mine.fields.filter((f) => !theirFields.has(f.guid))
      ]
    }
  }
  return {
    ...mine,
    fields: [
      ...mine.fields.map((f) => {
        const their = theirFields.get(f.guid)
        return their ? options(f, their, mode === 'all' ? all : (o) => words.has(`${f.guid}\u0000${o}`)) : f
      }),
      ...theirs.fields.filter((f) => !myFields.has(f.guid) && (mode === 'all' || filled.has(f.guid)))
    ]
  }
}

const place = (e: EvidenceRef): string =>
  e.start === undefined ? e.selectionGuid : [e.sourceGuid, e.surveyCell?.respondentId, e.surveyCell?.questionId, e.start, e.end].join('\u0000')

/** The evidence of both, each passage once. */
export function unionEvidence(mine: readonly EvidenceRef[], theirs: readonly EvidenceRef[]): EvidenceRef[] {
  const guids = new Set(mine.map((e) => e.selectionGuid))
  const places = new Set(mine.map(place))
  return [...mine, ...theirs.filter((e) => !guids.has(e.selectionGuid) && !places.has(place(e)))]
}

/** Both have filled it in, with different things, and only one can stay. */
export function inConflict(field: FieldDef | undefined, mine: FieldValue | undefined, theirs: FieldValue | undefined): boolean {
  if (!mine || !theirs || same(mine, theirs)) return false
  return !(field?.cardinality === 'many' && mine.state === 'filled' && theirs.state === 'filled')
}

/** One record with what both copies say. Where they disagree theirs is taken,
 *  except in the parts (`about`, `note` or a field) the researcher keeps. */
export function mergedRecord(mine: ExtractionRecord, theirs: ExtractionRecord, type: RecordType | undefined, keep: (part: string) => boolean): ExtractionRecord {
  const fields = new Map(type?.fields.map((f) => [f.guid, f]))
  const values = { ...mine.values }
  for (const [guid, value] of Object.entries(theirs.values)) {
    const own = mine.values[guid]
    if (!own) values[guid] = value
    else if (inConflict(fields.get(guid), own, value)) { if (!keep(guid)) values[guid] = value }
    // Several values allowed, and both gave some: all of them.
    else if (own.state === 'filled' && value.state === 'filled' && !same(own, value)) {
      values[guid] = { state: 'filled', values: [...new Set([...own.values, ...value.values])] }
    }
  }
  const pick = <T>(part: string, m: T | undefined, t: T | undefined): T | undefined =>
    (m !== undefined && t !== undefined && keep(part) ? m : t ?? m)
  const about = pick('about', mine.about, theirs.about)
  const note = pick('note', mine.note, theirs.note)
  return {
    ...mine, ...(about ? { about } : {}), ...(note ? { note } : {}), values,
    evidence: unionEvidence(mine.evidence, theirs.evidence), modifiedAt: new Date().toISOString()
  }
}
