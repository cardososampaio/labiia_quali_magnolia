/**
 * The thematic analysis led by the program (`atrFlow: 3`): F0 to F6 as a
 * fixed sequence of steps. The program decides the order, reads the files,
 * checks the quotations, keeps the record and calculates the gates; the
 * model does the interpretation, one step per conversation.
 *
 * - Each finished step is saved with its answer. A resumed analysis runs
 *   this sequence from the start and takes the saved answers, so the record
 *   and the files come out the same and no finished step is asked again.
 * - Blocks go at the same time, and the rival's line runs beside the main
 *   analyst's. The rival's map reaches the main analyst only in F4.
 * - When something stops the analysis, the function waits for the requests in
 *   progress to end before returning: their answers are already paid for and
 *   are saved.
 * - The quick analysis has a shorter sequence and method of its own
 *   (`rapida.ts`), on the same steps, record and checks. So do the grounded
 *   theory and the discourse analysis (`../metodos/`).
 */
import { tv, tx } from '../idioma'
import { callRust } from '../../protocol'
import type { AgentHooks, AgentResult, AgentState } from '../agent'
import { RunStop } from '../anonymize'
import { BLOCKS_FILE, parseBlocks } from '../blocks'
import { trailText } from '../flow'
import { writeProgramFile, readWhole } from '../program-files'
import type { ModelConfig } from '../providers/types'
import { codificar, f2Texto, registrar, registroCabe, revisar, segundaPassada, type Codificador } from './codificacao'
import { condicoes, contestar, decidir, f4Texto, guardar, herdarContra, registrarContra, reler, tratar, type Condicao, type Contestacao, type F4, type Guarda } from './contestacao'
import { auditar, carregarDocs, escrever, horaDe, lerJson, Skill, tabela, type AtrPedido, type Cx, type Metodo } from './contexto'
import { calcularEstatuto, dossieTexto, efeitoDe } from './dossie'
import { constituicao, f0Texto, f1Texto, fecharBlocos, ler, reanonimizar, sintese, sinteseTexto, type F0 } from './f0f1'
import { adequar, alinharPassaportes, f5Texto, passaportes } from './finais'
import { aplicar, retirarTema } from './mudancas'
import { Passos, type EstadoConduzido } from './pedido'
import { sequenciaRapida } from './rapida'
import { portao } from './portao'
import { Registro } from './registro'
import { computar, gravarCobertura, gravarRegistro } from './registro-arquivos'
import { alcanceRelatorio, aplicarRelatorio, fechar, relatar, relatorioTexto, type Item } from './relato'
import { construirTemas, linhaDoRival, mapaArquivo, novoTema, type Rival } from './temas'
import { corpusTexto } from './textos'
import { sequenciaDiscurso } from '../metodos/discurso'
import { sequenciaTeoria } from '../metodos/teoria'
import type { AdPedido, TfPedido } from '../metodos/pedidos'

export type { AtrPedido }

export interface Conduzida {
  id: string
  main: ModelConfig
  secondary?: ModelConfig
  anonymize: boolean
  /** One of the three: what was asked decides the sequence. */
  atr?: AtrPedido
  tf?: TfPedido
  ad?: AdPedido
}

