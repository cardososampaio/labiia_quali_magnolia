// Evaluators in parallel, in the guided flow: the rival, the contestant and
// the guardian work while the main analyst goes on, each writing only in its
// own folder. The main analyst does not see their folders until it waits for
// them, and does not get the rival's map before its own candidate themes
// exist, so the dossier can say neither saw the other's work. A pause, a
// limit or an error in any conversation stops all of them, and a resumed run
// goes on from each saved conversation without counting a call twice.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import {
  ANONYMIZE_WHILE_OPEN,
  PARALLEL_DELIVERED,
  PARALLEL_FULL,
  WAIT_RIVAL_FIRST,
  agentDeps,
  runAgent,
  type AgentHooks,
  type AgentSpec,
  type AgentState,
  type SubagentSnapshot
} from '../../../src/helper/ai/agent'
import { anonymizeTool, atrTools, blockTools, fileTools, guidedSubagentTool, waitSubagentsTool, type ToolDescriptions } from '../../../src/helper/ai/tools'
import { BLOCKS_FILE } from '../../../src/helper/ai/blocks'
import { callTools, say } from '../../../src/helper/ai/fake-provider'
import { LimitError } from '../../../src/helper/ai/providers/errors'
import type { CompleteOptions, ModelConfig, ModelReply, Turn } from '../../../src/helper/ai/providers/types'
import type { ProgressNote } from '../../../src/helper/ai/progress-detail'

const descriptions: ToolDescriptions = { auditar_analise: 'audita', anonimizar: 'anonimiza' }
const MAIN_MODEL: ModelConfig = { service: 'openai', model: 'principal', effort: 'high' }

let files: Map<string, string>

beforeEach(() => {
  files = new Map([
    ['corpus/d1.txt', 'fala um'],
    ['skill/SKILL.md', 'instruções da skill']
  ])
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
    switch (method) {
      case 'ai.workspace.list':
        return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.read': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text: text.slice(params.offset ?? 0), totalChars: text.length, nextOffset: null }
      }
      case 'ai.workspace.write':
        if (/^(skill|corpus|programa)\//i.test(params.path)) throw new Error('read-only')
        files.set(params.path, params.text)
        return {}
      case 'ai.workspace.readAll': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.subagents.append':
        files.set('subagentes.jsonl', (files.get('subagentes.jsonl') ?? '') + JSON.stringify(params.line) + '\n')
        return {}
      case 'ai.calls.append':
      case 'ai.anonymize':
        return {}
      case 'ai.program.write':
        files.set(params.path, params.text)
        return {}
      case 'ai.atr.auditar':
        files.set(params.output, '{}')
        return { exit_code: 0, resumo: { erros: 0, alertas: 0, codigos: {}, problemas: [] } }
      case 'ai.atr.verificar_citacoes':
        files.set(params.output, '{"status":"verified_exact"}\n')
        return { exit_code: 0, linhas: 1, resumo: { verified_exact: 1 } }
      default:
        throw new Error(`unknown-method: ${method}`)
    }
  })
})

type Step = ModelReply | Error | ((turns: Turn[], opts: CompleteOptions) => ModelReply | Error | Promise<ModelReply | Error>)
interface Request {
  who: string
  turns: Turn[]
}

/** A model per conversation: `main` for the main analyst, `sub-N` for
 *  subagent N, each following its own script whatever the order in which
 *  the conversations call it. */
function conversations(scripts: Record<string, Step[]>) {
  const log: Request[] = []
  const at: Record<string, number> = {}
  agentDeps.complete = async (_model, _system, turns, _tools, opts) => {
    const who = opts.sessionId === 'sessao-1' ? 'main' : opts.sessionId.replace('sessao-1-', '')
    log.push({ who, turns: structuredClone(turns) })
    const i = (at[who] = (at[who] ?? -1) + 1)
    const step = scripts[who]?.[i]
    if (step === undefined) throw new Error(`script exhausted: ${who}`)
    const out = typeof step === 'function' ? await step(turns, opts) : step
    if (out instanceof Error) throw out
    return structuredClone(out)
  }
  return { log, of: (who: string) => log.filter((r) => r.who === who) }
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

/** A model call that only ends when the run aborts it. */
const untilAborted = (_turns: Turn[], opts: CompleteOptions): Promise<ModelReply> =>
  new Promise((_, reject) => opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))

