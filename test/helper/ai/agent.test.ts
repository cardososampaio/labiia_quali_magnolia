import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import {
  agentDeps,
  runAgent,
  ALREADY_READ,
  FIXED_ANSWER,
  NOTES_FILE,
  SUBAGENT_HIDDEN,
  type AgentHooks,
  type AgentSpec,
  type AgentState,
  type SubagentSnapshot
} from '../../../src/helper/ai/agent'
import { anonymizeTool, atrTools, fileTools, subagentTool, type ToolDescriptions } from '../../../src/helper/ai/tools'
import type { ProgressNote } from '../../../src/helper/ai/progress-detail'
import { callTools, fakeProvider, say, type FakeStep } from '../../../src/helper/ai/fake-provider'
import { ContextError, LimitError } from '../../../src/helper/ai/providers/errors'
import type { ModelConfig, Turn } from '../../../src/helper/ai/providers/types'

const descriptions: ToolDescriptions = { auditar_analise: 'audita', anonimizar: 'anonimiza' }
const MAIN_MODEL: ModelConfig = { service: 'openai', model: 'principal', effort: 'high' }
const SECOND_MODEL: ModelConfig = { service: 'anthropic', model: 'secundario', effort: 'high' }

let files: Map<string, string>
let jsonl: Record<string, unknown>[]
let rustCalls: { method: string; params: any }[]

beforeEach(() => {
  files = new Map([
    ['corpus/d1.txt', 'fala um'],
    ['casos/a.md', 'caso a'],
    ['skill/SKILL.md', 'instruções da skill']
  ])
  jsonl = []
  rustCalls = []
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
    rustCalls.push({ method, params })
    switch (method) {
      case 'ai.workspace.list':
        return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.read': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text: text.slice(params.offset ?? 0), totalChars: text.length, nextOffset: null }
      }
      case 'ai.workspace.write':
        if (/^(skill|corpus)\//i.test(params.path)) throw new Error('read-only')
        files.set(params.path, params.text)
        return {}
      case 'ai.workspace.readAll':
        if (params.path === 'subagentes.jsonl') return { text: jsonl.map((l) => JSON.stringify(l) + '\n').join('') }
        throw new Error('not-found')
      case 'ai.subagents.append':
        jsonl.push(params.line)
        return {}
      default:
        throw new Error(`unknown-method: ${method}`)
    }
  })
})

function spec(over: Partial<AgentSpec> = {}): AgentSpec {
  return {
    runId: 'run1',
    role: 'main',
    model: MAIN_MODEL,
    system: 'instruções do analista',
    firstMessage: 'pedido inicial',
    tools: [...fileTools, ...atrTools(descriptions), anonymizeTool(descriptions), subagentTool],
    doneFiles: ['relatorio.md'],
    sessionId: 'sessao-1',
    ...over
  }
}

function makeHooks(over: Partial<AgentHooks> = {}): { hooks: AgentHooks; saves: AgentState[] } {
  const saves: AgentState[] = []
  const hooks: AgentHooks = {
    save: async (state) => {
      saves.push(structuredClone(state))
    },
    shouldStop: () => null,
    progress: () => {},
    ...over
  }
  return { hooks, saves }
}

function script(steps: FakeStep[]) {
  const fake = fakeProvider(steps)
  agentDeps.complete = fake.complete
  return fake
}

const write = (caminho: string, texto = 'conteúdo'): [string, Record<string, unknown>] => ['gravar_arquivo', { caminho, texto }]
const lastTurn = (turns: Turn[]): Turn => turns[turns.length - 1]!

