import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { paths } from '../../../src/helper/paths'
import { complete, timing } from '../../../src/helper/ai/providers/complete'
import { listModels, testConnection } from '../../../src/helper/ai/providers/models'
import { readErrorInfo } from '../../../src/helper/ai/providers/error-info'
import { configurePaths } from '../../../src/helper/paths'
import { goUsage } from '../../../src/helper/ai/providers/opencode-go'
import { probeBodies, probeChatgptTools } from '../../../src/helper/ai/providers/probe'
import { LimitError, type ModelConfig, type ServiceId, type Turn } from '../../../src/helper/ai/providers/types'

const KEY = 'sk-test-FAKE-0123456789'
const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const sse = (text: string): Response => new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } })
const CHAT_OK =
  'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'

const USER: Turn[] = [{ role: 'user', content: 'Analise o corpus inventado.' }]
const goCfg: ModelConfig = { service: 'opencode-go', model: 'modelo-go', effort: 'high' }
const GO = 'https://opencode.ai/inference/go'
const USAGE = {
  rolling: { status: 'ok', percent: 12, resetsAt: '2030-01-01T05:00:00Z' },
  weekly: { status: 'rate-limited', percent: 100, resetsAt: '2030-01-04T00:00:00Z' },
  monthly: { status: 'rate-limited', percent: 100, resetsAt: '2030-01-20T00:00:00Z' }
}

let fetchMock: ReturnType<typeof vi.fn>
const headersOf = (call: number): Headers => new Headers(fetchMock.mock.calls[call]?.[1]?.headers as Record<string, string>)
const urlOf = (call: number): string => String(fetchMock.mock.calls[call]?.[0])
const bodyOf = (call: number): Record<string, any> => JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body))

beforeEach(() => {
  fetchMock = vi.fn(async () => {
    throw new Error('unexpected fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string) => {
    if (method === 'ai.token') return { token: KEY }
    if (method === 'ai.settings') return { ollamaUrl: 'http://127.0.0.1:11434' }
    throw new Error('unknown-method')
  })
  vi.spyOn(timing, 'sleep').mockResolvedValue(undefined)
  paths.appVersion = '9.8.7'
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('model lists', () => {
  it('chatgpt models keep only visibility list and show display_name', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        models: [
          { slug: 'gpt-a', display_name: 'GPT A', visibility: 'list', context_window: 272000 },
          { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' },
          { slug: 'gpt-b', visibility: 'list' },
          { display_name: 'no slug', visibility: 'list' }
        ]
      })
    )
    const models = await listModels('chatgpt')
    expect(models).toEqual([
      { id: 'gpt-a', label: 'GPT A', contextTokens: 272000 },
      { id: 'gpt-b', label: 'gpt-b' }
    ])
    expect(urlOf(0)).toBe('https://api.openai.com/v1/models')
    expect(headersOf(0).get('authorization')).toBe(`Bearer ${KEY}`)
  })

  it('key services list models only from their own host', async () => {
    const hosts: Record<string, string> = {
      openai: 'https://api.openai.com/v1/models',
      anthropic: 'https://api.anthropic.com/v1/models?limit=1000',
      gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
      openrouter: 'https://openrouter.ai/api/v1/models',
      'opencode-go': `${GO}/v1/models`
    }
    for (const [service, url] of Object.entries(hosts)) {
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'models/m1', context_length: 1000 }] }))
      const models = await listModels(service as ServiceId)
      expect(urlOf(0)).toBe(url)
      expect(models[0]?.id).toBe(service === 'gemini' ? 'm1' : 'models/m1')
    }
  })

  it('ollama models come from the address in the settings and use no key', async () => {
    fetchMock.mockResolvedValueOnce(json({ models: [{ name: 'llama3:8b' }] })).mockResolvedValueOnce(json({}, 404))
    expect(await listModels('ollama')).toEqual([{ id: 'llama3:8b', label: 'llama3:8b' }])
    expect(urlOf(0)).toBe('http://127.0.0.1:11434/api/tags')
    expect(headersOf(0).get('authorization')).toBeNull()
  })

  it('an ollama model gets its context from /api/show, and an unknown one none', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/api/tags')) return json({ models: [{ name: 'qwen3:8b' }, { name: 'velho' }] })
      const model = JSON.parse(String(init?.body)).model
      if (model === 'qwen3:8b') return json({ model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40960 } })
      return json({ model_info: { 'general.architecture': 'llama' } })
    })
    expect(await listModels('ollama')).toEqual([
      { id: 'qwen3:8b', label: 'qwen3:8b', contextTokens: 40960 },
      { id: 'velho', label: 'velho' }
    ])
    expect(urlOf(1)).toBe('http://127.0.0.1:11434/api/show')
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST')
    expect(headersOf(1).get('authorization')).toBeNull()
  })
})

