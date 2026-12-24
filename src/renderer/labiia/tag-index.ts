/**
 * The characteristics of each document, respondent and question, looked up
 * instead of searched for row by row: with thousands of rows, searching every
 * tag's members for each one takes seconds. Kept with the tags array (the
 * store replaces it on every change).
 */
import type { QDASet } from '../models/types'

interface TagIndex {
  document: (sourceGuid: string) => QDASet[]
  respondent: (sourceGuid: string, id: string) => QDASet[]
  question: (sourceGuid: string, id: string) => QDASet[]
}

const NONE: QDASet[] = []
const kept = new WeakMap<QDASet[], TagIndex>()

export function tagIndex(tags: QDASet[]): TagIndex {
  let out = kept.get(tags)
  if (out) return out
  const documents = new Map<string, QDASet[]>()
  const respondents = new Map<string, QDASet[]>()
  const questions = new Map<string, QDASet[]>()
  // In the order of the tags, each once per subject, as filtering them gave.
  const add = (map: Map<string, QDASet[]>, key: string, tag: QDASet): void => {
    const list = map.get(key)
    if (!list) map.set(key, [tag])
    else if (list[list.length - 1] !== tag) list.push(tag)
  }
  for (const tag of tags) {
    for (const g of tag.memberSourceGuids) add(documents, g, tag)
    for (const m of tag.memberSurveyRespondents ?? []) add(respondents, `${m.sourceGuid}\u0000${m.id}`, tag)
    for (const m of tag.memberSurveyQuestions ?? []) add(questions, `${m.sourceGuid}\u0000${m.id}`, tag)
  }
  out = {
    document: (sourceGuid) => documents.get(sourceGuid) ?? NONE,
    respondent: (sourceGuid, id) => respondents.get(`${sourceGuid}\u0000${id}`) ?? NONE,
    question: (sourceGuid, id) => questions.get(`${sourceGuid}\u0000${id}`) ?? NONE
  }
  kept.set(tags, out)
  return out
}
