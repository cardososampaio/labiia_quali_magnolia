/**
 * The critical discourse analysis (`kind: 'ad'`), in Fairclough's
 * dialectical-relational line: how choices of language, genre and style are
 * tied to practices, identities and power. It follows its own method
 * (`resources/ai/analise-discurso`).
 *
 * What the program makes sure of, whatever the model says:
 * - the whole archive is mapped before any episode is chosen, and what was
 *   left out stays written with its reason;
 * - while there is room, every document has an episode read, so the text that
 *   sets a rule is not known only by what others say of it;
 * - with the theses written, the whole archive is read again for what goes
 *   against them, and what it finds stays with the thesis it contradicts;
 * - each card stands on one literal focus of its episode, taken from the
 *   corpus by the program;
 * - a thesis with fewer than two extracts is never “sustained”, and one that
 *   speaks of ideology, hegemony or naturalisation says what would settle it;
 * - a separate conversation contests the theses before the report, and the
 *   analysis's own wording is reviewed after it.
 */
import { tv, tx } from '../idioma'
import { RunStop } from '../anonymize'
import type { CorpusBlock } from '../blocks'
import { excertoCampos, lerExcertoNovo } from '../atr-conduzida/codificacao'
import { doc, escrever, partes, sistema, tabela, temContexto, type Cx } from '../atr-conduzida/contexto'
import { arr, idExcerto, Leitor, n, obj, s, um } from '../atr-conduzida/leitor'
import { juntos } from '../atr-conduzida/pedido'
import { proposto } from '../atr-conduzida/rapida'
import { lotes, numeradas, type Registro } from '../atr-conduzida/registro'
import { gravarRegistro } from '../atr-conduzida/registro-arquivos'
import { problemasDeCitacao, REFERENCIA, regraCitar } from '../atr-conduzida/relato'
import { novoTema } from '../atr-conduzida/temas'
import { blocoTexto, excertoTexto } from '../atr-conduzida/textos'
import {
  regraArquivo, aberturaDosDocs, afirmacaoCampos, afirmacoesTexto, conferirTextos, contestacaoTexto, contestar, depoisDe, docDe, docsInteiros, excertosTexto, fechar, guiado, lerAfirmacao, limitesComuns, paraLeitor, paraRepetir, provas, quemFez, regraLeitor, responder, semFim, umaLinha,
  type Afirmacao, type Ponto, type Resposta
} from './comum'
import { aplicarMudancas, camposTexto, conferenciaResumo, conferenciaTexto, conferir, emVolta, faltantesTexto, lerMudancas, mudancasCampo, provasContra, trechoNoRelatorio, type Campo, type Conferencia, type Mudanca } from './conferencia'
import type { AdPedido } from './pedidos'

export const RELATORIO_AD = 'saida/analise-do-discurso.md'
export const CADERNO_AD = 'saida/caderno-de-analise.md'
/** Characters of corpus one part of the map carries. */
export const MAPA_MAX = 60_000
/** Episodes and cards per episode of each reading. */
export const LEITURAS = { panoramica: { episodios: 8, fichas: 3 }, intensiva: { episodios: 14, fichas: 6 } } as const
/** Characters of one episode: a complete exchange, not a whole interview. */
const EPISODIO_MAX = 9_000
/** Lines shown around an episode, for context only. */
const VOLTA = 10
/** A thesis may speak of a single document, so one source is enough. */
const FONTES = 1
const PESADAS = /ideolog|hegem|naturaliz|naturalis/i

// ---------------------------------------------------------------- preparation

const camposPreparo = (): [string, string, string, number][] => [
  ['questao', tx('Questão reconstruída'), tx('Como algo se torna justificável, obrigatório ou contestável nesta prática, sob quais condições e com que alternativas. Sem decidir que há dano.'), 20],
  ['criterio', tx('Critério normativo'), tx('Segundo que valor algo seria um problema, para quem, e com que evidência se poderia discordar. Use o do pesquisador, se houver.'), 20],
  ['pressupostos', tx('Pressupostos da pergunta'), tx('O que a pergunta já dá por certo: um responsável, uma falta, um grupo homogêneo.'), 15],
  ['vieses', tx('Vieses de partida'), tx('O que você, um modelo de linguagem, tende a ver ou a perder neste assunto.'), 15],
  ['materialidade', tx('Materialidade'), tx('Que material é este, como parece ter sido produzido e o que a transcrição não conserva.'), 20],
  ['permite', tx('O que o material permite inferir'), tx('E o que não permite: por exemplo, um relato de uma reunião não dá acesso à reunião.'), 20]
]
type Preparo = Record<string, string>

async function preparar(cx: Cx, ad: AdPedido): Promise<Preparo> {
  const inteiros = docsInteiros(cx)
  return cx.passos.pedir<Preparo>({
    chave: 'AD.preparo',
    quem: 'principal',
    funcao: 'constituicao',
    fase: 'AD1',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        inteiros
          ? tx('Prepare a investigação. Os documentos estão aqui por inteiro, para você conhecer o material: ainda não analise.')
          : tx('Prepare a investigação. Você só vê a abertura de cada documento: ainda não analise. As próximas etapas leem o arquivo inteiro, então não trate como falta do material o que você ainda não viu.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Critério normativo do pesquisador'), ad.criterio ?? ''],
      inteiros ? [tx('Documentos'), inteiros] : [tx('Abertura dos documentos'), aberturaDosDocs(cx)]
    ),
    campos: obj(Object.fromEntries(camposPreparo().map(([k, , d]) => [k, s(d)]))),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      return Object.fromEntries(camposPreparo().map(([k, , , min]) => [k, l.texto(k, min)]))
    },
    atividade: guiado('frame')
  })
}
const preparoTexto = (x: Preparo): string => camposPreparo().map(([k, titulo]) => `- **${titulo}:** ${x[k]}`).join('\n')

// ---------------------------------------------------------------- map

interface Candidato {
  id: string
  arquivo: string
  de: number
  ate: number
  oque: string
  porque: string
}
interface DocMapa {
  arquivo: string
  genero: string
  producao: string
  vozes: string
  cenas: string
}
interface Mapa {
  documentos: DocMapa[]
  episodios: Omit<Candidato, 'id'>[]
  semEpisodio: { arquivo: string; razao: string }[]
  cegos: string
}

/** The end of an episode that would be too long, at the last line that fits. */
function ateOnde(cx: Cx, arquivo: string, de: number, ate: number): number {
  const linhas = doc(cx, arquivo).linhas
  let soma = 0
  for (let i = de; i <= ate; i++) {
    soma += (linhas[i - 1] ?? '').length + 1
    if (soma > EPISODIO_MAX && i > de) return i - 1
  }
  return ate
}

