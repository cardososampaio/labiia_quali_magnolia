/**
 * Development probe: which way of offering tools the ChatGPT plan accepts.
 *
 * It sends one minimal request per candidate shape and keeps, for each, only
 * the HTTP status and the error's code and parameter: never a body, a token
 * or any text. The Rust command that reaches it only exists in development
 * builds.
 */
import { credential } from './credential'
import { readErrorInfo } from './error-info'
import { listModels } from './models'
import { CHATGPT_TOOL_NAMESPACE } from './responses'
import { isKeyDestination } from './presets'
import { isRedirect, noRedirect } from './no-redirect'
import type { ToolSpec } from './types'

export type ProbeFormat = 'top-level-function' | 'namespace' | 'additional-tools'

export interface ProbeOutcome {
  ok: boolean
  status: number
  code?: string
  param?: string
}

const URL = 'https://api.openai.com/v1/responses'
const TIMEOUT_MS = 30000

const PROBE_TOOL: ToolSpec = {
  name: 'probe_echo',
  description: 'Returns its text unchanged.',
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
}

const fn = (tool: ToolSpec): Record<string, unknown> => ({
  type: 'function',
  name: tool.name,
  description: tool.description,
  parameters: tool.parameters
})

/** The request body of each candidate shape. */
export function probeBodies(model: string): Record<ProbeFormat, Record<string, unknown>> {
  const base = { model, store: false, stream: true, instructions: 'Reply with: ok' }
  const user = { role: 'user', content: 'ok' }
  return {
    'top-level-function': { ...base, input: [user], tools: [fn(PROBE_TOOL)] },
    namespace: {
      ...base,
      input: [user],
      tools: [{ type: 'namespace', name: CHATGPT_TOOL_NAMESPACE, description: 'Probe tools.', tools: [fn(PROBE_TOOL)] }]
    },
    'additional-tools': { ...base, input: [{ type: 'additional_tools', tools: [fn(PROBE_TOOL)] }, user] }
  }
}

async function send(token: string, body: Record<string, unknown>): Promise<ProbeOutcome> {
  if (!isKeyDestination('chatgpt', URL)) return { ok: false, status: 0, code: 'destination_refused' }
  let res: Response
  try {
    res = await fetch(
      URL,
      noRedirect({
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    )
  } catch {
    return { ok: false, status: 0, code: 'network_error' }
  }
  if (isRedirect(res)) return { ok: false, status: res.status, code: 'redirect_refused' }
  if (res.ok) {
    try {
      await res.body?.cancel()
    } catch {
      /* the answer is not needed */
    }
    return { ok: true, status: res.status }
  }
  const info = await readErrorInfo(res)
  const out: ProbeOutcome = { ok: false, status: res.status }
  if (info.code) out.code = info.code
  if (info.param) out.param = info.param
  return out
}

/** Sends the minimal request in each shape; `model` defaults to the first
 *  model the plan lists. */
export async function probeChatgptTools(model?: string): Promise<Record<ProbeFormat, ProbeOutcome>> {
  const token = await credential('chatgpt')
  const chosen = model || (await listModels('chatgpt'))[0]?.id
  if (!chosen) throw new Error('no-model')
  const bodies = probeBodies(chosen)
  const out = {} as Record<ProbeFormat, ProbeOutcome>
  for (const format of Object.keys(bodies) as ProbeFormat[]) out[format] = await send(token, bodies[format])
  return out
}