describe('agent loop', () => {
  it('main agent writes files through tools and finishes when the done files exist', async () => {
    const fake = script([callTools([write('relatorio.md', 'texto do relatório')]), say('pronto')])
    const { hooks } = makeHooks()
    const out = await runAgent(spec(), hooks)
    expect(out.status).toBe('done')
    expect(out.text).toBe('pronto')
    expect(out.filesWritten).toEqual(['relatorio.md'])
    expect(files.get('relatorio.md')).toBe('texto do relatório')
    expect(fake.requests[0]!.turns).toEqual([{ role: 'user', content: 'pedido inicial' }])
    expect(fake.requests[0]!.system).toBe('instruções do analista')
    const sent = lastTurn(fake.requests[1]!.turns)
    expect(sent).toMatchObject({ role: 'tool', results: [{ content: JSON.stringify({ gravado: 'relatorio.md' }) }] })
  })

  it('tool error goes back to the model and the run continues', async () => {
    const fake = script([
      callTools([['ler_arquivo', { caminho: 'nao-existe.md' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const result = lastTurn(fake.requests[1]!.turns)
    expect(result).toMatchObject({ role: 'tool', results: [{ content: 'erro: not-found', isError: true }] })
  })

  it('question without tool call gets the fixed answer', async () => {
    const fake = script([say('Qual rota devo seguir?'), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(FIXED_ANSWER).toBe('siga com a melhor escolha documentada; o pesquisador não está disponível durante a execução')
    expect(lastTurn(fake.requests[1]!.turns)).toEqual({ role: 'user', content: FIXED_ANSWER })
  })

  it('three idle replies end with error status', async () => {
    const fake = script([say('um'), say('dois'), say('três'), say('nunca pedido')])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.error).toContain('relatorio.md')
    expect(fake.requests).toHaveLength(3)
  })

  it('state is saved after every model reply and tool round', async () => {
    const fake = script([callTools([write('a.md')]), callTools([write('relatorio.md')]), say('fim')])
    const order: string[] = []
    const { hooks, saves } = makeHooks({
      save: async (state) => {
        order.push('save')
        saves.push(structuredClone(state))
      }
    })
    const complete = fake.complete
    agentDeps.complete = async (...args) => {
      order.push('model')
      return complete(...args)
    }
    await runAgent(spec(), hooks)
    expect(order).toEqual(['model', 'save', 'save', 'model', 'save', 'save', 'model', 'save'])
    expect(saves.map((s) => lastTurn(s.turns).role)).toEqual(['assistant', 'tool', 'assistant', 'tool', 'assistant'])
    expect(saves[4]!.calls).toBe(3)
    expect(saves[4]!.filesWritten).toEqual(['a.md', 'relatorio.md'])
  })

  it('pause is honoured before the next model call', async () => {
    let stop: 'pause' | null = null
    const fake = script([callTools([write('a.md')]), callTools([write('relatorio.md')]), say('fim')])
    const { hooks, saves } = makeHooks({
      shouldStop: () => stop,
      progress: () => {
        stop = 'pause'
      }
    })
    const paused = await runAgent(spec(), hooks)
    expect(paused.status).toBe('paused')
    expect(fake.requests).toHaveLength(1)
    // The tool round of the last reply is done and saved before stopping.
    const saved = saves[saves.length - 1]!
    expect(lastTurn(saved.turns).role).toBe('tool')
    expect(files.has('a.md')).toBe(true)

    stop = null
    const resumed = await runAgent(spec(), makeHooks({ shouldStop: () => null }).hooks, saved)
    expect(resumed.status).toBe('done')
    expect(fake.requests[1]!.turns).toEqual(saved.turns)
  })

  it('refusal ends with its own error', async () => {
    script([{ turn: { role: 'assistant', content: 'não posso', toolCalls: [] }, stop: 'refusal' }])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.error).toBe('refusal')
  })

  it('a length stop asks the model to continue where it stopped', async () => {
    const fake = script([say('metade', { stop: 'length' }), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(lastTurn(fake.requests[1]!.turns)).toEqual({ role: 'user', content: 'continue de onde parou' })
  })

  it('a usage limit ends the run at once with the provider error and is not retried', async () => {
    const limit = new LimitError('chatgpt: HTTP 429 usage_limit_reached')
    const fake = script([limit, say('nunca pedido')])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.cause).toBe(limit)
    expect(fake.requests).toHaveLength(1)
  })
})

describe('long conversations', () => {
  it('conversation over 60% of the context writes continuity notes and starts a new segment', async () => {
    const fake = script([
      callTools([write('a.md')], { usage: { inputTokens: 300, outputTokens: 10 } }),
      callTools([write('b.md')], { usage: { inputTokens: 700, outputTokens: 10 } }),
      callTools([write(NOTES_FILE, 'feito: a.md, b.md; falta: relatorio.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const { hooks, saves } = makeHooks()
    const out = await runAgent(spec({ model: { ...MAIN_MODEL, contextTokens: 1000 } }), hooks)
    expect(out.status).toBe('done')
    expect(lastTurn(fake.requests[1]!.turns).role).toBe('tool')
    const asked = fake.requests[2]!.turns
    expect(lastTurn(asked)).toMatchObject({ role: 'user' })
    expect((lastTurn(asked) as { content: string }).content).toContain(NOTES_FILE)
    // Earlier turns are never edited: each request starts with the one before.
    expect(asked.slice(0, fake.requests[1]!.turns.length)).toEqual(fake.requests[1]!.turns)
    const fresh = fake.requests[3]!
    expect(fresh.system).toBe('instruções do analista')
    expect(fresh.turns).toHaveLength(1)
    const opening = (fresh.turns[0] as { content: string }).content
    expect(opening.startsWith('pedido inicial')).toBe(true)
    expect(opening).toContain(`retome a partir de \`${NOTES_FILE}\` e dos arquivos da pasta`)
    expect(saves[saves.length - 1]!.segment).toBe(2)
  })

  it('without usage from the service the size is estimated from characters', async () => {
    // 6000 characters written are about 1700 tokens: past 60% of 2000.
    const fake = script([
      callTools([write('a.md', 'x'.repeat(6000))]),
      callTools([write('b.md')]),
      callTools([write(NOTES_FILE)]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec({ tools: fileTools, model: { ...MAIN_MODEL, contextTokens: 2000 } }), makeHooks().hooks)
    expect(out.status).toBe('done')
    const asksForNotes = fake.requests.map((r) => {
      const last = lastTurn(r.turns)
      return last.role === 'user' && last.content.includes('Antes de seguir')
    })
    expect(asksForNotes).toEqual([false, false, true, false, false])
    expect(fake.requests[3]!.turns).toHaveLength(1)
  })

  it('context error forces one new segment and a second one is an error', async () => {
    const fake = script([
      callTools([write('a.md')]),
      new ContextError('openai: HTTP 400 context_length_exceeded'),
      new ContextError('openai: HTTP 400 context_length_exceeded')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(fake.requests).toHaveLength(3)
    expect(fake.requests[2]!.turns).toHaveLength(1)
    expect((fake.requests[2]!.turns[0] as { content: string }).content).toContain(NOTES_FILE)
    expect(out.status).toBe('error')
    expect(out.error).toBe('context-overflow')
    expect((fake.requests[2]!.turns[0] as { content: string }).content).toContain(`\`${NOTES_FILE}\`, se existir,`)
  })

  it('a model that never calls tools does not escape the idle count through new segments', async () => {
    const fake = script([
      say('um', { usage: { inputTokens: 700, outputTokens: 1 } }),
      say('dois', { usage: { inputTokens: 700, outputTokens: 1 } }),
      say('três'),
      say('quatro'),
      say('nunca pedido')
    ])
    const out = await runAgent(spec({ model: { ...MAIN_MODEL, contextTokens: 1000 } }), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.error).toContain('missing-done-files')
    expect(fake.requests).toHaveLength(4)
    expect(fake.requests[3]!.turns).toHaveLength(1)
  })

  it('segments that write nothing but notes end the run after three', async () => {
    const over = { usage: { inputTokens: 700, outputTokens: 1 } }
    const segment = (): FakeStep[] => [
      callTools([['listar_arquivos', {}]], over),
      callTools([['listar_arquivos', {}]], over),
      callTools([write(NOTES_FILE)])
    ]
    const fake = script([...segment(), ...segment(), ...segment(), say('nunca pedido')])
    const out = await runAgent(spec({ model: { ...MAIN_MODEL, contextTokens: 1000 } }), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.error).toBe('segments-without-files')
    expect(fake.requests).toHaveLength(9)
  })

  it('replies cut by the output limit without tools are capped', async () => {
    const cut = (): ReturnType<typeof say> => say('pedaço', { stop: 'length' })
    const fake = script([cut(), cut(), cut(), cut(), cut(), cut()])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('error')
    expect(out.error).toBe('output-limit-loop')
    expect(fake.requests).toHaveLength(5)
  })
})

describe('resuming', () => {
  it('resume skips the tool calls of the last reply that already have a result', async () => {
    const saved: AgentState = {
      turns: [
        { role: 'user', content: 'pedido inicial' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'c1', name: 'gravar_arquivo', arguments: { caminho: 'a.md', texto: 'a' } },
            { id: 'c2', name: 'gravar_arquivo', arguments: { caminho: 'relatorio.md', texto: 'r' } }
          ]
        }
      ],
      segment: 1,
      idle: 0,
      calls: 1,
      filesWritten: ['a.md'],
      pendingResults: [{ toolCallId: 'c1', content: JSON.stringify({ gravado: 'a.md' }) }]
    }
    const fake = script([say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks, saved)
    expect(out.status).toBe('done')
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write').map((c) => c.params.path)).toEqual(['relatorio.md'])
    const tool = lastTurn(fake.requests[0]!.turns) as Extract<Turn, { role: 'tool' }>
    expect(tool.results.map((r) => r.toolCallId)).toEqual(['c1', 'c2'])
  })

  it('a resumed refusal is not judged as an idle reply', async () => {
    script([{ turn: { role: 'assistant', content: 'não posso', toolCalls: [] }, stop: 'refusal' }])
    const { hooks, saves } = makeHooks()
    await runAgent(spec(), hooks)
    const fake = script([])
    const out = await runAgent(spec(), makeHooks().hooks, saves[saves.length - 1]!)
    expect(out.error).toBe('refusal')
    expect(fake.requests).toHaveLength(0)
  })
})

describe('call log', () => {
  const withLog = (failing = false): Record<string, unknown>[] => {
    const lines: Record<string, unknown>[] = []
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method !== 'ai.calls.append') return base(method, params)
      if (failing) throw new Error('io-error')
      lines.push(params.line)
      return {}
    })
    return lines
  }

  it('each model call of the main analyst and of a subagent gets one line of numbers and tool names', async () => {
    const lines = withLog()
    script([
      callTools([['abrir_subagente', { instrucoes: 'Avaliação do portão\nSegredo do corpus', arquivos: ['casos/a.md'], funcao: 'portao', fase: 'F2' }]], {
        usage: { inputTokens: 1200, outputTokens: 30 }
      }),
      callTools([['ler_arquivo', { caminho: 'casos/a.md' }]]),
      say('avaliado'),
      callTools([write('relatorio.md', 'fala um, texto do corpus'), ['ferramenta inventada com texto', {}]]),
      say('fim')
    ])
    const out = await runAgent(spec({ callLog: { conversa: 'principal' } }), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(lines.map((l) => l.conversa)).toEqual(['principal', 'avaliador-1', 'avaliador-1', 'principal', 'principal'])
    expect(lines[0]).toMatchObject({
      segmento: 1,
      esforco: 'high',
      tokens_enviados: 1200,
      tokens_recebidos: 30,
      ferramentas: ['abrir_subagente'],
      parada: 'tool'
    })
    expect(typeof lines[0]!.duracao_ms).toBe('number')
    expect(Number.isNaN(Date.parse(String(lines[0]!.inicio)))).toBe(false)
    // Without usage from the service, the token fields are left out.
    expect(lines[1]).not.toHaveProperty('tokens_enviados')
    expect(lines[3]!.ferramentas).toEqual(['gravar_arquivo', 'outra'])
    // Never text, instructions or paths.
    const all = JSON.stringify(lines)
    for (const leak of ['Segredo', 'casos/a.md', 'relatorio.md', 'fala um', 'inventada']) expect(all).not.toContain(leak)
  })

  it('a log that cannot be written is reported once and the analysis goes on', async () => {
    withLog(true)
    script([callTools([write('a.md')]), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec({ callLog: { conversa: 'principal' } }), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(out.warnings).toEqual(['call-log-not-written'])
  })

  it('a conversation without a log name writes no line', async () => {
    const lines = withLog()
    script([callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(lines).toEqual([])
  })
})

describe('appending to and editing a file', () => {
  const toolResults = (turns: Turn[]) => (lastTurn(turns) as Extract<Turn, { role: 'tool' }>).results

  it('appending adds to the end without rewriting, and creates a missing file', async () => {
    files.set('evidencias.jsonl', '{"id":1}\n')
    const fake = script([
      callTools([
        ['acrescentar_arquivo', { caminho: 'evidencias.jsonl', texto: '{"id":2}\n' }],
        ['acrescentar_arquivo', { caminho: 'codigos/d1.md', texto: '# d1\n' }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(files.get('evidencias.jsonl')).toBe('{"id":1}\n{"id":2}\n')
    expect(files.get('codigos/d1.md')).toBe('# d1\n')
    expect(toolResults(fake.requests[1]!.turns).map((r) => JSON.parse(r.content))).toEqual([
      { acrescentado: 'evidencias.jsonl', criado: false },
      { acrescentado: 'codigos/d1.md', criado: true }
    ])
    expect(out.filesWritten).toEqual(['evidencias.jsonl', 'codigos/d1.md', 'relatorio.md'])
  })

  it('appending reads a long file whole before adding, so nothing of it is lost', async () => {
    const long = 'a'.repeat(70000)
    files.set('longo.md', long)
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.workspace.read' && params.path === 'longo.md') {
        const offset = params.offset ?? 0
        const end = Math.min(long.length, offset + 60000)
        return { text: long.slice(offset, end), totalChars: long.length, nextOffset: end < long.length ? end : null }
      }
      return base(method, params)
    })
    script([callTools([['acrescentar_arquivo', { caminho: 'longo.md', texto: 'b' }]]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(files.get('longo.md')).toBe(long + 'b')
  })

  it('an edit changes only the fragments it names, each found exactly once', async () => {
    files.set('evidencias.jsonl', '{"id":1,"t":"fala errada"}\n{"id":2,"t":"outra"}\n')
    const fake = script([
      callTools([
        [
          'editar_arquivo',
          {
            caminho: 'evidencias.jsonl',
            trocas: [
              { trecho_atual: 'fala errada', novo_trecho: 'fala certa' },
              { trecho_atual: '"id":2', novo_trecho: '"id":3' }
            ]
          }
        ]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(files.get('evidencias.jsonl')).toBe('{"id":1,"t":"fala certa"}\n{"id":3,"t":"outra"}\n')
    expect(JSON.parse(toolResults(fake.requests[1]!.turns)[0]!.content)).toEqual({ editado: 'evidencias.jsonl', trocas: 2 })
  })

  it('an edit with a fragment missing or repeated writes nothing and says which swap failed', async () => {
    const before = 'linha a\nlinha b\nlinha a\n'
    files.set('notas.md', before)
    const fake = script([
      callTools([
        [
          'editar_arquivo',
          { caminho: 'notas.md', trocas: [{ trecho_atual: 'linha b', novo_trecho: 'B' }, { trecho_atual: 'linha a', novo_trecho: 'A' }] }
        ],
        ['editar_arquivo', { caminho: 'notas.md', trocas: [{ trecho_atual: 'linha z', novo_trecho: 'Z' }] }],
        ['editar_arquivo', { caminho: 'nao-existe.md', trocas: [{ trecho_atual: 'x', novo_trecho: 'y' }] }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(files.get('notas.md')).toBe(before)
    const results = toolResults(fake.requests[1]!.turns)
    expect(results[0]).toMatchObject({ isError: true, content: 'erro: troca 2: trecho_atual aparece 2 vezes; nada foi gravado' })
    expect(results[1]).toMatchObject({ isError: true, content: 'erro: troca 1: trecho_atual não encontrado; nada foi gravado. O trecho mais parecido do arquivo, na linha 1, é:\nlinha a'
    })
    expect(results[2]).toMatchObject({ isError: true, content: 'erro: not-found' })
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.write' && c.params.path === 'notas.md')).toEqual([])
  })

  it('appending and editing keep the write prohibitions and the hidden corpus', async () => {
    const fake = script([
      callTools([
        ['acrescentar_arquivo', { caminho: 'skill/SKILL.md', texto: 'x' }],
        ['editar_arquivo', { caminho: 'corpus/d1.txt', trocas: [{ trecho_atual: 'fala', novo_trecho: 'x' }] }],
        ['acrescentar_arquivo', { caminho: 'corpus/d1.txt', texto: 'x' }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec({ corpusHidden: true }), makeHooks().hooks)
    const results = toolResults(fake.requests[1]!.turns)
    expect(results[0]).toMatchObject({ isError: true, content: 'erro: read-only' })
    expect(results[1]!.content).toMatch(/corpus\/ não está disponível/)
    expect(results[2]!.content).toMatch(/corpus\/ não está disponível/)
    expect(files.get('skill/SKILL.md')).toBe('instruções da skill')
    expect(files.get('corpus/d1.txt')).toBe('fala um')
    // The hidden corpus was never even read.
    expect(rustCalls.some((c) => c.method === 'ai.workspace.read' && c.params.path === 'corpus/d1.txt')).toBe(false)
  })

  it('a subagent appends to and edits only files it may read, and may create new ones', async () => {
    files.set('saida/02-codificacao.md', 'do analista')
    const fake = script([
      callTools([['abrir_subagente', { instrucoes: 'Analista rival\nCodifique.', arquivos: ['casos/a.md'], funcao: 'rival', fase: 'F2' }]]),
      callTools([
        ['acrescentar_arquivo', { caminho: 'saida/02-codificacao.md', texto: 'x' }],
        ['editar_arquivo', { caminho: 'saida/02-codificacao.md', trocas: [{ trecho_atual: 'do', novo_trecho: 'x' }] }],
        ['acrescentar_arquivo', { caminho: 'rival/codigos.md', texto: 'parte 1\n' }]
      ]),
      callTools([
        ['acrescentar_arquivo', { caminho: 'rival/codigos.md', texto: 'parte 2\n' }],
        ['editar_arquivo', { caminho: 'casos/a.md', trocas: [{ trecho_atual: 'caso', novo_trecho: 'Caso' }] }]
      ]),
      say('feito'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const first = toolResults(fake.requests[2]!.turns)
    expect(first[0]).toMatchObject({ isError: true, content: 'erro: not-allowed-for-subagent' })
    expect(first[1]).toMatchObject({ isError: true, content: 'erro: not-allowed-for-subagent' })
    expect(files.get('saida/02-codificacao.md')).toBe('do analista')
    expect(files.get('rival/codigos.md')).toBe('parte 1\nparte 2\n')
    expect(files.get('casos/a.md')).toBe('Caso a')
  })

  it('the window shows an append or an edit with its file', async () => {
    files.set('a.md', 'um')
    script([
      callTools([
        ['acrescentar_arquivo', { caminho: 'a.md', texto: ' dois', extra: 'Ana Souza' }],
        ['editar_arquivo', { caminho: 'a.md', trocas: [{ trecho_atual: 'um', novo_trecho: 'Ana Souza' }] }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const notes: ProgressNote[] = []
    await runAgent(spec(), makeHooks({ progress: (p) => notes.push(structuredClone(p)) }).hooks)
    const activities = notes.flatMap((n) => (n.activity ? [n.activity] : []))
    expect(activities).toContainEqual({ kind: 'append', file: 'a.md' })
    expect(activities).toContainEqual({ kind: 'edit', file: 'a.md' })
    expect(JSON.stringify(notes)).not.toContain('Ana Souza')
  })
})

describe('subagents', () => {
  const open = (extra: Record<string, unknown> = {}): [string, Record<string, unknown>] => [
    'abrir_subagente',
    { instrucoes: 'Contestação dos temas\nLeia o caso e conteste.', arquivos: ['casos/a.md'], funcao: 'contestador', fase: 'F4', ...extra }
  ]

  it('subagent sees only the listed files and the skill', async () => {
    const fake = script([
      callTools([open()]),
      // the subagent
      callTools([
        ['ler_arquivo', { caminho: 'casos/a.md' }],
        ['ler_arquivo', { caminho: 'corpus/d1.txt' }],
        ['ler_arquivo', { caminho: 'skill/SKILL.md' }],
        ['ler_arquivo', { caminho: 'skill/../corpus/d1.txt' }],
        ['listar_arquivos', {}]
      ]),
      callTools([write('contestacao.md', 'contestação')]),
      say('contestação pronta'),
      // the main analyst again
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const first = fake.requests[1]!
    expect(first.system).not.toBe('instruções do analista')
    expect(first.turns).toHaveLength(1)
    const opening = (first.turns[0] as { content: string }).content
    expect(opening).toContain('Contestação dos temas')
    expect(opening).toContain('casos/a.md')
    expect(opening).not.toContain('pedido inicial')
    const results = (lastTurn(fake.requests[2]!.turns) as Extract<Turn, { role: 'tool' }>).results
    expect(results[0]!.isError).toBeUndefined()
    expect(results[1]).toMatchObject({ isError: true })
    expect(results[2]!.isError).toBeUndefined()
    expect(results[3]).toMatchObject({ isError: true })
    expect(JSON.parse(results[4]!.content).map((e: { caminho: string }) => e.caminho)).toEqual(['casos/a.md', 'skill/SKILL.md'])
    // The refused reads never reached the app.
    expect(rustCalls.filter((c) => c.method === 'ai.workspace.read').map((c) => c.params.path)).toEqual([
      'casos/a.md',
      'skill/SKILL.md'
    ])
    const back = lastTurn(fake.requests[4]!.turns) as Extract<Turn, { role: 'tool' }>
    expect(JSON.parse(back.results[0]!.content)).toEqual({ texto: 'contestação pronta', arquivos_gravados: ['contestacao.md'] })
    expect(out.filesWritten).toEqual(['contestacao.md', 'relatorio.md'])
  })

  it('the window hears what the subagent does, with its number, and never its instructions', async () => {
    script([
      callTools([open()]),
      callTools([['ler_arquivo', { caminho: 'casos/a.md' }]]),
      say('lido'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const notes: ProgressNote[] = []
    await runAgent(spec(), makeHooks({ progress: (p) => notes.push(structuredClone(p)) }).hooks)
    const activities = notes.flatMap((n) => (n.activity ? [n.activity] : []))
    expect(activities).toContainEqual({ kind: 'subagent' })
    expect(activities).toContainEqual({ kind: 'read', file: 'casos/a.md', sub: 1 })
    expect(activities).toContainEqual({ kind: 'model', sub: 1 })
    // The main analyst's own steps carry no subagent number.
    expect(activities).toContainEqual({ kind: 'write', file: 'relatorio.md' })
    expect(JSON.stringify(notes)).not.toContain('Contestação dos temas')
  })

  it('a quote check tells how many quotes it found of those it checked', async () => {
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.atr.verificar_citacoes') {
        return { exit_code: 1, linhas: 5, resumo: { verified_exact: 3, relocalizado: 1, not_found: 1 } }
      }
      if (method === 'ai.workspace.list') return [...files].map(([path, text]) => ({ path, size: text.length }))
      if (method === 'ai.workspace.write') {
        files.set(params.path, params.text)
        return {}
      }
      throw new Error(`unknown-method: ${method}`)
    })
    script([
      callTools([['verificar_citacoes', { modo: 'verificar', input: 'citacoes.jsonl', base: 'corpus', output: 'v.jsonl' }]]),
      callTools([['verificar_citacoes', { modo: 'inventario', dir: 'corpus', output: 'm.jsonl' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const notes: ProgressNote[] = []
    await runAgent(spec(), makeHooks({ progress: (p) => notes.push(structuredClone(p)) }).hooks)
    // An inventory is no check: only the first call gives a count.
    expect(notes.flatMap((n) => (n.quotes ? [n.quotes] : []))).toEqual([{ done: 4, total: 5 }])
  })

  it('subagent cannot open another subagent', async () => {
    const fake = script([
      callTools([open()]),
      callTools([open(), ['anonimizar', { nomes: [{ texto: 'Ana', classe: 'PESSOA' }] }]]),
      say('sem subagente'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(fake.requests[0]!.tools.map((t) => t.name)).toContain('abrir_subagente')
    const subTools = fake.requests[1]!.tools.map((t) => t.name)
    expect(subTools).not.toContain('abrir_subagente')
    expect(subTools).not.toContain('anonimizar')
    const results = (lastTurn(fake.requests[2]!.turns) as Extract<Turn, { role: 'tool' }>).results
    expect(results.every((r) => r.isError)).toBe(true)
    expect(rustCalls.some((c) => c.method === 'ai.anonymize')).toBe(false)
    expect(jsonl).toHaveLength(1)
  })

  it('every subagent uses the model of the evaluators, without being asked, and the main one when there is none', async () => {
    const fake = script([
      callTools([open()]),
      say('feito'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec({ secondaryModel: SECOND_MODEL }), makeHooks().hooks)
    expect(fake.requests[1]!.model).toEqual(SECOND_MODEL)
    const alone = script([callTools([open({ usar_modelo_secundario: true })]), say('feito'), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(alone.requests[1]!.model).toEqual(MAIN_MODEL)
  })

  it('subagent line has the dossier columns', async () => {
    const fake = script([
      callTools([open()]),
      callTools([write('contestacao.md')]),
      say('feito'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec({ secondaryModel: SECOND_MODEL }), makeHooks().hooks)
    expect(fake.requests[1]!.model).toEqual(SECOND_MODEL)
    expect(fake.requests[1]!.sessionId).not.toBe('sessao-1')
    expect(jsonl).toHaveLength(1)
    const line = jsonl[0]!
    expect(Object.keys(line)).toEqual(['indice', 'funcao', 'funcao_declarada', 'fase', 'modelo', 'recebeu', 'oculto', 'devolveu', 'inicio', 'fim'])
    expect(line.indice).toBe(1)
    // The dossier's table copies the first line of the instructions; the
    // declared function and phase are what the limits count.
    expect(line.funcao).toBe('Contestação dos temas')
    expect(line.funcao_declarada).toBe('contestador')
    expect(line.fase).toBe('F4')
    // The effort is part of the model column: it changes what the evaluator can do.
    expect(line.modelo).toBe('anthropic/secundario (alto)')
    expect(String(line.recebeu)).toContain('casos/a.md')
    expect(line.oculto).toBe(SUBAGENT_HIDDEN)
    expect(SUBAGENT_HIDDEN).toBe('conversa do analista principal e demais arquivos da análise')
    expect(String(line.devolveu)).toContain('contestacao.md')
    expect(Number.isNaN(Date.parse(String(line.inicio)))).toBe(false)
    expect(Number.isNaN(Date.parse(String(line.fim)))).toBe(false)
  })

  it('two subagents in one reply: the second stops, and resuming runs only the second', async () => {
    const a: [string, Record<string, unknown>] = ['abrir_subagente', { instrucoes: 'Função A', arquivos: [], funcao: 'outra', fase: 'F2' }]
    const b: [string, Record<string, unknown>] = ['abrir_subagente', { instrucoes: 'Função B', arquivos: [], funcao: 'outra', fase: 'F2' }]
    const first = script([callTools([a, b]), say('A pronto'), new LimitError('openai: HTTP 429 insufficient_quota')])
    const { hooks, saves } = makeHooks()
    const stopped = await runAgent(spec(), hooks)
    expect(stopped.status).toBe('error')
    expect(first.requests).toHaveLength(3)
    expect(jsonl.map((l) => l.funcao)).toEqual(['Função A'])

    const second = script([say('B pronto'), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks, saves[saves.length - 1]!)
    expect(out.status).toBe('done')
    expect(second.requests).toHaveLength(3)
    expect((second.requests[0]!.turns[0] as { content: string }).content).toContain('Função B')
    expect(jsonl.map((l) => [l.indice, l.funcao])).toEqual([
      [1, 'Função A'],
      [2, 'Função B']
    ])
    const tool = lastTurn(second.requests[1]!.turns) as Extract<Turn, { role: 'tool' }>
    expect(tool.results.map((r) => JSON.parse(r.content).texto)).toEqual(['A pronto', 'B pronto'])
  })

  it('subagent scripts read only what the subagent may read, and it may read what it wrote', async () => {
    const fake = script([
      callTools([open()]),
      callTools([
        ['auditar_analise', { subcomando: 'citacoes', registro: 'corpus/d1.txt', output: 'x.jsonl' }],
        ['verificar_citacoes', { modo: 'verificar', input: 'casos/a.md', base: 'corpus', output: 'v.jsonl' }],
        ['verificar_citacoes', { modo: 'inventario', dir: 'corpus', output: 'm.jsonl' }],
        write('proprio.md', 'meu texto'),
        ['ler_arquivo', { caminho: 'proprio.md' }]
      ]),
      say('feito'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const results = (lastTurn(fake.requests[2]!.turns) as Extract<Turn, { role: 'tool' }>).results
    expect(results.slice(0, 3).every((r) => r.isError && r.content === 'erro: not-allowed-for-subagent')).toBe(true)
    expect(results[3]!.isError).toBeUndefined()
    expect(JSON.parse(results[4]!.content).texto).toBe('meu texto')
    expect(rustCalls.some((c) => c.method.startsWith('ai.atr.'))).toBe(false)
  })

  it('a dossier line that cannot be written is reported and the model still gets the result', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.subagents.append') throw new Error('io-error')
      return base(method, params)
    })
    const warned: string[] = []
    const fake = script([callTools([open()]), say('feito'), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks({ warn: (c) => warned.push(c) }).hooks)
    expect(out.status).toBe('done')
    expect(warned).toEqual(['subagent-line-not-written'])
    expect(out.warnings).toEqual(['subagent-line-not-written'])
    const tool = lastTurn(fake.requests[2]!.turns) as Extract<Turn, { role: 'tool' }>
    expect(JSON.parse(tool.results[0]!.content).texto).toBe('feito')
  })

  it('a subagent stopped by a usage limit stops the run and writes no line', async () => {
    const limit = new LimitError('openai: HTTP 429 insufficient_quota')
    const fake = script([callTools([open()]), callTools([write('contestacao.md')]), limit])
    const { hooks, saves } = makeHooks()
    const out = await runAgent(spec(), hooks)
    expect(out.status).toBe('error')
    expect(out.cause).toBe(limit)
    expect(jsonl).toHaveLength(0)
    expect(files.has('contestacao.md')).toBe(true)
    // The main conversation still ends with the call, so a resumed run opens the subagent again.
    const saved = saves[saves.length - 1]!
    const last = lastTurn(saved.turns)
    expect(last.role === 'assistant' && last.toolCalls[0]!.name).toBe('abrir_subagente')
    expect(fake.requests).toHaveLength(3)
  })

  it('a missing dossier line does not make the next subagent reuse a number', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    let failOnce = true
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.subagents.append' && failOnce) {
        failOnce = false
        throw new Error('io-error')
      }
      return base(method, params)
    })
    const a: [string, Record<string, unknown>] = ['abrir_subagente', { instrucoes: 'Função A', arquivos: [], funcao: 'outra', fase: 'F2' }]
    const b: [string, Record<string, unknown>] = ['abrir_subagente', { instrucoes: 'Função B', arquivos: [], funcao: 'outra', fase: 'F2' }]
    const fake = script([callTools([a]), say('A pronto'), callTools([b]), say('B pronto'), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(jsonl.map((l) => [l.indice, l.funcao])).toEqual([[2, 'Função B']])
    expect(fake.requests[3]!.sessionId).toBe('sessao-1-sub-2')
  })

  it('resume writes the dossier line of a subagent whose result was saved but whose line was never written', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    let failing = true
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.subagents.append' && failing) throw new Error('io-error')
      return base(method, params)
    })
    const ends: number[] = []
    script([callTools([open(), write('outro.md')]), say('feito'), new LimitError('openai: HTTP 429')])
    const { hooks, saves } = makeHooks({ endSub: async () => void ends.push(1) })
    await runAgent(spec(), hooks)
    expect(jsonl).toHaveLength(0)
    // The state saved with the subagent's result, before its line was attempted.
    const marked = saves.find((s) => s.afterPending)!
    expect(marked.afterPending!.index).toBe(1)
    expect(marked.pendingResults).toHaveLength(1)

    failing = false
    const fake = script([callTools([write('relatorio.md')]), say('fim')])
    const resumed = makeHooks({ endSub: async () => void ends.push(2) })
    const out = await runAgent(spec(), resumed.hooks, marked)
    expect(out.status).toBe('done')
    expect(jsonl.map((l) => l.indice)).toEqual([1])
    expect(ends).toEqual([1, 2])
    // The subagent is not run again; only the call after it is.
    expect(fake.requests).toHaveLength(2)
    expect(resumed.saves.every((s) => !s.afterPending)).toBe(true)
  })

  it('resume does not write a dossier line twice when it was already written', async () => {
    script([callTools([open()]), say('feito'), new LimitError('openai: HTTP 429')])
    const { hooks, saves } = makeHooks()
    await runAgent(spec(), hooks)
    expect(jsonl).toHaveLength(1)
    const marked = saves.find((s) => s.afterPending)!
    script([callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks, marked)
    expect(out.status).toBe('done')
    expect(jsonl.map((l) => l.indice)).toEqual([1])
  })

  it('a subagent that stops the run saves the calls it made', async () => {
    script([callTools([open()]), callTools([write('contestacao.md')]), new LimitError('openai: HTTP 429')])
    const { hooks, saves } = makeHooks()
    const out = await runAgent(spec(), hooks)
    expect(out.calls).toBe(2)
    const saved = saves[saves.length - 1]!
    expect(saved.calls).toBe(2)
    expect(saved.subOpen).toBe(1)
    expect(saved.subagents).toBe(1)
  })
})

describe('limits of each evaluator function', () => {
  const ev = (funcao: string, fase: string, extra: Record<string, unknown> = {}): [string, Record<string, unknown>] => [
    'abrir_subagente',
    { instrucoes: `Função ${funcao}`, arquivos: [], funcao, fase, ...extra }
  ]
  const results = (turns: Turn[]) => (lastTurn(turns) as Extract<Turn, { role: 'tool' }>).results

  it('a second gate for the same phase is refused, a directed review is allowed once, and a third is refused', async () => {
    const fake = script([
      callTools([ev('portao', 'F2')]),
      say('portão F2'),
      callTools([ev('portao', 'F2')]),
      callTools([ev('portao', 'F2', { revisao_dirigida: true })]),
      say('reavaliação'),
      callTools([ev('portao', 'F2', { revisao_dirigida: true })]),
      callTools([ev('portao', 'F3')]),
      say('portão F3'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const second = results(fake.requests[3]!.turns)[0]!
    expect(second.isError).toBe(true)
    expect(second.content).toContain('já houve avaliador de portão para F2')
    expect(second.content).toContain('saida/portao-F2.md')
    expect(results(fake.requests[5]!.turns)[0]!.isError).toBeUndefined()
    const third = results(fake.requests[6]!.turns)[0]!
    expect(third.isError).toBe(true)
    expect(third.content).toContain('FAIL')
    // Another phase has its own gate.
    expect(results(fake.requests[8]!.turns)[0]!.isError).toBeUndefined()
    expect(jsonl.map((l) => [l.funcao_declarada, l.fase, l.revisao_dirigida ?? false])).toEqual([
      ['portao', 'F2', false],
      ['portao', 'F2', true],
      ['portao', 'F3', false]
    ])
  })

  it('a directed review needs a first evaluator of the phase and does not apply to the rival', async () => {
    const fake = script([
      callTools([ev('portao', 'F2', { revisao_dirigida: true }), ev('rival', 'F2', { revisao_dirigida: true })]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const [gate, rival] = results(fake.requests[1]!.turns)
    expect(gate!.content).toContain('depois de um primeiro avaliador de portão')
    expect(rival!.content).toContain('não se aplica a analista rival')
    expect(jsonl).toEqual([])
  })

  it('a second rival is opened only after the first ended with an error', async () => {
    const fake = script([
      callTools([ev('rival', 'F2')]),
      say('rival pronto'),
      callTools([ev('rival', 'F3')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const refusedRival = results(fake.requests[3]!.turns)[0]!
    expect(refusedRival.content).toContain('já houve analista rival nesta análise')

    // A rival whose model refused ends with an error and produced nothing:
    // another one may be opened.
    const again = script([
      callTools([ev('rival', 'F2')]),
      say('não', { stop: 'refusal' }),
      callTools([ev('rival', 'F2')]),
      say('rival pronto'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    jsonl = []
    expect((await runAgent(spec(), makeHooks().hooks)).status).toBe('done')
    expect(results(again.requests[2]!.turns)[0]!.isError).toBe(true)
    expect(results(again.requests[4]!.turns)[0]!.isError).toBeUndefined()
  })

  it('a call without funcao or fase gets an error that lists the accepted values', async () => {
    const fake = script([
      callTools([['abrir_subagente', { instrucoes: 'Sem função', arquivos: [] }], ['abrir_subagente', { instrucoes: 'Sem fase', arquivos: [], funcao: 'portao' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const [noFunction, noPhase] = results(fake.requests[1]!.turns)
    expect(noFunction!.content).toContain('funcao (use um destes: rival, contestador, guardiao, adequacao, portao, caso, outra)')
    expect(noPhase!.content).toContain('fase (use um destes: F0, F1, F2, F3, F4, F5, F6)')
    expect(jsonl).toEqual([])
  })

  it('the count survives a pause and a new segment', async () => {
    const first = script([callTools([ev('portao', 'F2')]), say('portão')])
    let calls = 0
    const { hooks, saves } = makeHooks({ shouldStop: () => (++calls > 2 ? 'pause' : null) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    void first
    const saved = saves[saves.length - 1]!
    expect(saved.opened).toEqual({ 'portao|F2': { normal: 1, failed: 0, directed: 0 } })
    // A new segment keeps the count: it lives in the state, not in the turns.
    const resumed: AgentState = { ...saved, turns: [{ role: 'user', content: 'pedido inicial' }], segment: 2 }
    const fake = script([callTools([ev('portao', 'F2')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, resumed)
    expect(results(fake.requests[1]!.turns)[0]!.content).toContain('já houve avaliador de portão para F2')
  })
})

describe('what an evaluator delivers and reads', () => {
  const results = (turns: Turn[]) => (lastTurn(turns) as Extract<Turn, { role: 'tool' }>).results
  const userText = (turns: Turn[]): string => {
    const turn = lastTurn(turns)
    return turn.role === 'user' ? turn.content : ''
  }
  // A long corpus file, read in two parts of 10 characters.
  const chunked = (): void => {
    files.set('corpus/longo.txt', 'a'.repeat(20))
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.workspace.read' && params.path === 'corpus/longo.txt') {
        rustCalls.push({ method, params })
        const offset = params.offset ?? 0
        return { text: 'a'.repeat(10), totalChars: 20, nextOffset: offset + 10 >= 20 ? null : offset + 10 }
      }
      return base(method, params)
    })
  }
  const rival = (extra: Record<string, unknown> = {}): [string, Record<string, unknown>] => [
    'abrir_subagente',
    {
      instrucoes: 'Analista rival\nLente: condições e normas.',
      arquivos: ['corpus/longo.txt'],
      funcao: 'rival',
      fase: 'F2',
      entrega: ['rival/evidencias.jsonl', 'rival/03-temas-candidatos.md'],
      ...extra
    }
  ]

  it('a rival that tries to end before reading a corpus file to the end is told where to go on, in the same conversation', async () => {
    chunked()
    const fake = script([
      callTools([rival()]),
      callTools([['ler_arquivo', { caminho: 'corpus/longo.txt' }]]),
      callTools([write('rival/evidencias.jsonl', '{}'), write('rival/03-temas-candidatos.md', 'temas')]),
      say('terminei'),
      callTools([['ler_arquivo', { caminho: 'corpus/longo.txt', offset: 10 }]]),
      say('agora sim'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const told = userText(fake.requests[4]!.turns)
    expect(told).toContain('falta ler: corpus/longo.txt a partir do caractere 10')
    // The same conversation: the reminder follows its own earlier turns.
    expect(fake.requests[4]!.turns.length).toBeGreaterThan(4)
    expect(JSON.parse(results(fake.requests[6]!.turns)[0]!.content).texto).toBe('agora sim')
  })

  it('an evaluator without its delivery files does not end, and is told which are missing', async () => {
    chunked()
    const fake = script([
      callTools([rival()]),
      callTools([['ler_arquivo', { caminho: 'corpus/longo.txt' }]]),
      callTools([['ler_arquivo', { caminho: 'corpus/longo.txt', offset: 10 }]]),
      say('terminei'),
      callTools([write('rival/evidencias.jsonl', '{}'), write('rival/03-temas-candidatos.md', 'temas')]),
      say('agora sim'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(userText(fake.requests[4]!.turns)).toContain('faltam: rival/evidencias.jsonl, rival/03-temas-candidatos.md')
    expect(userText(fake.requests[4]!.turns)).not.toContain('falta ler')
  })

  it('the fixed text of the function and the delivery files enter the first request of the evaluator', async () => {
    const fake = script([
      callTools([['abrir_subagente', { instrucoes: 'Portão de F2', arquivos: ['casos/a.md'], funcao: 'portao', fase: 'F2', entrega: ['saida/portao-F2.md'] }]]),
      callTools([write('saida/portao-F2.md', 'resultado: PASS')]),
      say('avaliado'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const opening = (fake.requests[1]!.turns[0] as { content: string }).content
    expect(opening).toContain('Portão de F2')
    expect(opening).toContain('rubrica-e-ancoras.md')
    expect(opening).toContain('o tema mais fraco e o problema mais grave')
    expect(opening).toContain('Antes de terminar, grave:\n- saida/portao-F2.md')
    expect(opening).toContain('Chame na mesma resposta as ferramentas que não dependem uma da outra')
  })

  it('how far the rival read survives a pause', async () => {
    chunked()
    const subSaves: SubagentSnapshot[] = []
    script([callTools([rival()]), callTools([['ler_arquivo', { caminho: 'corpus/longo.txt' }]]), say('?')])
    let asked = 0
    const { hooks } = makeHooks({ shouldStop: () => (++asked > 3 ? 'pause' : null), saveSub: async (snap) => void subSaves.push(structuredClone(snap)) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    const snap = subSaves[subSaves.length - 1]!
    expect(snap.state.readTo).toEqual({ 'corpus/longo.txt': { upTo: 10, total: 20 } })
  })
})

describe('rounds of quote correction', () => {
  const check = (input = 'citacoes.jsonl'): [string, Record<string, unknown>] => [
    'verificar_citacoes',
    { modo: 'verificar', input, base: 'corpus', output: 'v.jsonl' }
  ]
  const replies = (falhas: number[]) => {
    let n = 0
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method !== 'ai.atr.verificar_citacoes') return base(method, params)
      const count = falhas[n++] ?? 0
      return {
        exit_code: count ? 1 : 0,
        linhas: 5,
        resumo: { verified_exact: 5 - count, not_found: count },
        falhas: Array.from({ length: count }, (_, i) => ({ citation_id: `Q${i}`, status: 'not_found' }))
      }
    })
  }
  const content = (fake: ReturnType<typeof script>, request: number) =>
    JSON.parse((lastTurn(fake.requests[request]!.turns) as Extract<Turn, { role: 'tool' }>).results[0]!.content)

  it('the third check of a file that still has failures says to withdraw them as literals', async () => {
    replies([3, 2, 1])
    const fake = script([callTools([check()]), callTools([check()]), callTools([check()]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(content(fake, 1).orientacao).toBeUndefined()
    expect(content(fake, 2).orientacao).toBeUndefined()
    expect(content(fake, 3).orientacao).toContain('retire cada uma como literal')
    expect(content(fake, 3).falhas).toHaveLength(1)
  })

  it('a check without failures starts the count over, and each file has its own count', async () => {
    replies([2, 2, 0, 2, 2, 1, 1])
    const fake = script([
      callTools([check()]),
      callTools([check()]),
      callTools([check()]),
      callTools([check()]),
      callTools([check('outro.jsonl')]),
      callTools([check()]),
      callTools([check()]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    // After the clean check, citacoes.jsonl starts over: its third check with
    // failures is the last one; the other file's check does not count for it.
    for (const request of [1, 2, 3, 4, 5, 6]) expect(content(fake, request).orientacao).toBeUndefined()
    expect(content(fake, 7).orientacao).toContain('Depois siga')
  })

  it('the count survives a pause', async () => {
    replies([2, 2])
    script([callTools([check()]), callTools([check()]), say('?')])
    let asked = 0
    const { hooks, saves } = makeHooks({ shouldStop: () => (++asked > 2 ? 'pause' : null) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    const saved = saves[saves.length - 1]!
    expect(saved.quoteChecks).toEqual({ 'citacoes.jsonl': 2 })
    replies([1])
    const fake = script([callTools([check()]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, saved)
    expect(JSON.parse((lastTurn(fake.requests[1]!.turns) as Extract<Turn, { role: 'tool' }>).results[0]!.content).orientacao).toContain('retire')
  })
})

describe('reads that bring nothing new', () => {
  const read = (caminho: string, offset?: number): [string, Record<string, unknown>] => [
    'ler_arquivo',
    { caminho, ...(offset !== undefined ? { offset } : {}) }
  ]
  const contents = (fake: ReturnType<typeof script>, request: number): string[] =>
    (lastTurn(fake.requests[request]!.turns) as Extract<Turn, { role: 'tool' }>).results.map((r) => r.content)

  it('a second read of an unchanged file in the same segment gets a short reply instead of the text', async () => {
    files.set('saida/01.md', 'texto da fase um')
    const fake = script([
      callTools([read('saida/01.md')]),
      callTools([read('saida/01.md')]),
      callTools([read('saida/01.md', 3)]),
      callTools([['editar_arquivo', { caminho: 'saida/01.md', trocas: [{ trecho_atual: 'um', novo_trecho: 'dois' }] }]]),
      callTools([read('saida/01.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(contents(fake, 1)[0]).toContain('texto da fase um')
    expect(JSON.parse(contents(fake, 2)[0]!)).toEqual({ aviso: ALREADY_READ, proximo_offset: null })
    // Another offset is another read.
    expect(contents(fake, 3)[0]).toContain('to da fase um')
    // Changed since: sent whole again.
    expect(contents(fake, 5)[0]).toContain('texto da fase dois')
  })

  it('a new segment, and a resumed run within the same segment, keep the right memory of what was read', async () => {
    files.set('saida/01.md', 'texto da fase um')
    script([callTools([read('saida/01.md')]), say('?')])
    let asked = 0
    const { hooks, saves } = makeHooks({ shouldStop: () => (++asked > 1 ? 'pause' : null) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    const saved = saves[saves.length - 1]!
    expect(Object.keys(saved.seen ?? {})).toEqual(['saida/01.md@0'])
    // Resumed in the same segment: still known.
    const same = script([callTools([read('saida/01.md')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, saved)
    expect(contents(same, 1)[0]).toContain(ALREADY_READ)
  })

  it('the restart of a new segment and the notes request carry the guides of the analysis', async () => {
    const fake = script([
      callTools([write('a.md')], { usage: { inputTokens: 300, outputTokens: 10 } }),
      callTools([write('b.md')], { usage: { inputTokens: 700, outputTokens: 10 } }),
      callTools([write(NOTES_FILE, 'Fase atual: F2')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const guided = spec({
      model: { ...MAIN_MODEL, contextTokens: 1000 },
      restartGuide: 'Leia primeiro as notas.',
      notesGuide: 'A primeira linha é a fase atual.'
    })
    await runAgent(guided, makeHooks().hooks)
    const notesAsk = lastTurn(fake.requests[2]!.turns)
    expect(notesAsk.role === 'user' && notesAsk.content).toContain('A primeira linha é a fase atual.')
    const opening = (fake.requests[3]!.turns[0] as { content: string }).content
    expect(opening).toContain(`retome a partir de \`${NOTES_FILE}\` e dos arquivos da pasta. Leia primeiro as notas.`)
  })

  it('the code of the skill scripts is refused with a reason, and the aptitude task stays readable', async () => {
    files.set('skill/scripts/auditar_analise.py', 'codigo')
    files.set('skill/scripts/aptidao/tarefa.md', 'tarefa')
    const fake = script([
      callTools([read('skill/scripts/auditar_analise.py'), read('Skill/Scripts/x.PY'), read('skill/scripts/aptidao/tarefa.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const [script1, script2, task] = contents(fake, 1)
    expect(script1).toContain('os scripts não são executados nem precisam ser lidos')
    expect(script2).toContain('os scripts não são executados')
    expect(task).toContain('tarefa')
    expect(rustCalls.some((c) => c.method === 'ai.workspace.read' && c.params.path.endsWith('.py'))).toBe(false)
  })

  it('a program file the app refuses gets a reason in words', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.workspace.read' && params.path === 'estado.json') throw new Error('not-allowed')
      return base(method, params)
    })
    const fake = script([callTools([read('estado.json')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(contents(fake, 1)[0]).toBe('erro: not-allowed: arquivo do programa, que não faz parte da análise')
  })
})

describe('reopening a subagent on resume', () => {
  const args = { instrucoes: 'Analista rival\nCodifique.', arquivos: ['casos/a.md'] }
  const savedSub = (over: Record<string, unknown> = {}) => ({
    index: 1,
    args,
    inicio: '2026-12-06T10:00:00.000Z',
    state: {
      turns: [
        { role: 'user', content: 'abertura salva' },
        { role: 'assistant', content: '', toolCalls: [{ id: 's1', name: 'gravar_arquivo', arguments: { caminho: 'rival/p1.md', texto: 'p1' } }] },
        { role: 'tool', results: [{ toolCallId: 's1', content: '{"gravado":"rival/p1.md"}' }] }
      ],
      segment: 1,
      idle: 0,
      calls: 1,
      filesWritten: ['rival/p1.md']
    },
    ...over
  })
  const mainResume = (instrucoes = args.instrucoes): AgentState => ({
    turns: [
      { role: 'user', content: 'pedido inicial' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'm1', name: 'abrir_subagente', arguments: { ...args, instrucoes } }] }
    ],
    segment: 1,
    idle: 0,
    calls: 2,
    filesWritten: [],
    subagents: 1,
    subOpen: 1
  })

  it('the same subagent goes on from its saved turns and may read what it wrote', async () => {
    const fake = script([callTools([['ler_arquivo', { caminho: 'rival/p1.md' }]]), say('feito'), callTools([write('relatorio.md')]), say('fim')])
    files.set('rival/p1.md', 'p1')
    const out = await runAgent(spec(), makeHooks({ resumeSub: savedSub() as never }).hooks, mainResume())
    expect(out.status).toBe('done')
    expect(fake.requests[0]!.turns).toHaveLength(3)
    expect((fake.requests[0]!.turns[0] as { content: string }).content).toBe('abertura salva')
    const read = (lastTurn(fake.requests[1]!.turns) as Extract<Turn, { role: 'tool' }>).results[0]!
    expect(read.isError).toBeUndefined()
    expect(JSON.parse(read.content).texto).toBe('p1')
    expect(jsonl[0]).toMatchObject({ indice: 1, inicio: '2026-12-06T10:00:00.000Z' })
  })

  it('a snapshot of another subagent, or one that cannot be read, is left and the subagent starts over', async () => {
    for (const [resumeSub, main] of [
      [savedSub(), mainResume('Contestação\nConteste.')],
      [savedSub({ index: 2 }), mainResume()],
      [savedSub({ state: { turns: 'quebrado' } }), mainResume()]
    ] as const) {
      jsonl = []
      const fake = script([say('feito'), callTools([write('relatorio.md')]), say('fim')])
      const out = await runAgent(spec(), makeHooks({ resumeSub: resumeSub as never }).hooks, main)
      expect(out.status).toBe('done')
      expect(fake.requests[0]!.turns).toHaveLength(1)
      expect((fake.requests[0]!.turns[0] as { content: string }).content).not.toBe('abertura salva')
      expect(jsonl.map((l) => l.indice)).toEqual([1])
    }
  })
})
