import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { callRust, emit } from '../../../src/helper/protocol'
import { agentDeps } from '../../../src/helper/ai/agent'
import { callTools } from '../../../src/helper/ai/fake-provider'
import { LimitError } from '../../../src/helper/ai/providers/errors'
import { timing } from '../../../src/helper/ai/providers/complete'
import { nomeVisivel } from '../../../src/helper/ai/metodos/comum'
import { pauseAll, resumeRun, settled, startRun, type RunState } from '../../../src/helper/ai/run'
import { tv, type Idioma } from '../../../src/helper/ai/idioma'
import { noIdioma } from '../../../src/helper/ai/idioma-motor'

const PASTA = { tf: 'teoria-fundamentada', ad: 'analise-discurso' } as const
const DOCS: Record<string, string[]> = {
  'D001.txt': ['Entrevistadora: como foi?', 'Eu cheguei cedo e fiquei com medo de falar na frente de todos.', 'Depois eu falei e ninguém riu de mim naquele dia.', 'A coordenadora dizia que a palavra era nossa, mas cortava.'],
  'D002.txt': ['Entrevistadora: e na sua turma?', 'Na minha turma quem falava mais eram sempre os mesmos dois.', 'Eu só falava quando alguém me perguntava pelo nome.', 'Um dia parei de ir, e ninguém notou a minha falta.'],
  'D003.txt': ['Entrevistadora: e depois?', 'Hoje eu falo primeiro, para não ficar esperando.', 'Se a sala está cheia, eu espero alguém começar.', 'Eu aprendi a levar anotado o que vou dizer.']
}
const LONGO = 'Um texto suficientemente longo para passar pela conferência de tamanho mínimo que o programa faz em cada campo da resposta, porque respostas vazias não contam como trabalho feito nesta análise, e por isso ele continua por mais algumas palavras até o fim.'

interface Req {
  chave: string
  tentativa: number
  system: string
  texto: string
  role: string
}
let files: Map<string, string>
let state: RunState | null
let requests: Req[]
let troca: (r: Req, padrao: any) => any
let lingua: Idioma

const ids = (re: RegExp, t: string): string[] => [...new Set([...t.matchAll(re)].map((m) => m[1]!))]
const afirmacao = (nome: string, favor: string[], over = {}) => ({ nome, texto: 'quando a sala está cheia, a pessoa espera, porque falar custa', favor, contra: [], nexo: 'os trechos mostram a espera antes da fala', rival: 'a timidez explicaria os mesmos trechos', limite: 'deixa de valer quando chamam pelo nome', resolveria: 'observar uma reunião com poucas pessoas', forca: 'sustentada', ...over })
const pontos = { pontos: [{ alvo: 'P1', problema: 'os trechos falam de situações diferentes', excertos: ['Q001'], gravidade: 'limita', pede: 'restringir a afirmação ao que foi dito' }] }

