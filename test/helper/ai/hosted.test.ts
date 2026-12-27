import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { paths } from '../../../src/helper/paths'
import { inParts, PART_CHARS, StepQueue, type Caller } from '../../../src/helper/ai/hosted/steps'
import { callStepTool } from '../../../src/helper/ai/hosted/step-tools'
import { MAX_CONVERSATIONS, MAX_FAILURES, SHARED_CONVERSATIONS, Workers, starting } from '../../../src/helper/ai/hosted/workers'
import { antigravityModels, cleanEnv, endedWith, launch, nearestEffort } from '../../../src/helper/ai/hosted/apps'
import { closeSteps, connectedStep, openSteps, withSteps } from '../../../src/helper/ai/hosted'
import { AuthError, LimitError, ProviderError } from '../../../src/helper/ai/providers/errors'
import { agentDeps, type AgentHooks } from '../../../src/helper/ai/agent'
import { classifyRun } from '../../../src/helper/ai/ac'
import { complete } from '../../../src/helper/ai/providers/complete'
import { completeText } from '../../../src/helper/ai/complete-text'
import { acRunFiles, acRunSpec, type AcSpec } from '../../../src/renderer/labiia/ai/ac-run'
import type { RunSpec } from '../../../src/helper/ai/run'
import type { ModelConfig, ToolSpec } from '../../../src/helper/ai/providers/types'

// An AI app does the steps of an analysis: what must be independent stays in
// different conversations, nothing is lost when an app stops in the middle,
// and only the conversations of the analysis reach its material.

const APP: ModelConfig = { service: 'connected-app', model: 'connected-app', effort: 'high' }
const CLAUDE: ModelConfig = { service: 'claude-code', model: 'sonnet', effort: 'medium' }
const FORM: ToolSpec = { name: 'entregar', description: '', parameters: { type: 'object', properties: { x: { type: 'string' } } } } as unknown as ToolSpec
const who = (conversation?: string, role?: string): Caller => ({ session: 's1', client: 'Claude Desktop', ...(conversation ? { conversation } : {}), ...(role ? { role } : {}) })