async function mapear(cx: Cx, preparo: string): Promise<{ documentos: DocMapa[]; candidatos: Candidato[]; semEpisodio: Mapa['semEpisodio']; cegos: string[] }> {
  const grupos = lotes(cx.blocos, Math.min(MAPA_MAX, Math.floor(cx.passos.cabem('principal') * 0.4)))
  const instrucoes = await sistema(cx, 'principal', [])
  const conta = { feitos: 0 }
  const lidos = await juntos(
    grupos.map((grupo: CorpusBlock[], i) => async () => {
      const arquivos = [...new Set(grupo.map((b) => b.arquivo))]
      const r = await cx.passos.pedir<Mapa>({
        chave: `AD.mapa.${i + 1}`,
        quem: 'principal',
        funcao: 'leitura',
        fase: 'AD2',
        porItem: { documentos: ['arquivo'] },
        sistema: instrucoes,
        texto: partes(
          [
            tx('O que fazer'),
            tx('Mapeie esta parte do arquivo, do começo ao fim: que gêneros aparecem, quem fala, em que condições, onde a cena ou o gênero muda. Depois aponte episódios candidatos: trocas completas, da primeira pergunta pertinente até a réplica, e não recortes de duas ou três falas de uma cena que continua. Procure variação e contraste, inclusive passagens que tratam da questão sem usar as palavras dela e passagens que não combinam com o resto. Todo documento conta: em um texto sem diálogo, como um comunicado, uma lei ou uma notícia, um episódio é a passagem inteira que declara, justifica ou ordena algo.')
          ],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Preparação'), preparo],
          [tx('Corpus'), grupo.map((b) => blocoTexto(cx, b)).join('\n\n')]
        ),
        campos: obj({
          documentos: arr(obj({ arquivo: s(), genero: s(tx('O gênero e as mudanças dele.')), producao: s(tx('Quem produz, para quem e quem controla a pauta.')), vozes: s(tx('Quem fala e que vozes são trazidas por outros.')), cenas: s(tx('As cenas, com as linhas.')) }), tx('Um item por documento.')),
          episodios: arr(obj({ arquivo: s(), linha_inicio: n(), linha_fim: n(), o_que: s(tx('O que se disputa ali.')), porque: s(tx('Que variação ou contraste traz.')) })),
          sem_episodio: arr(obj({ arquivo: s(), razao: s(tx('Por que nada nele toca a pergunta.')) }), tx('Os documentos desta parte que não têm episódio; vazio se todos têm.')),
          pontos_cegos: s(tx('O que este material não deixa ver.'))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          const documentos = l.itens('documentos', 1, (x): DocMapa => {
            const arquivo = docDe(cx, x.texto('arquivo'))
            if (!arquivo || !arquivos.includes(arquivo)) x.grave(tx('documento desconhecido'))
            return { arquivo: arquivo ?? '', genero: x.texto('genero', 5), producao: x.texto('producao', 5), vozes: x.texto('vozes', 2), cenas: x.texto('cenas', 5) }
          })
          const faltam = arquivos.filter((a) => !documentos.some((d) => d.arquivo === a))
          if (faltam.length) l.leve(tx`documentos fora do mapa: ${faltam.join(', ')}`)
          const episodios = l.itens('episodios', 0, (x) => {
            const arquivo = docDe(cx, x.texto('arquivo'))
            const [de, ate] = [x.numero('linha_inicio') ?? 0, x.numero('linha_fim') ?? 0]
            // Only what this part showed: a long document may be in two parts.
            const cabe = arquivo && de >= 1 && ate >= de && grupo.some((b) => b.arquivo === arquivo && de >= b.linha_inicio && de <= b.linha_fim) && ate <= doc(cx, arquivo).linhas.length
            if (!cabe) x.grave(tx`linhas ${de}–${ate} fora do que foi lido`)
            return { arquivo: arquivo ?? '', de, ate: cabe ? ateOnde(cx, arquivo, de, ate) : ate, oque: x.texto('o_que', 8), porque: x.texto('porque', 8) }
          })
          const ditos = l.itens('sem_episodio', 0, (x) => ({ arquivo: docDe(cx, x.texto('arquivo')) ?? '', razao: x.texto('razao', 8) }))
          const vazios = arquivos.filter((a) => !episodios.some((e) => e.arquivo === a))
          const mudos = vazios.filter((a) => !ditos.some((d) => d.arquivo === a))
          if (mudos.length) l.leve(tx`sem episódio e sem razão: ${mudos.join(', ')}`)
          const semEpisodio = vazios.map((arquivo) => ({ arquivo, razao: ditos.find((d) => d.arquivo === arquivo)?.razao ?? tx('a IA não deu razão') }))
          return { documentos, episodios, semEpisodio, cegos: l.texto('pontos_cegos', 10) }
        },
        atividade: guiado('map', conta.feitos, grupos.length)
      })
      conta.feitos++
      cx.hooks.progress({ calls: cx.passos.ctx.estado.calls, readDocs: arquivos })
      return r
    })
  )
  const vistos = new Set<string>()
  const candidatos = lidos
    .flatMap((x) => x.episodios)
    .filter((e) => {
      const k = `${e.arquivo}:${e.de}-${e.ate}`
      return !vistos.has(k) && !!vistos.add(k)
    })
    .map((e, i): Candidato => ({ id: `EP${String(i + 1).padStart(2, '0')}`, ...e }))
  return { documentos: lidos.flatMap((x) => x.documentos), candidatos, semEpisodio: lidos.flatMap((x) => x.semEpisodio), cegos: lidos.map((x) => x.cegos) }
}

/** Where an episode is, as the reader of the report finds it. */
const lugarDe = (e: Candidato): string => (e.de === e.ate ? tx`${e.arquivo}, linha ${e.de}` : tx`${e.arquivo}, linhas ${e.de}–${e.ate}`)
const candidatoTexto = (e: Candidato): string => tx`${e.id} (${e.arquivo}, linhas ${e.de}–${e.ate}): ${e.oque} ${e.porque}`

interface Selecao {
  escolhidos: { episodio: string; razao: string }[]
  excluidos: { episodio: string; razao: string }[]
  recorte: string
}

async function selecionar(cx: Cx, ad: AdPedido, preparo: string, documentos: readonly DocMapa[], candidatos: readonly Candidato[]): Promise<Selecao> {
  const max = Math.min(LEITURAS[ad.leitura].episodios, candidatos.length)
  const ids = candidatos.map((c) => c.id)
  const arquivos = [...new Set(candidatos.map((c) => c.arquivo))]
  const deArquivo = (id: string): string => candidatos.find((c) => c.id === id)?.arquivo ?? ''
  const semLeitura = (xs: Selecao['escolhidos']): string[] => (arquivos.length <= max ? arquivos.filter((a) => !xs.some((x) => deArquivo(x.episodio) === a)) : [])
  const escolha = await cx.passos.pedir<Selecao>({
    chave: 'AD.selecao',
    quem: 'principal',
    funcao: 'selecao',
    fase: 'AD2',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx`Escolha até ${max} episódio(s) para a leitura em profundidade, por variação e contraste, e não por concordarem com uma ideia. ` +
          (ad.leitura === 'panoramica' ? tx('A leitura é panorâmica: cubra documentos, gêneros e posições diferentes.') : tx('A leitura é intensiva: prefira episódios densos e sequências que se respondem, mesmo que do mesmo documento.')) +
          (arquivos.length <= max ? tx(' Escolha ao menos um episódio de cada documento.') : tx(' Não cabe um episódio de cada documento: cubra todos os gêneros e inclua os textos que fixam a regra ou a decisão de que os outros falam.')) +
          tx(' Inclua ao menos um que pareça contrariar os outros, se houver. Diga por que os demais ficaram fora.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Preparação'), preparo],
      [tx('Mapa do arquivo'), documentos.map((d) => `- ${d.arquivo}: ${d.genero} ${d.vozes}`).join('\n')],
      [tx('Episódios candidatos'), candidatos.map(candidatoTexto).join('\n')]
    ),
    campos: obj({
      escolhidos: arr(obj({ episodio: um(ids), razao: s() })),
      excluidos: arr(obj({ episodio: um(ids), razao: s() })),
      recorte: s(tx('O que o conjunto escolhido permite comparar e o que deixa sem ver.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const ler = (k: string, min: number) =>
        l.itens(k, min, (x) => {
          const episodio = x.id('episodio')
          if (!ids.includes(episodio)) x.grave(tx`episódio desconhecido: ${episodio}`)
          return { episodio, razao: x.texto('razao', 8) }
        })
      const unicos = ler('escolhidos', 1).filter((x, i, a) => a.findIndex((y) => y.episodio === x.episodio) === i)
      if (unicos.length > max) l.leve(tx`escolha no máximo ${max} episódios`)
      const escolhidos = unicos.slice(0, max)
      const faltam = semLeitura(escolhidos)
      if (faltam.length) l.leve(tx`documentos sem episódio escolhido: ${faltam.join(', ')}`)
      const ditos = ler('excluidos', 0).filter((x) => !escolhidos.some((y) => y.episodio === x.episodio))
      const mudos = ids.filter((id) => !escolhidos.some((x) => x.episodio === id) && !ditos.some((x) => x.episodio === id))
      return { escolhidos, excluidos: [...ditos, ...mudos.map((episodio) => ({ episodio, razao: tx('a IA não deu razão') }))], recorte: l.texto('recorte', 20) }
    },
    atividade: guiado('select')
  })
  // A document the choice still left out gets its first episode, in the place
  // of one from the document with the most.
  for (const arquivo of semLeitura(escolha.escolhidos)) {
    if (escolha.escolhidos.length >= max) {
      const quantos = (x: { episodio: string }): number => escolha.escolhidos.filter((y) => deArquivo(y.episodio) === deArquivo(x.episodio)).length
      const maior = Math.max(...escolha.escolhidos.map(quantos))
      const sai = escolha.escolhidos.filter((x) => quantos(x) === maior).at(-1)!
      escolha.escolhidos = escolha.escolhidos.filter((x) => x !== sai)
      escolha.excluidos.push({ episodio: sai.episodio, razao: tx('deu lugar a um documento sem nenhum episódio') })
    }
    const episodio = candidatos.find((c) => c.arquivo === arquivo)!.id
    escolha.excluidos = escolha.excluidos.filter((x) => x.episodio !== episodio)
    escolha.escolhidos.push({ episodio, razao: tx('incluído pelo programa, para nenhum documento ficar sem leitura') })
  }
  return escolha
}

// ---------------------------------------------------------------- episodes

const camposFicha = (): [string, string, string][] => [
  ['marca', tx('Marca'), tx('A escolha de linguagem que importa: palavra, voz verbal, modalidade, pronome, metáfora, pressuposto, negação.')],
  ['acao', tx('Ação e gênero'), tx('O que se faz ao dizer isso: perguntar, conceder, legitimar, recusar, desviar.')],
  ['representacao', tx('Representação e discurso'), tx('Quem faz o quê a quem, por quais meios, e o que fica fora.')],
  ['identificacao', tx('Identificação e estilo'), tx('Que compromisso, avaliação e pertencimento a fala assume e que posição oferece a quem ouve.')],
  ['pratica', tx('Prática social'), tx('A que prática isso se liga; diga se a ligação é observada, relatada ou inferida.')],
  ['alternativa', tx('Substituição criada pelo analista'), tx('Uma variante mínima da formulação, criada por você, e o que ela mudaria.')],
  ['rival', tx('Leitura rival'), tx('Outra leitura plausível da mesma marca.')],
  ['limite', tx('Limite'), tx('Que elo tem menos apoio.')]
]
interface Ficha {
  /** The extract the card stands on; it names the card. */
  q: string
  episodio: string
  campos: Record<string, string>
}
type FichaLida = { excerto: ReturnType<typeof lerExcertoNovo>; campos: Record<string, string> }

async function lerEpisodios(cx: Cx, ad: AdPedido, preparo: string, escolhidos: readonly Candidato[]): Promise<{ fichas: Ficha[]; sequencias: { episodio: string; texto: string }[] }> {
  const instrucoes = await sistema(cx, 'principal', [])
  const conta = { feitos: 0 }
  const max = LEITURAS[ad.leitura].fichas
  const lidos = await juntos(
    escolhidos.map((e) => async () => {
      const d = doc(cx, e.arquivo)
      const r = await cx.passos.pedir<{ sequencia: string; fichas: FichaLida[] }>({
        chave: `AD.episodio.${e.id}`,
        quem: 'principal',
        funcao: 'codificacao',
        fase: 'AD3',
        sistema: instrucoes,
        texto: partes(
          [
            tx('O que fazer'),
            tx`Leia o episódio ${e.id} inteiro e escreva de 1 a ${max} fichas, uma por foco literal, na ordem em que aparecem. Todas as vozes contam, inclusive a de quem pergunta: para cada formulação, diga quem introduziu a ideia e quem propôs a palavra. Não infira pausa, ironia ou entonação da pontuação. Só fale em intertextualidade se houver sinal de outra voz.`
          ],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Preparação'), preparo],
          [tx('Por que este episódio'), `${e.oque} ${e.porque}`],
          [tx('O que veio antes e depois do episódio: leia para entender a conversa; as fichas saem só do episódio'), [numeradas(d, e.de - VOLTA, e.de - 1), numeradas(d, e.ate + 1, e.ate + VOLTA)].filter(Boolean).join('\n[...]\n')],
          [tx('Episódio'), `### ${e.arquivo}\n${numeradas(d, e.de, e.ate)}`]
        ),
        campos: obj({
          sequencia: s(tx('Como o episódio se desenrola: quem abre, quem define os termos, o que se retoma, restringe ou desloca e como fecha.')),
          fichas: arr(obj({ ...Object.fromEntries(Object.entries(excertoCampos()).filter(([k]) => k !== 'id')), ...Object.fromEntries(camposFicha().map(([k, , desc]) => [k, s(desc)])) }))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          const fichas = l.itens('fichas', 1, (x): FichaLida => ({ excerto: lerExcertoNovo(cx, x, e.arquivo, e.de, e.ate), campos: Object.fromEntries(camposFicha().map(([k]) => [k, x.texto(k, 6)])) }))
          const literais = fichas.filter((f) => f.excerto.forma === 'literal')
          if (fichas.length && !literais.length) l.grave(tx('nenhum foco deste episódio foi encontrado no corpus'))
          return { sequencia: l.texto('sequencia', 40), fichas: literais.slice(0, max) }
        },
        atividade: guiado('episode', conta.feitos, escolhidos.length)
      })
      conta.feitos++
      return { e, r }
    })
  )
  const fichas: Ficha[] = []
  for (const { e, r } of lidos)
    for (const f of r.fichas) {
      const q = cx.reg.novoExcerto(f.excerto).id
      if (!fichas.some((x) => x.q === q)) fichas.push({ q, episodio: e.id, campos: f.campos })
    }
  return { fichas, sequencias: lidos.map(({ e, r }) => ({ episodio: e.id, texto: r.sequencia })) }
}

const fichaTexto = (reg: Registro, f: Ficha): string => [`${excertoTexto(reg, f.q)}`, ...camposFicha().map(([k, titulo]) => `  - ${titulo}: ${f.campos[k]}`)].join('\n')

// ---------------------------------------------------------------- back to the archive

const RELACOES = ['contraria', 'limita', 'não alcançada'] as const
interface Achado {
  q: string
  /** The thesis it goes against; empty when no thesis reaches it. */
  tese: string
  relacao: (typeof RELACOES)[number]
  leitura: string
}

/** Reads the whole archive again with the theses in hand, looking only for
 *  what goes against them or what none of them reaches. */
async function voltarAoArquivo(cx: Cx, teses: readonly Afirmacao[]): Promise<{ achados: Achado[]; procurou: string[] }> {
  const grupos = lotes(cx.blocos, Math.min(MAPA_MAX, Math.floor(cx.passos.cabem('principal') * 0.4)))
  const instrucoes = await sistema(cx, 'principal', [])
  const conta = { feitos: 0 }
  const lidos = await juntos(
    grupos.map((grupo: CorpusBlock[], i) => async () => {
      const r = await cx.passos.pedir<{ procurou: string; achados: (Omit<Achado, 'q'> & { excerto: ReturnType<typeof lerExcertoNovo> })[] }>({
        chave: `AD.volta.${i + 1}`,
        quem: 'principal',
        funcao: 'releitura',
        fase: 'AD5',
        sistema: instrucoes,
        texto: partes(
          [
            tx('O que fazer'),
            tx('Retorno ao arquivo: releia os documentos inteiros com as teses em mãos, inclusive o que ficou fora dos episódios. Procure os trechos que contrariam ou limitam uma tese e os que importam para a pergunta e nenhuma tese alcança ou cita, sobretudo as falas que respondem a ela de modo mais direto. Leia cada fala com a pergunta que veio antes e com o que é dito logo depois. Não traga confirmações nem trechos que as teses já citam. Se não houver nada, devolva a lista vazia e diga o que procurou.')
          ],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Teses'), afirmacoesTexto(cx.reg, teses)],
          [tx('Corpus'), grupo.map((b) => blocoTexto(cx, b)).join('\n\n')]
        ),
        campos: obj({
          procurou: s(tx('O que você procurou para cada tese e o que encontrou.')),
          achados: arr(
            obj({
              tese: s(tx('O ID da tese; vazio se nenhuma alcança o trecho.')),
              relacao: um(RELACOES),
              bloco: s(tx('ID do bloco.')),
              ...Object.fromEntries(Object.entries(excertoCampos()).filter(([k]) => k !== 'id')),
              leitura: s(tx('O que o trecho faz com a tese, ou o que nenhuma tese explica nele.'))
            })
          )
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          const achados = l
            .itens('achados', 0, (x) => {
              const relacao = x.umDe('relacao', RELACOES)
              const tese = relacao === 'não alcançada' ? '' : x.id('tese')
              if (tese && !teses.some((t) => t.id === tese)) x.grave(tx`afirmação desconhecida: ${tese}`)
              const nome = x.texto('bloco')
              const b = grupo.find((y) => nome.toUpperCase().includes(y.bloco))
              if (!b) {
                x.grave(tx`bloco desconhecido: ${nome}`)
                return null
              }
              return { tese, relacao, leitura: x.texto('leitura', 15), excerto: lerExcertoNovo(cx, x, b.arquivo, b.linha_inicio, b.linha_fim, b.bloco) }
            })
            .filter((x) => x !== null)
            .filter((x) => x.excerto.forma === 'literal')
          return { procurou: l.texto('procurou', 20), achados }
        },
        atividade: guiado('counter', conta.feitos, grupos.length)
      })
      conta.feitos++
      return r
    })
  )
  const achados: Achado[] = []
  for (const { excerto, ...a } of lidos.flatMap((x) => x.achados)) {
    const q = cx.reg.novoExcerto(excerto).id
    if (teses.some((t) => t.id === a.tese && t.favor.includes(q))) continue
    if (!achados.some((x) => x.q === q && x.tese === a.tese)) achados.push({ q, ...a })
  }
  return { achados, procurou: lidos.map((x) => x.procurou) }
}

const achadoTexto = (reg: Registro, a: Achado): string => `- ${excertoTexto(reg, a.q)} (${[tv(a.relacao), a.tese].filter(Boolean).join(' ')}): ${a.leitura}`

/** What the return found against a thesis stays with it: the analysis may
 *  answer it, never leave it out. */
const comAchados = (teses: readonly Afirmacao[], achados: readonly Achado[]): Afirmacao[] =>
  teses.map((t) => ({ ...t, contra: [...new Set([...t.contra, ...achados.filter((a) => a.tese === t.id && !t.favor.includes(a.q)).map((a) => a.q)])] }))

// ---------------------------------------------------------------- movements

const movimentos = (): [string, string, string][] => [
  ['m1', tx('1. A questão'), tx('O que se torna justificável, obrigatório ou contestável neste material.')],
  ['m2', tx('2. Obstáculos e recursos'), tx('A rede de práticas, gêneros, discursos e estilos que mantém isso assim; compare a mesma forma com funções diferentes e a mesma função com formas diferentes.')],
  ['m3', tx('3. A ordem social'), tx('Quem controla a pauta, que saberes contam e quem ganharia com a repetição do arranjo. Separe controle de um turno, assimetria recorrente, dominação e hegemonia: cada passo exige novos dados.')],
  ['m4', tx('4. Alternativas'), tx('As fissuras reais: concessões, recusas, reformulações, e se elas mudam quem pode falar ou só a justificativa.')],
  ['m5', tx('5. Volta sobre a análise'), tx('O caso mais incômodo reaberto, o que ele mudou e onde a sua própria leitura pode ter imposto algo.')]
]
const SITUACOES = ['observada', 'relatada', 'inferida', 'desconhecida'] as const
const VINCULOS = ['citação', 'repetição', 'reformulação', 'restrição', 'deslocamento', 'eco'] as const
interface Movimentos {
  textos: Record<string, string>
  praticas: { pratica: string; situacao: string; relacao: string }[]
  retomadas: { de: string; para: string; tipo: string; relacao: string }[]
}

async function percorrer(cx: Cx, preparo: string, material: string, sequencias: string): Promise<Movimentos> {
  const { reg } = cx
  return cx.passos.pedir<Movimentos>({
    chave: 'AD.movimentos',
    quem: 'principal',
    funcao: 'integrador',
    fase: 'AD4',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [tx('O que fazer'), tx('Faça os cinco movimentos do método com as fichas à vista, voltando a elas a cada passo. Refira-se às fichas pelo identificador do trecho. Ligue as formulações que se retomam entre si, só quando houver base no texto.')],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Preparação'), preparo],
      [tx('Sequência de cada episódio'), sequencias],
      [tx('Fichas'), material]
    ),
    campos: obj({
      ...Object.fromEntries(movimentos().map(([k, , d]) => [k, s(d)])),
      praticas: arr(obj({ pratica: s(), situacao: um(SITUACOES), relacao: s(tx('Como se liga às formulações, escrito para quem lê o relatório: sem falar de fichas, episódios numerados ou etapas.')) })),
      retomadas: arr(obj({ de: s(idExcerto()), para: s(idExcerto()), tipo: um(VINCULOS), relacao: s(tx('O que muda de uma para a outra.')) }))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      return {
        textos: Object.fromEntries(movimentos().map(([k]) => [k, l.texto(k, 60)])),
        praticas: l.itens('praticas', 1, (x) => ({ pratica: x.texto('pratica', 4), situacao: x.umDe('situacao', SITUACOES), relacao: x.texto('relacao', 8) })),
        retomadas: l.itens('retomadas', 0, (x) => {
          const [de, para] = [reg.excertoEm(x.texto('de')), reg.excertoEm(x.texto('para'))]
          for (const q of [de, para]) if (!reg.literal(q)) x.grave(tx`${q} não existe no registro de excertos`)
          if (de === para) x.grave(tx('a retomada liga um trecho a ele mesmo'))
          return { de, para, tipo: x.umDe('tipo', VINCULOS), relacao: x.texto('relacao', 8) }
        })
      }
    },
    atividade: guiado('movements')
  })
}
const movimentosTexto = (m: Movimentos): string => movimentos().map(([k, titulo]) => `### ${titulo}\n\n${m.textos[k]}`).join('\n\n')

// ---------------------------------------------------------------- theses

async function defender(cx: Cx, material: string, percurso: string): Promise<Afirmacao[]> {
  const { reg } = cx
  return cx.passos.pedir<Afirmacao[]>({
    chave: 'AD.teses',
    quem: 'principal',
    funcao: 'teses',
    fase: 'AD5',
    porItem: { teses: ['nome'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Escreva de duas a cinco teses que respondem à pergunta. Cada uma liga formas de linguagem a uma prática, com as fichas que a apoiam, as que a contrariam, a leitura rival mais forte e o que resta sem os trechos mais fracos. Releia a pergunta que veio antes de cada fala antes de tratá-la como espontânea. Se a rival explicar igualmente bem, a força é plausível e as duas ficam. Para falar em ideologia, hegemonia ou naturalização, mostre a ligação com relações de poder ou escreva como hipótese.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Os cinco movimentos'), percurso],
      [tx('Fichas'), material]
    ),
    campos: obj({ teses: arr(obj(afirmacaoCampos())) }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      return l.itens('teses', 1, (x) => comCautela(lerAfirmacao(x, reg, FONTES))).map((a, i): Afirmacao => ({ id: `T${i + 1}`, ...a }))
    },
    atividade: guiado('theses')
  })
}

/** Ideology, hegemony and naturalisation are about history and institutions,
 *  which interviews and documents alone rarely show. */
function comCautela<T extends Pick<Afirmacao, 'texto' | 'nome' | 'forca'>>(a: T): T {
  return PESADAS.test(`${a.nome} ${a.texto}`) && a.forca === 'sustentada' ? { ...a, forca: 'plausível' } : a
}

// ---------------------------------------------------------------- report

interface Textos {
  titulo: string
  resposta: string
  teses: { tese: string; texto: string }[]
  excecao: string
  implicacoes: string
  limites: string
  termos: { termo: string; explicacao: string }[]
}

async function escreverTextos(cx: Cx, teses: readonly Afirmacao[], material: string, percurso: string, mudou: string): Promise<Textos> {
  const { reg } = cx
  return cx.passos.pedir<Textos>({
    chave: 'AD.relatorio',
    quem: 'principal',
    funcao: 'relatorio',
    fase: 'AD6',
    porItem: { teses: ['tese'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Escreva o relatório: um argumento por tese, com a sequência comentada das formulações. Depois de cada trecho, diga que marca de linguagem importa e o que ela faz. Explique cada termo técnico em termos. Trate no texto cada trecho que contraria a tese. Só comente uma marca de linguagem quando trocá-la por outra forma mudaria o argumento. Sugestões de mudança são propostas, com os custos possíveis. O programa já escreve a preparação, as fichas, as tabelas e o método. ') + regraArquivo(cx) + regraLeitor() + regraCitar()
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Teses'), afirmacoesTexto(reg, teses)],
      [tx('Os cinco movimentos'), percurso],
      [tx('Fichas'), material],
      [tx('O que a contestação mudou'), mudou],
      emVolta(cx, teses.flatMap((t) => [...t.favor, ...t.contra]))
    ),
    campos: obj({
      titulo: s(tx('Título que diz o argumento.')),
      resposta: s(tx('A resposta à pergunta de pesquisa em um parágrafo.')),
      teses: arr(obj({ tese: um(teses.map((t) => t.id)), texto: s(tx('O argumento, com a sequência comentada.')) }), tx('Um item por tese, na ordem do argumento.')),
      excecao: s(tx('O caso que não cabe no argumento e o que ele ensina.')),
      implicacoes: s(tx('O que se segue disso na prática, como proposta, e para quem haveria custo.')),
      limites: s(tx('O que esta análise não pode afirmar e que material faltaria.')),
      termos: arr(obj({ termo: s(), explicacao: s(tx('Em uma frase simples.')) }), tx('Só os termos técnicos que o texto usa.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const nomes = teses.map((t) => ({ id: t.id, nome: t.nome }))
      const feitas: Textos['teses'] = []
      for (const x of l.lista('teses', 1)) {
        const tese = x.tema('tese', nomes)
        if (!nomes.some((t) => t.id === tese)) x.grave(tx`tese desconhecida: ${tese}`)
        else if (!feitas.some((y) => y.tese === tese)) {
          const texto = x.texto('texto', 300)
          if (![...texto.matchAll(REFERENCIA)].length && teses.find((t) => t.id === tese)!.favor.length) x.grave(tx`o texto de ${tese} não cita nenhum trecho`)
          const calados = contrarios(teses.find((t) => t.id === tese)!).filter((q) => !texto.includes(q))
          if (calados.length) x.leve(tx`o texto de ${tese} não trata os trechos que a contrariam: ${calados.join(', ')}`)
          feitas.push({ tese, texto })
        }
      }
      for (const t of teses) if (!feitas.some((x) => x.tese === t.id)) l.grave(tx`falta o texto de ${t.id}`)
      const out: Textos = {
        titulo: l.texto('titulo', 8),
        resposta: l.texto('resposta', 150),
        teses: feitas,
        excecao: l.texto('excecao', 40),
        implicacoes: l.texto('implicacoes', 40),
        limites: l.texto('limites', 40),
        termos: l.itens('termos', 0, (x) => ({ termo: x.texto('termo', 2), explicacao: x.texto('explicacao', 8) }))
      }
      conferirTextos(l, reg, camposDoTexto(out).map(([k, ler]) => [k, ler()]))
      return out
    },
    atividade: guiado('report')
  })
}

const contrarios = (t: Afirmacao): string[] => t.contra.filter((q) => t.papeis?.[q]?.papel === 'contraria')

/** Every free text of the report, by name, to read and to change. */
function camposDoTexto(t: Textos): Campo[] {
  return [
    ...(['resposta', 'excecao', 'implicacoes', 'limites'] as const).map((k): [string, () => string, (v: string) => void] => [k, () => t[k], (v) => (t[k] = v)]),
    ...t.teses.map((x): [string, () => string, (v: string) => void] => [x.tese, () => x.texto, (v) => (x.texto = v)])
  ]
}
type Praticas = Movimentos['praticas']
/** What was written before the theses were tested and the report still shows. */
const camposDeAntes = (preparo: Preparo, praticas: Praticas): Campo[] => [
  ...camposPreparo().map(([k]): Campo => [k, () => preparo[k]!, (v) => (preparo[k] = v)]),
  ...praticas.map((x, i): Campo => [`pratica-${i + 1}`, () => x.relacao, (v) => (x.relacao = v)])
]

interface Revisao {
  mudancas: Mudanca[]
  /** Practices whose standing the final theses changed. */
  situacoes: { numero: number; situacao: string }[]
}

/** The analysis reads its own wording as it read the corpus's. Each change is
 *  exact, so the notebook can show what the sentence was. */
async function revisarRedacao(cx: Cx, campos: readonly Campo[], teses: readonly Afirmacao[], praticas: Praticas, criterio: string): Promise<Revisao> {
  return cx.passos.pedir<Revisao>({
    chave: 'AD.revisao',
    quem: 'principal',
    funcao: 'fechamento',
    fase: 'AD7',
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Leia a redação do relatório como leu o corpus. Primeiro, confira com o corpus cada afirmação sobre quem fala, o que disse, a que respondeu e em que ordem. Os campos da preparação e das práticas foram escritos antes das teses finais: corrija neles o que o corpus desmente ou as teses mudaram. Depois, a linguagem: circulou uma alegação como fato? Atribuiu inferioridade a um modo de falar? Supôs intenção? Generalizou de um caso? Usou uma metáfora ou um agente vago que esconde quem faz? Devolva só as frases que mudam, copiadas exatamente em antes. Mantenha as referências {{Q012}} como estão. Não mexa em uma frase que já está certa. Se nada precisar mudar, devolva a lista vazia.')
      ],
      [tx('Critério normativo'), criterio],
      [tx('Teses finais'), afirmacoesTexto(cx.reg, teses)],
      emVolta(cx, teses.flatMap((x) => [...x.favor, ...x.contra])),
      [tx('Práticas'), praticas.map((x, i) => `${i + 1}. ${x.pratica} (${tv(x.situacao)})`).join('\n')],
      [tx('Redação do relatório'), camposTexto(campos)]
    ),
    campos: obj({
      mudancas: mudancasCampo(campos),
      situacoes: arr(obj({ numero: n(tx('O número da prática.')), situacao: um(SITUACOES) }), tx('Só as práticas cuja situação está errada; vazio se nenhuma.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const situacoes = l.itens('situacoes', 0, (x) => ({ numero: x.numero('numero') ?? 0, situacao: x.umDe('situacao', SITUACOES) })).filter((x) => praticas[x.numero - 1])
      return { mudancas: lerMudancas(cx, l, campos), situacoes }
    },
    atividade: guiado('proofread')
  })
}

interface Tudo {
  ad: AdPedido
  preparo: Preparo
  documentos: DocMapa[]
  candidatos: Candidato[]
  semEpisodio: Mapa['semEpisodio']
  cegos: string[]
  selecao: Selecao
  fichas: Ficha[]
  sequencias: { episodio: string; texto: string }[]
  movimentos: Movimentos
  praticas: Praticas
  volta: { achados: Achado[]; procurou: string[] }
  antes: Afirmacao[]
  teses: Afirmacao[]
  pontos: Ponto[]
  resposta: Resposta
  conferencia: Conferencia
  textos: Textos
  redacao: Mudanca[]
}

function relatorio(cx: Cx, t: Tudo, identificadores: number): string {
  const c = paraLeitor(cx, new Map([...t.antes, ...t.conferencia.antes, ...t.teses].map((x) => [x.id, x.nome])), new Map(t.candidatos.map((e) => [e.id, lugarDe(e)])), t.teses)
  const tese = (id: string): Afirmacao => t.teses.find((x) => x.id === id)!
  const lidos = t.selecao.escolhidos.map((x) => t.candidatos.find((e) => e.id === x.episodio)!)
  // The program lists them, so that no omission depends on the model saying it.
  const escrito = camposDoTexto(t.textos).map(([, ler]) => ler()).join('\n')
  const sobras = t.volta.achados.filter((a) => a.relacao === 'não alcançada' && !escrito.includes(a.q) && !t.teses.some((x) => x.favor.includes(a.q) || x.contra.includes(a.q) || x.papeis?.[a.q]))
  return [
    `# ${semFim(c(t.textos.titulo))}`,
    '',
    tx('## Resposta à pergunta'),
    '',
    c(t.textos.resposta),
    '',
    tx('## A questão'),
    '',
    tx`- **Pergunta de pesquisa (fornecida):** ${cx.pedido.question.replace(/\s*\n\s*/g, ' ').trim()}`,
    ...camposPreparo().map(([k, titulo]) => `- **${titulo}:** ${umaLinha(c(t.preparo[k]!))}`),
    '',
    tx('## O argumento'),
    '',
    ...t.textos.teses.flatMap(({ tese: id, texto }) => {
      const x = tese(id)
      return [
        `### ${semFim(x.nome)}`,
        '',
        `**${semFim(umaLinha(c(x.texto)))}.**`,
        '',
        c(texto),
        '',
        tx`- **Força:** ${tv(x.forca)}`,
        ...provas(cx, tx('A favor'), x.favor, tx('nenhum trecho')),
        ...provasContra(cx, x, c),
        tx`- **Leitura rival:** ${umaLinha(c(x.rival))}`,
        tx`- **Quando deixa de valer:** ${umaLinha(c(x.limite))}`,
        tx`- **O que decidiria:** ${umaLinha(c(x.resolveria))}`,
        ''
      ]
    }),
    tx('## A exceção'),
    '',
    c(t.textos.excecao),
    '',
    tx('## Práticas em jogo'),
    '',
    tabela([tx('Prática'), tx('Como sabemos dela'), tx('Relação com as formulações')], t.praticas.map((x) => [c(x.pratica), x.situacao, c(x.relacao)])),
    '',
    tx('## Implicações, como proposta'),
    '',
    c(t.textos.implicacoes),
    '',
    ...(t.textos.termos.length ? [tx('## Termos usados'), '', ...t.textos.termos.map((x) => `- **${x.termo}:** ${c(x.explicacao)}`), ''] : []),
    tx('## Como foi feita'),
    '',
    tx('- **Orientação:** análise crítica do discurso, dialético-relacional (Fairclough, 2012)'),
    quemFez(cx),
    tx`- **Arquivo mapeado por inteiro:** ${cx.docs.length} documento(s): ${cx.docs.map((d) => d.arquivo).join(', ')}` + (cx.pedido.source === 'codes' ? tx('. De cada um, só os trechos dos códigos escolhidos') : ''),
    tx`- **Leitura em profundidade (${t.ad.leitura === 'panoramica' ? tx('panorâmica') : tx('intensiva')}):** ${lidos.length} de ${t.candidatos.length} episódio(s): ${lidos.map((e) => lugarDe(e)).join('; ')}`,
    tx`- **Recorte:** ${umaLinha(c(t.selecao.recorte))}`,
    tx`- **Retorno ao arquivo:** com as teses escritas, o arquivo inteiro foi relido para procurar o que as contraria ou o que nenhuma alcança: ${t.volta.achados.length} trecho(s)`,
    tx`- **Contestação:** um leitor em conversa separada apontou ${t.pontos.length} problema(s). Teses reescritas ou acrescentadas: ${t.resposta.mudadas.length}. Retiradas: ${t.resposta.retiradas.length}`,
    conferenciaResumo(t.conferencia),
    tx`- **Revisão da própria redação:** ${t.redacao.length} frase(s) mudada(s). O antes e o depois estão em \`${CADERNO_AD}\``,
    '',
    tx('## Limites'),
    '',
    c(t.textos.limites),
    '',
    ...(sobras.length ? [tx('- **Trechos que importam para a pergunta e que nenhuma tese alcança:**'), ...sobras.map((a) => `  - ${trechoNoRelatorio(cx, a.q)}: ${umaLinha(c(a.leitura))}`)] : []),
    ...faltantesTexto(t.conferencia).map(c),
    tx('- As teses vêm dos episódios lidos em profundidade. O resto do arquivo foi lido para o mapa e relido para procurar o que as contraria, não analisado do mesmo modo.'),
    tx('- Esta análise não segue a análise de discurso materialista francesa e não infere intenções nem processos mentais.'),
    ...limitesComuns(cx, identificadores),
    ''
  ].join('\n')
}

function caderno(cx: Cx, t: Tudo, repetir: string): string {
  const { reg } = cx
  const quais = (xs: readonly { episodio: string; razao: string }[]) => tabela([tx('Episódio'), tx('Lugar'), tx('O que se disputa'), tx('Razão')], xs.map((x) => {
    const e = t.candidatos.find((y) => y.id === x.episodio)!
    return [e.id, lugarDe(e), e.oque, x.razao]
  }))
  return [
    tx('# Caderno de análise'),
    '',
    tx('O caminho das teses até os trechos. Os identificadores são: EP para episódio, Q para trecho (e a ficha dele) e T para tese.'),
    '',
    tx('## 1. Mapa do arquivo'),
    '',
    tabela([tx('Documento'), tx('Gênero'), tx('Produção'), tx('Vozes'), tx('Cenas')], t.documentos.map((d) => [d.arquivo, d.genero, d.producao, d.vozes, d.cenas])),
    '',
    tx('### Pontos cegos'),
    '',
    ...t.cegos.map((x) => `- ${x}`),
    '',
    ...(t.semEpisodio.length ? [tx('### Documentos sem episódio'), '', ...t.semEpisodio.map((x) => `- ${x.arquivo}: ${x.razao}`), ''] : []),
    tx('## 2. Episódios escolhidos'),
    '',
    quais(t.selecao.escolhidos),
    '',
    tx('### Episódios que ficaram fora'),
    '',
    quais(t.selecao.excluidos),
    '',
    tx('## 3. Fichas'),
    '',
    ...t.sequencias.flatMap((x) => [`### ${x.episodio}`, '', x.texto, '', ...t.fichas.filter((f) => f.episodio === x.episodio).flatMap((f) => [`#### ${excertoTexto(reg, f.q)}`, '', ...camposFicha().map(([k, titulo]) => `- **${titulo}:** ${f.campos[k]}`), ''])]),
    tx('### Retomadas entre formulações'),
    '',
    tabela([tx('De'), tx('Para'), tx('Tipo'), tx('O que muda')], t.movimentos.retomadas.map((x) => [x.de, x.para, x.tipo, x.relacao])),
    '',
    tx('## 4. Os cinco movimentos'),
    '',
    movimentosTexto(t.movimentos),
    '',
    tx('## 5. Retorno ao arquivo e contestação das teses'),
    '',
    ...t.volta.procurou.flatMap((x) => [x, '']),
    ...t.volta.achados.map((a) => achadoTexto(reg, a)),
    '',
    contestacaoTexto(reg, t.pontos, t.resposta, t.antes),
    conferenciaTexto(cx, t.conferencia),
    tx('## 6. Teses finais'),
    '',
    afirmacoesTexto(reg, t.teses, false).replace(/^## /gm, '### '),
    '',
    tx('## 7. Revisão da própria redação'),
    '',
    tabela([tx('Antes'), tx('Depois'), tx('Motivo')], t.redacao.map((x) => [x.antes, x.depois, x.motivo])),
    '',
    tx('## 8. Trechos'),
    '',
    excertosTexto(reg),
    '',
    repetir
  ].join('\n')
}

// ---------------------------------------------------------------- sequence

export async function sequenciaDiscurso(cx: Cx, ad: AdPedido): Promise<void> {
  const { reg } = cx
  for (const d of cx.docs) reg.novaFonte(d.arquivo, 'outro')

  cx.etapa = 'adPrepare'
  const preparo = await preparar(cx, ad)
  const base = preparoTexto(preparo)

  cx.etapa = 'adMap'
  const mapa = await mapear(cx, base)
  if (!mapa.candidatos.length) throw new RunStop('error', 'nothing-relevant-in-corpus')
  const selecao = await selecionar(cx, ad, base, mapa.documentos, mapa.candidatos)

  cx.etapa = 'adEpisodes'
  const escolhidos = selecao.escolhidos.map((x) => mapa.candidatos.find((e) => e.id === x.episodio)!)
  const { fichas, sequencias } = await lerEpisodios(cx, ad, base, escolhidos)
  await gravarRegistro(cx, reg)
  // At most 14 episodes of 6 cards: they always go whole.
  const material = fichas.filter((f) => reg.literal(f.q)).map((f) => fichaTexto(reg, f)).join('\n\n')

  cx.etapa = 'adMovements'
  const passos = await percorrer(cx, base, material, sequencias.map((x) => `- ${x.episodio}: ${x.texto}`).join('\n'))
  const percurso = movimentosTexto(passos)

  cx.etapa = 'adTheses'
  const primeiras = await defender(cx, material, percurso)

  cx.etapa = 'adAudit'
  const volta = await voltarAoArquivo(cx, primeiras)
  const antes = comAchados(primeiras, volta.achados)
  const achados = volta.achados.map((a) => achadoTexto(reg, a)).join('\n')
  await gravarRegistro(cx, reg)
  const contexto = emVolta(cx, antes.flatMap((t) => [...t.favor, ...t.contra]))
  const pontos = await contestar(cx, 'AD.contestacao', 'AD5', [
    [tx('Preparação'), base],
    [tx('Teses'), afirmacoesTexto(reg, antes)],
    [tx('Fichas'), material],
    [tx('Trechos do retorno ao arquivo'), achados],
    contexto
  ])
  const resposta = await responder(cx, { chave: 'AD.resposta', fase: 'AD5', prefixo: 'T', fontes: FONTES, afirmacoes: antes, pontos, material: [[tx('Fichas'), material], [tx('Trechos do retorno ao arquivo'), achados], contexto] })
  const conferencia = await conferir(cx, { chave: 'AD.conferencia', fase: 'AD5', fontes: FONTES, afirmacoes: comAchados(depoisDe(antes, resposta), volta.achados).map(comCautela) })
  const teses = conferencia.finais.map(comCautela)
  // The theses are the record's final themes: that is what goes to the project.
  for (const t of teses) novoTema(reg, 'final', proposto({ nome: t.nome, conceito: t.texto, codigos: [], tensoes: t.contra })).ancoras = t.favor
  await gravarRegistro(cx, reg)

  cx.etapa = 'write'
  const textos = await escreverTextos(cx, teses, [material, achados].filter(Boolean).join('\n\n'), percurso, [...resposta.respostas.map((x) => `${x.ponto}. ${tv(x.decisao)}: ${x.razao}`), ...faltantesTexto(conferencia)].join('\n'))
  const [inicio, praticas] = [{ ...preparo }, passos.praticas.map((x) => ({ ...x }))]
  const campos = [...camposDoTexto(textos), ...camposDeAntes(inicio, praticas)]
  const revisao = await revisarRedacao(cx, campos, teses, praticas, preparo.criterio!)
  const redacao = aplicarMudancas(campos, revisao.mudancas)
  for (const x of revisao.situacoes) praticas[x.numero - 1]!.situacao = x.situacao
  const tudo: Tudo = { ad, preparo: inicio, praticas, conferencia, ...mapa, selecao, fichas, sequencias, movimentos: passos, volta, antes, teses, pontos, resposta, textos, redacao }
  const repetir = await paraRepetir(cx, [tx`- **Leitura:** ${ad.leitura === 'panoramica' ? tx('panorâmica') : tx('intensiva')}`, tx`- **Critério normativo fornecido:** ${ad.criterio || '—'}`])
  await fechar(cx, async (identificadores) => {
    await escrever(cx, CADERNO_AD, caderno(cx, tudo, repetir))
    await escrever(cx, RELATORIO_AD, relatorio(cx, tudo, identificadores))
  })
}
