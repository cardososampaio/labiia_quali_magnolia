/**
 * F6: the report and the audit dossier.
 *
 * In the report the model writes the argument and names the excerpts by id
 * (`{{Q012}}`, or `{{Q012|a part of it}}`); the program puts in the corpus's
 * text and its place. So an invented quotation has no way into the report.
 * The dossier is made by the program from what happened; the model writes in
 * it only its answers to the audits.
 */
import { lugar, tx } from '../idioma'
import { normalized } from '../near-match'
import { partes, REF, sistema, tabela, temContexto, type Cx } from './contexto'
import type { F5 } from './finais'
import { registroCabe } from './codificacao'
import { arr, Leitor, n, obj, s, um } from './leitor'
import type { Integridade } from './registro-arquivos'
import type { Registro } from './registro'
import { mapaTexto } from './textos'
import { esquemaCorrecao, lerCorrecao, type Alcance, type Correcao } from './mudancas'

export const REFERENCIA = /\{\{\s*(Q\d+)\s*(?:\|([^{}]*))?\}\}/g

/** The words of the excerpt a quotation asks for, as they are in the corpus.
 *  A capital letter or a final point put in to fit the sentence is not a
 *  different quotation: what goes to the report is always the corpus. */
function parteDe(texto: string, parte: string): string | null {
  const inteiro = normalized(texto)
  const p = normalized(parte).text.trim().replace(/^(?:\.{3}|…)\s*|\s*(?:\.{3}|…|[.,;:])$/g, '').toLowerCase()
  const baixo = inteiro.text.toLowerCase()
  if (!p || baixo.length !== inteiro.text.length) return null
  const i = baixo.indexOf(p)
  return i < 0 ? null : texto.slice(inteiro.at[i]!, inteiro.at[i + p.length - 1]! + 1)
}

