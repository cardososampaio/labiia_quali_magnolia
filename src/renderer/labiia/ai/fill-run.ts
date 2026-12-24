/**
 * "Fill with AI": the values of chosen attributes, or the fields of a record,
 * read from each subject's text by the connected AI service and handed to the
 * AI Assistance Viewer as proposals.
 *
 * - One model call per subject, or one per part of a long text; the parts'
 *   answers are joined. Nothing but the model's reply comes back: every value
 *   is checked here, and every quote looked for in the text that was sent.
 * - Only what is empty is asked for, unless the person says otherwise; a
 *   value that would replace another shows the one there.
 * - What the text does not say is proposed as "not stated" only when every
 *   part was read and none says it.
 * - Everything sent goes through the project's mask.
 */
import { t } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import type { SurveyFormatData, TextSource } from '../../models/types'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { buildCellText } from '../../utils/survey/cell-text'
import { codepointSlice } from '../../utils/unicode'
import { locateQuote, type AiChange } from '../../utils/ai/tools'
import {
  CANNOT_APPLY, attributeKind, fieldKind, findQuote, readAnswer, sameFieldValue, sameValues,
  type FillKind, type FillProblem, type FillQuote, type RecordFill, type SentPiece
} from '../../utils/ai/fill'
import { createValueIndex } from '../attributes/attribute-grid-model'
import { subjectKey, valueKey } from '../attributes/subjects'
import { createSubjectNames } from '../records/subject-names'
import { projectAiMask } from '../redaction'
import { onlyHidden, type AiMask } from '../redaction/ai'
import type { FieldValue, SubjectRef } from '../state/model'
import { labiiaData } from '../state/store'
import { systemCodes } from '../system-codes'
import { buildUnits } from '../units'
import type { AnalysisLanguage } from './analysis-language'
import { projectKey } from './ai-project-state'
import { deliver } from './deliver'
import { FILL_WORDS } from './fill-prompts'
import { roughTokens, type SendSize, type SentDocument } from './send-preview'
import type { ModelConfig } from './types'

/** Code points of text in one call; a longer text goes in parts. */
export const PART_CHARS = 24000
const MAX_SYSTEM = 20000
/** Stops a run whose service keeps failing. */
const MAX_FAILED_CALLS = 3
const REPLY_TOKENS_PER_FIELD = 60

export type FillTargets =
  | { kind: 'attributes'; subjects: SubjectRef[]; categoryGuids: string[] }
  | { kind: 'records'; typeGuid: string; sourceGuids: string[] }

interface AskedField {
  id: string
  guid: string
  /** As sent: masked. */
  name: string
  kind: FillKind
  instruction: string
  /** The options as sent, and each back to what the project has. */
  sentOptions: string[]
  options: Map<string, string>
  before: string[]
  beforeValue?: FieldValue
  absent: boolean
}

interface Part {
  pieces: SentPiece[]
  text: string
}

export interface FillJob {
  subject: SubjectRef
  /** As the person knows it, and as it is sent. */
  name: string
  sentName: string
  fields: AskedField[]
  parts: Part[]
  recordGuid?: string
}

export interface FillPlan {
  language: AnalysisLanguage
  typeGuid?: string
  typeName: string
  typeDescription: string
  jobs: FillJob[]
  calls: number
  /** Names of subjects with no text to send, and of documents not shared. */
  noText: string[]
  withheld: string[]
  /** Attributes or fields with no instruction. */
  noInstruction: string[]
  /** Subjects left out because nothing of theirs is empty. */
  complete: number
  tooLong: boolean
}

const surveyOf = (s: TextSource | undefined) =>
  s?.sourceType === 'survey' ? (s.formatData as SurveyFormatData | undefined)?.survey : undefined

/** A piece cut so that no part of it is longer than one call takes. */
function chunks(piece: SentPiece): SentPiece[] {
  if (piece.sent.length <= PART_CHARS) return [piece]
  const sent = Array.from(piece.sent)
  const original = Array.from(piece.original)
  const out: SentPiece[] = []
  for (let at = 0; at < sent.length;) {
    let end = Math.min(at + PART_CHARS, sent.length)
    if (end < sent.length) {
      let cut = end
      while (cut > at + PART_CHARS / 2 && sent[cut - 1] !== '\n') cut--
      if (sent[cut - 1] === '\n') end = cut
    }
    out.push({ ...piece, start: piece.start + at, original: original.slice(at, end).join(''), sent: sent.slice(at, end).join('') })
    at = end
  }
  return out
}