function ask(q: StepQueue, o: { role?: string; text?: string; session?: string; tools?: ToolSpec[]; cfg?: ModelConfig; system?: string; signal?: AbortSignal; turns?: any[] } = {}) {
  return q.ask(o.cfg ?? APP, o.system ?? 'Método.', o.turns ?? [{ role: 'user', content: o.text ?? 'Classifique.' }], o.tools ?? [], {
    sessionId: o.session ?? 'a-t1',
    ...(o.role ? { role: o.role } : {}),
    ...(o.signal ? { signal: o.signal } : {})
  })
}
const refOf = (text: string): string => /\[(E\d+)/.exec(text)![1]!

describe('the steps', () => {
  let q: StepQueue
  beforeEach(() => {
    q = new StepQueue()
    q.open('r1', ['connected-app'])
  })

  it('an answer goes to the request it answers, and says who gave it', async () => {
    const reply = ask(q)
    const step = await q.next(who(), 0)
    expect(step.text).toContain('Método.')
    expect(step.text).toContain('Classifique.')
    expect(q.submit(who(), refOf(step.text), '[{"unidade":"U1"}]')).toBeNull()
    const r = await reply
    expect(r.turn.content).toBe('[{"unidade":"U1"}]')
    expect(r.by).toEqual({ client: 'Claude Desktop', conversation: 's1/' })
    // Sent twice because the app did not see the first reply: still accepted.
    expect(q.submit(who(), refOf(step.text), 'x')).toBeNull()
  })

  it('a form is answered with its fields, sent as an object or as text', async () => {
    for (const given of [{ x: 'a' }, '{"x":"a"}', '```json\n{"x":"a"}\n```']) {
      const reply = ask(q, { tools: [FORM] })
      const step = await q.next(who(), 0)
      q.submit(who(), refOf(step.text), given)
      expect((await reply).turn.toolCalls[0]).toMatchObject({ name: 'entregar', arguments: { x: 'a' } })
    }
  })

  it('a conversation gets only the steps of its part', async () => {
    void ask(q, { role: 'rodada-1', text: 'um' }).catch(() => {})
    void ask(q, { role: 'rodada-2', text: 'dois' }).catch(() => {})
    void ask(q, { role: 'avaliador:F0.portao', text: 'avalie' }).catch(() => {})
    expect((await q.next(who('a', 'rodada-2'), 0)).text).toContain('dois')
    expect((await q.next(who('b', 'rodada-3'), 0)).status).toBe('wait')
    expect((await q.next(who('c', 'avaliador'), 0)).text).toContain('avalie')
  })

  it('the name an app gives its conversation binds it to that part', async () => {
    void ask(q, { role: 'rodada-1', text: 'um' }).catch(() => {})
    void ask(q, { role: 'rodada-2', text: 'dois' }).catch(() => {})
    const second = await callStepTool(q, who(), 'next_step', { conversation: 'Rodada-2' }, { waitMs: 0 })
    expect(second.text).toContain('dois')
    const other = await callStepTool(q, who(), 'next_step', { conversation: 'Rodada-3' }, { waitMs: 0 })
    expect(other.status).toBe('wait')
  })

  it('a long step comes in parts and is only answered after all were read', async () => {
    const text = Array.from({ length: 3000 }, (_, i) => `linha ${i} com algum texto do corpus`).join('\n')
    const reply = ask(q, { text })
    const first = await q.next(who(), 0)
    const ref = refOf(first.text)
    expect(first.text.length).toBeLessThan(PART_CHARS + 300)
    expect(q.submit(who(), ref, 'ok')?.isError).toBe(true)
    let whole = first.text
    const total = Number(/part 1 of (\d+)/.exec(first.text)![1])
    for (let n = 2; n <= total; n++) whole += q.read(who(), ref, n).text
    expect(whole).toContain('linha 0 com')
    expect(whole).toContain('linha 2999 com')
    expect(q.submit(who(), ref, 'ok')).toBeNull()
    expect((await reply).turn.content).toBe('ok')
  })

  it('parts put together are the text, with no character cut in half', () => {
    const text = '😀'.repeat(PART_CHARS)
    const parts = inParts(text)
    expect(parts.join('')).toBe(text)
    expect(parts.every((p) => !/[\uD800-\uDBFF]$/.test(p))).toBe(true)
  })

  it('a correction goes back to who answered, without repeating the material', async () => {
    const first = ask(q, { text: 'MATERIAL LONGO', session: 'p-t1' })
    const step = await q.next(who('a'), 0)
    q.submit(who('a'), refOf(step.text), 'errada')
    await first
    void ask(q, { session: 'p-t2', turns: [{ role: 'user', content: 'MATERIAL LONGO' }, { role: 'assistant', content: 'errada', toolCalls: [] }, { role: 'user', content: 'Corrija o campo x.' }] }).catch(() => {})
    expect((await q.next(who('b'), 0)).status).toBe('wait')
    const again = await q.next(who('a'), 0)
    expect(again.text).toContain('Corrija o campo x.')
    expect(again.text).not.toContain('MATERIAL LONGO')
  })

  it('a correction taken by another conversation carries everything it needs', async () => {
    const first = ask(q, { text: 'MATERIAL LONGO', session: 'p-t1' })
    const step = await q.next(who('a'), 0)
    q.submit(who('a'), refOf(step.text), 'errada')
    await first
    q.release(who('a'))
    void ask(q, { session: 'p-t2', turns: [{ role: 'user', content: 'MATERIAL LONGO' }, { role: 'assistant', content: 'errada', toolCalls: [] }, { role: 'user', content: 'Corrija o campo x.' }] }).catch(() => {})
    const other = await q.next(who('b'), 0)
    for (const part of ['Método.', 'MATERIAL LONGO', 'errada', 'Corrija o campo x.']) expect(other.text).toContain(part)
  })

  it('a step taken by a conversation that ended is given to another', async () => {
    void ask(q, { text: 'um' }).catch(() => {})
    await q.next(who('a'), 0)
    expect((await q.next(who('b'), 0)).status).toBe('wait')
    q.release(who('a'))
    expect((await q.next(who('b'), 0)).text).toContain('um')
  })

  it('one conversation cannot answer the step of another', async () => {
    void ask(q).catch(() => {})
    const ref = refOf((await q.next(who('a'), 0)).text)
    expect(q.submit(who('b'), ref, 'x')?.isError).toBe(true)
    expect(q.read(who('b'), ref, 1).isError).toBe(true)
  })

  it('pausing withdraws the step and tells who waits', async () => {
    const stop = new AbortController()
    const reply = ask(q, { signal: stop.signal })
    const step = await q.next(who(), 0)
    stop.abort()
    await expect(reply).rejects.toMatchObject({ name: 'AbortError' })
    q.close('r1', 'paused')
    expect((await q.next(who(), 1000)).status).toBe('paused')
    expect(q.submit(who(), refOf(step.text), 'x')?.status).toBe('paused')
  })

  it('a request that needs a choice of tools is refused instead of waiting forever', async () => {
    await expect(ask(q, { tools: [FORM, FORM] })).rejects.toBeInstanceOf(ProviderError)
  })
})

describe('an app the researcher works in', () => {
  afterEach(() => closeSteps('r1', 'cancelled'))
  const next = () => connectedStep({ session: 'x', client: 'Claude', name: 'next_step', input: {} })

  it('gets nothing while no analysis waits for it', async () => {
    expect((await next()).status).toBe('none')
    // One done by another service: its material is not for this app.
    openSteps('r1', ['claude-code'])
    expect((await next()).status).toBe('none')
  })

  it('never gets a step meant for a conversation the program started', async () => {
    const start = vi.spyOn(starting, 'appPath').mockRejectedValue(new AuthError('claude-code: app_not_found', 'app_not_found'))
    const q = openSteps('r1', ['connected-app', 'claude-code'])
    const theirs = q.ask(CLAUDE, 's', [{ role: 'user', content: 'do programa' }], [], { sessionId: 'b-t1', role: 'avaliador:x' }).catch((e) => e)
    void q.ask(APP, 's', [{ role: 'user', content: 'do aplicativo' }], [], { sessionId: 'a-t1' }).catch(() => {})
    const got = await next()
    expect(got.text).toContain('do aplicativo')
    await theirs
    start.mockRestore()
  })

  it('a tool that is not a step is refused', () => {
    expect(() => connectedStep({ name: 'list_documents' })).toThrow('unknown-tool')
  })

  it('no service of apps answers a single question outside an analysis', async () => {
    await expect(completeText({ model: APP, system: 's', prompt: 'p' })).rejects.toThrow('unknown-service')
  })
})

// ── The conversations the program starts ──────────────────────────────

/** Speaks to the door as the connector does. */
function through(port: number, message: unknown): Promise<{ content: string; isError: boolean }> {
  return new Promise((resolve, reject) => {
    const s = connect(port, '127.0.0.1', () => s.write(JSON.stringify(message) + '\n'))
    let text = ''
    s.on('data', (d) => (text += d))
    s.on('end', () => resolve(JSON.parse(text)))
    s.on('error', reject)
  })
}

class FakeApp extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  exitCode: number | null = null
  pid = undefined
  kill = (): boolean => (this.end(1), true)
  end(code: number, out = ''): void {
    if (this.exitCode !== null) return
    this.exitCode = code
    this.stdout.write(out)
    setImmediate(() => this.emit('close', code))
  }
}