/** What is wrong with the quotations of a text, or an empty list. */
export function problemasDeCitacao(reg: Registro, texto: string): string[] {
  const out: string[] = []
  for (const m of texto.matchAll(REFERENCIA)) {
    const e = reg.excerto(m[1]!)
    if (!e) out.push(tx`${m[1]} não existe no registro`)
    else if (e.forma !== 'literal') out.push(tx`${m[1]} é paráfrase e não pode ser citada`)
    else if (m[2]?.trim() && !parteDe(e.texto, m[2])) out.push(tx`o trecho “${m[2].trim().slice(0, 80)}” não está em ${m[1]}`)
  }
  const resto = texto.replace(REFERENCIA, ' ')
  if (/\{\{|\}\}/.test(resto)) out.push(tx('há uma referência a excerto mal escrita: use {{Q012}} ou {{Q012|trecho}}'))
  const literais = reg.excertos.filter((e) => e.forma === 'literal').map((e) => normalized(e.texto).text.toLowerCase())
  for (const m of resto.matchAll(/[“"«]([^“”"«»]{12,}?)[”"»]/g)) {
    const t = normalized(m[1]!).text.trim().toLowerCase().replace(/[.,;:]$/, '')
    if (t.split(/\s+/).length >= 5 && !literais.some((l) => l.includes(t))) out.push(tx`“${m[1]!.slice(0, 80)}” está entre aspas e não é um excerto literal: cite pelo identificador ou tire as aspas`)
  }
  return out
}

/** Puts the excerpts' text in place of their ids. Alone in its paragraph, an
 *  excerpt becomes a block quotation. */
export function comCitacoes(reg: Registro, texto: string): string {
  const citar = (id: string, parte?: string): string => {
    const e = reg.excerto(id)
    if (!e) return id
    let t = e.texto
    if (parte?.trim()) {
      t = parteDe(e.texto, parte) ?? t
    }
    return `“${t.replace(/\s*\n\s*/g, ' ')}” (${reg.fontes.find((f) => f.id === e.fonte)?.arquivo}, ${lugar(e.localizador)})`
  }
  return texto
    .split(/\n{2,}/)
    .map((par) => {
      const so = /^\s*(?:>\s*)?["“]?\{\{\s*(Q\d+)\s*(?:\|([^{}]*))?\}\}["”]?\.?\s*$/.exec(par)
      if (so) return `> ${citar(so[1]!, so[2])}`
      return par.replace(/["“]?\{\{\s*(Q\d+)\s*(?:\|([^{}]*))?\}\}["”]?/g, (_t, id: string, parte?: string) => citar(id, parte))
    })
    .join('\n\n')
}

export interface Relatorio {
  /** Every free text of the report, by field. */
  textos: Record<string, string>
}

const secoes = (): [campo: string, titulo: string, descricao: string, min: number][] => [
  ['resumo', tx('Resumo'), tx('Pergunta, corpus, delineamento, resposta central e temas, em um parágrafo.'), 200],
  ['pergunta_e_corpus', tx('1. Pergunta e corpus'), tx('Contexto necessário, o que é o corpus, o estatuto das fontes e o que isso permite afirmar.'), 150],
  ['como_foi_feita', tx('2. Como a análise foi feita'), tx('Um ou dois parágrafos: posição epistemológica, eixos, lente, o que mudou durante o processo, papel da IA e ausência de validação humana. Diga o que aconteceu, não as instruções do método.'), 200],
  ['resposta_geral', tx('4. Resposta geral'), tx('A resposta à pergunta antes dos temas, em um ou dois parágrafos.'), 200],
  ['relacoes', tx('6. Relações entre os temas'), tx('Como os temas agem uns sobre os outros e o que o conjunto mostra que nenhum mostra sozinho.'), 100],
  ['limites', tx('8. O que esta análise não pode afirmar'), tx('Sobre populações além do corpus; causas e mecanismos; estatuto das fontes e modo de coleta; cobertura, perfil de execução e falta de validação humana; interpretações alternativas que continuam plausíveis.'), 200],
  ['conclusao', tx('9. Conclusão'), tx('Proporcional ao corpus: o que se construiu e o que fica aberto.'), 100]
]

export const regraCitar = () => tx('Cite os excertos só pelo identificador: {{Q012}} para o excerto inteiro, ou {{Q012|trecho}} para uma parte contínua dele. O programa põe o texto, as aspas, a fonte e a linha. ' +
  'Nunca digite uma fala entre aspas. Excerto longo fica sozinho em um parágrafo; o parágrafo seguinte diz o que ele faz.')

export async function relatar(cx: Cx, f0: string, f5: F5, efeito: string): Promise<Relatorio> {
  const reg = cx.reg
  const finais = reg.temasDe('final')
  const passaportes = f5.passaportes
    .map((p) => tx`${p.tema}\n- âncoras: ${p.ancoras.map((a) => `${a.excerto} (${a.afirmacao} ${a.faz})`).join('; ')}\n- rival mais forte: ${p.rival}\n- resíduo: ${p.residuo}\n- incerteza: ${p.incerteza}`)
    .join('\n\n')
  return cx.passos.pedir<Relatorio>({
    chave: 'F6.relatorio',
    porItem: { temas: ['tema'] },
    quem: 'principal',
    funcao: 'relatorio',
    fase: 'F6',
    sistema: await sistema(cx, 'principal', [
      ['SKILL.md', 'F6'],
      [`${REF}evidencias-e-relato.md`, '5. Relatório'],
      [`${REF}evidencias-e-relato.md`, '7. Sobrealegação'],
      [`${REF}rubrica-e-ancoras.md`, 'F6'],
      [`${REF}rubrica-e-ancoras.md`, 'Parágrafo de relatório'],
      [`${REF}fundamentos-atr.md`, '5. Linguagem']
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('Escreva o relatório analítico para quem vai ler a pesquisa. Ele é o lugar em que a análise acontece por escrito: um argumento por tema, com o movimento afirmação, excerto, o que o excerto faz, variação ou tensão, resposta à pergunta, repetido quantas vezes o argumento pedir. ' +
          'Nenhum excerto fica sem comentário; nenhum tema se apoia em um excerto só. Use a primeira pessoa de quem constrói a interpretação. ') +
          tx`${regraCitar()} No texto, chame os temas pelo nome, não pelo identificador, e não fale de portões, registros ou identificadores: isso fica no dossiê.`
      ],
      [tx('Pergunta de pesquisa'), cx.pedido.question],
      [tx('Contexto dado pelo pesquisador'), temContexto(cx)],
      [tx('Constituição analítica (F0)'), f0],
      [tx('Temas finais'), mapaTexto(reg, finais)],
      [tx('Narrativa integradora'), f5.narrativa],
      [tx('Passaportes'), passaportes],
      [tx('O que a contestação mudou'), efeito],
      [tx('Material que nenhum tema representa'), reg.naoRepresentados.map((x) => `- ${x.excerto}: ${x.tratamento}`).join('\n')],
      [tx('Registro de evidências'), registroCabe(cx, 'principal', reg, f0.length + passaportes.length + 80_000)]
    ),
    campos: obj({
      titulo: s(tx('Título que afirma algo sobre o que a análise construiu.')),
      ...Object.fromEntries(secoes().map(([k, , d]) => [k, s(d)])),
      temas: arr(obj({ tema: um(finais.map((t) => t.id), tx('Só o ID do tema final.')), relacao: s(tx('Relação com os demais temas, em uma frase, para a visão sinóptica.')), texto: s(tx('O argumento do tema, completo, em parágrafos.')) }), tx('Na ordem em que a narrativa pede.'))
    }),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const textos: Record<string, string> = { titulo: l.texto('titulo', 10) }
      for (const [k, , , min] of secoes()) textos[k] = l.texto(k, min)
      const ordem: string[] = []
      for (const t of l.lista('temas', 1)) {
        const id = t.tema('tema', finais)
        if (!finais.some((x) => x.id === id)) {
          t.grave(tx`tema desconhecido: ${id}`)
          continue
        }
        ordem.push(id)
        textos[`relacao_${id}`] = t.texto('relacao', 10)
        const texto = t.texto('texto', 600)
        textos[`tema_${id}`] = texto
        const citados = new Set([...texto.matchAll(REFERENCIA)].map((m) => m[1]))
        const possiveis = [...reg.sustentam(reg.tema(id)!)].filter((q) => reg.literal(q)).length
        if (!citados.size) t.grave(tx`o argumento de ${id} não cita nenhum excerto`)
        else if (citados.size < 2 && possiveis > 1) t.leve(tx`o argumento de ${id} se apoia em um excerto só`)
      }
      for (const t of finais) if (!ordem.includes(t.id)) l.grave(tx`falta o argumento de ${t.id}`)
      for (const [k, texto] of Object.entries(textos)) for (const x of problemasDeCitacao(reg, texto)) l.grave(`${k}: ${x}`)
      textos.ordem = ordem.join(',')
      return { textos }
    },
    atividade: { kind: 'guided', step: 'report' }
  })
}