/** Pieces, each with its heading, gathered into parts. */
function pack(pieces: readonly { piece: SentPiece; head: string }[]): Part[] {
  const parts: Part[] = []
  let size = 0
  for (const { piece, head } of pieces) {
    for (const chunk of chunks(piece)) {
      const block = `### ${head}\n${chunk.sent}`
      if (!parts.length || size + block.length > PART_CHARS) {
        parts.push({ pieces: [], text: '' })
        size = 0
      }
      const part = parts[parts.length - 1]
      part.pieces.push(chunk)
      part.text += (part.text ? '\n\n' : '') + block
      size += block.length + 2
    }
  }
  return parts
}

/** Reads the text of subjects, as it may be sent. */
function reader(mask: AiMask): (ref: SubjectRef) => { piece: SentPiece; head: string }[] {
  const { sources, sourceContents } = useDocumentStore.getState()
  const byGuid = new Map(sources.map((s) => [s.guid, s]))
  const rows = new Map<string, Map<string, { id: string; answers: Record<string, unknown> }>>()
  let caseParts: Map<string, { sourceGuid: string; start: number; end: number; surveyCell?: { respondentId: string; questionId: string } }[]> | undefined

  // The same headings (questions, document names) come back for every subject.
  const heads = new Map<string, string>()
  const sentHead = (head: string): string => {
    let sent = heads.get(head)
    if (sent === undefined) heads.set(head, (sent = mask.free(head)))
    return sent
  }

  const piece = (source: TextSource, original: string, start: number, head: string, surveyCell?: { respondentId: string; questionId: string }) => {
    if (mask.excluded(source.guid) || !original.trim()) return []
    const sent = mask.text({ sourceGuid: source.guid, ...(surveyCell ? { cell: surveyCell } : {}) }, original, start)
    if (onlyHidden(sent)) return []
    return [{ piece: { sourceGuid: source.guid, start, original, sent, ...(surveyCell ? { surveyCell } : {}) }, head: sentHead(head) }]
  }
  const rowsOf = (source: TextSource) => {
    let own = rows.get(source.guid)
    if (!own) rows.set(source.guid, (own = new Map(surveyOf(source)?.respondents.map((r) => [r.id, r]) ?? [])))
    return own
  }
  const cellText = (source: TextSource, respondentId: string, questionId: string): string => {
    const answers = rowsOf(source).get(respondentId)?.answers as Record<string, string | string[] | undefined> | undefined
    const answer = answers?.[questionId]
    return answer === undefined ? '' : buildCellText(answer)
  }
  const answersOf = (source: TextSource, respondentId: string) =>
    (surveyOf(source)?.questions ?? []).flatMap((q) =>
      piece(source, cellText(source, respondentId, q.id), 0, q.text, { respondentId, questionId: q.id }))

  return (ref) => {
    if (ref.kind === 'case') {
      if (!caseParts) {
        // Everything each case says or is, in every document.
        const data = buildAnalysisInitData('word-frequencies')
        const built = buildUnits(data, { unit: 'case', sourceGuids: sources.map((s) => s.guid) })
        caseParts = new Map(built.units.flatMap((u) => (u.subject?.kind === 'case' ? [[u.subject.codeGuid, u.parts] as const] : [])))
      }
      return (caseParts.get(ref.codeGuid) ?? []).flatMap((p) => {
        const source = byGuid.get(p.sourceGuid)
        if (!source) return []
        const whole = p.surveyCell ? cellText(source, p.surveyCell.respondentId, p.surveyCell.questionId) : sourceContents[source.guid] ?? ''
        return piece(source, codepointSlice(whole, p.start, p.end), p.start, source.name, p.surveyCell)
      })
    }
    const source = byGuid.get(ref.sourceGuid)
    if (!source) return []
    if (ref.kind === 'respondent') return answersOf(source, ref.id)
    if (ref.kind !== 'document') return []
    if (surveyOf(source)) return surveyOf(source)!.respondents.flatMap((r) => answersOf(source, r.id))
    return piece(source, sourceContents[source.guid] ?? '', 0, source.name)
  }
}

