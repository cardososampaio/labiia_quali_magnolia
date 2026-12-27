/**
 * What the grounded theory and the discourse analysis share: claims that can
 * be wrong, with the extracts for and against each; an independent reader who
 * tries to bring them down; the answer to that reader; and the closing of the
 * files.
 *
 * The program holds what the model tends to overstate: the strength of a
 * claim has a ceiling worked out from its extracts, whatever the model says.
 */
import { createHash } from 'node:crypto'
import { tv, tx } from '../idioma'
import { auditar, lerJson, partes, sistema, tabela, type Cx } from '../atr-conduzida/contexto'
import { paths } from '../../paths'
import { arr, idExcerto, Leitor, n, obj, s, um, type Schema } from '../atr-conduzida/leitor'
import { lerExcertos } from '../atr-conduzida/mudancas'
import { semIdentificadores } from '../atr-conduzida/rapida'
import type { Registro } from '../atr-conduzida/registro'
import { comCitacoes, problemasDeCitacao } from '../atr-conduzida/relato'
import { excertoTexto } from '../atr-conduzida/textos'
import type { GuidedStep } from '../progress-detail'

/** Who asks, by the name the transcript gives. */
export const MEDIADOR = /^\W*(?:mod|moderador[ae]?s?|moderator|mediador[ae]?s?|entrevistador[ae]?s?|interviewer|pesquisador[ae]?s?|investigador[ae]?s?|researcher)\b/i

/** From the strongest to the weakest. */
export const FORCAS = ['sustentada', 'plausível', 'conjectura'] as const
export type Forca = (typeof FORCAS)[number]

/** A proposition of the theory, or a thesis of the discourse analysis. */
export interface Afirmacao {
  id: string
  nome: string
  texto: string
  favor: string[]
  contra: string[]
  nexo: string
  rival: string
  limite: string
  resolveria: string
  forca: Forca
  /** The categories a proposition relates. */
  liga?: string[]
  /** What each extract against it does, as the final check judged. */
  papeis?: Record<string, Papel>
}
export interface Papel {
  papel: 'contraria' | 'limita' | 'não se aplica'
  razao: string
}

export const guiado = (step: GuidedStep, done?: number, total?: number) => ({ kind: 'guided' as const, step, ...(total === undefined ? {} : { count: { done: done ?? 0, total } }) })

/** Two extracts word for word hold a claim, from two sources when the method
 *  explains variation between them; one makes it plausible; none, a conjecture. */
export function teto(reg: Registro, favor: readonly string[], fontes: number): Forca {
  const literais = favor.filter((q) => reg.literal(q))
  const deOnde = new Set(literais.map((q) => reg.excerto(q)!.fonte))
  return literais.length >= 2 && deOnde.size >= fontes ? 'sustentada' : literais.length ? 'plausível' : 'conjectura'
}
export const maisFraca = (a: Forca, b: Forca): Forca => FORCAS[Math.max(FORCAS.indexOf(a), FORCAS.indexOf(b))]!

export const afirmacaoCampos = (): Record<string, Schema> => ({
  nome: s(tx('Nome curto da afirmação.')),
  texto: s(tx('A afirmação, em uma ou duas frases, escrita de modo que possa estar errada.')),
  favor: arr(s(idExcerto()), tx('Excertos que a sustentam.')),
  contra: arr(s(idExcerto()), tx('Excertos que a contrariam ou limitam; vazio se não achou.')),
  nexo: s(tx('O que nesses excertos leva à afirmação, sem repetir o que eles dizem.')),
  rival: s(tx('A explicação concorrente mais forte para os mesmos excertos.')),
  limite: s(tx('Em que condição a afirmação deixa de valer e o que resta dela sem os excertos mais fracos.')),
  resolveria: s(tx('Que dado ou documento decidiria entre ela e a rival.')),
  forca: um(FORCAS, tx('Sustentada: varia, tem apoio em mais de um ponto e explica os contrários. Plausível: a rival ainda explica bem. Conjectura: falta apoio.'))
})

/** A title the reader sees: the identifiers the AI works with mean nothing
 *  outside the run, and a title opens with a capital. */
export const nomeVisivel = (nome: string): string => {
  const limpo = nome.replace(/^\W*(?:TF|TC|EP|P|T|C)\d+\b[\s:.,–—-]*/, '').trim() || nome
  return limpo.charAt(0).toLocaleUpperCase() + limpo.slice(1)
}

