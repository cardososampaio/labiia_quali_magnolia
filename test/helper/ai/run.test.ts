import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { callRust, emit } from '../../../src/helper/protocol'
import { agentDeps } from '../../../src/helper/ai/agent'
import { callTools, fakeProvider, say, type FakeStep } from '../../../src/helper/ai/fake-provider'
import { MAX_RUNS } from '../../../src/helper/ai/budget'
import { AuthError, LimitError, ProviderError } from '../../../src/helper/ai/providers/errors'
import {
  CALL_CAP_DEFAULT,
  CALL_LIMIT_KEY,
  ONE_CONNECTED_APP,
  TOO_MANY_RUNS,
  PROGRESS_EVENT,
  callCap,
  cancelRun,
  outcomeOf,
  pauseAll,
  pauseRun,
  resumeRun,
  settled,
  startRun,
  type RunProgress,
  type RunState
} from '../../../src/helper/ai/run'

const CORPUS_TEXT = 'TEXTO-DO-CORPUS que nunca vai a um evento'
const FIRST_MESSAGE = 'PEDIDO-INICIAL do pesquisador'
const TABLE_TEXT = 'TABELA-DE-ANONIMIZACAO Ana -> [PESSOA_1]'

let files: Map<string, string>
let jsonl: Record<string, unknown>[]
let state: RunState | null
let stateSaves: RunState[]
let events: RunProgress[]
let rustCalls: { method: string; params: any }[]

beforeEach(() => {
  files = new Map([
    ['corpus/d1.txt', CORPUS_TEXT],
    ['anonimizacao.json', TABLE_TEXT],
    ['skill/SKILL.md', 'skill']
  ])
  jsonl = []
  state = null
  stateSaves = []
  events = []
  rustCalls = []
  vi.mocked(emit).mockReset()
  vi.mocked(emit).mockImplementation((event: string, payload: unknown) => {
    if (event === PROGRESS_EVENT) events.push(structuredClone(payload as RunProgress))
  })
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
    rustCalls.push({ method, params })
    switch (method) {
      case 'ai.tools.descriptions':
        return { auditar_analise: 'audita', anonimizar: 'anonimiza' }
      case 'ai.state.save':
        state = structuredClone(params.state)
        stateSaves.push(structuredClone(params.state))
        return {}
      case 'ai.state.load':
        return { state: structuredClone(state) }
      case 'ai.workspace.list':
        return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.read': {
        if (params.path === 'anonimizacao.json') throw new Error('not-allowed')
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text, totalChars: text.length, nextOffset: null }
      }
      case 'ai.workspace.write':
        files.set(params.path, params.text)
        return {}
      case 'ai.workspace.readAll': {
        if (params.path === 'subagentes.jsonl') return { text: jsonl.map((l) => JSON.stringify(l) + '\n').join('') }
        if (params.path === 'anonimizacao.json') throw new Error('not-allowed')
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.subagents.append':
        jsonl.push(params.line)
        return {}
      case 'ai.program.write':
        files.set(params.path, params.text)
        return {}
      case 'ai.anonymize':
        for (const [path, text] of [...files]) {
          if (path.startsWith('corpus/')) files.set(`corpus-anonimizado/${path.slice('corpus/'.length)}`, text.replace(/Ana/g, '[PESSOA_1]'))
        }
        return { trocas: 1, por_classe: { PESSOA: 1, LOCAL: 0, ORG: 0, CONTATO: 0 }, nao_encontrados: 0 }
      default:
        throw new Error(`unknown-method: ${method}`)
    }
  })
})

afterEach(async () => {
  // No run is left behind for the next test.
  await pauseAll(50)
  await settled()
})

function spec(over: Record<string, unknown> = {}) {
  return {
    id: 'run1',
    kind: 'atr',
    main: { service: 'openai', model: 'principal', effort: 'high' },
    anonymize: false,
    system: 'instruções do analista',
    firstMessage: FIRST_MESSAGE,
    doneFiles: ['relatorio.md'],
    ...over
  }
}