export function planFill(targets: FillTargets, options: { onlyEmpty: boolean; language: AnalysisLanguage }): FillPlan {
  const mask = projectAiMask()
  const data = labiiaData()
  const { sources } = useDocumentStore.getState()
  const names = createSubjectNames(sources, systemCodes('cases', useCodeStore.getState().codes))
  const read = reader(mask)
  const noInstruction = new Set<string>()
  const noText: string[] = []
  const withheld = new Set<string>()
  const jobs: FillJob[] = []
  let complete = 0

  const asked = (guid: string, name: string, kind: FillKind, instruction: string): Omit<AskedField, 'id' | 'before' | 'absent'> => {
    if (!instruction.trim()) noInstruction.add(name)
    const sentOptions = kind.options.map((o) => mask.free(o))
    const back = new Map<string, string>()
    const twice = new Set<string>()
    kind.options.forEach((o, i) => {
      const key = valueKey(sentOptions[i])
      // Two options that read alike once masked can't be told apart.
      if (back.has(key)) twice.add(key)
      else back.set(key, o)
    })
    for (const key of twice) back.delete(key)
    return { guid, name: mask.free(name), kind, instruction: mask.free(instruction.trim()).replace(/\s+/g, ' '), sentOptions, options: back }
  }

  const add = (subject: SubjectRef, fields: AskedField[], recordGuid?: string): void => {
    const name = names(subject)
    if (name === undefined) return
    if (!fields.length) {
      complete++
      return
    }
    if (subject.kind !== 'case' && mask.excluded(subject.sourceGuid)) {
      withheld.add(sources.find((s) => s.guid === subject.sourceGuid)?.name ?? name)
      return
    }
    const parts = pack(read(subject))
    if (!parts.length) {
      noText.push(name)
      return
    }
    jobs.push({ subject, name, sentName: mask.free(name), fields: fields.map((f, i) => ({ ...f, id: `F${i + 1}` })), parts, ...(recordGuid ? { recordGuid } : {}) })
  }

  let typeName = ''
  let typeDescription = ''
  if (targets.kind === 'attributes') {
    const categories = useTagStore.getState().categories.filter((c) => targets.categoryGuids.includes(c.guid))
    const index = createValueIndex()(useTagStore.getState().tags)
    const prepared = categories.map((c) => {
      const about = data.attributeMeta[c.guid]
      return { category: c, about, field: asked(c.guid, c.name, attributeKind(c, about), about?.description ?? '') }
    })
    for (const subject of targets.subjects) {
      const key = subjectKey(subject)
      const fields = prepared.flatMap(({ category, about, field }): AskedField[] => {
        if (about?.appliesTo?.length && !about.appliesTo.includes(subject.kind)) return []
        const before = index.get(category.guid)?.values.get(key) ?? []
        const absent = about?.absent?.[key]
        if (options.onlyEmpty && (before.length || absent)) return []
        return [{ ...field, id: '', before, absent: absent === 'missing' }]
      })
      add(subject, fields)
    }
  } else {
    const type = data.recordTypes.find((r) => r.guid === targets.typeGuid)
    if (type) {
      typeName = type.name
      typeDescription = type.description ?? ''
      const prepared = type.fields.map((f) => ({ f, field: asked(f.guid, f.name, fieldKind(f), f.description ?? '') }))
      // The first record of this type about each document is the one filled in.
      const existing = new Map<string, (typeof data.records)[number]>()
      for (const r of data.records) {
        if (r.typeGuid === type.guid && r.about?.kind === 'document' && !existing.has(r.about.sourceGuid)) existing.set(r.about.sourceGuid, r)
      }
      for (const sourceGuid of targets.sourceGuids) {
        const record = existing.get(sourceGuid)
        const fields = prepared.flatMap(({ f, field }): AskedField[] => {
          const beforeValue = record?.values[f.guid]
          if (options.onlyEmpty && beforeValue) return []
          return [{ ...field, id: '', before: [], absent: false, ...(beforeValue ? { beforeValue } : {}) }]
        })
        add({ kind: 'document', sourceGuid }, fields, record?.guid)
      }
    }
  }

  const plan: FillPlan = {
    language: options.language,
    ...(targets.kind === 'records' ? { typeGuid: targets.typeGuid } : {}),
    typeName: mask.free(typeName), typeDescription: mask.free(typeDescription), jobs,
    calls: jobs.reduce((n, j) => n + j.parts.length, 0),
    noText, withheld: [...withheld], noInstruction: [...noInstruction], complete, tooLong: false
  }
  plan.tooLong = jobs.some((j) => systemPrompt(plan, j).length > MAX_SYSTEM)
  return plan
}

export function systemPrompt(plan: FillPlan, job: FillJob): string {
  const words = FILL_WORDS[plan.language]
  const lines = job.fields.map((f) => {
    const parts = [f.id, f.name, words.types[f.kind.boolean ? 'boolean' : f.kind.type]]
    if (f.kind.type === 'list') parts.push(`${words.options}: ${f.sentOptions.join('; ')}`)
    if (f.kind.many) parts.push(words.several)
    parts.push(f.instruction ? `${words.instruction}: ${f.instruction}` : words.noInstruction)
    return parts.join(' | ')
  })
  const record = plan.typeGuid ? `\n\n${words.record(plan.typeName, plan.typeDescription)}` : ''
  return `${words.system}${record}\n\n${words.fields}\n${lines.join('\n')}`
}