function spec(over: Partial<AgentSpec> = {}): AgentSpec {
  return {
    runId: 'run1',
    role: 'main',
    model: MAIN_MODEL,
    system: 'instruções do analista',
    firstMessage: 'pedido inicial',
    tools: [...fileTools, ...atrTools(descriptions), anonymizeTool(descriptions), guidedSubagentTool, waitSubagentsTool],
    doneFiles: ['relatorio.md'],
    sessionId: 'sessao-1',
    flow: 2,
    ...over
  }
}

function makeHooks(over: Partial<AgentHooks> = {}) {
  const saves: AgentState[] = []
  const snapshots = new Map<number, SubagentSnapshot>()
  const notes: ProgressNote[] = []
  const hooks: AgentHooks = {
    save: async (state) => {
      saves.push(structuredClone(state))
    },
    saveSub: async (snapshot) => {
      if (snapshot.parallel) snapshots.set(snapshot.index, structuredClone(snapshot))
    },
    endSub: async (index) => {
      if (index !== undefined) snapshots.delete(index)
    },
    shouldStop: () => null,
    progress: (p) => notes.push(structuredClone(p)),
    ...over
  }
  return { hooks, saves, snapshots, notes }
}

/** A main conversation with the gates of F0 to F5 passed, for the rules
 *  that are not about the order of phases. */
const gatesPassed = (): AgentState => ({
  turns: [{ role: 'user', content: 'pedido inicial' }],
  segment: 1,
  idle: 0,
  calls: 0,
  filesWritten: [],
  flow: { gates: Object.fromEntries(['F0', 'F1', 'F2', 'F3', 'F4', 'F5'].map((f) => [f, { resultado: 'PASS' as const }])) }
})

type Call = [string, Record<string, unknown>]
const write = (caminho: string, texto = 'conteúdo'): Call => ['gravar_arquivo', { caminho, texto }]
const read = (caminho: string): Call => ['ler_arquivo', { caminho }]
const wait: Call = ['aguardar_subagentes', {}]
const rival: Call = [
  'abrir_subagente',
  {
    instrucoes: 'Analista rival\nLente: condições e normas.',
    arquivos: ['corpus/d1.txt'],
    funcao: 'rival',
    fase: 'F2',
    entrega: ['rival/03-temas-candidatos.md'],
    em_paralelo: true
  }
]
const evaluator = (funcao: string, pasta: string, extra: Record<string, unknown> = {}): Call => [
  'abrir_subagente',
  { instrucoes: `Avaliador ${funcao}`, arquivos: ['saida/03-temas-candidatos.md'], funcao, fase: 'F4', em_paralelo: true, pasta, ...extra }
]
const rivalWork: Step[] = [
  callTools([read('corpus/d1.txt')]),
  callTools([write('rival/citacoes.jsonl', '{}'), write('rival/03-temas-candidatos.md', 'temas do rival')]),
  callTools([['verificar_citacoes', { modo: 'verificar', input: 'rival/citacoes.jsonl', base: 'corpus', output: 'rival/verificacao-citacoes.jsonl' }]]),
  say('terminei')
]
const toolResults = (turns: Turn[]) => {
  const last = turns[turns.length - 1]!
  return last.role === 'tool' ? last.results : []
}
const userText = (turns: Turn[]): string => {
  const last = turns[turns.length - 1]!
  return last.role === 'user' ? last.content : ''
}

