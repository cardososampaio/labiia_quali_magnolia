/**
 * The grounded theory (`kind: 'tf'`): from the framing to an explanation of a
 * social process, with its path in a notebook. It follows its own method
 * (`resources/ai/teoria-fundamentada`).
 *
 * What the program makes sure of, whatever the model says:
 * - the corpus is read in waves: each one is planned before it is read, and
 *   opens only after the memo of the one before; the last takes all the rest,
 *   so everything is read;
 * - what the interviewer says is no evidence;
 * - every quotation is the corpus's own text;
 * - the strength of a proposition, the saturation of a property and the reach
 *   of the theory have ceilings worked out from the evidence;
 * - a separate conversation tries to bring the theory down before the report,
 *   and what changed stays in the notebook.
 */
import { tv, tx } from '../idioma'
import { RunStop } from '../anonymize'
import type { CorpusBlock } from '../blocks'
import { camposBloco, lerBloco, registroCabe, vizinhanca, type BlocoFeito, type Codificado } from '../atr-conduzida/codificacao'
import { escrever, partes, sistema, tabela, temContexto, type Cx } from '../atr-conduzida/contexto'
import { avisoLotes, distribuir, emLotes } from '../atr-conduzida/distribuicao'
import { arr, idExcerto, Leitor, n, obj, s, semForma, um, type Schema } from '../atr-conduzida/leitor'
import { lerCodigos, lerExcertos, semRepetir, type TemaProposto } from '../atr-conduzida/mudancas'
import { juntos } from '../atr-conduzida/pedido'
import { proposto, voltarAoCorpus } from '../atr-conduzida/rapida'
import type { Registro } from '../atr-conduzida/registro'
import { gravarRegistro } from '../atr-conduzida/registro-arquivos'
import { REFERENCIA, regraCitar } from '../atr-conduzida/relato'
import { esquecidos, novoTema, semDestino } from '../atr-conduzida/temas'
import { blocoTexto, codigosTabela, excertoTexto, mapaTexto } from '../atr-conduzida/textos'
import {
  regraArquivo, aberturaDosDocs, afirmacaoCampos, afirmacoesTexto, conferirTextos, contestacaoTexto, contestar, depoisDe, docDe, docsInteiros, excertosTexto, MEDIADOR, nomeVisivel, fechar, guiado, lerAfirmacao, limitesComuns, paraLeitor, paraRepetir, provas, quemFez, regraLeitor, responder, semFim, umaLinha,
  type Afirmacao, type Central, type Ponto, type Resposta
} from './comum'
import { aplicarMudancas, camposTexto, conferenciaResumo, conferenciaTexto, conferir, emVolta, faltantesTexto, lerMudancas, mudancasCampo, provasContra, type Campo, type Conferencia, type Mudanca } from './conferencia'
import type { TfPedido, Vertente } from './pedidos'

export const RELATORIO_TF = 'saida/teoria-fundamentada.md'
export const CADERNO_TF = 'saida/caderno-de-analise.md'
/** Characters of corpus the blind reading has. */
const CEGA_MAX = 12_000
/** A proposition needs extracts from two documents: an explanation of what
 *  varies cannot rest on one. */
const FONTES = 2

const nomeVertente = (v: Vertente): string => ({ construtivista: tx('construtivista (Charmaz)'), classica: tx('clássica (Glaser)'), straussiana: tx('straussiana (Strauss e Corbin)') })[v]

// ---------------------------------------------------------------- 0

interface Enquadramento {
  pergunta: string
  processo: string
  posicionalidade: string
  vigilancia: string[]
  dados: string
  espera: string
  contrariaria: string
  documentos: string[]
  razao: string
  pessoas: string[]
}

