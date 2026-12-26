/**
 * Applying what was approved of another copy's cases, records and relations
 * (see state-diff.ts).
 *
 * Whatever an approved item needs comes with it: a record brings its type,
 * the case it is about and the passages that support it; a coding of a case
 * brings the case. Otherwise the project would point at things it doesn't
 * have, and a case's passages would count as the researcher's codings.
 *
 * Taking their version of something both have adds to what is here and
 * replaces only where the two disagree: nothing filled in on this copy
 * alone is lost.
 */
import type { Code, PlainTextSelection, TextSource } from '../../models/types'
import type { ApplyPlan } from '../../utils/project-diff-apply'
import { anchorKey } from '../../utils/project-diff'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { SYSTEM_ROOT_GUID, systemFamilies, type SystemFamily } from '../system-codes'
import { ensureRoot } from '../system-codes/roots'
import { editLabiia, recordEvent } from '../state/edit'
import { labiiaData } from '../state/store'
import type { CaseInfo, CellCitation, EvidenceRef, ExtractionRecord, Link, LinkEnd, RecordType, SubjectRef } from '../state/model'
import { markPassages, passageText, placeOf, unmarkUnused } from '../records/evidence'
import { useProjectStore } from '../../stores/project-store'
import { generateGuid } from '../../utils/guid'
import { codepointLength } from '../../utils/unicode'
import { fieldMap, linkIdentity, mergedRecord, mergedType, renameFields, renameValues } from './align'
import { codesDeleted } from '../attributes/code-references'
import { namedByMatrix } from '../cases/matrix-rows'
import { subjectKeyPointedAt } from '../attributes/subjects'
import { addCodes, codeGuidsOf, moveCodes, removeCodes } from './code-tree'
import { NO_INFO, familyEntries, type CaseEntry, type StateComparison, type StateDiffItem } from './state-diff'

export interface StatePlan {
  comparison: StateComparison
  /** The approved items. */
  items: StateDiffItem[]
  /** What the researcher keeps as it is here: cases and record types of
   *  theirs not to be joined with the one of the same name (their guid), and
   *  parts of a record both have (`recordGuid\0part`). */
  apart: ReadonlySet<string>
}

/** Items of a part that are joined with one here, by guid: theirs → mine. */
function joinedOf({ comparison, apart }: StatePlan, part: StateDiffItem['part']): Map<string, string> {
  return new Map(comparison.items.flatMap((i) => (i.part === part && i.sameNameAs && !apart.has(i.guid) ? [[i.guid, i.sameNameAs.guid] as const] : [])))
}

/** Their record types that become one of this copy's. One being removed here
 *  takes nobody in. */
function joinedTypes(state: StatePlan): Map<string, string> {
  const removed = new Set(state.items.filter((i) => i.part === 'recordTypes' && i.bucket === 'onlyMine').map((i) => i.guid))
  return new Map([...joinedOf(state, 'recordTypes')].filter(([, mine]) => !removed.has(mine)))
}

/** The code here that takes the place of each code of theirs: of the cases
 *  and of the record types that are joined. */
function joinedCodes(state: StatePlan): Map<string, string> {
  const out = joinedOf(state, 'cases')
  const theirTypes = new Map(state.comparison.theirs.data.recordTypes.map((t) => [t.guid, t.codeGuid]))
  const myTypes = new Map(state.comparison.mine.data.recordTypes.map((t) => [t.guid, t.codeGuid]))
  for (const [theirs, mine] of joinedTypes(state)) {
    const from = theirTypes.get(theirs)
    const to = myTypes.get(mine)
    if (from && to) out.set(from, to)
  }
  return out
}

/** The plan as it applies to this copy: codings and characteristics of a
 *  joined case or record type are those of the one here, and the evidence of approved records is
 *  among the codings to add. */