describe('the conversations the program starts', () => {
  let q: StepQueue
  let workers: Workers
  let started: { app: FakeApp; args: string[]; call: (name: string, input?: object) => Promise<{ content: string; isError: boolean }>; token: string; port: number }[]
  /** What each started app does. */
  let behaviour: (n: number) => Promise<void>

  /** Does every step it is given, as an app does. */
  const work = async (n: number, answer = (text: string) => `resposta a ${/\n(\S+)$/m.exec(text)?.[1] ?? ''}`): Promise<void> => {
    const { app, call } = started[n]!
    let r = await call('next_step')
    while (/\[E\d+/.test(r.content)) r = await call('submit_step', { step: refOf(r.content), answer: answer(r.content) })
    app.end(0, '{"is_error":false,"result":"OK"}')
  }

  beforeEach(() => {
    paths.dataDir = mkdtempSync(join(tmpdir(), 'conversas-'))
    q = new StepQueue()
    workers = new Workers(q)
    started = []
    behaviour = work
    vi.spyOn(starting, 'appPath').mockResolvedValue('claude.exe')
    vi.spyOn(starting, 'effortsOf').mockResolvedValue([])
    vi.spyOn(starting, 'spawn').mockImplementation((_path, args) => {
      const { env } = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1]!, 'utf8')).mcpServers.labiia
      const port = Number(env.LABIIA_STEPS_PORT)
      const token = env.LABIIA_STEPS_TOKEN as string
      const app = new FakeApp()
      const n = started.push({ app, args, port, token, call: (name, input = {}) => through(port, { token, name, input }) }) - 1
      void behaviour(n)
      return app as never
    })
    q.open('r1', ['claude-code'])
  })
  afterEach(() => {
    q.close('r1', 'cancelled')
    workers.stopAll()
    vi.restoreAllMocks()
  })
  const claude = (role: string, session = `${role}-t1`) => ask(q, { cfg: CLAUDE, role, session, text: role })

  it('the three rounds are done in three conversations', async () => {
    const replies = await Promise.all(['rodada-1', 'rodada-2', 'rodada-3'].map((r) => claude(r)))
    expect(started).toHaveLength(3)
    expect(new Set(replies.map((r) => r.by!.conversation)).size).toBe(3)
    expect(replies[0]!.by!.client).toBe('Claude Code')
  })

  it('a conversation goes on through the steps of its part', async () => {
    const first = await claude('principal', 'p1-t1')
    const second = await claude('principal', 'p2-t1')
    expect(started).toHaveLength(1)
    expect(second.by!.conversation).toBe(first.by!.conversation)
  })

  it(`never more than ${MAX_CONVERSATIONS} at once, and the rest still gets done`, async () => {
    let most = 0
    const count = (): void => void (most = Math.max(most, workers.running))
    const roles = Array.from({ length: 8 }, (_, i) => `avaliador:p${i}`)
    const replies = await Promise.all(roles.map((r) => claude(r).then((x) => (count(), x))))
    count()
    expect(most).toBeLessThanOrEqual(MAX_CONVERSATIONS)
    expect(new Set(replies.map((r) => r.by!.conversation)).size).toBe(8)
  })

  it('two analyses at once keep their steps apart and share the room for conversations', async () => {
    const other = new StepQueue()
    const theirs = new Workers(other)
    behaviour = (n) => work(n, (text) => `resposta a ${/(?:outra-)?avaliador:p\d/.exec(text)![0]}`)
    // The same steps, with the same names, in both.
    const roles = Array.from({ length: 5 }, (_, i) => `avaliador:p${i}`)
    let most = 0
    const count = (): void => void (most = Math.max(most, workers.running, theirs.running))
    other.open('r2', ['claude-code'])
    const mine = roles.map((r) => claude(r).then((x) => (count(), x)))
    const yours = roles.map((r) => ask(other, { cfg: CLAUDE, role: r, session: `${r}-t1`, text: `outra-${r}` }).then((x) => (count(), x)))
    expect((await Promise.all(mine)).map((x) => x.turn.content)).toEqual(roles.map((r) => `resposta a ${r}`))
    expect((await Promise.all(yours)).map((x) => x.turn.content)).toEqual(roles.map((r) => `resposta a outra-${r}`))
    expect(most).toBeLessThanOrEqual(SHARED_CONVERSATIONS)
    other.close('r2', 'finished')
  })

  it('one analysis that stops leaves the conversations and the folder of the other alone', async () => {
    behaviour = async () => {}
    const other = new StepQueue()
    const theirs = new Workers(other)
    other.open('r2', ['claude-code'])
    const kept = claude('principal')
    void ask(other, { cfg: CLAUDE, role: 'principal', session: 'x-t1', text: 'outra' }).catch(() => {})
    await vi.waitFor(() => expect(started).toHaveLength(2))
    other.close('r2', 'cancelled')
    theirs.stopAll(true)
    await vi.waitFor(() => expect(theirs.running).toBe(0))
    expect(workers.running).toBe(1)
    expect(readdirSync(join(paths.dataDir, 'ai', 'conversas'))).toHaveLength(1)
    void work(started.findIndex((s) => s.app.exitCode === null), () => 'pronto').catch(() => {})
    expect((await kept).turn.content).toBe('pronto')
  })

  it('a conversation that dies with a step gives it to a new one', async () => {
    behaviour = async (n) => {
      if (n > 0) return work(n)
      await started[0]!.call('next_step')
      started[0]!.app.end(1, 'boom')
    }
    expect((await claude('principal')).turn.content).toBeTruthy()
    expect(started).toHaveLength(2)
  })

  it('an app that never answers stops the analysis with a reason', async () => {
    behaviour = async (n) => started[n]!.app.end(1, 'boom')
    await expect(claude('principal')).rejects.toMatchObject({ code: 'app_failed' })
    expect(started).toHaveLength(MAX_FAILURES)
  })

  it('a plan at its limit or a lost sign-in is not tried again', async () => {
    behaviour = async (n) => started[n]!.app.end(1, '{"is_error":true,"result":"You have hit your usage limit"}')
    await expect(claude('principal')).rejects.toBeInstanceOf(LimitError)
    behaviour = async (n) => started[n]!.app.end(1, '{"is_error":true,"result":"Not logged in · Please run /login"}')
    await expect(claude('rival')).rejects.toMatchObject({ name: 'AuthError', code: 'app_sign_in' })
    expect(started).toHaveLength(2)
  })

  it('without the key of a conversation the door opens nothing', async () => {
    behaviour = async () => {}
    void claude('principal').catch(() => {})
    await vi.waitFor(() => expect(started).toHaveLength(1))
    const { port, token } = started[0]!
    expect(await through(port, { token: 'f'.repeat(token.length), name: 'next_step', input: {} })).toEqual({ content: 'Refused.', isError: true })
    expect(await through(port, { name: 'next_step' })).toEqual({ content: 'Refused.', isError: true })
  })

  it('the folder with the key of a conversation is removed when it ends', async () => {
    await claude('principal')
    q.close('r1', 'finished')
    await vi.waitFor(() => expect(workers.running).toBe(0))
    const folder = join(paths.dataDir, 'ai', 'conversas')
    expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([])
  })
})

