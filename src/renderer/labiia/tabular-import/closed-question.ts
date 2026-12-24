/**
 * Turning a closed question of a survey into an attribute, so its answers
 * group and filter like any characteristic. The question stays in the survey.
 */
import type { SurveyData, SurveyFormatData, TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { cleanCellText } from '../../utils/survey/cell-text'
import { assignMany, valueKey, type Assignment } from '../attributes/subjects'
import { recordEvent } from '../state/edit'
import { labiiaData } from '../state/store'
import { canEditProject, ensureAttributes, type WantedAttribute } from './attributes'
import { uniqueNamer } from './model'
import { booleanSpellings, detectDecimal, hasLeadingZero, looksNumeric, normalizeNumber } from './values'

function surveyOf(source: TextSource | undefined): SurveyData | undefined {
  return (source?.formatData as SurveyFormatData | undefined)?.survey
}

/** The survey source a question belongs to. */
export function surveyOfQuestion(questionId: string): { source: TextSource; survey: SurveyData } | undefined {
  for (const source of useDocumentStore.getState().sources) {
    const survey = source.sourceType === 'survey' ? surveyOf(source) : undefined
    if (survey?.questions.some((q) => q.id === questionId)) return { source, survey }
  }
  return undefined
}

/** The attribute a question's answers make, and each respondent's values. */
export function questionValues(survey: SurveyData, questionId: string): { attribute: WantedAttribute; values: { id: string; value: string }[] } | null {
  const question = survey.questions.find((q) => q.id === questionId)
  if (!question || question.type === 'open-ended') return null
  const many = question.type === 'multi-select'
  const values = survey.respondents.flatMap((r) => {
    const answer = r.answers[questionId]
    return (Array.isArray(answer) ? answer : [answer ?? '']).flatMap((a) => {
      const value = cleanCellText(a)
      return value ? [{ id: r.id, value }] : []
    })
  })
  const texts = values.map((v) => v.value)
  const numeric = !many && texts.length > 0 && !texts.some(hasLeadingZero)
    && (question.type === 'numeric' || texts.every(looksNumeric))
  const spellings = many || numeric ? undefined : booleanSpellings(texts)
  if (numeric) {
    const decimal = detectDecimal(texts, '.')
    for (const v of values) v.value = normalizeNumber(v.value, decimal) ?? v.value
  }
  return {
    attribute: {
      name: question.text,
      type: numeric ? 'numeric' : 'list',
      cardinality: many ? 'many' : 'one',
      ...(spellings ? { boolean: spellings } : {})
    },
    values
  }
}

export interface Converted {
  attributeName: string
  respondents: number
  values: number
}

/** Null when there is nothing to convert or the project can't be changed. */
export function turnQuestionIntoAttribute(sourceGuid: string, questionId: string): Converted | null {
  const survey = surveyOf(useDocumentStore.getState().sources.find((s) => s.guid === sourceGuid))
  const made = survey && questionValues(survey, questionId)
  if (!made || made.values.length === 0 || !canEditProject()) return null
  const { attribute, values } = made

  // An attribute that keeps one value can't take several answers: those get
  // one of their own.
  const categories = useTagStore.getState().categories
  const meta = labiiaData().attributeMeta
  const taken = attribute.cardinality === 'many'
    ? categories.filter((c) => meta[c.guid]?.cardinality === 'one').map((c) => c.name)
    : []
  const name = uniqueNamer(taken)(attribute.name)
  const known = categories.find((c) => valueKey(c.name) === valueKey(name))
  const [guid] = ensureAttributes([{ ...attribute, name }])

  assignMany(values.map(({ id, value }): Assignment => ({ ref: { kind: 'respondent', sourceGuid, id }, categoryGuid: guid, value })))
  useProjectStore.getState().markDirty()
  const respondents = new Set(values.map((v) => v.id)).size
  recordEvent({
    scope: 'attribute',
    action: 'from-question',
    target: { guid, name: known?.name ?? name },
    counts: { respondents, values: values.length }
  })
  return { attributeName: known?.name ?? name, respondents, values: values.length }
}
