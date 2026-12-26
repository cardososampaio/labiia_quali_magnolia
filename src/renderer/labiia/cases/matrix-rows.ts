/**
 * Rows of the Framework Matrix that are people: a case, with what it says in
 * every document; the cases with one value of a characteristic; and the
 * cases of a whole characteristic, value by value.
 *
 * A row covers exactly what the column of the same cases covers in the
 * analyses (scope.ts), so a number does not change on the way from a
 * crosstab to the matrix, and a click brings the passages it counts.
 *
 * A summary belongs to the case, by its guid: renaming it changes nothing.
 * When cases are merged, the one that stays remembers the others
 * (`mergedFrom`) and its row shows, apart, what had been written for them.
 * Nothing is moved, so undoing the merge brings each text back to its row.
 */
import type { AnalysisInitData } from '../../models/types'
import type { DisplayRow, FrameworkMatrixConfig, GroupKind, RowScope, SummaryRowEntry } from '../../components/Analysis/framework-matrix-model'
import type { AnalysisColumn } from '../../components/Analysis/survey-grouping'
import type { AnalysisCase, LabiiaAnalysisData } from '../system-codes/analysis-data'
import type { PlainTextSelection } from '../../models/types'
import { t } from '../../i18n'
import { casesHeard, scopeOfCases, scopeOfColumns, speakersByDocument } from './scope'
import { Reach } from './reach'

export type CaseRowEntry =
  /** `sourceGuids`: only these documents, when the crosstab it came from left
   *  others out. `byDocument`: a row for each document under the case's. */
  | { kind: 'case'; caseGuid: string; name?: string; sourceGuids?: string[]; byDocument?: boolean; kept?: string[] }
  /** `only`: these cases, each in these documents, for the same reason. */
  | { kind: 'caseTag'; tagGuid: string; name?: string; kept?: string[]; only?: Record<string, string[]> }
  | { kind: 'caseCategory'; categoryGuid: string; name?: string; kept?: string[]; only?: Record<string, string[]> }

type Data = Pick<AnalysisInitData, 'sources' | 'tags' | 'categories' | 'labiia'>
/** `cited`: cells with cited passages, which count as written even without a text. */
type Texts = Pick<FrameworkMatrixConfig, 'codeGuids' | 'summaries'> & { cited?: ReadonlySet<string> }

export const isCaseEntry = (e: SummaryRowEntry): e is CaseRowEntry => e.kind === 'case' || e.kind === 'caseTag' || e.kind === 'caseCategory'

const caseKey = (caseGuid: string): string => `case:${caseGuid}`
const caseInDocumentKey = (caseGuid: string, sourceGuid: string): string => `case-doc:${caseGuid}:${sourceGuid}`

export function caseEntryKey(e: CaseRowEntry): string {
  if (e.kind === 'case') return caseKey(e.caseGuid)
  return e.kind === 'caseTag' ? `case-tag:${e.tagGuid}` : `case-category:${e.categoryGuid}`
}

// ── The cases, and where each is heard ────────────────────────────────

interface People {
  byGuid: Map<string, AnalysisCase>
  /** A case merged into another → the one that stayed. */
  became: Map<string, string>
  /** Names more than one case has: their rows need something else to be told apart. */
  shared: Set<string>
  documents: Map<string, string[]>
}

const known = new WeakMap<LabiiaAnalysisData, People>()
const NO_ONE: People = { byGuid: new Map(), became: new Map(), shared: new Set(), documents: new Map() }

function peopleOf(labiia: LabiiaAnalysisData | undefined): People {
  if (!labiia) return NO_ONE
  const found = known.get(labiia)
  if (found) return found
  const names = new Set<string>()
  const people: People = { byGuid: new Map(), became: new Map(), shared: new Set(), documents: new Map() }
  for (const c of labiia.cases) {
    people.byGuid.set(c.codeGuid, c)
    if (names.has(c.name)) people.shared.add(c.name)
    names.add(c.name)
    for (const g of c.mergedFrom ?? []) people.became.set(g, c.codeGuid)
  }
  for (const [g, { cases }] of speakersByDocument(labiia)) {
    for (const c of cases) {
      const list = people.documents.get(c)
      if (list) list.push(g)
      else people.documents.set(c, [g])
    }
  }
  known.set(labiia, people)
  return people
}

