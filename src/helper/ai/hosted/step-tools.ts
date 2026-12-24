/**
 * The three tools an app does an analysis with: take a step, read the rest of
 * a long one and hand in the answer. The same for a conversation the program
 * started and for the app the researcher works in.
 */
import type { Caller, StepQueue, StepReply } from './steps'

export const NEXT_STEP = 'next_step'
export const READ_STEP = 'read_step'
export const SUBMIT_STEP = 'submit_step'
export const STEP_TOOLS: readonly string[] = [NEXT_STEP, READ_STEP, SUBMIT_STEP]

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The answer, wherever the app put it: `fields` for a form, `answer` for text. */
function answerOf(input: Record<string, unknown>): unknown {
  const fields = input.fields
  if (fields && typeof fields === 'object' && Object.keys(fields).length) return fields
  if (typeof fields === 'string' && fields.trim()) return fields
  return input.answer
}

export interface CallOptions {
  /** How long to wait for a step before saying there is none yet. */
  waitMs: number
  /** Whether the conversation should end instead of waiting. */
  leaves?: () => boolean
  /** The conversation takes no other step after this answer. */
  last?: boolean
}

export async function callStepTool(queue: StepQueue, caller: Caller, name: string, input: Record<string, unknown>, o: CallOptions): Promise<StepReply> {
  // One name per conversation: what an app writes there is only a label.
  const label = str(input.conversation).toLowerCase().replace(/[^\p{L}\p{N}_:-]/gu, '-').slice(0, 60)
  const who: Caller = caller.role || !label ? caller : { ...caller, conversation: label, ...(roleOf(label) ? { role: roleOf(label)! } : {}) }
  switch (name) {
    case NEXT_STEP:
      return queue.next(who, o.waitMs, o.leaves)
    case READ_STEP:
      return queue.read(who, str(input.step).toUpperCase(), Number(input.part))
    case SUBMIT_STEP: {
      const refused = queue.submit(who, str(input.step).toUpperCase(), answerOf(input))
      if (refused) return refused
      if (o.last) return { status: 'leave', text: 'Received.' }
      const next = await queue.next(who, o.waitMs, o.leaves)
      return next.status === 'step' ? { ...next, text: `Received. Next step:\n\n${next.text}` } : { ...next, text: `Received. ${next.text}` }
    }
    default:
      return { status: 'none', text: `No tool ${name}.`, isError: true }
  }
}

/** The conversations that must not mix, by the name the app gives them. */
const ROLES = /^(rodada-[123]|preparo|principal|rival|avaliador)$/
const roleOf = (label: string): string | undefined => (ROLES.test(label) ? label : undefined)