function teoria(r: Req): any {
  const c = r.chave
  if (c === 'TF-enquadramento') return { pergunta_gerativa: 'o que acontece quando alguém quer falar?', processo: 'tomar a palavra em um grupo', posicionalidade: LONGO, vigilancia: ['timidez'], contexto_dos_dados: LONGO, espera: 'falas sobre medo e vergonha', contrariaria: 'falas sem nenhum custo', primeira_onda: ['D002.txt'], razao: 'fala de quem fala mais' }
  if (/^TF-(cod|cega)-/.test(c)) {
    const arquivo = /D00\d\.txt/.exec(r.texto.slice(r.texto.lastIndexOf('\n# ')))![0]
    const cega = c.includes('cega')
    const linhas = cega ? [4] : [2, 3]
    return {
      impressoes: LONGO, decisao: 'codificado', razao: 'fala de quem pode falar',
      excertos: [{ id: 'e0', linha: 1, texto: DOCS[arquivo]![0]!.split(': ')[1], falante: 'MOD', provocacao: '' }, ...linhas.map((linha, i) => ({ id: `e${i + 1}`, linha, texto: DOCS[arquivo]![linha - 1], falante: '', provocacao: '' }))],
      codigos: [{ rotulo: 'PERGUNTANDO', nota: 'a pergunta de quem entrevista', excertos: ['e0'] }, ...linhas.map((_l, i) => ({ rotulo: i ? `esperando ${arquivo}` : 'medindo o custo de falar', nota: 'a pessoa mede o que falar custa', excertos: [`e${i + 1}`] }))],
      sem_codigo: [{ linhas: '4', motivo: 'fora do assunto' }],
      memo: `MEMO-PRINCIPAL ${LONGO}`
    }
  }
  if (c.startsWith('TF-onda-')) return { comparacao: LONGO, surpresa: 'a coordenação também corta a palavra', codigos_fortes: 'medir o custo de falar', lacunas: 'quem fala sem medir nada', proximos: ['D003.txt'], razao: 'mostra outra situação', espera: 'falas sobre o presente', contrariaria: 'falar sem esperar', fusoes: [], pessoas: ['A coordenadora de D001.txt é provavelmente a citada em D003.txt'], contexto_dos_dados: `DADOS RELIDOS ${LONGO}` }
  const codigos = ids(/^(C\d{3}) — /gm, r.texto)
  const focais = ids(/(TC\d+)/g, r.texto)
  const excertos = ids(/(Q\d{3})/g, r.texto)
  if (c === 'TF-focalizada') return { preocupacao: 'falar sem ser cortado ou ignorado', focais: [{ nome: 'medindo a fala', definicao: 'pesar o que falar custa antes de falar', inclui: 'hesitar e calcular', exclui: 'calar por desinteresse', codigos: codigos.slice(0, 1) }, { nome: 'esperando a vez', definicao: 'deixar outra pessoa começar a conversa', inclui: 'esperar um convite', exclui: 'sair da reunião', codigos: codigos.slice(1, 3) }], fora: codigos.slice(3).map((codigo) => ({ codigo, razao: 'caso à parte' })) }
  if (c.startsWith('TF-volta')) return { leitura: LONGO, achados: [] }
  if (c === 'TF-axial') return { fenomenos: [{ fenomeno: 'medir a fala', causais: 'já foi cortado', contexto: 'sala cheia', intervenientes: 'ser chamado', acoes: 'espera e anota', consequencias: 'fala menos' }] }
  if (c === 'TF-categorias') return { categorias: [{ nome: 'CATEGORIA A', definicao: 'a pessoa pesa o que falar custa e escolhe quando falar', focais, codigos: [], propriedades: [{ nome: 'custo previsto', polo_a: 'baixo', polo_b: 'alto', excertos_a: excertos.slice(0, 2), excertos_b: excertos.slice(2, 3) }, { nome: 'quem abre', polo_a: 'a pessoa', polo_b: 'outra', excertos_a: excertos.slice(3, 4), excertos_b: [] }], condicoes: 'quando a sala está cheia', acoes: 'esperar e anotar', consequencias: 'falar menos vezes', casos_negativos: [{ excerto: excertos[4], porque: 'fala primeiro, sem esperar ninguém' }], procura: 'em todas as entrevistas', lacunas: 'reuniões pequenas' }], fora: [] }
  if (c === 'TF-integracao') return { candidatas: ['a', 'b', 'c'].map((x) => ({ nome: `candidata ${x}`, explica: 'a espera antes da fala', resolve: 'falar só quando compensa', deixa_de_fora: 'quem saiu' })), central_nome: 'MEDIR A FALA', central_definicao: 'pesar o custo antes de tomar a palavra', razao: 'explica a espera e a saída', formas_de_relacao: ['grau', 'ciclo', 'tipo'].map((forma) => ({ forma, ajusta: 'na espera', quebra: 'na saída' })), proposicoes: [{ ...afirmacao('PROPOSICAO UM', excertos.slice(0, 3)), liga: ['TF1'] }, { ...afirmacao('PROPOSICAO DOIS', excertos.slice(0, 1)), liga: ['TF1'] }], rivais: ['x', 'y'].map((x) => ({ explicacao: `explicação rival ${x}`, explica: 'a espera', deixa_de_fora: 'a anotação', dado: 'observação' })), enredo: LONGO }
  if (c === 'TF-saturacao') return { propriedades: [1, 2].map((numero) => ({ categoria: 'TF1', numero, veredito: 'saturada no corpus', razao: 'nada mudou no fim', coletar: 'reuniões pequenas' })) }
  if (c === 'TF-contestacao') return pontos
  if (c === 'TF-resposta') return { respostas: [{ ponto: 1, decisao: 'aceita', razao: 'os trechos são mesmo diferentes' }], mudadas: [{ id: 'P1', ...afirmacao('PROPOSICAO REVISTA', ['Q001', 'Q003']) }], retiradas: [{ id: 'P2', razao: 'um trecho só não basta' }], central_nome: 'MEDIR A FALA', central_definicao: 'pesar o custo antes de tomar a palavra', categorias_mudadas: [] }
  if (c === 'TF-revisao') return { mudancas: [] }
  if (c === 'TF-conferencia') return confere(r.texto)
  if (c === 'TF-relatorio') return { titulo: 'Falar é medir o custo da palavra', resumo: LONGO, central: LONGO, categorias: [{ categoria: 'TF1', texto: `${LONGO} Em P1 isso aparece: {{Q001}} ${LONGO}` }], variacoes: LONGO, nao_explica: LONGO, enfraquece: LONGO, limites: LONGO, decisoes: [{ decisao: 'uma categoria só', alternativa: 'duas categorias', mudaria: 'a espera viraria categoria' }] }
  throw new Error(`passo sem resposta no teste: ${c}`)
}