export function prepareStateMerge(plan: ApplyPlan): ApplyPlan {
  const state = plan.labiia
  if (!state) return plan
  const { comparison } = state
  const joined = joinedCodes(state)
  const mineOf = new Map(comparison.samePairs.map(([mine, theirs]) => [theirs, mine]))

  const codingsAdd = [...plan.codingsAdd]
  const theirSources = new Map(comparison.theirs.sources.map((s) => [s.guid, s]))
  const codeOfType = new Map(comparison.theirs.data.recordTypes.map((t) => [t.guid, t.codeGuid]))
  for (const item of state.items) {
    if (item.part !== 'records' || item.bucket === 'onlyMine') continue
    const record = item.theirs as ExtractionRecord
    for (const e of record.evidence) {
      if (comparison.differentText.has(e.sourceGuid)) continue
      const selection = theirSources.get(e.sourceGuid)?.selections.find((s) => s.guid === e.selectionGuid)
      const coding = selection?.codings.find((c) => c.codeGuid === codeOfType.get(record.typeGuid))
      if (selection && coding) codingsAdd.push({ sourceGuid: mineOf.get(e.sourceGuid) ?? e.sourceGuid, instance: { selection, coding } })
    }
  }
  if (joined.size === 0) return { ...plan, codingsAdd }

  const code = (guid: string): string => joined.get(guid) ?? guid
  const recoded = <T extends { selections: { codings: { codeGuid: string }[] }[] }>(source: T): T => ({
    ...source,
    selections: source.selections.map((sel) =>
      sel.codings.some((c) => joined.has(c.codeGuid)) ? { ...sel, codings: sel.codings.map((c) => ({ ...c, codeGuid: code(c.codeGuid) })) } : sel)
  })
  return {
    ...plan,
    codingsAdd: codingsAdd.map((a) => ({ ...a, instance: { ...a.instance, coding: { ...a.instance.coding, codeGuid: code(a.instance.coding.codeGuid) } } })),
    codingsCoarse: plan.codingsCoarse.map((c) => (c.theirsSource ? { ...c, theirsSource: recoded(c.theirsSource) } : c)),
    sources: plan.sources.map((i) => (i.bucket === 'onlyTheirs' && i.theirs ? { ...i, theirs: recoded(i.theirs) } : i)),
    tags: plan.tags.map((i) => (i.theirs?.memberCodeGuids?.some((g) => joined.has(g))
      ? { ...i, theirs: { ...i.theirs, memberCodeGuids: [...new Set(i.theirs.memberCodeGuids.map(code))] } } : i))
  }
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])]
const bringing = (item: { bucket: string }): boolean => item.bucket !== 'onlyMine'

