import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { callRust } from '../../../src/helper/protocol'
import { agentDeps, runAgent, type AgentHooks, type AgentState } from '../../../src/helper/ai/agent'
import { anonymizeTool, fileTools } from '../../../src/helper/ai/tools'
import { callTools, say } from '../../../src/helper/ai/fake-provider'
import { LimitError } from '../../../src/helper/ai/providers/errors'
import type { ModelReply, ToolSpec, Turn } from '../../../src/helper/ai/providers/types'
import type { ProgressNote } from '../../../src/helper/ai/progress-detail'
import {
  ACR_COMMIT,
  ACR_VERSION,
  acDifferences,
  AC_PART_BYTES,
  partName,
  splitParts,
  classifyRun,
  codebookMd,
  parseAnswers,
  parseUnitCorpus,
  vote,
  type AcState,
  type UnitResult
} from '../../../src/helper/ai/ac'
import { pauseAll, resumeRun, settled, startRun, type RunSpec, type RunState } from '../../../src/helper/ai/run'
import { acRunFiles, acRunSpec, AC_UNIT_CUT, unitCorpus, type AcSpec } from '../../../src/renderer/labiia/ai/ac-run'
import type { AcCategory } from '../../../src/renderer/labiia/ai/ac-codebook'
import type { Paragraph } from '../../../src/renderer/labiia/ai/ac-units'
import { acOutgoing } from '../../../src/renderer/labiia/ai/outgoing'
import { Masker } from '../../../src/renderer/labiia/redaction/mask'

// The content analysis classifies every unit by majority over three
// independent calls, in batches, and the program writes its own table and
// report. The run's files are built with the window's own functions, so
// these tests also hold the two sides to the same contract.

let files: Map<string, string>
let order: string[]
let state: RunState | null

interface Req {
  system: string
  turns: Turn[]
  tools: ToolSpec[]
  sessionId: string
}

const CATEGORIES: AcCategory[] = [
  { ref: 'K1', name: 'Saúde', definition: 'fala de saúde', examplesPos: [], examplesNeg: [] },
  { ref: 'K2', name: 'Escola', definition: 'fala de escola', examplesPos: [], examplesNeg: [] },
  { ref: 'K3', name: 'Trabalho', definition: 'fala de trabalho', examplesPos: [], examplesNeg: [] }
]

function para(n: number, text = `parágrafo número ${n}`, over: Partial<Paragraph> = {}): Paragraph {
  return { unitId: `U${n}`, sourceGuid: 'g1', start: n * 100, end: n * 100 + 50, text, ...over }
}

function acSpec(over: Partial<AcSpec> = {}): AcSpec {
  return {
    question: 'O que dizem sobre a cidade?',
    mode: 'project',
    source: 'documents',
    documents: ['g1', 'g2'],
    codes: [],
    includeSubcodes: false,
    categoryCodes: [],
    multilabel: false,
    main: { service: 'openai', model: 'principal', effort: 'high' },
    anonymize: false,
    ...over
  } as AcSpec
}

/** Fills the analysis folder as the program does when the run starts. */
function prepare(spec: AcSpec, units: Paragraph[], id = 'ac1', categories = CATEGORIES): RunSpec {
  const { files: runFiles, manifest } = acRunFiles(spec, units, categories, { g1: 'Entrevista Ana.docx', g2: 'Relatório.pdf' })
  for (const f of runFiles) files.set(f.path, f.text)
  files.set('labiia-manifesto.json', JSON.stringify({ ...manifest, projectId: 'p1', id, kind: 'ac' }))
  return acRunSpec(spec, id, categories) as unknown as RunSpec
}

beforeEach(() => {
  files = new Map()
  order = []
  state = null
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
    switch (method) {
      case 'ai.tools.descriptions':
        return { auditar_analise: 'audita', anonimizar: 'anonimiza' }
      case 'ai.state.save':
        state = structuredClone(params.state)
        return {}
      case 'ai.state.load':
        return { state: structuredClone(state) }
      case 'ai.workspace.list':
        return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.read': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text, totalChars: text.length, nextOffset: null }
      }
      case 'ai.workspace.readAll': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.workspace.write':
        if (/^(programa|corpus|corpus-anonimizado)\//.test(params.path)) throw new Error('not-allowed')
        // The analysis folder's own limit per file.
        if (new TextEncoder().encode(params.text).length > 5 * 1024 * 1024) throw new Error('too-large')
        order.push(`write:${params.path}`)
        files.set(params.path, params.text)
        return {}
      case 'ai.anonymize': {
        const names: { texto: string }[] = params.nomes
        // As the program: every file of the corpus, with the same names.
        for (const [path, original] of [...files].filter(([p]) => p.startsWith('corpus/'))) {
          let text = original
          names.forEach((n, i) => (text = text.split(n.texto).join(`[PESSOA_${i + 1}]`)))
          files.set(path.replace('corpus/', 'corpus-anonimizado/'), text)
        }
        return { trocas: names.length }
      }
      default:
        throw new Error(`unknown-method: ${method}`)
    }
  })
})