export function userPrompt(plan: FillPlan, job: FillJob, part: number): string {
  return `${FILL_WORDS[plan.language].about(job.sentName, part + 1, job.parts.length)}\n\n${job.parts[part].text}`
}

export function fillPreview(plan: FillPlan): { instructions: string; documents: SentDocument[]; size: SendSize } {
  const documents: SentDocument[] = []
  let input = 0
  let fields = 0
  plan.jobs.forEach((job, j) => {
    const system = roughTokens(systemPrompt(plan, job))
    job.parts.forEach((_, i) => {
      const text = userPrompt(plan, job, i)
      documents.push({ key: `${j}:${i}`, name: job.parts.length > 1 ? `${job.sentName} (${i + 1}/${job.parts.length})` : job.sentName, text })
      input += system + roughTokens(text)
      fields += job.fields.length
    })
  })
  const range = (min: number, max = min) => ({ min, max })
  return {
    instructions: plan.jobs[0] ? systemPrompt(plan, plan.jobs[0]) : '',
    documents,
    // A reply that can't be read is asked for once more.
    size: { calls: range(plan.calls, plan.calls * 2), input: range(input, input * 2), output: range(fields * REPLY_TOKENS_PER_FIELD, fields * REPLY_TOKENS_PER_FIELD * 2) }
  }
}

export interface Answer {
  values: string[]
  quote: string
}