export function lerAfirmacao(x: Leitor, reg: Registro, fontes: number): Omit<Afirmacao, 'id'> {
  const contra = lerExcertos(x, reg, 'contra', 0, true)
  const favor = lerExcertos(x, reg, 'favor', 0, true).filter((q) => !contra.includes(q))
  return {
    nome: nomeVisivel(x.texto('nome', 4)),
    texto: x.texto('texto', 30),
    favor,
    contra,
    nexo: x.texto('nexo', 20),
    rival: x.texto('rival', 15),
    limite: x.texto('limite', 15),
    resolveria: x.texto('resolveria', 10),
    forca: maisFraca(x.umDe('forca', FORCAS), teto(reg, favor, fontes))
  }
}

export const afirmacaoTexto = (reg: Registro, a: Afirmacao, comExcertos = true): string =>
  [
    `## ${a.id} — ${a.nome} (${tv(a.forca)})`,
    a.texto,
    tx`Nexo: ${a.nexo}`,
    tx`Rival: ${a.rival}`,
    tx`Limite: ${a.limite}`,
    tx`O que decidiria: ${a.resolveria}`,
    ...(comExcertos
      ? [tx`A favor:\n${a.favor.map((q) => excertoTexto(reg, q)).join('\n') || '—'}`, tx`Contra:\n${a.contra.map((q) => `${excertoTexto(reg, q)}${a.papeis?.[q] ? ` [${tv(a.papeis[q].papel)}: ${a.papeis[q].razao}]` : ''}`).join('\n') || '—'}`]
      : [tx`A favor: ${a.favor.join(', ') || '—'}`, tx`Contra: ${a.contra.join(', ') || '—'}`])
  ].join('\n')
export const afirmacoesTexto = (reg: Registro, as: readonly Afirmacao[], comExcertos = true): string => as.map((a) => afirmacaoTexto(reg, a, comExcertos)).join('\n\n')

// ---------------------------------------------------------------- contestation

const GRAVIDADES = ['derruba', 'limita', 'detalhe'] as const
const DECISOES = ['aceita', 'aceita em parte', 'recusa'] as const

export interface Ponto {
  alvo: string
  problema: string
  excertos: string[]
  gravidade: (typeof GRAVIDADES)[number]
  pede: string
}

/** An independent reader, in a conversation of its own, sees what is claimed
 *  and the extracts, never the memos, and tries to bring it down. */
export async function contestar(cx: Cx, chave: string, fase: string, material: [string, string][]): Promise<Ponto[]> {
  return cx.passos.pedir<Ponto[]>({
    chave,
    quem: 'avaliador',
    funcao: 'contestacao',
    fase,
    sistema: await sistema(cx, 'avaliador', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Tente derrubar a explicação abaixo. Confira se cada excerto sustenta mesmo o que se diz dele, se os contrários foram explicados ou só listados, se a rival explica os mesmos excertos igualmente bem e se o texto afirma mais do que o material permite. Aponte de 2 a 8 problemas, do mais grave ao menor, cada um com o que o resolveria. Não elogie.')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      ...material
    ),
    campos: obj({
      pontos: arr(
        obj({
          alvo: s(tx('ID ou nome do que está em causa.')),
          problema: s(tx('O problema, com a razão.')),
          excertos: arr(s(idExcerto()), tx('Excertos que mostram o problema; vazio se nenhum.')),
          gravidade: um(GRAVIDADES),
          pede: s(tx('O que mudar.'))
        })
      )
    }),
    ler: (v, p) => Leitor.de(v, p).itens('pontos', 1, (x) => ({ alvo: x.texto('alvo'), problema: x.texto('problema', 20), excertos: lerExcertos(x, cx.reg, 'excertos'), gravidade: x.umDe('gravidade', GRAVIDADES), pede: x.texto('pede', 10) })),
    atividade: guiado('challenge')
  })
}

export interface Central {
  nome: string
  definicao: string
}
export interface Resposta {
  respostas: { ponto: number; decisao: (typeof DECISOES)[number]; razao: string }[]
  mudadas: Afirmacao[]
  retiradas: { id: string; razao: string }[]
  /** New claims past the limit: named in the notebook, out of the analysis. */
  semLugar?: string[]
  central?: Central
}