export function relatorioTexto(cx: Cx, r: Relatorio, estatuto: string): string {
  const reg = cx.reg
  const t = (k: string): string => comCitacoes(reg, r.textos[k] ?? '')
  const ordem = [...(r.textos.ordem ?? '').split(',').filter((id) => reg.tema(id)), ...reg.temasDe('final').map((x) => x.id).filter((id) => !(r.textos.ordem ?? '').split(',').includes(id))]
  const secao = (k: string): string[] => [`## ${secoes().find(([c]) => c === k)![1]}`, '', t(k), '']
  return [
    `# ${r.textos.titulo}`,
    '',
    tx`**Estatuto:** ${estatuto}`,
    '',
    ...secao('resumo'),
    ...secao('pergunta_e_corpus'),
    ...secao('como_foi_feita'),
    tx('## 3. Visão sinóptica'),
    '',
    tabela([tx('Tema'), tx('Conceito organizador'), tx('Relação com os demais')], ordem.map((id) => [reg.tema(id)!.nome, reg.tema(id)!.conceito, r.textos[`relacao_${id}`]])),
    '',
    ...secao('resposta_geral'),
    tx('## 5. Temas'),
    '',
    ...ordem.flatMap((id) => [`### ${reg.tema(id)!.nome}`, '', t(`tema_${id}`), '']),
    ...secao('relacoes'),
    tx('## 7. Diálogo com a literatura'),
    '',
    tx('Esta análise foi feita sem literatura; o diálogo com outros estudos ficou por fazer.'),
    '',
    ...secao('limites'),
    ...secao('conclusao')
  ].join('\n')
}

/** The report's texts a correction may change, with their quotations checked
 *  the same way as when they were written. */
export function alcanceRelatorio(cx: Cx, r: Relatorio): Alcance {
  const { ordem: _ordem, ...textos } = r.textos
  return { textos, codigos: false, temas: [], novos: false, origens: null, conferir: (_campo, valor) => problemasDeCitacao(cx.reg, valor) }
}
export function aplicarRelatorio(r: Relatorio, a: Alcance): void {
  Object.assign(r.textos, a.textos)
}

// ---------------------------------------------------------------- closing

