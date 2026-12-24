/**
 * Putting an import into the project. Everything is written in one go, so it
 * is one Undo step, and documents are added all at once: one at a time would
 * copy the whole project once per row.
 */
import type { SurveyData, SurveyFormatData, TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { generateGuid } from '../../utils/guid'
import { assignMany, setManyValues, subjectKey, type Assignment, type SubjectRef } from '../attributes/subjects'
import { editLabiia, recordEvent } from '../state/edit'
import type { LexicalUnitOfTable } from '../state/model'
import { canEditProject, ensureAttributes } from './attributes'
import { appendSurvey, type Appended } from './append'
import { uniqueNamer, type ImportOutcome, type ImportPlan } from './model'

export interface CommitOptions {
  /** The folder the file was dropped on. */
  folderGuid?: string
  lexicalUnit?: LexicalUnitOfTable
  /** A survey source the rows are added to. */
  appendTo?: string
  /** The grid as CSV: what a new survey source keeps as its original. */
  csv: string
}

export interface Committed {
  /** The survey source, or the new documents. */
  sourceGuids: string[]
  appended?: Appended
}

function codedRespondents(source: TextSource): Set<string> {
  // A passage without codes still holds a place in the text (a memo, a quote).
  return new Set(source.selections.flatMap((s) => (s.surveyCell ? [s.surveyCell.respondentId] : [])))
}

function addDocuments(documents: NonNullable<ImportOutcome['documents']>, folderName: string, parentGuid: string | null): string[] {
  const ds = useDocumentStore.getState()
  const taken = ds.folders.filter((f) => f.parentGuid === parentGuid).map((f) => f.name)
  const folder = ds.addFolder(uniqueNamer(taken)(folderName), parentGuid)
  const user = useProjectStore.getState().creatingUserGUID
  const now = new Date().toISOString()
  const sources: TextSource[] = documents.map((d) => ({
    guid: generateGuid(),
    name: d.name,
    creatingUser: user,
    creationDateTime: now,
    modifyingUser: user,
    modifiedDateTime: now,
    selections: []
  }))
  useDocumentStore.setState((s) => {
    const sourceContents = { ...s.sourceContents }
    const sourceFolder = { ...s.sourceFolder }
    sources.forEach((source, i) => {
      sourceContents[source.guid] = documents[i].content
      sourceFolder[source.guid] = folder
    })
    return { sources: s.sources.concat(sources), sourceContents, sourceFolder }
  })
  return sources.map((s) => s.guid)
}

/** Null when the project can't be changed. */
export function commitImport(outcome: ImportOutcome, plan: ImportPlan, options: CommitOptions): Committed | null {
  if (!canEditProject()) return null
  const ds = useDocumentStore.getState()
  let sourceGuids: string[] = []
  let refs: (SubjectRef | undefined)[] = []
  let appended: Appended | undefined
  let name = plan.name
  let survey: SurveyData | undefined = outcome.survey

  if (survey) {
    const target = options.appendTo ? ds.sources.find((s) => s.guid === options.appendTo && s.sourceType === 'survey') : undefined
    const format = target?.formatData as SurveyFormatData | undefined
    let guid: string
    if (target && format?.survey) {
      appended = appendSurvey(format.survey, survey, plan.duplicates, codedRespondents(target), outcome.identifier)
      guid = target.guid
      name = target.name
      const formatData: SurveyFormatData = { ...format, survey: appended.survey }
      useDocumentStore.setState((s) => ({
        sources: s.sources.map((x) => (x.guid === guid ? { ...x, formatData, modifiedDateTime: new Date().toISOString() } : x))
      }))
      const records = appended.survey.respondents
      refs = appended.positions.map((at) => (at < 0 ? undefined : { kind: 'respondent', sourceGuid: guid, id: records[at].id }))
    } else {
      const formatData: SurveyFormatData = { survey, rawCsv: options.csv }
      guid = ds.addSource(survey.name, options.csv, 'survey', formatData)
      if (options.folderGuid) useDocumentStore.getState().moveSourceToFolder(guid, options.folderGuid)
      refs = survey.respondents.map((r) => ({ kind: 'respondent', sourceGuid: guid, id: r.id }))
    }
    sourceGuids = [guid]
    const unit = options.lexicalUnit
    if (unit) editLabiia((d) => ({ tables: { ...d.tables, [guid]: { lexicalUnit: unit } } }))
  } else if (outcome.documents?.length) {
    sourceGuids = addDocuments(outcome.documents, plan.name, options.folderGuid ?? null)
    refs = sourceGuids.map((sourceGuid) => ({ kind: 'document', sourceGuid }))
  }

  const guids = ensureAttributes(outcome.attributes)
  const assignments: Assignment[] = []
  for (const a of outcome.assignments) {
    const ref = refs[a.item]
    if (ref) assignments.push({ ref, categoryGuid: guids[a.attribute], value: a.value })
  }
  // A replaced row takes the place of the values it brings again, also where
  // an attribute takes several. An empty cell takes nothing away.
  if (appended && plan.duplicates === 'replace') {
    const values = new Map<string, { ref: SubjectRef; categoryGuid: string; values: string[] }>()
    for (const { ref, categoryGuid, value } of assignments) {
      const key = `${categoryGuid} ${subjectKey(ref)}`
      const entry = values.get(key)
      if (entry) entry.values.push(value)
      else values.set(key, { ref, categoryGuid, values: [value] })
    }
    setManyValues([...values.values()])
  } else assignMany(assignments)

  useProjectStore.getState().markDirty()
  recordEvent({
    scope: 'import',
    origin: 'import',
    action: appended ? 'table-append' : outcome.survey ? 'table' : 'documents',
    target: { ...(sourceGuids.length === 1 ? { guid: sourceGuids[0] } : {}), name },
    counts: {
      rows: outcome.counts.rows,
      items: appended ? appended.added + appended.replaced : outcome.counts.items,
      attributes: outcome.attributes.length
    }
  })
  return { sourceGuids, ...(appended ? { appended } : {}) }
}
