/**
 * The columns of an analysis grouped by case: one for each case, or one for
 * each value of a characteristic of cases. A column holds the documents its
 * cases are heard in, and of them only what they say, so its counts, its
 * percentages and the passages behind a number are all theirs.
 */
import type { AnalysisInitData } from '../../models/types'
import type { AnalysisColumn } from '../../components/Analysis/survey-grouping'
import type { GroupByEntry, GroupedHeader } from '../../components/Analysis/group-by'
import { t } from '../../i18n'
import { casesHeard, scopeOfCases } from './scope'

/** The column of one characteristic: what the cases that have it say.
 *  Undefined when no case heard in these documents has it. */
export function caseValueColumn(
  tagGuid: string,
  data: Pick<AnalysisInitData, 'labiia' | 'caseLimits' | 'tags' | 'categories'>,
  sourceGuids: string[]
): AnalysisColumn | undefined {
  const tag = data.tags.find((x) => x.guid === tagGuid)
  const theirs = new Set(data.labiia?.codeTagMembers[tagGuid] ?? [])
  if (!tag || theirs.size === 0) return undefined
  const documents = sourceGuids.filter((g) => casesHeard(data, g).some((c) => theirs.has(c)))
  if (documents.length === 0) return undefined
  return { id: `tag:${tagGuid}`, label: tag.value || tag.name, sourceGuids: documents, caseScope: scopeOfCases(data.labiia, [...theirs], documents) }
}

type CaseEntry = Extract<GroupByEntry, { kind: 'cases' | 'caseCategory' }>

export function caseColumns(
  entry: CaseEntry,
  data: Pick<AnalysisInitData, 'labiia' | 'caseLimits' | 'tags' | 'categories'>,
  sourceGuids: string[],
  includeSubtotals: boolean
): { columns: AnalysisColumn[]; headers: GroupedHeader[] } {
  const heard = new Map<string, string[]>()
  for (const g of sourceGuids) for (const c of casesHeard(data, g)) heard.set(c, [...(heard.get(c) ?? []), g])
  const column = (id: string, label: string, cases: string[], isSubtotal?: boolean): AnalysisColumn => {
    const inOrder = new Set(cases.flatMap((c) => heard.get(c) ?? []))
    const documents = sourceGuids.filter((g) => inOrder.has(g))
    return { id, label, sourceGuids: documents, caseScope: scopeOfCases(data.labiia, cases, documents), ...(isSubtotal ? { isSubtotal } : {}) }
  }

  let id: string
  let title: string
  const columns: AnalysisColumn[] = []
  const covered: string[] = []
  if (entry.kind === 'cases') {
    id = 'cases'
    title = t('labiia.cases.title')
    for (const c of data.labiia?.cases ?? []) {
      if (!heard.has(c.codeGuid)) continue
      columns.push(column(`case:${c.codeGuid}`, c.name, [c.codeGuid]))
      covered.push(c.codeGuid)
    }
  } else {
    const category = data.categories.find((c) => c.guid === entry.categoryGuid)
    if (!category) return { columns: [], headers: [] }
    id = `case-cat:${category.guid}`
    title = category.name
    for (const tag of data.tags) {
      if (tag.categoryGuid !== category.guid) continue
      const cases = (data.labiia?.codeTagMembers[tag.guid] ?? []).filter((c) => heard.has(c))
      if (cases.length === 0) continue
      columns.push(column(`${id}:${tag.guid}`, tag.value || tag.name, cases))
      covered.push(...cases)
    }
  }
  if (columns.length === 0) return { columns, headers: [] }
  if (includeSubtotals) columns.push(column(`${id}:subtotal`, t('analysis.subtotal'), [...new Set(covered)], true))
  return { columns, headers: [{ id, label: title, span: columns.length }] }
}