describe('the program opens the rival itself when F1 is written', () => {
  it('the first F1 file opens the rival in parallel, with the corpus and the constitution only, once', async () => {
    files.set('saida/00-constituicao.md', 'pergunta e decisões')
    const talk = conversations({
      main: [
        callTools([write('saida/01-familiarizacao.md', 'familiarização')]),
        callTools([write('saida/01-memos.md', 'memos')]),
        callTools([write('saida/03-temas-candidatos.md', 'meus temas')]),
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        callTools([read('corpus/d1.txt')]),
        callTools([write('rival/evidencias.jsonl', '{}'), write('rival/03-temas-candidatos.md', 'temas do rival')]),
        say('terminei')
      ]
    })
    const out = await runAgent(spec({ autoRival: true }), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    const main = talk.of('main')
    expect(JSON.parse(toolResults(main[1]!.turns)[0]!.content)).toEqual({
      gravado: 'saida/01-familiarizacao.md',
      rival_aberto: {
        iniciado: true,
        indice: 1,
        pasta: 'rival/',
        aviso: 'O programa abriu o analista rival em paralelo, com o corpus e saida/00. Siga com F2 e F3; no começo de F4, chame aguardar_subagentes.'
      }
    })
    // A second F1 file opens nothing more.
    expect(JSON.parse(toolResults(main[2]!.turns)[0]!.content)).toEqual({ gravado: 'saida/01-memos.md' })
    const opening = (talk.of('sub-1')[0]!.turns[0] as { content: string }).content
    expect(opening).toContain('Analista rival independente')
    expect(opening).toContain('saida/00-constituicao.md')
    expect(opening).toContain('corpus/d1.txt')
    expect(opening).not.toContain('saida/01-familiarizacao.md')
    // Its own evidence record is checked by the program, so its quotation check exists without a call for it.
    expect(files.has('rival/verificacao-citacoes.jsonl')).toBe(true)
    expect(files.get('subagentes.jsonl')).toContain('"funcao_declarada":"rival"')
  })

  it('without the option the program opens no rival', async () => {
    const talk = conversations({ main: [callTools([write('saida/01-familiarizacao.md')]), callTools([write('relatorio.md')]), say('fim')] })
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(toolResults(talk.of('main')[1]!.turns)[0]!.content)).toEqual({ gravado: 'saida/01-familiarizacao.md' })
    expect(talk.of('sub-1')).toHaveLength(0)
  })
})

