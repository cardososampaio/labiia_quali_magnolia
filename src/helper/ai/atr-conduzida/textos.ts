/**
 * The record and the maps as the model and the files see them.
 */
import { numeradas, type Codigo, type Registro, type Tema } from './registro'
import { cel, doc, tabela, type Cx } from './contexto'
import type { CorpusBlock } from '../blocks'

export function excertoTexto(reg: Registro, id: string): string {
  const e = reg.excerto(id)
  if (!e) return id
  const fonte = reg.fontes.find((f) => f.id === e.fonte)
  const partes = [fonte?.arquivo, e.localizador, e.falante, e.voz ? 'voz de quem mediou' : ''].filter(Boolean).join(', ')
  return `${e.id} (${partes}${e.forma === 'parafrase' ? '; paráfrase, não pode ser citada' : ''}): “${e.texto.replace(/\n/g, ' / ')}”`
}

export function codigoTexto(reg: Registro, c: Codigo, comExcertos = true): string {
  return [
    `${c.id} — ${c.rotulo}`,
    `  nota: ${c.nota}`,
    ...(comExcertos ? c.excertos.map((q) => `  ${excertoTexto(reg, q)}`) : [`  excertos: ${c.excertos.join(', ')}`])
  ].join('\n')
}

/** The active codes with their excerpts, and the excerpts no active code has. */
export function registroTexto(reg: Registro, comSoltos = false): string {
  const usados = new Set(reg.ativos.flatMap((c) => c.excertos))
  const soltos = comSoltos ? reg.excertos.filter((e) => !usados.has(e.id)) : []
  return [
    reg.ativos.map((c) => codigoTexto(reg, c)).join('\n\n'),
    ...(soltos.length ? [`Excertos sem código ativo:\n${soltos.map((e) => excertoTexto(reg, e.id)).join('\n')}`] : [])
  ].join('\n\n')
}

export function temaTexto(reg: Registro, t: Tema): string {
  const linha = (nome: string, v?: string): string[] => (v ? [`${nome}: ${v}`] : [])
  return [
    `## ${t.id} — ${t.nome}`,
    ...linha('Conceito organizador', t.conceito),
    ...linha('Este tema argumenta que', t.afirmacao),
    `Códigos: ${t.codigos.map((c) => `${c} (${reg.codigo(c)?.rotulo ?? ''})`).join('; ')}`,
    ...linha('Fronteira', t.fronteira),
    ...linha('Variação e tensão', t.variacao),
    ...linha('Aposta', t.aposta),
    ...(t.origem?.length ? [`Origem: ${t.origem.join(', ')}`] : []),
    ...(t.ancoras?.length ? [`Âncoras: ${t.ancoras.join(', ')}`] : []),
    ...(t.evidencia_decisiva?.length ? [`Evidência decisiva: ${t.evidencia_decisiva.join(', ')}`] : []),
    ...(t.tensoes.length ? [`Excertos que tensionam: ${t.tensoes.join(', ')}`] : []),
    ...linha('Busca de contraevidência', t.busca_contraevidencia)
  ].join('\n')
}

export const mapaTexto = (reg: Registro, temas: Tema[]): string => temas.map((t) => temaTexto(reg, t)).join('\n\n')

export const temasTabela = (temas: Tema[]): string =>
  tabela(
    ['ID', 'Tema', 'Conceito organizador', 'Este tema argumenta que', 'Códigos', 'Origem'],
    temas.map((t) => [t.id, t.nome, t.conceito, t.afirmacao, t.codigos.join(', '), t.origem?.join(', ')])
  )

export function codigosTabela(reg: Registro): string {
  return tabela(
    ['Código', 'Rótulo', 'Nota interpretativa', 'Excertos', 'Estado'],
    reg.codigos.map((c) => [
      c.id,
      c.rotulo,
      c.nota,
      c.excertos.join(', '),
      c.estado === 'fundido' ? `fundido em ${c.destino}: ${c.justificativa}` : c.justificativa ? `${c.estado}: ${c.justificativa}` : c.estado
    ])
  )
}

export function blocoTexto(cx: Cx, b: CorpusBlock): string {
  return `### Bloco ${b.bloco} (${b.arquivo}, linhas ${b.linha_inicio}–${b.linha_fim})\n${numeradas(doc(cx, b.arquivo), b.linha_inicio, b.linha_fim)}`
}
export const corpusTexto = (cx: Cx, blocos = cx.blocos): string => blocos.map((b) => blocoTexto(cx, b)).join('\n\n')

export const fontesTabela = (cx: Cx): string =>
  tabela(
    ['ID', 'Fonte', 'Estatuto', 'Linhas', 'Blocos'],
    cx.reg.fontes.map((f) => [f.id, f.arquivo, f.estatuto, doc(cx, f.arquivo).linhas.length, cx.blocos.filter((b) => b.arquivo === f.arquivo).map((b) => b.bloco).join(', ')])
  )

export { cel }