/** The case a guid stands for today. One that exists is itself, even if an
 *  undone merge once made it part of another. */
const currentCase = (people: People, guid: string): string => (people.byGuid.has(guid) ? guid : people.became.get(guid) ?? guid)

/** The row a key stands for today (see `mergedFrom`). */
function currentKey(people: People, key: string): string {
  const [kind, guid, ...rest] = key.split(':')
  if (kind === 'case') return caseKey(currentCase(people, guid))
  return kind === 'case-doc' ? caseInDocumentKey(currentCase(people, guid), rest.join(':')) : key
}

export function sameRow(data: Data, a: string, b: string): boolean {
  const people = peopleOf(data.labiia)
  return a === b || currentKey(people, a) === currentKey(people, b)
}

/**
 * The entries as they are shown: one whose case became part of another shows
 * that other, once, and `null` stands in the place of the ones that repeat
 * it. The entries themselves are kept as they are.
 */
export function shownEntries(data: Data, rows: SummaryRowEntry[]): (SummaryRowEntry | null)[] {
  if (!rows.some((e) => e.kind === 'case')) return rows
  const people = peopleOf(data.labiia)
  const at = new Map<string, number>()
  const out: (SummaryRowEntry | null)[] = []
  rows.forEach((e, i) => {
    if (e.kind !== 'case') { out.push(e); return }
    const caseGuid = currentCase(people, e.caseGuid)
    const first = at.get(caseGuid)
    if (first === undefined) {
      at.set(caseGuid, i)
      out.push(caseGuid === e.caseGuid ? e : { ...e, caseGuid })
      return
    }
    const there = out[first] as Extract<CaseRowEntry, { kind: 'case' }>
    out[first] = {
      ...there,
      byDocument: there.byDocument || e.byDocument,
      sourceGuids: there.sourceGuids && e.sourceGuids ? [...new Set([...there.sourceGuids, ...e.sourceGuids])] : undefined,
      kept: [...new Set([...there.kept ?? [], ...e.kept ?? []])]
    }
    out.push(null)
  })
  return out
}

// ── Rows ──────────────────────────────────────────────────────────────

type Leaf = Pick<DisplayRow, 'key' | 'label' | 'detail' | 'icon' | 'missing' | 'scope' | 'absorbed'>

const NOTHING: RowScope = { docs: [], respondents: [], questions: [] }

const hasText = (texts: Texts, key: string): boolean => texts.codeGuids.some((c) => (texts.summaries[`${key}|${c}`] ?? '').trim() !== '' || !!texts.cited?.has(`${key}|${c}`))

function scopeOf(data: Data, caseGuid: string, docs: string[]): RowScope {
  return docs.length === 0 ? NOTHING : { ...NOTHING, docs, caseScope: scopeOfCases(data.labiia, [caseGuid], docs) }
}

function heardIn(data: Data, people: People, caseGuid: string, limit?: string[]): string[] {
  const heard = new Set(people.documents.get(caseGuid))
  const allowed = limit && new Set(limit)
  return data.sources.map((s) => s.guid).filter((g) => heard.has(g) && (!allowed || allowed.has(g)))
}

/** The keys under which texts of cases merged into this one are kept, when there are any. */
function absorbedKeys(people: People, caseGuid: string, texts: Texts, keyOf: (guid: string) => string): string[] | undefined {
  const keys = (people.byGuid.get(caseGuid)?.mergedFrom ?? []).filter((g) => !people.byGuid.has(g)).map(keyOf).filter((k) => hasText(texts, k))
  return keys.length > 0 ? keys : undefined
}

function caseLeaf(data: Data, people: People, texts: Texts, caseGuid: string, limit?: string[], name?: string): Leaf {
  const info = people.byGuid.get(caseGuid)
  const label = info?.name ?? name ?? t('labiia.cases.matrix.deletedCase')
  return {
    key: caseKey(caseGuid),
    label,
    detail: info && people.shared.has(info.name) && info.aliases.length > 0 ? info.aliases.join(', ') : undefined,
    icon: 'case',
    missing: !info,
    scope: scopeOf(data, caseGuid, info ? heardIn(data, people, caseGuid, limit) : []),
    absorbed: absorbedKeys(people, caseGuid, texts, caseKey)
  }
}