/** Applies the approved items, once the documents and codings are in. */
export function finishStateMerge(plan: ApplyPlan): void {
  const state = plan.labiia
  if (!state) return
  const { comparison } = state
  const { theirs } = comparison
  const joined = joinedOf(state, 'cases')
  const recoded = joinedCodes(state)
  const typeJoin = joinedTypes(state)
  const mineOf = new Map(comparison.samePairs.map(([mine, their]) => [their, mine]))
  const source = (guid: string): string => mineOf.get(guid) ?? guid
  const of = (part: StateDiffItem['part']): StateDiffItem[] => state.items.filter((i) => i.part === part)

  const goneTypes = new Set(of('recordTypes').filter((i) => !bringing(i)).map((i) => i.guid))
  const goneCodes = new Set([
    ...of('cases').filter((i) => !bringing(i)).map((i) => i.guid),
    ...labiiaData().recordTypes.filter((t) => goneTypes.has(t.guid)).map((t) => t.codeGuid)
  ])
  if (goneCodes.size > 0) {
    const was = useCodeStore.getState().codes
    useCodeStore.setState({ codes: removeCodes(was, goneCodes) })
    codesDeleted(goneCodes, was)
  }

  // Records removed here take the marks of their evidence with them.
  const goneRecords = new Set(of('records').filter((i) => !bringing(i)).map((i) => i.guid))
  const removed = labiiaData().records.filter((r) => goneRecords.has(r.guid))
  const codeOfType = new Map(labiiaData().recordTypes.map((t) => [t.guid, t.codeGuid]))

  // Records and relations, pointing at what this copy has.
  const subject = (about: SubjectRef): SubjectRef =>
    about.kind === 'case' ? { kind: 'case', codeGuid: joined.get(about.codeGuid) ?? about.codeGuid } : { ...about, sourceGuid: source(about.sourceGuid) }
  // Their records, under this copy's types and fields.
  const ownTypes = new Map(labiiaData().recordTypes.map((t) => [t.guid, t]))
  const theirTypes = new Map(theirs.data.recordTypes.map((t) => [t.guid, t]))
  const renamed = new Map<string, Map<string, string>>()
  for (const [their, mine] of typeJoin) {
    const t = theirTypes.get(their)
    const own = ownTypes.get(mine)
    if (t && own) renamed.set(their, fieldMap(own, t))
  }
  const theirRecords = of('records').filter(bringing).map((i) => {
    const r = i.theirs as ExtractionRecord
    const record = renameValues(r, renamed.get(r.typeGuid) ?? new Map())
    return { original: r, record: { ...record, typeGuid: typeJoin.get(r.typeGuid) ?? r.typeGuid, ...(r.about ? { about: subject(r.about) } : {}) } }
  })
  const end = (e: LinkEnd): LinkEnd => (e.kind === 'case' ? { ...e, guid: joined.get(e.guid) ?? e.guid } : e)
  const placeLink = evidencePlacer(comparison, source)
  const broughtLinks = of('links').filter(bringing).map((i): Link => {
    const l = i.theirs as Link
    return { ...l, from: end(l.from), to: end(l.to), ...(l.evidence ? { evidence: placeLink(l.evidence).evidence } : {}) }
  })

  // What a matrix's texts rest on comes and goes with the matrix.
  const matrixItems = new Map(plan.savedAnalyses.map((i) => [i.guid, i]))
  const goneMatrices = new Set(plan.savedAnalyses.filter((i) => !bringing(i)).map((i) => i.guid))
  const broughtCitations = theirs.data.citations.flatMap((c): CellCitation[] => {
    const item = matrixItems.get(c.matrixGuid)
    return item && bringing(item) ? [{ ...c, evidence: placeLink(c.evidence).evidence }] : []
  })

  // The types: approved, or used by an approved record. One that is here
  // already takes in what comes; the others are added.
  const usedTypes = new Set(theirRecords.map((r) => r.record.typeGuid))
  const approvedTypes = new Set(of('recordTypes').filter(bringing).map((i) => i.guid))
  const used = usedCodes()
  const broughtTypes = theirs.data.recordTypes.filter((t) =>
    !ownTypes.has(t.guid) && !typeJoin.has(t.guid) && (approvedTypes.has(t.guid) || usedTypes.has(t.guid) || used.has(t.codeGuid)))
  const changedTypes = new Map<string, RecordType>()
  for (const t of theirs.data.recordTypes) {
    const target = typeJoin.get(t.guid) ?? t.guid
    const own = ownTypes.get(target)
    if (!own || goneTypes.has(target)) continue
    const approved = approvedTypes.has(t.guid)
    const theirVersion = renameFields(t, renamed.get(t.guid) ?? new Map())
    const mode = typeJoin.has(t.guid) ? (approved ? 'all' : 'used') : (approved ? 'theirs' : 'used')
    const merged = mergedType(own, theirVersion, mode, theirRecords.filter((r) => r.record.typeGuid === target).map((r) => r.record))
    if (JSON.stringify(merged) !== JSON.stringify(own)) changedTypes.set(target, merged)
  }

  // The cases: approved, coded in what came, or that something approved is about.
  const caseItems = new Map(of('cases').filter(bringing).map((i) => [i.guid, i]))
  const theirCases = familyEntries('cases', theirs.codes)
  const needed = new Set([
    ...caseItems.keys(), ...used,
    ...theirRecords.flatMap(({ record: r }) => (r.about?.kind === 'case' ? [r.about.codeGuid] : [])),
    ...broughtLinks.flatMap((l) => [l.from, l.to].flatMap((e) => (e.kind === 'case' ? [e.guid] : [])))
  ])
  const before = codeGuidsOf(useCodeStore.getState().codes)
  const newCases = [...theirCases].filter(([guid]) => needed.has(guid) && !joined.has(guid) && !before.has(guid))
  addFamilyCodes('cases', newCases.map(([, e]) => e))
  const theirTypeCodes = familyEntries('records', theirs.codes)
  addFamilyCodes('records', broughtTypes.map((t) =>
    theirTypeCodes.get(t.codeGuid) ?? { code: { guid: t.codeGuid, name: t.name, isCodable: true, children: [] } as Code, parentGuid: SYSTEM_ROOT_GUID.records }))

  // Their version of a case, or type, that both have.
  const patches = new Map<string, Partial<Code>>()
  const moves: { guid: string; to: string | null }[] = []
  for (const item of caseItems.values()) {
    if (item.bucket !== 'bothDiffer') continue
    const { code, parentGuid } = item.theirs as CaseEntry
    patches.set(item.guid, { name: code.name, color: code.color, description: code.description })
    if (item.changedFields?.includes('parent')) moves.push({ guid: item.guid, to: parentGuid })
  }
  for (const t of [...broughtTypes, ...changedTypes.values()]) patches.set(t.codeGuid, { name: t.name })
  if (patches.size > 0) {
    const patched = (list: Code[]): Code[] => list.map((c) => ({ ...c, ...patches.get(c.guid), children: patched(c.children) }))
    useCodeStore.setState((s) => ({ codes: moveCodes(patched(s.codes), moves) }))
  }

  // Now that the types' codes are here, their evidence can be found and marked.
  const typeCodes = new Map([...labiiaData().recordTypes, ...broughtTypes].map((t) => [t.guid, t.codeGuid]))
  const broughtRecords = placeEvidence(theirRecords, comparison, source, typeCodes)

  const codes = codeGuidsOf(useCodeStore.getState().codes)
  const sources = new Set(useDocumentStore.getState().sources.map((s) => s.guid))
  const categories = new Set(useTagStore.getState().categories.map((c) => c.guid))
  const wholeHere = (info: CaseInfo): string[] => info.wholeSourceGuids.map(source).filter((g) => sources.has(g))

  const matrices = useProjectStore.getState().savedAnalyses ?? []
  editLabiia((d) => {
    const cases = { ...d.cases }
    for (const [guid] of [...newCases, ...[...caseItems].filter(([, i]) => i.bucket === 'bothDiffer')]) {
      const info = theirs.data.cases[guid] ?? NO_INFO(guid)
      const mergedFrom = union(d.cases[guid]?.mergedFrom ?? [], info.mergedFrom ?? [])
      cases[guid] = { ...info, wholeSourceGuids: wholeHere(info), ...(mergedFrom.length > 0 ? { mergedFrom } : {}) }
    }
    for (const [guid, here] of joined) {
      // Joined because it was approved, or because its passages came.
      if (!caseItems.has(guid) && !used.has(here)) continue
      const own = cases[here] ?? NO_INFO(here)
      const their = theirs.data.cases[guid] ?? NO_INFO(guid)
      // What a matrix that came with them says of the case is under their guid for it.
      const mergedFrom = union(own.mergedFrom ?? [], [guid, ...their.mergedFrom ?? []].filter((g) => g !== here && namedByMatrix(matrices, g)))
      cases[here] = {
        ...own, aliases: union(own.aliases, their.aliases), wholeSourceGuids: union(own.wholeSourceGuids, wholeHere(their)),
        ...(mergedFrom.length > 0 ? { mergedFrom } : {})
      }
    }

    const attributeMeta = { ...d.attributeMeta }
    for (const item of plan.tagCategories) {
      if (!bringing(item)) delete attributeMeta[item.guid]
      else if (theirs.data.attributeMeta[item.guid]) {
        // How the attribute works is theirs; what each copy said of a subject
        // without a value adds up.
        const { absent: theirAbsent, ...about } = theirs.data.attributeMeta[item.guid]
        const absent = { ...d.attributeMeta[item.guid]?.absent }
        for (const [key, why] of Object.entries(theirAbsent ?? {})) {
          const here = subjectKeyPointedAt(key, (kind, g) => {
            const guid = kind === 'case' ? joined.get(g) ?? g : source(g)
            return (kind === 'case' ? codes : sources).has(guid) ? guid : null
          })
          if (here) absent[here] = why
        }
        attributeMeta[item.guid] = { ...about, ...(Object.keys(absent).length ? { absent } : {}) }
      }
    }

    // What came is as sensitive here as it was there.
    const came = new Set([
      ...plan.codes.filter(bringing).map((i) => i.guid), ...newCases.map(([g]) => g), ...broughtTypes.map((t) => t.codeGuid),
      ...broughtRecords.map((r) => typeCodes.get(r.typeGuid) ?? '')
    ])
    const sensitive = theirs.data.redaction.sensitiveCodeGuids.map((g) => recoded.get(g) ?? g).filter((g) => came.has(g) && codes.has(g))

    const tables = { ...d.tables }
    for (const item of plan.sources) {
      if (item.bucket === 'onlyTheirs' && theirs.data.tables[item.guid]) tables[item.guid] = theirs.data.tables[item.guid]
    }

    const mine = new Map(d.records.map((r) => [r.guid, r]))
    const types = new Map([...d.recordTypes, ...broughtTypes, ...changedTypes.values()].map((t) => [t.guid, t]))
    const together = broughtRecords.map((r) => {
      const own = mine.get(r.guid)
      return own ? mergedRecord(own, r, types.get(r.typeGuid), (part) => state.apart.has(`${r.guid}\u0000${part}`)) : r
    })
    const records = spliced(d.records.filter((r) => !goneRecords.has(r.guid) && !goneTypes.has(r.typeGuid)), together)

    const exists = (e: LinkEnd): boolean => (e.kind === 'category' ? categories : codes).has(e.guid)
    const goneLinks = new Set(of('links').filter((i) => !bringing(i)).map((i) => i.guid))
    const kinds = { linkTypes: [...d.linkTypes, ...theirs.data.linkTypes] }
    const seen = new Set<string>()
    const links = spliced(d.links.filter((l) => !goneLinks.has(l.guid)), broughtLinks.filter((l) => exists(l.from) && exists(l.to)))
      .filter((l) => { const k = linkIdentity(l, kinds); if (seen.has(k)) return false; seen.add(k); return true })
    const linkTypes = [...d.linkTypes, ...theirs.data.linkTypes.filter((t) =>
      links.some((l) => l.typeGuid === t.guid) && !d.linkTypes.some((x) => x.guid === t.guid))]

    // Both may cite the same passage in the same cell: theirs, as with the text.
    const citedAt = (c: CellCitation): string => [c.matrixGuid, c.cell, c.evidence.sourceGuid, c.evidence.selectionGuid].join('\u0000')
    const theirPlaces = new Set(broughtCitations.map(citedAt))
    const citations = spliced(d.citations.filter((c) => !goneMatrices.has(c.matrixGuid) && !theirPlaces.has(citedAt(c))), broughtCitations)

    const next = {
      cases, attributeMeta, tables, records, links, linkTypes, citations,
      recordTypes: spliced<RecordType>(d.recordTypes.filter((t) => !goneTypes.has(t.guid)), [...broughtTypes, ...changedTypes.values()]),
      redaction: { ...d.redaction, sensitiveCodeGuids: union(d.redaction.sensitiveCodeGuids, sensitive) }
    }
    // Only the parts that changed, so a merge without any leaves the project as it was.
    return Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(d[k as keyof typeof next])))
  })

  unmarkUnused(removed.flatMap((r) => r.evidence.map((evidence) => ({ evidence, codeGuid: codeOfType.get(r.typeGuid) ?? '' }))), labiiaData().records, codeOfType)
  repointReports(typeJoin)

  const { labiia: _own, ...rest } = plan
  recordEvent({
    scope: 'import', action: 'merged', origin: 'merge',
    counts: { changes: state.items.length + Object.values(rest).reduce((n, list) => n + list.length, 0) }
  })
}