/** The final check, when it finds nothing wrong: every extract against a claim goes against it. */
function confere(texto: string): any {
  const as = [...texto.matchAll(/^## (P\d+|T\d+) — (.+?) \([^()]*\)\n(.+)\n([\s\S]*?)(?=\n\n## |\n\n# |$(?![\s\S]))/gm)]
  return { afirmacoes: as.map(([, id, nome, t, resto]) => ({ id, confere: 'confere', problema: '', nome, texto: t, nexo: 'os trechos mostram a espera antes da fala', rival: 'a timidez explicaria os mesmos trechos', limite: 'deixa de valer quando chamam pelo nome', forca: 'sustentada', a_favor_fora: [], contra: ids(/^(Q\d{3}) /gm, resto!.split('Contra:\n')[1] ?? '').map((excerto) => ({ excerto, papel: 'contraria', razao: 'mostra o oposto da afirmação' })) })), faltantes: [] }
}

function discurso(r: Req): any {
  const c = r.chave
  const qs = ids(/^(?:- )?(Q\d{3}) /gm, r.texto)
  if (c === 'AD-preparo') return Object.fromEntries(['questao', 'criterio', 'pressupostos', 'vieses', 'materialidade', 'permite'].map((k) => [k, `${k}: ${LONGO}`]))
  if (c.startsWith('AD-mapa-')) {
    const docs = Object.keys(DOCS)
    return { documentos: docs.map((arquivo) => ({ arquivo, genero: 'entrevista', producao: 'pesquisa', vozes: 'duas', cenas: 'uma cena só' })), episodios: docs.map((arquivo) => ({ arquivo, linha_inicio: 1, linha_fim: 4, o_que: 'quem pode falar', porque: 'outra posição na sala' })), pontos_cegos: 'não há a reunião em si' }
  }
  if (c === 'AD-selecao') return { escolhidos: [{ episodio: 'EP01', razao: 'mostra a fala cortada' }, { episodio: 'EP02', razao: 'mostra a saída de alguém' }], excluidos: [], recorte: LONGO }
  if (c.startsWith('AD-episodio-')) {
    const arquivo = `D00${c.at(-1)}.txt`
    return { sequencia: LONGO, fichas: [1, 2].map((linha) => ({ linha, texto: DOCS[arquivo]![linha - 1]!.replace(/^Entrevistadora: /, ''), falante: linha === 1 ? 'Entrevistadora' : '', provocacao: '', ...Object.fromEntries(['marca', 'acao', 'representacao', 'identificacao', 'pratica', 'alternativa', 'rival', 'limite'].map((k) => [k, `${k} da ficha ${linha}`])) })) }
  }
  if (c === 'AD-movimentos') return { ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`m${i}`, LONGO])), praticas: [{ pratica: 'reunião do grupo', situacao: 'relatada', relacao: 'as falas contam dela' }], retomadas: [{ de: 'Q001', para: 'Q003', tipo: 'eco', relacao: 'a pergunta muda de alvo' }] }
  if (c === 'AD-teses') return { teses: [afirmacao('TESE UM', ['Q001', 'Q002']), afirmacao('TESE DA HEGEMONIA', ['Q003', 'Q004'], { texto: 'a hegemonia da coordenação aparece no modo como ela corta a palavra' })] }
  if (c.startsWith('AD-volta')) return { procurou: LONGO, achados: [{ tese: 'T1', relacao: 'contraria', bloco: 'B03', linha: 2, texto: DOCS['D003.txt']![1], falante: '', provocacao: '', leitura: 'aqui a pessoa fala primeiro, sem esperar' }] }
  if (c === 'AD-contestacao') return pontos
  if (c === 'AD-resposta') return { respostas: [{ ponto: 1, decisao: 'recusa', razao: 'os trechos respondem à mesma pergunta' }], mudadas: [], retiradas: [] }
  if (c === 'AD-conferencia') return confere(r.texto)
  if (c === 'AD-relatorio') return { titulo: 'A palavra é oferecida e cortada', resposta: LONGO, teses: ['T1', 'T2'].map((tese) => ({ tese, texto: `${LONGO} {{Q002}} ${LONGO}` })), excecao: LONGO, implicacoes: 'A frase que muda está aqui, sozinha, no fim do texto das implicações.', limites: LONGO, termos: [{ termo: 'modalidade', explicacao: 'o grau de certeza da fala' }] }
  if (c === 'AD-revisao') return { mudancas: [{ campo: 'implicacoes', antes: 'A frase que muda está aqui', depois: 'A frase mudada está aqui', motivo: 'generalizava de um caso' }], situacoes: [] }
  throw new Error(`passo sem resposta no teste: ${c} ${qs.length}`)
}

beforeEach(() => {
  files = new Map(Object.entries(DOCS).map(([f, l]) => [`corpus/${f}`, l.join('\n')]))
  files.set('programa/blocos.jsonl', Object.entries(DOCS).map(([arquivo, l], i) => JSON.stringify({ bloco: `B0${i + 1}`, arquivo, linha_inicio: 1, linha_fim: 4, caracteres: l.join('\n').length })).join('\n'))
  state = null
  requests = []
  lingua = 'pt'
  troca = (_r, p) => p
  vi.spyOn(timing, 'sleep').mockResolvedValue(undefined)
  vi.mocked(emit).mockReset()
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any): Promise<any> => {
    switch (method) {
      case 'ai.tools.descriptions': return { anonimizar: 'a', auditar_analise: 'b' }
      case 'ai.state.save': state = structuredClone(params.state); return {}
      case 'ai.state.load': return { state: structuredClone(state) }
      case 'ai.workspace.list': return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.write':
      case 'ai.program.write': files.set(params.path, params.text); return {}
      case 'ai.workspace.readAll': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.calls.append': return {}
      case 'ai.atr.verificar_citacoes': {
        const out = files.get(params.input)!.split('\n').filter(Boolean).map((l) => {
          const c = JSON.parse(l)
          return JSON.stringify({ citation_id: c.citation_id, status: files.get(`${params.base}/${c.source}`)!.includes(c.text) ? 'verified_exact' : 'not_found' })
        })
        files.set(params.output, out.join('\n'))
        return { exit_code: 0 }
      }
      case 'ai.atr.auditar': files.set(params.output, '{"candidatos":[]}'); return { exit_code: 0 }
      default: throw new Error(`unknown-method: ${method}`)
    }
  })
  agentDeps.complete = async (_m, system, turns, _t, opts) => {
    const m = /^run1-(.*)-t(\d+)$/.exec(opts.sessionId)!
    const r: Req = { chave: m[1]!, tentativa: Number(m[2]), system, texto: (turns[0] as { content: string }).content, role: opts.role ?? '' }
    requests.push(r)
    await new Promise((ok) => setTimeout(ok, 1))
    const v = troca(r, r.chave.startsWith('TF') ? teoria(r) : discurso(r))
    if (v instanceof Error) throw v
    return callTools([['entregar', v]])
  }
})
afterEach(async () => {
  await pauseAll(50)
  await settled()
  vi.restoreAllMocks()
})

