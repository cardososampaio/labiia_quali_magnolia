/**
 * Drafts of the summaries of a Framework Matrix, one per cell, from the
 * connected AI service. They go the way of "Fill with AI" (fill-run.ts):
 * masked, shown before sending, and handed to the AI Assistance Viewer as
 * proposals. A draft never enters a cell by itself.
 *
 * - What is sent is what the cell covers: its coded passages and, in the row
 *   of a case, only the part of each that the case says.
 * - Every quote is looked for in what was sent. One that isn't there supports
 *   nothing, and the proposal says so.
 * - What the person already wrote in the cell is not sent.
 */
import { t } from '../../i18n'
import type { AnalysisInitData } from '../../models/types'
import { fullLabel, passagesInScope, summaryKey, type DisplayRow } from '../../components/Analysis/framework-matrix-model'
import { codepointSlice } from '../../utils/unicode'
import { findQuote, type DraftSummaryChange, type FillQuote, type SentPiece } from '../../utils/ai/fill'
import { locateQuote, type AiChange } from '../../utils/ai/tools'
import { Reach, touches, within } from '../cases/reach'
import { projectAiMask } from '../redaction'
import { onlyHidden } from '../redaction/ai'
import type { AnalysisLanguage } from './analysis-language'
import { askJobs, type AskOutcome, type RunControls } from './ask-jobs'
import { deliver } from './deliver'
import { DRAFT_WORDS } from './draft-prompts'
import { pack, type Part } from './fill-run'
import { roughTokens, type SendSize, type SentDocument } from './send-preview'
import type { ModelConfig } from './types'

const REPLY_TOKENS = 500

export interface DraftTarget { row: DisplayRow; codeGuid: string; hasText: boolean }

export interface DraftJob {
  cell: string
  codeGuid: string
  /** The row, as the person knows it. */
  row: string
  codeName: string
  /** The row and the code, as they are sent. */
  context: string
  title: string
  parts: Part[]
}

export interface DraftPlan {
  language: AnalysisLanguage
  matrixGuid: string
  jobs: DraftJob[]
  calls: number
  /** Cells with passages but no text to send. */
  noText: string[]
  /** Documents not shared. */
  withheld: string[]
  /** Cells left out because the person already wrote in them. */
  complete: number
}

/** The text of a passage's document, or of the answer it is in. */
function reader(data: AnalysisInitData): (sourceGuid: string, cell?: { respondentId: string; questionId: string }) => string {
  const cells = new Map<string, string>()
  for (const [guid, list] of Object.entries(data.surveyCodableCells ?? {})) for (const c of list) cells.set(`${guid}\n${c.respondentId}\n${c.questionId}`, c.text)
  return (guid, cell) => (cell ? cells.get(`${guid}\n${cell.respondentId}\n${cell.questionId}`) : data.sourceContents[guid]) ?? ''
}

