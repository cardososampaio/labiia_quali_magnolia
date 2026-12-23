/**
 * Corrections as a list of changes the program applies. The model says which
 * field of which code, theme or text changes and why; the program checks each
 * change, applies it and records what was there before. So the file of
 * corrections shows what changed, not what the model says it changed.
 */
import { tv, tx } from '../idioma'
import { arr, idExcerto, obj, s, semForma, type Leitor, type Schema } from './leitor'
import type { Registro, Tema } from './registro'

export interface TemaProposto {
  nome: string
  conceito: string
  afirmacao: string
  codigos: string[]
  fronteira: string
  variacao: string
  aposta: string
  origem: string[]
  tensoes: string[]
}

export const temaCampos = (): Record<string, Schema> => ({
  nome: s(tx('Nome que afirma algo; não nomeia um assunto.')),
  conceito: s(tx('Conceito organizador central: a ideia que explica por que estes excertos estão juntos.')),
  afirmacao: s(tx('Completa “este tema argumenta que…”. Precisa poder ser falsa.')),
  codigos: arr(s(), tx('IDs dos códigos ativos do tema.')),
  fronteira: s(tx('O que não pertence ao tema, o vizinho mais próximo e a diferença decisiva.')),
  variacao: s(tx('Variações internas e a tensão mais forte: o caso que complica.')),
  excertos_tensao: arr(s(idExcerto()), tx('IDs dos excertos que tensionam o tema; vazio se nenhum.')),
  aposta: s(tx('O que precisa ser verdade no corpus para o tema se sustentar.'))
})

/** Ids that may be used, without repetition. The others are pointed out and
 *  left out; it is serious only when fewer than `min` remain. */
function validos(l: Leitor, k: string, min: number, ids: string[], usar: (id: string) => string | { problema: string }): string[] {
  const out = new Set<string>()
  for (const id of ids) {
    const x = usar(id)
    if (typeof x === 'string') out.add(x)
    else l.leve(x.problema)
  }
  if (ids.length >= min && out.size < min) l.grave(tx`${k}: nenhum dos identificadores pode ser usado`)
  return [...out]
}

export function lerCodigos(l: Leitor, reg: Registro, k: string, min: number): string[] {
  // A merged code stands for the one that received it. One that was divided or
  // refused is left out without asking again: the steps that build a map also
  // check that every active code has a place, so nothing is lost with it.
  const ids = l.ids(k, min)
  const ativos = ids.map((id) => reg.destinoFinal(id)?.id).filter((x): x is string => !!x)
  if (ids.length >= min && ativos.length < min) l.grave(tx`${k}: nenhum destes é um código ativo: ${ids.join(', ')}`)
  return [...new Set(ativos)]
}
export function lerExcertos(l: Leitor, reg: Registro, k: string, min = 0, soLiteral = false): string[] {
  return validos(l, k, min, l.textos(k, min).map((t) => reg.excertoEm(t)), (id) => {
    if (!reg.excerto(id)) return { problema: tx`${id} não existe no registro de excertos` }
    if (soLiteral && !reg.literal(id)) return { problema: tx`${id} é paráfrase: não serve de âncora nem de evidência decisiva` }
    return id
  })
}

/** The claim without the words that introduce it: the files write “este tema
 *  argumenta que” themselves, and models tend to repeat them. */