const PEDIDO = {
  tf: { question: 'Quem pode falar no grupo?', source: 'documents', vertente: 'construtivista', depth: 'aprofundada' },
  ad: { question: 'Como a palavra se torna de alguns?', source: 'documents', leitura: 'panoramica' }
}
async function rodar(kind: 'tf' | 'ad', pedido = {}): Promise<void> {
  files.set('skill/SKILL.md', readFileSync(join(__dirname, '../../../resources/ai', PASTA[kind] + (lingua === 'pt' ? '' : `-${lingua}`), 'SKILL.md'), 'utf8'))
  await startRun({ id: 'run1', kind, main: { service: 'openai', model: 'principal', effort: 'high' }, secondary: { service: 'openai', model: 'principal', effort: 'high' }, anonymize: false, system: '', firstMessage: 'pergunta', doneFiles: [], language: lingua, [kind]: { ...PEDIDO[kind], ...pedido } } as any)
  await settled()
}
const lido = (p: string): string => files.get(p) ?? ''
const passos = (): string[] => requests.map((r) => r.chave)
const pedido = (chave: string): Req => requests.find((r) => r.chave === chave)!
const TF = 'saida/teoria-fundamentada.md'
const AD = 'saida/analise-do-discurso.md'
const CADERNO = 'saida/caderno-de-analise.md'