export function planDrafts(data: AnalysisInitData, matrixGuid: string, targets: readonly DraftTarget[], options: { onlyEmpty: boolean; language: AnalysisLanguage }): DraftPlan {
  const mask = projectAiMask()
  const words = DRAFT_WORDS[options.language]
  const textOf = reader(data)
  const documents = new Map(data.sources.map((s) => [s.guid, s.name]))
  const order = new Map(data.sources.map((s, i) => [s.guid, i]))
  const people = new Map((data.labiia?.cases ?? []).map((c) => [c.codeGuid, c.name]))
  const codes = new Map(data.codes.map((c) => [c.guid, c]))
  const reaches = new Map<DisplayRow, Map<string, Reach>>()
  const withheld = new Set<string>()
  const plan: DraftPlan = { language: options.language, matrixGuid, jobs: [], calls: 0, noText: [], withheld: [], complete: 0 }

  const reachOf = (row: DisplayRow, guid: string): Reach => {
    const limit = row.scope.caseScope?.[guid]
    if (!limit) return Reach.EVERYWHERE
    let own = reaches.get(row)
    if (!own) reaches.set(row, (own = new Map()))
    let reach = own.get(guid)
    if (!reach) own.set(guid, (reach = Reach.of(data.labiia?.caseSelections[guid] ?? [], limit)))
    return reach
  }

  for (const { row, codeGuid, hasText } of targets) {
    const passages = passagesInScope(data, row.scope, codeGuid)
    if (passages.length === 0) continue
    if (hasText && options.onlyEmpty) { plan.complete++; continue }
    const code = codes.get(codeGuid)
    const rowName = fullLabel(row)
    const codeName = code?.name ?? t('framework.deletedCode')
    const pieces: { piece: SentPiece; head: string }[] = []
    const inOrder = [...passages].sort((a, b) => (order.get(a.sourceGuid) ?? 0) - (order.get(b.sourceGuid) ?? 0) || a.selection.startPosition - b.selection.startPosition)
    inOrder.forEach(({ sourceGuid, selection: s }, i) => {
      if (mask.excluded(sourceGuid)) { withheld.add(documents.get(sourceGuid) ?? sourceGuid); return }
      if (s.pdfRegion || s.endPosition <= s.startPosition) return
      const text = textOf(sourceGuid, s.surveyCell)
      const labels = data.surveyEntityLabels?.[sourceGuid]
      const limit = row.scope.caseScope?.[sourceGuid]
      for (const said of within(reachOf(row, sourceGuid).stretches(s.surveyCell), s.startPosition, s.endPosition)) {
        const original = codepointSlice(text, said.start, said.end)
        if (!original.trim()) continue
        const sent = mask.text({ sourceGuid, ...(s.surveyCell ? { cell: s.surveyCell } : {}) }, original, said.start)
        if (onlyHidden(sent)) continue
        const speakers = new Set((data.labiia?.caseSelections[sourceGuid] ?? [])
          .filter((c) => (c.surveyCell?.respondentId ?? '') === (s.surveyCell?.respondentId ?? '') && (c.surveyCell?.questionId ?? '') === (s.surveyCell?.questionId ?? '')
            && touches([{ start: c.startPosition, end: c.endPosition }], said.start, said.end))
          .flatMap((c) => c.codings.map((x) => x.codeGuid)).filter((g) => !limit || limit.cases.includes(g)))
        const head = [
          `${i + 1}`, [...speakers].map((g) => people.get(g)).filter(Boolean).join(', '), documents.get(sourceGuid),
          s.surveyCell && labels?.respondents[s.surveyCell.respondentId], s.surveyCell && labels?.questions[s.surveyCell.questionId]
        ].filter(Boolean).join(' · ')
        pieces.push({ piece: { sourceGuid, start: said.start, original, sent, selectionGuid: s.guid, ...(s.surveyCell ? { surveyCell: s.surveyCell } : {}) }, head: mask.free(head) })
      }
    })
    const name = `${rowName} · ${codeName}`
    if (pieces.length === 0) { plan.noText.push(name); continue }
    const context = [
      `${words.row}: ${mask.free(rowName)}`,
      `${words.code}: ${mask.free(codeName)}${code?.description?.trim() ? `. ${mask.free(code.description.trim()).replace(/\s+/g, ' ')}` : ''}`,
      ...(row.icon === 'case' && !row.isGroup ? [words.onePerson] : [])
    ].join('\n')
    plan.jobs.push({ cell: summaryKey(row.key, codeGuid), codeGuid, row: rowName, codeName, context, title: mask.free(name), parts: pack(pieces) })
  }
  plan.calls = plan.jobs.reduce((n, j) => n + j.parts.length, 0)
  plan.withheld = [...withheld]
  return plan
}

export const draftSystem = (plan: DraftPlan): string => DRAFT_WORDS[plan.language].system

export function draftUser(plan: DraftPlan, job: DraftJob, part: number): string {
  const words = DRAFT_WORDS[plan.language]
  const context = job.parts.length > 1 ? `${job.context}\n${words.part(part + 1, job.parts.length)}` : job.context
  return `## ${words.context}\n${context}\n\n## ${words.passages}\n${job.parts[part].text}`
}