describe('OpenCode Go', () => {
  it('opencode go sends user agent and x-opencode-session on every request', async () => {
    fetchMock
      .mockResolvedValueOnce(sse(CHAT_OK))
      .mockResolvedValueOnce(json({ data: [{ id: 'modelo-go' }] }))
      .mockResolvedValueOnce(json(USAGE))
    await complete(goCfg, '', USER, [], { sessionId: 'conversa-1' })
    await listModels('opencode-go')
    await goUsage('conversa-1')
    expect(urlOf(0)).toBe(`${GO}/openai/v1/chat/completions`)
    expect(urlOf(1)).toBe(`${GO}/v1/models`)
    expect(urlOf(2)).toBe(`${GO}/v1/usage`)
    for (const call of [0, 1, 2]) {
      expect(headersOf(call).get('user-agent')).toBe('labiia_quali/9.8.7')
      expect(headersOf(call).get('authorization')).toBe(`Bearer ${KEY}`)
    }
    expect(headersOf(0).get('x-opencode-session')).toBe('conversa-1')
    expect(headersOf(2).get('x-opencode-session')).toBe('conversa-1')
    expect(headersOf(1).get('x-opencode-session')).toBeTruthy()
    for (const forbidden of ['temperature', 'top_p', 'top_k']) expect(bodyOf(0)).not.toHaveProperty(forbidden)
  })

  it('403 EntitlementError says a Go subscription is needed', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { name: 'EntitlementError', message: 'no plan' } }, 403))
    const result = await testConnection('opencode-go')
    expect(result.ok).toBe(false)
    expect(result.messageKey).toBe('labiia.ai.connection.noGoSubscription')
  })

  it('401 on go means the key is not valid', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'invalid_api_key' } }, 401))
    expect((await testConnection('opencode-go')).messageKey).toBe('labiia.ai.connection.invalidKey')
  })

  it('go usage maps the three windows', async () => {
    fetchMock.mockResolvedValueOnce(json(USAGE))
    expect(await goUsage()).toEqual(USAGE)
  })

  it('429 on go with a rate-limited window carries the latest resetsAt', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'rate_limited' } }, 429)).mockResolvedValueOnce(json(USAGE))
    const err = await complete(goCfg, '', USER, [], { sessionId: 's' }).catch((e) => e)
    expect(err).toBeInstanceOf(LimitError)
    expect(err.resetsAt).toBe('2030-01-20T00:00:00.000Z')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(urlOf(1)).toBe(`${GO}/v1/usage`)
  })

  it('429 on go without an exhausted window is retried as an ordinary rate limit', async () => {
    const calm = { ...USAGE, weekly: { ...USAGE.weekly, status: 'ok' }, monthly: { ...USAGE.monthly, status: 'ok' } }
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: 'rate_limited' } }, 429))
      .mockResolvedValueOnce(json(calm))
      .mockResolvedValueOnce(sse(CHAT_OK))
    const reply = await complete(goCfg, '', USER, [], { sessionId: 's' })
    expect(reply.turn.content).toBe('ok')
  })
})

