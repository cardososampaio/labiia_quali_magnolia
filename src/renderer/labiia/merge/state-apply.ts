/**
 * Applying what was approved of another copy's cases, records and relations
 * (see state-diff.ts).
 *
 * Whatever an approved item needs comes with it: a record brings its type,
 * the case it is about and the passages that support it; a coding of a case
 * brings the case. Otherwise the project would point at things it doesn't
 * have, and a case's passages would count as the researcher's codings.
 */
import type { Code } from '../../models/types'
import type { ApplyPlan } from '../../utils/project-diff-apply'
import { anchorKey } from '../../utils/project-diff'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { SYSTEM_ROOT_GUID, systemFamilies, type SystemFamily } from '../system-codes'
import { ensureRoot } from '../system-codes/roots'
import { editLabiia, recordEvent } from '../state/edit'
import { labiiaData } from '../state/store'
import { linkKey, type CaseInfo, type EvidenceRef, type ExtractionRecord, type Link, type LinkEnd, type RecordType, type SubjectRef } from '../state/model'
import { codesDeleted } from '../attributes/code-references'
import { subjectKeyPointedAt } from '../attributes/subjects'
import { addCodes, codeGuidsOf, moveCodes, removeCodes } from './code-tree'
import { NO_INFO, familyEntries, type CaseEntry, type StateComparison, type StateDiffItem } from './state-diff'

export interface StatePlan {
  comparison: StateComparison
  /** The approved items. */
  items: StateDiffItem[]
  /** Cases of theirs to keep apart from the one here with the same name. */
  apart: ReadonlySet<string>
}

/** The case here that takes the place of each case of theirs joined with it. */
function joinedCases({ comparison, apart }: StatePlan): Map<string, string> {
  return new Map(comparison.items.flatMap((i) => (i.sameNameAs && !apart.has(i.guid) ? [[i.guid, i.sameNameAs.guid] as const] : [])))
}

/** The plan as it applies to this copy: codings and characteristics of a
 *  joined case are the case's here, and the evidence of approved records is
 *  among the codings to add. */
