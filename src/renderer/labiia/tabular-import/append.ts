/**
 * Adding the rows of a file to a survey already in the project. Columns are
 * matched by their headers; the records there keep their ids, so their
 * characteristics and codings stay where they are.
 */
import type { SurveyData, SurveyQuestion, SurveyRespondent } from '../../models/types'
import { valueKey } from '../attributes/subjects'
import type { ImportPlan } from './model'

export interface Appended {
  survey: SurveyData
  /** For each incoming record, where it is now in the survey; -1 when it was left out. */
  positions: number[]
  added: number
  replaced: number
  skipped: number
  /** Left as they were although "replace" was asked: their answers are coded. */
  keptCoded: number
}

/** A key per column by its headers; the second column with the same headers as
 *  an earlier one is another column, not that one again. */
function headerKeys(columns: SurveyData['columns']): string[] {
  const seen = new Map<string, number>()
  return columns.map((c) => {
    const key = `${valueKey(c.cleanHeader)}\u0000${valueKey(c.cleanSubhead)}`
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return `${key}\u0000${n}`
  })
}

export function appendSurvey(
  existing: SurveyData,
  incoming: SurveyData,
  duplicates: ImportPlan['duplicates'],
  codedRespondentIds: ReadonlySet<string>,
  /** The column of the file that tells rows apart. */
  identifier?: number
): Appended {
  const columns = [...existing.columns]
  const existingKeys = headerKeys(existing.columns)
  const columnByKey = new Map(existing.columns.map((c, i) => [existingKeys[i], c.id]))
  const incomingKeys = headerKeys(incoming.columns)
  /** Incoming column id → the column it is in the survey. */
  const columnId = new Map<string, string>()
  incoming.columns.forEach((c, i) => {
    const found = columnByKey.get(incomingKeys[i])
    if (found) columnId.set(c.id, found)
    else {
      columnId.set(c.id, c.id)
      columns.push({ ...c, index: columns.length })
    }
  })

  const questions = [...existing.questions]
  const questionOfColumn = new Map<string, number>()
  questions.forEach((q, i) => q.columns.forEach((c) => questionOfColumn.set(c.columnId, i)))
  const questionId = new Map<string, string>()
  for (const q of incoming.questions) {
    const at = q.columns.map((c) => questionOfColumn.get(columnId.get(c.columnId)!)).find((i) => i !== undefined)
    if (at === undefined) {
      const added: SurveyQuestion = { ...q, columns: q.columns.map((c) => ({ ...c, columnId: columnId.get(c.columnId)! })) }
      questionOfColumn.set(added.columns[0].columnId, questions.length)
      questionId.set(q.id, q.id)
      questions.push(added)
      continue
    }
    const target = questions[at]
    questionId.set(q.id, target.id)
    // New options of a multiple-choice question join it.
    const known = new Set(target.columns.map((c) => c.columnId))
    const extra = q.columns.map((c) => ({ ...c, columnId: columnId.get(c.columnId)! })).filter((c) => !known.has(c.columnId))
    if (target.type === 'multi-select' && extra.length) questions[at] = { ...target, columns: [...target.columns, ...extra] }
  }

  const respondents = [...existing.respondents]
  // The identifier can be only a column of the file (an "ID" kept as record
  // data, or a plain question in the table already there), not the record's id.
  const idColumn = incoming.columns.find((c) => c.index === identifier)?.id
  const idThere = idColumn ? columnId.get(idColumn)! : undefined
  const questionThere = existing.questions.find((q) => q.columns.some((c) => c.columnId === idThere))
  const byIdentifier = new Map<string, number>()
  respondents.forEach((r, i) => {
    const answer = questionThere ? r.answers[questionThere.id] : undefined
    const id = (idThere && r.metadata[idThere]) || (typeof answer === 'string' && answer) || r.rawRespondentId
    if (id) byIdentifier.set(valueKey(id), i)
  })
  let added = 0
  let replaced = 0
  let skipped = 0
  let keptCoded = 0
  const positions = incoming.respondents.map((r): number => {
    const moved: SurveyRespondent = {
      ...r,
      metadata: Object.fromEntries(Object.entries(r.metadata).map(([id, v]) => [columnId.get(id) ?? id, v])),
      answers: Object.fromEntries(Object.entries(r.answers).map(([id, v]) => [questionId.get(id) ?? id, v]))
    }
    const id = r.rawRespondentId || (idColumn ? r.metadata[idColumn] : undefined)
    const at = id && duplicates !== 'add' ? byIdentifier.get(valueKey(id)) : undefined
    if (at === undefined) {
      added++
      return respondents.push(moved) - 1
    }
    if (duplicates === 'skip') {
      skipped++
      return -1
    }
    // A coding is a place in the text of an answer: new text would move it.
    if (codedRespondentIds.has(respondents[at].id)) {
      keptCoded++
      return -1
    }
    replaced++
    const before = respondents[at]
    // Without a name in the file, the new record is only called by its id or
    // position: the person keeps the name they had.
    const unnamed = !r.rawRespondentId || r.displayName === r.rawRespondentId
    const rawRespondentId = r.rawRespondentId ?? before.rawRespondentId
    respondents[at] = {
      ...moved,
      id: before.id,
      displayName: unnamed ? before.displayName : moved.displayName,
      ...(rawRespondentId ? { rawRespondentId } : {}),
      metadata: { ...before.metadata, ...moved.metadata },
      answers: { ...before.answers, ...moved.answers }
    }
    return at
  })

  return {
    survey: {
      ...existing,
      columns,
      questions,
      metadataColumnIds: columns.filter((c) => c.type === 'metadata').map((c) => c.id),
      respondents
    },
    positions,
    added,
    replaced,
    skipped,
    keptCoded
  }
}