afterEach(async () => {
  await pauseAll(50)
  await settled()
})

/** The units a classification request carries. */
function idsOf(req: Req): string[] {
  const last = req.turns[req.turns.length - 1] as { content?: unknown }
  if (typeof last.content !== 'string') return []
  return [...last.content.matchAll(/^Texto (U\d+):$/gm)].map((m) => m[1]!)
}

const NAMES = [
  { texto: 'Ana Souza', classe: 'PESSOA' },
  { texto: 'Bruno Lima', classe: 'PESSOA' },
  { texto: 'Dona Clara', classe: 'ORG' }
]

/** An anonymisation answer: the known names the chunk holds. */
function namesIn(req: Req): ModelReply {
  const text = (req.turns[0] as { content: string }).content
  return say(JSON.stringify(NAMES.filter((n) => text.includes(n.texto))))
}

const runOf = (req: Req): number => Number(/rodada(\d)/.exec(req.sessionId)?.[1] ?? 0)

function answer(entries: [string, string[], string?][]): ModelReply {
  return say(JSON.stringify(entries.map(([unidade, categorias, raciocinio]) => ({ unidade, categorias, raciocinio: raciocinio ?? `porque ${unidade}` }))))
}

/** Replaces the model with `fn`, recording every request. */
function respond(fn: (req: Req, ids: string[]) => ModelReply | Error): Req[] {
  const requests: Req[] = []
  agentDeps.complete = async (_model, system, turns, tools, opts) => {
    const req: Req = structuredClone({ system, turns, tools, sessionId: opts.sessionId })
    requests.push(req)
    order.push(`call:${opts.sessionId}`)
    const out = fn(req, idsOf(req))
    if (out instanceof Error) throw out
    return structuredClone(out)
  }
  return requests
}

function hooks(): AgentHooks & { saves: AgentState[] } {
  const saves: AgentState[] = []
  return {
    saves,
    save: async (s) => {
      saves.push(structuredClone(s))
    },
    shouldStop: () => null,
    progress: () => {}
  }
}

const results = (): UnitResult[] =>
  (files.get('classificacoes.jsonl') ?? '')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as UnitResult)

describe('content analysis results in parts', () => {
  it('part names keep the first file and number the rest', () => {
    expect([0, 1, 11].map((i) => partName('classificacoes.jsonl', i))).toEqual(['classificacoes.jsonl', 'classificacoes-002.jsonl', 'classificacoes-012.jsonl'])
    expect(splitParts(['aa\n', 'bb\n', 'cc\n'], 7, 'h\n')).toEqual(['h\naa\n', 'h\nbb\n', 'h\ncc\n'])
    expect(splitParts([], 10, 'h\n')).toEqual(['h\n'])
  })

  it('results over 5 MB are written in parts under the limit, and the run ends', async () => {
    const units = Array.from({ length: 300 }, (_, i) => para(i + 1))
    const spec = prepare(acSpec(), units)
    // Each justification is long enough that the results pass 5 MB.
    const long = 'justificativa longa. '.repeat(1000)
    let writes = 0
    const base = vi.mocked(callRust).getMockImplementation()!
    vi.mocked(callRust).mockImplementation(async (method: string, params: any) => {
      if (method === 'ai.workspace.write' && /^classificacoes/.test(params.path)) writes++
      return base(method, params)
    })
    respond((_req, ids) => answer(ids.map((id) => [id, ['K1'], long])))
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['done', undefined])
    const count = [...files.keys()].filter((p) => /^classificacoes(-\d{3})?\.jsonl$/.test(p)).length
    expect(count).toBeGreaterThan(1)
    const parts = Array.from({ length: count }, (_, i) => partName('classificacoes.jsonl', i))
    for (const p of parts) expect(new TextEncoder().encode(files.get(p)!).length).toBeLessThanOrEqual(AC_PART_BYTES)
    const all = parts.flatMap((p) => files.get(p)!.split('\n').filter(Boolean)).map((l) => JSON.parse(l) as UnitResult)
    expect(all.map((r) => r.unitId)).toEqual(units.map((u) => u.unitId))
    // The table is in parts too, each with its header.
    const tables = [...files.keys()].filter((p) => /^classificacoes(-\d{3})?\.csv$/.test(p)).sort()
    expect(tables.length).toBeGreaterThan(1)
    for (const p of tables) {
      expect(files.get(p)!.startsWith('documento,inicio,fim,categoria')).toBe(true)
      expect(new TextEncoder().encode(files.get(p)!).length).toBeLessThanOrEqual(AC_PART_BYTES)
    }
    // A batch rewrites only the parts it changed, not the whole results.
    expect(writes).toBeLessThan(15 + parts.length + tables.length + 3)
  })

  it('a resumed run reads every part and does not classify those units again', async () => {
    const units = Array.from({ length: 60 }, (_, i) => para(i + 1))
    const spec = prepare(acSpec(), units)
    const long = 'x'.repeat(100)
    respond((_req, ids) => answer(ids.map((id) => [id, ['K1'], long])))
    const first = await classifyRun(spec, hooks())
    expect(first.status).toBe('done')
    // As if the results had been written in two parts and the run stopped before the table.
    const lines = files.get('classificacoes.jsonl')!.split('\n').filter(Boolean)
    files.set('classificacoes.jsonl', lines.slice(0, 30).map((l) => l + '\n').join(''))
    files.set('classificacoes-002.jsonl', lines.slice(30).map((l) => l + '\n').join(''))
    const requests = respond(() => new Error('no call expected'))
    const resumed = await classifyRun(spec, hooks(), { turns: [], segment: 1, idle: 0, calls: 9, filesWritten: [], ac: { phase: 'classify', nextBatch: 3 } } as AcState)
    expect(resumed.status).toBe('done')
    expect(requests).toHaveLength(0)
    expect(files.get('classificacoes.csv')!.trim().split('\n')).toHaveLength(61)
  })
})

