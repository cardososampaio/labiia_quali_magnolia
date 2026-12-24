/**
 * One model call with tool use, the same shape for every service: the agent
 * keeps a list of turns that only grows, and each call sends it whole.
 */

export type ServiceId = 'chatgpt' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'opencode-go' | 'ollama' | 'claude-code' | 'antigravity' | 'connected-app'

export interface ModelConfig {
  service: ServiceId
  model: string
  effort: 'max' | 'xhigh' | 'high' | 'medium' | 'low'
  contextTokens?: number
}

export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema of the arguments (an object schema). */
  parameters: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface ToolResult {
  toolCallId: string
  content: string
  isError?: boolean
}

/**
 * `opaque` holds, unchanged, what the service needs back on the next call
 * (Responses reasoning items, Anthropic thinking blocks, the whole
 * chat/completions assistant message). Every tool call of one reply is
 * answered in a single `tool` turn.
 */
export type Turn =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls: ToolCall[]; opaque?: unknown }
  | { role: 'tool'; results: ToolResult[] }

export type AssistantTurn = Extract<Turn, { role: 'assistant' }>

export interface ModelReply {
  turn: AssistantTurn
  stop: 'end' | 'tool' | 'length' | 'refusal'
  usage?: { inputTokens: number; outputTokens: number }
  /** The app and the conversation that answered, when an AI app does the
   *  steps (`providers/hosted.ts`). */
  by?: { client: string; conversation: string }
}

export interface CompleteOptions {
  signal?: AbortSignal
  /** Stable id of the conversation, for services that group requests. */
  sessionId: string
  /** The part of the analysis this request belongs to (a round, the main
   *  analyst, the rival, an evaluator): where an AI app does the steps, parts
   *  that must be independent go to different conversations. */
  role?: string
}

export { LimitError, AuthError, ContextError, ProviderError } from './errors'
export { complete } from './complete'
