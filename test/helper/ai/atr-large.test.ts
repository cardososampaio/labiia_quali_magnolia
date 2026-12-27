import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { registroCabe } from '../../../src/helper/ai/atr-conduzida/codificacao'
import type { Cx } from '../../../src/helper/ai/atr-conduzida/contexto'
import { distribuir, EM_LOTES_DESDE } from '../../../src/helper/ai/atr-conduzida/distribuicao'
import { f1Texto, type F1 } from '../../../src/helper/ai/atr-conduzida/f0f1'
import { Leitor, Problemas } from '../../../src/helper/ai/atr-conduzida/leitor'
import { CONTEXTO_MAX, Passos, type EstadoConduzido } from '../../../src/helper/ai/atr-conduzida/pedido'
import { textosParaCorrigir } from '../../../src/helper/ai/atr-conduzida/portao'
import { Registro } from '../../../src/helper/ai/atr-conduzida/registro'
import { esquecidos } from '../../../src/helper/ai/atr-conduzida/temas'
import type { AgentHooks } from '../../../src/helper/ai/agent'
import { asking, contextOf, reportedContext } from '../../../src/helper/ai/hosted/apps'

// A study of many long texts: a request that would pass what the model reads
// at once gets shorter and says so; it never stops the analysis.

afterEach(() => vi.restoreAllMocks())

const relatorio = (janelas: Record<string, [lido: number, janela: number]>): string =>
  JSON.stringify({ is_error: false, modelUsage: Object.fromEntries(Object.entries(janelas).map(([m, [inputTokens, contextWindow]]) => [m, { inputTokens, contextWindow }])) })

describe('the context of the model in Claude Code', () => {
  it('is the one of the model that did the conversation', () => {
    expect(reportedContext(relatorio({ pequeno: [10, 200_000], principal: [9000, 1_000_000] }))).toBe(1_000_000)
    expect(reportedContext('{"is_error":false,"result":"OK"}')).toBeNull()
    expect(reportedContext('sem relatório')).toBeNull()
  })

  it('is asked without anything of the project, and an app that fails leaves the usual size', async () => {
    vi.spyOn(asking, 'appPath').mockResolvedValue('claude.exe')
    const run = vi.spyOn(asking, 'runApp').mockResolvedValue({ code: 0, out: relatorio({ haiku: [5, 1_000_000] }) })
    expect(await contextOf('claude-code', 'haiku')).toBe(1_000_000)
    const [, args, o] = run.mock.calls[0]!
    expect(args).toEqual(expect.arrayContaining(['--model', 'haiku', '--strict-mcp-config', '--no-session-persistence']))
    expect(o.stdin).toBe('Answer only OK.')
    run.mockResolvedValue({ code: 1, out: '' })
    expect(await contextOf('claude-code', 'haiku')).toBeNull()
    expect(await contextOf('antigravity', 'gemini')).toBeNull()
  })

  it('is asked once per analysis and sizes the requests, up to a limit that leaves room for the answer', async () => {
    vi.spyOn(asking, 'appPath').mockResolvedValue('claude.exe')
    const run = vi.spyOn(asking, 'runApp').mockResolvedValue({ code: 0, out: relatorio({ haiku: [5, 1_000_000] }) })
    const estado = {} as EstadoConduzido
    const m = { service: 'claude-code' as const, model: 'haiku', effort: 'max' as const }
    const novo = (): Passos => new Passos({ runId: 'r', principal: m, avaliador: m, hooks: {} as AgentHooks, estado })
    const antes = novo().cabem('principal')
    await novo().conhecerContextos()
    await novo().conhecerContextos()
    expect(run).toHaveBeenCalledTimes(1)
    expect(novo().cabem('principal')).toBeCloseTo((antes * CONTEXTO_MAX) / 200_000, -1)
  })
})

function registro(codigos: number): Registro {
  const reg = new Registro()
  reg.novaFonte('D001.txt', 'fala_primaria')
  for (let i = 0; i < codigos; i++) {
    const e = reg.novoExcerto({ arquivo: 'D001.txt', bloco: 'B001', localizador: `linha ${i + 1}`, contexto: '', texto: `PALAVRAS-${i} ${'fala '.repeat(40)}`, falante: '', provocacao: '', forma: 'literal' } as unknown as Parameters<Registro['novoExcerto']>[0])
    reg.novoCodigo({ rotulo: `código ${i}`, nota: 'a nota do código '.repeat(3), excertos: [e.id] })
  }
  return reg
}
const cxCom = (cabem: number, reg = registro(0)): Cx => ({ reg, avisos: [], blocos: [], passos: { cabem: () => cabem } }) as unknown as Cx

