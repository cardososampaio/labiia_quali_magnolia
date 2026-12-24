/**
 * What the survey viewer looks up for each cell and respondent, indexed once
 * instead of searched for every one of them: a spreadsheet can have 25,000
 * rows and thousands of codings. Each index is kept with the array it was
 * made from (the stores replace their arrays, they don't change them).
 */
import type { Memo, PlainTextSelection, Quote, SurveyData, SurveyQuestion } from '../models/types'

const cellKey = (respondentId: string, questionId: string): string => `${respondentId}\u0000${questionId}`

function byCell<T>(items: readonly T[], keyOf: (item: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    if (key === null) continue
    const list = out.get(key)
    if (list) list.push(item)
    else out.set(key, [item])
  }
  return out
}

/** An index of an array, made when first asked for. */
function kept<T extends object, V>(cache: WeakMap<T, V>, from: T, make: () => V): V {
  let out = cache.get(from)
  if (out === undefined) cache.set(from, (out = make()))
  return out
}

const selectionIndex = new WeakMap<PlainTextSelection[], Map<string, PlainTextSelection[]>>()

/** The passages of one cell, in the order of the document's. */
export function selectionsForCell(all: PlainTextSelection[], respondentId: string, questionId: string): PlainTextSelection[] {
  const index = kept(selectionIndex, all, () => byCell(all, (s) => (s.surveyCell ? cellKey(s.surveyCell.respondentId, s.surveyCell.questionId) : null)))
  return index.get(cellKey(respondentId, questionId)) ?? []
}

const memoIndex = new WeakMap<Memo[], Map<string, Memo[]>>()

/** The memos on passages of one cell. */
export function memosForCell(memos: Memo[], sourceGuid: string, respondentId: string, questionId: string): Memo[] {
  const index = kept(memoIndex, memos, () => byCell(memos, (m) =>
    m.type === 'content' && m.surveyCell ? `${m.sourceGuid}\u0000${cellKey(m.surveyCell.respondentId, m.surveyCell.questionId)}` : null))
  return index.get(`${sourceGuid}\u0000${cellKey(respondentId, questionId)}`) ?? []
}

const quoteIndex = new WeakMap<Quote[], Map<string, Quote[]>>()

/** The quotes of one cell, as the text view draws them. */
export function quoteRangesForCell(quotes: Quote[], sourceGuid: string, respondentId: string, questionId: string): { guid: string; startCp: number; endCp: number }[] {
  const index = kept(quoteIndex, quotes, () => byCell(quotes, (q) =>
    q.surveyCell ? `${q.sourceGuid}\u0000${cellKey(q.surveyCell.respondentId, q.surveyCell.questionId)}` : null))
  return (index.get(`${sourceGuid}\u0000${cellKey(respondentId, questionId)}`) ?? [])
    .map((q) => ({ guid: q.guid, startCp: q.startPosition, endCp: q.endPosition }))
}

const positions = new WeakMap<SurveyData['respondents'], Map<string, number>>()

/** Where a respondent is in the survey, from 0. */
export function respondentIndex(survey: SurveyData, respondentId: string): number | undefined {
  return kept(positions, survey.respondents, () => new Map(survey.respondents.map((r, i) => [r.id, i]))).get(respondentId)
}

/** `compute(survey, question)`, worked out once while both stay as they are:
 *  statistics that read every respondent. */
export function keptBySurvey<V>(compute: (survey: SurveyData, question: SurveyQuestion) => V): (survey: SurveyData, question: SurveyQuestion) => V {
  const cache = new WeakMap<SurveyData, WeakMap<SurveyQuestion, { value: V }>>()
  return (survey, question) => {
    const byQuestion = kept(cache, survey, () => new WeakMap<SurveyQuestion, { value: V }>())
    return kept(byQuestion, question, () => ({ value: compute(survey, question) })).value
  }
}
