/**
 * What grouping by case offers, and what a Total over columns of cases
 * covers.
 */
import type { AnalysisInitData } from '../../models/types'
import { bothScopes, scopeOfColumns, type CaseScope } from './scope'

/** The characteristic categories with a value on some case. */
export function caseCategories(data: Pick<AnalysisInitData, 'labiia' | 'tags' | 'categories'>): { guid: string; name: string }[] {
  const labiia = data.labiia
  if (!labiia?.cases.length) return []
  const cases = new Set(labiia.cases.map((c) => c.codeGuid))
  const used = new Set(data.tags.filter((t) => labiia.codeTagMembers[t.guid]?.some((g) => cases.has(g))).map((t) => t.categoryGuid))
  return data.categories.filter((c) => used.has(c.guid)).map((c) => ({ guid: c.guid, name: c.name }))
}

/**
 * A Total beside columns of cases counts what the columns count and nothing
 * else: a click on it must not bring what a moderator or an unassigned
 * speaker said. Undefined when no column is of cases, where the Total is
 * over whole documents.
 */
export function totalOfCaseColumns(
  columns: { sourceGuids: string[]; caseScope?: CaseScope; isSubtotal?: boolean }[]
): { sourceGuids: string[]; caseScope?: CaseScope } | undefined {
  const own = columns.filter((c) => !c.isSubtotal)
  if (!own.some((c) => c.caseScope)) return undefined
  return { sourceGuids: [...new Set(own.flatMap((c) => c.sourceGuids))], caseScope: scopeOfColumns(own) }
}

/**
 * A column of cases, for the results of a query that itself reads only some
 * cases: it counts what both do, which is what a click on it runs.
 */
export function columnForQuery<C extends { caseScope?: CaseScope }>(column: C, queryScope: CaseScope | undefined): C {
  return column.caseScope && queryScope ? { ...column, caseScope: bothScopes(column.caseScope, queryScope) } : column
}

/** Whether a document is read whole somewhere in a grid. Where only cases'
 *  speech is read, percentages are over that speech, and no estimated size of
 *  the document enters them. */
export function readWhole(
  data: Pick<AnalysisInitData, 'caseCuts'>,
  columns: { sourceGuids: string[]; caseScope?: CaseScope }[],
  guid: string
): boolean {
  return !data.caseCuts?.[guid]
    && (!columns.some((c) => c.caseScope?.[guid]) || columns.some((c) => !c.caseScope && c.sourceGuids.includes(guid)))
}