function spliced<T extends { guid: string }>(current: T[], incoming: T[]): T[] {
  const out = new Map(current.map((x) => [x.guid, x]))
  for (const x of incoming) out.set(x.guid, x)
  return [...out.values()]
}

/** Every code the documents' passages are coded with. */
function usedCodes(): Set<string> {
  const out = new Set<string>()
  for (const s of useDocumentStore.getState().sources) for (const sel of s.selections) for (const c of sel.codings) out.add(c.codeGuid)
  return out
}

/** Adds codes under the family's top-level code, or the same group as in the other copy. */
function addFamilyCodes(family: SystemFamily, entries: { code: Code; parentGuid: string }[]): void {
  const have = systemFamilies(useCodeStore.getState().codes)
  if (entries.every((e) => have.has(e.code.guid))) return
  ensureRoot(family)
  useCodeStore.setState((s) => ({ codes: addCodes(s.codes, entries, SYSTEM_ROOT_GUID[family]) }))
}

interface Placed {
  evidence: EvidenceRef
  /** The passage, or its words, are in the document here. */
  found: boolean
  /** The passage here, when there is one. */
  selection?: PlainTextSelection
}

interface SourceIndex {
  source: TextSource
  byGuid: Map<string, PlainTextSelection>
  byPlace: Map<string, PlainTextSelection>
  /** The text, or an answer, split into code points once. */
  texts: Map<string, { whole: string; points: string[] }>
}