export function draftPreview(plan: DraftPlan): { instructions: string; documents: SentDocument[]; size: SendSize } {
  const system = roughTokens(draftSystem(plan))
  let input = 0
  const documents = plan.jobs.flatMap((job, j) => job.parts.map((_, i): SentDocument => {
    const text = draftUser(plan, job, i)
    input += system + roughTokens(text)
    return { key: `${j}:${i}`, name: job.parts.length > 1 ? `${job.title} (${i + 1}/${job.parts.length})` : job.title, text }
  }))
  const range = (min: number): { min: number; max: number } => ({ min, max: min * 2 })
  // A reply that can't be read is asked for once more.
  return { instructions: draftSystem(plan), documents, size: { calls: range(plan.calls), input: range(input), output: range(plan.calls * REPLY_TOKENS) } }
}

export interface DraftReply { summary: string; enough: boolean; quotes: string[] }

export function parseDraft(reply: string): DraftReply | null {
  const from = reply.indexOf('{')
  const to = reply.lastIndexOf('}')
  if (from < 0 || to <= from) return null
  let data: { summary?: unknown; enough?: unknown; quotes?: unknown }
  try {
    data = JSON.parse(reply.slice(from, to + 1)) as typeof data
  } catch {
    return null
  }
  if (typeof data.summary !== 'string' || !data.summary.trim()) return null
  const quotes = Array.isArray(data.quotes) ? data.quotes.filter((q): q is string => typeof q === 'string' && q.trim() !== '').map((q) => q.trim()) : []
  return { summary: data.summary.trim(), enough: data.enough !== false, quotes: [...new Set(quotes)] }
}

/** The draft a cell's replies make, or null when any part went unanswered: a
 *  summary of half the passages would pass for one of them all. */
export function draftOf(plan: DraftPlan, job: DraftJob, replies: readonly (DraftReply | null)[]): DraftSummaryChange | null {
  if (replies.length < job.parts.length || replies.some((r) => !r)) return null
  const read = replies as readonly DraftReply[]
  const quotes = new Map<string, FillQuote>()
  const unfound = new Set<string>()
  read.forEach((reply, part) => {
    for (const quote of reply.quotes) {
      const place = findQuote(job.parts[part].pieces, quote, locateQuote)
      if (place) quotes.set(`${place.selectionGuid}\n${place.start}\n${place.end}`, place)
      else unfound.add(quote)
    }
  })
  // One part with enough to go by is enough for a draft of the whole.
  const enough = read.some((r) => r.enough)
  const text = read.filter((r) => r.enough || !enough).map((r) => r.summary).join('\n\n')
  const problem = text.includes('█') ? 'hidden' : unfound.size > 0 || (enough && quotes.size === 0) ? 'quote' : undefined
  return {
    type: 'draftSummary', matrixGuid: plan.matrixGuid, cell: job.cell, row: job.row, codeGuid: job.codeGuid, text, language: plan.language,
    ...(enough ? {} : { insufficient: true as const }), quotes: [...quotes.values()], ...(unfound.size > 0 ? { unfound: [...unfound] } : {}), ...(problem ? { problem } : {})
  }
}

export interface DraftReport extends AskOutcome {
  proposals: number
  flagged: number
  insufficient: number
  unanswered: number
}

/** Asks the service, cell by cell. The proposals are in the Viewer's list, and
 *  the person stays in the matrix, where each is beside its cell. */
export async function runDrafts(plan: DraftPlan, model: ModelConfig, on: RunControls): Promise<DraftReport> {
  const drafts: DraftSummaryChange[] = []
  const items: { change: AiChange; reason: string }[] = []
  let unanswered = 0
  const outcome = await askJobs({
    jobs: plan.jobs, calls: plan.calls, system: () => draftSystem(plan), user: (job, part) => draftUser(plan, job, part), parse: parseDraft,
    answered: (job, replies) => {
      const change = draftOf(plan, job, replies)
      if (!change) { unanswered++; return }
      drafts.push(change)
      items.push({ change, reason: '' })
    }
  }, model, on)
  const report: DraftReport = {
    ...outcome, proposals: outcome.discarded ? 0 : drafts.length, flagged: drafts.filter((d) => d.problem).length,
    insufficient: drafts.filter((d) => d.insufficient).length, unanswered
  }
  if (!outcome.discarded) deliver(t('labiia.ai.draft.session'), model.model, items, undefined, false)
  return report
}
