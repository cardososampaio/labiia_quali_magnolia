import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/helper/protocol', () => ({ callRust: vi.fn(), emit: vi.fn(), register: vi.fn() }))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { callRust, emit } from '../../../src/helper/protocol'
import { agentDeps } from '../../../src/helper/ai/agent'
import { callTools, say } from '../../../src/helper/ai/fake-provider'
import { LimitError } from '../../../src/helper/ai/providers/errors'
import { timing } from '../../../src/helper/ai/providers/complete'
import type { ModelReply, Turn } from '../../../src/helper/ai/providers/types'
import { pauseRun, resumeRun, settled, startRun, pauseAll, type RunState } from '../../../src/helper/ai/run'
import { Registro, localizar, lotes } from '../../../src/helper/ai/atr-conduzida/registro'
import { idEm, juntar } from '../../../src/helper/ai/atr-conduzida/leitor'
import { semAbertura } from '../../../src/helper/ai/atr-conduzida/mudancas'
import { comCitacoes, problemasDeCitacao } from '../../../src/helper/ai/atr-conduzida/relato'
import { tv, tx, type Idioma } from '../../../src/helper/ai/idioma'
import { noIdioma } from '../../../src/helper/ai/idioma-motor'
import { atrOutgoing } from '../../../src/renderer/labiia/ai/outgoing'
import { Masker } from '../../../src/renderer/labiia/redaction/mask'

const SKILL = join(__dirname, '../../../resources/ai/analise-tematica-reflexiva')
const RAPIDA = join(__dirname, '../../../resources/ai/analise-tematica-rapida')
const D1 = ['Pergunta: como foi?', 'Eu cheguei cedo e fiquei com medo de falar na frente de todos.', 'Depois eu falei e ninguém riu de mim naquele dia.', 'A coordenadora dizia que a palavra era nossa, mas cortava.'].join('\n')
const D2 = ['Pergunta: e na sua turma?', 'Na minha turma quem falava mais eram sempre os mesmos dois.', 'Eu só falava quando alguém me perguntava pelo nome.', 'Um dia parei de ir, e ninguém notou a minha falta.'].join('\n')
const FALAS: Record<string, [linha: number, texto: string][]> = {
  B01: [[2, 'fiquei com medo de falar na frente de todos'], [4, 'a palavra era nossa, mas cortava']],
  B02: [[2, 'quem falava mais eram sempre os mesmos dois'], [3, 'Eu só falava quando alguém me perguntava pelo nome']]
}
const LONGO = 'Um texto suficientemente longo para passar pela conferência de tamanho mínimo que o programa faz em cada campo da resposta, porque respostas vazias não contam como trabalho feito nesta análise.'

interface Req {
  chave: string
  tentativa: number
  system: string
  texto: string
  turns: Turn[]
  effort: string
}

let files: Map<string, string>
let state: RunState | null
let requests: Req[]
/** Changes the answer of a step: receives the default one. */
let troca: (r: Req, padrao: any) => any
let aoVivo: number
let pico: number
/** Steps whose answer takes longer than the others'. */
let lento: RegExp
/** The analysis's language, and a heading of the program's in it. */
let lingua: Idioma
const T = (texto: string): string => noIdioma(lingua, () => tx(texto))

