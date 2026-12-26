/**
 * The codes of a large study, placed in the themes a part at a time.
 *
 * One answer cannot say where each of thousands of codes goes: the model
 * leaves most of them out, and the analysis stopped there. The analyst builds
 * the themes with the whole record in view and names the codes that define
 * each one; then every code left is judged, with its excerpts, against the
 * finished themes.
 */
import { tx } from '../idioma'
import { partes, REF, sistema, type Cx } from './contexto'
import { arr, Leitor, obj, s } from './leitor'
import type { TemaProposto } from './mudancas'
import { juntos } from './pedido'
import type { Codigo, Registro } from './registro'
import { esquecidos, semDestino } from './temas'
import { codigoTexto } from './textos'

/** From this many active codes on, one answer no longer places them all. */
export const EM_LOTES_DESDE = 400
const LOTE = 120
/** No theme. A label like the others, so it is the same in every language. */
const NENHUM = 'T0'

export const emLotes = (reg: Registro): boolean => reg.ativos.length >= EM_LOTES_DESDE

/** What the step that builds the themes is told in a large study. */
export const avisoLotes = (reg: Registro): string =>
  emLotes(reg)
    ? tx`\n\nSão ${reg.ativos.length} códigos. Em cada tema, liste só os que melhor o definem, no máximo 30. Não é preciso falar dos demais nem justificar a ausência deles: depois desta etapa, o programa pergunta, em partes, em que tema cada um entra.`
    : ''

function lotesDe(cx: Cx, quem: 'principal' | 'rival', reg: Registro, codigos: Codigo[]): string[][] {
  const max = cx.passos.cabem(quem) / 2
  const lotes: string[][] = []
  let tamanho = 0
  for (const c of codigos) {
    const t = codigoTexto(reg, c)
    const atual = lotes.at(-1)
    if (atual && atual.length < LOTE && tamanho + t.length <= max) {
      atual.push(t)
      tamanho += t.length
    } else {
      lotes.push([t])
      tamanho = t.length
    }
  }
  return lotes
}

/** Places in `temas`, or in `fora` with a reason, every active code that is in
 *  neither. `chave` is the step that built the themes. */
export async function distribuir(cx: Cx, quem: 'principal' | 'rival', reg: Registro, chave: string, fase: string, temas: TemaProposto[], fora: { codigo: string; razao: string }[]): Promise<void> {
  if (!emLotes(reg)) return
  const ditos = new Set([...temas.flatMap((t) => t.codigos), ...fora.map((x) => x.codigo)])
  const faltam = reg.ativos.filter((c) => !ditos.has(c.id))
  if (!faltam.length) return
  if (quem === 'principal') {
    const aviso = tx('Com tantos códigos, o analista construiu os temas com o registro inteiro à vista, disse quais códigos melhor definem cada um e depois distribuiu os demais em partes, com os temas já prontos.')
    if (!cx.avisos.includes(aviso)) cx.avisos.push(aviso)
  }
  const nomes = temas.map((t, i) => tx`## T${i + 1} — ${t.nome}\nConceito organizador: ${t.conceito}\nEste tema argumenta que ${t.afirmacao || t.conceito}\nFronteira: ${t.fronteira}`).join('\n\n')
  const instrucoes = await sistema(cx, quem, [
    [`${REF}fundamentos-atr.md`, 'Tema'],
    [`${REF}qualidade-analitica.md`, '3. Temas']
  ])
  const lotes = lotesDe(cx, quem, reg, faltam)
  const conta = { feitos: 0 }
  const respostas = await juntos(
    lotes.map((textos, i) => async () => {
      const ids = textos.map((t) => t.slice(0, t.indexOf(' ')))
      const r = await cx.passos.pedir<{ codigo: string; tema: string; razao: string }[]>({
        chave: `${chave}.lote.${i + 1}`,
        quem,
        funcao: quem === 'rival' ? 'rival' : 'temas',
        fase,
        porItem: { codigos: ['codigo'] },
        sistema: instrucoes,
        texto: partes(
          [
            tx('O que fazer'),
            tx('Os temas abaixo já estão construídos. Diga em qual deles cada código entra, pelo conceito organizador e pela fronteira do tema, e não pela semelhança de palavras. ' +
              'Leia os excertos do código antes de decidir. Se ele não sustenta nenhum tema, use T0 e diga por quê: forçar um código em um tema enfraquece os dois. Responda sobre todos os códigos da lista.')
          ],
          [tx('Pergunta de pesquisa'), cx.pedido.question],
          [tx('Temas'), nomes],
          [tx('Códigos a distribuir'), textos.join('\n\n')]
        ),
        campos: obj({
          codigos: arr(obj({ codigo: s(), tema: s(tx('Só o rótulo do tema, como T1; T0 quando não entra em nenhum.')), razao: s(tx('Só quando o tema é T0: por que o código fica fora. Vazio nos demais.')) }))
        }),
        ler: (v, p) => {
          const l = Leitor.de(v, p)
          const lidos = new Map<string, { codigo: string; tema: string; razao: string }>()
          for (const x of l.itens('codigos', 1, (m) => ({ codigo: m.id('codigo'), tema: m.id('tema'), razao: m.opcional('razao') }))) {
            if (!ids.includes(x.codigo)) continue
            if (x.tema === NENHUM || temas.some((_t, k) => `T${k + 1}` === x.tema)) lidos.set(x.codigo, x)
          }
          const semResposta = ids.filter((id) => !lidos.has(id))
          for (const x of esquecidos(l, ids.length, semResposta, tx`códigos sem resposta: ${semResposta.join(', ')}`, semDestino())) lidos.set(x.codigo, { ...x, tema: NENHUM })
          return [...lidos.values()]
        },
        atividade: { kind: 'guided', step: 'themes', count: { done: conta.feitos, total: lotes.length } }
      })
      conta.feitos++
      return r
    })
  )
  for (const x of respostas.flat()) {
    const tema = temas[Number(x.tema.slice(1)) - 1]
    if (tema) tema.codigos.push(x.codigo)
    else fora.push({ codigo: x.codigo, razao: x.razao || tx('não sustenta nenhum dos temas construídos') })
  }
}