/** A reply's answers by field, or null for a reply that can't be read. */
export function parseReply(reply: string): Map<string, Answer> | null {
  const from = reply.indexOf('{')
  const to = reply.lastIndexOf('}')
  if (from < 0 || to <= from) return null
  let data: unknown
  try {
    data = JSON.parse(reply.slice(from, to + 1))
  } catch {
    return null
  }
  const list = (data as { fields?: unknown }).fields
  if (!Array.isArray(list)) return null
  const out = new Map<string, Answer>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const e = item as Record<string, unknown>
    if (typeof e.id !== 'string') continue
    const raw = Array.isArray(e.values) ? e.values : e.values === null || e.values === undefined ? [] : [e.values]
    if (raw.some((v) => typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean')) continue
    const values = raw.map((v) => String(v).trim()).filter(Boolean)
    out.set(e.id.trim().toUpperCase(), { values, quote: typeof e.quote === 'string' ? e.quote.trim() : '' })
  }
  return out
}

interface Joined {
  values: string[]
  problem?: FillProblem
  quote?: FillQuote
  unfound?: string
}

/** One field's answer from the replies to a subject's parts: what it says,
 *  "not stated", or nothing when that can't be told. */
function join(field: AskedField, parts: Part[], replies: (Map<string, Answer> | null)[]): Joined | 'notStated' | null {
  const said: { values: string[]; problem?: FillProblem; quote: string; part: number }[] = []
  let unread = false
  replies.forEach((reply, part) => {
    const answer = reply?.get(field.id)
    if (!answer) {
      unread = true
      return
    }
    if (!answer.values.length) return
    const raw = answer.values.map((v) => field.options.get(valueKey(v)) ?? v)
    said.push({ ...readAnswer(field.kind, raw), quote: answer.quote, part })
  })
  if (!said.length) return unread ? null : 'notStated'

  let values = said[0].values
  let problem = said.map((s) => s.problem).find((p) => p && CANNOT_APPLY.has(p)) ?? said.find((s) => s.problem)?.problem
  if (field.kind.many) {
    values = [...new Map(said.flatMap((s) => s.values).map((v) => [valueKey(v), v])).values()]
  } else if (said.some((s) => !sameValues(s.values, values))) {
    problem ??= 'conflict'
  }
  // The quote of the first part that answered, looked for where it was read first.
  const quoted = said.find((s) => s.quote)
  const quote = quoted
    ? findQuote(parts[quoted.part].pieces, quoted.quote, locateQuote) ?? findQuote(parts.flatMap((p) => p.pieces), quoted.quote, locateQuote)
    : null
  if (!quote) problem ??= 'quote'
  return { values, ...(problem ? { problem } : {}), ...(quote ? { quote } : quoted ? { unfound: quoted.quote } : {}) }
}

export interface FillProposals {
  changes: AiChange[]
  notStated: number
  /** Fields with no answer that can be used. */
  unanswered: number
}

/** The proposals a subject's replies make. */
export function proposalsFor(plan: FillPlan, job: FillJob, replies: (Map<string, Answer> | null)[]): FillProposals {
  const out: FillProposals = { changes: [], notStated: 0, unanswered: 0 }
  const fills: RecordFill[] = []
  for (const field of job.fields) {
    const found = join(field, job.parts, replies)
    if (found === null) {
      out.unanswered++
      continue
    }
    const stated = found === 'notStated' ? undefined : found
    if (plan.typeGuid) {
      const value: FieldValue = stated ? { state: 'filled', values: stated.values } : { state: 'missing' }
      // What a record says is never taken back because a text does not say it.
      if (sameFieldValue(field.beforeValue, value) || (!stated && field.beforeValue)) continue
      if (!stated) out.notStated++
      fills.push({
        fieldGuid: field.guid, value, ...(field.beforeValue ? { before: field.beforeValue } : {}),
        ...(stated?.problem ? { problem: stated.problem } : {}), ...(stated?.quote ? { quote: stated.quote } : {}), ...(stated?.unfound ? { unfound: stated.unfound } : {})
      })
      continue
    }
    if (stated ? sameValues(field.before, stated.values) : field.before.length || field.absent) continue
    if (!stated) out.notStated++
    out.changes.push({
      type: 'setAttribute', subject: job.subject, categoryGuid: field.guid, values: stated?.values ?? [], before: field.before, language: plan.language,
      ...(stated ? {} : { notStated: true as const }),
      ...(stated?.problem ? { problem: stated.problem } : {}), ...(stated?.quote ? { quote: stated.quote } : {}), ...(stated?.unfound ? { unfound: stated.unfound } : {})
    })
  }
  // A new record that would only say nothing is found is not proposed.
  if (plan.typeGuid && fills.some((f) => job.recordGuid || f.value.state === 'filled')) {
    out.changes.push({
      type: 'fillRecord', typeGuid: plan.typeGuid, about: job.subject, ...(job.recordGuid ? { recordGuid: job.recordGuid } : {}),
      fields: fills, language: plan.language
    })
  } else if (plan.typeGuid) out.notStated = 0
  return out
}

export interface FillReport {
  proposals: number
  flagged: number
  notStated: number
  unanswered: number
  cancelled: boolean
  /** The service's own words, when it kept failing. */
  error?: string
  /** Another project was opened meanwhile: nothing was delivered. */
  discarded: boolean
}

const flagged = (c: AiChange): boolean =>
  (c.type === 'setAttribute' && !!c.problem) || (c.type === 'fillRecord' && c.fields.some((f) => f.problem))

/** Asks the service, subject by subject, and delivers what came of it. */
export async function runFill(
  plan: FillPlan, model: ModelConfig, on: { progress: (done: number, total: number) => void; cancelled: () => boolean }
): Promise<FillReport> {
  const owner = projectKey(useProjectStore.getState())
  const items: { change: AiChange; reason: string }[] = []
  const report: FillReport = { proposals: 0, flagged: 0, notStated: 0, unanswered: 0, cancelled: false, discarded: false }
  let done = 0
  let failures = 0
  on.progress(0, plan.calls)

  jobs: for (const job of plan.jobs) {
    const system = systemPrompt(plan, job)
    const replies: (Map<string, Answer> | null)[] = []
    for (let part = 0; part < job.parts.length; part++) {
      let reply: Map<string, Answer> | null = null
      for (let attempt = 0; attempt < 2 && !reply; attempt++) {
        if (on.cancelled()) break
        try {
          reply = parseReply(await window.api.ai.complete(model, system, userPrompt(plan, job, part)))
          failures = 0
        } catch (err) {
          if (++failures >= MAX_FAILED_CALLS) {
            report.error = err instanceof Error ? err.message : String(err)
            break jobs
          }
        }
      }
      if (on.cancelled()) {
        report.cancelled = true
        break jobs
      }
      replies.push(reply)
      on.progress(++done, plan.calls)
    }
    const found = proposalsFor(plan, job, replies)
    report.notStated += found.notStated
    report.unanswered += found.unanswered
    const reason = t('labiia.ai.fill.reason', { name: job.name })
    for (const change of found.changes) items.push({ change, reason })
  }

  if (projectKey(useProjectStore.getState()) !== owner) return { ...report, discarded: true }
  report.proposals = items.length
  report.flagged = items.filter((i) => flagged(i.change)).length
  deliver(t('labiia.ai.fill.session'), model.model, items)
  return report
}
