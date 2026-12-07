// The guided flow of the thematic analysis: the steps of the method the
// program can check are enforced by the program, so a run does not depend on
// the model remembering them. An analysis created before the flow (no
// `flow`) keeps the rules it started under.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { agentDeps, runAgent, type AgentHooks, type AgentSpec, type AgentState } from '../../../src/helper/ai/agent'
import {
  RIVAL_WRITES_ONLY,
  atrTools,
  blockTools,
  corpusFolderOf,
  fileTools,
  mayWriteIn,
  subagentTool,
  type ToolDescriptions
} from '../../../src/helper/ai/tools'
import { BLOCKS_FILE } from '../../../src/helper/ai/blocks'
import { closestPart } from '../../../src/helper/ai/near-match'
import { callTools, fakeProvider, say, type FakeStep } from '../../../src/helper/ai/fake-provider'
import { RIVAL_MAP, gateResultOf, phaseOfFile } from '../../../src/helper/ai/flow'
import type { ModelConfig, Turn } from '../../../src/helper/ai/providers/types'

const descriptions: ToolDescriptions = { auditar_analise: 'audita', anonimizar: 'anonimiza' }
const MAIN_MODEL: ModelConfig = { service: 'openai', model: 'principal', effort: 'high' }

let files: Map<string, string>
let rustCalls: { method: string; params: any }[]