export async function conduzir(spec: Conduzida, janela: AgentHooks, estado: EstadoConduzido): Promise<AgentResult> {
  const metodo: Metodo = spec.tf ? 'teoria' : spec.ad ? 'discurso' : spec.atr!.depth === 'rapida' ? 'rapida' : 'reflexiva'
  // Every note names the step in the analyses whose files do not show where
  // they are.
  const hooks: AgentHooks = metodo !== 'reflexiva' ? { ...janela, progress: (p) => janela.progress({ ...p, ...(cx.etapa ? { phase: cx.etapa } : {}) }) } : janela
  const passos = new Passos({ runId: spec.id, principal: spec.main, avaliador: spec.secondary ?? spec.main, hooks, estado })
  const cx: Cx = {
    runId: spec.id,
    metodo,
    pedido: (spec.tf ?? spec.ad ?? spec.atr)!,
    anonimizado: spec.anonymize,
    hooks,
    passos,
    skill: new Skill(spec.id),
    pastaCorpus: spec.anonymize ? 'corpus-anonimizado' : 'corpus',
    docs: [],
    blocos: [],
    reg: new Registro(),
    pareceres: [],
    computados: {},
    trilha: [],
    avisos: [],
    escritos: new Set(),
    estadosBloco: []
  }
  const fim = (status: AgentResult['status'], extra: Partial<AgentResult> = {}): AgentResult => ({
    status,
    text: '',
    filesWritten: [...estado.filesWritten],
    calls: estado.calls,
    ...extra
  })
  const rival: { linha?: Promise<Rival> } = {}
  try {
    await passos.conhecerContextos()
    await preparar(cx)
    if (spec.tf) await sequenciaTeoria(cx, spec.tf)
    else if (spec.ad) await sequenciaDiscurso(cx, spec.ad)
    else await (metodo === 'rapida' ? sequenciaRapida(cx) : sequencia(cx, rival))
    return fim('done')
  } catch (err) {
    await passos.encerrar()
    await rival.linha?.catch(() => undefined)
    const stop = passos.causa ?? err
    if (!(stop instanceof RunStop)) return fim('error', { error: stop instanceof Error && /^[a-z0-9.:-]{1,80}$/i.test(stop.message) ? stop.message : 'unexpected' })
    try {
      await hooks.save(structuredClone(estado) as AgentState)
    } catch {
      // The stop's own cause is the one to report.
    }
    return fim(stop.status, { ...(stop.status === 'error' && stop.code ? { error: stop.code } : {}), ...(stop.failure ? { cause: stop.failure } : {}) })
  }
}

/** Every active code in a final theme or left out with a reason, after a
 *  correction moved codes or withdrew themes. */
function arrumarMapa(cx: Cx, fase: string): void {
  const reg = cx.reg
  for (const t of reg.temasDe('final')) {
    t.codigos = t.codigos.filter((c) => reg.codigo(c)?.estado === 'ativo')
    if (!t.codigos.length && reg.temasDe('final').length > 1) retirarTema(reg, t)
  }
  for (const c of reg.ativos) {
    const em = reg.temasDe('final').filter((t) => t.codigos.includes(c.id))
    if (!em.length) Object.assign(c, { estado: 'residuo', justificativa: tx`ficou fora dos temas finais depois da correção de ${fase} (saida/correcoes-${fase}.md)` })
    else if (em.length > 1 && !c.compartilhado) c.compartilhado = tx`sustenta ${em.map((t) => t.id).join(tx(' e '))} por decisão da correção de ${fase}`
  }
}

/** Characters of attached context files that go with the requests. */
const ANEXOS_MAX = 40_000

/** The context file the researcher attached joins the context they typed. */
async function lerAnexos(cx: Cx): Promise<void> {
  const lista = (await callRust<{ path: string }[]>('ai.workspace.list', { id: cx.runId })) ?? []
  const textos: string[] = []
  for (const { path } of lista) {
    if (!path.startsWith('contexto/')) continue
    const t = await readWhole(cx.runId, path)
    if (t?.trim()) textos.push(tx`Do arquivo ${path.slice('contexto/'.length)}:\n${t.trim()}`)
  }
  if (!textos.length) return
  let anexo = textos.join('\n\n')
  if (anexo.length > ANEXOS_MAX) {
    anexo = anexo.slice(0, ANEXOS_MAX)
    cx.avisos.push(tx`O arquivo de contexto passava de ${ANEXOS_MAX} caracteres; a análise usou só o começo.`)
  }
  cx.pedido = { ...cx.pedido, context: [cx.pedido.context?.trim(), anexo].filter(Boolean).join('\n\n') }
}

async function gravarTrilha(cx: Cx): Promise<void> {
  cx.trilha.sort((a, b) => a.hora.localeCompare(b.hora))
  await writeProgramFile(cx.runId, 'trilha-independencia.md', trailText(cx.trilha))
}

/** The corpus, its blocks and the researcher's context, which every sequence starts from. */
async function preparar(cx: Cx): Promise<void> {
  cx.blocos = parseBlocks((await readWhole(cx.runId, BLOCKS_FILE)) ?? '')
  if (!cx.blocos.length) throw new RunStop('error', 'corpus-without-blocks')
  await carregarDocs(cx)
  await lerAnexos(cx)
}