describe('texts that do not fit', () => {
  it('the record loses the words of the excerpts, except those of the theme in hand, and then the notes', () => {
    const reg = registro(20)
    const foco = [reg.ativos[3]!.id]
    const cx = cxCom(1_000_000, reg)
    expect(registroCabe(cx, 'principal', reg, 0, false, foco)).toContain('PALAVRAS-7')
    expect(cx.avisos).toEqual([])
    const menor = registroCabe(cxCom(4500, reg), 'principal', reg, 0, false, foco)
    expect(menor).toContain('PALAVRAS-3 ')
    expect(menor).not.toContain('PALAVRAS-7')
    const apertado = cxCom(1000, reg)
    const nomes = registroCabe(apertado, 'principal', reg, 0, false, foco)
    expect(nomes).not.toMatch(/PALAVRAS|a nota do código/)
    for (const c of reg.ativos) expect(nomes).toContain(c.rotulo)
    expect(apertado.avisos.join()).toContain('só com o nome dos códigos')
  })

  it('a correction gets first the texts the evaluation names', () => {
    const textos = { diferencas: 'x'.repeat(100), memo_B001: 'x'.repeat(500), memo_B002: 'x'.repeat(400), memo_B010: 'x'.repeat(500) }
    expect(textosParaCorrigir(textos, 'nada', 5000)).toBe(textos)
    expect(Object.keys(textosParaCorrigir(textos, 'O memo de B010 é raso.', 700))).toEqual(['diferencas', 'memo_B010'])
  })
})

describe('a document read in parts', () => {
  it('appears once in the familiarisation, with every account of it and each memo once', () => {
    const cx = cxCom(1e6)
    cx.blocos = ['B001', 'B002'].map((bloco, i) => ({ bloco, arquivo: 'D001.txt', linha_inicio: i * 10 + 1, linha_fim: i * 10 + 10, caracteres: 10 }))
    const f1: F1 = {
      memos: { B001: 'MEMO-UM', B002: 'MEMO-DOIS' },
      documentos: ['PRIMEIRA-PARTE', 'SEGUNDA-PARTE'].map((movimento) => ({ arquivo: 'D001.txt', producao: 'entrevista', movimento })),
      textos: {},
      residuos: []
    }
    const t = f1Texto(cx, f1)
    for (const uma of ['### D001.txt', 'PRIMEIRA-PARTE', 'SEGUNDA-PARTE', 'MEMO-UM', 'MEMO-DOIS']) expect(t.split(uma).length - 1, uma).toBe(1)
    expect(f1Texto(cx, f1, false)).not.toContain('MEMO-UM')
  })
})

describe('codes the analyst says nothing about', () => {
  it('many are sent back; a few, after the last try, stay out of the map with that said', () => {
    const reg = registro(100)
    const p = new Problemas()
    const l = Leitor.de({}, p)
    expect(esquecidos(l, reg.ativos.length, Array.from({ length: 6 }, (_, i) => `C${i}`), 'faltam', 'razão')).toEqual([])
    expect([p.graves.length, p.leves.length]).toEqual([1, 0])
    expect(esquecidos(l, reg.ativos.length, ['C001'], 'faltam', 'razão')).toEqual([{ codigo: 'C001', razao: 'razão' }])
    expect([p.graves.length, p.leves.length]).toEqual([1, 1])
  })
})

describe('the codes of a large study', () => {
  const tema = (nome: string, codigos: string[]) => ({ nome, conceito: 'c', afirmacao: 'a', codigos, fronteira: 'f', variacao: 'v', aposta: 'p', origem: [], tensoes: [] })
  const comRespostas = (reg: Registro, pedidos: string[]): Cx =>
    ({
      ...cxCom(1e6, reg),
      metodo: 'reflexiva',
      pedido: { question: 'pergunta' },
      skill: { secao: async () => '' },
      passos: {
        cabem: () => 1e6,
        pedir: async (p: any) => {
          pedidos.push(p.chave)
          const ids = [...p.texto.matchAll(/^(C\d+) — /gm)].map((m: RegExpMatchArray) => m[1]!)
          const problemas = new Problemas()
          // The first of each part goes to no theme and the last one is forgotten.
          const v = p.ler({ codigos: ids.slice(0, -1).map((codigo, i) => ({ codigo, tema: i ? 'T2' : 'T0', razao: i ? '' : 'não sustenta' })) }, problemas)
          expect(problemas.graves).toEqual([])
          return v
        }
      }
    }) as unknown as Cx

  it('are placed in parts, and each ends in one theme or out with a reason', async () => {
    const reg = registro(EM_LOTES_DESDE)
    const ids = reg.ativos.map((c) => c.id)
    const temas = [tema('um', [ids[0]!]), tema('dois', [ids[1]!])]
    const fora: { codigo: string; razao: string }[] = []
    const pedidos: string[] = []
    await distribuir(comRespostas(reg, pedidos), 'principal', reg, 'F3.temas', 'F3', temas, fora)
    expect(pedidos.length).toBeGreaterThan(1)
    expect(new Set(pedidos).size).toBe(pedidos.length)
    expect(temas[0]!.codigos).toEqual([ids[0]])
    expect([...temas.flatMap((t) => t.codigos), ...fora.map((x) => x.codigo)].sort()).toEqual([...ids].sort())
    expect(fora).toHaveLength(pedidos.length * 2)
    expect(fora.every((x) => x.razao)).toBe(true)
  })

  it('a smaller study is not asked again', async () => {
    const reg = registro(EM_LOTES_DESDE - 1)
    const pedidos: string[] = []
    await distribuir(comRespostas(reg, pedidos), 'principal', reg, 'F3.temas', 'F3', [tema('um', [])], [])
    expect(pedidos).toEqual([])
  })
})
