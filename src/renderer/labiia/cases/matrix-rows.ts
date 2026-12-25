/**
 * Rows of the Framework Matrix that are cases: one participant, or the
 * participants that have a characteristic. The row holds the documents they
 * are heard in and, of them, only what they say, so a summary is written from
 * that person's speech and never from what others say in the same document.
 *
 * A row keeps its summaries under the case itself, so the same participant in
 * two groups shares them, and renaming the case doesn't lose them.
 */
import type { AnalysisInitData } from '../../models/types'
import type { GroupByEntry } from '../../components/Analysis/group-by'
import type { AnalysisColumn } from '../../components/Analysis/survey-grouping'
import type { FrameworkMatrixConfig, RowScope, SummaryData, SummaryRowEntry } from '../../components/Analysis/framework-matrix-model'
import { t } from '../../i18n'
import { listNames } from './describe'
import { casesHeard, limitToCases, scopeOfCases, type CaseScope } from './scope'

/** `sourceGuids`, when set, limits the row to those documents, as in the
 *  other groups. `kept`: see SummaryRowEntry. */
export type CaseRowEntry =
  | { kind: 'case'; codeGuid: string; name?: string; sourceGuids?: string[] }
  | { kind: 'caseTag'; tagGuid: string; name?: string; kept?: string[]; sourceGuids?: string[] }
  | { kind: 'caseCategory'; categoryGuid: string; name?: string; kept?: string[]; sourceGuids?: string[] }

type CaseGroupEntry = Exclude<CaseRowEntry, { kind: 'case' }>

const CASE = 'case:'

/** Apart from the keys of the same characteristic given to documents, whose rows read whole documents. */
export function caseRowKey(e: CaseRowEntry): string {
  switch (e.kind) {
    case 'case': return CASE + e.codeGuid
    case 'caseTag': return `casetag:${e.tagGuid}`
    case 'caseCategory': return `casecat:${e.categoryGuid}`
  }
}

export const isCaseRow = (e: SummaryRowEntry): e is CaseRowEntry => e.kind === 'case' || e.kind === 'caseTag' || e.kind === 'caseCategory'

export const caseOfKey = (rowKey: string): string | undefined => (rowKey.startsWith(CASE) ? rowKey.slice(CASE.length) : undefined)

// ── Who is heard where ────────────────────────────────────────────────

const heardIndexes = new WeakMap<SummaryData, Map<string, string[]>>()

/** The documents each case is heard in, in the project's order. */
function documentsOfCases(data: SummaryData): Map<string, string[]> {
  const known = heardIndexes.get(data)
  if (known) return known
  const index = new Map<string, string[]>()
  for (const s of data.sources) {
    for (const c of casesHeard(data, s.guid)) {
      const list = index.get(c)
      if (list) list.push(s.guid)
      else index.set(c, [s.guid])
    }
  }
  heardIndexes.set(data, index)
  return index
}

function documentsOf(data: SummaryData, caseGuid: string, limit: string[] | undefined): string[] {
  const documents = documentsOfCases(data).get(caseGuid) ?? []
  if (!limit) return documents
  const allowed = new Set(limit)
  return documents.filter((g) => allowed.has(g))
}

function scopeOf(data: SummaryData, cases: string[], limit: string[] | undefined): RowScope {
  const heard = new Set(cases.flatMap((c) => documentsOf(data, c, limit)))
  const docs = data.sources.filter((s) => heard.has(s.guid)).map((s) => s.guid)
  return { docs, respondents: [], questions: [], caseScope: scopeOfCases(data.labiia, cases, docs) }
}

// ── Rows ──────────────────────────────────────────────────────────────

export interface CaseLeaf {
  key: string
  label: string
  /** The documents the case is heard in, to go back to them from a summary. */
  detail?: string
  icon: 'case'
  scope: RowScope
  missing?: boolean
}

/** One case. Deleted from the project, it stays with its summaries, and says so. */
export function caseLeaf(data: SummaryData, codeGuid: string, limit?: string[], fallback?: string): CaseLeaf {
  const name = data.labiia?.cases.find((c) => c.codeGuid === codeGuid)?.name
  const scope = scopeOf(data, name === undefined ? [] : [codeGuid], limit)
  const names = new Map(data.sources.map((s) => [s.guid, s.name]))
  return {
    key: CASE + codeGuid,
    label: name ?? fallback ?? t('labiia.cases.matrix.deletedCase'),
    detail: scope.docs.length > 0 ? listNames(scope.docs.map((g) => names.get(g) ?? '')) : undefined,
    icon: 'case',
    scope,
    missing: name === undefined
  }
}

/** The cases with a characteristic that are heard in the documents, and those
 *  no longer heard in them that have something written. */
function casesWith(data: SummaryData, tagGuid: string, limit: string[] | undefined, written: (rowKey: string) => boolean): string[] {
  const members = new Set(data.labiia?.codeTagMembers[tagGuid] ?? [])
  return (data.labiia?.cases ?? [])
    .map((c) => c.codeGuid)
    .filter((c) => members.has(c) && (documentsOf(data, c, limit).length > 0 || written(CASE + c)))
}

export interface CaseGroup {
  label: string
  icon: 'tag' | 'category'
  missing: boolean
  scope: RowScope
  leaves: CaseLeaf[]
  /** Of a whole characteristic: a group for each of its values. */
  values?: { key: string; label: string; scope: RowScope; leaves: CaseLeaf[] }[]
}