export const pontosTexto = (pontos: readonly Ponto[]): string => pontos.map((x, i) => `${i + 1}. [${tv(x.gravidade)}] ${x.alvo}: ${x.problema} ${x.pede}${x.excertos.length ? ` (${x.excertos.join(', ')})` : ''}`).join('\n')

/** New claims an answer to the contestation may add. */
const NOVAS_MAX = 2

/** The analyst answers point by point and changes what has to change. */
export async function responder<E = undefined>(cx: Cx, o: { chave: string; fase: string; prefixo: string; fontes: number; afirmacoes: readonly Afirmacao[]; pontos: readonly Ponto[]; material: [string, string][]; central?: Central; extra?: { pedido: string; campos: Record<string, Schema>; ler: (l: Leitor, aceitos: Ponto[]) => E } }): Promise<Resposta & { extra?: E }> {
  const { reg } = cx
  const ids = o.afirmacoes.map((a) => a.id)
  return cx.passos.pedir<Resposta & { extra?: E }>({
    chave: o.chave,
    quem: 'principal',
    funcao: 'resposta',
    fase: o.fase,
    porItem: { respostas: ['ponto'], mudadas: ['id', 'nome'] },
    sistema: await sistema(cx, 'principal', []),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Outro leitor tentou derrubar a sua explicação. Confira cada ponto nos excertos e responda a todos. Aceitar um ponto obriga a mudar alguma coisa: reescreva inteira cada afirmação que muda, com o ID dela, ou retire a que não se sustenta. O que você não listar fica como está. Recusar exige uma razão tirada dos excertos. Afirmação nova só quando faltar uma relação que explica, e no máximo duas: um problema de redação se resolve na razão, que orienta a redação do relatório.') + (o.extra ? ` ${o.extra.pedido}` : '')
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Pontos do leitor'), pontosTexto(o.pontos)],
      ...o.material,
      ...(o.central ? ([[tx('Categoria central'), `${o.central.nome}: ${o.central.definicao}`]] as [string, string][]) : []),
      [tx('Afirmações'), afirmacoesTexto(reg, o.afirmacoes)]
    ),
    campos: obj({
      respostas: arr(obj({ ponto: n(tx('O número do ponto.')), decisao: um(DECISOES), razao: s(tx('O que você conferiu e o que mudou.')) }), tx('Um item por ponto.')),
      mudadas: arr(obj({ id: s(tx('ID da afirmação que muda; vazio se for nova.')), ...afirmacaoCampos() })),
      retiradas: arr(obj({ id: s(), razao: s() })),
      ...(o.central ? { central_nome: s(tx('A categoria central depois da contestação; repita se não mudou.')), central_definicao: s(tx('A definição dela.')) } : {}),
      ...o.extra?.campos
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const respostas = l.itens('respostas', 1, (x) => {
        const ponto = x.numero('ponto') ?? 0
        if (ponto < 1 || ponto > o.pontos.length) x.grave(tx`ponto desconhecido: ${ponto}`)
        return { ponto, decisao: x.umDe('decisao', DECISOES), razao: x.texto('razao', 15) }
      })
      o.pontos.forEach((_, i) => {
        if (!respostas.some((r) => r.ponto === i + 1)) l.leve(tx`falta a resposta ao ponto ${i + 1}`)
      })
      // An identifier the analysis never gave is the model naming a new claim.
      let novas = 0
      const lidas = l.itens('mudadas', 0, (x): Afirmacao => {
        const id = x.idOpcional('id')
        return { id: ids.includes(id) ? id : '', ...lerAfirmacao(x, reg, o.fontes) }
      })
      // An answer that turns every remark into a claim buries the explanation.
      const semLugar = lidas.filter((m) => !m.id).slice(NOVAS_MAX)
      const mudadas = lidas.filter((m) => !semLugar.includes(m))
      for (const m of mudadas) if (!m.id) m.id = `${o.prefixo}${ids.length + ++novas}`
      const retiradas = l.itens('retiradas', 0, (x) => {
        const id = x.id('id')
        if (!ids.includes(id)) x.grave(tx`afirmação desconhecida: ${id}`)
        return { id, razao: x.texto('razao', 10) }
      })
      if (!mudadas.some((m) => !ids.includes(m.id)) && ids.every((id) => retiradas.some((r) => r.id === id))) l.grave(tx('a resposta retira todas as afirmações'))
      const naAfirmacao = respostas.some((r) => r.decisao !== 'recusa' && ids.some((id) => new RegExp(`\\b${id}\\b`).test(o.pontos[r.ponto - 1]!.alvo)))
      if (naAfirmacao && !mudadas.length && !retiradas.length) l.leve(tx('aceitou um ponto e não mudou nenhuma afirmação'))
      return { respostas, mudadas, retiradas, ...(semLugar.length ? { semLugar: semLugar.map((m) => m.nome) } : {}), ...(o.central ? { central: { nome: nomeVisivel(l.texto('central_nome', 4)), definicao: l.texto('central_definicao', 20) } } : {}), ...(o.extra ? { extra: o.extra.ler(l, respostas.filter((r) => r.decisao !== 'recusa').map((r) => o.pontos[r.ponto - 1]!)) } : {}) }
    },
    atividade: guiado('answer')
  })
}