describe('connection test', () => {
  it('test connection never returns the key', async () => {
    const seen: string[] = []
    for (const status of [401, 403, 404, 429, 500]) {
      for (const service of ['openai', 'anthropic', 'opencode-go', 'chatgpt'] as const) {
        fetchMock.mockReset()
        fetchMock.mockImplementation(async () =>
          json({ error: { code: KEY, message: `bad ${KEY}`, param: KEY } }, status)
        )
        seen.push(JSON.stringify(await testConnection(service)))
        seen.push(JSON.stringify(await testConnection(service, 'm')))
      }
    }
    fetchMock.mockReset()
    fetchMock.mockRejectedValue(new Error(`socket ${KEY}`))
    seen.push(JSON.stringify(await testConnection('openai')))
    for (const text of seen) expect(text).not.toContain(KEY)
    expect(JSON.parse(seen[0]!)).toMatchObject({ ok: false })
  })

  it('with a model it also sends a minimal request and reports success', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'm' }] })).mockResolvedValueOnce(sse(CHAT_OK))
    expect(await testConnection('openrouter', 'm')).toEqual({ ok: true })
    expect(urlOf(1)).toBe('https://openrouter.ai/api/v1/chat/completions')
  })

  it('a missing key is reported as no key saved', async () => {
    vi.mocked(callRust).mockResolvedValue({ token: null })
    expect((await testConnection('openai')).messageKey).toBe('labiia.ai.connection.noKey')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('connection test limits', () => {
  it('a model request that never answers ends as unreachable', async () => {
    // The request's 60 s limit, shortened so the test does not wait.
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const c = new AbortController()
      setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), ms === 60000 ? 30 : 15000)
      return c.signal
    })
    fetchMock
      .mockResolvedValueOnce(json({ data: [{ id: 'm' }] }))
      .mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
          })
      )
    const result = await testConnection('openrouter', 'm')
    expect(timeoutSpy).toHaveBeenCalledWith(60000)
    expect(result.ok).toBe(false)
    expect(result.messageKey).toBe('labiia.ai.connection.unreachable')
    expect(bodyOf(1).messages[0]).toEqual({ role: 'system', content: 'Reply with OK.' })
  })

  it('an Anthropic error envelope is not read as the code "error"', async () => {
    const res = json({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }, 529)
    expect((await readErrorInfo(res)).code).toBe('overloaded_error')
    const bare = json({ type: 'error', message: 'x' }, 500)
    expect((await readErrorInfo(bare)).code).toBeUndefined()
  })

  it('the --dev flag is read from the helper command line', () => {
    configurePaths(['--data', 'x'])
    expect(paths.dev).toBe(false)
    configurePaths(['--data', 'x', '--dev'])
    expect(paths.dev).toBe(true)
    configurePaths([])
  })
})

describe('ChatGPT tool format probe', () => {
  it('probe tries each shape and reports only status, code and param', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ models: [{ slug: 'gpt-a', visibility: 'list' }] }))
      .mockResolvedValueOnce(json({ error: { code: 'invalid_value', param: 'tools[0]', message: 'secret text' } }, 400))
      .mockResolvedValueOnce(new Response('data: {}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }))
      .mockResolvedValueOnce(json({ error: { message: 'only text' } }, 422))
    const out = await probeChatgptTools()
    expect(out).toEqual({
      'top-level-function': { ok: false, status: 400, code: 'invalid_value', param: 'tools[0]' },
      namespace: { ok: true, status: 200 },
      'additional-tools': { ok: false, status: 422 }
    })
    expect(JSON.stringify(out)).not.toContain('secret text')
    expect(JSON.stringify(out)).not.toContain(KEY)
    const bodies = [1, 2, 3].map(bodyOf)
    expect(bodies[0]!.tools[0].type).toBe('function')
    expect(bodies[1]!.tools[0]).toMatchObject({ type: 'namespace', name: 'labiia_quali' })
    expect(bodies[2]!.input[0].type).toBe('additional_tools')
    for (const body of bodies) {
      expect(body).toMatchObject({ model: 'gpt-a', store: false, stream: true })
      expect(body).not.toHaveProperty('temperature')
    }
    for (const call of [1, 2, 3]) expect(urlOf(call)).toBe('https://api.openai.com/v1/responses')
  })

  it('probe bodies are built for the model given', () => {
    expect(probeBodies('x').namespace.model).toBe('x')
  })
})