describe('teoria fundamentada', () => {
  it('vai do enquadramento ao relatório e grava os dois arquivos, sem sobras de identificador', async () => {
    await rodar('tf')
    expect(state!.error, JSON.stringify((state as any).conduzida?.recusas ?? state)).toBeUndefined()
    expect(state!.status).toBe('done')
    expect(lido(TF)).toContain('“PROPOSICAO REVISTA”')
    for (const f of [TF, CADERNO]) expect(lido(f), f).not.toMatch(/undefined|\{\{|\[object/)
    expect(lido(TF)).not.toMatch(/\b(?:TF|TC|P|C|Q)\d+\b/)
  })

  it('lê o corpus em ondas: a seguinte só abre depois do memo da anterior, e a última lê tudo o que resta', async () => {
    await rodar('tf')
    const ordem = passos().filter((x) => /^TF-(cod|onda)/.test(x))
    expect(ordem).toEqual(['TF-cod-B02', 'TF-onda-1', 'TF-cod-B03', 'TF-onda-2', 'TF-cod-B01', 'TF-onda-3'])
    requests = []
    state = null
    await rodar('tf', { depth: 'essencial' })
    expect(passos().filter((x) => x.startsWith('TF-onda'))).toHaveLength(2)
    expect(passos().some((x) => x.startsWith('TF-cega'))).toBe(false)
  })

  it('a pergunta de quem entrevista não vira código', async () => {
    await rodar('tf')
    expect(lido('evidencias.jsonl')).not.toContain('PERGUNTANDO')
    expect(lido(CADERNO)).not.toContain('PERGUNTANDO')
  })

  it('nenhuma proposição de um documento só é sustentada, e sem sustentada não há teoria', async () => {
    troca = (r, p) => (r.chave === 'TF-resposta' ? { ...p, mudadas: [{ id: 'P1', ...afirmacao('PROPOSICAO REVISTA', ['Q001', 'Q002']) }] } : p)
    await rodar('tf')
    expect(lido(TF)).toContain('- **Força:** plausível')
    expect(lido(TF)).toContain('**Alcance:** N1')
  })

  it('a resposta à contestação acrescenta no máximo duas proposições, e o caderno diz quais ficaram de fora', async () => {
    troca = (r, p) => (r.chave === 'TF-resposta' ? { ...p, mudadas: [...p.mudadas, ...['TERCEIRA', 'QUARTA', 'QUINTA'].map((x) => ({ id: '', ...afirmacao(`PROPOSICAO ${x}`, ['Q001', 'Q003']) }))] } : p)
    await rodar('tf')
    expect(lido(TF)).toContain('### PROPOSICAO QUARTA')
    expect(lido(TF)).not.toContain('PROPOSICAO QUINTA')
    expect(lido('saida/caderno-de-analise.md')).toMatch(/novas que não entraram:.*PROPOSICAO QUINTA/)
  })

  it('no relatório, nomes ficam entre aspas, códigos viram nomes e o mesmo lugar não se repete', async () => {
    troca = (r, p) => (r.chave === 'TF-relatorio' ? { ...p, limites: `PROPOSICAO REVISTA depende da nota C001, e a prova é uma só (Q001, Q001). ${LONGO}` } : p)
    await rodar('tf')
    const t = lido(TF)
    const limites = t.slice(t.indexOf('## Limites'))
    expect(limites).toContain('“PROPOSICAO REVISTA” depende da nota “')
    expect(limites).not.toMatch(/\bC\d{3}\b/)
    expect(limites).toMatch(/é uma só \(D00\d\.txt, linha \d+\)/)
  })

  it('o alcance nunca passa de N2, e uma propriedade vista num lugar só não está saturada', async () => {
    await rodar('tf')
    expect(lido(TF)).toContain('**Alcance:** N2')
    expect(lido(TF)).toMatch(/quem abre \| não saturada/)
  })

  const categoriaMudada = { categoria: 'TF1', nome: 'CATEGORIA MUDADA', definicao: 'a pessoa pesa o custo e, quando alguém a chama, fala sem pesar', condicoes: 'quando a sala está cheia', acoes: 'esperar e anotar', consequencias: 'falar menos vezes', casos_negativos: [], propriedades: [] }

  it('a contestação muda a categoria: a definição nova vai ao relatório e ao projeto, e a anterior fica no caderno', async () => {
    troca = (r, p) => (r.chave === 'TF-resposta' ? { ...p, categorias_mudadas: [categoriaMudada] } : p)
    await rodar('tf')
    expect(lido(TF)).toContain('### CATEGORIA MUDADA')
    expect(lido(TF)).toContain('quando alguém a chama, fala sem pesar')
    expect(lido(TF)).not.toContain('### CATEGORIA A\n')
    expect(lido(CADERNO)).toContain('Antes da contestação:')
    const temas = lido('evidencias.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.tipo === 'tema' && l.fase === 'final')
    expect(temas.map((t) => t.nome)).toEqual(['CATEGORIA MUDADA'])
  })

  it('aceitar um ponto sobre uma categoria sem mudá-la faz a resposta ser pedida de novo', async () => {
    let vezes = 0
    troca = (r, p) => {
      if (r.chave === 'TF-contestacao') return { pontos: [{ ...pontos.pontos[0], alvo: 'TF1' }] }
      return r.chave === 'TF-resposta' && vezes++ ? { ...p, categorias_mudadas: [categoriaMudada] } : p
    }
    await rodar('tf')
    expect(vezes).toBe(2)
    expect(lido(TF)).toContain('### CATEGORIA MUDADA')
  })

  it('a preocupação principal e quem é quem chegam a quem integra e a quem redige', async () => {
    await rodar('tf')
    for (const k of ['TF-categorias', 'TF-integracao', 'TF-relatorio']) {
      expect(pedido(k).texto, k).toContain('falar sem ser cortado ou ignorado')
      expect(pedido(k).texto, k).toContain('DADOS RELIDOS')
      expect(pedido(k).texto, k).toContain('é provavelmente a citada em D003.txt')
    }
  })

  it('códigos que dizem a mesma coisa são fundidos entre as ondas, com a razão no caderno', async () => {
    troca = (r, p) => (r.chave === 'TF-onda-2' ? { ...p, fusoes: [{ fica: 'C001', entram: ['C002'], razao: 'a mesma espera com outras palavras' }] } : p)
    await rodar('tf')
    expect(lido(CADERNO)).toContain('fundido em C001: a mesma espera com outras palavras')
  })

  it('um leitor independente confere o relatório com o corpus, e o caderno mostra a frase de antes', async () => {
    troca = (r, p) => (r.chave === 'TF-revisao' ? { mudancas: [{ campo: 'TF1-definicao', antes: 'e escolhe quando falar', depois: 'e diz que escolhe quando falar', motivo: 'é o relato da pessoa, não o que se viu' }, { campo: 'TF1-propriedade-1', antes: 'baixo | alto', depois: 'nenhum | alto', motivo: 'ninguém fala em custo baixo' }, { campo: 'TF1-definicao', antes: 'uma frase que não está lá', depois: 'outra', motivo: 'cópia errada' }] } : p)
    await rodar('tf')
    expect(pedido('TF-revisao').role).not.toBe('principal')
    expect(pedido('TF-revisao').texto).toContain(`2: ${DOCS['D001.txt']![1]}`)
    expect(lido(TF)).toContain('e diz que escolhe quando falar')
    expect(requests.filter((r) => r.chave === 'TF-revisao')).toHaveLength(1)
    expect(lido(TF)).toMatch(/custo previsto \| nenhum: “/)
    expect(lido(CADERNO)).toContain('é o relato da pessoa, não o que se viu')
  })

  it('o retorno ao corpus não conta como novo um trecho que já estava no registro', async () => {
    troca = (r, p) => (r.chave.startsWith('TF-volta') ? { ...p, achados: [{ tipo: 'contradiz', tema: 'TC1', bloco: 'B01', linha: 1, texto: DOCS['D001.txt']![1], falante: '', provocacao: '', codigo: 'C001', rotulo: '', nota: '' }].map((x) => ({ ...x, linha: 2 })) } : p)
    await rodar('tf')
    expect(lido(CADERNO)).toContain('acrescentou 0 trecho(s)')
  })

  it('a pergunta de quem entrevista não entra nas falas que faltaram', async () => {
    await rodar('tf')
    const livres = pedido('TF-conferencia').texto.split('Linhas que nenhum trecho da análise cobre')[1] ?? ''
    expect(livres).not.toContain('Entrevistadora:')
  })

  it('o título de uma categoria não mostra o identificador de trabalho', () => {
    expect(nomeVisivel('TF1 administrando a visibilidade')).toBe('Administrando a visibilidade')
    expect(nomeVisivel('P2: recusa visível')).toBe('Recusa visível')
    expect(nomeVisivel('Tempo e nome')).toBe('Tempo e nome')
  })

  it('a profundidade essencial diz que não houve amostragem teórica', async () => {
    await rodar('tf', { depth: 'essencial' })
    expect(lido(TF)).toContain('Não houve amostragem teórica')
  })

  it('quem lê às cegas e quem contesta não recebem os memos da análise', async () => {
    await rodar('tf')
    const fora = requests.filter((r) => /^TF-(cega|contestacao)/.test(r.chave))
    expect(fora.length).toBeGreaterThan(1)
    for (const r of fora) expect(r.texto + r.system).not.toContain('MEMO-PRINCIPAL')
    expect(new Set(fora.map((r) => r.role)).has('principal')).toBe(false)
    for (const r of requests.filter((x) => x.chave.startsWith('TF-cega'))) expect(r.texto).not.toMatch(/PROPOSICAO|CATEGORIA A|medindo a fala/)
  })

  it('só a vertente straussiana faz a codificação axial, e a clássica codifica em torno da preocupação principal', async () => {
    await rodar('tf', { vertente: 'straussiana' })
    expect(passos()).toContain('TF-axial')
    requests = []
    state = null
    await rodar('tf', { vertente: 'classica' })
    expect(passos()).not.toContain('TF-axial')
    expect(pedido('TF-focalizada').texto).toContain('Codificação seletiva')
  })

  it('as categorias são os temas finais, com os casos negativos à parte dos trechos que as mostram', async () => {
    await rodar('tf')
    const temas = lido('evidencias.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.tipo === 'tema' && l.fase === 'final')
    expect(temas.map((t) => t.nome)).toEqual(['CATEGORIA A'])
  })
})

describe('análise do discurso', () => {
  it('vai do preparo à revisão da própria redação e grava os dois arquivos', async () => {
    await rodar('ad')
    expect(state!.error, JSON.stringify((state as any).conduzida?.recusas ?? state)).toBeUndefined()
    expect(state!.status).toBe('done')
    for (const f of [AD, CADERNO]) expect(lido(f), f).not.toMatch(/undefined|\{\{|\[object/)
    expect(lido(AD)).not.toMatch(/\b(?:EP|T|Q)\d+\b/)
    expect(lido(AD)).toContain('A frase mudada está aqui')
    expect(lido(CADERNO)).toContain('A frase que muda está aqui')
  })

  it('mapeia o arquivo inteiro antes de escolher, e o que ficou fora aparece com a razão', async () => {
    troca = (r, p) => (r.chave.startsWith('AD-mapa') ? { ...p, episodios: [...p.episodios, { ...p.episodios[0], linha_inicio: 3 }] } : p)
    await rodar('ad')
    for (const f of Object.keys(DOCS)) expect(requests.filter((r) => r.chave.startsWith('AD-mapa')).some((r) => r.texto.includes(DOCS[f]![3]!))).toBe(true)
    expect(passos().indexOf('AD-selecao')).toBeGreaterThan(passos().indexOf('AD-mapa-1'))
    expect(lido(CADERNO)).toMatch(/EP04 \|.*a IA não deu razão/)
  })

  it('nenhum documento com episódio fica sem leitura enquanto há lugar', async () => {
    await rodar('ad')
    // The choice left D003 out twice; the program puts it in and says so.
    expect(requests.filter((r) => r.chave === 'AD-selecao').length).toBeGreaterThan(1)
    expect(passos()).toContain('AD-episodio-EP03')
    expect(lido(CADERNO)).toMatch(/EP03 \|.*incluído pelo programa/)
  })

  it('o documento sem episódio aparece no caderno com a razão', async () => {
    troca = (r, p) => (r.chave.startsWith('AD-mapa') ? { ...p, episodios: p.episodios.slice(0, 2), sem_episodio: [{ arquivo: 'D003.txt', razao: 'trata de outro assunto' }] } : p)
    await rodar('ad')
    expect(requests.filter((r) => r.chave === 'AD-mapa-1')).toHaveLength(1)
    expect(lido(CADERNO)).toContain('- D003.txt: trata de outro assunto')
  })

  it('o trecho contrário achado no retorno ao arquivo fica na tese, mesmo que a resposta não o cite', async () => {
    troca = (r, p) => (r.chave === 'AD-resposta' ? { ...p, respostas: [{ ...p.respostas[0], decisao: 'aceita' }], mudadas: [{ id: 'T1', ...afirmacao('TESE UM REVISTA', ['Q001', 'Q002']) }] } : p)
    await rodar('ad')
    expect(pedido('AD-contestacao').texto).toContain('aqui a pessoa fala primeiro')
    const t = lido(AD)
    expect(t.slice(t.indexOf('### TESE UM REVISTA'), t.indexOf('### TESE DA HEGEMONIA'))).toMatch(/\*\*Contraria:[\s\S]*Hoje eu falo primeiro/)
  })

  it('a tese que o corpus desmente sai, a que confere em parte é corrigida e deixa de ser sustentada', async () => {
    troca = (r, p) => (r.chave === 'AD-conferencia'
      ? { ...p, afirmacoes: p.afirmacoes.map((a: any) => (a.id === 'T1' ? { ...a, nome: `${a.nome} (sustentada)`, forca: 'plausível', confere: 'confere em parte', problema: 'a pergunta da linha 1 já trazia a espera', texto: 'a pessoa diz que espera quando perguntam por isso' } : { ...a, confere: 'não confere', problema: 'nenhuma fala trata da coordenação assim' })) }
      : r.chave === 'AD-relatorio' ? { ...p, teses: p.teses.slice(0, 1) } : p)
    await rodar('ad')
    expect(state!.status).toBe('done')
    const t = lido(AD)
    expect(t).toContain('a pessoa diz que espera quando perguntam por isso')
    expect(t).not.toContain('### TESE DA HEGEMONIA')
    expect(t).not.toContain('(sustentada)')
    expect(t).toContain('- **Força:** plausível')
    expect(t).toContain('Corrigidas ou reduzidas: 1. Retiradas: 1')
    expect(lido('saida/caderno-de-analise.md')).toContain('nenhuma fala trata da coordenação assim')
  })

  it('um trecho que não contraria a tese sai da lista contra, e o que nenhuma tese alcança aparece nos limites', async () => {
    troca = (r, p) => {
      if (r.chave === 'AD-conferencia') return { ...p, afirmacoes: p.afirmacoes.map((a: any) => ({ ...a, contra: a.contra.map((x: any) => ({ ...x, papel: 'não se aplica', razao: 'na verdade apoia a tese' })) })) }
      if (r.chave.startsWith('AD-volta')) return { ...p, achados: [...p.achados, { ...p.achados[0], tese: '', relacao: 'não alcançada', bloco: 'B02', texto: DOCS['D002.txt']![3], linha: 4, leitura: 'trata de quem saiu da reunião' }] }
      return p
    }
    await rodar('ad')
    const t = lido(AD)
    expect(t.slice(t.indexOf('### TESE UM'), t.indexOf('### TESE DA HEGEMONIA'))).not.toContain('Hoje eu falo primeiro')
    expect(t.slice(t.indexOf('## Limites'))).toMatch(/nenhuma tese alcança:\*\*\n  - .*trata de quem saiu da reunião/)
    expect(lido('saida/caderno-de-analise.md')).toContain('na verdade apoia a tese')
  })

  it('uma tese que saiu na contestação, quando citada no relatório, aparece como retirada', async () => {
    troca = (r, p) => {
      if (r.chave === 'AD-resposta') return { ...p, respostas: [{ ...p.respostas[0], decisao: 'aceita' }], retiradas: [{ id: 'T2', razao: 'os trechos não falam da coordenação' }] }
      if (r.chave.startsWith('AD-volta')) return { ...p, achados: [{ ...p.achados[0], tese: '', relacao: 'não alcançada', leitura: 'fica fora de T1 e de T2' }] }
      return r.chave === 'AD-relatorio' ? { ...p, teses: p.teses.slice(0, 1) } : p
    }
    await rodar('ad')
    expect(lido(AD)).toContain('fica fora de “TESE UM” e de “TESE DA HEGEMONIA” (retirada ao longo da análise)')
  })

  it('o programa mostra as linhas que nenhum trecho cobre; a que importa chega a quem redige e aos limites do relatório', async () => {
    troca = (r, p) => (r.chave === 'AD-conferencia' ? { ...p, faltantes: [{ arquivo: 'D002.txt', linha: 4, porque: 'conta como o caso terminou' }, { arquivo: 'D001.txt', linha: 2, porque: 'uma linha que a análise já cobre' }] } : p)
    await rodar('ad')
    const livres = pedido('AD-conferencia').texto.split('Linhas que nenhum trecho da análise cobre')[1]!
    expect(livres).toContain(`D002.txt, 4: ${DOCS['D002.txt']![3]}`)
    expect(livres).not.toContain(DOCS['D001.txt']![1])
    expect(pedido('AD-relatorio').texto).toContain('conta como o caso terminou')
    const limites = lido(AD).split('## Limites')[1]!
    expect(limites).toContain(`“${DOCS['D002.txt']![3]}” (D002.txt, linha 4): conta como o caso terminou`)
    expect(limites).not.toContain('uma linha que a análise já cobre')
  })

  it('um trecho a favor que não sustenta a tese sai dela, e a força cai com ele', async () => {
    troca = (r, p) => (r.chave === 'AD-conferencia' ? { ...p, afirmacoes: p.afirmacoes.map((a: any) => (a.id === 'T1' ? { ...a, a_favor_fora: ['Q001'] } : a)) } : p)
    await rodar('ad')
    const t = lido(AD)
    const tese = t.slice(t.indexOf('### TESE UM'), t.indexOf('### TESE DA HEGEMONIA'))
    expect(tese).not.toContain('“como foi?”')
    expect(tese).toContain('- **Força:** plausível')
  })

  it('quem contesta, confere, redige e revisa recebe a fala com o que vem antes e depois dela', async () => {
    await rodar('ad')
    for (const k of ['AD-contestacao', 'AD-resposta', 'AD-conferencia', 'AD-relatorio', 'AD-revisao']) expect(pedido(k).texto, k).toContain(`2: ${DOCS['D001.txt']![1]}`)
  })

  it('a fala de quem pergunta conta como voz do episódio', async () => {
    await rodar('ad')
    expect(lido(CADERNO)).toContain('“como foi?”')
  })

  it('tese sobre hegemonia nunca sai como sustentada', async () => {
    await rodar('ad')
    const t = lido(AD)
    expect(t.slice(t.indexOf('### TESE DA HEGEMONIA'))).toMatch(/- \*\*Força:\*\* plausível/)
    expect(t.slice(t.indexOf('### TESE UM'), t.indexOf('### TESE DA HEGEMONIA'))).toMatch(/- \*\*Força:\*\* sustentada/)
  })

  it('a leitura panorâmica escolhe no máximo oito episódios, e a intensiva, catorze', async () => {
    const muitos = (r: Req, p: any) => (r.chave.startsWith('AD-mapa') ? { ...p, episodios: Array.from({ length: 18 }, (_, i) => ({ ...p.episodios[i % 3], linha_inicio: 1 + (i % 2), linha_fim: 2 + (Math.floor(i / 6)) })) } : p)
    troca = muitos
    await rodar('ad')
    expect(pedido('AD-selecao').texto).toContain('até 8 ')
    requests = []
    state = null
    await rodar('ad', { leitura: 'intensiva' })
    expect(pedido('AD-selecao').texto).toMatch(/até 1\d /)
  })

  it('a mudança de redação que não copia a frase exata é descartada', async () => {
    troca = (r, p) => (r.chave === 'AD-revisao' ? { mudancas: [{ ...p.mudancas[0], antes: 'uma frase que não existe no relatório' }] } : p)
    await rodar('ad')
    expect(state!.status).toBe('done')
    expect(lido(AD)).toContain('A frase que muda está aqui')
  })

  it('o relatório não mostra restos do formato da resposta nem o código dos episódios', async () => {
    troca = (r, p) => {
      if (r.chave === 'AD-selecao') return { ...p, recorte: `O conjunto compara a cena de EP01 com a outra. ${LONGO}"}` }
      if (r.chave === 'AD-relatorio') return { ...p, limites: `${LONGO}\\n\\nO segundo parágrafo começa aqui.`, excecao: `${LONGO}"},{"tese":"T1","texto":""}]` }
      return p
    }
    await rodar('ad')
    expect(state!.status).toBe('done')
    const r = lido(AD)
    expect(r).toContain('\n\nO segundo parágrafo começa aqui.')
    expect(r).not.toMatch(/\\n|"\}|"tese"|\bEP\d+/)
    expect(r).toMatch(/a cena de D00\d\.txt, linhas \d+–\d+ com a outra/)
  })

  it('a preparação lê por inteiro o corpus que cabe em um pedido', async () => {
    await rodar('ad')
    const texto = requests.find((r) => r.chave === 'AD-preparo')!.texto
    expect(texto).toContain('Os documentos estão aqui por inteiro')
    expect(texto).not.toContain('Você só vê a abertura')
  })

  it('sem nenhum episódio, a análise para e diz que o corpus não trata da pergunta', async () => {
    troca = (r, p) => (r.chave.startsWith('AD-mapa') ? { ...p, episodios: [] } : p)
    await rodar('ad')
    expect(state!.status).toBe('error')
    expect(state!.error).toMatchObject({ detail: 'nothing-relevant-in-corpus' })
    expect(passos()).not.toContain('AD-selecao')
  })
})

describe('as duas análises', () => {
  it.each(['tf', 'ad'] as const)('interrompida em qualquer passo, %s continua sem repetir o que já fez', async (kind) => {
    await rodar(kind)
    const todos = [...new Set(passos())]
    const inteiro = lido(kind === 'tf' ? TF : AD)
    for (const parar of todos) {
      state = null
      requests = []
      let falhou = false
      troca = (r, p) => (r.chave === parar && !falhou ? ((falhou = true), new LimitError('usage limit')) : p)
      await rodar(kind)
      const antes = passos().filter((x) => x !== parar)
      requests = []
      await resumeRun('run1')
      await settled()
      expect(state!.status, parar).toBe('done')
      for (const x of antes) expect(passos(), `${parar}: ${x}`).not.toContain(x)
      expect(lido(kind === 'tf' ? TF : AD), parar).toBe(inteiro)
    }
  })

  it.each([['tf', 'es'], ['tf', 'en'], ['ad', 'es'], ['ad', 'en']] as const)('%s em %s não deixa instrução nem relatório em português', async (kind, l) => {
    lingua = l
    const traduzir = (v: unknown): unknown => (typeof v === 'string' ? noIdioma(l, () => tv(v)) : Array.isArray(v) ? v.map(traduzir) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, traduzir(x)])) : v)
    troca = (_r, p) => traduzir(p)
    await rodar(kind)
    expect(state!.error, JSON.stringify((state as any).conduzida?.recusas ?? state)).toBeUndefined()
    const relatorio = lido(kind === 'tf' ? TF : AD)
    expect(relatorio).not.toMatch(/^## (?:A |As |O |Como|Limites$|Resposta à|Decisões)/m)
    for (const r of requests) expect(r.texto.match(/^# .*$/gm)!.join('\n'), r.chave).not.toMatch(/O que fazer|Pergunta de pesquisa/)
  })
})