export function depoisDe(antes: readonly Afirmacao[], r: Resposta): Afirmacao[] {
  const saem = new Set(r.retiradas.map((x) => x.id))
  const ficam = antes.filter((a) => !saem.has(a.id)).map((a) => ({ ...(a.liga ? { liga: a.liga } : {}), ...(r.mudadas.find((m) => m.id === a.id) ?? a) }))
  return [...ficam, ...r.mudadas.filter((m) => !antes.some((a) => a.id === m.id))]
}

/** The contestation as the notebook keeps it: every point with its answer, and
 *  what was claimed before it. */
export function contestacaoTexto(reg: Registro, pontos: readonly Ponto[], r: Resposta, antes: readonly Afirmacao[]): string {
  const mexidas = antes.filter((a) => r.mudadas.some((m) => m.id === a.id) || r.retiradas.some((x) => x.id === a.id))
  return [
    tabela(
      [tx('Ponto'), tx('Problema'), tx('Gravidade'), tx('Resposta'), tx('Razão')],
      pontos.map((x, i) => {
        const dada = r.respostas.find((y) => y.ponto === i + 1)
        return [i + 1, `${x.alvo}: ${x.problema} ${x.pede}`, x.gravidade, dada?.decisao ?? tx('sem resposta'), dada?.razao]
      })
    ),
    '',
    ...(r.retiradas.length ? [tx`**Retiradas:** ${r.retiradas.map((x) => `${x.id}: ${x.razao}`).join('; ')}`, ''] : []),
    ...(r.semLugar?.length ? [tx`**Afirmações novas que não entraram:** a resposta acrescenta no máximo ${NOVAS_MAX}. Ficaram de fora: ${r.semLugar.join('; ')}`, ''] : []),
    ...(mexidas.length ? [tx('Versão anterior do que mudou ou saiu:'), '', afirmacoesTexto(reg, mexidas, false).replace(/^## /gm, '#### '), ''] : [])
  ].join('\n')
}

// ---------------------------------------------------------------- report

/** The reports are read by who never saw the program's identifiers. */
export const regraLeitor = (): string =>
  tx('Escreva para quem não viu os identificadores: chame categorias, proposições e teses pelo nome, e quem fala como o corpus chama ou pelo arquivo (D001.txt). Não suponha o gênero de quem fala. Não fale em maioria, proporção ou número de pessoas. O texto do trecho entra no lugar do identificador, então a frase precisa continuar correta com ele. Não repita com outras palavras o que o trecho já diz. Não mencione fichas, pedidos, etapas nem estas instruções: diga o que o corpus mostra ou não mostra. O nome e o enunciado de cada categoria ou tese já aparecem acima do texto dela: comece pelo argumento, sem repeti-los. ')

/** What is in the corpus is whole; only what it mentions may be missing. */
export const regraArquivo = (cx: Cx): string =>
  cx.pedido.source === 'codes' ? '' : tx('Os documentos do corpus estão completos: não chame nenhum deles de parcial nem fale em “trecho lido”. Falta só o que eles citam e não está entre eles. Leia cada fala com a pergunta que veio antes e com o que é dito logo depois. ')

const PROPORCAO = /\b(?:a maioria d|la mayoría de|most of the|\d+\s?%)/i

export function conferirTextos(l: Leitor, reg: Registro, textos: readonly [string, string][]): void {
  for (const [onde, texto] of textos) {
    for (const x of problemasDeCitacao(reg, texto)) l.grave(`${onde}: ${x}`)
    if (PROPORCAO.test(texto)) l.leve(tx`${onde}: não fale em proporção de pessoas ou de falas`)
  }
}

/** A text on one line, for a list item or a phrase in bold. */
export const umaLinha = (texto: string): string => texto.replace(/\s*\n\s*/g, ' ').trim()

/** A text as the reader sees it: names in place of identifiers and the
 *  corpus's words in place of citations. With the final claims given, one that
 *  left along the way is named as withdrawn: the reader will not find it. */
export function paraLeitor(cx: Cx, nomes: ReadonlyMap<string, string>, lugares: ReadonlyMap<string, string> = new Map(), finais?: readonly { id: string }[]): (texto: string) => string {
  // A name written loose in the sentence reads as part of it: it goes in quotation marks.
  const inteiros = [...new Set(nomes.values())].filter((x) => x.length >= 12).sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const soltos = inteiros.length ? new RegExp(`(?<![\\p{L}\\d“"«'‘])(?:${inteiros.join('|')})(?![\\p{L}\\d”"»'’])`, 'gu') : null
  const codigos = new Map(cx.reg.codigos.map((x) => [x.id, x.rotulo]))
  return (texto) => {
    const comNomes = texto.replace(/\{\{[^{}]*\}\}|\b(?:TF|TC|EP|P|T|C)\d+\b/g, (id) => {
      const nome = nomes.get(id) ?? codigos.get(id)
      return lugares.get(id) ?? (nome ? `“${nome}”${finais && /^P?T?\d+$/.test(id) && nomes.has(id) && !finais.some((x) => x.id === id) ? ` ${tx('(retirada ao longo da análise)')}` : ''}` : id)
    })
    const entreAspas = soltos ? comNomes.replace(soltos, (x) => `“${x}”`) : comNomes
    return comCitacoes(cx.reg, semIdentificadores(cx.reg, cx.blocos, [], entreAspas).replace(/\}\}(?=[ \t]+\p{Lu}|[ \t]*(?:\n|$))/gu, '}}.'))
      // A place written by hand reads as the ones the program writes.
      .replace(/\b(D\d{3}),? (?=(?:linhas?|líneas?|lines?) \d)/g, '$1.txt, ')
      // Two extracts of the same line leave the same place twice.
      .replace(/([^\s(]+, [^\s,;()]+ \d+(?:–\d+)?)(?:(?:, | e | y | and )\1(?![\d–]))+/g, '$1')
  }
}

/** The speaker, unless the extract already opens with the name. */
const deQuem = (reg: Registro, q: string): string => {
  const e = reg.excerto(q)
  return e?.falante && !e.texto.startsWith(`${e.falante}:`) ? `${e.falante}: ` : ''
}

/** The extracts behind a claim, in full: the reader judges the claim by them. */
export const provas = (cx: Cx, titulo: string, qs: readonly string[], nenhum: string, nota: (q: string) => string = () => ''): string[] =>
  qs.length ? [`- **${titulo}:**`, ...qs.map((q) => `  - ${deQuem(cx.reg, q)}${comCitacoes(cx.reg, `x {{${q}}}`).slice(2)}${nota(q)}`)] : [`- **${titulo}:** ${nenhum}`]

export const semFim = (t: string): string => t.trim().replace(/[.\s]+$/, '')

export function limitesComuns(cx: Cx, identificadores: number): string[] {
  return [
    tx('- A interpretação foi feita por IA e nenhuma pessoa a revisou. O programa conferiu que cada citação está no corpus, palavra por palavra; se ela sustenta o que o texto afirma, cabe a você avaliar.'),
    ...(cx.passos.isolamento === 'nenhum' ? [tx('- A mesma conversa do aplicativo fez a análise e a contestação: a independência entre elas não é garantida.')] : []),
    ...(identificadores ? [tx`- O programa encontrou ${identificadores} possível(is) nome(s) ou contato(s) neste relatório, listados em \`privacidade.json\`; confira antes de divulgar.`] : []),
    ...cx.avisos.map((x) => `- ${x}`)
  ]
}

const impressao = (texto: string): string => createHash('sha256').update(texto).digest('hex').slice(0, 16)

/** Who did each part, for the report. */
export const quemFez = (cx: Cx): string =>
  tx`- **Modelos:** análise por ${cx.passos.nomeDoModelo(cx.passos.modeloDe('principal'))}; leitura independente por ${cx.passos.nomeDoModelo(cx.passos.modeloDe('avaliador'))}`

/** What another researcher needs to run the same analysis again and compare:
 *  the question, the options, the models and prints that tell whether the
 *  corpus and the method are the same. */
export async function paraRepetir(cx: Cx, opcoes: readonly string[]): Promise<string> {
  const refeitos = Object.entries(cx.passos.feitos).filter(([, x]) => x.tentativas > 1 || x.ressalvas?.length)
  return [
    tx('## Para repetir a análise'),
    '',
    tx`- **Pergunta de pesquisa (fornecida):** ${cx.pedido.question.replace(/\s*\n\s*/g, ' ').trim()}`,
    tx`- **Contexto fornecido:** ${cx.pedido.context?.replace(/\s*\n\s*/g, ' ').trim() || '—'}`,
    ...opcoes,
    quemFez(cx),
    tx`- **Data:** ${new Date().toISOString().slice(0, 10)}. O serviço pode trocar o modelo que atende por um mesmo nome`,
    tx`- **Programa:** labiia_quali ${paths.appVersion}, que traz as instruções de cada passo`,
    tx`- **Método:** \`skill/SKILL.md\`, impressão digital ${impressao(await cx.skill.inteiro('SKILL.md'))}`,
    tx`- **Corpus${cx.anonimizado ? tx(' anonimizado') : ''}:** impressão digital de cada documento na tabela`,
    '',
    tabela([tx('Documento'), tx('Linhas'), tx('Caracteres'), tx('Impressão digital (SHA-256)')], cx.docs.map((d) => [d.arquivo, d.linhas.length, d.linhas.join('\n').length, impressao(d.linhas.join('\n'))])),
    '',
    tx('Modelos de linguagem não repetem uma resposta palavra por palavra. Com a mesma pergunta, as mesmas opções e as mesmas impressões digitais, compare o que se mantém entre duas análises, e não só o texto.'),
    '',
    ...(refeitos.length ? [tx('Passos refeitos ou aceitos com ressalva:'), '', tabela([tx('Passo'), tx('Tentativas'), tx('Ressalvas')], refeitos.map(([k, x]) => [k, x.tentativas, x.ressalvas?.join('; ')])), ''] : [])
  ].join('\n')
}

/** Every extract of the record, for the notebook, which cites them by id. */
export const excertosTexto = (reg: Registro): string => reg.excertos.map((e) => `- ${excertoTexto(reg, e.id)}`).join('\n')

/** Writes the files, looks in them for names the anonymisation may have
 *  missed and, when there are any, says so in the report. */
export async function fechar(cx: Cx, gravar: (identificadores: number) => Promise<void>): Promise<void> {
  await gravar(0)
  await auditar(cx, { subcomando: 'privacidade', saida: 'saida', output: 'privacidade.json' })
  const candidatos = (await lerJson(cx, 'privacidade.json'))?.candidatos
  if (Array.isArray(candidatos) && candidatos.length) await gravar(candidatos.length)
  await cx.passos.salvar()
}

/** The corpus whole, when it is short enough for one request. */
export function docsInteiros(cx: Cx, max = 24_000): string | null {
  const texto = cx.docs.map((d) => `### ${d.arquivo} (${tx`${d.linhas.length} linhas`})\n${d.linhas.map((l, i) => `${i + 1}: ${l}`).join('\n')}`).join('\n\n')
  return texto.length <= max ? texto : null
}

/** The opening lines of each document: enough to choose where to begin
 *  without reading the corpus before the analysis. */
export function aberturaDosDocs(cx: Cx, max = 24_000): string {
  const cada = Math.max(200, Math.floor(max / cx.docs.length))
  return cx.docs.map((d) => `### ${d.arquivo} (${tx`${d.linhas.length} linhas`})\n${d.linhas.slice(0, Math.min(12, Math.max(3, Math.ceil(d.linhas.length / 4)))).join('\n').slice(0, cada)}`).join('\n\n').slice(0, max * 2)
}

/** A document named in an answer, by its file name. */
export const docDe = (cx: Cx, texto: string): string | undefined => cx.docs.find((d) => texto.toLowerCase().includes(d.arquivo.toLowerCase().replace(/\.txt$/, '')))?.arquivo