describe('content analysis progress', () => {
  it('every note names the step, and the classification counts the units done of all of them', async () => {
    const units = Array.from({ length: 45 }, (_, i) => para(i + 1))
    const spec = prepare(acSpec(), units)
    respond((_req, ids) => answer(ids.map((id) => [id, ['K1']])))
    const notes: ProgressNote[] = []
    const h = hooks()
    h.progress = (p) => notes.push(structuredClone(p))
    const result = await classifyRun(spec, h)
    expect(result.status).toBe('done')
    expect(notes.every((n) => typeof n.phase === 'string')).toBe(true)
    const classify = notes.filter((n) => n.phase === 'classify' && n.units)
    expect(classify[0]!.units).toEqual({ done: 0, total: 45 })
    // The count only grows, a batch at a time, up to every unit.
    const done = classify.map((n) => n.units!.done)
    expect(done).toEqual([...done].sort((a, b) => a - b))
    expect(notes.filter((n) => n.phase === 'write').at(-1)!.units).toEqual({ done: 45, total: 45 })
    expect(notes.some((n) => n.activity?.kind === 'classify')).toBe(true)
  })
})

describe('content analysis vote', () => {
  it('two of three wins with confidence 0.67 and three of three gives 1', () => {
    expect(vote([['K1'], ['K1'], ['K2']], false)).toEqual({ categories: ['K1'], confidence: 0.67, status: 'ok' })
    expect(vote([['K2'], ['K2'], ['K2']], false)).toEqual({ categories: ['K2'], confidence: 1, status: 'ok' })
  })

  it('three different answers give sem_maioria and no category', () => {
    expect(vote([['K1'], ['K2'], ['K3']], false)).toEqual({ categories: [], confidence: 0.33, status: 'sem_maioria' })
  })

  it('multilabel keeps categories present in at least two runs', () => {
    expect(vote([['K1', 'K2'], ['K1'], ['K2', 'K3']], true)).toEqual({ categories: ['K1', 'K2'], confidence: 0.67, status: 'ok' })
    expect(vote([['K1', 'K2'], ['K1', 'K2'], ['K1']], true)).toEqual({ categories: ['K1', 'K2'], confidence: 0.83, status: 'ok' })
    expect(vote([['K1'], ['K2'], ['K3']], true)).toMatchObject({ categories: [], status: 'sem_maioria' })
  })

  it('no category in two runs is an answer of its own, not a missing majority', () => {
    expect(vote([[], [], ['K1']], false)).toEqual({ categories: [], confidence: 0.67, status: 'sem_categoria' })
    expect(vote([[], [], []], true)).toEqual({ categories: [], confidence: 1, status: 'sem_categoria' })
    expect(vote([['K1'], [], ['K1']], false)).toEqual({ categories: ['K1'], confidence: 0.67, status: 'ok' })
    expect(vote([['K1'], [], ['K2']], false)).toMatchObject({ categories: [], status: 'sem_maioria' })
    // A run that failed does not count as "no category".
    expect(vote([[], null, null], false)).toMatchObject({ status: 'resposta_invalida' })
  })

  it('fewer than two valid runs is resposta_invalida', async () => {
    expect(vote([['K1'], null, null], false)).toMatchObject({ categories: [], status: 'resposta_invalida' })
    expect(vote([['K1'], null, ['K1']], false)).toEqual({ categories: ['K1'], confidence: 0.67, status: 'ok' })

    const spec = prepare(acSpec(), [para(1)])
    respond((req, ids) => (runOf(req) === 1 ? answer(ids.map((id) => [id, ['K1']])) : say('não sei')))
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['done', undefined])
    expect(results()).toEqual([
      { unitId: 'U1', categories: [], confidence: 0, reasoning: '', status: 'resposta_invalida', votes: [['K1'], [], []] }
    ])
  })
})