function documentLeaf(data: Data, people: People, texts: Texts, caseGuid: string, sourceGuid: string): Leaf {
  const name = data.sources.find((s) => s.guid === sourceGuid)?.name
  const heard = people.documents.get(caseGuid)?.includes(sourceGuid)
  return {
    key: caseInDocumentKey(caseGuid, sourceGuid),
    label: name ?? t('framework.deletedDocument'),
    icon: 'doc',
    missing: name === undefined,
    scope: scopeOf(data, caseGuid, name !== undefined && heard ? [sourceGuid] : []),
    absorbed: absorbedKeys(people, caseGuid, texts, (g) => caseInDocumentKey(g, sourceGuid))
  }
}

/** What several rows cover together: a passage of two of them, once. */
function together(leaves: Leaf[]): RowScope {
  const docs = [...new Set(leaves.flatMap((l) => l.scope.docs))]
  return { ...NOTHING, docs, caseScope: scopeOfColumns(leaves.map((l) => ({ sourceGuids: l.scope.docs, caseScope: l.scope.caseScope }))) }
}

/** The cases with a value, in the order of the project. */
function casesWith(data: Data, tagGuid: string, only?: Record<string, string[]>): string[] {
  const members = new Set(data.labiia?.codeTagMembers[tagGuid] ?? [])
  return (data.labiia?.cases ?? []).map((c) => c.codeGuid).filter((g) => members.has(g) && (!only || only[g]))
}

const valuesOf = (data: Data, categoryGuid: string): Data['tags'] => data.tags.filter((x) => x.categoryGuid === categoryGuid)

/** The rows under an entry that a text written now would be remembered in. */
export function liveCaseKeys(data: Data, entry: CaseRowEntry): string[] {
  const people = peopleOf(data.labiia)
  if (entry.kind === 'case') {
    const guid = currentCase(people, entry.caseGuid)
    return heardIn(data, people, guid, entry.sourceGuids).map((g) => caseInDocumentKey(guid, g))
  }
  const tags = entry.kind === 'caseTag' ? [entry.tagGuid] : valuesOf(data, entry.categoryGuid).map((x) => x.guid)
  return tags.flatMap((g) => casesWith(data, g, entry.only)).map(caseKey)
}