/** Finds their evidence here: the same passage, the one at the same place, or
 *  wherever the words are now. When they are nowhere it keeps only the words,
 *  which are what the record rests on: a place that says something else would
 *  be a false quotation. Documents are indexed once, however much evidence. */
function evidencePlacer(comparison: StateComparison, source: (guid: string) => string): (e: EvidenceRef) => Placed {
  const sources = new Map(useDocumentStore.getState().sources.map((s) => [s.guid, s]))
  const theirSources = new Map(comparison.theirs.sources.map((s) => [s.guid, s]))
  const theirSelections = new Map<string, Map<string, PlainTextSelection>>()
  const indexes = new Map<string, SourceIndex>()

  const indexOf = (guid: string): SourceIndex | undefined => {
    let index = indexes.get(guid)
    const found = sources.get(guid)
    if (index || !found) return index
    index = {
      source: found,
      byGuid: new Map(found.selections.map((s) => [s.guid, s])),
      byPlace: new Map(found.selections.map((s) => [anchorKey(s), s])),
      texts: new Map()
    }
    indexes.set(guid, index)
    return index
  }
  const textOf = (index: SourceIndex, cell: EvidenceRef['surveyCell']): { whole: string; points: string[] } => {
    const key = cell ? `${cell.respondentId}\u0000${cell.questionId}` : ''
    let text = index.texts.get(key)
    if (!text) {
      const whole = passageText(index.source, { startPosition: 0, endPosition: Number.MAX_SAFE_INTEGER, surveyCell: cell })
      index.texts.set(key, (text = { whole, points: [...whole] }))
    }
    return text
  }

  return (e) => {
    const sourceGuid = source(e.sourceGuid)
    const here = indexOf(sourceGuid)
    if (!here) return { evidence: { ...e, sourceGuid }, found: false }
    let own = theirSelections.get(e.sourceGuid)
    if (!own) theirSelections.set(e.sourceGuid, (own = new Map(theirSources.get(e.sourceGuid)?.selections.map((s) => [s.guid, s]))))
    const theirs = own.get(e.selectionGuid)
    const at = theirs ? anchorKey(theirs)
      : e.start !== undefined && e.end !== undefined ? anchorKey({ guid: '', startPosition: e.start, endPosition: e.end, surveyCell: e.surveyCell, codings: [] }) : null
    const says = (s: PlainTextSelection): boolean =>
      !e.text || !!s.pdfRegion || textOf(here, s.surveyCell).points.slice(s.startPosition, s.endPosition).join('') === e.text
    const differs = comparison.differentText.has(e.sourceGuid)
    const sameGuid = here.byGuid.get(e.selectionGuid)
    const samePlace = differs || !at ? undefined : here.byPlace.get(at)
    const candidate = sameGuid && says(sameGuid) ? sameGuid : samePlace && says(samePlace) ? samePlace : undefined
    const onto = (s: PlainTextSelection): Placed => ({
      evidence: { ...e, sourceGuid, selectionGuid: s.guid, ...(s.pdfRegion ? {} : { start: s.startPosition, end: s.endPosition }) }, found: true, selection: s
    })
    if (candidate) return onto(candidate)
    // An area of a page or a stretch of a recording has no words to look for.
    if (!e.text || e.start === undefined) return { evidence: { ...e, sourceGuid }, found: !differs }

    const length = codepointLength(e.text)
    const text = textOf(here, e.surveyCell)
    const start = text.points.slice(e.start, e.start + length).join('') === e.text ? e.start : nearest(text.whole, e.text, e.start)
    const { start: _start, end: _end, selectionGuid, ...kept } = e
    if (start === null) {
      // Not the passage that now has their identifier, if any.
      return { evidence: { ...kept, sourceGuid, selectionGuid: sameGuid ? generateGuid() : selectionGuid }, found: false }
    }
    const known = here.byPlace.get(anchorKey({ guid: '', startPosition: start, endPosition: start + length, surveyCell: e.surveyCell, codings: [] }))
    return { evidence: { ...kept, sourceGuid, selectionGuid: known?.guid ?? selectionGuid, start, end: start + length }, found: true, selection: known }
  }
}