async function sequencia(cx: Cx, linha: { linha?: Promise<Rival> }): Promise<void> {
  const inicio = new Date().toISOString()
  const aprofundada = cx.pedido.depth === 'aprofundada'

  // ------------------------------------------------------------------ F0
  const f0: F0 = await constituicao(cx)
  const apt = String((await lerJson(cx, 'aptidao.json'))?.resultado ?? 'N/A')
  if (apt !== 'N/A') cx.escritos.add('aptidao.json')
  cx.escritos.add('manifesto-corpus.jsonl')
  const constituido = (paraRival = false): string => f0Texto(cx, f0, apt, paraRival)
  const gravarF0 = (): Promise<void> => escrever(cx, 'saida/00-constituicao-analitica.md', constituido())
  await gravarF0()
  cx.computados.F0 = { ok: true, texto: tx`corpus inventariado; teste de aptidão: ${tv(apt)}` }
  if (apt === 'parcial' || apt === 'inapto') {
    cx.avisos.push(tx`O modelo principal teve resultado “${tv(apt)}” no teste de aptidão do método. Leia o relatório com cautela redobrada.`)
    await escrever(cx, 'saida/AVISOS.md', tx`# Avisos\n\nO modelo principal teve resultado “${tv(apt)}” no teste curto de aptidão: copiar trechos com exatidão, distinguir tema de assunto e reconhecer citação alterada. O programa confere as citações, mas a qualidade da interpretação pode ser menor. Detalhes em \`aptidao.json\`.\n`)
  }
  await portao(cx, {
    fase: 'F0',
    entrada: () => ({ fase: 'F0', material: [[tx('Constituição analítica'), constituido()]], temas: [] }),
    alcance: () => ({ textos: f0.textos, codigos: false, temas: [], novos: false, origens: null }),
    novoTema: (t) => novoTema(cx.reg, 'candidato', t),
    adiantar: (copia) => ler(copia, 'principal', constituido()),
    regravar: gravarF0
  })

  // ------------------------------------------------------------------ F1
  const leitura = await ler(cx, 'principal', constituido())
  await reanonimizar(cx, leitura)
  linha.linha = linhaDoRival(cx, constituido(true), f0.textos.lente_rival!)
  // A failure of the rival is read when its result is needed.
  linha.linha.catch(() => undefined)
  const f1 = await sintese(cx, leitura, constituido())
  fecharBlocos(cx, 'F1', 'principal', () => ({ decisao: 'lido', chave: 'F1.sintese' }))
  const gravarF1 = (): Promise<void> => escrever(cx, 'saida/01-familiarizacao.md', f1Texto(cx, f1))
  await gravarF1()
  await gravarRegistro(cx, cx.reg)
  await computar(cx, 'F1')
  const sint = (): string => sinteseTexto(cx, f1)
  const base: Codificador['base'] = (b) => [
    [tx('Constituição analítica (F0)'), constituido()],
    [tx('Síntese da familiarização (F1)'), sint()],
    [tx('Seu memo de leitura deste bloco'), f1.memos[b.bloco] ?? '']
  ]
  const codificarTudo = (c: Cx): ReturnType<typeof codificar> =>
    codificar(
      c,
      { quem: 'principal', prefixo: 'F2.cod', funcao: 'codificacao', base },
      { quem: 'avaliador', prefixo: 'F2.segunda', funcao: 'segunda-leitura', base: () => [[tx('Constituição analítica (F0)'), constituido()]] }
    )
  // The gate may have a memo rewritten as well as the synthesis.
  const textosF1 = { ...f1.textos, ...Object.fromEntries(Object.entries(f1.memos).map(([b, m]) => [`memo_${b}`, m])) }
  await portao(cx, {
    fase: 'F1',
    entrada: () => ({ fase: 'F1', material: [[tx('Familiarização'), f1Texto(cx, f1)], [tx('Constituição analítica (F0)'), constituido()]], curto: () => f1Texto(cx, f1, false), temas: [] }),
    alcance: () => ({ textos: textosF1, codigos: false, temas: [], novos: false, origens: null }),
    novoTema: (t) => novoTema(cx.reg, 'candidato', t),
    regravar: async () => {
      for (const [k, v] of Object.entries(textosF1)) {
        if (k.startsWith('memo_')) f1.memos[k.slice(5)] = v
        else f1.textos[k] = v
      }
      await gravarF1()
    },
    adiantar: codificarTudo
  })

  // ------------------------------------------------------------------ F2
  const feitos = await codificarTudo(cx)
  if (!feitos.some((f) => f.codigos.length)) throw new RunStop('error', 'nothing-relevant-in-corpus')
  registrar(cx.reg, feitos)
  const revisao = await revisar(cx, constituido(), sint())
  const segunda = aprofundada ? await segundaPassada(cx, constituido()) : null
  fecharBlocos(cx, 'F2', 'principal', (b) => {
    const f = feitos.find((x) => x.bloco.bloco === b.bloco)!
    return { decisao: f.decisao, razao: f.razao, chave: f.chave }
  })
  let conferidas = { literais: 0, exatos: 0 }
  let cobertura = ''
  const gravarF2 = async (): Promise<void> => {
    conferidas = await gravarRegistro(cx, cx.reg)
    cobertura = await gravarCobertura(cx)
    await escrever(cx, 'saida/02-codificacao-reflexiva.md', f2Texto(cx, feitos, revisao.textos, revisao, segunda, conferidas))
    await computar(cx, 'F2')
  }
  await gravarF2()
  const temasDaCodificacao = (c: Cx): ReturnType<typeof construirTemas> =>
    construirTemas(c, 'principal', c.reg, [
      [tx('Constituição analítica (F0)'), constituido()],
      [tx('Síntese da familiarização (F1)'), sint()],
      [tx('Relações entre códigos, da codificação'), `${revisao.textos.relacoes}\n\n${revisao.textos.casos_dificeis}`]
    ])
  await portao(cx, {
    fase: 'F2',
    entrada: () => ({
      fase: 'F2',
      material: [
        [tx('Codificação'), f2Texto(cx, feitos, revisao.textos, revisao, segunda, conferidas)],
        [tx('Constituição analítica (F0)'), constituido()],
        [tx('Mapa de cobertura, calculado pelo programa'), cobertura],
        [tx('Corpus'), corpusTexto(cx)]
      ],
      curto: () => f2Texto(cx, feitos, revisao.textos, revisao, segunda, conferidas, false),
      temas: []
    }),
    alcance: () => ({ textos: revisao.textos, codigos: true, temas: [], novos: false, origens: null }),
    novoTema: (t) => novoTema(cx.reg, 'candidato', t),
    adiantar: (copia) => temasDaCodificacao(copia),
    regravar: gravarF2
  })

  // ------------------------------------------------------------------ F3
  const mapa = await temasDaCodificacao(cx)
  const textosF3: Record<string, string> = { resposta: mapa.resposta, visao: mapa.visao }
  const mapaTextoF3 = (): string => mapaArquivo(tx('F3 — Temas candidatos'), cx.reg, textosF3, mapa)
  const gravarF3 = async (): Promise<void> => {
    await gravarRegistro(cx, cx.reg)
    await escrever(cx, 'saida/03-temas-candidatos.md', mapaTextoF3())
    await computar(cx, 'F3')
  }
  await gravarF3()
  cx.trilha.push({ hora: horaDe(cx, 'F3.temas'), evento: tx('o analista principal gravou saida/03-temas-candidatos.md, sem ter recebido nenhum texto do rival') })
  const contestacao = async (c: Cx): Promise<{ conds: Condicao[]; ct: Contestacao & Guarda; guardiao: Guarda }> => {
    const conds = await condicoes(c)
    const [ct, guardiao] = await Promise.all([contestar(c, conds, !aprofundada), aprofundada ? guardar(c) : Promise.resolve({ itens: [] })])
    return { conds, ct, guardiao }
  }
  const registroPara = (reserva: number): string => registroCabe(cx, 'avaliador', cx.reg, reserva)
  await portao(cx, {
    fase: 'F3',
    entrada: () => {
      const temas = mapaTextoF3()
      return { fase: 'F3', material: [[tx('Temas candidatos'), temas], [tx('Registro de evidências'), registroPara(temas.length + 60_000)], [tx('Constituição analítica (F0)'), constituido()]], temas: cx.reg.temasDe('candidato') }
    },
    alcance: () => ({ textos: textosF3, codigos: true, temas: cx.reg.temasDe('candidato'), novos: true, origens: null }),
    novoTema: (t) => novoTema(cx.reg, 'candidato', t),
    adiantar: contestacao,
    regravar: gravarF3
  })

  // ------------------------------------------------------------------ F4
  const { conds, ct, guardiao } = await contestacao(cx)
  const guarda = { itens: [...ct.itens, ...guardiao.itens] }
  registrarContra(cx.reg, ct)
  await gravarRegistro(cx, cx.reg)
  const rival = await linha.linha
  const d = await decidir(cx, conds, ct, guarda, rival)
  const releituras = await reler(cx)
  fecharBlocos(cx, 'F4', 'principal', (b) => {
    const r = releituras.find((x) => x.bloco === b.bloco)!
    return { decisao: r.decisao, razao: r.razao, chave: `F4.releitura.${b.bloco}` }
  })
  const tratados = await tratar(cx, releituras)
  herdarContra(cx.reg)
  const f4: F4 = { conds, ct, guarda, d, releituras, tratados }
  const textosF4: Record<string, string> = { resposta: d.resposta, efeito: d.efeito }
  let efeito = ''
  const gravarF4 = async (): Promise<void> => {
    arrumarMapa(cx, 'F4')
    herdarContra(cx.reg)
    await gravarRegistro(cx, cx.reg)
    efeito = efeitoDe(await computar(cx, 'F4'))
    await escrever(cx, 'saida/04-contestacao-e-revisao.md', f4Texto(cx, f4, textosF4, rival, efeito))
    await gravarCobertura(cx)
    await gravarTrilha(cx)
  }
  await gravarF4()
  await portao(cx, {
    fase: 'F4',
    entrada: () => {
      const texto = f4Texto(cx, f4, textosF4, rival, efeito)
      return { fase: 'F4', material: [[tx('Contestação e revisão'), texto], [tx('Temas candidatos, antes da contestação'), mapaTextoF3()], [tx('Registro de evidências'), registroPara(texto.length + 80_000)]], temas: cx.reg.temasDe('final') }
    },
    alcance: () => ({ textos: textosF4, codigos: true, temas: cx.reg.temasDe('final'), novos: true, origens: cx.reg.temasDe('candidato').map((t) => t.id) }),
    novoTema: (t) => novoTema(cx.reg, 'final', t),
    adiantar: (copia) => passaportes(copia, f4, rival, sint()),
    regravar: gravarF4
  })

  // ------------------------------------------------------------------ F5
  const f5 = await passaportes(cx, f4, rival, sint())
  await adequar(cx, f5)
  const textosF5: Record<string, string> = { narrativa: f5.narrativa }
  let textoF5 = ''
  const gravarF5 = async (): Promise<void> => {
    arrumarMapa(cx, 'F5')
    herdarContra(cx.reg)
    await gravarRegistro(cx, cx.reg)
    alinharPassaportes(cx, f5)
    await gravarRegistro(cx, cx.reg)
    const integ = await computar(cx, 'F5')
    const dist = integ.bruto.distribuicao as { tema_por_fonte?: Record<string, Record<string, number>>; excertos_por_terco_do_corpus?: number[] } | undefined
    const matriz = [
      tabela([tx('Tema'), tx('Excertos por fonte')], Object.entries(dist?.tema_por_fonte ?? {}).map(([t, m]) => [t, Object.entries(m).map(([f, k]) => `${cx.reg.fontes.find((x) => x.id === f)?.arquivo ?? f}: ${k}`).join('; ')])),
      '',
      tx`Excertos por terço do corpus, do começo ao fim: ${(dist?.excertos_por_terco_do_corpus ?? []).join(', ') || tx('não calculado')}.`
    ].join('\n')
    f5.narrativa = textosF5.narrativa!
    textoF5 = f5Texto(cx, f5, f4, f5.narrativa, integ.alertas, matriz)
    await escrever(cx, 'saida/05-temas-finais-e-passaportes.md', textoF5)
    await auditar(cx, { subcomando: 'tabelas', registro: 'evidencias.jsonl', output: 'genealogia.md' })
    cx.escritos.add('genealogia.md')
  }
  await gravarF5()
  await portao(cx, {
    fase: 'F5',
    entrada: () => ({ fase: 'F5', material: [[tx('Temas finais e passaportes'), textoF5], [tx('Registro de evidências'), registroPara(textoF5.length + 60_000)]], temas: cx.reg.temasDe('final') }),
    alcance: () => ({ textos: textosF5, codigos: true, temas: cx.reg.temasDe('final'), novos: true, origens: cx.reg.temasDe('candidato').map((t) => t.id) }),
    novoTema: (t) => novoTema(cx.reg, 'final', t),
    regravar: gravarF5
  })

  // ------------------------------------------------------------------ F6
  const r = await relatar(cx, constituido(), f5, textosF4.efeito!)
  let estatuto = tx('em avaliação')
  const gravarF6 = async () => {
    await escrever(cx, 'saida/06-relatorio-final.md', relatorioTexto(cx, r, estatuto))
    return computar(cx, 'F6', true)
  }
  await gravarF6()
  let alcanceF6 = alcanceRelatorio(cx, r)
  await portao(cx, {
    fase: 'F6',
    entrada: () => ({ fase: 'F6', material: [[tx('Relatório'), relatorioTexto(cx, r, estatuto)], [tx('Constituição analítica (F0)'), constituido()], [tx('Temas finais e passaportes'), textoF5]], temas: [] }),
    alcance: () => alcanceF6,
    novoTema: (t) => novoTema(cx.reg, 'final', t),
    regravar: async () => {
      aplicarRelatorio(r, alcanceF6)
      await gravarF6()
    }
  })
  const integ1 = await gravarF6()
  const sobreDe = async (): Promise<Item[]> => {
    await auditar(cx, { subcomando: 'sobrealegacao', relatorio: ['saida/06-relatorio-final.md'], output: 'sobrealegacao.json' })
    cx.escritos.add('sobrealegacao.json')
    const j = await lerJson(cx, 'sobrealegacao.json')
    return (Array.isArray(j?.itens) ? (j.itens as Record<string, unknown>[]) : []).map((x) => ({ onde: String(x.onde), termo: String(x.termo), frase: String(x.frase), classe: String(x.classe) }))
  }
  const sobre = await sobreDe()
  alcanceF6 = alcanceRelatorio(cx, r)
  const fecho = await fechar(cx, alcanceF6, integ1, sobre, relatorioTexto(cx, r, estatuto))
  aplicar(cx.reg, alcanceF6, fecho.correcao, (t) => novoTema(cx.reg, 'final', t))
  aplicarRelatorio(r, alcanceF6)
  // The status names the gates and the audit, so the audit runs before it
  // is written and again on the text that has it.
  estatuto = (await calcularEstatuto(cx, await gravarF6())).frase
  await gravarF6()
  await sobreDe()
  await auditar(cx, { subcomando: 'privacidade', saida: 'saida', output: 'privacidade.json' })
  cx.escritos.add('privacidade.json')
  await gravarTrilha(cx)
  const gravarDossie = async (): Promise<void> => {
    const integ = await computar(cx, 'F6', true)
    const est = await calcularEstatuto(cx, integ)
    if (est.frase !== estatuto) {
      estatuto = est.frase
      await escrever(cx, 'saida/06-relatorio-final.md', relatorioTexto(cx, r, estatuto))
    }
    await escrever(cx, 'saida/07-dossie-de-auditoria.md', dossieTexto(cx, { est, f0, f4, f5, rival, fecho, sobre, integ, privacidade: await lerJson(cx, 'privacidade.json'), inicio: Object.values(cx.passos.feitos)[0]?.em ?? inicio, fim: new Date().toISOString() }))
  }
  // The dossier is audited with the rest: the second one carries the result
  // of an audit that already covered the first.
  await gravarDossie()
  await gravarDossie()
  await cx.passos.salvar()
}