export function prepareStateMerge(plan: ApplyPlan): ApplyPlan {
  const state = plan.labiia
  if (!state) return plan
  const { comparison } = state
  const joined = joinedCases(state)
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
  const joined = joinedCases(state)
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

  // Records and relations, pointing at what this copy has.
  const subject = (about: SubjectRef): SubjectRef =>
    about.kind === 'case' ? { kind: 'case', codeGuid: joined.get(about.codeGuid) ?? about.codeGuid } : { ...about, sourceGuid: source(about.sourceGuid) }
  const broughtRecords = of('records').filter(bringing).map((i): ExtractionRecord => {
    const r = i.theirs as ExtractionRecord
    return { ...r, ...(r.about ? { about: subject(r.about) } : {}), evidence: r.evidence.map((e) => evidenceHere(e, comparison, source)) }
  })
  const end = (e: LinkEnd): LinkEnd => (e.kind === 'case' ? { ...e, guid: joined.get(e.guid) ?? e.guid } : e)
  const broughtLinks = of('links').filter(bringing).map((i): Link => {
    const l = i.theirs as Link
    return { ...l, from: end(l.from), to: end(l.to), ...(l.evidence ? { evidence: evidenceHere(l.evidence, comparison, source) } : {}) }
  })

  // The types: approved, or used by an approved record.
  const usedTypes = new Set(broughtRecords.map((r) => r.typeGuid))
  const ownTypes = new Set(labiiaData().recordTypes.map((t) => t.guid))
  const approvedTypes = new Set(of('recordTypes').filter(bringing).map((i) => i.guid))
  const used = usedCodes()
  const broughtTypes = theirs.data.recordTypes.filter((t) =>
    approvedTypes.has(t.guid) || (!ownTypes.has(t.guid) && (usedTypes.has(t.guid) || used.has(t.codeGuid))))

  // The cases: approved, coded in what came, or that something approved is about.
  const caseItems = new Map(of('cases').filter(bringing).map((i) => [i.guid, i]))
  const theirCases = familyEntries('cases', theirs.codes)
  const needed = new Set([
    ...caseItems.keys(), ...used,
    ...broughtRecords.flatMap((r) => (r.about?.kind === 'case' ? [r.about.codeGuid] : [])),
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
  for (const t of broughtTypes) patches.set(t.codeGuid, { name: t.name })
  if (patches.size > 0) {
    const patched = (list: Code[]): Code[] => list.map((c) => ({ ...c, ...patches.get(c.guid), children: patched(c.children) }))
    useCodeStore.setState((s) => ({ codes: moveCodes(patched(s.codes), moves) }))
  }

  const codes = codeGuidsOf(useCodeStore.getState().codes)
  const sources = new Set(useDocumentStore.getState().sources.map((s) => s.guid))
  const categories = new Set(useTagStore.getState().categories.map((c) => c.guid))
  const wholeHere = (info: CaseInfo): string[] => info.wholeSourceGuids.map(source).filter((g) => sources.has(g))

  editLabiia((d) => {
    const cases = { ...d.cases }
    for (const [guid] of [...newCases, ...[...caseItems].filter(([, i]) => i.bucket === 'bothDiffer')]) {
      const info = theirs.data.cases[guid] ?? NO_INFO(guid)
      cases[guid] = { ...info, wholeSourceGuids: wholeHere(info) }
    }
    for (const [guid, here] of joined) {
      // Joined because it was approved, or because its passages came.
      if (!caseItems.has(guid) && !used.has(here)) continue
      const own = cases[here] ?? NO_INFO(here)
      const their = theirs.data.cases[guid] ?? NO_INFO(guid)
      cases[here] = { ...own, aliases: union(own.aliases, their.aliases), wholeSourceGuids: union(own.wholeSourceGuids, wholeHere(their)) }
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
    const came = new Set([...plan.codes.filter(bringing).map((i) => i.guid), ...newCases.map(([g]) => g), ...broughtTypes.map((t) => t.codeGuid)])
    const sensitive = theirs.data.redaction.sensitiveCodeGuids.filter((g) => came.has(g) && codes.has(g))

    const tables = { ...d.tables }
    for (const item of plan.sources) {
      if (item.bucket === 'onlyTheirs' && theirs.data.tables[item.guid]) tables[item.guid] = theirs.data.tables[item.guid]
    }

    const goneRecords = new Set(of('records').filter((i) => !bringing(i)).map((i) => i.guid))
    const records = spliced(d.records.filter((r) => !goneRecords.has(r.guid) && !goneTypes.has(r.typeGuid)), broughtRecords)

    const exists = (e: LinkEnd): boolean => (e.kind === 'category' ? categories : codes).has(e.guid)
    const goneLinks = new Set(of('links').filter((i) => !bringing(i)).map((i) => i.guid))
    const seen = new Set<string>()
    const links = spliced(d.links.filter((l) => !goneLinks.has(l.guid)), broughtLinks.filter((l) => exists(l.from) && exists(l.to)))
      .filter((l) => { const k = linkKey(l); if (seen.has(k)) return false; seen.add(k); return true })
    const linkTypes = [...d.linkTypes, ...theirs.data.linkTypes.filter((t) =>
      links.some((l) => l.typeGuid === t.guid) && !d.linkTypes.some((x) => x.guid === t.guid))]

    const next = {
      cases, attributeMeta, tables, records, links, linkTypes,
      recordTypes: spliced<RecordType>(d.recordTypes.filter((t) => !goneTypes.has(t.guid)), broughtTypes),
      redaction: { ...d.redaction, sensitiveCodeGuids: union(d.redaction.sensitiveCodeGuids, sensitive) }
    }
    // Only the parts that changed, so a merge without any leaves the project as it was.
    return Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(d[k as keyof typeof next])))
  })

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

/** Their evidence, pointing at the passage here: the same one, or the one at
 *  the same place. When there is neither it keeps the words, which is what
 *  the record rests on. */
function evidenceHere(e: EvidenceRef, comparison: StateComparison, source: (guid: string) => string): EvidenceRef {
  const sourceGuid = source(e.sourceGuid)
  const selections = useDocumentStore.getState().sources.find((s) => s.guid === sourceGuid)?.selections ?? []
  if (selections.some((s) => s.guid === e.selectionGuid)) return { ...e, sourceGuid }
  const theirs = comparison.theirs.sources.find((s) => s.guid === e.sourceGuid)?.selections.find((s) => s.guid === e.selectionGuid)
  const at = theirs ? anchorKey(theirs)
    : e.start !== undefined && e.end !== undefined ? anchorKey({ guid: '', startPosition: e.start, endPosition: e.end, surveyCell: e.surveyCell, codings: [] }) : null
  const here = comparison.differentText.has(e.sourceGuid) || !at ? undefined : selections.find((s) => anchorKey(s) === at)
  return { ...e, sourceGuid, selectionGuid: here?.guid ?? e.selectionGuid }
}