describe('starting the apps', () => {
  const connector = { node: 'node.exe', script: 'agent-steps.cjs', port: 1, token: 'segredo' }
  const dir = (): string => mkdtempSync(join(tmpdir(), 'app-'))

  it('Claude Code gets no tool of its own and no setting of the person', () => {
    const l = launch('claude-code', CLAUDE, dir(), 'pedido', connector)
    expect(l.args[l.args.indexOf('--tools') + 1]).toBe('')
    expect(l.args).toContain('--strict-mcp-config')
    expect(l.args[l.args.indexOf('--setting-sources') + 1]).toBe('')
    expect(l.args).toContain('--no-session-persistence')
    expect(l.args.join(' ')).not.toContain('segredo')
    expect(l.stdin).toBe('pedido')
  })

  it('Antigravity may use only the steps, and gets the nearest effort its model has', () => {
    const l = launch('antigravity', { service: 'antigravity', model: 'gemini-4-hydrogen', effort: 'xhigh' }, dir(), 'pedido', connector, ['low', 'medium', 'high'])
    expect(l.args[l.args.indexOf('--model') + 1]).toBe('gemini-4-hydrogen-high')
    expect(JSON.parse(l.args[l.args.indexOf('--settings') + 1]!)).toEqual({ permissions: { allow: ['mcp(labiia/*)'] } })
    expect(l.args.join(' ')).not.toContain('segredo')
    expect(nearestEffort('low', ['medium', 'high'])).toBe('medium')
  })

  it('a key in the environment is not used in place of the plan', () => {
    const env = cleanEnv({ PATH: 'p', ANTHROPIC_API_KEY: 'k', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'x', CLAUDE_CONFIG_DIR: 'd', GEMINI_API_KEY: 'g' })
    expect(env).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'd' })
  })

  it('a model listed once per effort appears once', () => {
    const { models, efforts } = antigravityModels('gemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-low\tGemini Neon (Low)\nclaude-x\tClaude X\nFetching models...\n')
    expect(models).toEqual([{ id: 'gemini-4-neon', label: 'Gemini Neon' }, { id: 'claude-x', label: 'Claude X' }])
    expect(efforts['gemini-4-neon']).toEqual(['high', 'low'])
  })

  it('a failure never repeats what the app wrote', () => {
    const e = endedWith('claude-code', 1, 'trecho confidencial da entrevista')!
    expect(e.message).toBe('claude-code: app_failed')
    expect(endedWith('claude-code', 0, '{"is_error":false,"result":"OK"}')).toBeNull()
  })
})