export function semAbertura(afirmacao: string): string {
  const t = afirmacao.replace(/^\s*[“"]?este tema argumenta(?: que)?:?\s*/i, '')
  return t.length >= 20 ? t : afirmacao
}

export function lerTema(l: Leitor, reg: Registro, origens: readonly string[] | null): TemaProposto {
  // Themes that come from a final theme come from the candidates it came from.
  const origem = origens ? [...new Set(l.ids('origem').flatMap((o) => (origens.includes(o) ? [o] : (reg.tema(o)?.origem ?? [o]))))] : []
  for (const o of origem) if (!origens!.includes(o)) l.grave(tx`origem ${o} não é um tema candidato`)
  return {
    nome: l.texto('nome', 4),
    conceito: l.texto('conceito', 20),
    afirmacao: semAbertura(l.texto('afirmacao', 30)),
    codigos: lerCodigos(l, reg, 'codigos', 1),
    fronteira: l.texto('fronteira', 20),
    variacao: l.texto('variacao', 20),
    aposta: l.texto('aposta', 20),
    origem,
    tensoes: lerExcertos(l, reg, 'excertos_tensao')
  }
}

export interface Mudanca {
  alvo: string
  campo: string
  valor: string
  valores: string[]
  motivo: string
}
export interface Correcao {
  mudancas: Mudanca[]
  temasNovos: TemaProposto[]
  recusadas: { problema: string; razao: string }[]
}

const CAMPOS_CODIGO = ['rotulo', 'nota', 'excertos', 'recusar', 'residuo', 'fundir_em'] as const
const TEXTO_TEMA = ['nome', 'conceito', 'afirmacao', 'fronteira', 'variacao', 'aposta', 'busca_contraevidencia'] as const
const LISTA_TEMA = ['codigos', 'tensoes', 'ancoras', 'evidencia_decisiva'] as const

export interface Alcance {
  /** The free texts of the phase that may change, by field name. */
  textos: Record<string, string>
  codigos: boolean
  temas: Tema[]
  /** New themes may be proposed (rebuilding or dividing one). */
  novos: boolean
  origens: readonly string[] | null
  /** What is wrong with a new text of a field, or an empty list. */
  conferir?: (campo: string, valor: string) => string[]
}

export function esquemaCorrecao(a: Alcance): Schema {
  const alvos = [
    Object.keys(a.textos).length ? tx`"texto" (campo: ${Object.keys(a.textos).join(', ')})` : '',
    a.codigos ? tx`um código, como "C012" (campo: ${CAMPOS_CODIGO.join(', ')})` : '',
    a.temas.length ? tx`um tema, como "${a.temas[0]!.id}" (campo: ${[...TEXTO_TEMA, ...LISTA_TEMA].join(', ')} ou retirar)` : ''
  ].filter(Boolean)
  return obj(
    {
      mudancas: arr(
        obj(
          {
            alvo: s(tx`O que muda: ${alvos.join('; ')}.`),
            campo: s(tx('O campo que muda.')),
            valor: s(tx('O texto novo inteiro do campo. Em recusar, residuo e retirar, repita o motivo; em fundir_em, o ID do código de destino.')),
            valores: arr(s(), tx('A lista nova inteira, nos campos que são listas de IDs.')),
            motivo: s(tx('Por que mudar.'))
          },
          ['valor', 'valores']
        )
      ),
      ...(a.novos ? { temas_novos: arr(obj({ ...temaCampos(), ...(a.origens ? { origem: arr(s()) } : {}) }), tx('Temas reconstruídos ou nascidos de divisão; vazio se nenhum.')) } : {}),
      recusadas: arr(obj({ problema: s(), razao: s(tx('Por que o texto fica como está, com evidência.')) }), tx('Problemas apontados que não levam a mudança.'))
    },
    ['temas_novos', 'recusadas']
  )
}

/** Names models give to fields that have another name here. */
const OUTROS_NOMES: Record<string, string> = { excertos_tensao: 'tensoes', contraevidencia: 'tensoes', conceito_organizador: 'conceito' }

/** What a change is about. A text named directly, or by the theme it is
 *  about, is the same as `texto` with its field. */
function destino(m: Leitor, reg: Registro, a: Alcance): { alvo: string; campo: string } {
  const escrito = m.texto('alvo')
  const alvo = m.id('alvo')
  const campo = m.texto('campo')
  if (alvo === 'texto' || (a.codigos && reg.codigo(alvo)) || a.temas.some((t) => t.id === alvo)) return { alvo, campo: alvo === 'texto' ? campo : (OUTROS_NOMES[campo] ?? campo) }
  const nome = [campo, escrito, `${campo === 'relacao' ? 'relacao' : 'tema'}_${alvo}`].find((k) => Object.hasOwn(a.textos, k))
  return nome ? { alvo: 'texto', campo: nome } : { alvo, campo }
}

export function lerCorrecao(l: Leitor, reg: Registro, a: Alcance): Correcao {
  const mudancas = l.itens('mudancas', 0, (m): Mudanca => {
    const { alvo, campo } = destino(m, reg, a)
    const motivo = m.texto('motivo', 10)
    const valor = campo === 'fundir_em' ? m.idOpcional('valor') : m.opcional('valor')
    let valores = m.textos('valores')
    const precisaTexto = (min = 3): void => {
      if (valor.length < min) m.grave(tx`falta valor para ${alvo}.${campo}`)
    }
    if (alvo === 'texto') {
      if (!Object.hasOwn(a.textos, campo)) m.grave(tx`campo de texto desconhecido: ${campo}`)
      precisaTexto()
      for (const x of a.conferir?.(campo, valor) ?? []) m.grave(x)
    } else if (a.codigos && reg.codigo(alvo)) {
      if (!(CAMPOS_CODIGO as readonly string[]).includes(campo)) m.grave(tx`campo de código desconhecido: ${campo}`)
      if (campo === 'rotulo' || campo === 'nota') precisaTexto()
      if (campo === 'excertos') valores = lerExcertos(m, reg, 'valores', 1)
      if (campo === 'fundir_em' && (reg.destinoFinal(valor) === undefined || reg.destinoFinal(valor)!.id === alvo)) m.grave(tx`fundir_em: ${valor || tv('(vazio)')} não é outro código ativo`)
    } else if (a.temas.some((t) => t.id === alvo)) {
      if ((TEXTO_TEMA as readonly string[]).includes(campo)) precisaTexto()
      else if (campo === 'codigos') valores = lerCodigos(m, reg, 'valores', 1)
      else if (campo === 'tensoes') valores = lerExcertos(m, reg, 'valores')
      else if (campo === 'ancoras' || campo === 'evidencia_decisiva') valores = lerExcertos(m, reg, 'valores', 1, true)
      else if (campo !== 'retirar') m.grave(tx`campo de tema desconhecido: ${campo}`)
    } else m.grave(tx`alvo desconhecido: ${alvo}`)
    return { alvo, campo, valor, valores, motivo }
  })
  const temasNovos = a.novos ? l.lista('temas_novos').map((t) => lerTema(t, reg, a.origens)) : []
  const retirados = new Set(mudancas.filter((m) => m.campo === 'retirar').map((m) => m.alvo))
  if (a.temas.length && !temasNovos.length && a.temas.every((t) => retirados.has(t.id))) l.grave(tx('as mudanças retiram todos os temas'))
  return {
    mudancas,
    temasNovos,
    recusadas: l.itens('recusadas', 0, (r) => ({ problema: r.texto('problema'), razao: r.texto('razao') }))
  }
}

export interface Aplicada {
  onde: string
  antes: string
  depois: string
  motivo: string
}

/** Takes a theme out of the map. The corrections file keeps what it was. */
export function retirarTema(reg: Registro, t: Tema): void {
  reg.temas = reg.temas.filter((x) => x !== t)
}

const mesmosCodigos = (a: readonly string[], b: readonly string[]): boolean => a.length > 0 && a.length === b.length && a.every((x) => b.includes(x))

/** Themes of one map with the same name: the reader could not tell them apart. */
export function semRepetir(l: Leitor, temas: { nome: string }[]): void {
  const vistos = new Set<string>()
  for (const t of temas) {
    if (vistos.has(semForma(t.nome))) l.grave(tx`há dois temas com o nome “${t.nome}”: junte-os ou diferencie-os`)
    vistos.add(semForma(t.nome))
  }
}

export function aplicar(reg: Registro, a: Alcance, c: Correcao, novoTema: (t: TemaProposto) => Tema): { feitas: Aplicada[]; retirados: string[] } {
  const feitas: Aplicada[] = []
  const retirados: string[] = []
  const nota = (onde: string, antes: string, depois: string, motivo: string): void => {
    if (antes !== depois) feitas.push({ onde, antes, depois, motivo })
  }
  for (const m of c.mudancas) {
    const onde = `${m.alvo}: ${tv(m.campo)}`
    if (m.alvo === 'texto') {
      nota(tv(m.campo), a.textos[m.campo]!, m.valor, m.motivo)
      a.textos[m.campo] = m.valor
      continue
    }
    const codigo = a.codigos ? reg.codigo(m.alvo) : undefined
    if (codigo) {
      if (m.campo === 'rotulo' || m.campo === 'nota') {
        nota(onde, codigo[m.campo], m.valor, m.motivo)
        codigo[m.campo] = m.valor
      } else if (m.campo === 'excertos') {
        nota(onde, codigo.excertos.join(', '), m.valores.join(', '), m.motivo)
        codigo.excertos = [...new Set(m.valores)]
      } else if (m.campo === 'fundir_em') {
        const destino = reg.destinoFinal(m.valor)
        if (!destino || destino.id === codigo.id || codigo.estado !== 'ativo') continue
        nota(onde, 'ativo', tx`fundido em ${destino.id}`, m.motivo)
        reg.fundir(codigo.id, destino.id, m.motivo)
        trocarCodigo(reg, codigo.id, destino.id)
      } else {
        const estado = m.campo === 'recusar' ? 'recusado' : 'residuo'
        nota(onde, codigo.estado, estado, m.motivo)
        codigo.estado = estado
        codigo.justificativa = m.motivo
        trocarCodigo(reg, codigo.id, null)
      }
      continue
    }
    const tema = a.temas.find((t) => t.id === m.alvo)
    if (!tema) continue
    if (m.campo === 'retirar') {
      nota(onde, tema.nome, tx('retirado do mapa'), m.motivo)
      retirados.push(tema.id)
      retirarTema(reg, tema)
    } else if ((LISTA_TEMA as readonly string[]).includes(m.campo)) {
      const k = m.campo as (typeof LISTA_TEMA)[number]
      const novos = k === 'codigos' ? m.valores.map((id) => reg.destinoFinal(id)?.id).filter((x): x is string => !!x) : m.valores
      nota(onde, (tema[k] ?? []).join(', '), novos.join(', '), m.motivo)
      tema[k] = [...new Set(novos)]
    } else {
      const k = m.campo as (typeof TEXTO_TEMA)[number]
      const valor = k === 'afirmacao' ? semAbertura(m.valor) : m.valor
      nota(onde, tema[k] ?? '', valor, m.motivo)
      tema[k] = valor
    }
  }
  const mudou = new Set(c.mudancas.map((m) => `${m.alvo}.${m.campo}`))
  for (const t of c.temasNovos) {
    // The same theme delivered twice, rewritten and as new, is one theme: two
    // with one name or the same codes would repeat an argument in the report.
    const mesmo = a.temas.find((x) => reg.temas.includes(x) && (semForma(x.nome) === semForma(t.nome) || mesmosCodigos(x.codigos, t.codigos)))
    if (mesmo) {
      const campos = ['nome', 'conceito', 'afirmacao', 'codigos', 'fronteira', 'variacao', 'aposta', 'tensoes'] as const
      for (const k of campos) {
        if (mudou.has(`${mesmo.id}.${k}`)) continue
        nota(`${mesmo.id}: ${tv(k)}`, String(mesmo[k]), String(t[k]), tx('reconstrução pedida pelo portão'))
        Object.assign(mesmo, { [k]: t[k] })
      }
      continue
    }
    const novo = novoTema(t)
    feitas.push({ onde: tx`${novo.id}: tema novo`, antes: '', depois: `${novo.nome}: ${novo.afirmacao}`, motivo: t.origem.length ? tx`vem de ${t.origem.join(', ')}` : tx('reconstrução pedida pelo portão') })
  }
  return { feitas, retirados }
}

/** A code that left the active set leaves the themes too, or its
 *  destination takes its place there. Once there are final themes, the
 *  candidates are history and stay as they were. */
export function trocarCodigo(reg: Registro, de: string, para: string | null): void {
  const fase = reg.temasDe('final').length ? 'final' : 'candidato'
  for (const t of reg.temasDe(fase)) {
    if (!t.codigos.includes(de)) continue
    t.codigos = [...new Set(t.codigos.flatMap((c) => (c === de ? (para ? [para] : []) : [c])))]
  }
}