describe('evaluators in parallel with the main analyst', () => {
  it('the main analyst gets { iniciado } at once and goes on while the rival works', async () => {
    const mainWrote = deferred()
    const talk = conversations({
      main: [
        callTools([rival]),
        callTools([write('saida/02-codigos.md', 'códigos')]),
        () => {
          mainWrote.resolve()
          return callTools([write('saida/03-temas-candidatos.md', 'meus temas')])
        },
        callTools([wait]),
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        async () => {
          await mainWrote.promise
          return rivalWork[0] as ModelReply
        },
        ...rivalWork.slice(1)
      ]
    })
    const out = await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    const main = talk.of('main')
    expect(JSON.parse(toolResults(main[1]!.turns)[0]!.content)).toEqual({ iniciado: true, indice: 1, pasta: 'rival/' })
    // The main analyst wrote its own themes before the rival read anything.
    expect(talk.log.indexOf(main[2]!)).toBeLessThan(talk.log.indexOf(talk.of('sub-1')[1]!))
    const delivered = JSON.parse(toolResults(main[4]!.turns)[0]!.content)
    expect(delivered.resultados).toHaveLength(1)
    expect(delivered.resultados[0]).toMatchObject({ indice: 1, funcao: 'rival', concluido: true })
    expect(delivered.resultados[0]).not.toHaveProperty('texto')
    // Each result is delivered once.
    expect(JSON.parse(toolResults(main[5]!.turns)[0]!.content)).toEqual({ resultados: [] })
    expect(out.calls).toBe(talk.log.length)
    // The dossier line is written when the evaluator ends.
    expect(files.get('subagentes.jsonl')).toContain('"em_paralelo":true')
  })

  it('the rival result is refused until the main analyst wrote its candidate themes', async () => {
    const talk = conversations({
      main: [
        callTools([rival]),
        callTools([wait]),
        callTools([write('saida/03-temas-candidatos.md', 'meus temas')]),
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': rivalWork
    })
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    const main = talk.of('main')
    expect(toolResults(main[2]!.turns)[0]).toMatchObject({ isError: true, content: `erro: ${WAIT_RIVAL_FIRST}` })
    expect(JSON.parse(toolResults(main[4]!.turns)[0]!.content).resultados[0].indice).toBe(1)
  })

  it('the main analyst neither reads nor writes in an open evaluator folder, and the evaluator writes only there', async () => {
    const tried = deferred()
    const talk = conversations({
      main: [
        callTools([evaluator('contestador', 'contestacao')]),
        callTools([read('contestacao/parecer.md'), write('contestacao/nota.md')]),
        () => {
          tried.resolve()
          return callTools([wait])
        },
        callTools([read('contestacao/parecer.md')]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        async () => {
          await tried.promise
          return callTools([write('saida/04-contestacao.md'), write('contestacao/parecer.md', 'parecer')])
        },
        say('parecer pronto')
      ]
    })
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    const main = talk.of('main')
    const lock = 'erro: a pasta contestacao/ é do avaliador 1, que trabalha em paralelo; chame aguardar_subagentes antes de ler ou gravar nela'
    expect(toolResults(main[2]!.turns).map((r) => r.content)).toEqual([lock, lock])
    expect(files.has('contestacao/nota.md')).toBe(false)
    expect(toolResults(talk.of('sub-1')[1]!.turns)[0]!.content).toContain('este avaliador grava só em contestacao/')
    expect(files.has('saida/04-contestacao.md')).toBe(false)
    expect(JSON.parse(toolResults(main[3]!.turns)[0]!.content).resultados[0]).toMatchObject({ indice: 1, texto: 'parecer pronto' })
    expect(toolResults(main[4]!.turns)[0]!.isError).toBeFalsy()
  })

  it('at most two work in parallel, gates run one at a time, a folder is its own, and the corpus is not anonymised meanwhile', async () => {
    const release = deferred()
    const talk = conversations({
      main: [
        callTools([
          evaluator('contestador', 'saida/'),
          ['abrir_subagente', { instrucoes: 'Portão', arquivos: [], funcao: 'portao', fase: 'F3', em_paralelo: true, pasta: 'portao/' }],
          rival,
          evaluator('contestador', 'contestacao/'),
          evaluator('guardiao', 'guardiao/'),
          ['anonimizar', { nomes: [{ texto: 'Maria', classe: 'PESSOA' }] }]
        ]),
        () => {
          release.resolve()
          return callTools([write('saida/03-temas-candidatos.md', 'meus temas')])
        },
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        async () => {
          await release.promise
          return rivalWork[0] as ModelReply
        },
        ...rivalWork.slice(1)
      ],
      'sub-2': [
        async () => {
          await release.promise
          return callTools([write('contestacao/parecer.md')])
        },
        say('ok')
      ]
    })
    const out = await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    const answers = toolResults(talk.of('main')[1]!.turns).map((r) => r.content)
    expect(answers[0]).toBe('erro: argumento inválido: pasta (uma pasta só deste avaliador, como contestacao-f4/)')
    expect(answers[1]).toBe('erro: em_paralelo vale só para rival, contestador, guardiao; portao roda um por vez')
    expect(JSON.parse(answers[2]!)).toMatchObject({ iniciado: true, indice: 1 })
    expect(JSON.parse(answers[3]!)).toMatchObject({ iniciado: true, indice: 2, pasta: 'contestacao/' })
    expect(answers[4]).toBe(`erro: ${PARALLEL_FULL}`)
    expect(answers[5]).toBe(`erro: ${ANONYMIZE_WHILE_OPEN}`)
    expect(vi.mocked(callRust).mock.calls.some(([m]) => m === 'ai.anonymize')).toBe(false)
    expect(JSON.parse(toolResults(talk.of('main')[3]!.turns)[0]!.content).resultados.map((r: any) => r.indice)).toEqual([1, 2])
  })

  it('the analysis does not end with an evaluator open: the program waits and hands its result over first', async () => {
    const release = deferred()
    const talk = conversations({
      main: [
        callTools([evaluator('guardiao', 'guardiao/')]),
        callTools([write('relatorio.md')]),
        () => {
          release.resolve()
          return say('fim')
        },
        say('fim, com o parecer do guardião')
      ],
      'sub-1': [
        async () => {
          await release.promise
          return callTools([write('guardiao/parecer.md')])
        },
        say('parecer do guardião pronto')
      ]
    })
    const out = await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    expect(out.text).toBe('fim, com o parecer do guardião')
    const told = userText(talk.of('main')[3]!.turns)
    expect(told).toContain(PARALLEL_DELIVERED)
    expect(told).toContain('parecer do guardião pronto')
  })

  it('a usage limit in an evaluator stops the main analyst too, and the evaluator stays open for a resumed run', async () => {
    const calling = deferred()
    const talk = conversations({
      // The main analyst's model call in flight is cut when the evaluator meets the limit.
      main: [
        callTools([evaluator('contestador', 'contestacao/')]),
        (turns, opts) => {
          calling.resolve()
          return untilAborted(turns, opts)
        }
      ],
      'sub-1': [
        async () => {
          await calling.promise
          return new LimitError('usage-limit')
        }
      ]
    })
    const h = makeHooks()
    const out = await runAgent(spec(), h.hooks, gatesPassed())
    expect(out.status).toBe('error')
    expect(out.cause).toBeInstanceOf(LimitError)
    expect(talk.of('main')).toHaveLength(2)
    const last = h.saves[h.saves.length - 1]!
    expect(last.parallel).toHaveLength(1)
    expect(last.parallel![0]!.done).toBeUndefined()
  })

  it('a pause with two evaluators open resumes each from its saved conversation, and no call is counted twice', async () => {
    const release = deferred()
    let stop: 'pause' | null = null
    const first = conversations({
      main: [
        callTools([rival, evaluator('contestador', 'contestacao/')]),
        () => {
          stop = 'pause'
          release.resolve()
          return callTools([read('corpus/d1.txt')])
        }
      ],
      'sub-1': [
        async () => {
          await release.promise
          return rivalWork[0] as ModelReply
        }
      ],
      'sub-2': [
        async () => {
          await release.promise
          return callTools([read('saida/03-temas-candidatos.md')])
        }
      ]
    })
    const h1 = makeHooks({ shouldStop: () => stop })
    const paused = await runAgent(spec(), h1.hooks, gatesPassed())
    expect(paused.status).toBe('paused')
    expect(paused.calls).toBe(first.log.length)
    const saved = h1.saves[h1.saves.length - 1]!
    expect(saved.parallel!.map((e) => [e.index, e.done])).toEqual([
      [1, undefined],
      [2, undefined]
    ])
    expect([...h1.snapshots.keys()].sort()).toEqual([1, 2])

    const second = conversations({
      main: [callTools([write('saida/03-temas-candidatos.md', 'meus temas')]), callTools([wait]), callTools([write('relatorio.md')]), say('fim')],
      'sub-1': rivalWork.slice(1),
      'sub-2': [callTools([write('contestacao/parecer.md')]), say('ok')]
    })
    const h2 = makeHooks({ resumeSubs: [...h1.snapshots.values()] })
    const done = await runAgent(spec(), h2.hooks, saved)
    expect(done.status).toBe('done')
    // Each evaluator went on from its saved conversation, with the read it had already done.
    for (const who of ['sub-1', 'sub-2']) {
      const firstTurns = second.of(who)[0]!.turns
      expect(firstTurns.length).toBeGreaterThan(1)
      expect(firstTurns.some((t) => t.role === 'tool')).toBe(true)
    }
    expect(done.calls).toBe(first.log.length + second.log.length)
  })

  it('a pause after an evaluator ended and before aguardar_subagentes keeps its result', async () => {
    const ended = deferred()
    let stop: 'pause' | null = null
    conversations({
      main: [
        callTools([evaluator('contestador', 'contestacao/')]),
        async () => {
          await ended.promise
          stop = 'pause'
          return callTools([read('corpus/d1.txt')])
        }
      ],
      'sub-1': [callTools([write('contestacao/parecer.md')]), say('parecer pronto')]
    })
    const h1 = makeHooks({
      shouldStop: () => stop,
      endSub: async (index) => {
        if (index === 1) ended.resolve()
      }
    })
    expect((await runAgent(spec(), h1.hooks, gatesPassed())).status).toBe('paused')
    const saved = h1.saves[h1.saves.length - 1]!
    expect(saved.parallel![0]!.done).toMatchObject({ indice: 1, texto: 'parecer pronto' })

    const second = conversations({ main: [callTools([wait]), callTools([write('relatorio.md')]), say('fim')] })
    expect((await runAgent(spec(), makeHooks().hooks, saved)).status).toBe('done')
    expect(JSON.parse(toolResults(second.of('main')[1]!.turns)[0]!.content).resultados[0]).toMatchObject({ indice: 1, texto: 'parecer pronto' })
  })

  it('the activities of two conversations reach the window with their numbers and no text', async () => {
    const release = deferred()
    conversations({
      main: [
        callTools([rival]),
        () => {
          release.resolve()
          return callTools([write('saida/03-temas-candidatos.md', 'meus temas')])
        },
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        async () => {
          await release.promise
          return rivalWork[0] as ModelReply
        },
        ...rivalWork.slice(1)
      ]
    })
    const h = makeHooks()
    await runAgent(spec(), h.hooks, gatesPassed())
    const lane = h.notes.filter((n) => n.lane === 1 && n.activity)
    expect(lane.length).toBeGreaterThan(0)
    expect(lane.every((n) => n.activity!.sub === 1)).toBe(true)
    expect(h.notes.some((n) => n.laneDone === 1)).toBe(true)
    const all = JSON.stringify(h.notes)
    for (const text of ['Lente: condições', 'fala um', 'temas do rival', 'meus temas']) expect(all).not.toContain(text)
  })

  it('a rival in parallel reads and closes every corpus block before it ends', async () => {
    files.set(BLOCKS_FILE, JSON.stringify({ bloco: 'B01', arquivo: 'd1.txt', linha_inicio: 1, linha_fim: 1, caracteres: 7 }) + '\n')
    const talk = conversations({
      main: [
        callTools([rival]),
        callTools([write('saida/03-temas-candidatos.md', 'meus temas')]),
        callTools([wait]),
        callTools([write('relatorio.md')]),
        say('fim')
      ],
      'sub-1': [
        ...rivalWork.slice(1, 3),
        say('terminei'),
        callTools([['ler_bloco', { bloco: 'B01' }]]),
        callTools([['fechar_bloco', { bloco: 'B01', fase: 'F2', decisao: 'codificado' }]]),
        say('agora sim')
      ]
    })
    const out = await runAgent(spec({ tools: [...spec().tools, ...blockTools], blocksAs: 'principal' }), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    expect(userText(talk.of('sub-1')[3]!.turns)).toContain('os blocos B01')
    expect(files.get('programa/blocos-estado.jsonl')).toContain('"conversa":"rival"')
    expect(JSON.parse(toolResults(talk.of('main')[3]!.turns)[0]!.content).resultados[0]).toMatchObject({ indice: 1, concluido: true })
  })
})