function script(steps: FakeStep[]) {
  const fake = fakeProvider(steps)
  agentDeps.complete = fake.complete
  return fake
}

const write = (caminho: string, texto = 'conteúdo'): [string, Record<string, unknown>] => ['gravar_arquivo', { caminho, texto }]
const open = (instrucoes: string): [string, Record<string, unknown>] => [
  'abrir_subagente',
  { instrucoes, arquivos: [], funcao: 'outra', fase: 'F2' }
]
const final = (): RunProgress => events[events.length - 1]!

describe('analysis run', () => {
  it('ai.run answers started at once and progress comes by events', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fake = fakeProvider([callTools([write('relatorio.md')]), say('fim')])
    agentDeps.complete = async (...args) => {
      await gate
      return fake.complete(...args)
    }
    expect(startRun(spec())).toEqual({ started: true })
    // The answer came while the model call is still waiting.
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fake.requests).toHaveLength(0)
    // Only running events so far, the last one saying the run waits for the model.
    expect(new Set(events.map((e) => e.status))).toEqual(new Set(['running']))
    expect(final().detail?.activity).toEqual({ kind: 'model' })
    release()
    await settled()
    expect(final()).toMatchObject({ id: 'run1', status: 'done', calls: 2, files: 1 })
    expect(events.some((e) => e.status === 'running' && e.lastFile === 'relatorio.md')).toBe(true)
    expect(state!.status).toBe('done')
    expect(state!.version).toBe(1)
    expect(state!.calls).toBe(2)
  })

  it('two runs go on at once, each with its own state, and a third is refused', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    // Each run is answered from its own conversation, one step of each in turn.
    const calls = new Map<string, number>()
    agentDeps.complete = async (cfg, _system, _turns, _tools, opts) => {
      await gate
      const id = opts.sessionId
      const n = (calls.get(id) ?? 0) + 1
      calls.set(id, n)
      await new Promise((r) => setTimeout(r, 1))
      return fakeProvider([n === 1 ? callTools([write('relatorio.md', `de ${id} por ${cfg.model}`)]) : say('fim')]).complete(cfg, '', [], [], opts)
    }
    startRun(spec())
    startRun(spec({ id: 'run2', main: { service: 'anthropic', model: 'outro', effort: 'low' } }))
    expect(MAX_RUNS).toBe(2)
    expect(() => startRun(spec({ id: 'run3' }))).toThrow(TOO_MANY_RUNS)
    await expect(resumeRun('run3')).rejects.toThrow(TOO_MANY_RUNS)
    release()
    await settled()
    for (const [id, model] of [['run1', 'principal'], ['run2', 'outro']] as const) {
      expect(events.filter((e) => e.id === id).at(-1)).toMatchObject({ status: 'done', calls: 2, files: 1 })
      const saves = rustCalls.filter((c) => c.method === 'ai.state.save' && c.params.id === id)
      expect(saves.at(-1)!.params.state).toMatchObject({ status: 'done', calls: 2, spec: { id, main: { model } } })
      // Nothing of one is written in the folder of the other.
      expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.id === id).map((c) => c.params.text)).toEqual([`de ${id} por ${model}`])
    }
    // Once they ended, a new run starts.
    script([callTools([write('relatorio.md')]), say('fim')])
    expect(startRun(spec({ id: 'run3' }))).toEqual({ started: true })
    await settled()
  })

  it('pausing one run leaves the other going, and closing the program pauses both', async () => {
    agentDeps.complete = (_cfg, _system, _turns, _tools, opts) =>
      new Promise((_, reject) => opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
    const last = (id: string) => events.filter((e) => e.id === id).at(-1)?.status
    startRun(spec())
    startRun(spec({ id: 'run2' }))
    await new Promise((r) => setTimeout(r, 10))
    expect(pauseRun('run1')).toEqual({ pausing: true })
    await vi.waitFor(() => expect(last('run1')).toBe('paused'))
    expect(last('run2')).toBe('running')
    await vi.waitFor(() => expect(startRun(spec({ id: 'run4' }))).toEqual({ started: true }))
    expect((await pauseAll()).paused.sort()).toEqual(['run2', 'run4'])
    expect([last('run2'), last('run4')]).toEqual(['paused', 'paused'])
  })

  it('the app the researcher works in does one analysis at a time', async () => {
    const app = { service: 'connected-app', model: 'connected-app', effort: 'high' }
    agentDeps.complete = (_cfg, _system, _turns, _tools, opts) =>
      new Promise((_, reject) => opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
    startRun(spec({ main: app }))
    expect(() => startRun(spec({ id: 'run2', main: app }))).toThrow(ONE_CONNECTED_APP)
    // The refused one took no place: another service still starts.
    expect(startRun(spec({ id: 'run3' }))).toEqual({ started: true })
  })

  it('LimitError sets status limit with resetsAt', async () => {
    const resetsAt = '2026-12-06T03:00:00Z'
    script([new LimitError('anthropic: HTTP 429 rate_limit_error', { resetsAt, manageUrl: 'https://example.test/usage' })])
    startRun(spec({ main: { service: 'anthropic', model: 'm', effort: 'high' } }))
    await settled()
    expect(final()).toMatchObject({
      status: 'limit',
      resetsAt,
      manageUrl: 'https://example.test/usage',
      errorKey: 'labiia.ai.connection.limitReached'
    })
    expect(state!.status).toBe('limit')
    expect(state!.error).toEqual({ key: 'labiia.ai.connection.limitReached', resetsAt, manageUrl: 'https://example.test/usage' })
    // The error object itself is never kept.
    expect(JSON.stringify(state)).not.toContain('LimitError')
  })

  it('resume after limit continues without repeating finished tool calls', async () => {
    script([callTools([write('a.md', 'primeiro'), open('Contestação')]), new LimitError('openai: HTTP 429')])
    startRun(spec())
    await settled()
    expect(final().status).toBe('limit')
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.path === 'a.md')).toHaveLength(1)

    const fake = script([say('contestação pronta'), callTools([write('relatorio.md')]), say('fim')])
    expect(await resumeRun('run1')).toEqual({ started: true })
    await settled()
    expect(final().status).toBe('done')
    // a.md was not written again; the subagent ran, then the main conversation went on.
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.path === 'a.md')).toHaveLength(1)
    expect((fake.requests[0]!.turns[0] as { content: string }).content).toContain('Contestação')
    expect(fake.requests).toHaveLength(3)
    expect(final().calls).toBe(4)
  })

  it('resume during a subagent goes on from its saved conversation and keeps one jsonl line', async () => {
    script([callTools([open('Avaliação')]), callTools([write('avaliacao-parcial.md')]), new LimitError('openai: HTTP 429')])
    startRun(spec())
    await settled()
    expect(final().status).toBe('limit')
    expect(state!.sub).toMatchObject({ index: 1 })
    expect(state!.main.subOpen).toBe(1)
    expect(jsonl).toHaveLength(0)
    const startedAt = state!.sub!.inicio

    const fake = script([
      callTools([write('avaliacao.md')]),
      say('avaliação pronta'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await resumeRun('run1')
    await settled()
    expect(final().status).toBe('done')
    // The subagent went on from where it stopped, with the same number:
    // its first request carries its earlier work, which is not done again.
    const turns = fake.requests[0]!.turns
    expect(turns).toHaveLength(3)
    expect((turns[0] as { content: string }).content).toContain('Avaliação')
    expect(fake.requests[0]!.sessionId).toBe('run1-sub-1')
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.path === 'avaliacao-parcial.md')).toHaveLength(1)
    expect(jsonl.map((l) => l.indice)).toEqual([1])
    expect(jsonl[0]!.inicio).toBe(startedAt)
    expect(state!.sub).toBeUndefined()
    // Each model call counts once: two before the limit, four after it.
    expect(final().calls).toBe(6)
  })

  it('a subagent paused twice keeps its saved conversation and counts its calls once', async () => {
    script([callTools([open('Avaliação')]), callTools([write('parte-1.md')]), new LimitError('openai: HTTP 429')])
    startRun(spec())
    await settled()
    // Resumed, it stops again before saving anything new.
    script([new LimitError('openai: HTTP 429')])
    await resumeRun('run1')
    await settled()
    expect(final().status).toBe('limit')
    expect(state!.sub).toMatchObject({ index: 1 })
    const fake = script([callTools([write('parte-2.md')]), say('pronta'), callTools([write('relatorio.md')]), say('fim')])
    await resumeRun('run1')
    await settled()
    expect(final().status).toBe('done')
    expect(fake.requests[0]!.turns).toHaveLength(3)
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.path === 'parte-1.md')).toHaveLength(1)
    expect(final().calls).toBe(6)
  })

  it('cancel stops before the next model call and keeps the files', async () => {
    const fake = script([callTools([write('a.md')]), callTools([write('relatorio.md')]), say('fim')])
    let asked = false
    vi.mocked(emit).mockImplementation((event: string, payload: unknown) => {
      if (event !== PROGRESS_EVENT) return
      const p = payload as RunProgress
      events.push(structuredClone(p))
      if (p.lastFile === 'a.md' && !asked) {
        asked = true
        void cancelRun('run1')
      }
    })
    startRun(spec())
    await settled()
    expect(final().status).toBe('cancelled')
    expect(fake.requests).toHaveLength(1)
    expect(files.has('a.md')).toBe(true)
    expect(state!.status).toBe('cancelled')
    await expect(resumeRun('run1')).rejects.toThrow('not-resumable')
  })

  it('cancel of a run that is not in progress marks it cancelled on disk', async () => {
    script([new LimitError('openai: HTTP 429')])
    startRun(spec())
    await settled()
    expect(state!.status).toBe('limit')
    await cancelRun('run1')
    expect(state!.status).toBe('cancelled')
    expect(final().status).toBe('cancelled')
  })

  it('a resume asked while a cancel is saving is refused, and the run stays cancelled', async () => {
    script([new LimitError('openai: HTTP 429')])
    startRun(spec())
    await settled()
    const base = vi.mocked(callRust).getMockImplementation()!
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let held = false
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.state.load' && !held) {
        held = true
        const reply = await base(method, params)
        await gate
        return reply
      }
      return base(method, params)
    })
    const fake = script([callTools([write('relatorio.md')]), say('fim')])
    const cancelling = cancelRun('run1')
    await expect(resumeRun('run1')).rejects.toThrow('already-running')
    release()
    await cancelling
    await settled()
    expect(final().status).toBe('cancelled')
    expect(state!.status).toBe('cancelled')
    expect(fake.requests).toHaveLength(0)
    // Once the cancel is saved, the run is not resumable and nothing is held.
    await expect(resumeRun('run1')).rejects.toThrow('not-resumable')
    script([callTools([write('relatorio.md')]), say('fim')])
    expect(startRun(spec({ id: 'run2' }))).toEqual({ started: true })
    await settled()
  })

  it('auth error pauses and asks to reconnect', async () => {
    script([new AuthError('chatgpt: HTTP 401')])
    startRun(spec({ main: { service: 'chatgpt', model: 'gpt', effort: 'high' } }))
    await settled()
    expect(final()).toMatchObject({ status: 'paused', errorKey: 'labiia.ai.connection.signInAgain' })
    expect(state!.status).toBe('paused')

    script([new AuthError('openai: HTTP 401 invalid_api_key')])
    await resumeRun('run1')
    await settled()
    expect(final()).toMatchObject({ status: 'paused', errorKey: 'labiia.ai.connection.invalidKey' })
  })

  it('pause all pauses the run in progress and names it', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fake = fakeProvider([callTools([write('a.md')]), say('nunca')])
    agentDeps.complete = async (...args) => {
      const reply = await fake.complete(...args)
      await gate
      return reply
    }
    startRun(spec())
    await new Promise((resolve) => setTimeout(resolve, 5))
    const pausing = pauseAll(1000)
    release()
    expect(await pausing).toEqual({ paused: ['run1'] })
    await settled()
    expect(final().status).toBe('paused')
    expect(fake.requests).toHaveLength(1)
  })

  it('state file has no key and no token', async () => {
    const SECRET = 'sk-SEGREDO-123456'
    script([
      callTools([['ler_arquivo', { caminho: 'corpus/d1.txt' }], ['anonimizar', { nomes: [{ texto: 'Ana', classe: 'PESSOA' }] }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    startRun(
      spec({
        apiKey: SECRET,
        token: SECRET,
        main: { service: 'openai', model: 'principal', effort: 'high', key: SECRET, token: SECRET },
        secondary: { service: 'anthropic', model: 's', effort: 'low', apiKey: SECRET }
      })
    )
    await settled()
    expect(final().status).toBe('done')
    expect(stateSaves.length).toBeGreaterThan(2)
    for (const saved of stateSaves) {
      const text = JSON.stringify(saved)
      expect(text).not.toContain(SECRET)
      expect(text).not.toMatch(/"(apiKey|key|token|accessToken|refreshToken)"\s*:/)
      expect(text).not.toContain(TABLE_TEXT)
    }
    expect(Object.keys(state!.spec).sort()).toEqual(['anonymize', 'doneFiles', 'firstMessage', 'id', 'kind', 'main', 'secondary', 'system'])
  })

  it('events carry no corpus text, no first message, no table, no key', async () => {
    const SECRET = 'sk-SEGREDO-654321'
    script([
      callTools([['ler_arquivo', { caminho: 'corpus/d1.txt' }], ['ler_arquivo', { caminho: 'anonimizacao.json' }]]),
      callTools([['anonimizar', { nomes: [{ texto: 'Ana', classe: 'PESSOA' }] }]]),
      callTools([write('relatorio.md', `citação: ${CORPUS_TEXT}`)]),
      new Error(`falha com ${CORPUS_TEXT}`)
    ])
    startRun(spec({ main: { service: 'openai', model: 'principal', effort: 'high', key: SECRET } }))
    await settled()
    expect(events.length).toBeGreaterThan(3)
    const sent = JSON.stringify(vi.mocked(emit).mock.calls)
    for (const forbidden of [CORPUS_TEXT, FIRST_MESSAGE, TABLE_TEXT, SECRET, 'instruções do analista']) {
      expect(sent).not.toContain(forbidden)
    }
    expect(final()).toMatchObject({ status: 'error', errorKey: 'labiia.ai.run.failed' })
    for (const e of events) {
      expect(Object.keys(e).every((k) => ['id', 'kind', 'status', 'phase', 'detail', 'calls', 'files', 'lastFile', 'resetsAt', 'manageUrl', 'errorKey', 'errorDetail'].includes(k))).toBe(true)
      // The activity names a tool and a path, never what the tool was given.
      const activity = e.detail?.activity
      if (activity) expect(Object.keys(activity).every((k) => ['kind', 'file', 'audit', 'sub'].includes(k))).toBe(true)
    }
    // The names to anonymise never leave the tool call.
    expect(events.some((e) => e.detail?.activity?.kind === 'anonymize')).toBe(true)
    expect(sent).not.toContain('PESSOA')
  })

  it('the window learns what the run does, which documents it opened and how long it ran', async () => {
    files.set('corpus/d2.txt', 'outro documento')
    script([
      callTools([['ler_arquivo', { caminho: 'corpus/d1.txt' }]]),
      callTools([['ler_arquivo', { caminho: 'corpus/d1.txt' }], ['ler_arquivo', { caminho: 'skill/SKILL.md' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    startRun(spec())
    await settled()
    expect(events.some((e) => e.detail?.activity?.kind === 'read' && e.detail.activity.file === 'corpus/d1.txt')).toBe(true)
    expect(events.some((e) => e.detail?.activity?.kind === 'write' && e.detail.activity.file === 'relatorio.md')).toBe(true)
    // The same document opened twice counts once; a file outside the corpus not at all.
    expect(final().detail?.read).toEqual({ done: 1, total: 2 })
    expect(state!.detail?.read).toEqual({ done: 1, total: 2 })
    expect(state!.readDocs).toEqual(['d1.txt'])
    expect(final().kind).toBe('atr')
    expect(typeof state!.detail?.activeMs).toBe('number')
  })

  it('the running time is kept across a pause and adds nothing while paused', async () => {
    script([callTools([write('a.md')]), new LimitError('openai: limit', { resetsAt: '2030-01-01T00:00:00Z' })])
    startRun(spec())
    await settled()
    expect(state!.status).toBe('limit')
    const before = state!.detail!.activeMs
    // Time passes while the run waits on its limit; then it resumes.
    state!.detail!.activeMs = 5000
    await new Promise((resolve) => setTimeout(resolve, 300))
    script([callTools([write('relatorio.md')]), say('fim')])
    await resumeRun('run1')
    await settled()
    expect(before).toBeGreaterThanOrEqual(0)
    expect(state!.status).toBe('done')
    // It starts from what was saved, not from the time the run was stopped.
    expect(state!.detail!.activeMs).toBeGreaterThanOrEqual(5000)
    expect(state!.detail!.activeMs).toBeLessThan(5000 + 250)
  })

  it('with anonymisation on, every corpus file is anonymised before the first agent call', async () => {
    files.set('corpus/d1.txt', 'Fala da Ana sobre o trabalho.')
    files.set('corpus/d2.txt', 'Outra fala, sem nomes, bem mais longa que a primeira.')
    const fake = script([
      say('[{"texto": "Ana", "classe": "PESSOA"}]'),
      say('[]'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    // A context this small cuts one chunk per file.
    startRun(spec({ anonymize: true, main: { service: 'openai', model: 'principal', effort: 'high', contextTokens: 100 } }))
    await settled()
    expect(final().status).toBe('done')
    const anonymizer = fake.requests.filter((r) => r.sessionId.includes('-anonimizar'))
    expect(anonymizer).toHaveLength(2)
    expect(anonymizer.every((r) => r.tools.length === 0)).toBe(true)
    const sent = anonymizer.map((r) => (r.turns[0] as { content: string }).content).join('\n')
    expect(sent).toContain('[arquivo d1.txt]')
    expect(sent).toContain('Fala da Ana')
    expect(sent).toContain('[arquivo d2.txt]')
    // The names went to the anonymiser once, before the agent's first call.
    const anonymizeCall = rustCalls.findIndex((c) => c.method === 'ai.anonymize')
    expect(rustCalls.filter((c) => c.method === 'ai.anonymize')).toHaveLength(1)
    expect(rustCalls[anonymizeCall]!.params.nomes).toEqual([{ texto: 'Ana', classe: 'PESSOA' }])
    const agentRequests = fake.requests.filter((r) => !r.sessionId.includes('-anonimizar'))
    expect(fake.requests.indexOf(agentRequests[0]!)).toBe(2)
    expect(agentRequests[0]!.tools.some((t) => t.name === 'anonimizar')).toBe(true)
    // Every call is counted, the anonymisation's included.
    expect(final().calls).toBe(4)
    expect((state!.main as { anon?: unknown }).anon).toEqual({ done: true })
  })

  it('a chunk that stays unreadable stops the run with nothing anonymised and no agent call', async () => {
    files.set('corpus/d1.txt', 'Fala da Ana.')
    const fake = script([say('não sei'), say('talvez Ana'), say('?')])
    startRun(spec({ anonymize: true }))
    await settled()
    expect(final()).toMatchObject({ status: 'error', errorKey: 'labiia.ai.run.failed', errorDetail: 'anonymization-unreadable-answer' })
    expect(fake.requests).toHaveLength(3)
    expect(fake.requests.every((r) => r.tools.length === 0)).toBe(true)
    expect(rustCalls.some((c) => c.method === 'ai.anonymize')).toBe(false)
    expect([...files.keys()].some((p) => p.startsWith('corpus-anonimizado/'))).toBe(false)
  })

  it('in an anonymised run the model cannot read the original corpus', async () => {
    files.set('corpus/x.txt', 'Fala da Ana.')
    const fake = script([
      say('[{"texto": "Ana", "classe": "PESSOA"}]'),
      callTools([
        ['ler_arquivo', { caminho: 'corpus/x.txt' }],
        ['ler_arquivo', { caminho: 'Corpus/x.txt' }],
        ['verificar_citacoes', { modo: 'inventario', dir: 'corpus', output: 'manifesto-corpus.jsonl' }],
        ['ler_arquivo', { caminho: 'corpus-anonimizado/x.txt' }],
        ['listar_arquivos', {}]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    startRun(spec({ anonymize: true }))
    await settled()
    expect(final().status).toBe('done')
    const results = (fake.requests[2]!.turns.at(-1) as { results: { content: string; isError?: boolean }[] }).results
    expect(results[0]).toMatchObject({ isError: true })
    expect(results[0]!.content).toContain('corpus-anonimizado/')
    expect(results[1]).toMatchObject({ isError: true })
    expect(results[2]).toMatchObject({ isError: true })
    expect(results[3]!.content).toContain('Fala da [PESSOA_1].')
    expect(results[4]!.content).not.toContain('"corpus/')
    expect(results.map((r) => r.content).join('\n')).not.toContain('Fala da Ana')
    // The tool layer refused before the app was asked.
    expect(rustCalls.some((c) => c.method === 'ai.workspace.read' && /^corpus\//i.test(c.params.path))).toBe(false)
    expect(rustCalls.some((c) => c.method === 'ai.atr.verificar_citacoes')).toBe(false)
  })

  it('the call ceiling is five times the estimate, or 600 without one', () => {
    expect(callCap({ estimatedCalls: 40 })).toBe(200)
    expect(callCap({})).toBe(CALL_CAP_DEFAULT)
    expect(CALL_CAP_DEFAULT).toBe(600)
  })

  it('a run that reaches its call ceiling pauses, and Resume allows one more round of the same size', async () => {
    // A model that never stops calling tools: each reply rewrites a file.
    const loop = (): FakeStep => callTools([write('notas.md', `versão ${Math.random()}`)])
    const fake = script(Array.from({ length: 30 }, loop))
    startRun(spec({ estimatedCalls: 2 }))
    await settled()
    expect(final()).toMatchObject({ status: 'paused', errorKey: CALL_LIMIT_KEY, calls: 10 })
    expect(fake.requests).toHaveLength(10)
    expect(state!.callCeiling).toBe(10)

    const again = script(Array.from({ length: 30 }, loop))
    await resumeRun('run1')
    await settled()
    expect(final()).toMatchObject({ status: 'paused', errorKey: CALL_LIMIT_KEY, calls: 20 })
    expect(again.requests).toHaveLength(10)
  })

  it('subagent calls count toward the call ceiling', async () => {
    const fake = script([
      callTools([open('Contestação')]),
      ...Array.from({ length: 30 }, () => callTools([write('sub.md', `x ${Math.random()}`)]))
    ])
    startRun(spec({ estimatedCalls: 1 }))
    await settled()
    expect(final()).toMatchObject({ status: 'paused', errorKey: CALL_LIMIT_KEY, calls: 5 })
    expect(fake.requests).toHaveLength(5)
  })

  it('the guided-flow mark of a thematic analysis is kept with the run, so a resumed run keeps its rules', async () => {
    script([callTools([write('relatorio.md')]), say('fim')])
    startRun(spec({ atrFlow: 2 }))
    await settled()
    expect(state?.spec.atrFlow).toBe(2)
  })

  it('an analysis created before the guided flow has no mark and resumes as it started', async () => {
    script([callTools([write('relatorio.md')]), say('fim')])
    startRun(spec({ atrFlow: 7 }))
    await settled()
    expect(state?.spec).not.toHaveProperty('atrFlow')
  })

  it('a spec without a known service or id is refused before anything starts', () => {
    expect(() => startRun(spec({ id: '../x' }))).toThrow('invalid-run-spec: id')
    expect(() => startRun(spec({ main: { service: 'nope', model: 'm', effort: 'high' } }))).toThrow('invalid-run-spec: main')
    expect(events).toHaveLength(0)
    expect(stateSaves).toHaveLength(0)
  })
})

describe('why a run stopped', () => {
  it('a failure with a message of its own keeps its key; any other failure is the general one', () => {
    const failed = (cause: Error) => ({ status: 'error' as const, text: '', error: cause.message, cause })
    const go = outcomeOf(failed(new ProviderError('opencode-go: HTTP 404 go_path_not_found', { status: 404, code: 'go_path_not_found' })) as never, 'opencode-go')
    expect(go.error?.key).toBe('labiia.ai.connection.goPathMissing')
    const tools = outcomeOf(failed(new ProviderError('ollama: HTTP 400 tools_refused', { status: 400, code: 'tools_refused' })) as never, 'ollama')
    expect(tools.error?.key).toBe('labiia.ai.connection.ollamaNoTools')
    const other = outcomeOf(failed(new ProviderError('openai: HTTP 500', { status: 500 })) as never, 'openai')
    expect(other.error?.key).toBe('labiia.ai.run.failed')
  })
})

describe('evaluators in parallel in a run', () => {
  it('each evaluator has its own snapshot while it works, and the window shows each conversation, without text', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const scripts: Record<string, FakeStep[]> = {
      main: [
        callTools([
          ['abrir_subagente', { instrucoes: 'INSTRUCAO-SECRETA do contestador', arquivos: ['corpus/d1.txt'], funcao: 'contestador', fase: 'F4', em_paralelo: true, pasta: 'contestacao/' }]
        ]),
        () => {
          release()
          return callTools([write('notas.md')])
        },
        callTools([['aguardar_subagentes', {}]]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      sub: [callTools([['ler_arquivo', { caminho: 'corpus/d1.txt' }]]), callTools([write('contestacao/parecer.md')]), say('parecer pronto')]
    }
    const at: Record<string, number> = {}
    let total = 0
    agentDeps.complete = async (_m, _s, _t, _tools, opts) => {
      const who = opts.sessionId === 'run1' ? 'main' : 'sub'
      if (who === 'sub') await gate
      total += 1
      const i = (at[who] = (at[who] ?? -1) + 1)
      const step = scripts[who]![i]!
      const out = typeof step === 'function' ? step({} as never) : step
      if (out instanceof Error) throw out
      return structuredClone(out)
    }
    startRun(spec({ atrFlow: 2 }))
    await settled()
    expect(final()).toMatchObject({ status: 'done', calls: total })
    expect(stateSaves.some((s) => s.subs?.length === 1 && s.subs[0]!.index === 1 && s.subs[0]!.parallel)).toBe(true)
    expect(state!.subs).toBeUndefined()
    const two = events.filter((e) => (e.detail?.activities?.length ?? 0) === 2)
    expect(two.length).toBeGreaterThan(0)
    expect(two.every((e) => e.detail!.activities!.some((a) => a.sub === 1) && e.detail!.activities![0]!.sub === undefined)).toBe(true)
    expect(final().detail?.activities).toBeUndefined()
    const sent = JSON.stringify(events)
    for (const text of [CORPUS_TEXT, 'INSTRUCAO-SECRETA', 'parecer pronto']) expect(sent).not.toContain(text)
  })
})