async function enquadrar(cx: Cx, tf: TfPedido): Promise<Enquadramento> {
  return cx.passos.pedir<Enquadramento>({
    chave: 'TF.enquadramento',
    quem: 'principal',
    funcao: 'constituicao',
    fase: 'TF0',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx`Etapa 0 do método, na vertente ${nomeVertente(tf.vertente)}. Você só vê a abertura de cada documento: ainda não analise. Escreva a pergunta gerativa a partir da pergunta do pesquisador, declare o que você já sabe sobre o assunto e planeje a primeira onda, com um ou dois documentos.`
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Conceitos que o pesquisador quer sob vigilância'), tf.vigilancia ?? ''],
      [tx('Abertura dos documentos'), aberturaDosDocs(cx)]
    ),
    campos: obj({
      pergunta_gerativa: s(tx('Aberta: o que acontece aqui e como as pessoas lidam com isso.')),
      processo: s(tx('O processo social que a pergunta aponta, sem adiantar a resposta.')),
      posicionalidade: s(tx('O que o pesquisador traz, se ele disse, e o que você, um modelo de linguagem, traz.')),
      vigilancia: arr(s(), tx('Explicações prontas sobre o assunto que não podem virar código sem que o trecho as peça. Inclua as do pesquisador.')),
      contexto_dos_dados: s(tx('Quem produziu o material, para quê, que assuntos o roteiro pôs na conversa e o que as falhas da transcrição impedem.')),
      espera: s(tx('O que você espera encontrar na primeira onda.')),
      contrariaria: s(tx('O que contrariaria essa expectativa.')),
      primeira_onda: arr(s(), tx('Nomes dos documentos da primeira onda.')),
      razao: s(tx('Por que começar por eles.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      return {
        pergunta: l.texto('pergunta_gerativa', 15),
        processo: l.texto('processo', 15),
        posicionalidade: l.texto('posicionalidade', 30),
        vigilancia: l.textos('vigilancia', 1),
        dados: l.texto('contexto_dos_dados', 30),
        espera: l.texto('espera', 15),
        contrariaria: l.texto('contrariaria', 15),
        pessoas: [],
        documentos: l.textos('primeira_onda', 1).map((x) => docDe(cx, x)).filter((x): x is string => !!x),
        razao: l.texto('razao', 10)
      }
    },
    atividade: guiado('frame')
  })
}

// ---------------------------------------------------------------- 1: waves

const MOTIVOS = ['fala de quem pergunta', 'fora do assunto', 'concordância mínima', 'repetição', 'ininteligível'] as const

interface Lido extends Codificado {
  memo: string
  semCodigo: { linhas: string; motivo: string }[]
}
type Feito = BlocoFeito & Lido


const regraVertente = (v: Vertente): string =>
  v === 'classica' ? tx(' Pergunte sempre qual é a preocupação principal de quem fala e como ela é resolvida.') : ''

async function codificarOnda(cx: Cx, tf: TfPedido, q: Enquadramento, onda: Onda, conta: { feitos: number }): Promise<Feito[]> {
  const instrucoes = await sistema(cx, 'principal', [])
  const campos = camposBloco()
  const codigos = cx.reg.ativos.map((c) => `${c.id} — ${c.rotulo}`).join('\n').slice(0, Math.floor(cx.passos.cabem('principal') / 4))
  return juntos(
    onda.blocos.map((b) => async () => {
      const chave = `TF.cod.${b.bloco}`
      const r = await cx.passos.pedir<Lido>({
        chave,
        quem: 'principal',
        funcao: 'codificacao',
        fase: 'TF2',
        sistema: instrucoes,
        texto: partes(
          [
            tx('O que fazer'),
            tx`Codificação inicial do bloco ${b.bloco}, incidente por incidente, do começo ao fim. O rótulo vai em gerúndio, perto do que a pessoa faz ou diz. Se a ação e a razão são as de um código já usado, repita o nome dele exatamente; se a razão muda, crie outro. Antes de criar um código, compare o incidente com os já usados: um código por fala não é comparação. Condições pequenas contam: “se”, “mas”, “desde que”. Em falante, escreva MOD quando quem fala é quem pergunta: isso não é evidência. Toda fala sem código recebe um motivo em sem_codigo.` + regraVertente(tf.vertente)
          ],
          [tx('Pergunta gerativa'), q.pergunta],
          [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
          [tx('Conceitos sob vigilância'), q.vigilancia.map((x) => `- ${x}`).join('\n')],
          [tx('Plano desta onda'), tx`Espera: ${onda.espera}\nContrariaria: ${onda.contrariaria}`],
          [tx('Códigos já usados'), codigos],
          [tx('Linhas vizinhas, só para contexto (não codifique)'), vizinhanca(cx, b)],
          [tx('Bloco a codificar'), blocoTexto(cx, b)]
        ),
        campos: obj({
          ...(campos.properties as Record<string, Schema>),
          sem_codigo: arr(obj({ linhas: s(tx('Por exemplo: 12 ou 12-15.')), motivo: um(MOTIVOS) })),
          memo: s(tx('Raciocínio, não resumo: uma comparação, uma dúvida ou uma hipótese tirada destes incidentes.'))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          return { ...lerBloco(cx, b)(v, p), memo: l.texto('memo', 30), semCodigo: l.itens('sem_codigo', 0, (x) => ({ linhas: x.texto('linhas'), motivo: x.umDe('motivo', MOTIVOS) })) }
        },
        atividade: { ...guiado('code', conta.feitos, cx.blocos.length), block: b.bloco }
      })
      conta.feitos++
      cx.hooks.progress({ calls: cx.passos.ctx.estado.calls, readDocs: [b.arquivo] })
      return { ...r, bloco: b, chave }
    })
  )
}

/** Puts a wave in the record: a code with the name of an earlier one is the
 *  same code, and what the interviewer says enters as no evidence. */
function registrarOnda(reg: Registro, feitos: readonly Feito[]): { novos: number; repetidos: number } {
  const conta = { novos: 0, repetidos: 0 }
  for (const f of feitos) {
    const ids = f.excertos.map((e) => (MEDIADOR.test(e.falante ?? '') || e.forma !== 'literal' ? null : reg.novoExcerto(e).id))
    for (const c of f.codigos) {
      const excertos = c.excertos.map((i) => ids[i]).filter((x): x is string => !!x)
      if (!excertos.length) continue
      const igual = reg.ativos.find((x) => semForma(x.rotulo) === semForma(c.rotulo))
      if (igual) {
        igual.excertos = [...new Set([...igual.excertos, ...excertos])]
        conta.repetidos++
      } else {
        reg.novoCodigo({ rotulo: c.rotulo, nota: c.nota, excertos })
        conta.novos++
      }
    }
  }
  return conta
}

interface Onda {
  blocos: CorpusBlock[]
  razao: string
  espera: string
  contrariaria: string
  novos: number
  repetidos: number
  /** The documents were picked by what the wave before left open. */
  escolhida?: boolean
  fecho?: Fecho
}
interface Fecho {
  comparacao: string
  surpresa: string
  fortes: string
  lacunas: string
  proximos: string[]
  razao: string
  espera: string
  contrariaria: string
  fusoes: { fica: string; entram: string[]; razao: string }[]
  /** After the last wave: who is who across the documents, and the context of
   *  the data again, now that all of it was read. */
  pessoas: string[]
  dados: string
}

async function fecharOnda(cx: Cx, q: Enquadramento, i: number, total: number, onda: Onda, feitos: readonly Feito[], restam: readonly string[], escolhe: number): Promise<Fecho> {
  const memos = feitos.map((f) => `- ${f.bloco.arquivo}: ${f.memo}`).join('\n')
  const ultima = i === total
  const ativo = (id: string): boolean => cx.reg.codigo(id)?.estado === 'ativo'
  return cx.passos.pedir<Fecho>({
    chave: `TF.onda.${i}`,
    quem: 'principal',
    funcao: 'memo',
    fase: 'TF2',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx`Feche a onda ${i}: escreva o memo de comparação e o que surpreendeu em relação ao plano. Compare os códigos entre si e funda os que dizem a mesma ação pela mesma razão com palavras diferentes; o que muda de razão, condição ou consequência fica separado. ` +
          (restam.length
            ? escolhe
              ? tx`Depois planeje a próxima, com até ${escolhe} documento(s), escolhidos pela lacuna que podem preencher.`
              : tx('Depois planeje a próxima onda, que lê todos os documentos que restam.')
            : tx('Foi a última onda: nos campos do plano, diga que material novo você procuraria.')) +
          (ultima ? tx(' Com tudo lido, diga também quem é quem entre os documentos e escreva de novo o contexto dos dados: a primeira versão só viu a abertura deles.') : '')
      ],
      [tx('Pergunta gerativa'), q.pergunta],
      [tx('Plano desta onda'), tx`Espera: ${onda.espera}\nContrariaria: ${onda.contrariaria}`],
      [tx('Memos dos blocos'), memos],
      [tx('Documentos ainda não lidos'), restam.map((x) => `- ${x}`).join('\n')],
      ...(ultima ? ([[tx('Contexto dos dados, escrito antes da leitura'), q.dados], [tx('O corpus inteiro'), docsInteiros(cx) ?? '']] as [string, string][]) : []),
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', cx.reg, memos.length + (ultima ? 45_000 : 20_000))]
    ),
    campos: obj({
      comparacao: s(tx('Incidentes com o mesmo código: o que muda entre eles? Códigos vizinhos: uma coisa ou duas? A mesma pessoa se mantém quando o assunto muda?')),
      surpresa: s(tx('O que contrariou o previsto; se nada, diga onde procurou.')),
      codigos_fortes: s(tx('Que códigos explicam mais incidentes e por quê.')),
      lacunas: s(tx('O que ainda não se sabe.')),
      proximos: arr(s(), tx('Nomes dos documentos da próxima onda; vazio se ela lê todos os que restam ou se esta foi a última.')),
      razao: s(tx('Por que estes, agora.')),
      espera: s(tx('O que você espera encontrar.')),
      contrariaria: s(tx('O que contrariaria a explicação atual.')),
      fusoes: arr(obj({ fica: s(tx('ID do código que fica.')), entram: arr(s(), tx('IDs dos que entram nele.')), razao: s() }), tx('Vazio se nenhum código repete outro.')),
      ...(ultima
        ? {
            pessoas: arr(s(), tx('Uma linha por pessoa que aparece em mais de um documento ou é citada em outro: nome, onde aparece e se é a mesma pessoa, provável ou indeterminado, com o documento e a linha que mostram isso.')),
            contexto_dos_dados: s(tx('Quem produziu o material, para quê, em que ordem os documentos se seguem, que assuntos o roteiro pôs na conversa e o que as falhas da transcrição impedem.'))
          }
        : {})
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      return {
        comparacao: l.texto('comparacao', 60),
        surpresa: l.texto('surpresa', 15),
        fortes: l.texto('codigos_fortes', 15),
        lacunas: l.texto('lacunas', 15),
        proximos: l.textos('proximos').map((x) => docDe(cx, x)).filter((x): x is string => !!x && restam.includes(x)),
        razao: l.texto('razao', 5),
        espera: l.texto('espera', 10),
        contrariaria: l.texto('contrariaria', 10),
        fusoes: l.itens('fusoes', 0, (x) => ({ fica: x.id('fica'), entram: x.ids('entram', 1), razao: x.texto('razao', 5) })).filter((x) => ativo(x.fica)),
        pessoas: ultima ? l.textos('pessoas') : [],
        dados: ultima ? l.texto('contexto_dos_dados', 30) : ''
      }
    },
    atividade: guiado('memo')
  })
}

/** Reads the whole corpus in waves. With one document, the waves are parts of it. */
async function ondas(cx: Cx, tf: TfPedido, q: Enquadramento): Promise<{ ondas: Onda[]; feitos: Feito[] }> {
  const umSo = cx.docs.length < 2
  const unidade = (b: CorpusBlock): string => (umSo ? b.bloco : b.arquivo)
  let restam = [...new Set(cx.blocos.map(unidade))]
  const total = Math.min(tf.depth === 'aprofundada' ? 3 : 2, restam.length)
  const out: Onda[] = []
  const todos: Feito[] = []
  const conta = { feitos: 0 }
  const { reg } = cx
  let escolhida = false
  let plano: Pick<Fecho, 'proximos' | 'razao' | 'espera' | 'contrariaria'> = { proximos: q.documentos, razao: q.razao, espera: q.espera, contrariaria: q.contrariaria }
  for (let i = 1; i <= total; i++) {
    const depois = total - i
    // Each wave to come needs at least one document of its own.
    const max = depois ? Math.min(restam.length - depois, i === 1 ? 2 : Math.ceil(restam.length / 2)) : restam.length
    const pedidos = [...new Set(plano.proximos)].filter((x) => restam.includes(x)).slice(0, max)
    const vez = depois ? (pedidos.length ? pedidos : restam.slice(0, max)) : restam
    restam = restam.filter((x) => !vez.includes(x))
    const onda: Onda = { blocos: cx.blocos.filter((b) => vez.includes(unidade(b))), razao: plano.razao, espera: plano.espera, contrariaria: plano.contrariaria, novos: 0, repetidos: 0, escolhida }
    const feitos = await codificarOnda(cx, tf, q, onda, conta)
    Object.assign(onda, registrarOnda(cx.reg, feitos))
    todos.push(...feitos)
    const escolhe = depois > 1 && !umSo ? Math.min(restam.length - depois + 1, Math.ceil(restam.length / 2)) : 0
    onda.fecho = await fecharOnda(cx, q, i, total, onda, feitos, umSo ? [] : restam, escolhe)
    for (const f of onda.fecho.fusoes) for (const id of f.entram) if (id !== f.fica && reg.codigo(id)?.estado === 'ativo' && reg.codigo(f.fica)?.estado === 'ativo') reg.fundir(id, f.fica, f.razao)
    escolhida = escolhe > 0
    plano = onda.fecho
    out.push(onda)
    await gravarRegistro(cx, cx.reg)
  }
  return { ondas: out, feitos: todos }
}

// ---------------------------------------------------------------- 3: focused coding

interface Focais {
  preocupacao: string
  focais: TemaProposto[]
  fora: { codigo: string; razao: string }[]
}

async function focalizar(cx: Cx, tf: TfPedido, q: Enquadramento, memos: string): Promise<Focais> {
  const { reg } = cx
  const r = await cx.passos.pedir<Focais>({
    chave: 'TF.focalizada',
    quem: 'principal',
    funcao: 'temas',
    fase: 'TF3',
    porItem: { fora: ['codigo'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        (tf.vertente === 'classica'
          ? tx('Codificação seletiva: diga primeiro qual é a preocupação principal de quem fala e construa só os códigos focais que se ligam a ela. ')
          : tx('Codificação focalizada: reúna os códigos iniciais que explicam vários incidentes em códigos focais, que dizem o que as pessoas fazem, e não de que assunto falam. ')) +
          tx('Todo código inicial entra em um focal ou em fora, com a razão. Preserve os que contradizem os demais.') + avisoLotes(reg)
      ],
      [tx('Pergunta gerativa'), q.pergunta],
      [tx('Conceitos sob vigilância'), q.vigilancia.map((x) => `- ${x}`).join('\n')],
      [tx('Memos das ondas'), memos],
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', reg, memos.length + 30_000)]
    ),
    campos: obj({
      preocupacao: s(tx('O que mais preocupa quem fala e como lida com isso.')),
      focais: arr(obj({ nome: s(tx('Em gerúndio.')), definicao: s(), inclui: s(), exclui: s(), codigos: arr(s(), tx('IDs dos códigos iniciais.')) })),
      fora: arr(obj({ codigo: s(), razao: s() }))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const focais = l.lista('focais', 2).map((x) => proposto({ nome: x.texto('nome', 4), conceito: x.texto('definicao', 20), fronteira: tx`Inclui: ${x.texto('inclui', 5)} Exclui: ${x.texto('exclui', 5)}`, codigos: lerCodigos(x, reg, 'codigos', 1) }))
      semRepetir(l, focais)
      const fora = l.lista('fora').map((x) => ({ codigo: x.id('codigo'), razao: x.texto('razao', 5) }))
      const ditos = new Set([...focais.flatMap((f) => f.codigos), ...fora.map((x) => x.codigo)])
      const faltam = reg.ativos.filter((c) => !ditos.has(c.id)).map((c) => c.id)
      if (!emLotes(reg)) fora.push(...esquecidos(l, reg.ativos.length, faltam, tx`códigos iniciais sem focal e sem razão para ficar fora: ${faltam.join(', ')}`, semDestino()))
      return { preocupacao: l.texto('preocupacao', 20), focais, fora }
    },
    atividade: guiado('focus')
  })
  await distribuir(cx, 'principal', reg, 'TF.focalizada', 'TF3', r.focais, r.fora)
  for (const f of r.focais) novoTema(reg, 'candidato', f)
  return r
}

async function axial(cx: Cx, focais: string): Promise<string> {
  const campos = (): [string, string][] => [
    ['causais', tx('Condições causais')],
    ['contexto', tx('Contexto')],
    ['intervenientes', tx('Condições intervenientes')],
    ['acoes', tx('Ações e interações')],
    ['consequencias', tx('Consequências')]
  ]
  const { reg } = cx
  return cx.passos.pedir<string>({
    chave: 'TF.axial',
    quem: 'principal',
    funcao: 'axial',
    fase: 'TF4',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [tx('O que fazer'), tx('Codificação axial: para cada fenômeno que os códigos focais mostram, diga em que condições acontece, o que as pessoas fazem e com que consequências. Use as perguntas para ligar os códigos; não preencha o que os excertos não mostram: escreva que não se sabe.')],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Códigos focais'), focais],
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', reg, focais.length + 20_000)]
    ),
    campos: obj({ fenomenos: arr(obj({ fenomeno: s(), ...Object.fromEntries(campos().map(([k, d]) => [k, s(d)])) })) }),
    ler: (v, p) =>
      Leitor.de(v, p)
        .itens('fenomenos', 1, (x) => [`### ${x.texto('fenomeno', 4)}`, '', ...campos().map(([k, d]) => `- **${d}:** ${x.texto(k, 5)}`)].join('\n'))
        .join('\n\n'),
    atividade: guiado('axial')
  })
}

// ---------------------------------------------------------------- 4: categories

interface Propriedade {
  nome: string
  poloA: string
  poloB: string
  /** Extracts of each pole, and all of them. */
  noA: string[]
  noB: string[]
  excertos: string[]
}
interface Categoria {
  /** The final theme of the record that carries it to the project. */
  id: string
  nome: string
  definicao: string
  focais: string[]
  codigos: string[]
  propriedades: Propriedade[]
  condicoes: string
  acoes: string
  consequencias: string
  negativos: { excerto: string; porque: string }[]
  procura: string
  lacunas: string
}

/** How developed a property is, by where its extracts come from. */
function situacao(reg: Registro, p: Propriedade): 'desenvolvida' | 'parcial' | 'frágil' {
  const fontes = new Set(p.excertos.map((q) => reg.excerto(q)?.fonte))
  if (!p.noA.length || !p.noB.length) return 'frágil'
  return p.excertos.length >= 3 && fontes.size >= 2 ? 'desenvolvida' : p.excertos.length >= 2 && fontes.size >= 2 ? 'parcial' : 'frágil'
}

const propriedadeCampos = (): Record<string, Schema> => ({
  nome: s(),
  polo_a: s(tx('Um ponto da variação que alguém mostra. Falta de informação no corpus não é polo.')),
  polo_b: s(tx('O ponto oposto, também mostrado por alguém.')),
  excertos_a: arr(s(idExcerto()), tx('Excertos do primeiro polo.')),
  excertos_b: arr(s(idExcerto()), tx('Excertos do segundo polo.'))
})
function lerPropriedade(y: Leitor, reg: Registro): Propriedade {
  const noA = lerExcertos(y, reg, 'excertos_a', 0, true)
  const noB = lerExcertos(y, reg, 'excertos_b', 0, true).filter((q) => !noA.includes(q))
  const nome = y.texto('nome', 3)
  if (!noA.length && !noB.length) y.grave(tx`a propriedade ${nome} não tem nenhum excerto`)
  else if (!noA.length || !noB.length) y.leve(tx`a propriedade ${nome} só tem excerto em um dos polos: sem variação mostrada, não é dimensão`)
  return { nome, poloA: y.texto('polo_a', 2), poloB: y.texto('polo_b', 2), noA, noB, excertos: [...noA, ...noB] }
}

async function categorizar(cx: Cx, q: Enquadramento, preocupacao: string, focais: string, eixos: string, memos: string): Promise<{ categorias: Categoria[]; fora: { focal: string; razao: string }[] }> {
  const { reg } = cx
  const cands = reg.temasDe('candidato')
  const r = await cx.passos.pedir<{ categorias: Categoria[]; fora: { focal: string; razao: string }[] }>({
    chave: 'TF.categorias',
    quem: 'principal',
    funcao: 'categorias',
    fase: 'TF4',
    porItem: { categorias: ['nome'], fora: ['focal'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Eleve a categorias os códigos focais que explicam outros e variam. A categoria é um conceito sobre o que as pessoas fazem com a preocupação delas; uma regra, um documento ou um sistema é condição, não categoria. A definição vai ao relatório: fala das pessoas, não das escolhas da análise. Cada categoria tem ao menos duas propriedades que vão de um polo a outro, com excertos que mostrem a variação, e os casos que não se encaixam. Releia a fala inteira antes de pôr um excerto em um polo. Todo focal entra em uma categoria ou em fora, com a razão. Prefira poucas categorias densas.')
      ],
      [tx('Pergunta gerativa'), q.pergunta],
      [tx('Preocupação principal de quem fala'), preocupacao],
      [tx('Quem é quem e de onde vem o material'), q.dados],
      [tx('Códigos focais'), focais],
      [tx('Codificação axial'), eixos],
      [tx('Memos das ondas'), memos],
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', reg, focais.length + eixos.length + memos.length + 30_000)]
    ),
    campos: obj({
      categorias: arr(
        obj({
          nome: s(tx('Diz o que as pessoas fazem com uma preocupação.')),
          definicao: s(),
          focais: arr(s(), tx('IDs dos focais (TC…) que a formam.')),
          codigos: arr(s(), tx('IDs de códigos (C…) sem focal que também entram; vazio se nenhum.')),
          propriedades: arr(obj(propriedadeCampos()), tx('Ao menos duas.')),
          condicoes: s(tx('Quando acontece.')),
          acoes: s(tx('O que as pessoas fazem.')),
          consequencias: s(tx('Com que resultado.')),
          casos_negativos: arr(obj({ excerto: s(idExcerto()), porque: s(tx('Por que a categoria não o explica.')) })),
          procura: s(tx('Onde você procurou casos negativos.')),
          lacunas: s()
        })
      ),
      fora: arr(obj({ focal: s(), razao: s() }))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const categorias = l.lista('categorias', 1).map((x): Categoria => {
        const focaisDela = [...new Set(x.ids('focais', 1))]
        for (const f of focaisDela) if (!cands.some((c) => c.id === f)) x.leve(tx`focal desconhecido: ${f}`)
        const certos = focaisDela.filter((f) => cands.some((c) => c.id === f))
        if (!certos.length) x.grave(tx('a categoria não tem nenhum código focal'))
        const propriedades = x.itens('propriedades', 1, (y) => lerPropriedade(y, reg))
        if (propriedades.length < 2) x.leve(tx('a categoria precisa de ao menos duas propriedades'))
        return {
          id: '',
          nome: nomeVisivel(x.texto('nome', 4)),
          definicao: x.texto('definicao', 25),
          focais: certos,
          codigos: lerCodigos(x, reg, 'codigos', 0),
          propriedades,
          condicoes: x.texto('condicoes', 10),
          acoes: x.texto('acoes', 10),
          consequencias: x.texto('consequencias', 10),
          negativos: x.itens('casos_negativos', 0, (y) => ({ excerto: excertoUnico(y, reg), porque: y.texto('porque', 10) })),
          procura: x.texto('procura', 10),
          lacunas: x.texto('lacunas', 5)
        }
      })
      semRepetir(l, categorias)
      const fora = l.lista('fora').map((x) => ({ focal: x.id('focal'), razao: x.texto('razao', 5) }))
      const faltam = cands.filter((c) => !categorias.some((k) => k.focais.includes(c.id)) && !fora.some((x) => x.focal === c.id)).map((c) => c.id)
      if (faltam.length) l.leve(tx`códigos focais sem destino: ${faltam.join(', ')}`)
      return { categorias, fora: [...fora, ...faltam.map((focal) => ({ focal, razao: semDestino() }))] }
    },
    atividade: guiado('categories')
  })
  for (const k of r.categorias) {
    const origem = k.focais.map((f) => reg.tema(f)!)
    const negativos = [...new Set([...k.negativos.map((x) => x.excerto), ...origem.flatMap((t) => t.tensoes)])]
    const t = novoTema(reg, 'final', proposto({ nome: k.nome, conceito: k.definicao, codigos: [...new Set([...origem.flatMap((o) => o.codigos), ...k.codigos])].filter((c) => reg.codigo(c)?.estado === 'ativo'), origem: k.focais, tensoes: negativos }))
    t.ancoras = [...new Set(k.propriedades.flatMap((x) => x.excertos))].filter((x) => !negativos.includes(x))
    k.id = t.id
  }
  const dentro = new Set(reg.temasDe('final').flatMap((t) => t.codigos))
  for (const c of reg.ativos) if (!dentro.has(c.id)) Object.assign(c, { estado: 'residuo', justificativa: tx('não entrou em nenhuma categoria') })
  return r
}

/** One extract, by its identifier; a wrong one leaves its item out. */
function excertoUnico(l: Leitor, reg: Registro): string {
  const q = reg.excertoEm(l.texto('excerto'))
  if (!reg.literal(q)) l.grave(tx`${q} não existe no registro de excertos`)
  return q
}

function categoriaTexto(reg: Registro, k: Categoria, comExcertos = true): string {
  const ver = (q: string): string => (comExcertos ? `  - ${excertoTexto(reg, q)}` : `  - ${q}`)
  return [
    `## ${k.id} — ${k.nome}`,
    k.definicao,
    ...k.propriedades.flatMap((p, i) => [tx`- Propriedade ${i + 1}: ${p.nome}`, tx`  Desenvolvimento: ${tv(situacao(reg, p))}`, ...([[p.poloA, p.noA], [p.poloB, p.noB]] as const).flatMap(([polo, qs]) => (comExcertos ? [`  ${polo}:`, ...qs.map(ver)] : [`  ${polo}: ${qs.join(', ') || '—'}`]))]),
    tx`- Condições: ${k.condicoes}`,
    tx`- Ações: ${k.acoes}`,
    tx`- Consequências: ${k.consequencias}`,
    tx`- Casos negativos: ${k.negativos.map((x) => `${x.excerto}: ${x.porque}`).join('; ') || tx`nenhum; ${k.procura}`}`,
    ...(comExcertos ? k.negativos.map((x) => ver(x.excerto)) : []),
    tx`- Lacunas: ${k.lacunas}`
  ].join('\n')
}

// ---------------------------------------------------------------- 5: integration

interface Integracao {
  candidatas: { nome: string; explica: string; resolve: string; deixa: string }[]
  central: Central
  razao: string
  formas: { forma: string; ajusta: string; quebra: string }[]
  proposicoes: Afirmacao[]
  rivais: { explicacao: string; explica: string; deixa: string; dado: string }[]
  enredo: string
}

async function integrar(cx: Cx, q: Enquadramento, preocupacao: string, temas: { id: string; nome: string }[], categorias: string, memos: string): Promise<Integracao> {
  const { reg } = cx
  return cx.passos.pedir<Integracao>({
    chave: 'TF.integracao',
    quem: 'principal',
    funcao: 'integrador',
    fase: 'TF5',
    porItem: { proposicoes: ['nome'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Integre as categorias. Compare ao menos três candidatas a categoria central e escolha a que melhor explica como as pessoas lidam com a preocupação principal e por que lidam de modos diferentes. Uma regra, um documento, um sistema ou uma condição não é categoria central: é o que põe a preocupação. Teste ao menos três formas de relação; escreva proposições que ligam categorias, no formato “quando X, as pessoas tendem a Y, porque Z, exceto se W”, com excertos a favor e contra. Cada proposição relaciona ao menos duas categorias e pode ser desmentida: se cobre todos os casos possíveis, como “fazem X ou Y”, ela não diz nada. Cada parte da pergunta gerativa tem uma proposição, ou o enredo diz que o corpus não a responde. Dê ao menos duas explicações rivais do conjunto. Só compare falas que respondem à mesma situação.')
      ],
      [tx('Pergunta gerativa'), q.pergunta],
      [tx('Preocupação principal de quem fala'), preocupacao],
      [tx('Quem é quem e de onde vem o material'), q.dados],
      [tx('Categorias'), categorias],
      [tx('Memos das ondas'), memos],
      [tx('Códigos e excertos'), registroCabe(cx, 'principal', reg, categorias.length + memos.length + 30_000)]
    ),
    campos: obj({
      candidatas: arr(obj({ nome: s(), explica: s(tx('O que ela explica bem.')), resolve: s(tx('Como as pessoas tratam a preocupação principal por meio dela, e o que ela diz das diferenças entre elas.')), deixa_de_fora: s() }), tx('Ao menos três.')),
      central_nome: s(tx('A categoria central escolhida.')),
      central_definicao: s(tx('O que as pessoas fazem com a preocupação principal, e como isso varia.')),
      razao: s(tx('Por que ela, e não as outras.')),
      formas_de_relacao: arr(obj({ forma: s(tx('Processo, condição, tipologia, estratégia, ciclo, grau, limite…')), ajusta: s(tx('Onde se ajusta.')), quebra: s(tx('Onde quebra.')) }), tx('Ao menos três.')),
      proposicoes: arr(obj({ ...afirmacaoCampos(), liga: arr(um(temas.map((t) => t.id)), tx('As categorias que a proposição relaciona, ao menos duas.')) }), tx('De duas a seis.')),
      rivais: arr(obj({ explicacao: s(), explica: s(), deixa_de_fora: s(), dado: s(tx('Que dado decidiria.')) }), tx('Ao menos duas.')),
      enredo: s(tx('A explicação contada em um ou dois parágrafos, sem citações.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const aoMenos = <T>(k: string, min: number, lidos: T[]): T[] => {
        if (lidos.length < min) l.leve(tx`${k}: ao menos ${min}`)
        return lidos
      }
      const proposicoes = l.itens('proposicoes', 1, (x) => {
        const liga = [...new Set(x.ids('liga', 0))].filter((id) => temas.some((t) => t.id === id))
        const a = lerAfirmacao(x, reg, FONTES)
        if (liga.length < 2 && temas.length > 1) x.leve(tx`a proposição ${a.nome} não relaciona duas categorias`)
        return { ...a, liga }
      }).map((a, i): Afirmacao => ({ id: `P${i + 1}`, ...a }))
      return {
        candidatas: aoMenos('candidatas', 3, l.itens('candidatas', 1, (x) => ({ nome: nomeVisivel(x.texto('nome', 3)), explica: x.texto('explica', 10), resolve: x.texto('resolve', 10), deixa: x.texto('deixa_de_fora', 5) }))),
        central: { nome: nomeVisivel(l.texto('central_nome', 4)), definicao: l.texto('central_definicao', 25) },
        razao: l.texto('razao', 20),
        formas: aoMenos('formas_de_relacao', 3, l.itens('formas_de_relacao', 1, (x) => ({ forma: x.texto('forma', 3), ajusta: x.texto('ajusta', 5), quebra: x.texto('quebra', 5) }))),
        proposicoes,
        rivais: aoMenos('rivais', 2, l.itens('rivais', 1, (x) => ({ explicacao: x.texto('explicacao', 10), explica: x.texto('explica', 5), deixa: x.texto('deixa_de_fora', 5), dado: x.texto('dado', 5) }))),
        enredo: l.texto('enredo', 100)
      }
    },
    atividade: guiado('integrate')
  })
}

// ---------------------------------------------------------------- 6: saturation

const VEREDITOS = ['saturada no corpus', 'parcial', 'não saturada'] as const
interface Saturacao {
  categoria: string
  numero: number
  veredito: (typeof VEREDITOS)[number]
  razao: string
  coletar: string
}

/** The extracts of the properties by the wave that brought them: whether the
 *  last ones changed anything is what saturation asks. */
function ondaDosTrechos(reg: Registro, ks: readonly Categoria[], ondas: readonly Onda[]): string {
  const usados = [...new Set(ks.flatMap((k) => k.propriedades.flatMap((p) => p.excertos)))].sort()
  return ondas.map((o, i) => tx`Onda ${i + 1}: ${usados.filter((q) => o.blocos.some((b) => b.bloco === reg.excerto(q)?.bloco)).join(', ') || '—'}`).join('\n')
}

async function saturar(cx: Cx, ks: readonly Categoria[], categorias: string, curva: string, porOnda: string): Promise<Saturacao[]> {
  const temas = ks.map((k) => ({ id: k.id, nome: k.nome }))
  return cx.passos.pedir<Saturacao[]>({
    chave: 'TF.saturacao',
    quem: 'principal',
    funcao: 'saturacao',
    fase: 'TF6',
    porItem: { propriedades: ['categoria', 'numero'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [tx('O que fazer'), tx('Julgue a saturação de cada propriedade: os últimos incidentes mudaram alguma coisa? Os dois polos têm exemplos? Quantidade de incidentes não decide. Escreva cada razão em até duas frases e o que coletar em uma.')],
      [tx('Categorias'), categorias],
      [tx('Códigos novos por onda'), curva],
      [tx('Em que onda entrou cada trecho'), porOnda]
    ),
    campos: obj({ propriedades: arr(obj({ categoria: um(ks.map((k) => k.id)), numero: n(tx('Número da propriedade na categoria.')), veredito: um(VEREDITOS), razao: s(), coletar: s(tx('O que coletar para decidir.')) }), tx('Todas as propriedades de todas as categorias.')) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const lidas = l.itens('propriedades', 1, (x): Saturacao => {
        const categoria = x.tema('categoria', temas)
        const numero = x.numero('numero') ?? 0
        const prop = ks.find((k) => k.id === categoria)?.propriedades[numero - 1]
        if (!prop) x.grave(tx`propriedade desconhecida: ${categoria} ${numero}`)
        const dito = x.umDe('veredito', VEREDITOS)
        // A property seen in one place, or twice, cannot be saturated.
        const sit = prop ? situacao(cx.reg, prop) : 'frágil'
        const veredito = sit === 'frágil' ? 'não saturada' : sit === 'parcial' && dito === 'saturada no corpus' ? 'parcial' : dito
        return { categoria, numero, veredito, razao: x.texto('razao', 10), coletar: x.texto('coletar', 5) }
      })
      const falta = ks.flatMap((k) => k.propriedades.map((_, i) => `${k.id} ${i + 1}`)).filter((x) => !lidas.some((y) => `${y.categoria} ${y.numero}` === x))
      if (falta.length) l.leve(tx`propriedades sem julgamento: ${falta.join(', ')}`)
      return lidas
    },
    atividade: guiado('saturation')
  })
}

// ---------------------------------------------------------------- 7: blind reading

interface Cega {
  blocos: CorpusBlock[]
  marcou: number
  /** Extracts only the blind reading marked. */
  so: string[]
}

/** Another reader codes a part of the corpus where the explanation is at
 *  stake, knowing only the question. */
async function lerAsCegas(cx: Cx, proposicoes: readonly Afirmacao[]): Promise<Cega> {
  const { reg } = cx
  const peso = (b: CorpusBlock): number => proposicoes.flatMap((x) => [...x.favor, ...x.contra]).filter((q) => reg.excerto(q)?.bloco === b.bloco).length
  const ordem = [...cx.blocos].sort((a, b) => peso(b) - peso(a) || a.bloco.localeCompare(b.bloco))
  const blocos: CorpusBlock[] = []
  let soma = 0
  for (const b of ordem) {
    if (blocos.length && soma + b.caracteres > CEGA_MAX) continue
    blocos.push(b)
    soma += b.caracteres
  }
  const instrucoes = await sistema(cx, 'rival', [])
  const lidos = await juntos(
    blocos.map((b) => () =>
      cx.passos.pedir<Codificado>({
        chave: `TF.cega.${b.bloco}`,
        quem: 'rival',
        funcao: 'rival',
        fase: 'TF8',
        sistema: instrucoes,
        texto: partes(
          [tx('O que fazer'), tx`Codifique o bloco ${b.bloco}, incidente por incidente, em gerúndio, do começo ao fim. Marque tudo o que importa para a pergunta, inclusive o que parece não combinar com o resto. Em falante, escreva MOD quando quem fala é quem pergunta.`],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Bloco a codificar'), blocoTexto(cx, b)]
        ),
        campos: camposBloco(),
        ler: lerBloco(cx, b),
        atividade: { ...guiado('blind'), block: b.bloco }
      })
    )
  )
  // The second analyst is done: the progress stops showing that reading.
  cx.hooks.progress({ calls: cx.passos.ctx.estado.calls, laneDone: 1 })
  const linhas = (loc: string): [number, number] => {
    const [a, z] = (loc.match(/\d+/g) ?? ['0']).map(Number)
    return [a!, z ?? a!]
  }
  const so: string[] = []
  let marcou = 0
  for (const e of lidos.flatMap((x) => x.excertos)) {
    if (e.forma !== 'literal' || MEDIADOR.test(e.falante ?? '')) continue
    marcou++
    const [a, z] = linhas(e.localizador)
    const fonte = reg.fonteDe(e.arquivo)!.id
    const visto = reg.excertos.some((x) => {
      const [c, d] = linhas(x.localizador)
      return x.fonte === fonte && !so.includes(x.id) && c <= z && d >= a && (x.texto.includes(e.texto) || e.texto.includes(x.texto) || c !== d || a !== z)
    })
    if (!visto) so.push(reg.novoExcerto(e).id)
  }
  return { blocos, marcou, so }
}

// ---------------------------------------------------------------- the answer changes categories

type CategoriaMudada = Pick<Categoria, 'id' | 'nome' | 'definicao' | 'condicoes' | 'acoes' | 'consequencias' | 'negativos'> & { propriedades: (Propriedade & { numero: number })[] }

/** An accepted remark about a category changes the category, not only the answer. */
const categoriasNaResposta = (reg: Registro, ks: readonly Categoria[]) => ({
  pedido: tx('Um problema de categoria, propriedade, condição ou caso negativo se resolve em categorias_mudadas: devolva inteira cada categoria que muda. A definição fala das pessoas, não das escolhas da análise.'),
  campos: {
    categorias_mudadas: arr(
      obj({
        categoria: um(ks.map((k) => k.id)),
        nome: s(),
        definicao: s(),
        condicoes: s(),
        acoes: s(),
        consequencias: s(),
        casos_negativos: arr(obj({ excerto: s(idExcerto()), porque: s() }), tx('Todos: os que ficam e os que entram.')),
        propriedades: arr(obj({ numero: n(tx('Número da propriedade na categoria.')), ...propriedadeCampos() }), tx('Só as que mudam.'))
      }),
      tx('Vazio se nenhuma categoria muda.')
    )
  },
  ler: (l: Leitor, aceitos: Ponto[]): CategoriaMudada[] => {
    const mudadas = l.itens('categorias_mudadas', 0, (x): CategoriaMudada => {
      const id = x.tema('categoria', ks.map((k) => ({ id: k.id, nome: k.nome })))
      const antes = ks.find((k) => k.id === id)
      if (!antes) x.grave(tx`categoria desconhecida: ${id}`)
      return {
        id,
        nome: nomeVisivel(x.texto('nome', 4)),
        definicao: x.texto('definicao', 25),
        condicoes: x.texto('condicoes', 10),
        acoes: x.texto('acoes', 10),
        consequencias: x.texto('consequencias', 10),
        negativos: x.itens('casos_negativos', 0, (y) => ({ excerto: excertoUnico(y, reg), porque: y.texto('porque', 10) })),
        propriedades: x.itens('propriedades', 0, (y) => ({ numero: y.numero('numero') ?? 0, ...lerPropriedade(y, reg) })).filter((y) => antes?.propriedades[y.numero - 1])
      }
    })
    const pedidas = ks.filter((k) => aceitos.some((p) => p.alvo.includes(k.nome) || new RegExp(`\\b${k.id}\\b`).test(p.alvo)))
    const iguais = pedidas.filter((k) => !mudadas.some((m) => m.id === k.id)).map((k) => k.id)
    if (iguais.length) l.leve(tx`aceitou um ponto sobre ${iguais.join(', ')} e não mudou a categoria`)
    return mudadas
  }
})

function mudarCategorias(reg: Registro, ks: readonly Categoria[], mudadas: readonly CategoriaMudada[]): Categoria[] {
  return ks.map((k) => {
    const m = mudadas.find((x) => x.id === k.id)
    if (!m) return k
    const novo: Categoria = { ...k, ...m, propriedades: k.propriedades.map((p, i) => m.propriedades.find((x) => x.numero === i + 1) ?? p) }
    const negativos = novo.negativos.map((x) => x.excerto)
    const tema = reg.tema(k.id)!
    Object.assign(tema, { nome: novo.nome, conceito: novo.definicao, tensoes: [...new Set([...tema.tensoes, ...negativos])] })
    tema.ancoras = [...new Set(novo.propriedades.flatMap((x) => x.excertos))].filter((q) => !tema.tensoes.includes(q))
    return novo
  })
}

// ---------------------------------------------------------------- 8: report

interface Textos {
  titulo: string
  resumo: string
  central: string
  categorias: { categoria: string; texto: string }[]
  variacoes: string
  nao_explica: string
  enfraquece: string
  limites: string
  decisoes: { decisao: string; alternativa: string; mudaria: string }[]
}

async function escreverTextos(cx: Cx, q: Enquadramento, preocupacao: string, ks: readonly Categoria[], central: Central, props: readonly Afirmacao[], enredo: string, rivais: string, auditoria: string): Promise<Textos> {
  const { reg } = cx
  const temas = ks.map((k) => ({ id: k.id, nome: k.nome }))
  return cx.passos.pedir<Textos>({
    chave: 'TF.relatorio',
    quem: 'principal',
    funcao: 'relatorio',
    fase: 'TF7',
    porItem: { categorias: ['categoria'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Escreva a teoria: conceitos e suas relações, com os excertos como ilustração do argumento. O sujeito das frases são conceitos e ações. Não use palavras que afirmam mais do que o corpus permite, como sempre, cada, leva a, passa a. Comece pelo que preocupa quem fala e mostre como a categoria central trata disso de modos diferentes. Cada ressalva entra uma vez só, no lugar em que pesa. O programa já escreve as propriedades com os polos, as proposições, a saturação, o alcance e o método. ') + regraArquivo(cx) + regraLeitor() + regraCitar()
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Pergunta gerativa'), q.pergunta],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Preocupação principal de quem fala'), preocupacao],
      [tx('Quem é quem e de onde vem o material'), q.dados],
      [tx('Categoria central'), `${central.nome}: ${central.definicao}`],
      [tx('Enredo'), enredo],
      [tx('Categorias'), ks.map((k) => categoriaTexto(reg, k)).join('\n\n')],
      [tx('Proposições'), afirmacoesTexto(reg, props)],
      [tx('Explicações rivais'), rivais],
      [tx('O que a contestação mudou'), auditoria],
      emVolta(cx, [...props.flatMap((x) => [...x.favor, ...x.contra]), ...ks.flatMap((k) => k.propriedades.flatMap((p) => p.excertos))])
    ),
    campos: obj({
      titulo: s(tx('Título que diz a explicação.')),
      resumo: s(tx('A teoria em um parágrafo, como resposta à pergunta de pesquisa.')),
      central: s(tx('A preocupação de quem fala e a categoria central, em um ou dois parágrafos.')),
      categorias: arr(obj({ categoria: um(ks.map((k) => k.id)), texto: s(tx('A categoria como parte da explicação: suas propriedades, sua relação com as outras, com excertos.')) }), tx('Um item por categoria, na ordem da explicação.')),
      variacoes: s(tx('Em que condições cada caminho aparece.')),
      nao_explica: s(tx('Os casos que a teoria não explica bem.')),
      enfraquece: s(tx('O que mais enfraquece a teoria, incluindo a melhor rival.')),
      limites: s(tx('Até onde vale e o que seria preciso coletar.')),
      decisoes: arr(obj({ decisao: s(), alternativa: s(), mudaria: s(tx('O que mudaria no resultado.')) }), tx('De 2 a 5 decisões suas que cabem ao pesquisador confirmar.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const feitas: Textos['categorias'] = []
      for (const x of l.lista('categorias', 1)) {
        const categoria = x.tema('categoria', temas)
        if (!temas.some((t) => t.id === categoria)) x.grave(tx`categoria desconhecida: ${categoria}`)
        else if (!feitas.some((y) => y.categoria === categoria)) {
          const texto = x.texto('texto', 250)
          if (![...texto.matchAll(REFERENCIA)].length) x.grave(tx`o texto de ${categoria} não cita nenhum trecho`)
          feitas.push({ categoria, texto })
        }
      }
      for (const t of temas) if (!feitas.some((x) => x.categoria === t.id)) l.grave(tx`falta o texto de ${t.id}`)
      const out: Textos = {
        titulo: l.texto('titulo', 8),
        resumo: l.texto('resumo', 150),
        central: l.texto('central', 120),
        categorias: feitas,
        variacoes: l.texto('variacoes', 60),
        nao_explica: l.texto('nao_explica', 30),
        enfraquece: l.texto('enfraquece', 40),
        limites: l.texto('limites', 40),
        decisoes: l.itens('decisoes', 1, (x) => ({ decisao: x.texto('decisao', 8), alternativa: x.texto('alternativa', 5), mudaria: x.texto('mudaria', 5) }))
      }
      conferirTextos(l, reg, [
        ...(['titulo', 'resumo', 'central', 'variacoes', 'nao_explica', 'enfraquece', 'limites'] as const).map((k): [string, string] => [k, out[k]]),
        ...feitas.map((x): [string, string] => [x.categoria, x.texto])
      ])
      return out
    },
    atividade: guiado('report')
  })
}

/** What the report says in free words, to be read against the corpus. */
const camposDaTeoria = (t: Textos, ks: readonly Categoria[], central: Central, rivais: Integracao['rivais']): Campo[] => [
  ...(['titulo', 'resumo', 'enfraquece'] as const).map((k): Campo => [k, () => t[k], (v) => (t[k] = v)]),
  ['central-definicao', () => central.definicao, (v) => (central.definicao = v)],
  ['central', () => t.central, (v) => (t.central = v)],
  ...ks.flatMap((k): Campo[] => [
    [`${k.id}-definicao`, () => k.definicao, (v) => (k.definicao = v)],
    ...k.propriedades.map((p, i): Campo => [`${k.id}-propriedade-${i + 1}`, () => `${p.nome}: ${p.poloA} | ${p.poloB}`, (v) => {
      const m = /^(.+?): (.+) \| (.+)$/s.exec(v)
      if (m) Object.assign(p, { nome: m[1], poloA: m[2], poloB: m[3] })
    }])
  ]),
  ...t.categorias.map((x): Campo => [x.categoria, () => x.texto, (v) => (x.texto = v)]),
  ...(['variacoes', 'nao_explica', 'limites'] as const).map((k): Campo => [k, () => t[k], (v) => (t[k] = v)]),
  ...rivais.flatMap((x, i): Campo[] => (['explicacao', 'explica', 'deixa', 'dado'] as const).map((k): Campo => [`rival-${i + 1}-${k}`, () => x[k], (v) => (x[k] = v)])),
  ...t.decisoes.flatMap((x, i): Campo[] => (['decisao', 'alternativa', 'mudaria'] as const).map((k): Campo => [`decisao-${i + 1}-${k}`, () => x[k], (v) => (x[k] = v)]))
]

/** The independent reader reads the finished report against the corpus: the
 *  categories and the text are where an error of fact reaches the reader. */
async function conferirRedacao(cx: Cx, campos: readonly Campo[], ks: readonly Categoria[], props: readonly Afirmacao[]): Promise<Mudanca[]> {
  return cx.passos.pedir<Mudanca[]>({
    chave: 'TF.revisao',
    quem: 'avaliador',
    funcao: 'fechamento',
    fase: 'TF8',
    sistema: await sistema(cx, 'avaliador', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Leia o relatório frase por frase contra o corpus. Em cada uma, confira quem fala, em que documento e situação, a que pergunta responde, o que vem antes e depois, a ordem dos acontecimentos e toda conta de prazo ou quantidade. Confira se uma explicação rival explica mesmo o que diz explicar, e se o texto contradiz as proposições finais. Apague a ressalva repetida e a frase que fala do próprio trabalho de análise. Devolva só as frases que mudam, copiadas exatamente em antes. Mantenha as referências {{Q012}} como estão e, nas propriedades, a forma “nome: polo | polo”. Não mexa em uma frase que já está certa. Se nada precisar mudar, devolva a lista vazia.')
      ],
      [tx('Proposições finais'), afirmacoesTexto(cx.reg, props)],
      emVolta(cx, [...props.flatMap((x) => [...x.favor, ...x.contra]), ...ks.flatMap((k) => k.propriedades.flatMap((p) => p.excertos))]),
      [tx('Redação do relatório'), camposTexto(campos)]
    ),
    campos: obj({ mudancas: mudancasCampo(campos) }),
    ler: (v, p) => lerMudancas(cx, Leitor.de(v, p), campos),
    atividade: guiado('proofread')
  })
}

interface Tudo {
  tf: TfPedido
  q: Enquadramento
  ondas: Onda[]
  feitos: Feito[]
  focais: Focais
  volta: number
  eixos: string
  ks: Categoria[]
  foraFocais: { focal: string; razao: string }[]
  integracao: Integracao
  central: Central
  props: Afirmacao[]
  saturacao: Saturacao[]
  cega: Cega | null
  pontos: Ponto[]
  resposta: Resposta
  conferencia: Conferencia
  /** The categories before the contestation. */
  ksAntes: Categoria[]
  mudadas: string[]
  redacao: Mudanca[]
  rivais: Integracao['rivais']
  textos: Textos
}

/** A closed corpus never goes beyond a tentative theory; without a proposition
 *  that holds, there are categories and no theory yet. */
const alcance = (props: readonly Afirmacao[]): 'N1' | 'N2' => (props.some((x) => x.forca === 'sustentada') ? 'N2' : 'N1')

function relatorio(cx: Cx, t: Tudo, identificadores: number): string {
  const nomes = new Map([...cx.reg.temas.map((x): [string, string] => [x.id, x.nome]), ...[...t.integracao.proposicoes, ...t.conferencia.antes, ...t.props].map((x): [string, string] => [x.id, x.nome])])
  const c = paraLeitor(cx, nomes, new Map(), t.props)
  const cat = (id: string): Categoria => t.ks.find((k) => k.id === id)!
  return [
    `# ${semFim(c(t.textos.titulo))}`,
    '',
    tx('## A teoria em um parágrafo'),
    '',
    c(t.textos.resumo),
    '',
    alcance(t.props) === 'N2'
      ? tx('**Alcance:** N2, teoria substantiva tentativa. É o máximo que um corpus fechado permite: nenhum dado novo foi coletado para testar a explicação.')
      : tx('**Alcance:** N1, análise com procedimentos de teoria fundamentada. Nenhuma proposição ficou sustentada depois da contestação: a explicação rival ainda dá conta dos mesmos trechos ou falta apoio em mais de um documento. Há categorias e hipóteses, ainda não uma teoria.'),
    '',
    tx('## O que enfraquece a explicação'),
    '',
    c(t.textos.enfraquece),
    '',
    tx`## Categoria central: ${semFim(t.central.nome)}`,
    '',
    c(t.central.definicao),
    '',
    c(t.textos.central),
    '',
    tx('## As categorias'),
    '',
    ...t.textos.categorias.flatMap((x) => [`### ${semFim(cat(x.categoria).nome)}`, '', c(cat(x.categoria).definicao), '', tabela(
        [tx('Propriedade'), tx('De um polo'), tx('A outro'), tx('Quanto se desenvolveu')],
        cat(x.categoria).propriedades.map((p) => [p.nome, ...([[p.poloA, p.noA], [p.poloB, p.noB]] as const).map(([polo, qs]) => c(qs[0] ? `${semFim(polo)}: {{${qs[0]}}}` : polo)), situacao(cx.reg, p)])
      ), '', c(x.texto), '']),
    tx('## Como se relacionam'),
    '',
    ...t.props.flatMap((x) => [
      `### ${semFim(x.nome)}`,
      '',
      c(x.texto),
      '',
      ...(x.liga?.length ? [tx`- **Relaciona:** ${x.liga.map((id) => cat(id).nome).join('; ')}`] : []),
      tx`- **Força:** ${tv(x.forca)}`,
      tx`- **Por que os trechos levam a isso:** ${umaLinha(c(x.nexo))}`,
      ...provas(cx, tx('A favor'), x.favor, tx('nenhum trecho')),
      ...provasContra(cx, x, c),
      tx`- **Explicação rival:** ${umaLinha(c(x.rival))}`,
      tx`- **Quando deixa de valer:** ${umaLinha(c(x.limite))}`,
      tx`- **O que decidiria:** ${umaLinha(c(x.resolveria))}`,
      ''
    ]),
    tx('## Variações e condições'),
    '',
    c(t.textos.variacoes),
    '',
    tx('## O que a teoria não explica bem'),
    '',
    c(t.textos.nao_explica),
    '',
    tx('## Explicações rivais do conjunto'),
    '',
    tabela([tx('Explicação'), tx('O que explica'), tx('O que deixa de fora'), tx('Que dado decidiria')], t.rivais.map((x) => [c(x.explicacao), c(x.explica), c(x.deixa), c(x.dado)])),
    '',
    tx('## Saturação, propriedade por propriedade'),
    '',
    tabela(
      [tx('Categoria'), tx('Propriedade'), tx('Julgamento'), tx('O que coletar')],
      t.saturacao.map((x) => [cat(x.categoria).nome, cat(x.categoria).propriedades[x.numero - 1]!.nome, x.veredito, c(x.coletar)])
    ),
    '',
    tx`“Saturada no corpus” vale só para estes documentos: material novo pode reabrir. A razão de cada julgamento está em \`${CADERNO_TF}\`.`,
    '',
    tx('## O que a contestação mudou'),
    '',
    tx`Um leitor em conversa separada tentou derrubar a teoria e apontou ${t.pontos.length} problema(s). Afirmações reescritas ou acrescentadas: ${t.resposta.mudadas.length}. Retiradas: ${t.resposta.retiradas.length}. Os pontos, as respostas e a versão anterior estão em \`${CADERNO_TF}\`.`,
    '',
    tx('## Como foi feita'),
    '',
    tx`- **Pergunta de pesquisa (fornecida):** ${cx.pedido.question.replace(/\s*\n\s*/g, ' ').trim()}`,
    tx`- **Pergunta gerativa:** ${t.q.pergunta}`,
    tx`- **Vertente:** ${nomeVertente(t.tf.vertente)}`,
    tx`- **Corpus lido por inteiro:** ${cx.docs.length} documento(s), em ${t.ondas.length} onda(s): ${cx.docs.map((d) => d.arquivo).join(', ')}` + (cx.pedido.source === 'codes' ? tx('. De cada um, só os trechos dos códigos escolhidos') : ''),
    quemFez(cx),
    tx('- **Percurso:** codificação inicial por ondas, codificação focalizada, retorno ao corpus, categorias, integração, saturação, contestação e conferência final'),
    conferenciaResumo(t.conferencia),
    tx`- **Categorias mudadas pela contestação:** ${t.mudadas.length}. **Frases corrigidas na conferência do relatório com o corpus:** ${t.redacao.length}. O antes e o depois estão em \`${CADERNO_TF}\``,
    '',
    tx('## Decisões que esperam o pesquisador'),
    '',
    tx('A análise seguiu sem pausas. Estas escolhas foram da IA e são provisórias:'),
    '',
    tabela([tx('Decisão'), tx('Alternativa'), tx('O que mudaria')], t.textos.decisoes.map((x) => [c(x.decisao), c(x.alternativa), c(x.mudaria)])),
    '',
    tx('## Limites'),
    '',
    c(t.textos.limites),
    '',
    ...faltantesTexto(t.conferencia).map(c),
    tx('- Não houve validação por participantes, segunda codificação por pessoas, coleta guiada pela análise nem comparação com a literatura.'),
    ...(t.ondas.some((o) => o.escolhida) ? [] : [tx('- Não houve amostragem teórica: a primeira onda saiu da abertura dos documentos e a seguinte leu tudo o que restava.')]),
    ...limitesComuns(cx, identificadores),
    ''
  ].join('\n')
}

function caderno(cx: Cx, t: Tudo, repetir: string): string {
  const { reg } = cx
  const focais = reg.temasDe('candidato')
  return [
    tx('# Caderno de análise'),
    '',
    tx('O caminho da teoria até os trechos. Os identificadores são: Q para trecho, C para código inicial, TC para código focal, TF para categoria e P para proposição.'),
    '',
    tx('## 0. Enquadramento'),
    '',
    tx`- **Pergunta gerativa:** ${t.q.pergunta}`,
    tx`- **Processo:** ${t.q.processo}`,
    tx`- **Posicionalidade:** ${t.q.posicionalidade}`,
    tx`- **Conceitos sob vigilância:** ${t.q.vigilancia.join('; ')}`,
    tx`- **Contexto dos dados:** ${t.q.dados}`,
    '',
    tx('## 1. Ondas de leitura'),
    '',
    ...t.ondas.flatMap((o, i) => [
      tx`### Onda ${i + 1}`,
      '',
      tx`- **Lidos:** ${[...new Set(o.blocos.map((b) => (cx.docs.length < 2 ? b.bloco : b.arquivo)))].join(', ')}`,
      tx`- **Por que estes:** ${o.razao}`,
      tx`- **Previsto antes de ler:** ${o.espera}`,
      tx`- **O que contrariaria:** ${o.contrariaria}`,
      tx`- **Códigos novos:** ${o.novos}. **Usos de códigos já existentes:** ${o.repetidos}`,
      tx`- **Memo de comparação:** ${o.fecho!.comparacao}`,
      tx`- **Surpresa:** ${o.fecho!.surpresa}`,
      tx`- **Códigos que ganham força:** ${o.fecho!.fortes}`,
      tx`- **Lacunas:** ${o.fecho!.lacunas}`,
      ''
    ]),
    ...(t.q.pessoas.length ? [tx('### Quem é quem entre os documentos'), '', ...t.q.pessoas.map((x) => `- ${x}`), ''] : []),
    tx('### Memos dos blocos'),
    '',
    ...t.feitos.map((f) => `- **${f.bloco.bloco}** (${f.bloco.arquivo}): ${f.memo}`),
    '',
    tx('### Falas sem código'),
    '',
    tabela([tx('Fonte'), tx('Linhas'), tx('Motivo')], t.feitos.flatMap((f) => f.semCodigo.map((x) => [f.bloco.arquivo, x.linhas, x.motivo]))),
    '',
    tx('## 2. Códigos iniciais'),
    '',
    codigosTabela(reg),
    '',
    tx('## 3. Códigos focais'),
    '',
    tx`**Preocupação principal:** ${t.focais.preocupacao}`,
    '',
    tabela(['ID', tx('Código focal'), tx('Definição'), tx('Fronteira'), tx('Códigos')], focais.map((x) => [x.id, x.nome, x.conceito, x.fronteira, x.codigos.join(', ')])),
    '',
    tx`O retorno ao corpus com os códigos focais em mãos acrescentou ${t.volta} trecho(s).`,
    '',
    ...(t.focais.fora.length ? [tx`**Fora dos focais:** ${t.focais.fora.map((x) => `${x.codigo}: ${semFim(x.razao)}`).join('; ')}.`, ''] : []),
    ...(t.foraFocais.length ? [tx`**Focais que não entraram em categoria:** ${t.foraFocais.map((x) => `${x.focal}: ${semFim(x.razao)}`).join('; ')}.`, ''] : []),
    ...(t.eixos ? [tx('## Codificação axial'), '', t.eixos, ''] : []),
    tx('## 4. Categorias'),
    '',
    ...t.ks.flatMap((k) => [categoriaTexto(reg, k, false).replace(/^## /, '### '), '']),
    ...t.ksAntes.filter((k) => t.mudadas.includes(k.id)).flatMap((k) => [tx('Antes da contestação:'), '', categoriaTexto(reg, k, false).replace(/^## /, '#### '), '']),
    tx('## 5. Integração'),
    '',
    tabela([tx('Candidata a central'), tx('O que explica'), tx('Como trata a preocupação'), tx('O que deixa de fora')], t.integracao.candidatas.map((x) => [x.nome, x.explica, x.resolve, x.deixa])),
    '',
    tx`**Escolhida antes da contestação:** ${t.integracao.central.nome}. ${t.integracao.razao}`,
    '',
    tabela([tx('Forma de relação testada'), tx('Onde se ajusta'), tx('Onde quebra')], t.integracao.formas.map((x) => [x.forma, x.ajusta, x.quebra])),
    '',
    tx`**Enredo:** ${t.integracao.enredo}`,
    '',
    tx('### Saturação: a razão de cada julgamento'),
    '',
    tabela([tx('Categoria'), tx('Propriedade'), tx('Julgamento'), tx('Razão')], t.saturacao.map((x) => [x.categoria, x.numero, x.veredito, x.razao])),
    '',
    tx('## 6. Leitura cega e contestação'),
    '',
    t.cega
      ? tx`Outro analista leu ${t.cega.blocos.map((b) => b.bloco).join(', ')} sem conhecer a análise e marcou ${t.cega.marcou} trecho(s). Só ele marcou: ${t.cega.so.join(', ') || '—'}. Estes foram conferidos na resposta à contestação.`
      : tx('Na profundidade essencial não há leitura cega.'),
    '',
    contestacaoTexto(reg, t.pontos, t.resposta, t.integracao.proposicoes),
    conferenciaTexto(cx, t.conferencia),
    tx('## 7. Proposições finais'),
    '',
    afirmacoesTexto(reg, t.props, false).replace(/^## /gm, '### '),
    '',
    tx('## 8. Conferência do relatório com o corpus'),
    '',
    tabela([tx('Antes'), tx('Depois'), tx('Motivo')], t.redacao.map((x) => [x.antes, x.depois, x.motivo])),
    '',
    tx('## 9. Trechos'),
    '',
    excertosTexto(reg),
    '',
    repetir
  ].join('\n')
}

// ---------------------------------------------------------------- sequence

export async function sequenciaTeoria(cx: Cx, tf: TfPedido): Promise<void> {
  const { reg } = cx
  for (const d of cx.docs) reg.novaFonte(d.arquivo, 'outro')

  cx.etapa = 'tfFrame'
  const inicio = await enquadrar(cx, tf)

  cx.etapa = 'tfWaves'
  const lidas = await ondas(cx, tf, inicio)
  const fim = lidas.ondas.at(-1)!.fecho!
  // Before the waves only the opening of each document had been seen.
  const q: Enquadramento = { ...inicio, dados: [fim.dados, ...fim.pessoas.map((x) => `- ${x}`)].join('\n'), pessoas: fim.pessoas }
  if (!reg.ativos.length) throw new RunStop('error', 'nothing-relevant-in-corpus')
  const memosInteiros = lidas.ondas.map((o, i) => tx`Onda ${i + 1}: ${o.fecho!.comparacao} Surpresa: ${o.fecho!.surpresa} Lacunas: ${o.fecho!.lacunas}`).join('\n\n')
  const memos = memosInteiros.slice(0, Math.floor(cx.passos.cabem('principal') / 5))

  cx.etapa = 'tfFocus'
  const focais = await focalizar(cx, tf, q, memos)
  const volta = await voltarAoCorpus(cx, {
    chave: 'TF.volta',
    pedido: tx('Retorno ao corpus: releia os documentos com os códigos focais em mãos. Procure os trechos que contradizem ou limitam um focal e os incidentes que importam para a pergunta e nenhum código alcança. A fala de quem pergunta não serve. Traga só o que muda ou limita a explicação; se não houver nada, devolva a lista vazia e diga o que procurou.'),
    titulo: tx('Códigos focais'),
    leitura: tx('O que os focais deixam ver neste material e o que você procurou.'),
    item: tx('Se contradiz: o ID do focal (TC…) que o trecho contradiz ou limita. Vazio no outro caso.')
  })
  await gravarRegistro(cx, reg)

  cx.etapa = 'tfCategories'
  const focaisTexto = mapaTexto(reg, reg.temasDe('candidato'))
  const eixos = tf.vertente === 'straussiana' ? await axial(cx, focaisTexto) : ''
  const { categorias: ksAntes, fora: foraFocais } = await categorizar(cx, q, focais.preocupacao, focaisTexto, eixos, memos)

  cx.etapa = 'tfIntegration'
  const categorias = ksAntes.map((k) => categoriaTexto(reg, k)).join('\n\n')
  const integracao = await integrar(cx, q, focais.preocupacao, ksAntes.map((k) => ({ id: k.id, nome: k.nome })), categorias, memos)
  const saturacao = await saturar(cx, ksAntes, categorias, lidas.ondas.map((o, i) => tx`Onda ${i + 1}: ${o.novos} código(s) novo(s), ${o.repetidos} uso(s) de código já existente`).join('\n'), ondaDosTrechos(reg, ksAntes, lidas.ondas))

  cx.etapa = 'tfAudit'
  const cega = tf.depth === 'aprofundada' ? await lerAsCegas(cx, integracao.proposicoes) : null
  const rivais = integracao.rivais.map((x) => tx`- ${x.explicacao} Explica: ${x.explica} Deixa de fora: ${x.deixa} O que decidiria: ${x.dado}`).join('\n')
  const semExcertos = ksAntes.map((k) => categoriaTexto(reg, k, false)).join('\n\n')
  const contexto = emVolta(cx, integracao.proposicoes.flatMap((x) => [...x.favor, ...x.contra]))
  const pontos = await contestar(cx, 'TF.contestacao', 'TF8', [
    [tx('Preocupação principal de quem fala'), focais.preocupacao],
    [tx('Categoria central'), `${integracao.central.nome}: ${integracao.central.definicao}`],
    [tx('Categorias'), categorias],
    [tx('Proposições'), afirmacoesTexto(reg, integracao.proposicoes)],
    [tx('Explicações rivais'), rivais],
    contexto
  ])
  const resposta = await responder(cx, {
    chave: 'TF.resposta',
    fase: 'TF8',
    prefixo: 'P',
    fontes: FONTES,
    afirmacoes: integracao.proposicoes,
    pontos,
    central: integracao.central,
    extra: categoriasNaResposta(reg, ksAntes),
    material: [
      [tx('Preocupação principal de quem fala'), focais.preocupacao],
      [tx('Quem é quem e de onde vem o material'), q.dados],
      [tx('Categorias'), semExcertos],
      [tx('Trechos que só a leitura cega marcou; use os que tocam as proposições'), (cega?.so ?? []).map((x) => excertoTexto(reg, x)).join('\n')],
      contexto
    ]
  })
  const ks = mudarCategorias(reg, ksAntes, resposta.extra ?? [])
  const conferencia = await conferir(cx, {
    semPerguntas: true, chave: 'TF.conferencia', fase: 'TF8', fontes: FONTES, afirmacoes: depoisDe(integracao.proposicoes, resposta) })
  const props = conferencia.finais
  const central = { ...(resposta.central ?? integracao.central) }
  await gravarRegistro(cx, reg)

  cx.etapa = 'write'
  const mudou = [...resposta.respostas.map((x) => `${x.ponto}. ${tv(x.decisao)}: ${x.razao}`), ...faltantesTexto(conferencia)].join('\n')
  const textos = await escreverTextos(cx, q, focais.preocupacao, ks, central, props, integracao.enredo, rivais, mudou)
  // The check changes copies: what the notebook shows as said before stays as it was.
  const [ksFinais, rivaisFinais] = [ks.map((k) => ({ ...k, propriedades: k.propriedades.map((p) => ({ ...p })) })), integracao.rivais.map((x) => ({ ...x }))]
  const campos = camposDaTeoria(textos, ksFinais, central, rivaisFinais)
  const redacao = aplicarMudancas(campos, await conferirRedacao(cx, campos, ks, props))
  ks.forEach((k, i) => {
    if (JSON.stringify(k) !== JSON.stringify(ksFinais[i])) Object.assign(reg.tema(k.id)!, { conceito: ksFinais[i]!.definicao })
    else ksFinais[i] = k
  })
  await gravarRegistro(cx, reg)
  const tudo: Tudo = { tf, q, ...lidas, focais, volta, eixos, ks: ksFinais, ksAntes, mudadas: (resposta.extra ?? []).map((k) => k.id), redacao, rivais: rivaisFinais, foraFocais, integracao, central, props, saturacao, cega, pontos, resposta, conferencia, textos }
  const repetir = await paraRepetir(cx, [
    tx`- **Vertente:** ${nomeVertente(tf.vertente)}`,
    tx`- **Profundidade:** ${tf.depth === 'aprofundada' ? tx('aprofundada') : tx('essencial')}`,
    tx`- **Conceitos sob vigilância fornecidos:** ${tf.vigilancia || '—'}`
  ])
  await fechar(cx, async (identificadores) => {
    await escrever(cx, CADERNO_TF, caderno(cx, tudo, repetir))
    await escrever(cx, RELATORIO_TF, relatorio(cx, tudo, identificadores))
  })
}