/** The display rows of one entry, given as `shownEntries` has it. */
export function caseEntryRows(data: Data, entry: CaseRowEntry, entryIndex: number, texts: Texts, collapsed: ReadonlySet<string>): DisplayRow[] {
  const people = peopleOf(data.labiia)
  const key = caseEntryKey(entry)
  const top = { path: key, key, depth: 0, entryIndex }
  const under = (path: string, depth: number, leaves: Leaf[], orphanOf?: GroupKind): DisplayRow[] =>
    leaves.map((l) => ({ ...l, path: `${path}/${l.key}`, depth, isGroup: false, ...(orphanOf ? { orphanOf } : {}) }))

  /** Rows with text that the group no longer has. */
  const leftBehind = (live: Set<string>): string[] =>
    [...new Set((entry.kept ?? []).filter((k) => hasText(texts, k)).map((k) => currentKey(people, k)))].filter((k) => !live.has(k))

  if (entry.kind === 'case') {
    const own = caseLeaf(data, people, texts, entry.caseGuid, entry.sourceGuids, entry.name)
    const documents = heardIn(data, people, entry.caseGuid, entry.sourceGuids)
    const keys = new Set(documents.map((g) => caseInDocumentKey(entry.caseGuid, g)))
    const gone = leftBehind(keys).map((k) => documentLeaf(data, people, texts, entry.caseGuid, k.split(':').slice(2).join(':')))
    // With the documents put away, one that something was written about stays.
    const shown = documents.map((g) => documentLeaf(data, people, texts, entry.caseGuid, g))
      .filter((l) => entry.byDocument || l.absorbed || hasText(texts, l.key))
    if (shown.length === 0 && gone.length === 0) return [{ ...own, ...top, isGroup: !!entry.byDocument, ...(entry.byDocument ? { memberCount: 0 } : {}) }]
    return [
      { ...own, ...top, isGroup: true, memberCount: documents.length },
      ...(collapsed.has(key) ? [] : [...under(key, 1, shown), ...under(key, 1, gone, 'case')])
    ]
  }

  const leavesOf = (tagGuid: string): Leaf[] => casesWith(data, tagGuid, entry.only).map((g) => caseLeaf(data, people, texts, g, entry.only?.[g]))
  const orphans = (leaves: Leaf[]): Leaf[] =>
    leftBehind(new Set(leaves.map((l) => l.key))).map((k) => caseLeaf(data, people, texts, k.slice('case:'.length)))

  if (entry.kind === 'caseTag') {
    const tag = data.tags.find((x) => x.guid === entry.tagGuid)
    const leaves = leavesOf(entry.tagGuid)
    return [
      { ...top, label: tag ? (tag.value || tag.name) : (entry.name ?? t('framework.deletedTag')), icon: 'tag', isGroup: true, memberCount: leaves.length, missing: !tag, scope: together(leaves) },
      ...(collapsed.has(key) ? [] : [...under(key, 1, leaves), ...under(key, 1, orphans(leaves), 'caseTag')])
    ]
  }

  const category = data.categories.find((c) => c.guid === entry.categoryGuid)
  const values = valuesOf(data, entry.categoryGuid).map((tag) => ({ tag, leaves: leavesOf(tag.guid) })).filter((v) => v.leaves.length > 0)
  const all = values.flatMap((v) => v.leaves)
  return [
    {
      ...top, label: category?.name ?? entry.name ?? t('framework.deletedCategory'), icon: 'category', isGroup: true,
      memberCount: new Set(all.map((l) => l.key)).size, missing: !category, scope: together(all)
    },
    ...(collapsed.has(key) ? [] : [
      ...values.flatMap(({ tag, leaves }): DisplayRow[] => {
        const valueKey = `case-tag:${tag.guid}`
        const path = `${key}/${valueKey}`
        return [
          { path, key: valueKey, depth: 1, label: tag.value || tag.name, icon: 'tag', isGroup: true, memberCount: leaves.length, scope: together(leaves) },
          ...(collapsed.has(path) ? [] : under(path, 2, leaves))
        ]
      }),
      ...under(key, 1, orphans(all), 'caseCategory')
    ])
  ]
}

// ── Counting ──────────────────────────────────────────────────────────

export interface CodedPassage { sourceGuid: string; selection: PlainTextSelection }

const covered = new WeakMap<RowScope, { from: AnalysisInitData['sourceSelections']; passages: CodedPassage[] }>()

/** The coded passages a row of cases covers, each once. */
export function passagesSaid(data: Pick<AnalysisInitData, 'sourceSelections' | 'labiia'>, scope: RowScope): CodedPassage[] {
  const before = covered.get(scope)
  if (before && before.from === data.sourceSelections) return before.passages
  const passages = scope.docs.flatMap((g) => {
    const limit = scope.caseScope?.[g]
    const all = (data.sourceSelections[g] ?? []).map((selection) => ({ sourceGuid: g, selection }))
    if (!limit) return all
    const reach = Reach.of(data.labiia?.caseSelections[g] ?? [], limit)
    return all.filter((p) => reach.has(p.selection))
  })
  covered.set(scope, { from: data.sourceSelections, passages })
  return passages
}

// ── What a cell says ──────────────────────────────────────────────────

/** Texts written for cases that later became this row's, in the order they were merged. */
export function absorbedTexts(summaries: Record<string, string>, row: Pick<DisplayRow, 'absorbed'>, codeGuid: string): { key: string; text: string }[] {
  return (row.absorbed ?? []).map((k) => ({ key: `${k}|${codeGuid}`, text: summaries[`${k}|${codeGuid}`] ?? '' })).filter((x) => x.text.trim() !== '')
}

/** The whole text of a cell, for a report or a spreadsheet. */
export function cellText(summaries: Record<string, string>, row: Pick<DisplayRow, 'key' | 'absorbed'>, codeGuid: string): string {
  return [summaries[`${row.key}|${codeGuid}`] ?? '', ...absorbedTexts(summaries, row, codeGuid).map((x) => x.text)].filter((x) => x !== '').join('\n')
}

