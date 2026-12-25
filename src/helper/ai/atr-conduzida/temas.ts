/**
 * F3 (candidate themes) for the main analyst and for the rival, and the
 * rival's whole line of work: reading, coding and its own map, from the
 * corpus and the constitution only.
 */
import { tx } from '../idioma'
import { evento, escrever, horaDe, partes, REF, sistema, tabela, type Cx } from './contexto'
import { codificar, registrar, registroCabe, type Codificador } from './codificacao'
import { fecharBlocos, ler } from './f0f1'
import { avisoLotes, distribuir, emLotes } from './distribuicao'
import { arr, Leitor, obj, s } from './leitor'
import { lerTema, semRepetir, temaCampos, type TemaProposto } from './mudancas'
import { gravarRegistro } from './registro-arquivos'
import { Registro, type Tema } from './registro'
import { mapaTexto, temasTabela } from './textos'

export interface Mapa {
  resposta: string
  visao: string
  temas: TemaProposto[]
  fora: { codigo: string; razao: string }[]
  alternativas: { alternativa: string; plausivel: string; recusa: string }[]
}

export function novoTema(reg: Registro, fase: Tema['fase'], t: TemaProposto): Tema {
  const { origem, ...resto } = t
  const tema: Tema = { id: reg.proximoTema(fase === 'candidato' ? 'TC' : 'TF'), fase, ...resto, ...(origem.length ? { origem } : {}) }
  reg.temas.push(tema)
  return tema
}

/** Up to this share of the codes may end without a word about them. In a map
 *  of more than a thousand codes a few are always missed, and one of them is
 *  no reason to lose the analysis. */
const ESQUECIDOS_MAX = 0.05

/** The codes an answer says nothing about. It is asked again; when only a few
 *  are still missing after the last try, the program writes `razao` for them,
 *  so the record says that the analyst did not decide. */
export function esquecidos(l: Leitor, total: number, codigos: string[], problema: string, razao: string): { codigo: string; razao: string }[] {
  if (!codigos.length) return []
  if (codigos.length > total * ESQUECIDOS_MAX) {
    l.grave(problema)
    return []
  }
  l.leve(problema)
  return codigos.map((codigo) => ({ codigo, razao }))
}
export const semDestino = (): string => tx('o analista não disse em que tema este código entra; o programa o deixou fora do mapa')

