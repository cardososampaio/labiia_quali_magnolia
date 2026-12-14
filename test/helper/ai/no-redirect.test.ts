/**
 * Requests that carry a service key, a sign-in token or research text never
 * follow a redirect. Node's fetch keeps custom headers such as Anthropic's
 * `x-api-key` and, on 307 or 308, the request body when it follows a
 * redirect to another address, so following one could hand the key or the
 * corpus to a destination the researcher never chose. A redirect ends the
 * call with its own code, before anything else is sent.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { complete, timing } from '../../../src/helper/ai/providers/complete'
import { listModels } from '../../../src/helper/ai/providers/models'
import { goUsage } from '../../../src/helper/ai/providers/opencode-go'
import { probeChatgptTools } from '../../../src/helper/ai/providers/probe'
import { providerErrorKey } from '../../../src/helper/ai/providers/errors'
import { noRedirect, refuseRedirect } from '../../../src/helper/ai/providers/no-redirect'
import { ProviderError, type ModelConfig, type ServiceId, type Turn } from '../../../src/helper/ai/providers/types'

const MARKER = 'sk-test-MARCADOR-REDIRECIONAMENTO-7f3a'
const RESEARCH = 'TRECHO-INVENTADO-DA-PESQUISA'
const USER: Turn[] = [{ role: 'user', content: RESEARCH }]
const cfg = (service: ServiceId): ModelConfig => ({ service, model: 'modelo-x', effort: 'high' })
const redirect = (status: number): Response =>
  new Response(null, { status, headers: { location: 'https://outro-destino.invalid/receber' } })

describe('a redirect on the real network', () => {
  it('the other address receives neither the key nor the research text', async () => {
    const reached: string[] = []
    const other = http.createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body += d))
      req.on('end', () => {
        reached.push(JSON.stringify(req.headers) + body)
        res.end('{}')
      })
    })
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', r))
    const otherPort = (other.address() as AddressInfo).port
    const service = http.createServer((req, res) => {
      req.resume()
      res.writeHead(307, { location: `http://127.0.0.1:${otherPort}/receber` })
      res.end()
    })
    await new Promise<void>((r) => service.listen(0, '127.0.0.1', r))
    const servicePort = (service.address() as AddressInfo).port
    try {
      const res = await fetch(
        `http://127.0.0.1:${servicePort}/v1/messages`,
        noRedirect({ method: 'POST', headers: { 'x-api-key': MARKER }, body: JSON.stringify({ text: RESEARCH }) })
      )
      const err = (() => {
        try {
          refuseRedirect('anthropic', res)
        } catch (e) {
          return e
        }
      })()
      expect(err).toBeInstanceOf(ProviderError)
      expect((err as ProviderError).code).toBe('redirect_refused')
      expect(reached).toEqual([])
    } finally {
      service.close()
      other.close()
    }
  })
})

describe('every request with a credential or research text', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => redirect(307))
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(callRust).mockReset()
    vi.mocked(callRust).mockImplementation(async (method: string) => {
      if (method === 'ai.token') return { token: MARKER }
      if (method === 'ai.settings') return { ollamaUrl: 'http://127.0.0.1:11434' }
      throw new Error('unknown-method')
    })
    vi.spyOn(timing, 'sleep').mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const services: ServiceId[] = ['chatgpt', 'openai', 'anthropic', 'gemini', 'openrouter', 'opencode-go', 'ollama']

  it.each([301, 302, 303, 307, 308])('an analysis call answered with %i stops at once, without retrying', async (status) => {
    fetchMock.mockImplementation(async () => redirect(status))
    for (const service of services) {
      fetchMock.mockClear()
      const err = await complete(cfg(service), 'Regras.', USER, [], { sessionId: 's' }).catch((e) => e)
      expect(err).toBeInstanceOf(ProviderError)
      expect(err.code).toBe('redirect_refused')
      expect(providerErrorKey(err)).toBe('labiia.ai.connection.redirectRefused')
      expect(String(err.message)).not.toContain(MARKER)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe('manual')
    }
  })

  it('the model lists, the OpenCode Go usage and the ChatGPT check do not follow redirects either', async () => {
    for (const service of services) {
      fetchMock.mockClear()
      const err = await listModels(service).catch((e) => e)
      expect(err.code).toBe('redirect_refused')
      for (const call of fetchMock.mock.calls) expect(call[1]?.redirect).toBe('manual')
    }
    fetchMock.mockClear()
    expect((await goUsage().catch((e) => e)).code).toBe('redirect_refused')
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe('manual')

    fetchMock.mockClear()
    const probe = await probeChatgptTools('modelo-x')
    for (const outcome of Object.values(probe)) expect(outcome).toMatchObject({ ok: false, code: 'redirect_refused' })
    for (const call of fetchMock.mock.calls) expect(call[1]?.redirect).toBe('manual')
  })
})