describe('content analysis run', () => {
  it('unit corpus is read back exactly as the window writes it', () => {
    const units = [
      { unitId: 'U1', text: 'primeira linha\n\nsegunda, depois de uma linha em branco' },
      { unitId: 'U2', text: '[U9]\n   [U3]\nfim' },
      { unitId: 'U3', text: 'última\n' }
    ]
    const back = parseUnitCorpus(unitCorpus(units))
    expect([...back.keys()]).toEqual(['U1', 'U2', 'U3'])
    expect(back.get('U1')).toBe(units[0]!.text)
    expect(back.get('U2')).toBe(units[1]!.text)
    expect(back.get('U3')).toBe('última\n')
  })

  it('a category outside the codebook makes that run invalid', async () => {
    expect([...parseAnswers('[{"unidade":"U1","categorias":["K9"]}]', ['U1'], new Set(['K1', 'K2']), false)]).toEqual([])
    expect(parseAnswers('```json\n[{"unidade":"U1","categorias":["k2"],"raciocinio":"r"}]\n```', ['U1'], new Set(['K1', 'K2']), false).get('U1')).toEqual({
      categories: ['K2'],
      reasoning: 'r'
    })

    const spec = prepare(acSpec(), [para(1)])
    const requests = respond((req, ids) => answer(ids.map((id) => [id, runOf(req) === 2 ? ['K9'] : ['K1']])))
    await classifyRun(spec, hooks())
    expect(results()[0]).toMatchObject({ unitId: 'U1', categories: ['K1'], confidence: 0.67, status: 'ok', votes: [['K1'], [], ['K1']] })
    // The invalid run was asked twice more before it was given up.
    expect(requests.filter((r) => runOf(r) === 2)).toHaveLength(3)
  })

  it('texts that fit no category cost no extra call and say so in the results', async () => {
    const spec = prepare(acSpec(), [para(1), para(2), para(3)])
    const requests = respond((_req, ids) => answer(ids.map((id) => [id, id === 'U2' ? [] : ['K1']])))
    await classifyRun(spec, hooks())
    expect(requests).toHaveLength(3)
    expect(results()[1]).toMatchObject({ unitId: 'U2', categories: [], confidence: 1, reasoning: 'porque U2', status: 'sem_categoria' })
    expect(files.get('classificacoes.csv')!.split('\n')[2]).toMatch(/,,1\.00,porque U2,sem_categoria$/)
    expect(files.get('relatorio.md')).toMatch(/\| sem_categoria \| 1 \|/)
  })

  it('answers already given are kept: only the missing units are asked again', async () => {
    const spec = prepare(acSpec(), [para(1), para(2), para(3)])
    const requests = respond((req, ids) => {
      // The first run's batch answer always leaves one unit out.
      if (runOf(req) === 1 && ids.length > 1) return answer(ids.slice(1).map((id) => [id, ['K1']]))
      return answer(ids.map((id) => [id, ['K1']]))
    })
    await classifyRun(spec, hooks())
    const first = requests.filter((r) => runOf(r) === 1)
    expect(first.map((r) => idsOf(r).length)).toEqual([3, 1])
    expect(idsOf(first[1]!)).toEqual(['U1'])
    expect(requests.filter((r) => runOf(r) !== 1)).toHaveLength(2)
    expect(results().map((r) => [r.unitId, r.status, r.confidence])).toEqual([
      ['U1', 'ok', 1],
      ['U2', 'ok', 1],
      ['U3', 'ok', 1]
    ])
  })

  it('units still missing after two more tries are asked one per call', async () => {
    const spec = prepare(acSpec(), [para(1), para(2), para(3)])
    const requests = respond((req, ids) => {
      if (runOf(req) === 1 && ids.length > 1) return answer(ids.filter((id) => id === 'U3').map((id) => [id, ['K1']]))
      return answer(ids.map((id) => [id, ['K1']]))
    })
    await classifyRun(spec, hooks())
    expect(requests.filter((r) => runOf(r) === 1).map((r) => idsOf(r))).toEqual([['U1', 'U2', 'U3'], ['U1', 'U2'], ['U1', 'U2'], ['U1'], ['U2']])
    expect(results().every((r) => r.status === 'ok' && r.confidence === 1)).toBe(true)
  })

  it('each batch is appended to the jsonl and resume starts at the next batch', async () => {
    const units = Array.from({ length: 45 }, (_, i) => para(i + 1))
    const spec = prepare(acSpec(), units)
    respond((req, ids) => (req.sessionId.includes('lote2-') ? new LimitError('openai: HTTP 429') : answer(ids.map((id) => [id, ['K2']]))))
    startRun(spec)
    await settled()
    expect(state!.status).toBe('limit')
    expect(results().map((r) => r.unitId)).toEqual(units.slice(0, 20).map((u) => u.unitId))
    expect((state!.main as AcState).ac).toMatchObject({ phase: 'classify', nextBatch: 1 })

    const requests = respond((_req, ids) => answer(ids.map((id) => [id, ['K2']])))
    await resumeRun('ac1')
    await settled()
    expect(state!.status).toBe('done')
    expect(requests.some((r) => r.sessionId.includes('lote1-'))).toBe(false)
    expect(requests.map((r) => idsOf(r).length)).toEqual([20, 20, 20, 5, 5, 5])
    const ids = results().map((r) => r.unitId)
    expect(ids).toEqual(units.map((u) => u.unitId))
    expect(files.get('classificacoes.csv')!.split('\n').filter(Boolean)).toHaveLength(46)
  })

  it('the three runs of a batch are separate conversations', async () => {
    const spec = prepare(acSpec(), [para(1), para(2)])
    const requests = respond((_req, ids) => answer(ids.map((id) => [id, ['K3']])))
    await classifyRun(spec, hooks())
    expect(requests).toHaveLength(3)
    for (const r of requests) {
      expect(r.turns).toHaveLength(1)
      expect(r.turns[0]!.role).toBe('user')
      expect(r.tools).toEqual([])
      expect(r.system).toContain('- K3, Trabalho: fala de trabalho')
    }
    expect(new Set(requests.map((r) => r.sessionId)).size).toBe(3)
  })

  it('a whole-document unit goes alone in its call and a cut one is named in the report', async () => {
    const long = 'palavra '.repeat(AC_UNIT_CUT / 4)
    const units = [para(1), para(2, 'um PDF inteiro sem linhas em branco', { sourceGuid: 'g2', whole: true }), para(3), para(4, long)]
    const spec = prepare(acSpec(), units)
    const requests = respond((_req, ids) => answer(ids.map((id) => [id, ['K1']])))
    await classifyRun(spec, hooks())
    const batches = [...new Set(requests.map((r) => idsOf(r).join(',')))]
    expect(batches.sort()).toEqual(['U1,U3,U4', 'U2'])
    const report = files.get('relatorio.md')!
    expect(report).toMatch(/U4 \(Entrevista Ana\.docx\): classificada pelo início do texto/)
    expect(report).not.toMatch(/U1 \(/)
    expect(report).toMatch(/Documentos analisados inteiros[\s\S]*- Relatório\.pdf/)
  })

  it('ai mode writes a valid codebook before classifying', async () => {
    const spec = prepare(acSpec({ mode: 'ai' }), Array.from({ length: 5 }, (_, i) => para(i + 1)))
    expect(spec.system).toContain('{{CATEGORIAS}}')
    expect(files.has('programa/livro-de-categorias.json')).toBe(false)
    const one = JSON.stringify([{ ref: 'K1', name: 'Única', definition: 'tudo' }])
    const three = JSON.stringify([
      { ref: 'A', name: 'Moradia', definition: 'fala de casa', examplesPos: ['parágrafo número 1'] },
      { ref: 'B', name: 'Transporte', definition: 'fala de ônibus' },
      { ref: 'C', name: 'Lazer', definition: 'fala de praça' }
    ])
    let agentReplies = 0
    const requests = respond((req, ids) => {
      if (req.sessionId.endsWith('-livro')) {
        agentReplies += 1
        const step = [callTools([['gravar_arquivo', { caminho: 'livro-de-categorias.json', texto: one }]]), say('pronto'),
          callTools([['gravar_arquivo', { caminho: 'livro-de-categorias.json', texto: three }]]), say('corrigido'),
          callTools([['gravar_arquivo', { caminho: 'livro-de-categorias.json', texto: three }]]), say('revisto')][agentReplies - 1]
        return step ?? new Error('script exhausted')
      }
      return answer(ids.map((id) => [id, ['K2']]))
    })
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['done', undefined])
    const agent = requests.filter((r) => r.sessionId.endsWith('-livro'))
    expect((agent[0]!.turns[0] as { content: string }).content).toContain('AMOSTRA')
    expect((agent[0]!.turns[0] as { content: string }).content).toContain('[U5]\nparágrafo número 5')
    // The one-category file went back with the reason, then the pilot came.
    expect(JSON.stringify(agent[2]!.turns)).toContain('não passou na conferência')
    expect(JSON.stringify(agent[4]!.turns)).toContain('piloto de 5 unidades')
    expect(requests.some((r) => r.sessionId.includes('piloto'))).toBe(true)
    const codebook = JSON.parse(files.get('livro-de-categorias.json')!) as AcCategory[]
    expect(codebook.map((c) => c.ref)).toEqual(['K1', 'K2', 'K3'])
    const firstBatch = order.findIndex((o) => o.startsWith('call:') && o.includes('lote1'))
    expect(order.lastIndexOf('write:livro-de-categorias.json')).toBeLessThan(firstBatch)
    const classify = requests.filter((r) => r.sessionId.includes('lote'))
    expect(classify).toHaveLength(3)
    expect(classify[0]!.system).toContain('- K2, Transporte: fala de ônibus')
    expect(classify[0]!.system).not.toContain('{{CATEGORIAS}}')
    expect(files.get('livro-de-categorias.md')).toContain('## K1. Moradia')
    expect(files.get('classificacoes.csv')).toContain(',Transporte,1.00,')
    // Every request counts once: the codebook conversation, the pilot and the batches.
    expect(files.get('relatorio.md')).toContain(`; ${requests.length} chamadas ao modelo`)
  })

  it('report states the acR version and the differences', async () => {
    const spec = prepare(acSpec(), [para(1), para(2)])
    respond((req, ids) => answer(ids.map((id) => [id, [runOf(req) === 3 ? 'K2' : 'K1']])))
    await classifyRun(spec, hooks())
    const report = files.get('relatorio.md')!
    expect(report).toContain(`acR ${ACR_VERSION}`)
    expect(report).toContain(ACR_COMMIT)
    expect(report).toContain('Anderson Henrique')
    for (const d of acDifferences()) expect(report).toContain(d)
    expect(report).toContain('openai / principal')
    expect(report).toMatch(/\| K1\. Saúde \| 2 \|/)
    expect(report).toMatch(/\| ok \| 2 \|/)
    const csv = files.get('classificacoes.csv')!.split('\n')
    expect(csv[0]).toBe('documento,inicio,fim,categoria,confianca,justificativa,status')
    expect(csv[1]).toBe('Entrevista Ana.docx,100,150,Saúde,0.67,porque U1,ok')
  })

  it('anonymized run sends the anonymized units', async () => {
    const spec = prepare(acSpec({ anonymize: true }), [para(1, 'Ana Souza mora perto do posto'), para(2, 'a escola fica longe')])
    const requests = respond((req, ids) => (req.sessionId.includes('-anonimizar') ? namesIn(req) : answer(ids.map((id) => [id, ['K1']]))))
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['done', undefined])
    const anonymizer = requests.filter((r) => r.sessionId.includes('-anonimizar'))
    expect(anonymizer).toHaveLength(1)
    expect(anonymizer[0]!.tools).toEqual([])
    expect(anonymizer[0]!.system).toContain('anonimiza')
    const sent = requests.filter((r) => r.sessionId.includes('lote'))
    expect(sent).toHaveLength(3)
    for (const r of sent) {
      expect(JSON.stringify(r.turns)).toContain('[PESSOA_1] mora perto do posto')
      expect(JSON.stringify(r.turns)).not.toContain('Ana Souza')
    }
    expect(files.get('relatorio.md')).not.toContain('Ana Souza')
    expect(files.get('relatorio.md')).toContain(`; ${requests.length} chamadas ao modelo`)
  })

  it('an anonymized run leaves the project codebook examples out of livro-de-categorias.md', async () => {
    const withExamples: AcCategory[] = CATEGORIES.map((c, i) =>
      i === 0 ? { ...c, examplesPos: ['Ana Souza foi ao posto'], examplesNeg: ['Bruno Lima foi à escola'] } : c
    )
    const run = async (anonymize: boolean): Promise<string> => {
      files = new Map()
      state = null
      const spec = prepare(acSpec({ anonymize }), [para(1, 'Ana Souza mora perto do posto'), para(2, 'a escola fica longe')])
      files.set('programa/livro-de-categorias.json', JSON.stringify(withExamples))
      respond((req, ids) => (req.sessionId.includes('-anonimizar') ? namesIn(req) : answer(ids.map((id) => [id, ['K1']]))))
      const result = await classifyRun(spec, hooks())
      expect([result.status, result.error]).toEqual(['done', undefined])
      return files.get('livro-de-categorias.md')!
    }
    const anonymized = await run(true)
    expect(anonymized).toContain('## K1. Saúde')
    expect(anonymized).toContain('fala de saúde')
    expect(anonymized).not.toContain('Ana Souza')
    expect(anonymized).not.toContain('Bruno Lima')
    expect(anonymized).not.toContain('Exemplos positivos')
    expect(anonymized).toContain('a análise foi anonimizada')
    // Without anonymisation the examples stay.
    const plain = await run(false)
    expect(plain).toContain('- "Ana Souza foi ao posto"')
    expect(plain).toContain('- "Bruno Lima foi à escola"')
    // The AI mode's examples come from the anonymised sample and stay.
    expect(codebookMd(withExamples, 'ai', true)).toContain('Exemplos positivos')
  })

  // The examples are passages of the documents: with anonymisation on, no
  // original name may leave the computer inside them.
  describe('examples of the project codebook in an anonymized run', () => {
    const withExamples: AcCategory[] = CATEGORIES.map((c, i) =>
      i === 0 ? { ...c, examplesPos: ['Bruno Lima foi ao posto de saúde'], examplesNeg: ['Dona Clara fechou a escola'] } : c
    )
    const units = [para(1, 'Ana Souza mora perto do posto')]
    const classify = (r: Req[]): Req[] => r.filter((q) => q.sessionId.includes('lote'))
    const reply = (req: Req, ids: string[]): ModelReply => (req.sessionId.includes('-anonimizar') ? namesIn(req) : answer(ids.map((id) => [id, ['K1']])))

    it('go out with the names replaced, though only the examples hold them', async () => {
      const spec = prepare(acSpec({ anonymize: true }), units, 'ac1', withExamples)
      expect(JSON.stringify(spec)).not.toContain('Bruno Lima')
      expect(files.get('programa/livro-de-categorias.json')).not.toContain('Bruno Lima')
      const requests = respond(reply)
      const result = await classifyRun(spec, hooks())
      expect([result.status, result.error]).toEqual(['done', undefined])
      expect(classify(requests)).toHaveLength(3)
      for (const r of classify(requests)) {
        expect(r.system).toMatch(/Exemplos positivos:\n {4}- "\[PESSOA_\d\] foi ao posto de saúde"/)
        expect(r.system).toMatch(/Exemplos negativos:\n {4}- "\[PESSOA_\d\] fechou a escola"/)
        expect(r.system).not.toMatch(/Bruno Lima|Dona Clara|Ana Souza|\{\{/)
      }
    })

    it('stay out when their anonymized copy is missing', async () => {
      const spec = prepare(acSpec({ anonymize: true }), units, 'ac1', withExamples)
      files.delete('corpus/E.txt')
      const requests = respond(reply)
      expect((await classifyRun(spec, hooks())).status).toBe('done')
      for (const r of classify(requests)) {
        expect(r.system).toContain('- K1, Saúde: fala de saúde')
        expect(r.system).not.toMatch(/Exemplos|Bruno Lima|\{\{/)
      }
    })

    it('stay out of a run started when the prompt still carried them as they are', async () => {
      const spec = prepare(acSpec({ anonymize: true }), units)
      const old = acRunSpec(acSpec({ anonymize: false }), 'ac1', withExamples)
      expect(old.system).toContain('Bruno Lima')
      const requests = respond(reply)
      const result = await classifyRun({ ...spec, system: old.system, ac: old.ac } as RunSpec, hooks())
      expect(result.status).toBe('done')
      for (const r of classify(requests)) {
        expect(r.system).toContain('- K1, Saúde: fala de saúde')
        expect(r.system).not.toMatch(/Exemplos|Bruno Lima|Dona Clara/)
      }
    })
  })

  it('a corpus split into several chunks ends with names from every chunk replaced', async () => {
    const units = [
      para(1, 'Ana Souza mora perto do posto de saúde do bairro'),
      para(2, 'Bruno Lima trabalha na fábrica desde muito cedo'),
      para(3, 'a escola Dona Clara fica longe da casa de todos')
    ]
    // A small context makes each unit a chunk of its own.
    const spec = prepare(acSpec({ anonymize: true, main: { service: 'openai', model: 'principal', effort: 'high', contextTokens: 60 } }), units)
    const requests = respond((req, ids) => (req.sessionId.includes('-anonimizar') ? namesIn(req) : answer(ids.map((id) => [id, ['K1']]))))
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['done', undefined])
    expect(requests.filter((r) => r.sessionId.includes('-anonimizar'))).toHaveLength(3)
    // The route is called once, with the merged list.
    const anonymizeCalls = vi.mocked(callRust).mock.calls.filter(([m]) => m === 'ai.anonymize')
    expect(anonymizeCalls).toHaveLength(1)
    expect((anonymizeCalls[0]![1] as { nomes: unknown[] }).nomes).toHaveLength(3)
    const sent = JSON.stringify(requests.filter((r) => r.sessionId.includes('lote')).map((r) => r.turns))
    for (const name of NAMES) expect(sent).not.toContain(name.texto)
  })

  it('a chunk whose answer stays unreadable stops the run and anonymizes nothing', async () => {
    const spec = prepare(acSpec({ anonymize: true }), [para(1, 'Ana Souza mora perto do posto')])
    const requests = respond(() => say('não consegui'))
    const result = await classifyRun(spec, hooks())
    expect([result.status, result.error]).toEqual(['error', 'anonymization-unreadable-answer'])
    expect(requests).toHaveLength(3)
    expect(vi.mocked(callRust).mock.calls.some(([m]) => m === 'ai.anonymize')).toBe(false)
    expect([...files.keys()].some((f) => f.startsWith('corpus-anonimizado/'))).toBe(false)
    expect(files.has('classificacoes.jsonl')).toBe(false)
  })

  it('an anonymization resume skips the chunks already answered', async () => {
    const units = [para(1, 'Ana Souza mora perto do posto de saúde'), para(2, 'Bruno Lima trabalha na fábrica desde cedo')]
    const spec = prepare(acSpec({ anonymize: true, main: { service: 'openai', model: 'principal', effort: 'high', contextTokens: 60 } }), units)
    const h = hooks()
    respond((req) => (req.sessionId.includes('-anonimizar2') ? new LimitError('openai: HTTP 429') : namesIn(req)))
    const stopped = await classifyRun(spec, h)
    expect(stopped.status).toBe('error')
    const saved = h.saves[h.saves.length - 1] as AcState
    expect(saved.ac).toMatchObject({ phase: 'anonymize', anonChunk: 1, anonNames: [{ texto: 'Ana Souza', classe: 'PESSOA' }] })
    expect(saved.calls).toBe(1)

    const requests = respond((req, ids) => (req.sessionId.includes('-anonimizar') ? namesIn(req) : answer(ids.map((id) => [id, ['K1']]))))
    const result = await classifyRun(spec, hooks(), saved)
    expect([result.status, result.error]).toEqual(['done', undefined])
    const anon = requests.filter((r) => r.sessionId.includes('-anonimizar'))
    expect(anon.map((r) => r.sessionId)).toEqual(['ac1-anonimizar2-t1'])
    const nomes = vi.mocked(callRust).mock.calls.find(([m]) => m === 'ai.anonymize')![1] as { nomes: { texto: string }[] }
    expect(nomes.nomes.map((n) => n.texto)).toEqual(['Ana Souza', 'Bruno Lima'])
    expect(result.calls).toBe(1 + requests.length)
  })
})

describe('agent tools', () => {
  it('a tool that was not offered is refused and writes nothing', async () => {
    const tools = [
      fileTools.find((t) => t.name === 'ler_arquivo')!,
      anonymizeTool({ auditar_analise: 'audita', anonimizar: 'anonimiza' })
    ]
    const requests = respond((req) =>
      req.turns.length === 1 ? callTools([['gravar_arquivo', { caminho: 'invadido.md', texto: 'Ana Souza' }]]) : say('feito')
    )
    const result = await runAgent(
      { runId: 'ac1', role: 'main', model: { service: 'openai', model: 'm', effort: 'high' }, system: 's', firstMessage: 'm', tools, doneFiles: [], sessionId: 'ac1' },
      hooks()
    )
    expect(result.status).toBe('done')
    expect(files.has('invadido.md')).toBe(false)
    expect(order).not.toContain('write:invadido.md')
    const toolTurn = requests[1]!.turns.find((t) => t.role === 'tool') as { results: { content: string; isError?: boolean }[] }
    expect(toolTurn.results[0]).toMatchObject({ content: 'erro: ferramenta não oferecida', isError: true })
  })
})

describe('what is masked never reaches the model', () => {
  it('no request of a whole run holds a sensitive passage or a term of the list', async () => {
    const secret = 'o prefeito recebe propina toda sexta-feira'
    const term = 'Joaquim Araújo'
    const text = `Todos sabem que ${secret}, disse ${term}.\n\n${term}\n\nO posto de saúde continua longe, e JOAQUIM ARAUJO reclama disso.`
    const data = {
      sources: [{ guid: 'g1', name: `Conversa com ${term}.txt`, sourceType: 'text' }],
      folders: [], tags: [], categories: [], tagMembers: {}, sourceFolder: {}, toolType: 'word-frequencies', theme: 'light',
      codes: [{ guid: 'k', name: `Saúde segundo ${term}`, isCodable: true, description: `Como a de que ${secret}.` }, { guid: 's', name: 'Sigilo', isCodable: true }],
      sourceContents: { g1: text },
      sourceSelections: {}
    } as never
    const at = [...text.slice(0, text.indexOf(secret))].length
    const masker = new Masker({
      codes: [{ guid: 'k', children: [] }, { guid: 's', children: [] }] as never,
      sources: [{ guid: 'g1', selections: [{ guid: 'x', startPosition: at, endPosition: at + [...secret].length, codings: [{ guid: 'y', codeGuid: 's' }] }] }] as never,
      redaction: { sensitiveCodeGuids: ['s'], terms: [{ text: term, replacement: '' }] }
    })
    const out = acOutgoing(data, acSpec({ question: `O que ${term} diz?`, documents: ['g1'], categoryCodes: ['k'], multilabel: true }), masker)
    // The paragraph that was only the name is not sent.
    expect(out.units).toHaveLength(2)
    const { files: runFiles, manifest } = acRunFiles(out.spec, out.units, out.categories, out.names)
    for (const f of runFiles) files.set(f.path, f.text)
    files.set('labiia-manifesto.json', JSON.stringify({ ...manifest, projectId: 'p1', id: 'ac9', kind: 'ac' }))
    const requests = respond((_req, ids) => answer(ids.map((id) => [id, ['K1']])))
    await startRun(acRunSpec(out.spec, 'ac9', out.categories) as unknown as RunSpec)
    await settled()
    expect(state!.status).toBe('done')
    expect(requests.length).toBeGreaterThan(0)
    const readable = [...files].filter(([path]) => path !== 'estado.json').map(([, content]) => content)
    const all = JSON.stringify([requests, readable]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    for (const hidden of ['joaquim', 'araujo', 'propina', 'prefeito recebe']) expect(all).not.toContain(hidden)
    expect(all).toContain('o posto de saude continua longe')
  })
})
