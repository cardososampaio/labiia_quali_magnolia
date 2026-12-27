/**
 * The steps of the analyses an AI app does. Each analysis in progress has a
 * queue and conversations of its own, so two at once never see or drop each
 * other's steps; the engines reach theirs through `withSteps`, which goes with
 * the work.
 *
 * An app the researcher works in asks for "the next step" without saying of
 * which analysis, so only one analysis at a time is done that way
 * (`run.ts` refuses the second).
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { CONNECTED_APP } from '../providers/hosted'
import type { ServiceId } from '../providers/types'
import { NONE, StepQueue, type Ending, type StepReply } from './steps'
import { STEP_TOOLS, callStepTool } from './step-tools'
import { Workers } from './workers'

const open = new Map<string, { queue: StepQueue; workers: Workers }>()
/** The queue of the last analysis done by the app the researcher works in:
 *  after it ends, the app still learns how it ended. */
let connected: StepQueue | null = null
const mine = new AsyncLocalStorage<StepQueue>()

/** Opens the queue of an analysis that starts or goes on. */
export function openSteps(id: string, services: ServiceId[]): StepQueue {
  const queue = new StepQueue()
  queue.open(id, services)
  open.set(id, { queue, workers: new Workers(queue) })
  if (services.includes(CONNECTED_APP)) connected = queue
  return queue
}

/** The analysis stopped: whoever waits for its steps is told how it ended. */
export function closeSteps(id: string, ended: Ending): void {
  const it = open.get(id)
  if (!it) return
  open.delete(id)
  it.queue.close(id, ended)
  if (ended !== 'finished') it.workers.stopAll()
  it.workers.retire()
}

/** Runs `f`, and everything it waits for, with the steps of one analysis. */
export const withSteps = <T>(queue: StepQueue, f: () => T): T => mine.run(queue, f)
/** The queue of the analysis that is asking; none outside an analysis. */
export const stepsHere = (): StepQueue | undefined => mine.getStore()

/** Longest wait for a step in one call: the shortest limit among the apps'
 *  own for one tool call is 60 s. */
export const CONNECTED_WAIT_MS = 45_000

/** `ai.step`: a call of an app connected to the program. */
export function connectedStep(params: unknown): Promise<StepReply> | StepReply {
  const p = (params ?? {}) as Record<string, unknown>
  const name = typeof p.name === 'string' ? p.name : ''
  if (!STEP_TOOLS.includes(name)) throw new Error('unknown-tool')
  // The analyses in progress are done by other services, or there is none.
  if (!connected) return { status: 'none', text: open.size ? BUSY : NONE }
  const word = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\r\n]/g, ' ').trim().slice(0, 80) : '')
  const input = p.input && typeof p.input === 'object' ? (p.input as Record<string, unknown>) : {}
  return callStepTool(connected, { session: word(p.session) || 'app', client: word(p.client) || 'MCP', service: CONNECTED_APP }, name, input, { waitMs: CONNECTED_WAIT_MS })
}

const BUSY = 'The analysis in progress in labiia_quali is being done by another AI service the researcher chose. There is nothing for you to do in it.'
