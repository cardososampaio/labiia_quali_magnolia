import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { complete, timing } from '../../../src/helper/ai/providers/complete'
import { chatgptTools } from '../../../src/helper/ai/providers/responses'
import { SERVICE_PRESETS } from '../../../src/helper/ai/providers/presets'
import { ERROR_MESSAGE_MAX, providerErrorKey } from '../../../src/helper/ai/providers/errors'
import {
  AuthError,
  ContextError,
  LimitError,
  ProviderError,
  type ModelConfig,
  type ServiceId,
  type ToolSpec,
  type Turn
} from '../../../src/helper/ai/providers/types'

const KEY = 'sk-test-FAKE-0123456789'
const OLLAMA_URL = 'http://127.0.0.1:11434'

const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')
const sse = (text: string, status = 200): Response => new Response(text, { status, headers: { 'content-type': 'text/event-stream' } })
const json = (value: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
const events = (list: Record<string, unknown>[]): string => list.map((e) => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`).join('')

const TEXT_REPLY: Record<string, () => Response> = {
  responses: () => sse(fixture('responses-text.sse')),
  chat: () => sse('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'),
  anthropic: () =>
    sse(
      events([
        { type: 'message_start', message: { usage: { input_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
        { type: 'message_stop' }
      ])
    ),
  ollama: () => new Response('{"message":{"role":"assistant","content":"ok"},"done":true,"done_reason":"stop"}\n', { status: 200 })
}

const TOOLS: ToolSpec[] = [
  {
    name: 'ler_arquivo',
    description: 'Le um arquivo da pasta de trabalho.',
    parameters: { type: 'object', properties: { caminho: { type: 'string' } }, required: ['caminho'] }
  }
]
const USER: Turn[] = [{ role: 'user', content: 'Analise o corpus inventado.' }]
const cfg = (service: ServiceId, extra: Partial<ModelConfig> = {}): ModelConfig => ({ service, model: 'modelo-x', effort: 'high', ...extra })
const opts = { sessionId: 'sessao-teste' }

let fetchMock: ReturnType<typeof vi.fn>
const queue = (...factories: (() => Response)[]): void => {
  for (const make of factories) fetchMock.mockImplementationOnce(async () => make())
}
const sentBody = (call = 0): Record<string, any> => JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body))
const sentHeaders = (call = 0): Headers => new Headers(fetchMock.mock.calls[call]?.[1]?.headers as Record<string, string>)
const sentUrl = (call = 0): string => String(fetchMock.mock.calls[call]?.[0])

beforeEach(() => {
  fetchMock = vi.fn(async () => {
    throw new Error('unexpected fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string) => {
    if (method === 'ai.token') return { token: KEY }
    if (method === 'ai.settings') return { ollamaUrl: OLLAMA_URL }
    throw new Error('unknown-method')
  })
  vi.spyOn(timing, 'sleep').mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Responses (ChatGPT and OpenAI)', () => {
  it('chatgpt body has store false stream true instructions and none of the forbidden fields', async () => {
    queue(TEXT_REPLY.responses!)
    const reply = await complete(cfg('chatgpt'), 'Regras.', USER, TOOLS, opts)
    expect(reply.turn.content).toBe('Tema inventado')
    expect(reply.stop).toBe('end')
    expect(reply.usage).toEqual({ inputTokens: 300, outputTokens: 4 })
    expect(sentUrl()).toBe('https://api.openai.com/v1/responses')
    expect(sentHeaders().get('authorization')).toBe(`Bearer ${KEY}`)
    expect(sentHeaders().get('accept')).toBe('text/event-stream')
    const body = sentBody()
    expect(body).toMatchObject({
      model: 'modelo-x',
      store: false,
      stream: true,
      instructions: 'Regras.',
      include: ['reasoning.encrypted_content'],
      reasoning: { effort: 'high' }
    })
    expect(body.input).toEqual([{ role: 'user', content: 'Analise o corpus inventado.' }])
    expect(JSON.stringify(body.input)).not.toContain('"system"')
    const forbidden = [
      'temperature', 'max_output_tokens', 'background', 'metadata', 'top_p', 'truncation', 'user', 'prompt',
      'conversation', 'max_tool_calls', 'moderation', 'multi_agent', 'prompt_cache_retention', 'safety_identifier',
      'top_logprobs', 'previous_response_id', 'top_k'
    ]
    for (const field of forbidden) expect(body).not.toHaveProperty(field)
  })

  it('chatgpt body never has previous_response_id and resends the whole input', async () => {
    queue(TEXT_REPLY.responses!, TEXT_REPLY.responses!)
    const first = await complete(cfg('chatgpt'), 'Regras.', USER, [], opts)
    const turns: Turn[] = [...USER, first.turn, { role: 'user', content: 'Continue.' }]
    await complete(cfg('chatgpt'), 'Regras.', turns, [], opts)
    const body = sentBody(1)
    expect(body).not.toHaveProperty('previous_response_id')
    expect(body.input[0]).toEqual({ role: 'user', content: 'Analise o corpus inventado.' })
    expect(body.input[1]).toMatchObject({ type: 'message', role: 'assistant' })
    expect(body.input[2]).toEqual({ role: 'user', content: 'Continue.' })
  })

  it('responses round trip: function_call in, function_call_output out, reasoning items replayed unchanged', async () => {
    queue(() => sse(fixture('responses-tool-calls.sse')), TEXT_REPLY.responses!)
    const reply = await complete(cfg('openai'), 'Regras.', USER, TOOLS, opts)
    expect(reply.stop).toBe('tool')
    expect(reply.turn.toolCalls[0]).toEqual({ id: 'call_fake_a', name: 'ler_arquivo', arguments: { caminho: 'corpus/doc-01.txt' } })
    expect(sentBody().tools).toEqual([{ type: 'function', ...TOOLS[0] }])

    const turns: Turn[] = [
      ...USER,
      reply.turn,
      {
        role: 'tool',
        results: [
          { toolCallId: 'call_fake_a', content: 'conteudo inventado' },
          { toolCallId: 'call_fake_b', content: 'sem arquivos', isError: true }
        ]
      }
    ]
    await complete(cfg('openai'), 'Regras.', turns, TOOLS, opts)
    const input = sentBody(1).input
    expect(input[1]).toEqual({ id: 'rs_fake_1', type: 'reasoning', summary: [], encrypted_content: 'ENCRYPTED-FAKE-REASONING-1' })
    expect(input[2]).toMatchObject({ type: 'function_call', call_id: 'call_fake_a', arguments: '{"caminho":"corpus/doc-01.txt"}' })
    expect(input[4]).toEqual({ type: 'function_call_output', call_id: 'call_fake_a', output: 'conteudo inventado' })
    expect(input[5]).toEqual({ type: 'function_call_output', call_id: 'call_fake_b', output: 'ERROR: sem arquivos' })
  })

  it('two tool calls in one reply produce one tool turn with two results', async () => {
    queue(() => sse(fixture('responses-tool-calls.sse')))
    const reply = await complete(cfg('openai'), '', USER, TOOLS, opts)
    expect(reply.turn.toolCalls.map((c) => c.id)).toEqual(['call_fake_a', 'call_fake_b'])
    expect(reply.turn.toolCalls[1]).toEqual({ id: 'call_fake_b', name: 'listar_arquivos', arguments: {} })
  })

  it('chatgpt offers the tools through chatgptTools, whose shape is pinned', async () => {
    expect(chatgptTools(TOOLS)).toEqual(JSON.parse(fixture('chatgpt-tools.json')))
    expect(chatgptTools([])).toEqual({})
    queue(TEXT_REPLY.responses!)
    await complete(cfg('chatgpt'), 'Regras.', USER, TOOLS, opts)
    expect(sentBody().tools).toEqual(JSON.parse(fixture('chatgpt-tools.json')).tools)
  })

  it('accumulates text and finishes only with response.completed', async () => {
    queue(TEXT_REPLY.responses!)
    await expect(complete(cfg('chatgpt'), '', USER, [], opts)).resolves.toMatchObject({ turn: { content: 'Tema inventado', toolCalls: [] } })
  })

  it('stream without response.completed is an error', async () => {
    fetchMock.mockImplementation(async () => sse(fixture('responses-no-completed.sse')))
    const call = complete(cfg('chatgpt'), '', USER, [], opts)
    await expect(call).rejects.toBeInstanceOf(ProviderError)
    await expect(call).rejects.toThrow(/response\.completed/)
  })

  it('chatgpt usage limit mid-stream becomes LimitError without resetsAt', async () => {
    queue(() => sse(fixture('chatgpt-usage-limit.sse')))
    const err = await complete(cfg('chatgpt'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(LimitError)
    expect(err.resetsAt).toBeUndefined()
    expect(err.manageUrl).toBe('https://chatgpt.com/settings/usage')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('chatgpt HTTP 429 is the plan usage limit: no retry, no resetsAt', async () => {
    queue(() => json({ error: { code: 'usage_limit_exceeded' } }, 429, { 'retry-after': '3' }))
    const err = await complete(cfg('chatgpt'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(LimitError)
    expect(err.resetsAt).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('chatgpt drops reasoning once when the capability is unsupported', async () => {
    queue(() => json({ error: { code: 'subscription_sharing_unsupported_capability', param: 'reasoning' } }, 400), TEXT_REPLY.responses!)
    await expect(complete(cfg('chatgpt'), '', USER, [], opts)).resolves.toMatchObject({ stop: 'end' })
    expect(sentBody(0)).toHaveProperty('reasoning')
    expect(sentBody(1)).not.toHaveProperty('reasoning')
  })

  it('chatgpt errors before the stream may come as detail', async () => {
    queue(() => json({ detail: { code: 'chatpass_v2_scope_not_authorized' } }, 403))
    await expect(complete(cfg('chatgpt'), '', USER, [], opts)).rejects.toBeInstanceOf(AuthError)
  })

  it('chatgpt user not eligible is final at once', async () => {
    queue(() => json({ error: { code: 'subscription_sharing_user_not_eligible' } }, 403))
    const err = await complete(cfg('chatgpt'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.code).toBe('subscription_sharing_user_not_eligible')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('context overflow becomes ContextError', async () => {
    queue(() => json({ error: { code: 'context_length_exceeded', message: 'invented overflow' } }, 400))
    await expect(complete(cfg('openai'), '', USER, [], opts)).rejects.toBeInstanceOf(ContextError)
  })
})

describe('chat/completions (Gemini, OpenRouter)', () => {
  it('streams chat completion chunks to the fixed endpoint with the key', async () => {
    queue(TEXT_REPLY.chat!)
    const reply = await complete(cfg('gemini'), 'Regras.', USER, [], opts)
    expect(reply.turn.content).toBe('ok')
    expect(sentUrl()).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
    expect(sentHeaders().get('authorization')).toBe(`Bearer ${KEY}`)
    const body = sentBody()
    expect(body.messages[0]).toEqual({ role: 'system', content: 'Regras.' })
    expect(body.reasoning_effort).toBe('high')
  })

  it('chat completions tool_calls round trip keeps the assistant message verbatim', async () => {
    queue(() => sse(fixture('chat-tool-calls.sse')), TEXT_REPLY.chat!)
    const reply = await complete(cfg('gemini'), 'Regras.', USER, TOOLS, opts)
    expect(reply.stop).toBe('tool')
    expect(reply.usage).toEqual({ inputTokens: 500, outputTokens: 40 })
    expect(reply.turn.toolCalls).toEqual([
      { id: 'call_g1', name: 'ler_arquivo', arguments: { caminho: 'corpus/a.txt' } },
      { id: 'call_g2', name: 'listar_arquivos', arguments: {} }
    ])
    expect(sentBody().tools).toEqual([{ type: 'function', function: TOOLS[0] }])
    const expected = {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'call_g1',
          type: 'function',
          function: { name: 'ler_arquivo', arguments: '{"caminho":"corpus/a.txt"}' },
          extra_content: { google: { thought_signature: 'SIG-FAKE-1' } }
        },
        { id: 'call_g2', type: 'function', function: { name: 'listar_arquivos', arguments: '{}' } }
      ]
    }
    const turns: Turn[] = [
      ...USER,
      reply.turn,
      { role: 'tool', results: [{ toolCallId: 'call_g1', content: 'a' }, { toolCallId: 'call_g2', content: 'b' }] }
    ]
    await complete(cfg('gemini'), 'Regras.', turns, TOOLS, opts)
    const messages = sentBody(1).messages
    expect(messages[2]).toEqual(expected)
    expect(messages[3]).toEqual({ role: 'tool', tool_call_id: 'call_g1', content: 'a' })
    expect(messages[4]).toEqual({ role: 'tool', tool_call_id: 'call_g2', content: 'b' })
  })

  it('rejects a chat stream that ends before completion', async () => {
    fetchMock.mockImplementation(async () => sse('data: {"choices":[{"delta":{"content":"partial"}}]}\n'))
    await expect(complete(cfg('openrouter'), '', USER, [], opts)).rejects.toThrow(/before completion/)
  })

  it('accepts the completion marker in the final unterminated line', async () => {
    queue(() => sse('data: {"choices":[{"delta":{"content":"final"}}]}\ndata: [DONE]'))
    await expect(complete(cfg('openrouter'), '', USER, [], opts)).resolves.toMatchObject({ turn: { content: 'final' } })
    expect(sentUrl()).toBe('https://openrouter.ai/api/v1/chat/completions')
  })

  it('does not expose the provider error body', async () => {
    fetchMock.mockImplementation(async () => new Response('PROMPT_ECHO_SECRET', { status: 500 }))
    const call = complete(cfg('openrouter'), '', USER, [], opts)
    await expect(call).rejects.toThrow(/HTTP 500/)
    await expect(call).rejects.not.toThrow(/PROMPT_ECHO_SECRET/)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('Anthropic', () => {
  it('sends the system field, the key header and max_tokens 64000', async () => {
    queue(TEXT_REPLY.anthropic!)
    const reply = await complete(cfg('anthropic'), 'Regras.', USER, [], opts)
    expect(reply.turn.content).toBe('ok')
    expect(sentUrl()).toBe('https://api.anthropic.com/v1/messages')
    expect(sentHeaders().get('x-api-key')).toBe(KEY)
    expect(sentHeaders().get('anthropic-version')).toBe('2023-06-01')
    expect(sentHeaders().get('authorization')).toBeNull()
    const body = sentBody()
    expect(body.system).toBe('Regras.')
    expect(body.max_tokens).toBe(64000)
    expect(body.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Analise o corpus inventado.' }] }])
  })

  it('anthropic tool_use round trip replays thinking blocks and sends adaptive thinking with output_config effort', async () => {
    queue(() => sse(fixture('anthropic-tool-use.sse')), TEXT_REPLY.anthropic!)
    const reply = await complete(cfg('anthropic', { effort: 'medium' }), 'Regras.', USER, TOOLS, opts)
    const first = sentBody()
    expect(first.thinking).toEqual({ type: 'adaptive' })
    expect(first.output_config).toEqual({ effort: 'medium' })
    expect(first).not.toHaveProperty('tool_choice')
    expect(JSON.stringify(first)).not.toContain('budget_tokens')
    expect(first.tools).toEqual([{ name: 'ler_arquivo', description: TOOLS[0]!.description, input_schema: TOOLS[0]!.parameters }])
    expect(reply.stop).toBe('tool')
    expect(reply.usage).toEqual({ inputTokens: 1000, outputTokens: 55 })
    expect(reply.turn.content).toBe('Vou ler o arquivo.')
    expect(reply.turn.toolCalls).toEqual([{ id: 'toolu_fake_1', name: 'ler_arquivo', arguments: { caminho: 'corpus/b.txt' } }])

    const turns: Turn[] = [...USER, reply.turn, { role: 'tool', results: [{ toolCallId: 'toolu_fake_1', content: 'texto', isError: true }] }]
    await complete(cfg('anthropic'), 'Regras.', turns, TOOLS, opts)
    const messages = sentBody(1).messages
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Pensamento inventado.', signature: 'SIGNATURE-FAKE-1' },
        { type: 'text', text: 'Vou ler o arquivo.' },
        { type: 'tool_use', id: 'toolu_fake_1', name: 'ler_arquivo', input: { caminho: 'corpus/b.txt' } }
      ]
    })
    expect(messages[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_fake_1', content: 'texto', is_error: true }] })
  })

  it('a refusal stop reason becomes stop refusal', async () => {
    queue(() =>
      sse(events([{ type: 'message_start', message: {} }, { type: 'message_delta', delta: { stop_reason: 'refusal' } }, { type: 'message_stop' }]))
    )
    await expect(complete(cfg('anthropic'), '', USER, [], opts)).resolves.toMatchObject({ stop: 'refusal' })
  })

  it('rejects a stream without message_stop', async () => {
    fetchMock.mockImplementation(async () => sse('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"parcial"}}\n'))
    await expect(complete(cfg('anthropic'), '', USER, [], opts)).rejects.toThrow(/message_stop/)
  })

  it('a too long prompt becomes ContextError', async () => {
    queue(() => json({ type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long: 300000 tokens > 200000 maximum' } }, 400))
    await expect(complete(cfg('anthropic'), '', USER, [], opts)).rejects.toBeInstanceOf(ContextError)
  })
})

describe('Ollama', () => {
  it('uses the address from the settings, sends no key and think true', async () => {
    queue(() => new Response(fixture('ollama-tool-call.ndjson'), { status: 200 }))
    const reply = await complete(cfg('ollama', { contextTokens: 32768 }), 'Regras.', USER, TOOLS, opts)
    expect(sentUrl()).toBe('http://127.0.0.1:11434/api/chat')
    expect(sentHeaders().get('authorization')).toBeNull()
    expect(vi.mocked(callRust).mock.calls.map((c) => c[0])).toEqual(['ai.settings'])
    const body = sentBody()
    expect(body).toMatchObject({ model: 'modelo-x', stream: true, think: true, options: { num_ctx: 32768 } })
    expect(body.tools).toEqual([{ type: 'function', function: TOOLS[0] }])
    expect(reply.stop).toBe('tool')
    expect(reply.usage).toEqual({ inputTokens: 210, outputTokens: 12 })
    expect(reply.turn.toolCalls[0]).toMatchObject({ name: 'ler_arquivo', arguments: { caminho: 'corpus/c.txt' } })

    queue(TEXT_REPLY.ollama!)
    const id = reply.turn.toolCalls[0]!.id
    await complete(cfg('ollama'), 'Regras.', [...USER, reply.turn, { role: 'tool', results: [{ toolCallId: id, content: 'texto c' }] }], TOOLS, opts)
    // Without a known context, the run's own default goes as num_ctx, never Ollama's.
    expect(sentBody(1).options).toEqual({ num_ctx: 32768 })
    const messages = sentBody(1).messages
    expect(messages[2]).toEqual({
      role: 'assistant',
      content: '',
      thinking: 'Pensamento local.',
      tool_calls: [{ function: { name: 'ler_arquivo', arguments: { caminho: 'corpus/c.txt' } } }]
    })
    expect(messages[3]).toEqual({ role: 'tool', content: 'texto c', tool_name: 'ler_arquivo' })
  })

  it('rejects an Ollama stream without done', async () => {
    fetchMock.mockImplementation(async () => new Response('{"message":{"content":"x"},"done":false}\n', { status: 200 }))
    await expect(complete(cfg('ollama'), '', USER, [], opts)).rejects.toBeInstanceOf(ProviderError)
  })
})

describe('rules for every service', () => {
  const formats: [ServiceId, keyof typeof TEXT_REPLY][] = [
    ['chatgpt', 'responses'],
    ['openai', 'responses'],
    ['anthropic', 'anthropic'],
    ['gemini', 'chat'],
    ['openrouter', 'chat'],
    ['ollama', 'ollama']
  ]

  it('no request carries temperature', async () => {
    for (const [service, format] of formats) {
      queue(TEXT_REPLY[format]!)
      await complete(cfg(service), 'Regras.', USER, TOOLS, opts)
    }
    expect(fetchMock).toHaveBeenCalledTimes(formats.length)
    fetchMock.mock.calls.forEach((_, i) => {
      const body = sentBody(i)
      for (const field of ['temperature', 'top_p', 'top_k']) expect(body).not.toHaveProperty(field)
    })
  })

  it('a key is only sent to its preset host', async () => {
    for (const [service, format] of formats) {
      queue(TEXT_REPLY[format]!)
      await complete(cfg(service), '', USER, [], opts)
    }
    fetchMock.mock.calls.forEach((call, i) => {
      const [service] = formats[i]!
      const url = String(call[0])
      const headers = sentHeaders(i)
      const carriesKey = [...headers.values()].some((v) => v.includes(KEY))
      if (service === 'ollama') {
        expect(carriesKey).toBe(false)
      } else {
        expect(carriesKey).toBe(true)
        expect(new URL(url).origin).toBe(new URL(SERVICE_PRESETS[service].url!).origin)
      }
      expect(url).not.toContain(KEY)
    })
  })

  it('effort refused once is retried without it and not a third time', async () => {
    const refusal = (): Response => json({ error: { message: 'invented refusal', param: 'reasoning.effort', code: 'unsupported_value' } }, 400)
    queue(refusal, refusal)
    const err = await complete(cfg('openai'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.status).toBe(400)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(0)).toHaveProperty('reasoning')
    expect(sentBody(1)).not.toHaveProperty('reasoning')

    fetchMock.mockClear()
    queue(() => json({ error: { message: 'thinking not supported' } }, 422), TEXT_REPLY.anthropic!)
    await complete(cfg('anthropic'), '', USER, [], opts)
    expect(sentBody(1)).not.toHaveProperty('thinking')
    expect(sentBody(1)).not.toHaveProperty('output_config')

    fetchMock.mockClear()
    queue(() => json({ error: { message: 'reasoning_effort is not supported by this model' } }, 400), TEXT_REPLY.chat!)
    await complete(cfg('gemini'), '', USER, [], opts)
    expect(sentBody(1)).not.toHaveProperty('reasoning_effort')

    fetchMock.mockClear()
    queue(() => json({ error: 'model does not support thinking' }, 400), TEXT_REPLY.ollama!)
    await complete(cfg('ollama'), '', USER, [], opts)
    expect(sentBody(1)).not.toHaveProperty('think')
  })

  it('the maximum effort refused is lowered to extra high before the effort is dropped', async () => {
    const refusal = (): Response => json({ error: { message: 'invented refusal', param: 'reasoning.effort', code: 'unsupported_value' } }, 400)
    queue(refusal, refusal, TEXT_REPLY.responses!)
    await complete(cfg('openai', { effort: 'max' }), '', USER, [], opts)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(sentBody(0).reasoning).toMatchObject({ effort: 'max' })
    expect(sentBody(1).reasoning).toMatchObject({ effort: 'xhigh' })
    expect(sentBody(2)).not.toHaveProperty('reasoning')

    fetchMock.mockClear()
    queue(() => json({ error: { message: 'reasoning_effort max is not supported' } }, 400), TEXT_REPLY.chat!)
    await complete(cfg('opencode-go', { effort: 'max' }), '', USER, [], opts)
    expect(sentBody(0).reasoning_effort).toBe('max')
    expect(sentBody(1).reasoning_effort).toBe('xhigh')

    fetchMock.mockClear()
    queue(TEXT_REPLY.anthropic!)
    await complete(cfg('anthropic', { effort: 'max' }), '', USER, [], opts)
    expect(sentBody(0).output_config).toMatchObject({ effort: 'max' })
  })

  it('a refusal of another parameter is not retried without the effort', async () => {
    queue(() => json({ error: { param: 'tools', code: 'invalid_value' } }, 400))
    await expect(complete(cfg('openai'), '', USER, TOOLS, opts)).rejects.toBeInstanceOf(ProviderError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('an anthropic 400 about a tool schema is not retried without thinking', async () => {
    queue(() =>
      json({ type: 'error', error: { type: 'invalid_request_error', message: 'tools.0.input_schema: JSON schema is invalid' } }, 400)
    )
    const err = await complete(cfg('anthropic'), '', USER, TOOLS, opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.status).toBe(400)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('429 with retry-after waits and retries before LimitError', async () => {
    const limited = (): Response => json({ error: { code: 'rate_limit_exceeded' } }, 429, { 'retry-after': '7' })
    queue(limited, TEXT_REPLY.chat!)
    await expect(complete(cfg('gemini'), '', USER, [], opts)).resolves.toMatchObject({ turn: { content: 'ok' } })
    expect(timing.sleep).toHaveBeenCalledWith(7000, undefined)

    fetchMock.mockClear()
    vi.mocked(timing.sleep).mockClear()
    queue(limited, limited, limited, limited)
    const err = await complete(cfg('gemini'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(LimitError)
    expect(typeof err.resetsAt).toBe('string')
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(timing.sleep).toHaveBeenCalledTimes(3)
  })

  it('429 without retry-after waits 5, 15 and 45 seconds', async () => {
    const limited = (): Response => json({ error: { code: 'rate_limit_exceeded' } }, 429)
    queue(limited, limited, limited, limited)
    const err = await complete(cfg('anthropic'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(LimitError)
    expect(err.resetsAt).toBeUndefined()
    expect(vi.mocked(timing.sleep).mock.calls.map((c) => c[0])).toEqual([5000, 15000, 45000])
  })

  it('5xx and network failures are retried twice with a pause', async () => {
    queue(() => new Response('', { status: 503 }), TEXT_REPLY.chat!)
    await expect(complete(cfg('openrouter'), '', USER, [], opts)).resolves.toMatchObject({ stop: 'end' })

    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    const err = await complete(cfg('openrouter'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.code).toBe('network_error')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('a reply cut mid-stream is asked again, and a lasting cut is a stream_cut that keeps no text', async () => {
    const cut = (): Response =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"TEXTO_PARCIAL"}}]}\n\n'))
            controller.error(new TypeError('terminated'))
          }
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } }
      )
    queue(cut, TEXT_REPLY.chat!)
    await expect(complete(cfg('openrouter'), '', USER, [], opts)).resolves.toMatchObject({ turn: { content: 'ok' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => cut())
    const err = await complete(cfg('openrouter'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.code).toBe('stream_cut')
    expect(err.retryable).toBe(true)
    expect(String(err.message)).not.toContain('TEXTO_PARCIAL')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('an anthropic 400 that names max_tokens is asked again once with 32000', async () => {
    const refusal = (): Response =>
      json({ type: 'error', error: { type: 'invalid_request_error', message: 'max_tokens: 64000 > 32000, which is the maximum allowed number of output tokens' } }, 400)
    queue(refusal, TEXT_REPLY.anthropic!)
    await expect(complete(cfg('anthropic'), '', USER, [], opts)).resolves.toMatchObject({ turn: { content: 'ok' } })
    expect(sentBody(0).max_tokens).toBe(64000)
    expect(sentBody(1).max_tokens).toBe(32000)
    // The effort stays: only max_tokens was refused.
    expect(sentBody(1)).toHaveProperty('thinking')

    fetchMock.mockReset()
    queue(refusal, refusal)
    const err = await complete(cfg('anthropic'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.status).toBe(400)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('an opencode go 404 on the chat call says the service path did not answer, not that the model is missing', async () => {
    queue(() => json({ error: { message: 'Not Found' } }, 404))
    const err = await complete(cfg('opencode-go'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.code).toBe('go_path_not_found')
    expect(providerErrorKey(err)).toBe('labiia.ai.connection.goPathMissing')
    // Another service's 404 keeps its own meaning.
    queue(() => json({ error: { message: 'Not Found' } }, 404))
    const other = await complete(cfg('openrouter'), '', USER, [], opts).catch((e) => e)
    expect(providerErrorKey(other)).toBeUndefined()
  })

  it('an ollama 400 on a request with tools hints that the model may not support tools', async () => {
    queue(() => json({ error: 'registry.ollama.ai/library/modelo-x does not support tools' }, 400))
    const err = await complete(cfg('ollama'), '', USER, TOOLS, opts).catch((e) => e)
    expect(err.code).toBe('tools_refused')
    expect(providerErrorKey(err)).toBe('labiia.ai.connection.ollamaNoTools')
    // Without tools, a 400 is an ordinary failure.
    queue(() => json({ error: 'bad request' }, 400))
    const plain = await complete(cfg('ollama'), '', USER, [], opts).catch((e) => e)
    expect(providerErrorKey(plain)).toBeUndefined()
  })

  it('401 becomes AuthError and a missing credential never reaches the network', async () => {
    queue(() => json({ error: { code: 'invalid_api_key' } }, 401))
    await expect(complete(cfg('openai'), '', USER, [], opts)).rejects.toBeInstanceOf(AuthError)

    fetchMock.mockClear()
    vi.mocked(callRust).mockImplementation(async () => {
      throw new Error('missing-key')
    })
    const err = await complete(cfg('anthropic'), '', USER, [], opts).catch((e) => e)
    expect(err).toBeInstanceOf(AuthError)
    expect(err.code).toBe('missing-key')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('api key never appears in thrown messages or console output', async () => {
    const writes: string[] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        writes.push(args.map(String).join(' '))
      })
    }
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk))
      return true
    })
    const echo = (status: number) => (): Response =>
      json({ error: { code: KEY, message: `invalid key ${KEY}`, param: KEY } }, status)
    const messages: string[] = []
    const stacks: string[] = []
    for (const status of [400, 401, 403, 404, 429, 500]) {
      fetchMock.mockImplementation(async () => echo(status)())
      for (const service of ['openai', 'anthropic', 'gemini', 'chatgpt'] as ServiceId[]) {
        const err = await complete(cfg(service), '', USER, [], opts).catch((e) => e)
        expect(err).toBeInstanceOf(Error)
        messages.push(String(err.message))
        stacks.push(String(err.stack), JSON.stringify(err))
      }
    }
    fetchMock.mockImplementation(async () => sse(`data: {"type":"response.failed","response":{"error":{"code":"${KEY}","message":"${KEY}"}}}\n\n`))
    const midStream = await complete(cfg('openai'), '', USER, [], opts).catch((e) => e)
    messages.push(String(midStream.message))
    stacks.push(String(midStream.stack))
    for (const text of [...messages, ...stacks, ...writes]) expect(text).not.toContain(KEY)
    for (const text of messages) expect(text.length).toBeLessThanOrEqual(ERROR_MESSAGE_MAX)
  })
})