/** The same for the quick analysis's steps. */
function responderRapida(r: Req, bloco: string, ids: (re: RegExp, t?: string) => string[]): any {
  const c = r.chave
  if (c.startsWith('RP-cod-')) {
    const falas = FALAS[bloco]!
    return {
      impressoes: `IMPRESSAO ${bloco}: ${LONGO}`,
      decisao: 'codificado',
      razao: 'o bloco fala de quem pode falar',
      excertos: falas.map(([linha, texto], i) => ({ id: `e${i + 1}`, linha, texto, falante: '', provocacao: '' })),
      codigos: falas.map((_f, i) => ({ rotulo: `CODIGO ${bloco} ${i}`, nota: 'o excerto mostra a condição de falar', excertos: [`e${i + 1}`] }))
    }
  }
  const registro = r.texto.slice(r.texto.indexOf(`# ${T('Códigos e excertos')}`))
  const codigos = ids(/^(C\d{3}) — /gm, registro)
  const candidatos = ids(/^## (TC\d+) — /gm)
  if (c === 'RP-candidatos')
    return {
      fundir: [],
      renomear: [],
      candidatos: [
        { nome: 'CANDIDATO A', conceito: 'falar custa a quem não tem lugar garantido', codigos: codigos.slice(0, 2) },
        { nome: 'CANDIDATO B', conceito: 'a palavra circula entre os mesmos de sempre', codigos: codigos.slice(2, 3) }
      ],
      sem_encaixe: codigos.slice(3).map((codigo) => ({ codigo, razao: 'é um caso à parte dos outros' }))
    }
  if (c.startsWith('RP-releitura'))
    return { leitura: LONGO, achados: [{ tipo: 'contradiz', tema: candidatos[0], bloco: 'B01', linha: 3, texto: 'ninguém riu de mim naquele dia', falante: '', provocacao: '', codigo: '', rotulo: 'CODIGO DA RELEITURA', nota: 'a fala mostra um dia sem custo nenhum' }] }
  if (c === 'RP-finais')
    return {
      destinos: [{ candidato: candidatos[0], destinos: ['manter', 'ampliar'], motivo: 'os trechos sustentam a mesma ideia' }, { candidato: candidatos[1], destinos: ['descartar'], motivo: 'poucos dados para sustentar sozinho' }],
      temas: [{ nome: 'TEMA UNICO', ideia_central: 'falar é uma conquista cobrada de cada um', abrange: 'o custo de tomar a palavra', nao_abrange: 'a forma das reuniões do grupo', subtemas: [], codigos: codigos.filter((x) => x !== 'C004'), origem: [candidatos[0]], excertos_tensao: [] }],
      compartilhados: [],
      sem_encaixe: [{ codigo: 'C004', razao: 'fala de outra situação do grupo' }]
    }
  if (c === 'RP-relatorio')
    return {
      assunto: 'quem pode falar',
      em_resumo: LONGO,
      orientacao: LONGO,
      temas: ids(/^## (TF\d+) — /gm).map((tema) => ({ tema, analise: `${LONGO} {{Q001}} ${LONGO} {{Q003}} ${LONGO}`, divergencias: 'Há um dia sem custo: {{Q005}}.', por_que_tema: LONGO, como_responde: LONGO, apoio: 'denso', sustentacao: LONGO, como_chegou: LONGO })),
      relacoes: LONGO,
      limites: LONGO
    }
  throw new Error(`passo sem resposta no teste: ${c}`)
}

/** A valid answer of every step, made from what the request shows. */
function responder(r: Req): any {
  const ids = (re: RegExp, t = r.texto): string[] => [...new Set([...t.matchAll(re)].map((m) => m[1]!))]
  const c = r.chave
  const bloco = /B\d\d$/.exec(c)?.[0] ?? ''
  if (c.startsWith('RP-')) return responderRapida(r, bloco, ids)
  const nota = (criterio: string, alvo = '') => ({ criterio, alvo, nota: 'adequado', trecho: 'Pergunta', razao: 'compatível com a âncora de adequado' })
  if (c === 'F0-aptidao') return { citacoes: [1, 2, 3].map((linha) => ({ texto: 'x', linha })), classificacao: Object.fromEntries('ABCDEF'.split('').map((k) => [k, 'tema'])), nao_literais: ['X1'] }
  if (c === 'F0-constituicao') {
    const textos = ['objetivo', 'configuracao', 'orientacao_epistemologica', 'inducao_deducao', 'semantico_latente', 'lente_principal', 'lente_rival', 'consequencia_do_estatuto', 'limites', 'etica', 'alinhamento_ia']
    return {
      ...Object.fromEntries(textos.map((k) => [k, `${k}: ${LONGO}`])),
      memo_reflexivo: `MEMO-SECRETO do analista principal. ${LONGO}`,
      fontes: ['D001.txt', 'D002.txt'].map((arquivo) => ({ arquivo, estatuto: 'fala_primaria', observacao: 'entrevista' })),
      contaminacao: [{ item: 'pressuposto da pergunta', origem: 'pergunta', risco: 'procurar o que espera', tratamento: 'hipóteses testadas' }]
    }
  }
  if (c.startsWith('portao-')) {
    const pares = [...r.texto.slice(0, r.texto.indexOf(`# ${T('Pergunta de pesquisa')}`)).matchAll(/^- (.+?)(?: \((T\w+)\))?$/gm)]
    return {
      criterios: pares.map((m) => nota(m[1]!, m[2])),
      temas: ids(/\((T[CF]\d+)\)/g).map((tema) => ({ tema, classificacao: 'padrão de significado', frase: 'a frase que decide' })),
      tema_mais_fraco: 'O ponto mais fraco é a fronteira entre os dois lados do material.',
      problema_mais_grave: 'O problema mais grave é a pouca variação entre fontes.',
      afirmacao_mais_exposta: 'A afirmação sobre a coordenação.',
      mudaria_nota: 'Mais um excerto de outra fonte.'
    }
  }
  if (c.startsWith('correcao-')) return { mudancas: [], temas_novos: [], recusadas: [{ problema: 'fronteira', razao: 'os excertos mostram a diferença' }] }
  if (/^(F1|R)-leitura/.test(c)) {
    const quem = c.startsWith('F1') ? 'MEMO-PRINCIPAL' : 'MEMO-RIVAL'
    return {
      memos: ids(/### (?:Bloco|Bloque|Block) (B\d\d)/g).map((b) => ({ bloco: b, memo: `${quem} ${b}: ${LONGO}` })),
      documentos: ids(/### (?:Bloco|Bloque|Block) B\d\d \((D\d+\.txt)/g).map((arquivo) => ({ arquivo, producao: 'entrevista', movimento: LONGO })),
      tensoes: ['entre falar e calar'],
      hipoteses: ['HIPOTESE-PRINCIPAL: espero encontrar medo'],
      identificadores: []
    }
  }
  if (c === 'F1-sintese') return { ...Object.fromEntries(['diferencas', 'tensoes', 'ausencias', 'dispositivo', 'mudanca', 'memo_reflexivo'].map((k) => [k, LONGO])), hipoteses: ['HIPOTESE-PRINCIPAL: espero encontrar medo'], residuos: [] }
  if (/-(cod|segunda)-B/.test(c)) {
    const falas = FALAS[bloco]!
    return {
      decisao: 'codificado',
      razao: 'o bloco fala de quem pode falar',
      excertos: falas.map(([linha, texto], i) => ({ id: `e${i + 1}`, linha, texto, falante: '', provocacao: '' })),
      codigos: falas.map((_f, i) => ({ rotulo: `${c.startsWith('R') ? 'rival' : 'CODIGO-PRINCIPAL'} ${bloco} ${i}`, nota: 'o excerto mostra a condição de falar', excertos: [`e${i + 1}`] }))
    }
  }
  if (c === 'F2-revisao') return { fundir: [], renomear: [], dividir: [], recusar: [], estrategia: LONGO, relacoes: LONGO, casos_dificeis: LONGO, mudou: LONGO }
  if (c.startsWith('F2-passada2')) return { razao: 'a primeira passada já viu o que importa', novos: [] }
  const codigos = ids(/^(C\d{3}) — /gm)
  const excertos = ids(/^\s*(Q\d{3}) \(/gm)
  const tema = (nome: string, cs: string[]) => ({ nome, conceito: `conceito de ${nome} que une os excertos`, afirmacao: `${nome} é condição e não ponto de partida`, codigos: cs, fronteira: 'não inclui a forma da reunião', variacao: 'há quem fale sem medo', excertos_tensao: [], aposta: 'que falar custe a quem fala' })
  if (c === 'F3-temas' || c === 'R-temas') {
    const p = c === 'R-temas' ? 'TEMA-RIVAL' : 'TEMA-PRINCIPAL'
    return { resposta_provisoria: LONGO, temas: [tema(`${p} A`, codigos.slice(0, 2)), tema(`${p} B`, codigos.slice(2))], codigos_fora: [], alternativas: [{ alternativa: 'um tema só', plausivel: 'mesmo assunto', recusa: 'perderia a diferença' }], visao: LONGO }
  }
  const candidatos = ids(/(TC\d+)/g)
  if (c === 'F4-derrota') return { condicoes: candidatos.map((t) => ({ tema: t, queda: 'se quem fala não relatar nenhum custo', fronteira: 'se os dois temas usarem as mesmas falas', absorcao: 'se um explicar o outro' })) }
  if (c === 'F4-contestacao')
    return {
      temas: candidatos.map((t, i) => ({ tema: t, contraevidencia: i ? [excertos[0]] : [], novos_excertos: i ? [] : [{ arquivo: 'D001.txt', linha: 3, texto: 'ninguém riu de mim naquele dia', falante: '', provocacao: '' }], busca: 'li os dois documentos inteiros procurando falas sem custo', resultado: 'a condição foi atingida só em parte', sem_o_tema: LONGO, perda: 'perde o argumento do custo', critica: 'apoia-se em poucas falas', decisao_proposta: 'revisar' })),
      pares: [{ tema_a: candidatos[0], tema_b: candidatos[1], perda: 'a diferença entre medo e corte', excertos: [excertos[0]], decisao: 'manter separados' }],
      mais_fraco: 'o segundo, porque se apoia em uma fonte só',
      residuos: [{ onde: candidatos[0], perda: 'a hesitação da fala', porque: 'mostra o custo', excertos: [excertos[0]], tratamento: 'preservar como tensão' }]
    }
  if (c === 'F4-guardiao') return { residuos: [{ onde: candidatos[0], perda: 'a hesitação da fala', porque: 'mostra o custo', excertos: [excertos[0]], tratamento: 'preservar' }] }
  if (c === 'F4-decisao') {
    const meus = ids(/^(C\d{3}) — /gm, r.texto.slice(r.texto.indexOf(`# ${T('Seu registro de evidências')}`)))
    const cands = ids(/^## (TC\d+) — /gm, r.texto.slice(0, r.texto.indexOf(`# ${T('Contestação')}`)))
    return {
      comparacao: ['resposta à pergunta', 'riqueza interpretativa', 'conservação experiencial', 'coerência e fronteiras', 'lastro no corpus'].map((questao) => ({ questao, principal: 'a', rival: 'b', julgamento: 'o principal explica mais' })),
      decisoes: cands.map((t) => ({ tema: t, decisao: 'revisar', razao: 'a condição de derrota não foi atingida porque há custo', preservado: '', recusado: '' })),
      temas_finais: [{ ...tema('TEMA-FINAL A', meus.slice(0, 1)), origem: [cands[0]] }, { ...tema('TEMA-FINAL B', meus.slice(1)), origem: [cands[1]] }],
      compartilhados: [],
      codigos_fora: [],
      resposta: LONGO,
      efeito: LONGO
    }
  }
  if (c.startsWith('F4-releitura')) return { decisao: 'coberto', razao: 'os temas dão conta deste bloco inteiro', itens: [] }
  if (c === 'F5-conjunto') return { narrativa: LONGO, relacoes: [], hipoteses: ids(/^(H\d+): /gm).map((id) => ({ id, destino: 'revista', evidencia: `o corpus contraria em ${excertos[0]}` })) }
  if (c.startsWith('F5-passaporte-')) {
    const linha = new RegExp(`## ${c.slice('F5-passaporte-'.length)} — [\\s\\S]*?${T('Códigos: {0}').replace('{0}', '')}(.*)`).exec(r.texto)![1]!
    const registro = r.texto.slice(r.texto.indexOf(`# ${T('Registro de evidências')}`))
    const dele = ids(/(C\d{3})/g, linha).flatMap((k) => ids(/^\s*(Q\d{3}) \(/gm, new RegExp(`^${k} — [\\s\\S]*?(?=^C\\d{3} — |$(?![\\s\\S]))`, 'm').exec(registro)![0]))
    return { ancoras: dele.slice(0, 2).map((excerto) => ({ excerto, afirmacao: 'falar tem um custo para quem fala', faz: 'mostra o custo na escolha da palavra' })), evidencia_decisiva: dele.slice(0, 1), tensoes: [], busca_contraevidencia: 'procurei nas duas entrevistas falas sem custo', historia: 'o tema nasceu da codificação e foi revisto', rival_mais_forte: 'a leitura pelas regras da reunião', residuo: 'o tom da voz', tratamento_residuo: '', incerteza: 'poucas falas sustentam este ponto' }
  }
  if (c.startsWith('F5-adequacao')) return { itens: ids(/^## \S+ (\d+)/gm).map((n) => ({ item: Number(n), resposta: 'sustenta', razao: 'a fala diz isso' })) }
  if (c === 'F5-ajuste') return { itens: ids(/^## \S+ (\d+)/gm).map((n) => ({ item: Number(n), acao: 'reescrever afirmação', excerto: '', afirmacao: 'nesta fala, falar aparece como custo', faz: 'mostra o custo naquela fala' })) }
  if (c === 'F6-relatorio') {
    const finais = ids(/^## (TF\d+) — /gm)
    return {
      titulo: 'Falar é uma conquista que o grupo cobra',
      ...Object.fromEntries(['resumo', 'pergunta_e_corpus', 'como_foi_feita', 'resposta_geral', 'relacoes', 'limites', 'conclusao'].map((k) => [k, `${LONGO} ${LONGO}`])),
      temas: finais.map((t) => ({ tema: t, relacao: 'um prepara o outro', texto: `${LONGO} ${LONGO}\n\n{{Q001}}\n\n${LONGO} ${LONGO} Em outra fala, {{${excertos.find((q) => q !== 'Q001')}}}, o custo reaparece. ${LONGO}` }))
    }
  }
  if (c === 'F6-fechamento') return { mudancas: [], recusadas: [], alertas: [], sobrealegacao: [], em_aberto: 'conferir com quem participou se o custo faz sentido' }
  throw new Error(`passo sem resposta no teste: ${c}`)
}

const auditoria = (): any => {
  const linhas = (files.get('evidencias.jsonl') ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const finais = linhas.filter((l) => l.tipo === 'tema' && l.fase === 'final')
  const dentro = new Set(finais.flatMap((t) => t.codigos))
  const erros = finais.length ? linhas.filter((l) => l.tipo === 'codigo' && l.estado === 'ativo' && !dentro.has(l.id)).map((l) => ({ codigo: 'E05', mensagem: 'código fora', ref: l.id })) : []
  return { erros, alertas: [], cobertura: { estado: 'integral' }, diff_temas: { efeito: 'estrutural' }, distribuicao: {} }
}

beforeEach(() => {
  files = new Map([
    ['corpus/D001.txt', D1],
    ['corpus/D002.txt', D2],
    ['programa/blocos.jsonl', [
      { bloco: 'B01', arquivo: 'D001.txt', linha_inicio: 1, linha_fim: 4, caracteres: D1.length },
      { bloco: 'B02', arquivo: 'D002.txt', linha_inicio: 1, linha_fim: 4, caracteres: D2.length }
    ].map((b) => JSON.stringify(b)).join('\n')]
  ])
  for (const f of ['SKILL.md', 'referencias/rubrica-e-ancoras.md', 'referencias/evidencias-e-relato.md', 'referencias/execucao-e-isolamento.md', 'referencias/contestabilidade-interpretativa.md', 'referencias/fundamentos-atr.md', 'referencias/qualidade-analitica.md', 'referencias/ia-em-at.md', 'scripts/aptidao/tarefa.md', 'scripts/aptidao/microcorpus.txt']) {
    files.set(`skill/${f}`, readFileSync(join(SKILL, f), 'utf8'))
  }
  state = null
  requests = []
  lento = /^nenhum$/
  lingua = 'pt'
  troca = (_r, p) => p
  aoVivo = 0
  pico = 0
  vi.spyOn(timing, 'sleep').mockResolvedValue(undefined)
  vi.mocked(emit).mockReset()
  vi.mocked(callRust).mockReset()
  vi.mocked(callRust).mockImplementation(async (method: string, params: any): Promise<any> => {
    switch (method) {
      case 'ai.tools.descriptions':
        return { anonimizar: 'anonimiza', auditar_analise: 'audita' }
      case 'ai.state.save':
        state = structuredClone(params.state)
        return {}
      case 'ai.state.load':
        return { state: structuredClone(state) }
      case 'ai.workspace.list':
        return [...files].map(([path, text]) => ({ path, size: text.length }))
      case 'ai.workspace.write':
      case 'ai.program.write':
        files.set(params.path, params.text)
        return {}
      case 'ai.workspace.readAll': {
        const text = files.get(params.path)
        if (text === undefined) throw new Error('not-found')
        return { text }
      }
      case 'ai.calls.append':
        files.set('chamadas.jsonl', (files.get('chamadas.jsonl') ?? '') + JSON.stringify(params.line) + '\n')
        return {}
      case 'ai.atr.verificar_citacoes': {
        if (params.modo === 'inventario') return { exit_code: 0 }
        const out = files.get(params.input)!.split('\n').filter(Boolean).map((l) => {
          const c = JSON.parse(l)
          const ok = files.get(`${params.base}/${c.source}`)!.includes(c.text)
          return JSON.stringify({ citation_id: c.citation_id, source: c.source, declared_locator: c.declared_locator, computed_locators: [c.declared_locator], status: ok ? 'verified_exact' : 'not_found' })
        })
        files.set(params.output, out.join('\n'))
        return { exit_code: 0 }
      }
      case 'ai.atr.auditar':
        files.set(params.output, params.subcomando === 'integridade' ? JSON.stringify(auditoria()) : params.subcomando === 'aptidao' ? '{"resultado":"apto"}' : params.subcomando === 'sobrealegacao' ? '{"itens":[]}' : params.subcomando === 'privacidade' ? '{"candidatos":[]}' : '# Genealogia')
        return { exit_code: 0 }
      default:
        throw new Error(`unknown-method: ${method}`)
    }
  })
  agentDeps.complete = async (model, system, turns, _tools, opts): Promise<ModelReply> => {
    const m = /^run1-(.*)-t(\d+)$/.exec(opts.sessionId)!
    const r: Req = { chave: m[1]!, tentativa: Number(m[2]), system, texto: (turns[0] as { content: string }).content, turns: structuredClone(turns), effort: model.effort }
    requests.push(r)
    aoVivo++
    pico = Math.max(pico, aoVivo)
    await new Promise((ok) => setTimeout(ok, lento.test(r.chave) ? 60 : 1))
    aoVivo--
    const v = troca(r, responder(r))
    if (v instanceof Error) throw v
    if (typeof v === 'string') return say(v)
    return callTools([['entregar', v]])
  }
})

afterEach(async () => {
  await pauseAll(50)
  await settled()
  vi.restoreAllMocks()
})

const spec = (over: Record<string, unknown> = {}, atr: Record<string, unknown> = {}) => ({
  id: 'run1',
  kind: 'atr',
  main: { service: 'openai', model: 'principal', effort: 'xhigh' },
  secondary: { service: 'openai', model: 'principal', effort: 'high' },
  anonymize: false,
  system: '',
  firstMessage: 'pergunta',
  doneFiles: [],
  atrFlow: 3,
  atr: { question: 'Quem pode falar no grupo?', depth: 'essencial', source: 'documents', ...atr },
  ...over
})
/** The method in the analysis's language, and answers with the values of
 *  the closed lists as the model sees them in that language. */
function emOutraLingua(l: 'es' | 'en'): void {
  lingua = l
  for (const f of [...files.keys()]) if (f.startsWith('skill/')) files.set(f, readFileSync(join(`${SKILL}-${l}`, f.slice('skill/'.length)), 'utf8'))
  const traduzir = (v: unknown): unknown =>
    typeof v === 'string' ? noIdioma(l, () => tv(v)) : Array.isArray(v) ? v.map(traduzir) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, traduzir(x)])) : v
  troca = (_r, p) => traduzir(p)
}
async function rodar(over = {}, atr = {}): Promise<void> {
  await startRun(spec(over, atr))
  await settled()
}
const lido = (p: string): string => files.get(p) ?? ''
const vezes = (chave: string): number => requests.filter((r) => r.chave === chave).length

describe('análise temática conduzida pelo programa', () => {
  it('vai de F0 a F6, grava os arquivos da análise e só então termina', async () => {
    await rodar()
    expect(state!.error).toBeUndefined()
    expect(state!.status).toBe('done')
    for (const f of ['00-constituicao-analitica', '01-familiarizacao', '02-codificacao-reflexiva', '03-temas-candidatos', '04-contestacao-e-revisao', '05-temas-finais-e-passaportes', '06-relatorio-final', '07-dossie-de-auditoria']) expect(lido(`saida/${f}.md`), f).not.toBe('')
    expect(lido('saida/06-relatorio-final.md')).toContain('> “fiquei com medo de falar na frente de todos” (D001.txt, linha 2)')
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('ATR autônoma completa no escopo declarado')
    // Without `undefined` or an id where a text should be.
    for (const [p, t] of files) if (p.startsWith('saida/') || p.startsWith('rival/')) expect(t, p).not.toMatch(/undefined|\{\{|\[object/)
  })

  it('manda o analista principal no esforço escolhido e quem avalia no secundário', async () => {
    await rodar()
    expect(requests.filter((r) => r.chave.startsWith('F2-cod')).every((r) => r.effort === 'xhigh')).toBe(true)
    expect(requests.filter((r) => /^(portao|R-|F4-(derrota|contestacao|releitura)|F5-adequacao)/.test(r.chave)).every((r) => r.effort === 'high')).toBe(true)
  })

  it('nunca tem mais de seis pedidos ao mesmo tempo, e só um em modelo local', async () => {
    await rodar()
    expect(pico).toBeGreaterThan(1)
    expect(pico).toBeLessThanOrEqual(6)
    pico = 0
    state = null
    const local = { service: 'ollama', model: 'local', effort: 'high', contextTokens: 200000 }
    await rodar({ main: local, secondary: local })
    expect(state!.status).toBe('done')
    expect(pico).toBe(1)
  })

  it('o rival não recebe nada do analista principal além da constituição, sem o memo reflexivo', async () => {
    await rodar()
    const rival = requests.filter((r) => r.chave.startsWith('R-'))
    expect(rival.length).toBeGreaterThan(3)
    for (const r of rival) expect(JSON.stringify(r.turns) + r.system).not.toMatch(/MEMO-SECRETO|MEMO-PRINCIPAL|HIPOTESE-PRINCIPAL|CODIGO-PRINCIPAL|TEMA-PRINCIPAL/)
  })

  it('o mapa do rival só chega ao analista principal depois da contestação', async () => {
    await rodar()
    const com = requests.filter((r) => !r.chave.startsWith('R-') && /TEMA-RIVAL/.test(r.texto)).map((r) => r.chave)
    expect(com[0]).toBe('F4-decisao')
    expect(requests.findIndex((r) => r.chave === 'F4-contestacao')).toBeLessThan(requests.findIndex((r) => r.chave === 'F4-decisao'))
  })

  it('o contestador escreve as condições de derrota sem ver evidência nem a aposta do autor', async () => {
    await rodar()
    const t = requests.find((r) => r.chave === 'F4-derrota')!.texto
    expect(t).toContain('TEMA-PRINCIPAL A')
    expect(t).not.toMatch(/Q\d{3}|que falar custe a quem fala/)
  })

  it('a adequação é julgada sem o nome do tema', async () => {
    await rodar()
    expect(requests.find((r) => r.chave === 'F5-adequacao')!.texto).not.toMatch(/TEMA-|TF\d/)
  })

  it('codificação vazia não chega aos temas: a análise para com erro', async () => {
    troca = (r, p) => (r.chave.startsWith('F2-cod') ? { ...p, excertos: [], codigos: [] } : p)
    await rodar()
    expect(state!.status).toBe('error')
    expect(vezes('F2-cod-B01')).toBe(3)
    expect(vezes('F2-revisao')).toBe(0)
    expect(vezes('F3-temas')).toBe(0)
  })

  it('bloco sem material só fecha com a segunda leitura, que não vê a primeira', async () => {
    troca = (r, p) => (r.chave === 'F2-cod-B02' ? { decisao: 'sem_material', razao: 'RAZAO-DA-PRIMEIRA: nada neste bloco fala de quem pode falar no grupo', excertos: [], codigos: [] } : p)
    await rodar()
    const segunda = requests.find((r) => r.chave === 'F2-segunda-B02')!
    expect(segunda.texto).not.toContain('RAZAO-DA-PRIMEIRA')
    // The second reading found material, and what it found is in the record.
    expect(lido('evidencias.jsonl')).toContain('Eu só falava quando alguém me perguntava pelo nome')
    expect(state!.status).toBe('done')
  })

  it('excerto que não está no corpus volta com o trecho parecido e, se insistir, vira paráfrase', async () => {
    troca = (r, p) => (r.chave === 'F2-cod-B01' ? { ...p, excertos: [p.excertos[0], { ...p.excertos[1], texto: 'a palavra era de todos nós, mas ela cortava' }] } : p)
    await rodar()
    expect(vezes('F2-cod-B01')).toBe(3)
    expect(JSON.stringify(requests.find((r) => r.chave === 'F2-cod-B01' && r.tentativa === 2)!.turns)).toContain('a palavra era nossa, mas cortava')
    const linha = lido('evidencias.jsonl').split('\n').find((l) => l.includes('de todos nós'))!
    expect(JSON.parse(linha).forma).toBe('parafrase')
    expect(lido('citacoes.jsonl')).not.toContain('de todos nós')
    expect(lido('saida/06-relatorio-final.md')).not.toContain('de todos nós')
  })

  it('citação inventada não chega ao relatório', async () => {
    troca = (r, p) => (r.chave === 'F6-relatorio' && r.tentativa === 1 ? { ...p, conclusao: `${p.conclusao} Como disse alguém, “eu nunca mais voltei a falar naquele lugar”.` } : p)
    await rodar()
    expect(vezes('F6-relatorio')).toBe(2)
    expect(lido('saida/06-relatorio-final.md')).not.toContain('nunca mais voltei')
  })

  it('portão insuficiente corrige uma vez e reavalia só o que falhou; se continuar, nunca vira completa', async () => {
    troca = (r, p) => (r.chave.startsWith('portao-F2') ? { ...p, criterios: p.criterios.map((c: any) => (c.criterio === 'especificidade' ? { ...c, nota: 'insuficiente' } : c)) } : p)
    await rodar()
    expect(vezes('correcao-F2')).toBe(1)
    const de = requests.filter((r) => r.chave.startsWith('portao-F2'))
    expect(de.map((r) => r.chave)).toEqual(['portao-F2', 'portao-F2-reavaliacao'])
    expect(de[1]!.texto).toContain('- especificidade')
    expect(de[1]!.texto).not.toContain('- lastro')
    expect(state!.status).toBe('done')
    const dossie = lido('saida/07-dossie-de-auditoria.md')
    expect(dossie).toContain('portões interpretativos não aprovados: F2')
    expect(dossie + lido('saida/06-relatorio-final.md')).not.toContain('ATR autônoma completa')
  })

  it('nota frágil corrige sem reavaliar', async () => {
    troca = (r, p) => (r.chave === 'portao-F3' ? { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil' })) } : p)
    await rodar()
    expect(vezes('correcao-F3')).toBe(1)
    expect(vezes('portao-F3-reavaliacao')).toBe(0)
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('ATR autônoma completa')
  })

  it('memos que não cabem em um pedido não param a análise: a correção leva os que o parecer cita', async () => {
    const LONGOS = 'Um movimento da fala, anotado com vagar. '.repeat(1500)
    troca = (r, p) => {
      if (/^(F1|R)-leitura/.test(r.chave)) return { ...p, memos: p.memos.map((m: any) => ({ ...m, memo: `${m.memo} ${LONGOS}` })) }
      if (r.chave === 'portao-F1') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil', razao: 'o memo de B02 é um molde' })) }
      if (r.chave === 'correcao-F1') return { mudancas: [{ alvo: 'texto', campo: 'memo_B02', valor: `MEMO-REFEITO ${LONGO}`, valores: [], motivo: 'era um molde' }], temas_novos: [], recusadas: [] }
      return p
    }
    const m = { service: 'openai', model: 'principal', effort: 'high', contextTokens: 78_000 }
    await rodar({ main: m, secondary: m })
    expect(state!.error).toBeUndefined()
    expect(state!.status).toBe('done')
    const pedido = requests.find((r) => r.chave === 'correcao-F1')!.texto
    expect(pedido).toContain('## memo_B02')
    expect(pedido).not.toContain('## memo_B01')
    // The memo corrected is the one used from then on, and the other stays.
    expect(lido('saida/01-familiarizacao.md')).toContain('MEMO-REFEITO')
    expect(lido('saida/01-familiarizacao.md')).toContain('MEMO-PRINCIPAL B01')
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('não couberam no pedido de correção')
  })

  it('tema que é resumo de tópico reprova mesmo com notas boas e pode ser reconstruído', async () => {
    troca = (r, p) => {
      if (r.chave === 'portao-F3') return { ...p, temas: p.temas.map((t: any) => (t.tema === 'TC1' ? { ...t, classificacao: 'resumo de tópico' } : t)) }
      if (r.chave === 'correcao-F3') return { mudancas: [{ alvo: 'TC1', campo: 'retirar', valor: '', valores: [], motivo: 'era só um assunto' }], temas_novos: [{ nome: 'TEMA-PRINCIPAL refeito', conceito: 'o medo como regra da sala inteira', afirmacao: 'o medo organiza quem fala e quem cala', codigos: ['C001', 'C002'], fronteira: 'não inclui a coordenação', variacao: 'há quem fale sem medo', excertos_tensao: [], aposta: 'que o medo apareça antes da fala' }], recusadas: [] }
      return p
    }
    await rodar()
    expect(state!.status).toBe('done')
    expect(requests.find((r) => r.chave === 'portao-F3-reavaliacao')!.texto).toContain('(TC3)')
    expect(lido('saida/03-temas-candidatos.md')).toContain('TC3')
    expect(lido('saida/03-temas-candidatos.md')).not.toContain('TC1')
    expect(lido('saida/correcoes-F3.md')).toContain('era só um assunto')
  })

  it('parecer que não aponta nenhum ponto fraco conta como avaliação não feita', async () => {
    troca = (r, p) => (r.chave === 'portao-F1' ? { ...p, problema_mais_grave: 'Não há problema grave nesta fase.' } : p)
    await rodar()
    expect(vezes('portao-F1')).toBe(3)
    expect(state!.status).toBe('done')
    expect(lido('saida/portao-F1.md')).toContain('resultado: FAIL')
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('avaliação não feita')
  })

  it('âncora que não se relaciona com a afirmação é corrigida uma vez e, se falhar de novo, sai', async () => {
    troca = (r, p) => (r.chave.startsWith('F5-adequacao') ? { itens: p.itens.map((x: any) => (x.item === 2 || r.chave.endsWith('reconferencia') ? { ...x, resposta: 'não se relaciona' } : x)) } : p)
    await rodar()
    expect(vezes('F5-ajuste')).toBe(1)
    expect(vezes('F5-adequacao-reconferencia')).toBe(1)
    expect(state!.status).toBe('done')
    expect(lido('saida/05-temas-finais-e-passaportes.md')).toMatch(/retirado das âncoras|única âncora do tema/)
  })

  it('um trecho mal copiado pelo avaliador fica marcado; muitos fazem refazer a avaliação', async () => {
    troca = (r, p) => {
      if (r.chave === 'portao-F3') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, trecho: 'palavras que não estão lá' })) }
      if (r.chave === 'portao-F4' && r.tentativa === 1) return { ...p, criterios: p.criterios.map((c: any) => ({ ...c, trecho: 'palavras que não estão lá' })) }
      return p
    }
    await rodar()
    expect(vezes('portao-F3')).toBe(1)
    expect(lido('saida/portao-F3.md')).toContain('palavras que não estão lá (não localizado no material com estas palavras)')
    expect(vezes('portao-F4')).toBe(2)
  })

  it('uma referência errada num item não derruba a resposta nem entra no registro', async () => {
    troca = (r, p) =>
      r.chave === 'F4-contestacao'
        ? {
            ...p,
            temas: p.temas.map((t: any) => ({ ...t, contraevidencia: ['Q999', ...t.contraevidencia], novos_excertos: [...t.novos_excertos, { arquivo: 'D009.txt', linha: 1, texto: 'fala de um documento que não existe', falante: '', provocacao: '' }] })),
            residuos: [...p.residuos, { ...p.residuos[0], onde: '', perda: '' }]
          }
        : p
    await rodar()
    expect(vezes('F4-contestacao')).toBe(3)
    expect(state!.status).toBe('done')
    for (const [f, t] of files) if (f.startsWith('saida/') || f.endsWith('evidencias.jsonl')) expect(t, f).not.toMatch(/Q999|documento que não existe/)
  })

  it('guarda por que uma resposta foi recusada, fora do registro de chamadas e do erro na tela', async () => {
    troca = (r, p) => (r.chave === 'F4-contestacao' ? { ...p, temas: p.temas.slice(1) } : p)
    await rodar()
    expect(state!.status).toBe('error')
    expect(JSON.stringify(state)).toContain('grave: falta o teste de TC1')
    expect(lido('chamadas.jsonl')).not.toContain('falta o teste')
  })

  it('correção de portão que não serve não para a análise: o portão fica como estava', async () => {
    troca = (r, p) => (r.chave === 'portao-F3' ? { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'insuficiente' })) } : r.chave === 'correcao-F3' ? {} : p)
    await rodar()
    expect(state!.status).toBe('done')
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('os problemas apontados no parecer continuam sem correção')
    expect(lido('saida/07-dossie-de-auditoria.md')).not.toContain('ATR autônoma completa')
  })

  it('aceita o identificador escrito com o nome do tema ao lado, em qualquer passo', async () => {
    const nomear = (o: any): any =>
      Array.isArray(o) ? o.map(nomear)
      : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^(tema|tema_a|tema_b|alvo|codigo)$/.test(k) && /^(TC|TF|T|C)\d+$/.test(v) ? `${v} — O nome escrito ao lado` : nomear(v)]))
      : o
    await rodar()
    const chamadas = state!.calls
    const relatorio = lido('saida/06-relatorio-final.md')
    state = null
    for (const f of [...files.keys()]) if (!/^(corpus|skill|programa\/blocos)/.test(f)) files.delete(f)
    troca = (_r, p) => nomear(p)
    await rodar()
    expect(state!.status).toBe('done')
    expect(state!.calls).toBe(chamadas)
    expect(lido('saida/06-relatorio-final.md')).toBe(relatorio)
  })

  it('não adivinha o tema quando o texto cita mais de um', () => {
    expect(idEm('TC1 — O controle invisível')).toBe('TC1')
    expect(idEm('O tema TC2')).toBe('TC2')
    expect(idEm('entre TC1 e TC2')).toBe('entre TC1 e TC2')
    expect(idEm('TC10')).toBe('TC10')
    expect(idEm('texto')).toBe('texto')
  })

  it('um tema reescrito e também entregue como novo continua sendo um só', async () => {
    troca = (r, p) => {
      if (r.chave === 'portao-F5') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil' })) }
      if (r.chave !== 'correcao-F5') return p
      const novo = { conceito: LONGO, afirmacao: LONGO, codigos: ['C001'], fronteira: LONGO, variacao: LONGO, excertos_tensao: [], aposta: LONGO, origem: ['TC1'] }
      return {
        mudancas: [{ alvo: 'TF1', campo: 'nome', valor: 'Um nome refeito para o tema um', motivo: 'pedido do parecer' }],
        temas_novos: [{ ...novo, nome: 'Um nome refeito para o tema um' }],
        recusadas: []
      }
    }
    await rodar()
    expect(state!.status).toBe('done')
    const temas = lido('saida/06-relatorio-final.md').match(/^### .+$/gm)!
    expect(temas.filter((t) => t.includes('Um nome refeito'))).toHaveLength(1)
    expect(temas).toHaveLength(2)
  })

  it('numa nova tentativa, o que não foi reenviado fica como estava, e tudo é conferido de novo', async () => {
    const antes = { titulo: 'a', temas: [{ tema: 'TF1', texto: 'x' }, { tema: 'TF2 — Nome', texto: 'y' }] }
    expect(juntar(antes, { temas: [{ tema: 'TF2', texto: 'z' }] }, { temas: ['tema'] })).toEqual({ titulo: 'a', temas: [{ tema: 'TF1', texto: 'x' }, { tema: 'TF2', texto: 'z' }] })
    expect(juntar(antes, { temas: [] })).toEqual({ titulo: 'a', temas: [] })
    expect(juntar(null, { titulo: 'b' })).toEqual({ titulo: 'b' })
    troca = (r, p) => (r.chave !== 'F4-contestacao' ? p : r.tentativa === 1 ? { ...p, temas: p.temas.slice(1) } : { temas: p.temas.slice(0, 1) })
    await rodar()
    expect(state!.status).toBe('done')
    expect(vezes('F4-contestacao')).toBe(2)
  })

  it('reconhece o excerto citado pelas palavras, só quando elas apontam um único', () => {
    const reg = new Registro()
    reg.novaFonte('D001.txt', 'fala_primaria')
    const f = { arquivo: 'D001.txt', falante: '', provocacao: '', forma: 'literal' as const, contexto: '', localizador: 'linha 1' }
    const q1 = reg.novoExcerto({ ...f, texto: 'Eu cheguei cedo e fiquei com medo' })
    reg.novoExcerto({ ...f, texto: 'Eu cheguei cedo e fui embora' })
    expect(reg.excertoEm('“Eu cheguei cedo e fiquei com medo.”')).toBe(q1.id)
    expect(reg.excertoEm('Eu cheguei cedo e')).toBe('Eu cheguei cedo e')
  })

  it('adianta o passo seguinte durante o portão e aproveita a resposta quando nada mudou', async () => {
    lento = /^portao-F[0-4]$/
    /** What had been asked for by the time each gate answered. */
    const antes: Record<string, string[]> = {}
    troca = (r, p) => {
      if (r.chave.startsWith('portao-')) antes[r.chave] = requests.map((x) => x.chave)
      return p
    }
    await rodar()
    expect(state!.status).toBe('done')
    for (const [gate, passo] of [['portao-F0', 'F1-leitura-1'], ['portao-F1', 'F2-cod-B01'], ['portao-F2', 'F3-temas'], ['portao-F3', 'F4-contestacao'], ['portao-F4', 'F5-passaporte-TF1']]) expect(antes[gate!], gate).toContain(passo)
    expect(new Set(requests.map((r) => r.chave)).size).toBe(requests.length)
    expect(lido('saida/07-dossie-de-auditoria.md')).toContain('| F3.temas * |')
  })

  it('o que foi adiantado é refeito quando o portão muda o texto em que se apoiava', async () => {
    lento = /^portao-F0$/
    troca = (r, p) => {
      if (r.chave === 'portao-F0') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil' })) }
      if (r.chave === 'correcao-F0') return { mudancas: [{ alvo: 'texto', campo: 'objetivo', valor: `OBJETIVO-CORRIGIDO ${LONGO}`, motivo: 'pedido do parecer' }], recusadas: [] }
      if (r.chave === 'F1-leitura-1') return { ...p, memos: p.memos.map((m: any) => ({ ...m, memo: `${r.texto.includes('OBJETIVO-CORRIGIDO') ? 'LIDO-DEPOIS' : 'LIDO-ANTES'} ${LONGO}` })) }
      return p
    }
    await rodar()
    expect(state!.status).toBe('done')
    expect(vezes('F1-leitura-1')).toBe(2)
    expect(lido('saida/01-familiarizacao.md')).toContain('LIDO-DEPOIS')
    for (const [f, x] of files) expect(x, f).not.toContain('LIDO-ANTES')
    expect(requests.filter((r) => r.chave.startsWith('F2-cod')).every((r) => r.texto.includes('LIDO-DEPOIS'))).toBe(true)
  })

  it('depois de um portão que muda algo, a sequência adiantada não abre mais nenhum pedido', async () => {
    // The defeat conditions are still being written when the gate asks for changes.
    lento = /^F4-derrota$/
    troca = (r, p) => {
      if (r.chave === 'portao-F3') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil' })) }
      if (r.chave === 'correcao-F3') return { mudancas: [{ alvo: 'TC1', campo: 'nome', valor: 'O grupo decide quem fala antes de a conversa começar', motivo: 'pedido do parecer' }], recusadas: [] }
      return p
    }
    await rodar()
    expect(state!.status).toBe('done')
    expect(vezes('F4-derrota')).toBe(2)
    expect(vezes('F4-contestacao')).toBe(1)
  })

  it('com muitos blocos, o pedido adiantado que ainda esperava vez não é enviado, e a correção não fica para o fim da fila', async () => {
    files.set('programa/blocos.jsonl', Array.from({ length: 24 }, (_, i) => JSON.stringify({ bloco: `B${String(i + 1).padStart(2, '0')}`, arquivo: i < 12 ? 'D001.txt' : 'D002.txt', linha_inicio: 1, linha_fim: 4, caracteres: 100 })).join('\n'))
    lento = /^F2-cod/
    troca = (r, p) => {
      if (r.chave === 'portao-F1') return { ...p, criterios: p.criterios.map((c: any, i: number) => (i ? c : { ...c, nota: 'frágil' })) }
      if (r.chave === 'correcao-F1') {
        pauseRun('run1')
        return { mudancas: [], recusadas: [{ problema: 'x', razao: LONGO }] }
      }
      return p
    }
    await rodar()
    const pedidos = requests.map((r) => r.chave)
    expect(pedidos).toContain('correcao-F1')
    const antes = pedidos.slice(0, pedidos.indexOf('correcao-F1')).filter((c) => c.startsWith('F2-cod'))
    expect(antes.length).toBeGreaterThan(0)
    expect(antes.length).toBeLessThanOrEqual(6)
  })

  it('aceita o critério e o tema escritos juntos no parecer', async () => {
    troca = (r, p) => (r.chave.startsWith('portao-') ? { ...p, criterios: p.criterios.map((c: any) => (c.alvo ? { ...c, criterio: `${c.criterio} (${c.alvo})`, alvo: '' } : c)) } : p)
    await rodar()
    expect(state!.status).toBe('done')
    expect(vezes('portao-F3')).toBe(1)
    expect(vezes('portao-F5')).toBe(1)
  })

  it('na Aprofundada, há segunda passada e guardião próprio', async () => {
    await rodar({}, { depth: 'aprofundada' })
    expect(state!.status).toBe('done')
    expect(vezes('F2-passada2-B01')).toBe(1)
    expect(vezes('F4-guardiao')).toBe(1)
  })

  it('recusa por excesso de pedidos é tentada de novo sozinha e não para a análise', async () => {
    let recusas = 0
    troca = (r, p) => (r.chave === 'F2-cod-B02' && recusas++ === 0 ? new LimitError('chatgpt: http_429') : p)
    await rodar()
    expect(state!.status).toBe('done')
    expect(vezes('F2-cod-B02')).toBe(2)
  })

  it('limite do plano para a análise como limite, sem insistir', async () => {
    troca = (r, p) => (r.chave === 'F2-cod-B02' ? new LimitError('chatgpt: usage_limit_exceeded') : p)
    await rodar()
    expect(state!.status).toBe('limit')
    expect(vezes('F2-cod-B02')).toBe(1)
  })

  it('parar em qualquer passo e retomar dá os mesmos arquivos, sem repetir passo concluído', async () => {
    await rodar()
    const inteira = new Map(files)
    const chaves = [...new Set(requests.map((r) => r.chave))]
    const semHora = (t: string): string => t.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'HORA').replace(/\| \d+ \| (\d+) \|$/gm, '| s | $1 |')
    const corpo = ['corpus/D001.txt', 'corpus/D002.txt', 'programa/blocos.jsonl', ...[...files.keys()].filter((k) => k.startsWith('skill/'))].map((k) => [k, files.get(k)!] as [string, string])
    for (const alvo of chaves) {
      files = new Map(corpo)
      state = null
      requests = []
      let parou = false
      troca = (r, p) => {
        if (r.chave === alvo && !parou) {
          parou = true
          return new LimitError('chatgpt: usage_limit_exceeded')
        }
        return p
      }
      await rodar()
      expect(state!.status, alvo).toBe('limit')
      await resumeRun('run1')
      await settled()
      expect(state!.status, alvo).toBe('done')
      for (const c of chaves) expect(vezes(c), `${alvo} → ${c}`).toBe(c === alvo ? 2 : 1)
      for (const p of ['evidencias.jsonl', 'rival/evidencias.jsonl', 'saida/05-temas-finais-e-passaportes.md', 'saida/06-relatorio-final.md']) expect(semHora(files.get(p)!), `${alvo} → ${p}`).toBe(semHora(inteira.get(p)!))
    }
  }, 60000)

  it('pausar espera os pedidos em andamento e os guarda', async () => {
    troca = (r, p) => {
      if (r.chave === 'F2-cod-B01') pauseRun('run1')
      return p
    }
    await rodar()
    expect(state!.status).toBe('paused')
    troca = (_r, p) => p
    await resumeRun('run1')
    await settled()
    expect(state!.status).toBe('done')
  })

  it('usa a cópia anonimizada e refaz a troca com o que a leitura ainda achou', async () => {
    const base = vi.mocked(callRust).getMockImplementation()!
    files.set('corpus/D001.txt', D1.replace('A coordenadora', 'Joana'))
    vi.mocked(callRust).mockImplementation(async (method: string, params: any): Promise<any> => {
      if (method !== 'ai.anonymize') return base(method, params)
      for (const n of ['D001.txt', 'D002.txt']) {
        let t = files.get(`corpus/${n}`)!
        for (const x of params.nomes) t = t.replaceAll(x.texto, '[PESSOA_1]')
        files.set(`corpus-anonimizado/${n}`, t)
      }
      return {}
    })
    const completar = agentDeps.complete
    agentDeps.complete = async (m, s, t, tools, o) => (o.sessionId.includes('anonimizar') ? say('[]') : completar(m, s, t, tools, o))
    troca = (r, p) => (r.chave.startsWith('F1-leitura') ? { ...p, identificadores: [{ texto: 'Joana', classe: 'PESSOA' }] } : p)
    await rodar({ anonymize: true })
    expect(state!.status).toBe('done')
    const depois = requests.filter((r) => !/^(F0|portao-F0|F1-leitura)/.test(r.chave))
    expect(depois.some((r) => r.texto.includes('[PESSOA_1] dizia'))).toBe(true)
    expect(depois.every((r) => !r.texto.includes('Joana'))).toBe(true)
  })

  it('aceita a resposta em JSON no texto, sem ferramenta', async () => {
    troca = (_r, p) => '```json\n' + JSON.stringify(p) + '\n```'
    await rodar()
    expect(state!.status).toBe('done')
  })

  it('o registro de chamadas tem o passo e nunca texto do corpus', async () => {
    await rodar()
    const log = lido('chamadas.jsonl')
    expect(log).toContain('"passo":"F2.cod.B01"')
    expect(log).not.toContain('medo de falar')
  })
})

describe('citações pelo identificador', () => {
  const reg = new Registro()
  reg.novaFonte('D001.txt', 'fala_primaria')
  reg.novoExcerto({ arquivo: 'D001.txt', forma: 'literal', texto: 'eu fui  e\nvoltei com medo de falar', localizador: 'linhas 2-3', contexto: 'linhas 1-4' })
  reg.novoExcerto({ arquivo: 'D001.txt', forma: 'parafrase', texto: 'a pessoa foi embora cedo', localizador: 'linha 5', contexto: 'linhas 1-9' })
  it('recusa identificador inexistente, paráfrase, trecho que não está no excerto e fala digitada', () => {
    expect(problemasDeCitacao(reg, 'Assim: {{Q001}} e {{Q001|voltei com medo}}.')).toEqual([])
    expect(problemasDeCitacao(reg, '{{Q009}}')).toHaveLength(1)
    expect(problemasDeCitacao(reg, '{{Q002}}')).toHaveLength(1)
    expect(problemasDeCitacao(reg, '{{Q001|voltei sem medo}}')).toHaveLength(1)
    expect(problemasDeCitacao(reg, 'Disse “eu nunca mais quis falar com ninguém”.')).toHaveLength(1)
  })
  it('põe o texto do corpus e o lugar, sem repetir as aspas do modelo', () => {
    expect(comCitacoes(reg, 'Diz “{{Q001|voltei com medo}}” ali.')).toBe('Diz “voltei com medo” (D001.txt, linhas 2-3) ali.')
  })
})

describe('localizar um excerto', () => {
  const doc = { arquivo: 'a', linhas: ['um dois três', 'repete aqui', 'quatro “cinco” seis', 'repete aqui'] }
  it('devolve o texto do corpus, com espaços e aspas diferentes, e a linha certa', () => {
    expect(localizar(doc, 1, 4, 'quatro  "cinco" seis', 3)).toMatchObject({ texto: 'quatro “cinco” seis', localizador: 'linha 3' })
    expect(localizar(doc, 1, 4, 'repete aqui', 4)!.linha).toBe(4)
    expect(localizar(doc, 1, 2, 'quatro', 1)).toBeNull()
    expect(localizar(doc, 1, 4, 'dois três\nrepete', 1)!.localizador).toBe('linhas 1-2')
  })
  it('não aceita excerto com corte', () => {
    expect(localizar(doc, 1, 4, 'um [...] três', 1)).toBeNull()
  })
})

describe('afirmação do tema', () => {
  it('fica sem a abertura que os arquivos já escrevem', () => {
    expect(semAbertura('Este tema argumenta que falar custa a quem fala no grupo')).toBe('falar custa a quem fala no grupo')
    expect(semAbertura('falar custa a quem fala no grupo')).toBe('falar custa a quem fala no grupo')
  })
})

describe('lotes de leitura', () => {
  const b = (bloco: string, arquivo: string, caracteres: number) => ({ bloco, arquivo, caracteres, linha_inicio: 1, linha_fim: 2 })
  it('mantém o documento inteiro e só divide o que não cabe', () => {
    const l = lotes([b('B01', 'a', 40), b('B02', 'a', 40), b('B03', 'b', 40), b('B04', 'c', 80), b('B05', 'c', 80)], 100)
    expect(l.map((x) => x.map((y) => y.bloco))).toEqual([['B01', 'B02'], ['B03'], ['B04'], ['B05']])
  })
})

// Words Portuguese has and the other two languages do not.
const PORTUGUES = /(?<![\p{L}_/-])(não|nao|são|uma|umas|você|também|então|pelo|pela|pelos|pelas|ao|à|às|das|nas|em|num|numa|foi|foram|seu|sua|seus|suas|isso|análise|excerto|excertos|rótulo da|dossiê|portão|leitura|nenhum|nenhuma|trecho|linha|linhas|bloco|blocos|\p{L}+(?:ção|ções|ância|ência))(?![\p{L}_/-])/iu
// Names of files and of steps are the same in every language.
/** Every text that came from the model or from the corpus: what is left of
 *  a file without them was written by the program. */
function doPrograma(texto: string, respostas: Set<string>): string {
  let t = texto
  for (const r of [...respostas].sort((a, b) => b.length - a.length)) t = t.split(r).join('§')
  return t
}
const RESPOSTAS = (v: unknown, para: Set<string>): Set<string> => {
  if (typeof v === 'string') {
    if (v.length > 12) para.add(v)
  } else if (v && typeof v === 'object') for (const x of Object.values(v)) RESPOSTAS(x, para)
  return para
}

describe('análise temática em espanhol e em inglês', () => {
  for (const l of ['es', 'en'] as const) {
    it(`em ${l}, pedidos, relatório e dossiê saem na língua da análise, e as citações como estão no corpus`, async () => {
      emOutraLingua(l)
      const deles = new Set<string>([...`${D1}\n${D2}`.split('\n'), ...Object.values(FALAS).flat().map((x) => x[1]), 'Quem pode falar no grupo?', 'Em outra fala, ', 'o custo reaparece.'])
      const traduzida = troca
      troca = (r, p) => {
        const v = traduzida(r, p)
        RESPOSTAS(v, deles)
        return v
      }
      await rodar({ language: l })
      expect(state!.error).toBeUndefined()
      expect(state!.status).toBe('done')
      const lugar = l === 'es' ? 'línea' : 'line'
      expect(lido('saida/06-relatorio-final.md')).toContain(`> “fiquei com medo de falar na frente de todos” (D001.txt, ${lugar} 2)`)
      const sobras: string[] = []
      const conferir = (onde: string, texto: string): void => {
        for (const linha of doPrograma(texto, deles).split('\n')) {
          const m = PORTUGUES.exec(linha.replace(/`[^`]*`|\S+\.(?:leitura|jsonl|json|md)\S*/g, ''))
          if (m) sobras.push(`${onde} [${m[0]}]: ${linha.slice(0, 160)}`)
        }
      }
      for (const [p, t] of files) if (/^(saida|programa|rival)\/.*\.md$/.test(p)) conferir(p, t)
      for (const r of requests) conferir(`pedido ${r.chave}`, `${r.system}\n${r.texto}`)
      expect([...new Set(sobras)]).toEqual([])
    })
  }

  it('uma análise sem língua gravada, criada antes dessa opção, continua em português', async () => {
    await rodar()
    expect(lido('saida/06-relatorio-final.md')).toContain('(D001.txt, linha 2)')
    expect(requests.every((r) => /português do Brasil/.test(r.system + r.texto) || !/Write in English|Escribe en español/.test(r.system + r.texto))).toBe(true)
  })
})

describe('o que a análise temática recebe com mascaramento', () => {
  it('nenhum pedido nem arquivo da análise tem o trecho sensível ou o termo', async () => {
    const segredo = 'o prefeito recebe propina toda sexta-feira'
    const termo = 'Joaquim Araújo'
    const textos = [D1, D2].map((t) => t.replace('\n', ` Contou ${termo} que ${segredo}.\n`))
    const posicao = (t: string): number => [...t.slice(0, t.indexOf(segredo))].length
    const data = {
      sources: ['d1', 'd2'].map((guid, i) => ({ guid, name: `Entrevista ${i + 1} com ${termo}`, sourceType: 'text' })),
      folders: [], tags: [], categories: [], tagMembers: {}, sourceFolder: {}, toolType: 'word-frequencies', theme: 'light', codes: [],
      sourceContents: { d1: textos[0], d2: textos[1] },
      sourceSelections: {}
    } as never
    const masker = new Masker({
      codes: [{ guid: 's', children: [] }] as never,
      sources: ['d1', 'd2'].map((guid, i) => ({ guid, selections: [{ guid: `x${i}`, startPosition: posicao(textos[i]!), endPosition: posicao(textos[i]!) + [...segredo].length, codings: [{ guid: `y${i}`, codeGuid: 's' }] }] })) as never,
      redaction: { sensitiveCodeGuids: ['s'], terms: [{ text: termo, replacement: '' }] }
    })
    const out = atrOutgoing(data, {
      question: `O que ${termo} diz sobre quem pode falar?`, source: 'documents', documents: ['d1', 'd2'], codes: [], includeSubcodes: true,
      depth: 'essencial', main: { service: 'openai', model: 'principal', effort: 'xhigh' }, anonymize: false,
      context: `${termo} coordena. Dizem que ${segredo}.`
    }, 'pt', masker)
    for (const f of out.corpus.files) files.set(f.path, f.text)
    files.set('labiia-manifesto.json', JSON.stringify(out.corpus.manifest))
    await rodar({}, { question: out.spec.question, context: out.spec.context })
    expect(state!.error).toBeUndefined()
    expect(state!.status).toBe('done')
    const tudo = JSON.stringify([requests, [...files].filter(([p]) => !p.startsWith('skill/')).map(([, t]) => t)])
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    for (const oculto of ['joaquim', 'araujo', 'propina', 'prefeito recebe']) expect(tudo).not.toContain(oculto)
    expect(tudo).toContain('fiquei com medo de falar')
  })
})

describe('análise temática rápida', () => {
  const RELATORIO = 'saida/analise-tematica-rapida.md'
  const PASSOS = ['RP-cod-B01', 'RP-cod-B02', 'RP-candidatos', 'RP-releitura-1', 'RP-finais', 'RP-relatorio']
  const metodo = (l = ''): void => {
    for (const f of [...files.keys()]) if (f.startsWith('skill/')) files.delete(f)
    files.set('skill/SKILL.md', readFileSync(join(`${RAPIDA}${l}`, 'SKILL.md'), 'utf8'))
  }
  const rapida = (over = {}): Promise<void> => rodar({ secondary: undefined, ...over }, { depth: 'rapida' })
  beforeEach(() => metodo())

  it('codifica, propõe temas, volta ao corpus, define os finais e entrega um relatório só', async () => {
    await rapida()
    expect(state!.error).toBeUndefined()
    expect(state!.status).toBe('done')
    expect([...new Set(requests.map((r) => r.chave))].sort()).toEqual([...PASSOS].sort())
    expect([...files.keys()].filter((f) => f.startsWith('saida/') && f.endsWith('.md'))).toEqual([RELATORIO])
    const texto = lido(RELATORIO)
    const titulos = texto.split('\n').filter((x) => /^#+ /.test(x))
    expect(titulos).toEqual(['# Análise temática preliminar: quem pode falar', '## Em resumo', '## 1. Enquadramento', '## 2. Codificação inicial', '## 3. Temas candidatos', '## 4. Temas finais', '### Tema 1. TEMA UNICO', '## 5. Como os temas se relacionam', '## 6. Limites e pontos para o pesquisador'])
    expect(texto).toContain('| C001 | CODIGO B01 0 | “fiquei com medo de falar na frente de todos” | D001.txt, linha 2 |')
    expect(texto).toContain('manter, ampliar: os trechos sustentam a mesma ideia')
    expect(texto).toContain('C004 (CODIGO B02 1): fala de outra situação do grupo')
    expect(texto).toMatch(/ninguém riu de mim naquele dia/)
    // The extract that contradicts the theme is not counted as its support.
    expect(texto).toContain('Trechos: 3. Fontes: D001.txt, D002.txt.')
    expect(texto).not.toMatch(/undefined|\{\{|\[object/)
  })

  it('todo passo segue o método rápido inteiro, e nenhum o da análise reflexiva', async () => {
    await rapida()
    for (const r of requests) {
      expect(r.system, r.chave).toContain('# Análise temática rápida')
      expect(r.system, r.chave).toContain('## Base metodológica')
      expect(r.effort).toBe('xhigh')
    }
  })

  it('os identificadores do programa que o modelo escreve viram o que o leitor encontra', async () => {
    troca = (r, p) => {
      if (r.chave === 'RP-finais') return { ...p, temas: [{ ...p.temas[0], abrange: 'O medo de falar (P1, Q001 e Q099) e o bloco B02.' }] }
      if (r.chave === 'RP-relatorio') return { ...p, relacoes: `Tudo passa pelo TF1. ${LONGO} Alguém diz: {{Q001}} Outra pessoa concorda. ${LONGO}` }
      return p
    }
    await rapida()
    const texto = lido(RELATORIO)
    expect(texto).toContain('**Abrange:** O medo de falar (P1, D001.txt, linha 2) e o D002.txt.')
    expect(texto).toContain('Tudo passa pelo tema 1.')
    expect(texto).toContain('(D001.txt, linha 2). Outra pessoa concorda.')
    expect(texto).not.toMatch(/\b(?:Q\d{3}|TF\d)\b/)
  })

  it('o que contradiz o tema chega à decisão final, com o trecho do corpus', async () => {
    await rapida()
    expect(requests.find((r) => r.chave === 'RP-finais')!.texto).toContain('ninguém riu de mim naquele dia')
  })

  it('os temas finais ficam no registro que os leva ao projeto', async () => {
    await rapida()
    const linhas = lido('evidencias.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    expect(linhas.filter((l) => l.tipo === 'tema' && l.fase === 'final')).toMatchObject([{ nome: 'TEMA UNICO', codigos: ['C001', 'C002', 'C003', 'C005'], tensoes: ['Q005'] }])
  })

  it('a tela sabe em que etapa a análise está', async () => {
    await rapida()
    const etapas = vi.mocked(emit).mock.calls.map(([, p]) => (p as { phase?: string }).phase).filter(Boolean)
    expect([...new Set(etapas)]).toEqual(['quickCode', 'f3', 'quickReview', 'write'])
  })

  it('um trecho que não está no corpus nunca aparece no relatório', async () => {
    troca = (r, p) => (r.chave === 'RP-cod-B01' ? { ...p, excertos: [p.excertos[0], { ...p.excertos[1], texto: 'uma frase que ninguém disse nas entrevistas' }] } : p)
    await rapida()
    expect(lido(RELATORIO)).not.toContain('uma frase que ninguém disse')
  })

  it('pede de novo quando falta o destino de um candidato ou uma citação não existe', async () => {
    troca = (r, p) => {
      if (r.chave === 'RP-finais' && r.tentativa === 1) return { ...p, destinos: p.destinos.slice(0, 1) }
      if (r.chave === 'RP-relatorio' && r.tentativa === 1) return { ...p, em_resumo: `${LONGO} {{Q099}}` }
      return p
    }
    await rapida()
    expect(state!.status).toBe('done')
    expect(vezes('RP-finais')).toBe(2)
    expect(vezes('RP-relatorio')).toBe(2)
  })

  it('não aceita de primeira que os temas “emergiram”, e diz restrito quando há uma fonte só', async () => {
    troca = (r, p) => {
      if (r.chave === 'RP-finais') return { ...p, temas: [{ ...p.temas[0], codigos: ['C001', 'C002'] }], sem_encaixe: ['C003', 'C004', 'C005'].map((codigo) => ({ codigo, razao: 'fala de outra situação do grupo' })) }
      if (r.chave === 'RP-relatorio') {
        const temas = p.temas.map((t: any) => ({ ...t, analise: `${LONGO} {{Q001}} ${LONGO} {{Q002}}` }))
        return { ...p, temas, relacoes: r.tentativa === 1 ? `Os temas que emergiram dos dados. ${LONGO}` : p.relacoes }
      }
      return p
    }
    await rapida()
    expect(vezes('RP-relatorio')).toBe(2)
    expect(lido(RELATORIO)).not.toContain('emergiram')
    expect(lido(RELATORIO)).toContain('**Sustentação:** apoio restrito.')
  })

  it('sem nada relevante no corpus, para e diz por quê', async () => {
    troca = (r, p) => (r.chave.startsWith('RP-cod') ? { ...p, decisao: 'sem_material', excertos: [], codigos: [] } : p)
    await rapida()
    expect(state!.status).toBe('error')
    expect(JSON.stringify(state!.error)).toContain('nothing-relevant')
    expect(files.has(RELATORIO)).toBe(false)
  })

  it('parar em qualquer passo e retomar dá o mesmo relatório, sem repetir passo concluído', async () => {
    await rapida()
    const inteiro = lido(RELATORIO)
    const corpo = [...files].filter(([k]) => /^(corpus|skill|programa\/blocos)/.test(k))
    for (const alvo of PASSOS) {
      files = new Map(corpo)
      state = null
      requests = []
      let parou = false
      troca = (r, p) => {
        if (r.chave !== alvo || parou) return p
        parou = true
        return new LimitError('chatgpt: usage_limit_exceeded')
      }
      await rapida()
      expect(state!.status, alvo).toBe('limit')
      await resumeRun('run1')
      await settled()
      expect(state!.status, alvo).toBe('done')
      for (const c of PASSOS) expect(vezes(c), `${alvo} → ${c}`).toBe(c === alvo ? 2 : 1)
      expect(lido(RELATORIO), alvo).toBe(inteiro)
    }
  }, 30000)

  it('com mais de 40 códigos, a tabela mostra os dos temas e a lista completa vai à parte', async () => {
    troca = (r, p) => {
      if (r.chave === 'RP-cod-B02') return { ...p, codigos: Array.from({ length: 45 }, (_x, i) => ({ ...p.codigos[i % 2], rotulo: `CODIGO NUMERO ${i}` })) }
      if (r.chave === 'RP-finais') {
        const todos = [...new Set([...r.texto.matchAll(/^(C\d{3}) — /gm)].map((m) => m[1]!))]
        return { ...p, temas: [{ ...p.temas[0], codigos: ['C001', 'C002', 'C003'] }], sem_encaixe: todos.filter((x) => !['C001', 'C002', 'C003'].includes(x)).map((codigo) => ({ codigo, razao: 'fala de outra situação do grupo' })) }
      }
      return p
    }
    await rapida()
    expect(state!.status).toBe('done')
    const tabela = lido(RELATORIO).split('## 2.')[1]!.split('## 3.')[0]!
    // Three of the theme and the divergent one found on the way back.
    expect(tabela.match(/^\| C\d{3} /gm)).toHaveLength(4)
    expect(tabela).toContain('Outros 44 ficaram fora dela')
    expect(lido('saida/lista-completa-de-codigos.md').match(/^\| C\d{3} /gm)).toHaveLength(48)
  })

  for (const l of ['es', 'en'] as const) {
    it(`em ${l}, o relatório e os pedidos saem na língua da análise, e as citações como estão no corpus`, async () => {
      emOutraLingua(l)
      metodo(`-${l}`)
      const traduzida = troca
      const deles = new Set<string>([...`${D1}\n${D2}`.split('\n'), ...Object.values(FALAS).flat().map((x) => x[1]), 'ninguém riu de mim naquele dia', 'Quem pode falar no grupo?', 'Há um dia sem custo: '])
      troca = (r, p) => {
        const v = traduzida(r, p)
        RESPOSTAS(v, deles)
        return v
      }
      await rapida({ language: l })
      expect(state!.error).toBeUndefined()
      expect(state!.status).toBe('done')
      expect(lido(RELATORIO)).toContain(`“fiquei com medo de falar na frente de todos” | D001.txt, ${l === 'es' ? 'línea' : 'line'} 2`)
      const sobras: string[] = []
      const conferir = (onde: string, texto: string): void => {
        // The reference in Portuguese is the title of the work.
        for (const linha of doPrograma(texto, deles).split('\n').filter((x) => !x.startsWith('- SOUZA'))) {
          const m = PORTUGUES.exec(linha.replace(/`[^`]*`/g, ''))
          if (m) sobras.push(`${onde} [${m[0]}]: ${linha.slice(0, 160)}`)
        }
      }
      conferir(RELATORIO, lido(RELATORIO))
      for (const r of requests) conferir(r.chave, `${r.system}\n${r.texto}`)
      expect([...new Set(sobras)]).toEqual([])
    })
  }
})
