/**
 * An analysis asked for in the AI app itself (Claude Desktop, Claude Code,
 * Antigravity and others connected to the program): the app starts it, gets
 * its steps one by one and hands in the answers, while the program keeps the
 * method, the checks and the results.
 *
 * - The rules are the settings screen's: the material goes through the same
 *   masking and the same start (`start-run.ts`), only in a saved project and
 *   only when the researcher lets AI apps use it (`utils/ai/apps.ts` asks
 *   before anything arrives here).
 * - Personal names are replaced unless the app says the researcher wants them
 *   sent: here nobody sees the box that asks.
 * - A step's text comes from the helper, never from the open project.
 * - An analysis left in the middle when the program closed goes on when the
 *   app asks for its next step.
 */
import type { AnalysisInitData } from '../../models/types'
import { useAiStore } from '../../stores/ai-store'
import { useCodeStore } from '../../stores/code-store'
import { useProjectStore } from '../../stores/project-store'
import type { ChatRefs } from '../../utils/ai/tools'
import { isSystemCode } from '../system-codes'
import type { AcSpec } from './ac-run'
import type { AdSpec, AtrSpec, TfSpec } from './atr-corpus'
import { aiFor } from './ai-project-state'
import { analysisData, listedRunning, startErrorText, startRun, watchRuns } from './start-run'
import type { ModelConfig, Vertente } from './types'

export const START_ANALYSIS = 'start_analysis'
const TOOLS = new Set([START_ANALYSIS, 'next_step', 'read_step', 'submit_step'])
export const isAnalysisTool = (name: string): boolean => TOOLS.has(name)

export interface AppAnswer {
  text: string
  isError: boolean
}

const failed = (text: string): AppAnswer => ({ text, isError: true })
const MAIN: ModelConfig = { service: 'connected-app', model: 'connected-app', effort: 'high' }

/** The project's items behind the references the app gave, or the first one it does not know. */
function guidsOf(list: unknown, map: Record<string, string>): string[] | { unknown: string } {
  const out: string[] = []
  for (const r of Array.isArray(list) ? list : []) {
    const guid = map[String(r ?? '').trim().toUpperCase()]
    if (!guid) return { unknown: String(r).slice(0, 20) }
    if (!out.includes(guid)) out.push(guid)
  }
  return out
}

export type AppSpec = { kind: 'ac'; spec: AcSpec } | { kind: 'atr'; spec: AtrSpec } | { kind: 'tf'; spec: TfSpec } | { kind: 'ad'; spec: AdSpec }

const STRANDS: Record<string, Vertente> = { constructivist: 'construtivista', classic: 'classica', straussian: 'straussiana' }
/** How the app is told each analysis has started. */
const NAMES = { ac: 'content', atr: 'thematic', tf: 'grounded theory', ad: 'discourse' } as const

/** The settings of an analysis from the app's words, or why they cannot be used. */
export function specFromApp(input: Record<string, unknown>, refs: ChatRefs, data: AnalysisInitData): AppSpec | { error: string } {
  const question = typeof input.question === 'string' ? input.question.trim() : ''
  if (!question) return { error: 'The research question is missing. Ask the user for it.' }
  const documents = guidsOf(input.documents, refs.documents)
  if ('unknown' in documents) return { error: `No document ${documents.unknown}. Call list_documents for the references.` }
  const here = new Set(data.sources.map((s) => s.guid))
  if (documents.some((g) => !here.has(g))) return { error: 'One of these documents is no longer in the project. Call list_documents.' }
  const common = {
    question,
    source: 'documents' as const,
    documents: documents.length ? documents : data.sources.map((s) => s.guid),
    codes: [],
    includeSubcodes: true,
    main: MAIN,
    anonymize: input.anonymize !== false
  }
  const text = (key: string): string => (typeof input[key] === 'string' ? input[key].trim() : '')
  const context = text('context') ? { context: text('context') } : {}
  if (input.kind === 'thematic') {
    return { kind: 'atr', spec: { ...common, depth: input.depth === 'deep' ? 'aprofundada' : input.depth === 'quick' ? 'rapida' : 'essencial', ...context } }
  }
  if (input.kind === 'grounded') {
    const vigilancia = text('watch_concepts')
    return {
      kind: 'tf',
      spec: { ...common, vertente: STRANDS[text('strand')] ?? 'construtivista', depth: input.depth === 'deep' ? 'aprofundada' : 'essencial', ...(vigilancia ? { vigilancia } : {}), ...context }
    }
  }
  if (input.kind === 'discourse') {
    const criterio = text('criterion')
    return { kind: 'ad', spec: { ...common, leitura: input.reading === 'intensive' ? 'intensiva' : 'panoramica', ...(criterio ? { criterio } : {}), ...context } }
  }
  if (input.kind !== 'content') return { error: 'kind must be content, thematic, grounded or discourse.' }
  const codes = guidsOf(input.codes, refs.codes)
  if ('unknown' in codes) return { error: `No code ${codes.unknown}. Call list_codes for the references.` }
  const tree = useCodeStore.getState()
  if (codes.some((g) => isSystemCode(g, tree.codes) || !tree.findCode(g))) return { error: 'One of these codes is not in the project. Call list_codes.' }
  return { kind: 'ac', spec: { ...common, mode: codes.length ? 'project' : 'ai', categoryCodes: codes, multilabel: input.multilabel === true } }
}

async function start(input: Record<string, unknown>): Promise<AppAnswer> {
  // One done by another service may go on beside it.
  if (Object.values(await listedRunning()).some((services) => services.includes('connected-app'))) return failed('An analysis is already in progress in this project. Call next_step to go on with it, or ask the user to cancel it in AI Results (Resultados da IA).')
  const data = analysisData()
  const chosen = specFromApp(input, useAiStore.getState().refs, data)
  if ('error' in chosen) return failed(chosen.error)
  try {
    await startRun(chosen.kind, chosen.spec, data)
  } catch (e) {
    return failed(`labiia_quali could not start the analysis: ${startErrorText(e)}`)
  }
  return {
    text: `The ${NAMES[chosen.kind]} analysis has started, and its progress shows in labiia_quali, in AI Results (Resultados da IA).${chosen.spec.anonymize ? ' Personal names will be replaced first.' : ''} Now call next_step and go on until it says the analysis is finished.`,
    isError: false
  }
}

/** Goes on with this project's analysis that was left in the middle, if one was. */
async function resumeLeft(): Promise<boolean> {
  const ai = aiFor(useProjectStore.getState())
  if (!ai) return false
  const left = (await window.api.ai.runList(ai.projectId).catch(() => []))
    .filter((r) => r.service === 'connected-app' && (r.status === 'interrupted' || r.status === 'paused'))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
  if (!left) return false
  watchRuns()
  await window.api.ai.runResume(left.id)
  return true
}

/** One call of an analysis tool, answered when the helper has the answer. */
export async function answerAnalysisTool(call: { session: string; name: string; input: Record<string, unknown> }, client: string): Promise<AppAnswer> {
  try {
    if (call.name === START_ANALYSIS) return await start(call.input ?? {})
    const ask = () => window.api.ai.step({ session: call.session, client, name: call.name, input: call.input ?? {} })
    let reply = await ask()
    // No analysis since the program opened: one may have been left in the middle.
    if (reply.status === 'none' && call.name === 'next_step' && (await resumeLeft())) reply = await ask()
    return { text: reply.text, isError: reply.isError === true }
  } catch {
    // An error's own words may quote the material.
    return failed('labiia_quali could not do that. Call next_step to see where the analysis is.')
  }
}