/** The code point at which the occurrence of `text` closest to `at` starts. */
function nearest(whole: string, text: string, at: number): number | null {
  let best: number | null = null
  let points = 0
  let counted = 0
  for (let i = whole.indexOf(text); i >= 0; i = whole.indexOf(text, i + 1)) {
    points += codepointLength(whole.slice(counted, i))
    counted = i
    if (best !== null && Math.abs(points - at) >= Math.abs(best - at)) break
    best = points
  }
  return best
}

/** Their records with the evidence where it is here. What supported them
 *  there is marked here too, when the codings of the two copies could not
 *  simply be added (a document whose text is not the same). */
function placeEvidence(
  theirs: { original: ExtractionRecord; record: ExtractionRecord }[], comparison: StateComparison,
  source: (guid: string) => string, typeCodes: ReadonlyMap<string, string>
): ExtractionRecord[] {
  const theirCodes = new Map(comparison.theirs.data.recordTypes.map((t) => [t.guid, t.codeGuid]))
  const marked = new Map<string, Set<string>>()
  for (const s of comparison.theirs.sources) {
    for (const sel of s.selections) for (const c of sel.codings) {
      let own = marked.get(c.codeGuid)
      if (!own) marked.set(c.codeGuid, (own = new Set()))
      own.add(sel.guid)
    }
  }
  const place = evidencePlacer(comparison, source)
  const toMark = new Map<string, EvidenceRef[]>()
  const records = theirs.map(({ original, record }) => {
    const code = typeCodes.get(record.typeGuid)
    const evidence = record.evidence.map((e) => {
      const placed = place(e)
      // Only what was marked there: a mark they removed stays removed.
      if (code && placed.found && marked.get(theirCodes.get(original.typeGuid) ?? '')?.has(e.selectionGuid)) {
        if (!placed.selection?.codings.some((c) => c.codeGuid === code)) {
          const list = toMark.get(code)
          if (list) list.push(placed.evidence)
          else toMark.set(code, [placed.evidence])
        }
      }
      return placed.evidence
    })
    return { ...record, evidence }
  })
  if (toMark.size === 0) return records

  for (const [code, passages] of toMark) markPassages(passages, code)
  const now = new Map(useDocumentStore.getState().sources.map((s) => [s.guid, s]))
  const unmarked = new Set([...toMark.values()].flat())
  return records.map((r) => ({
    ...r,
    evidence: r.evidence.map((e) => {
      if (!unmarked.has(e)) return e
      const here = now.get(e.sourceGuid)
      const selection = here && placeOf(e, [here])?.selection
      return selection ? { ...e, selectionGuid: selection.guid } : e
    })
  }))
}

/** Reports that came with the other copy keep showing the records of a type
 *  that was joined with one here. */
function repointReports(typeJoin: ReadonlyMap<string, string>): void {
  if (typeJoin.size === 0) return
  const saved = useProjectStore.getState().savedAnalyses ?? []
  let changed = false
  const next = saved.map((a) => {
    const items = (a.config as { items?: unknown } | undefined)?.items
    if (!Array.isArray(items) || !items.some((i) => i?.kind === 'record-table' && typeJoin.has(i.typeGuid))) return a
    changed = true
    return { ...a, config: { ...a.config, items: items.map((i) => (i?.kind === 'record-table' ? { ...i, typeGuid: typeJoin.get(i.typeGuid) ?? i.typeGuid } : i)) } }
  })
  if (changed) useProjectStore.getState().setSavedAnalyses(next as typeof saved)
}
