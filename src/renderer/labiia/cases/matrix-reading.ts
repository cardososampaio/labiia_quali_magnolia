/**
 * The part of the documents a Framework Matrix reads. Opened from a table
 * that leaves out the moderator, or some questions of a survey, the matrix
 * goes on leaving them out: otherwise its cells would bring passages that the
 * table didn't count.
 */
import type { AnalysisInitData, SurveyEntityRef } from '../../models/types'
import type { DocumentFilterState } from '../../utils/document-graph'
import type { CellScope } from '../../utils/narrow-query'
import { t } from '../../i18n'
import { describeCaseFilter, wiredCaseBoxes } from './describe'

export type MatrixReading = Partial<Pick<DocumentFilterState, 'tagGuids' | 'tagExcludeGuids' | 'questionScope' | 'respondentScope' | 'caseScope' | 'graph'>>

/** What a table's filter leaves out inside its documents; undefined when it
 *  only chooses which documents there are, which the rows already say. */
export function readingOf(filter: DocumentFilterState, data: Pick<AnalysisInitData, 'sources'>): MatrixReading | undefined {
  const out: MatrixReading = {}
  if (wiredCaseBoxes(filter.graph).length > 0) out.graph = filter.graph
  else if (!filter.graph && filter.caseScope) out.caseScope = filter.caseScope
  if (filter.questionScope?.length) out.questionScope = filter.questionScope
  if (filter.respondentScope?.length) out.respondentScope = filter.respondentScope
  // Characteristics leave out part of a document only in a survey.
  if (data.sources.some((s) => s.sourceType === 'survey')) {
    if (filter.tagGuids?.length) out.tagGuids = filter.tagGuids
    if (filter.tagExcludeGuids?.length) out.tagExcludeGuids = filter.tagExcludeGuids
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** "Lê só parte dos documentos: nas falas de Ana", above the matrix and in the report. */
export function readingNote(reading: MatrixReading | undefined, data: Pick<AnalysisInitData, 'labiia' | 'tags' | 'categories'>): string {
  if (!reading) return ''
  const parts = [
    describeCaseFilter(reading, { labiia: data.labiia, tags: data.tags, categories: data.categories }),
    reading.questionScope?.length ? t('survey.questionCount', { count: reading.questionScope.length }) : '',
    reading.respondentScope?.length ? t('survey.respondentCount', { count: reading.respondentScope.length }) : '',
    reading.tagGuids?.length || reading.tagExcludeGuids?.length ? t('labiia.cases.matrix.byCharacteristic') : ''
  ].filter(Boolean)
  return parts.length > 0 ? t('labiia.cases.matrix.partial', { what: parts.join(' · ') }) : t('labiia.cases.matrix.partialPlain')
}

/** Both limits: a survey only one of them names keeps that one's list. Null
 *  when they leave nothing of a survey that both name. */
function bothRefs(a: SurveyEntityRef[] | undefined, b: SurveyEntityRef[] | undefined): SurveyEntityRef[] | null {
  const inB = new Map<string, Set<string>>()
  for (const r of b ?? []) inB.set(r.sourceGuid, (inB.get(r.sourceGuid) ?? new Set()).add(r.id))
  const inA = new Set((a ?? []).map((r) => r.sourceGuid))
  const kept = (a ?? []).filter((r) => inB.get(r.sourceGuid)?.has(r.id) ?? true)
  const left = new Set(kept.map((r) => r.sourceGuid))
  if ([...inA].some((g) => !left.has(g))) return null
  return [...kept, ...(b ?? []).filter((r) => !inA.has(r.sourceGuid))]
}

/** What a click on a cell looks for, within what the matrix reads. Null when nothing is left. */
export function withinReading(scope: CellScope | undefined, reading: CellScope | undefined): { cellScope?: CellScope } | null {
  if (!reading?.filter) return scope ? { cellScope: scope } : {}
  const respondentScope = bothRefs(scope?.filter?.respondentScope, reading.filter.respondentScope)
  const questionScope = bothRefs(scope?.filter?.questionScope, reading.filter.questionScope)
  if (!respondentScope || !questionScope) return null
  const { respondentScope: _r, questionScope: _q, ...rest } = reading.filter
  return {
    cellScope: {
      ...scope,
      filter: { ...rest, ...(respondentScope.length ? { respondentScope } : {}), ...(questionScope.length ? { questionScope } : {}) }
    }
  }
}