export function caseGroup(data: SummaryData, entry: CaseGroupEntry, written: (rowKey: string) => boolean = () => false): CaseGroup {
  const limit = entry.sourceGuids
  const valueOf = (tagGuid: string) => {
    const cases = casesWith(data, tagGuid, limit, written)
    return { cases, scope: scopeOf(data, cases, limit), leaves: cases.map((c) => caseLeaf(data, c, limit)) }
  }
  if (entry.kind === 'caseTag') {
    const tag = data.tags.find((x) => x.guid === entry.tagGuid)
    const { scope, leaves } = valueOf(entry.tagGuid)
    return { label: tag ? tag.value || tag.name : entry.name ?? t('framework.deletedTag'), icon: 'tag', missing: !tag, scope, leaves }
  }
  const category = data.categories.find((c) => c.guid === entry.categoryGuid)
  const values = data.tags.filter((x) => x.categoryGuid === entry.categoryGuid).flatMap((x) => {
    const key = caseRowKey({ kind: 'caseTag', tagGuid: x.guid })
    const value = valueOf(x.guid)
    return value.cases.length > 0 || written(key) ? [{ key, label: x.value || x.name, ...value }] : []
  })
  const cases = [...new Set(values.flatMap((v) => v.cases))]
  return {
    label: category?.name ?? entry.name ?? t('framework.deletedCategory'),
    icon: 'category', missing: !category,
    scope: scopeOf(data, cases, limit),
    leaves: cases.map((c) => caseLeaf(data, c, limit)),
    values
  }
}

// ── Where the rows come from ──────────────────────────────────────────

/** The row that reads what a column of cases counts; none for a subtotal. */
export function caseRowOfColumn(col: AnalysisColumn, data: Pick<AnalysisInitData, 'categories'>, limit: { sourceGuids?: string[] }): CaseRowEntry | undefined {
  const [kind, guid, last] = col.id.split(':')
  if (kind === 'case') return { kind: 'case', codeGuid: guid, name: col.label, ...limit }
  if (kind === 'tag') return { kind: 'caseTag', tagGuid: guid, name: col.label, ...limit }
  if (kind === 'case-cat' && last !== 'subtotal') {
    return { kind: 'caseCategory', categoryGuid: guid, name: data.categories.find((c) => c.guid === guid)?.name, ...limit }
  }
  return undefined
}

/** The rows of a choice in "Cases ▾", or of a drop. `dropped`: the cases dragged; every case heard when not given. */
export function caseRowsFor(entry: GroupByEntry, data: SummaryData, dropped?: string[]): CaseRowEntry[] {
  if (entry.kind === 'caseCategory') return [{ kind: 'caseCategory', categoryGuid: entry.categoryGuid, name: entry.name }]
  if (entry.kind === 'tag') {
    // A characteristic documents have too is of documents, as in the tables by characteristic.
    const elsewhere = !!data.tagMembers[entry.tagGuid]?.length || !!data.respondentTagMembers?.[entry.tagGuid]?.length || !!data.questionTagMembers?.[entry.tagGuid]?.length
    const tag = data.tags.find((x) => x.guid === entry.tagGuid)
    return !elsewhere && casesWith(data, entry.tagGuid, undefined, () => false).length > 0
      ? [{ kind: 'caseTag', tagGuid: entry.tagGuid, name: tag ? tag.value || tag.name : entry.name }] : []
  }
  if (entry.kind !== 'cases') return []
  const chosen = dropped && new Set(dropped)
  return (data.labiia?.cases ?? [])
    .filter((c) => (chosen ? chosen.has(c.codeGuid) : documentsOfCases(data).has(c.codeGuid)))
    .map((c) => ({ kind: 'case', codeGuid: c.codeGuid, name: c.name }))
}

/** The matrix with the cases that became others (`join`: old → the one that
 *  stays) under their new one. Summaries already written under the one that
 *  stays are never replaced: the matrix is then left as it is, and the row of
 *  the case that is gone goes on showing its own. */
export function matrixWithJoinedCases(config: FrameworkMatrixConfig, join: ReadonlyMap<string, string>): FrameworkMatrixConfig {
  const keyOf = (rowKey: string): string => {
    const into = join.get(caseOfKey(rowKey) ?? '')
    return into ? CASE + into : rowKey
  }
  const summaries: Record<string, string> = {}
  let changed = false
  for (const [key, text] of Object.entries(config.summaries ?? {})) {
    const cut = key.lastIndexOf('|')
    const next = keyOf(key.slice(0, cut)) + key.slice(cut)
    if (next in summaries && summaries[next].trim() && text.trim()) return config
    changed ||= next !== key
    if (text.trim() || !(next in summaries)) summaries[next] = text
  }
  const seen = new Set<string>()
  const rows = (config.rows ?? []).flatMap((row): SummaryRowEntry[] => {
    if (row.kind === 'case') {
      const codeGuid = join.get(row.codeGuid) ?? row.codeGuid
      changed ||= codeGuid !== row.codeGuid
      if (seen.has(codeGuid)) return []
      seen.add(codeGuid)
      return [codeGuid === row.codeGuid ? row : { ...row, codeGuid }]
    }
    if ((row.kind === 'caseTag' || row.kind === 'caseCategory') && row.kept?.some((k) => keyOf(k) !== k)) {
      changed = true
      return [{ ...row, kept: [...new Set(row.kept.map(keyOf))] }]
    }
    return [row]
  })
  return changed ? { ...config, rows, summaries } : config
}

// ── Counting ──────────────────────────────────────────────────────────

const lastRead = new WeakMap<object, { scope: CaseScope; said: AnalysisInitData }>()

/** `data` cut to what the cases of a row say. A row is counted once for each
 *  code, one after the other, so the last cut is kept. */
export function saidInRow(data: Partial<AnalysisInitData>, scope: CaseScope): AnalysisInitData {
  const known = lastRead.get(data)
  if (known?.scope === scope) return known.said
  const said = limitToCases(data as AnalysisInitData, scope)
  lastRead.set(data, { scope, said })
  return said
}