export async function construirTemas(cx: Cx, quem: 'principal' | 'rival', reg: Registro, base: [string, string][]): Promise<Mapa> {
  const reserva = base.reduce((soma, [, t]) => soma + t.length, 40_000)
  const mapa = await cx.passos.pedir<Mapa>({
    chave: quem === 'rival' ? 'R.temas' : 'F3.temas',
    quem,
    funcao: quem === 'rival' ? 'rival' : 'temas',
    fase: 'F3',
    porItem: { codigos_fora: ['codigo'] },
    sistema: await sistema(cx, quem, [
      ['SKILL.md', 'F3'],
      [`${REF}fundamentos-atr.md`, 'Tema'],
      [`${REF}fundamentos-atr.md`, 'Construção de temas'],
      [`${REF}qualidade-analitica.md`, '3. Temas'],
      [`${REF}rubrica-e-ancoras.md`, 'F3 e F5'],
      [`${REF}rubrica-e-ancoras.md`, 'Tema']
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Construa os temas candidatos: padrões de significado compartilhado, cada um com um conceito organizador que explica por que excertos diferentes pertencem a ele. ' +
          'Tema não é assunto nem pergunta do roteiro: teste cada um perguntando se poderia ter sido escrito antes de ler o corpus. ' +
          'Não finalize a primeira solução: considere ao menos um agrupamento alternativo e diga por que não o adotou. ' +
          'Todo código ativo entra em um tema ou fica fora com razão. O número de temas resulta do corpus.') + avisoLotes(reg)
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      ...base,
      [tx('Registro de evidências'), registroCabe(cx, quem, reg, reserva, true)]
    ),
    campos: obj({
      resposta_provisoria: s(tx('Que resposta à pergunta a análise começa a construir.')),
      temas: arr(obj(temaCampos())),
      codigos_fora: arr(obj({ codigo: s(), razao: s(tx('Por que não entra em nenhum tema agora.')) })),
      alternativas: arr(obj({ alternativa: s(), plausivel: s(tx('Por que parecia plausível.')), recusa: s(tx('Por que não foi adotada.')) })),
      visao: s(tx('Como os temas se ligam à pergunta e entre si.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const temas = l.lista('temas', 1).map((t) => lerTema(t, reg, null))
      semRepetir(l, temas)
      const fora = l.lista('codigos_fora').map((x) => ({ codigo: x.id('codigo'), razao: x.texto('razao', 10) }))
      const alocados = new Set([...temas.flatMap((t) => t.codigos), ...fora.map((x) => x.codigo)])
      const faltam = reg.ativos.filter((c) => !alocados.has(c.id)).map((c) => c.id)
      if (!emLotes(reg)) fora.push(...esquecidos(l, reg.ativos.length, faltam, tx`códigos ativos sem tema e sem razão para ficar fora: ${faltam.join(', ')}`, semDestino()))
      return {
        resposta: l.texto('resposta_provisoria', 60),
        visao: l.texto('visao', 40),
        temas,
        fora,
        alternativas: l.lista('alternativas', 1).map((x) => ({ alternativa: x.texto('alternativa'), plausivel: x.texto('plausivel'), recusa: x.texto('recusa', 10) }))
      }
    },
    atividade: { kind: 'guided', step: 'themes' }
  })
  await distribuir(cx, quem, reg, quem === 'rival' ? 'R.temas' : 'F3.temas', 'F3', mapa.temas, mapa.fora)
  for (const t of mapa.temas) novoTema(reg, 'candidato', t)
  return mapa
}

export function mapaArquivo(titulo: string, reg: Registro, textos: Record<string, string>, m: Mapa): string {
  const temas = reg.temasDe('candidato')
  const dentro = new Set(temas.flatMap((t) => t.codigos))
  const fora = reg.ativos
    .filter((c) => !dentro.has(c.id))
    .map((c) => [c.id, m.fora.find((x) => x.codigo === c.id)?.razao ?? tx('saiu do mapa na correção do portão')])
  return [
    `# ${titulo}`,
    '',
    tx('## Resposta provisória'),
    '',
    textos.resposta ?? m.resposta,
    '',
    tx('## Mapa'),
    '',
    temasTabela(temas),
    '',
    mapaTexto(reg, temas),
    '',
    tx('## Códigos fora do mapa'),
    '',
    tabela([tx('Código'), tx('Razão')], fora),
    '',
    tx('## Agrupamentos alternativos considerados'),
    '',
    tabela([tx('Alternativa'), tx('Por que parecia plausível'), tx('Por que não foi adotada')], m.alternativas.map((x) => [x.alternativa, x.plausivel, x.recusa])),
    '',
    tx('## Visão do mapa'),
    '',
    textos.visao ?? m.visao,
    ''
  ].join('\n')
}

export interface Rival {
  reg: Registro
  mapa: Mapa
  texto: string
  literais: number
  exatos: number
}

export const MAPA_RIVAL = 'rival/03-temas-candidatos.md'

/** The rival's line, beside the main analyst's. Its requests carry the corpus
 *  and the constitution without the main analyst's reflexive memo; nothing of
 *  its result reaches the main analyst before F4. */
export async function linhaDoRival(cx: Cx, f0Rival: string, lente: string): Promise<Rival> {
  const reg = new Registro()
  for (const f of cx.reg.fontes) reg.novaFonte(f.arquivo, f.estatuto)
  evento(cx, horaDe(cx, 'F1.leitura.1'), tx`o rival foi aberto e recebeu só ${cx.pastaCorpus}/, a pergunta, a constituição (sem o memo reflexivo do analista principal) e a lente atribuída`)
  const constituicao = tx`${f0Rival}\n\n**Sua lente nesta análise:** ${lente}`
  const leitura = await ler(cx, 'rival', constituicao)
  const c: Codificador = {
    quem: 'rival',
    prefixo: 'R.cod',
    funcao: 'rival',
    base: (b) => [
      [tx('Constituição analítica (F0)'), constituicao],
      [tx('Seu memo de leitura deste bloco'), leitura.memos[b.bloco] ?? '']
    ]
  }
  const feitos = await codificar(cx, c, null)
  registrar(reg, feitos)
  const { literais, exatos } = await gravarRegistro(cx, reg, 'rival/')
  const mapa = await construirTemas(cx, 'rival', reg, [
    [tx('Constituição analítica (F0)'), constituicao],
    [tx('Suas notas de leitura'), [...leitura.documentos.map((d) => `${d.arquivo}: ${d.movimento}`), ...leitura.tensoes.map((t) => tx`Tensão: ${t}`)].join('\n')]
  ])
  await escrever(cx, 'rival/evidencias.jsonl', reg.texto())
  const texto = mapaArquivo(tx('Mapa do analista rival'), reg, {}, mapa)
  await escrever(cx, MAPA_RIVAL, texto)
  evento(cx, horaDe(cx, 'R.temas'), tx`o rival entregou ${MAPA_RIVAL} e rival/evidencias.jsonl; o programa guardou os dois até a F4`)
  fecharBlocos(cx, 'F2', 'rival', (b) => {
    const f = feitos.find((x) => x.bloco.bloco === b.bloco)!
    return { decisao: f.decisao, razao: f.razao, chave: f.chave }
  })
  cx.hooks.progress({ calls: cx.passos.ctx.estado.calls, laneDone: 1 })
  return { reg, mapa, texto, literais, exatos }
}