// ── A whole content analysis ──────────────────────────────────────────

describe('a content analysis done by an app', () => {
  const files = new Map<string, string>()
  const hooks: AgentHooks = { save: async () => {}, shouldStop: () => null, progress: () => {} }
  let was: typeof agentDeps.complete

  beforeEach(() => {
    was = agentDeps.complete
    agentDeps.complete = complete
    files.clear()
    vi.mocked(callRust).mockImplementation(async (method: string, p: any) => {
      if (method === 'ai.workspace.readAll' || method === 'ai.workspace.read') {
        const text = files.get(p.path)
        if (text === undefined) throw new Error('not-found')
        return { text, totalChars: text.length, nextOffset: null } as never
      }
      if (method === 'ai.workspace.write') files.set(p.path, p.text)
      if (method === 'ai.workspace.list') return [...files].map(([path, t]) => ({ path, size: t.length })) as never
      return {} as never
    })
  })
  afterEach(() => {
    agentDeps.complete = was
    closeSteps('ac1', 'cancelled')
  })

  function prepare(mode: 'project' | 'ai'): RunSpec {
    const cats = mode === 'project' ? [{ ref: 'K1', name: 'Saúde', definition: 'd', examplesPos: [], examplesNeg: [] }] : []
    const units = Array.from({ length: 25 }, (_, i) => ({ unitId: `U${i + 1}`, sourceGuid: 'g1', start: i * 100, end: i * 100 + 50, text: `parágrafo ${i + 1}` }))
    const spec = { question: 'q', mode, source: 'documents', documents: ['g1'], codes: [], includeSubcodes: false, categoryCodes: [], multilabel: false, main: APP, anonymize: false } as AcSpec
    for (const f of acRunFiles(spec, units, cats, { g1: 'A.docx' }).files) files.set(f.path, f.text)
    return acRunSpec(spec, 'ac1', cats) as unknown as RunSpec
  }

  const answerTo = (text: string): string => {
    const ids = [...text.matchAll(/^Texto (U\d+):$/gm)].map((m) => m[1]!)
    if (!ids.length) return JSON.stringify([1, 2].map((n) => ({ name: `Categoria ${n}`, definition: 'd', examplesPos: [], examplesNeg: [] })))
    return JSON.stringify(ids.map((unidade) => ({ unidade, categorias: ['K1'], raciocinio: 'r' })))
  }
  async function conversation(input: object, session = 'x'): Promise<string> {
    const call = (name: string, more: object = {}) => Promise.resolve(connectedStep({ session, client: 'Claude Desktop', name, input: { ...input, ...more } }))
    let r = await call('next_step')
    while (r.status === 'step') r = await call('submit_step', { step: refOf(r.text), answer: answerTo(r.text) })
    return r.status
  }

  it('with a conversation per round, the report says they were independent', async () => {
    const spec = prepare('project')
    const run = withSteps(openSteps('ac1', ['connected-app']), () => classifyRun(spec, hooks))
    const apps = ['rodada-1', 'rodada-2', 'rodada-3'].map((c) => conversation({ conversation: c }))
    expect((await run).status).toBe('done')
    closeSteps('ac1', 'finished')
    expect(await Promise.all(apps)).toEqual(['finished', 'finished', 'finished'])
    expect(files.get('relatorio.md')).toContain('Feita por aplicativo de IA conectado: Claude Desktop')
    expect(files.get('relatorio.md')).toContain('cada rodada foi feita em conversas próprias')
  })

  it('with a single conversation, the report says the rounds may not be independent', async () => {
    const spec = prepare('ai')
    const run = withSteps(openSteps('ac1', ['connected-app']), () => classifyRun(spec, hooks))
    const app = conversation({})
    expect((await run).status).toBe('done')
    closeSteps('ac1', 'finished')
    expect(await app).toBe('finished')
    const report = files.get('relatorio.md')!
    expect(report).toContain('não garantida')
    expect(report).not.toContain('rodadas independentes')
    expect(JSON.parse(files.get('livro-de-categorias.json')!)).toHaveLength(2)
  })
})