/** Whether a saved matrix has a row, or a text, of a case. */
export function namedByMatrix(saved: readonly { toolType: string; config: unknown }[], caseGuid: string): boolean {
  return saved.some((a) => {
    if (a.toolType !== 'framework-matrix') return false
    const { rows = [], summaries = {} } = (a.config ?? {}) as Partial<FrameworkMatrixConfig>
    return rows.some((r) => r.kind === 'case' && r.caseGuid === caseGuid)
      || Object.keys(summaries).some((k) => k.startsWith(`case:${caseGuid}|`) || k.startsWith(`case-doc:${caseGuid}:`))
  })
}

// ── Adding rows ───────────────────────────────────────────────────────

/** A row for each case of a role. Whoever moderates is asked for apart. */
export function rowsOfCases(data: Data, role: AnalysisCase['role'], byDocument = false): CaseRowEntry[] {
  return (data.labiia?.cases ?? []).filter((c) => c.role === role)
    .map((c) => ({ kind: 'case', caseGuid: c.codeGuid, name: c.name, ...(byDocument ? { byDocument } : {}) }))
}

/** Adds rows of cases; one already there takes the new choice of having its documents or not. */
export function withCaseRows(data: Data, rows: SummaryRowEntry[], fresh: CaseRowEntry[]): SummaryRowEntry[] {
  const people = peopleOf(data.labiia)
  const keyOf = (e: SummaryRowEntry): string | undefined => (isCaseEntry(e) ? currentKey(people, caseEntryKey(e)) : undefined)
  const wanted = new Map(fresh.map((e) => [keyOf(e), e]))
  const there = new Set<string | undefined>()
  const kept = rows.map((e) => {
    const key = keyOf(e)
    const next = key === undefined ? undefined : wanted.get(key)
    if (!next) return e
    there.add(key)
    return e.kind === 'case' && next.kind === 'case' ? { ...e, byDocument: next.byDocument } : e
  })
  return [...kept, ...fresh.filter((e) => !there.has(keyOf(e)))]
}

/**
 * The rows for the case columns of a crosstab: the same cases, each with the
 * documents it was counted in. `whole`: the project's cases without the
 * crosstab's filter. Subtotals have no row, and a characteristic is one entry.
 */
export function rowsOfCaseColumns(columns: AnalysisColumn[], data: AnalysisInitData, whole: LabiiaAnalysisData | undefined): Map<string, CaseRowEntry> {
  const everywhere = peopleOf(whole)
  const countedIn = (cols: AnalysisColumn[]): Record<string, string[]> => {
    const out: Record<string, string[]> = {}
    for (const col of cols) {
      for (const g of col.sourceGuids) {
        const heard = new Set(casesHeard(data, g))
        for (const c of col.caseScope?.[g]?.cases ?? []) if (heard.has(c) && !out[c]?.includes(g)) (out[c] ??= []).push(g)
      }
    }
    return out
  }
  /** Nothing to say when every case is there with every document it speaks in. */
  const leftOut = (counted: Record<string, string[]>, cases: string[]): boolean =>
    cases.some((c) => (everywhere.documents.get(c) ?? []).length !== (counted[c]?.length ?? 0))

  const rows = new Map<string, CaseRowEntry>()
  for (const col of columns) {
    if (!col.caseScope || col.isSubtotal) continue
    const [kind, guid] = col.id.split(':')
    if (kind === 'case') {
      const counted = countedIn([col])
      rows.set(col.id, { kind: 'case', caseGuid: guid, name: col.label, ...(leftOut(counted, [guid]) ? { sourceGuids: counted[guid] ?? [] } : {}) })
    } else if (kind === 'tag') {
      const counted = countedIn([col])
      rows.set(col.id, { kind: 'caseTag', tagGuid: guid, name: col.label, ...(leftOut(counted, whole?.codeTagMembers[guid] ?? []) ? { only: counted } : {}) })
    } else if (kind === 'case-cat') {
      const band = columns.filter((c) => !c.isSubtotal && c.id.startsWith(`case-cat:${guid}:`))
      if (band[0] !== col) continue
      const counted = countedIn(band)
      const members = valuesOf(data, guid).flatMap((x) => whole?.codeTagMembers[x.guid] ?? [])
      rows.set(col.id, {
        kind: 'caseCategory', categoryGuid: guid, name: data.categories.find((c) => c.guid === guid)?.name, ...(leftOut(counted, members) ? { only: counted } : {})
      })
    }
  }
  return rows
}