beforeEach(() => {
  files = new Map([
    ['corpus/d1.txt', 'fala um'],
    ['skill/SKILL.md', 'instruções da skill']
  ])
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
        if (/^(skill|corpus|programa)\//i.test(params.path)) throw new Error('read-only')
        files.set(params.path, params.text)
        return {}
      case 'ai.workspace.readAll': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.subagents.append':
      case 'ai.calls.append':
        return {}
      case 'ai.program.write':
        files.set(params.path, params.text)
        return {}
      case 'ai.atr.auditar':
        files.set(params.output, '{}')
        return { exit_code: 1, resumo: { erros: 1, alertas: 0, codigos: { E10: 1 }, problemas: [{ codigo: 'E10', ref: 'saida/02-codigos.md:3' }] } }
      case 'ai.atr.verificar_citacoes':
        files.set(params.output, '{"status":"verified_exact"}\n')
        return { exit_code: 0, linhas: 1, resumo: { verified_exact: 1 } }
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
    tools: [...fileTools, ...atrTools(descriptions), subagentTool],
    doneFiles: ['relatorio.md'],
    sessionId: 'sessao-1',
    flow: 2,
    ...over
  }
}

function makeHooks(over: Partial<AgentHooks> = {}): { hooks: AgentHooks; saves: AgentState[] } {
  const saves: AgentState[] = []
  return {
    hooks: {
      save: async (state) => {
        saves.push(structuredClone(state))
      },
      shouldStop: () => null,
      progress: () => {},
      ...over
    },
    saves
  }
}

function script(steps: FakeStep[]) {
  const fake = fakeProvider(steps)
  agentDeps.complete = fake.complete
  return fake
}

type Call = [string, Record<string, unknown>]
const write = (caminho: string, texto = 'conteúdo'): Call => ['gravar_arquivo', { caminho, texto }]
const read = (caminho: string): Call => ['ler_arquivo', { caminho }]
const lastTurn = (turns: Turn[]): Turn => turns[turns.length - 1]!
const results = (turns: Turn[]) => (lastTurn(turns) as Extract<Turn, { role: 'tool' }>).results
const userText = (turns: Turn[]): string => {
  const turn = lastTurn(turns)
  return turn.role === 'user' ? turn.content : ''
}
const opening = (fake: ReturnType<typeof script>, i: number): string => (fake.requests[i]!.turns[0] as { content: string }).content

/** A main conversation at its start, with the gates of F0 to F5 already
 *  passed, for the rules that are not about the order of phases. */
const gatesPassed = (): AgentState => ({
  turns: [{ role: 'user', content: 'pedido inicial' }],
  segment: 0,
  idle: 0,
  calls: 0,
  filesWritten: [],
  flow: { gates: Object.fromEntries(['F0', 'F1', 'F2', 'F3', 'F4', 'F5'].map((f) => [f, { resultado: 'PASS' as const }])) }
})

const rival = (extra: Record<string, unknown> = {}): Call => [
  'abrir_subagente',
  {
    instrucoes: 'Analista rival\nLente: condições e normas.',
    arquivos: ['corpus/d1.txt'],
    funcao: 'rival',
    fase: 'F2',
    entrega: ['rival/evidencias.jsonl', 'rival/03-temas-candidatos.md'],
    ...extra
  }
]
const checkRivalQuotes: Call = [
  'verificar_citacoes',
  { modo: 'verificar', input: 'rival/citacoes.jsonl', base: 'corpus', output: 'rival/verificacao-citacoes.jsonl' }
]
const rivalWork: Call[] = [
  write('rival/evidencias.jsonl', '{}'),
  write('rival/citacoes.jsonl', '{}'),
  write('rival/03-temas-candidatos.md', 'temas')
]

describe('guided flow: the rival checks its own quotations and writes only in rival/', () => {
  it('the rival checks its quotations against the corpus folder it was given a document of', async () => {
    const fake = script([
      callTools([rival()]),
      callTools([read('corpus/d1.txt')]),
      callTools(rivalWork),
      callTools([checkRivalQuotes]),
      say('terminei'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(results(fake.requests[4]!.turns)[0]!.isError).toBeFalsy()
    expect(rustCalls.some((c) => c.method === 'ai.atr.verificar_citacoes' && c.params.base === 'corpus')).toBe(true)
    expect(files.has('rival/verificacao-citacoes.jsonl')).toBe(true)
  })

  it('the rival is told its quotation check is a delivery, and cannot end without it', async () => {
    // Without an evidence record the program has nothing to check for it, so the check is missing.
    const fake = script([
      callTools([rival()]),
      callTools([read('corpus/d1.txt')]),
      callTools(rivalWork.slice(1)),
      say('terminei'),
      callTools([checkRivalQuotes]),
      say('agora sim'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const first = opening(fake, 1)
    expect(first).toContain('Você grava só em rival/')
    expect(first).toContain('output rival/verificacao-citacoes.jsonl')
    expect(first).toContain('- rival/verificacao-citacoes.jsonl')
    expect(userText(fake.requests[4]!.turns)).toContain('rival/verificacao-citacoes.jsonl. Continue')
  })

  it('the rival cannot write among the main analyst files, by any tool', async () => {
    const fake = script([
      callTools([rival({ entrega: ['saida/rival.md', 'rival/03-temas-candidatos.md'] })]),
      callTools([
        read('corpus/d1.txt'),
        write('saida/03-temas-candidatos.md', 'temas do rival'),
        ['acrescentar_arquivo', { caminho: 'evidencias.jsonl', texto: '{}' }],
        write('rival/../saida/x.md'),
        ['verificar_citacoes', { modo: 'verificar', input: 'corpus/d1.txt', base: 'corpus', output: 'verificacao-citacoes.jsonl' }]
      ]),
      callTools(rivalWork),
      callTools([checkRivalQuotes]),
      say('terminei'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    const answers = results(fake.requests[2]!.turns)
    expect(answers[0]!.isError).toBeFalsy()
    for (const answer of answers.slice(1)) expect(answer.content).toBe(`erro: ${RIVAL_WRITES_ONLY}`)
    expect(files.has('saida/03-temas-candidatos.md')).toBe(false)
    expect(files.has('evidencias.jsonl')).toBe(false)
    // A delivery asked outside rival/ could never be written: it is not asked of the rival.
    expect(opening(fake, 1)).not.toContain('- saida/rival.md')
  })

  it('an evaluator given no corpus document cannot check quotations against the corpus folder', async () => {
    files.set('saida/02-codigos.md', 'códigos')
    const fake = script([
      callTools([
        ['abrir_subagente', { instrucoes: 'Contestador', arquivos: ['saida/02-codigos.md'], funcao: 'contestador', fase: 'F4', entrega: ['saida/contestacao.md'] }]
      ]),
      callTools([['verificar_citacoes', { modo: 'verificar', input: 'saida/02-codigos.md', base: 'corpus', output: 'saida/v.jsonl' }]]),
      callTools([write('saida/contestacao.md', 'contestação')]),
      say('avaliado'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(results(fake.requests[2]!.turns)[0]!.content).toBe('erro: not-allowed-for-subagent')
  })

  it('without the guided flow the rival keeps the rules it started under', async () => {
    const fake = script([
      callTools([rival({ entrega: ['saida/rival.md'] })]),
      callTools([read('corpus/d1.txt'), write('saida/rival.md', 'temas')]),
      say('terminei'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec({ flow: undefined }), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(files.get('saida/rival.md')).toBe('temas')
    expect(opening(fake, 1)).not.toContain('Você grava só em rival/')
  })
})

describe('guided flow: the main analyst and the rival stay apart until F4', () => {
  const rivalDone: FakeStep[] = [
    callTools([rival()]),
    callTools([read('corpus/d1.txt')]),
    callTools(rivalWork),
    callTools([checkRivalQuotes]),
    say('TEXTO-DO-RIVAL com os temas dele')
  ]

  it('the rival returns only that it finished and the files it wrote, never its text', async () => {
    const fake = script([...rivalDone, callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    const back = results(fake.requests[5]!.turns)[0]!.content
    expect(back).not.toContain('TEXTO-DO-RIVAL')
    expect(JSON.parse(back)).toEqual({
      concluido: true,
      // Writing its evidence record makes the program check its quotations at once.
      arquivos_gravados: ['rival/evidencias.jsonl', 'rival/citacoes.jsonl', 'rival/verificacao-citacoes.jsonl', 'rival/03-temas-candidatos.md'],
      aviso: 'O mapa rival só é comparado em F4.'
    })
  })

  it('the main analyst cannot open the rival files, by any tool or through an evaluator, before its own candidate themes', async () => {
    const fake = script([
      ...rivalDone,
      callTools([
        read('rival/03-temas-candidatos.md'),
        ['editar_arquivo', { caminho: 'rival/03-temas-candidatos.md', trocas: [{ trecho_atual: 'temas', novo_trecho: 'x' }] }],
        ['auditar_analise', { subcomando: 'integridade', registro: 'rival/evidencias.jsonl', output: 'a.json' }],
        ['abrir_subagente', { instrucoes: 'Portão', arquivos: ['rival/03-temas-candidatos.md'], funcao: 'portao', fase: 'F2' }]
      ]),
      callTools([write('saida/03-temas-candidatos.md', 'meus temas')]),
      callTools([read('rival/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(out.status).toBe('done')
    for (const answer of results(fake.requests[6]!.turns)) {
      expect(answer.content).toBe('erro: o mapa rival só é lido depois que você gravar saida/03-temas-candidatos.md')
    }
    expect(files.get('rival/03-temas-candidatos.md')).toBe('temas')
    expect(JSON.parse(results(fake.requests[8]!.turns)[0]!.content).texto).toBe('temas')
  })

  it('the challenge (saida/04) is not started before the rival map is read to the end', async () => {
    files.set('saida/03-temas-candidatos.md', 'meus temas')
    files.set(RIVAL_MAP, 'temas do rival')
    const fake = script([
      callTools([write('saida/04-contestacao.md', 'contestação')]),
      callTools([read(RIVAL_MAP)]),
      callTools([write('saida/04-contestacao.md', 'contestação')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(results(fake.requests[1]!.turns)[0]!.content).toBe(`erro: leia ${RIVAL_MAP} inteiro antes de gravar a contestação (saida/04)`)
    expect(results(fake.requests[3]!.turns)[0]!.isError).toBeFalsy()
    expect(files.get('saida/04-contestacao.md')).toBe('contestação')
  })

  it('without a rival map the challenge is not held back', async () => {
    files.set('saida/03-temas-candidatos.md', 'meus temas')
    const fake = script([callTools([write('saida/04-contestacao.md', 'c')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(results(fake.requests[1]!.turns)[0]!.isError).toBeFalsy()
  })

  it('the program writes the trail of the separation, with paths and no text, and keeps it across a pause', async () => {
    const { hooks, saves } = makeHooks()
    script([
      ...rivalDone,
      callTools([read('rival/03-temas-candidatos.md')]),
      callTools([write('saida/03-temas-candidatos.md', 'meus temas')]),
      callTools([read('rival/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), hooks, gatesPassed())
    const trail = files.get('programa/trilha-independencia.md')!
    expect(trail).toContain('rival aberto (avaliador 1); recebeu: corpus/d1.txt')
    expect(trail).toContain('rival terminou (avaliador 1); devolvido ao principal: só a conclusão, sem o texto final')
    expect(trail).toContain('recusado: ler_arquivo em rival/03-temas-candidatos.md antes de saida/03')
    expect(trail).toContain('o analista principal gravou os próprios temas candidatos: saida/03-temas-candidatos.md')
    expect(trail).toContain('primeira abertura de arquivo do rival pelo analista principal: rival/03-temas-candidatos.md')
    expect(trail).not.toContain('TEXTO-DO-RIVAL')
    expect(trail).not.toContain('meus temas')
    // The order shows the rival map was opened only after the main themes.
    expect(trail.indexOf('gravou os próprios temas')).toBeLessThan(trail.indexOf('primeira abertura'))
    expect(saves[saves.length - 1]!.flow!.trail).toHaveLength(5)
  })

  it('a run paused after the rival keeps the trail and the lock when it resumes', async () => {
    const first = script(rivalDone)
    const { hooks, saves } = makeHooks({ shouldStop: () => (first.requests.length >= 5 ? 'pause' : null) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    files.delete('programa/trilha-independencia.md')
    const fake = script([callTools([read(RIVAL_MAP)]), callTools([write('relatorio.md')]), say('fim')])
    const out = await runAgent(spec(), makeHooks().hooks, saves[saves.length - 1])
    expect(out.status).toBe('done')
    expect(results(fake.requests[1]!.turns)[0]!.content).toContain('o mapa rival só é lido depois')
    const trail = files.get('programa/trilha-independencia.md')!
    expect(trail).toContain('rival aberto (avaliador 1)')
    expect(trail).toContain('recusado: ler_arquivo em rival/03-temas-candidatos.md antes de saida/03')
  })

  it('without the guided flow the rival text comes back and its files are open at any time', async () => {
    const fake = script([
      callTools([rival({ entrega: ['rival/03-temas-candidatos.md'] })]),
      callTools([read('corpus/d1.txt'), write('rival/03-temas-candidatos.md', 'temas')]),
      say('TEXTO-DO-RIVAL'),
      callTools([read('rival/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec({ flow: undefined }), makeHooks().hooks)
    expect(JSON.parse(results(fake.requests[3]!.turns)[0]!.content).texto).toBe('TEXTO-DO-RIVAL')
    expect(results(fake.requests[4]!.turns)[0]!.isError).toBeFalsy()
    expect(files.has('programa/trilha-independencia.md')).toBe(false)
  })
})

describe('guided flow: a gate before each phase, and one correction after a FAIL', () => {
  const gate = (fase: string, resultado: string, extra: Record<string, unknown> = {}): FakeStep[] => [
    callTools([['abrir_subagente', { instrucoes: `Portão ${fase}`, arquivos: [], funcao: 'portao', fase, entrega: [`saida/portao-${fase}.md`], ...extra }]]),
    callTools([write(`saida/portao-${fase}.md`, `${resultado}\n# Portão ${fase}\nparecer`)]),
    say('avaliado')
  ]
  const ok = (fake: ReturnType<typeof script>, i: number) => expect(results(fake.requests[i]!.turns)[0]!.isError).toBeFalsy()
  const answer = (fake: ReturnType<typeof script>, i: number) => results(fake.requests[i]!.turns)[0]!.content

  beforeEach(() => {
    files.set('saida/00-constituicao.md', 'F0')
    files.set('saida/01-familiarizacao.md', 'F1')
    files.set('saida/02-codigos.md', 'F2')
  })

  it('the first file of a phase waits for the gate of the phase before it, and a PASS lets it through', async () => {
    const fake = script([
      callTools([write('saida/03-temas-candidatos.md')]),
      ...gate('F2', 'resultado: PASS'),
      callTools([write('saida/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(answer(fake, 1)).toBe('erro: abra o portão de F2 (funcao portao, fase F2) antes de começar F3')
    ok(fake, 5)
  })

  it('after a FAIL the next phase waits until the report is read and the correction is written, then goes on even with FAIL', async () => {
    const fake = script([
      ...gate('F2', 'resultado: FAIL'),
      callTools([write('saida/03-temas-candidatos.md')]),
      callTools([read('saida/portao-F2.md')]),
      callTools([write('saida/03-temas-candidatos.md')]),
      callTools([write('saida/correcoes-F2.md', 'corrigi o código C3')]),
      callTools([write('saida/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    expect(answer(fake, 4)).toBe('erro: o portão de F2 deu FAIL: leia saida/portao-F2.md inteiro antes de começar F3')
    expect(answer(fake, 6)).toContain('o portão de F2 deu FAIL: grave saida/correcoes-F2.md com o que corrigiu')
    ok(fake, 8)
  })

  it('a report whose first lines say neither PASS nor FAIL counts as FAIL, so it is read', async () => {
    const fake = script([
      ...gate('F2', 'Parecer sem resultado'),
      callTools([write('saida/03-temas-candidatos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const { hooks, saves } = makeHooks()
    await runAgent(spec(), hooks)
    expect(answer(fake, 4)).toContain('o resultado do portão de F2 não pôde ser lido')
    expect(answer(fake, 4)).toContain('leia saida/portao-F2.md inteiro')
    expect(saves[saves.length - 1]!.flow!.gates).toEqual({ F2: { resultado: 'ilegivel', arquivo: 'saida/portao-F2.md' } })
  })

  it('a file of an earlier phase is still edited, rewritten and added to after the next gate', async () => {
    files.set('saida/03-temas-candidatos.md', 'F3')
    const fake = script([
      callTools([
        write('saida/02-codigos.md', 'F2 revisto'),
        ['acrescentar_arquivo', { caminho: 'saida/01-familiarizacao.md', texto: ' mais' }],
        ['editar_arquivo', { caminho: 'saida/00-constituicao.md', trocas: [{ trecho_atual: 'F0', novo_trecho: 'F0 revisto' }] }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    for (const r of results(fake.requests[1]!.turns)) expect(r.isError).toBeFalsy()
    expect(files.get('saida/02-codigos.md')).toBe('F2 revisto')
  })

  it('the gates are kept across a pause', async () => {
    const first = script([...gate('F2', 'resultado: PASS')])
    const { hooks, saves } = makeHooks({ shouldStop: () => (first.requests.length >= 3 ? 'pause' : null) })
    expect((await runAgent(spec(), hooks)).status).toBe('paused')
    const fake = script([callTools([write('saida/03-temas-candidatos.md')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, saves[saves.length - 1])
    ok(fake, 1)
  })

  it('the report and the dossier (06, 07) wait for the gate of F5', async () => {
    const fake = script([callTools([write('saida/06-relatorio.md')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks)
    expect(answer(fake, 1)).toBe('erro: abra o portão de F5 (funcao portao, fase F5) antes de começar F6')
  })

  it('without the guided flow phases are written in any order', async () => {
    const fake = script([callTools([write('saida/05-x.md')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec({ flow: undefined }), makeHooks().hooks)
    ok(fake, 1)
  })
})

describe('guided flow: the corpus in blocks, read and closed one at a time in F1, F2 and F4', () => {
  const blockSpec = (over: Partial<AgentSpec> = {}) => spec({ tools: [...spec().tools, ...blockTools], blocksAs: 'principal', ...over })
  const readBlock = (bloco: string): Call => ['ler_bloco', { bloco }]
  const close = (bloco: string, fase: string, decisao: string, razao?: string): Call => [
    'fechar_bloco',
    { bloco, fase, decisao, ...(razao ? { razao } : {}) }
  ]
  const answer = (fake: ReturnType<typeof script>, i: number, k = 0) => results(fake.requests[i]!.turns)[k]!

  beforeEach(() => {
    files.set('corpus/d1.txt', 'linha um\nlinha dois\nlinha três')
    files.set('corpus/d2.txt', 'outra fala')
    files.set(
      BLOCKS_FILE,
      [
        { bloco: 'B01', arquivo: 'd1.txt', linha_inicio: 2, linha_fim: 3, caracteres: 21 },
        { bloco: 'B02', arquivo: 'd2.txt', linha_inicio: 1, linha_fim: 1, caracteres: 10 }
      ]
        .map((b) => JSON.stringify(b))
        .join('\n') + '\n'
    )
  })

  it('reads a block with its lines, and always sends its text, however many times it is read', async () => {
    const fake = script([callTools([readBlock('B01')]), callTools([readBlock('b01')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const first = JSON.parse(answer(fake, 1).content)
    expect(first).toEqual({ bloco: 'B01', arquivo: 'corpus/d1.txt', linhas: '2–3', total_blocos: 2, texto: 'linha dois\nlinha três' })
    expect(JSON.parse(answer(fake, 2).content).texto).toBe('linha dois\nlinha três')
  })

  it('reads the anonymised copy when the corpus was anonymised', async () => {
    files.set('corpus-anonimizado/d1.txt', 'linha um\n[PESSOA_1] dois\nlinha três')
    const fake = script([callTools([readBlock('B01')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(blockSpec({ corpusHidden: true }), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 1).content)).toMatchObject({ arquivo: 'corpus-anonimizado/d1.txt', texto: '[PESSOA_1] dois\nlinha três' })
  })

  it('a block is closed only after a fresh read, with a decision of its phase and a reason where one is needed', async () => {
    const fake = script([
      callTools([close('B01', 'F1', 'lido')]),
      callTools([readBlock('B01'), close('B01', 'F1', 'codificado'), close('B01', 'F2', 'sem_material'), close('B01', 'F9', 'lido')]),
      callTools([close('B01', 'F1', 'lido')]),
      callTools([close('B01', 'F2', 'codificado')]),
      callTools([readBlock('B01'), close('B01', 'F2', 'sem_material', 'só cumprimentos')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(answer(fake, 1).content).toBe('erro: leia o bloco B01 com ler_bloco nesta fase antes de fechá-lo')
    expect(answer(fake, 2, 1).content).toBe('erro: argumento inválido: decisao (em F1, use lido)')
    expect(answer(fake, 2, 2).content).toBe('erro: sem_material exige razao: diga por que o bloco B01 fica assim')
    expect(answer(fake, 2, 3).content).toBe('erro: argumento inválido: fase (use F1, F2 ou F4)')
    expect(JSON.parse(answer(fake, 3).content)).toMatchObject({ fechado: 'B01', fase: 'F1', faltam_nesta_fase: 1, proximos: ['B02'] })
    // F2 needs the block read again.
    expect(answer(fake, 4).content).toBe('erro: leia o bloco B01 com ler_bloco nesta fase antes de fechá-lo')
    expect(answer(fake, 5, 1).isError).toBeFalsy()
    const record = files.get('programa/blocos-estado.jsonl')!.trim().split('\n').map((l) => JSON.parse(l))
    expect(record).toEqual([
      expect.objectContaining({ bloco: 'B01', fase: 'F1', decisao: 'lido', conversa: 'principal' }),
      expect.objectContaining({ bloco: 'B01', fase: 'F2', decisao: 'sem_material', razao: 'só cumprimentos', conversa: 'principal' })
    ])
  })

  it('the first file of F1, F2 and F4 waits until every block is closed in that phase', async () => {
    const fake = script([
      callTools([readBlock('B01'), close('B01', 'F1', 'lido')]),
      callTools([write('saida/01-familiarizacao.md')]),
      callTools([readBlock('B02'), close('B02', 'F1', 'lido')]),
      callTools([write('saida/01-familiarizacao.md'), write('saida/02-codigos.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(answer(fake, 2).content).toBe(
      'erro: feche todos os blocos em F1 antes de gravar saida/01-familiarizacao.md: faltam B02. Leia cada um com ler_bloco e registre a decisão com fechar_bloco'
    )
    expect(answer(fake, 4, 0).isError).toBeFalsy()
    expect(answer(fake, 4, 1).content).toContain('feche todos os blocos em F2 antes de gravar saida/02-codigos.md: faltam B01, B02')
  })

  it('the closed blocks are kept across a pause', async () => {
    const first = script([callTools([readBlock('B01'), close('B01', 'F1', 'lido')])])
    const { hooks, saves } = makeHooks({ shouldStop: () => (first.requests.length >= 1 ? 'pause' : null) })
    expect((await runAgent(blockSpec(), hooks, gatesPassed())).status).toBe('paused')
    const fake = script([
      callTools([readBlock('B02'), close('B02', 'F1', 'lido')]),
      callTools([write('saida/01-familiarizacao.md')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, saves[saves.length - 1])
    expect(answer(fake, 2).isError).toBeFalsy()
  })

  it('the rival reads and closes its own blocks in F2, and cannot end with a block open', async () => {
    const fake = script([
      callTools([rival({ arquivos: ['corpus/d1.txt', 'corpus/d2.txt'] })]),
      callTools([readBlock('B01'), close('B01', 'F2', 'codificado')]),
      callTools(rivalWork),
      callTools([checkRivalQuotes]),
      say('terminei'),
      callTools([readBlock('B02'), close('B02', 'F2', 'sem_material', 'fala sem relação com a pergunta')]),
      say('agora sim'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    const out = await runAgent(blockSpec(), makeHooks().hooks)
    expect(out.status).toBe('done')
    expect(fake.requests[1]!.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['ler_bloco', 'fechar_bloco']))
    expect(userText(fake.requests[5]!.turns)).toContain('falta ler: os blocos B02 (leia cada um com ler_bloco e feche-o em F2 com fechar_bloco)')
    expect(opening(fake, 1)).toContain('bloco a bloco, com ler_bloco')
    const record = files.get('programa/blocos-estado.jsonl')!.trim().split('\n').map((l) => JSON.parse(l))
    expect(record.map((r) => [r.bloco, r.conversa])).toEqual([
      ['B01', 'rival'],
      ['B02', 'rival']
    ])
  })

  it('the rival is sent back to quotations the check did not find, at most twice, before it may end', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method !== 'ai.atr.verificar_citacoes') return base(method, params)
      files.set(params.output, '{"citation_id":"RQ1","status":"not_found"}\n{"citation_id":"RQ2","status":"verified_exact"}\n')
      return { exit_code: 1, linhas: 2, resumo: { not_found: 1, verified_exact: 1 } }
    })
    const fake = script([
      callTools([rival({ arquivos: ['corpus/d1.txt', 'corpus/d2.txt'] })]),
      callTools([readBlock('B01'), close('B01', 'F2', 'codificado'), readBlock('B02'), close('B02', 'F2', 'sem_material', 'fora da pergunta')]),
      callTools([write('rival/evidencias.jsonl', '{}'), write('rival/03-temas-candidatos.md', 'temas')]),
      say('terminei'),
      say('ainda não deu'),
      say('retirei o que não deu'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    expect((await runAgent(blockSpec(), makeHooks().hooks)).status).toBe('done')
    const asked = userText(fake.requests[4]!.turns)
    expect(asked).toContain('Antes de terminar, resolva as citações que a conferência não achou no corpus.')
    expect(asked).toContain('RQ1 (not_found).')
    expect(asked).not.toContain('RQ2')
    expect(userText(fake.requests[5]!.turns)).toContain('RQ1 (not_found).')
    // The third end is accepted: what is left is the rival's to report.
    expect(JSON.parse(results(fake.requests[6]!.turns)[0]!.content)).toMatchObject({ concluido: true })
  })

  it('the rival answers only for the blocks of the files it was given', async () => {
    const fake = script([
      callTools([rival()]),
      callTools([readBlock('B01'), close('B01', 'F2', 'codificado'), readBlock('B02')]),
      callTools(rivalWork),
      callTools([checkRivalQuotes]),
      say('terminei'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    expect((await runAgent(blockSpec(), makeHooks().hooks)).status).toBe('done')
    expect(results(fake.requests[2]!.turns)[2]!.content).toBe('erro: not-allowed-for-subagent')
  })

  it('an evaluator other than the rival has no block tools', async () => {
    const fake = script([
      callTools([['abrir_subagente', { instrucoes: 'Portão', arquivos: [], funcao: 'portao', fase: 'F2', entrega: ['saida/portao-F2.md'] }]]),
      callTools([write('saida/portao-F2.md', 'resultado: PASS')]),
      say('avaliado'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks)
    expect(fake.requests[1]!.tools.map((t) => t.name)).not.toContain('ler_bloco')
  })
})

describe('guided flow: one call per block, with the program recording and checking', () => {
  const blockSpec = (over: Partial<AgentSpec> = {}) => spec({ tools: [...spec().tools, ...blockTools], blocksAs: 'principal', ...over })
  const readBlock = (bloco: string): Call => ['ler_bloco', { bloco }]
  const answer = (fake: ReturnType<typeof script>, i: number, k = 0) => results(fake.requests[i]!.turns)[k]!
  const excerpt = { tipo: 'excerto', id: 'Q001', fonte: 'F01', forma: 'literal', texto: 'linha dois', localizador: 'linha 2' }
  const code = { tipo: 'codigo', id: 'C01', nome: 'falas sobre a urna' }

  beforeEach(() => {
    files.set('corpus/d1.txt', 'linha um\nlinha dois\nlinha três')
    files.set('corpus/d2.txt', 'outra fala')
    files.set(
      BLOCKS_FILE,
      [
        { bloco: 'B01', arquivo: 'd1.txt', linha_inicio: 2, linha_fim: 3, caracteres: 21 },
        { bloco: 'B02', arquivo: 'd2.txt', linha_inicio: 1, linha_fim: 1, caracteres: 10 }
      ]
        .map((b) => JSON.stringify(b))
        .join('\n') + '\n'
    )
  })

  it('a block closed in F2 with its evidence lines is recorded, its quotations checked and the block closed, in one call', async () => {
    files.set('evidencias.jsonl', '{"tipo":"fonte","id":"F01"}')
    const fake = script([
      callTools([readBlock('B01')]),
      callTools([['fechar_bloco', { bloco: 'B01', fase: 'F2', decisao: 'codificado', registros: [excerpt, code] }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const reply = JSON.parse(answer(fake, 2).content)
    expect(reply).toMatchObject({ fechado: 'B01', fase: 'F2', decisao: 'codificado', registros_gravados: 2, conferencia: { resumo: { verified_exact: 1 } } })
    // The lines go in after the record's last line, each on its own line.
    expect(files.get('evidencias.jsonl')).toBe(`{"tipo":"fonte","id":"F01"}\n${JSON.stringify(excerpt)}\n${JSON.stringify(code)}\n`)
    const extract = rustCalls.find((c) => c.method === 'ai.atr.auditar')!.params
    expect(extract).toMatchObject({ subcomando: 'citacoes', registro: 'evidencias.jsonl', output: 'citacoes.jsonl' })
    const check = rustCalls.find((c) => c.method === 'ai.atr.verificar_citacoes')!.params
    expect(check).toMatchObject({ modo: 'verificar', input: 'citacoes.jsonl', base: 'corpus', output: 'verificacao-citacoes.jsonl' })
    expect(files.get('programa/blocos-estado.jsonl')).toContain('"decisao":"codificado"')
  })

  it('evidence lines that are not records are refused and the block stays open', async () => {
    const fake = script([
      callTools([readBlock('B01')]),
      callTools([['fechar_bloco', { bloco: 'B01', fase: 'F2', decisao: 'codificado', registros: [excerpt, { texto: 'sem tipo' }] }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(answer(fake, 2).content).toBe(
      'erro: argumento inválido: registros[1] (cada linha é um objeto com "tipo", no formato do registro de evidências da skill)'
    )
    expect(files.has('evidencias.jsonl')).toBe(false)
    expect(files.has('programa/blocos-estado.jsonl')).toBe(false)
  })

  it('a closed block keeps its file and lines in the conversation and loses its text; an open one keeps it', async () => {
    const fake = script([
      callTools([readBlock('B01'), readBlock('B02')]),
      callTools([['fechar_bloco', { bloco: 'B01', fase: 'F1', decisao: 'lido' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const reads = (fake.requests[2]!.turns[2] as Extract<Turn, { role: 'tool' }>).results
    expect(JSON.parse(reads[0]!.content)).toEqual({
      bloco: 'B01',
      arquivo: 'corpus/d1.txt',
      linhas: '2–3',
      total_blocos: 2,
      texto_omitido: 'texto omitido da conversa depois que o bloco foi fechado; releia com ler_bloco se precisar'
    })
    expect(JSON.parse(reads[1]!.content).texto).toBe('outra fala')
  })

  it('an audit asked again with no file changed gets the short answer, and runs again once a file changed', async () => {
    const audit: Call = ['auditar_analise', { subcomando: 'integridade', registro: 'evidencias.jsonl', output: 'auditoria.json' }]
    const fake = script([callTools([audit]), callTools([audit]), callTools([write('notas.md')]), callTools([audit]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 2).content)).toMatchObject({
      sem_mudanca: true,
      aviso: 'nenhum arquivo mudou desde a última execução com estes mesmos argumentos; o resultado anterior continua valendo',
      resultado_anterior: { exit_code: 1 }
    })
    expect(rustCalls.filter((c) => c.method === 'ai.atr.auditar')).toHaveLength(2)
    expect(JSON.parse(answer(fake, 4).content)).not.toHaveProperty('sem_mudanca')
  })

  it('an analysis created before the guided flow runs every audit it asks for', async () => {
    const audit: Call = ['auditar_analise', { subcomando: 'integridade', registro: 'evidencias.jsonl', output: 'auditoria.json' }]
    script([callTools([audit]), callTools([audit]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec({ flow: undefined }), makeHooks().hooks)
    expect(rustCalls.filter((c) => c.method === 'ai.atr.auditar')).toHaveLength(2)
  })

  it('a quotation found word for word at another line is corrected by the program in the record, and checked again', async () => {
    files.set('evidencias.jsonl', '{"tipo":"fonte","id":"F01","arquivo":"d1.txt"}\n')
    const base = vi.mocked(callRust).getMockImplementation()!
    let checks = 0
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method !== 'ai.atr.verificar_citacoes') return base(method, params)
      checks += 1
      const row =
        checks === 1
          ? { citation_id: 'Q001', source: 'd1.txt', status: 'relocalizado', relocated_source: 'd1.txt', relocated_locator: 'linha 2', candidate_exact: 'linha dois' }
          : { citation_id: 'Q001', source: 'd1.txt', status: 'verified_exact' }
      files.set(params.output, JSON.stringify(row) + '\n')
      return { exit_code: checks === 1 ? 1 : 0, linhas: 1, resumo: { [row.status]: 1 } }
    })
    const wrong = { ...excerpt, texto: 'linha  dois', localizador: 'linha 9' }
    const fake = script([
      callTools([readBlock('B01')]),
      callTools([['fechar_bloco', { bloco: 'B01', fase: 'F2', decisao: 'codificado', registros: [wrong, code] }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 2).content).conferencia).toMatchObject({ resumo: { verified_exact: 1 }, corrigidas_pelo_programa: ['Q001'] })
    const lines = files.get('evidencias.jsonl')!.trim().split('\n').map((l) => JSON.parse(l))
    expect(lines[1]).toEqual({ ...excerpt, texto: 'linha dois', localizador: 'linha 2' })
    // The other lines are left as they were.
    expect(lines[0]).toEqual({ tipo: 'fonte', id: 'F01', arquivo: 'd1.txt' })
    expect(lines[2]).toEqual(code)
    expect(checks).toBe(2)
  })

  it('evidence lines the analyst adds itself come back with the quotation check', async () => {
    const fake = script([
      callTools([['acrescentar_arquivo', { caminho: 'evidencias.jsonl', texto: JSON.stringify(excerpt) + '\n' }]]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 1).content)).toMatchObject({ acrescentado: 'evidencias.jsonl', conferencia_automatica: { linhas: 1 } })
  })
})

describe('guided flow: the gates see what their phase must account for', () => {
  const blockSpec = (over: Partial<AgentSpec> = {}) => spec({ tools: [...spec().tools, ...blockTools], blocksAs: 'principal', ...over })
  const gateOpen = (fase: string, extra: Record<string, unknown> = {}): Call => [
    'abrir_subagente',
    { instrucoes: `Portão ${fase}`, arquivos: ['saida/02-codigos.md'], funcao: 'portao', fase, entrega: [`saida/portao-${fase}.md`], ...extra }
  ]
  const gateRun = (fase: string, resultado = 'resultado: PASS'): FakeStep[] => [
    callTools([write(`saida/portao-${fase}.md`, resultado)]),
    say('avaliado')
  ]

  beforeEach(() => {
    files.set('corpus/d1.txt', 'linha um\nlinha dois\nlinha três')
    files.set('corpus/d2.txt', 'outra fala')
    files.set('saida/02-codigos.md', 'códigos')
    files.set(
      BLOCKS_FILE,
      [
        { bloco: 'B01', arquivo: 'd1.txt', linha_inicio: 1, linha_fim: 2, caracteres: 19 },
        { bloco: 'B02', arquivo: 'd1.txt', linha_inicio: 3, linha_fim: 3, caracteres: 11 },
        { bloco: 'B03', arquivo: 'd2.txt', linha_inicio: 1, linha_fim: 1, caracteres: 10 }
      ]
        .map((b) => JSON.stringify(b))
        .join('\n') + '\n'
    )
    files.set(
      'programa/blocos-estado.jsonl',
      [
        { bloco: 'B01', fase: 'F2', decisao: 'codificado', conversa: 'principal' },
        { bloco: 'B02', fase: 'F2', decisao: 'sem_material', razao: 'RAZAO-DO-MODELO', conversa: 'principal' },
        { bloco: 'B03', fase: 'F2', decisao: 'codificado', conversa: 'rival' }
      ]
        .map((b) => JSON.stringify(b))
        .join('\n') + '\n'
    )
    files.set(
      'verificacao-citacoes.jsonl',
      [
        { citation_id: 'Q1', status: 'verified_exact', source: 'corpus/d1.txt', computed_locators: ['linha 2'], declared_locator: 'linha 2' },
        { citation_id: 'Q2', status: 'not_found', source: 'corpus/d2.txt', computed_locators: [], declared_locator: 'linha 1' }
      ]
        .map((b) => JSON.stringify(b))
        .join('\n') + '\n'
    )
  })

  it('the F2 gate gets the corpus, the blocks and the coverage map, and is told how to use the map', async () => {
    const fake = script([callTools([gateOpen('F2')]), ...gateRun('F2'), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const first = opening(fake, 1)
    for (const f of ['saida/02-codigos.md', 'corpus/d1.txt', 'corpus/d2.txt', BLOCKS_FILE, 'programa/blocos-estado.jsonl', 'programa/cobertura.md']) {
      expect(first).toContain(`- ${f}`)
    }
    expect(first).toContain('use esse mapa para julgar se todo o material relevante')
  })

  it('the coverage map counts verified quotations per block, from the main analyst only, with no text', async () => {
    script([callTools([gateOpen('F3')]), ...gateRun('F3'), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const map = files.get('programa/cobertura.md')!
    expect(map).toContain('| B01 | d1.txt | 1–2 | codificado | 1 |')
    expect(map).toContain('| B02 | d1.txt | 3–3 | sem_material | 0 |')
    // The rival's decision is not the main analyst's.
    expect(map).toContain('| B03 | d2.txt | 1–1 | — | 0 |')
    expect(map).toContain('Maior sequência de blocos sem excerto verificado: B02–B03 (2 blocos).')
    expect(map).not.toContain('RAZAO-DO-MODELO')
    expect(map).not.toContain('linha dois')
  })

  it('a directed review gets the earlier report and the correction', async () => {
    const fake = script([
      callTools([gateOpen('F3')]),
      ...gateRun('F3', 'resultado: FAIL'),
      callTools([write('saida/correcoes-F3.md', 'corrigi')]),
      callTools([gateOpen('F3', { revisao_dirigida: true, entrega: ['saida/portao-F3-reavaliacao.md'] })]),
      callTools([write('saida/portao-F3-reavaliacao.md', 'resultado: PASS')]),
      say('avaliado'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    const second = opening(fake, 5)
    expect(second).toContain('- saida/portao-F3.md')
    expect(second).toContain('- saida/correcoes-F3.md')
  })

  it('the F4 gate gets the rival map only once the main analyst has its own themes', async () => {
    files.set(RIVAL_MAP, 'temas do rival')
    const fake = script([callTools([gateOpen('F4')]), ...gateRun('F4'), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(blockSpec(), makeHooks().hooks, gatesPassed())
    expect(opening(fake, 1)).not.toContain(`- ${RIVAL_MAP}`)
    expect(opening(fake, 1)).toContain('- programa/blocos-estado.jsonl')
  })

  it('without the guided flow a gate gets only what it was given', async () => {
    const fake = script([callTools([gateOpen('F2')]), ...gateRun('F2'), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec({ flow: undefined }), makeHooks().hooks)
    expect(opening(fake, 1)).not.toContain('corpus/d1.txt')
    expect(files.has('programa/cobertura.md')).toBe(false)
  })
})

describe('guided flow: less paperwork for the model', () => {
  const answer = (fake: ReturnType<typeof script>, i: number, k = 0) => results(fake.requests[i]!.turns)[k]!

  it('a phase file written by the main analyst comes back with the integrity audit, run with the standard files that exist', async () => {
    files.set('evidencias.jsonl', '{}')
    files.set('verificacao-citacoes.jsonl', '{}')
    files.set('skill/templates/t.md', 'modelo')
    const fake = script([
      callTools([write('saida/02-codigos.md', 'códigos'), write('notas.md', 'notas')]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 1, 0).content)).toEqual({
      gravado: 'saida/02-codigos.md',
      auditoria_automatica: { erros: 1, alertas: 0, codigos: { E10: 1 }, problemas: [{ codigo: 'E10', ref: 'saida/02-codigos.md:3' }] }
    })
    // A file outside the phases is not audited.
    expect(JSON.parse(answer(fake, 1, 1).content)).toEqual({ gravado: 'notas.md' })
    const audit = rustCalls.filter((c) => c.method === 'ai.atr.auditar')
    expect(audit).toHaveLength(1)
    expect(audit[0]!.params).toEqual({
      id: 'run1',
      subcomando: 'integridade',
      registro: 'evidencias.jsonl',
      verificacao: 'verificacao-citacoes.jsonl',
      saida: 'saida',
      templates: 'skill/templates',
      output: 'auditoria-integridade.json'
    })
  })

  it('without the evidence record yet, a phase file is written with no audit', async () => {
    const fake = script([callTools([write('saida/00-constituicao.md', 'F0')]), callTools([write('relatorio.md')]), say('fim')])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(JSON.parse(answer(fake, 1).content)).toEqual({ gravado: 'saida/00-constituicao.md' })
  })

  it('a failed edit says where the closest part of the file is and what it says', async () => {
    files.set('saida/02-codigos.md', 'linha um\nO código  “C3” reúne   falas sobre a urna.\nfim')
    const fake = script([
      callTools([
        ['editar_arquivo', { caminho: 'saida/02-codigos.md', trocas: [{ trecho_atual: 'O código "C3" reúne falas', novo_trecho: 'x' }] }]
      ]),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks, gatesPassed())
    expect(answer(fake, 1).content).toBe(
      'erro: troca 1: trecho_atual não encontrado; nada foi gravado. O trecho mais parecido do arquivo, na linha 2, é:\nO código  “C3” reúne   falas'
    )
  })

  it('the program writes the dossier figures when an evaluator ends, with numbers and names and no corpus text', async () => {
    files.set('subagentes.jsonl', '')
    files.set('verificacao-citacoes.jsonl', '{"status":"verified_exact"}\n{"status":"not_found"}\n')
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.subagents.append') files.set('subagentes.jsonl', (files.get('subagentes.jsonl') ?? '') + JSON.stringify(params.line) + '\n')
      return base(method, params)
    })
    script([
      callTools([['abrir_subagente', { instrucoes: 'INSTRUCAO-SECRETA\nPortão', arquivos: [], funcao: 'portao', fase: 'F2', entrega: ['saida/portao-F2.md'] }]]),
      callTools([write('saida/portao-F2.md', 'resultado: FAIL\nPARECER-DO-AVALIADOR')]),
      say('avaliado'),
      callTools([write('relatorio.md')]),
      say('fim')
    ])
    await runAgent(spec(), makeHooks().hooks)
    const data = files.get('programa/dados-do-dossie.md')!
    expect(data).toContain('| 1 | portao | F2 | openai/principal (alto) |')
    expect(data).toContain('| F2 | FAIL | saida/portao-F2.md | não |')
    expect(data).toContain('- verificacao-citacoes.jsonl: verified_exact 1, not_found 1')
    expect(data).not.toContain('INSTRUCAO-SECRETA')
    expect(data).not.toContain('PARECER-DO-AVALIADOR')
  })
})

describe('the closest part of a file', () => {
  it('finds the same words with other spaces or quotes, and a near copy by its trigrams', () => {
    expect(closestPart('a\nb  "c"  d', 'b “c” d')).toEqual({ trecho: 'b  "c"  d', linha: 2 })
    const near = closestPart('primeira linha\nos eleitores desconfiam da urna eletrônica\nfim', 'os eleitores desconfiam das urnas eletrônicas')
    expect(near?.linha).toBe(2)
    expect(near?.trecho).toContain('desconfiam da urna')
    expect(closestPart('nada a ver aqui', 'zzzz qqqq wwww')).toBeNull()
  })

  it('sends back at most 300 characters', () => {
    const long = 'palavra '.repeat(100)
    expect(closestPart(long, long.replace(/ /g, '  '))!.trecho.length).toBe(300)
  })
})

describe('gate reports and phase files', () => {
  it('reads the result from the first lines, in any case and with bold', () => {
    expect(gateResultOf('resultado: PASS\n# x')).toBe('PASS')
    expect(gateResultOf('# Portão\nResultado: **fail**')).toBe('FAIL')
    expect(gateResultOf('a\nb\nc\nd\ne\nresultado: PASS')).toBeNull()
    expect(gateResultOf('sem resultado')).toBeNull()
  })

  it('numbers phase files by their prefix, with 06 and 07 in F6', () => {
    expect(phaseOfFile('saida/00-constituicao.md')).toBe(0)
    expect(phaseOfFile('saida/04-contestacao.md')).toBe(4)
    expect(phaseOfFile('saida/07-dossie.md')).toBe(6)
    expect(phaseOfFile('saida/portao-F2.md')).toBeNull()
    expect(phaseOfFile('saida/correcoes-F2.md')).toBeNull()
    expect(phaseOfFile('rival/03-temas-candidatos.md')).toBeNull()
  })
})

describe('write and read limits', () => {
  it('a folder root allows the files under it, case-blind, and nothing that leaves it', () => {
    const root = ['rival/', 'subagentes/notas-de-continuidade-2.md']
    expect(mayWriteIn('rival/a.md', root)).toBe(true)
    expect(mayWriteIn('Rival/sub/a.md', root)).toBe(true)
    expect(mayWriteIn('subagentes/notas-de-continuidade-2.md', root)).toBe(true)
    expect(mayWriteIn('subagentes/notas-de-continuidade-3.md', root)).toBe(false)
    expect(mayWriteIn('rival/', root)).toBe(false)
    expect(mayWriteIn('rival/../saida/a.md', root)).toBe(false)
    expect(mayWriteIn('rivalx/a.md', root)).toBe(false)
    expect(mayWriteIn('saida/a.md', undefined)).toBe(true)
  })

  it('only the corpus folders count as a quotation base, and only with a document of the evaluator in them', () => {
    expect(corpusFolderOf('corpus', ['corpus/d1.txt'])).toBe(true)
    expect(corpusFolderOf('corpus/', ['corpus/d1.txt'])).toBe(true)
    expect(corpusFolderOf('corpus-anonimizado', ['corpus-anonimizado/d1.txt'])).toBe(true)
    expect(corpusFolderOf('corpus', ['corpus-anonimizado/d1.txt'])).toBe(false)
    expect(corpusFolderOf('saida', ['saida/a.md'])).toBe(false)
    expect(corpusFolderOf('corpus', ['corpus/sub/d1.txt'])).toBe(false)
  })
})
