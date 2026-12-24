/** The one queue of steps, the conversations the program starts for it and the
 *  way in of an app the researcher works in. */
import { CONNECTED_APP } from '../providers/hosted'
import { NONE, stepQueue, type StepReply } from './steps'
import { STEP_TOOLS, callStepTool } from './step-tools'
import { Workers } from './workers'

export { stepQueue } from './steps'
export const workers = new Workers(stepQueue)

/** Longest wait for a step in one call: the shortest limit among the apps'
 *  own for one tool call is 60 s. */
export const CONNECTED_WAIT_MS = 45_000

/** `ai.step`: a call of an app connected to the program. */
export function connectedStep(params: unknown): Promise<StepReply> | StepReply {
  const p = (params ?? {}) as Record<string, unknown>
  const name = typeof p.name === 'string' ? p.name : ''
  if (!STEP_TOOLS.includes(name)) throw new Error('unknown-tool')
  if (!stepQueue.serves(CONNECTED_APP)) {
    // The analysis in progress is done by another service, or there is none.
    return { status: 'none', text: stepQueue.activeRun ? BUSY : NONE }
  }
  const word = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\r\n]/g, ' ').trim().slice(0, 80) : '')
  const input = p.input && typeof p.input === 'object' ? (p.input as Record<string, unknown>) : {}
  return callStepTool(stepQueue, { session: word(p.session) || 'app', client: word(p.client) || 'MCP', service: CONNECTED_APP }, name, input, { waitMs: CONNECTED_WAIT_MS })
}

const BUSY = 'The analysis in progress in labiia_quali is being done by another AI service the researcher chose. There is nothing for you to do in it.'