export interface Item {
  onde: string
  termo: string
  frase: string
  classe: string
}
export interface Fechamento {
  correcao: Correcao
  alertas: { item: string; resposta: string; mudanca: string }[]
  sobre: { resposta: string; razao: string }[]
  aberto: string
}

/** The answers the audits ask for, and the last changes to the report. */
export async function fechar(cx: Cx, a: Alcance, integ: Integridade, sobre: Item[], relatorio: string): Promise<Fechamento> {
  const alertas = [...integ.erros, ...integ.alertas]
  return cx.passos.pedir<Fechamento>({
    chave: 'F6.fechamento',
    quem: 'principal',
    funcao: 'fechamento',
    fase: 'F6',
    sistema: await sistema(cx, 'principal', [
      [`${REF}evidencias-e-relato.md`, '5. Relatório'],
      [`${REF}evidencias-e-relato.md`, '7. Sobrealegação']
    ]),
    texto: partes(
      [
        tx('O que fazer'),
        tx('O programa auditou o relatório. Responda a cada alerta e a cada item de sobrealegação, e proponha as mudanças de texto que eles pedem. ' +
          'Restringir quer dizer limitar a afirmação ao corpus analisado; cortar quer dizer tirar. Se responder restringir ou cortar, a mudança tem de estar em mudancas, com o texto novo inteiro do campo. ') +
          tx`Termo usado para recusar (“não busquei saturação”) é uso legítimo: manter. ${regraCitar()}`
      ],
      [tx('Alertas do auditor'), alertas.map((x, i) => `${i + 1}. ${x.codigo} ${x.mensagem}${x.ref ? ` (${x.ref})` : ''}`).join('\n') || tx('Nenhum.')],
      [tx('Itens de sobrealegação'), sobre.map((x, i) => `${i + 1}. ${x.classe}, “${x.termo}”: ${x.frase}`).join('\n') || tx('Nenhum.')],
      [tx('Relatório como o leitor o vê'), relatorio],
      [tx('Textos que podem mudar'), Object.entries(a.textos).map(([k, v]) => `## ${k}\n${v}`).join('\n\n')]
    ),
    campos: obj(
      {
        ...(esquemaCorrecao(a).properties as Record<string, ReturnType<typeof s>>),
        alertas: arr(obj({ item: n(), resposta: s(tx('O que o alerta mostra e por que o texto fica ou muda.')), mudanca: s(tx('O que mudou; “nenhuma” se nada.')) })),
        sobrealegacao: arr(obj({ item: n(), resposta: um(['manter', 'restringir', 'cortar']), razao: s() })),
        em_aberto: s(tx('O que fica em aberto e que um pesquisador deveria conferir primeiro.'))
      },
      ['recusadas']
    ),
    ler: (v, p) => {
      const l = Leitor.de(v, p)
      const correcao = lerCorrecao(l, cx.reg, a)
      const respostas = l.lista('alertas').map((x) => ({ i: x.numero('item'), resposta: x.texto('resposta', 10), mudanca: x.opcional('mudanca') }))
      const itens = l.lista('sobrealegacao').map((x) => ({ i: x.numero('item'), resposta: x.umDe('resposta', ['manter', 'restringir', 'cortar'] as const), razao: x.texto('razao', 5) }))
      const semA = alertas.map((_, i) => i + 1).filter((i) => !respostas.some((x) => x.i === i))
      if (semA.length) l.grave(tx`alertas sem resposta: ${semA.join(', ')}`)
      const semS = sobre.map((_, i) => i + 1).filter((i) => !itens.some((x) => x.i === i))
      if (semS.length) l.grave(tx`itens de sobrealegação sem resposta: ${semS.join(', ')}`)
      if (itens.some((x) => x.resposta !== 'manter') && !correcao.mudancas.length) l.grave(tx('há itens a restringir ou cortar sem a mudança de texto correspondente'))
      return {
        correcao,
        alertas: alertas.map((x, i) => {
          const r = respostas.find((y) => y.i === i + 1)
          return { item: `${x.codigo} ${x.mensagem}`, resposta: r?.resposta ?? '', mudanca: r?.mudanca ?? '' }
        }),
        sobre: sobre.map((_, i) => {
          const r = itens.find((y) => y.i === i + 1)
          return { resposta: r?.resposta ?? '', razao: r?.razao ?? '' }
        }),
        aberto: l.texto('em_aberto', 20)
      }
    },
    atividade: { kind: 'guided', step: 'close' }
  })
}
