/**
 * The evidence record of the program-led analysis (`evidencias.jsonl`).
 *
 * The model proposes excerpts, codes and themes; the program writes the
 * record. It gives every item its id, takes each excerpt's text and line from
 * the corpus itself, and never deletes: a code or theme that leaves the
 * analysis changes state and keeps its reason. So a quotation in the report
 * is always the corpus's text, and each decision can be traced back.
 */
import { idioma, tx } from '../idioma'
import { closestPart, normalized } from '../near-match'
import { idEm, semForma } from './leitor'
import type { CorpusBlock } from '../blocks'

export interface Fonte {
  id: string
  /** The file name inside the corpus folder. */
  arquivo: string
  estatuto: string
}
export interface Excerto {
  id: string
  fonte: string
  forma: 'literal' | 'parafrase'
  texto: string
  localizador: string
  contexto: string
  falante?: string
  provocacao?: string
  voz?: 'mediador'
  bloco?: string
}
export type EstadoCodigo = 'ativo' | 'fundido' | 'recusado' | 'residuo'
export interface Codigo {
  id: string
  rotulo: string
  nota: string
  excertos: string[]
  estado: EstadoCodigo
  destino?: string
  justificativa?: string
  compartilhado?: string
  origem?: string[]
}
export interface Tema {
  id: string
  fase: 'candidato' | 'final'
  nome: string
  conceito: string
  afirmacao: string
  codigos: string[]
  fronteira: string
  variacao: string
  aposta: string
  origem?: string[]
  tensoes: string[]
  ancoras?: string[]
  evidencia_decisiva?: string[]
  busca_contraevidencia?: string
}
export interface Hipotese {
  id: string
  texto: string
  destino: 'pendente' | 'mantida' | 'revista' | 'derrubada'
  evidencia?: string
}
export interface NaoRepresentado {
  id: string
  excerto: string
  tratamento: string
}

export const ESTATUTOS = [
  'fala_primaria',
  'texto_do_participante',
  'documento',
  'transcricao_automatica',
  'nota_de_mediador',
  'resumo_de_segunda_mao',
  'outro'
] as const
const MEDIADAS = new Set(['nota_de_mediador', 'resumo_de_segunda_mao'])

const numerado = (prefixo: string, n: number, casas = 3): string => prefixo + String(n).padStart(casas, '0')

export class Registro {
  fontes: Fonte[] = []
  excertos: Excerto[] = []
  codigos: Codigo[] = []
  temas: Tema[] = []
  hipoteses: Hipotese[] = []
  naoRepresentados: NaoRepresentado[] = []

  /** A copy that can change without changing this one. */
  copia(): Registro {
    return Object.assign(new Registro(), structuredClone({ ...this }))
  }

  fonteDe(arquivo: string): Fonte | undefined {
    return this.fontes.find((f) => f.arquivo === arquivo)
  }
  excerto(id: string): Excerto | undefined {
    return this.excertos.find((e) => e.id === id)
  }
  /** The excerpt an answer means: by its identifier or, when the model wrote
   *  the words instead, by a text only one literal excerpt has. */
  excertoEm(texto: string): string {
    const id = idEm(texto)
    if (this.excerto(id)) return id
    const t = semForma(texto)
    if (t.length < 12) return id
    const iguais = this.excertos.filter((e) => e.forma === 'literal' && semForma(e.texto) === t)
    const contem = iguais.length ? iguais : this.excertos.filter((e) => e.forma === 'literal' && (semForma(e.texto).includes(t) || t.includes(semForma(e.texto))))
    return contem.length === 1 ? contem[0]!.id : id
  }
  codigo(id: string): Codigo | undefined {
    return this.codigos.find((c) => c.id === id)
  }
  tema(id: string): Tema | undefined {
    return this.temas.find((t) => t.id === id)
  }
  get ativos(): Codigo[] {
    return this.codigos.filter((c) => c.estado === 'ativo')
  }
  temasDe(fase: Tema['fase']): Tema[] {
    return this.temas.filter((t) => t.fase === fase)
  }
  literal(id: string): boolean {
    return this.excerto(id)?.forma === 'literal'
  }

  novaFonte(arquivo: string, estatuto: string): Fonte {
    const f = { id: numerado('F', this.fontes.length + 1, 2), arquivo, estatuto }
    this.fontes.push(f)
    return f
  }

  /** Adds an excerpt, or gives back the one with the same text and place. */
  /** An extract of the same lines that already holds these words, or is held by them. */
  mesmaFala(e: { arquivo: string; texto: string; localizador: string }): string | undefined {
    const fala = (t: string): string => semForma(t.replace(/^[^:\n]{1,40}:[ \t]+/gm, ''))
    const linhas = (loc: string): [number, number] => {
      const ns = (loc.match(/\d+/g) ?? ['0']).map(Number)
      return [ns[0]!, ns.at(-1)!]
    }
    const [fonte, texto, [de, ate]] = [this.fonteDe(e.arquivo)?.id, fala(e.texto), linhas(e.localizador)]
    return this.excertos.find((x) => {
      const [a, z] = linhas(x.localizador)
      return x.fonte === fonte && x.forma === 'literal' && a <= ate && z >= de && (fala(x.texto).includes(texto) || texto.includes(fala(x.texto)))
    })?.id
  }

  novoExcerto(e: { arquivo: string } & Omit<Excerto, 'id' | 'fonte' | 'voz'>): Excerto {
    const fonte = this.fonteDe(e.arquivo)!
    const igual = this.excertos.find((x) => x.fonte === fonte.id && x.texto === e.texto && x.localizador === e.localizador)
    if (igual) return igual
    const { arquivo: _arquivo, ...campos } = e
    const novo: Excerto = {
      id: numerado('Q', this.excertos.length + 1),
      fonte: fonte.id,
      ...campos,
      ...(MEDIADAS.has(fonte.estatuto) ? { voz: 'mediador' as const } : {})
    }
    this.excertos.push(novo)
    return novo
  }

  novoCodigo(c: { rotulo: string; nota: string; excertos: string[]; origem?: string[] }): Codigo {
    const novo: Codigo = { id: numerado('C', this.codigos.length + 1), estado: 'ativo', ...c, excertos: [...new Set(c.excertos)] }
    this.codigos.push(novo)
    return novo
  }

  private temasCriados: Record<string, number> = {}
  /** The next theme id of a prefix; the id of a withdrawn theme is not used again. */
  proximoTema(prefixo: string): string {
    this.temasCriados[prefixo] = (this.temasCriados[prefixo] ?? 0) + 1
    return `${prefixo}${this.temasCriados[prefixo]}`
  }

  novaHipotese(texto: string): Hipotese {
    const h: Hipotese = { id: `H${this.hipoteses.length + 1}`, texto, destino: 'pendente' }
    this.hipoteses.push(h)
    return h
  }

  /** The active code a code ended in, following its merges. */
  destinoFinal(id: string): Codigo | undefined {
    const vistos = new Set<string>()
    let c = this.codigo(id)
    while (c && c.estado === 'fundido' && c.destino && !vistos.has(c.id)) {
      vistos.add(c.id)
      c = this.codigo(c.destino)
    }
    return c?.estado === 'ativo' ? c : undefined
  }

  /** Merges `id` into `destino`, whose code takes its excerpts. */
  fundir(id: string, destino: string, justificativa: string): void {
    const de = this.codigo(id)!
    const para = this.codigo(destino)!
    para.excertos = [...new Set([...para.excertos, ...de.excertos])]
    de.estado = 'fundido'
    de.destino = destino
    de.justificativa = justificativa
  }

  /** The excerpts a theme stands on: those of its codes, its anchors and its decisive evidence. */
  sustentam(t: Tema): Set<string> {
    const out = new Set<string>([...(t.ancoras ?? []), ...(t.evidencia_decisiva ?? [])])
    for (const c of t.codigos) for (const q of this.codigo(c)?.excertos ?? []) out.add(q)
    return out
  }

  /** The record's lines; empty optional fields are left out. */
  texto(): string {
    const limpo = (tipo: string, o: object): string => {
      const linha: Record<string, unknown> = { tipo }
      for (const [k, v] of Object.entries(o)) {
        if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue
        linha[k] = v
      }
      return JSON.stringify(linha)
    }
    return (
      [
        ...this.fontes.map((x) => limpo('fonte', x)),
        ...this.excertos.map((x) => limpo('excerto', x)),
        ...this.codigos.map((x) => limpo('codigo', x)),
        ...this.temas.map((x) => limpo('tema', x)),
        ...this.hipoteses.map((x) => limpo('hipotese', x)),
        ...this.naoRepresentados.map((x) => limpo('nao_representado', x))
      ].join('\n') + '\n'
    )
  }
}

// ---------------------------------------------------------------- corpus

export interface Documento {
  arquivo: string
  linhas: string[]
}

/** The line that opens a passage, written by the program: never a source's text. */
const LINHAS_DO_PROGRAMA = { pt: /^\[(resposta |código: )/, es: /^\[(respuesta |código: )/, en: /^\[(answer |code: )/ }
export const linhaDoPrograma = (linha: string): boolean => LINHAS_DO_PROGRAMA[idioma()].test(linha)

/** Lines `de`..`ate` (1-based) of a document with their numbers. */
export function numeradas(doc: Documento, de: number, ate: number): string {
  const out: string[] = []
  for (let i = Math.max(1, de); i <= Math.min(doc.linhas.length, ate); i++) out.push(`${i}: ${doc.linhas[i - 1]}`)
  return out.join('\n')
}

export interface Achado {
  texto: string
  localizador: string
  linha: number
  linhaFim: number
}

/**
 * Finds what the model quoted inside lines `de`..`ate` of a document and gives
 * back the corpus's own text and lines. Spaces and typographic quotes may
 * differ; words may not. With the text at more than one place, the one nearest
 * the declared line is taken.
 */
export function localizar(doc: Documento, de: number, ate: number, texto: string, linha: number | null): Achado | null {
  const pedido = normalized(texto.replace(/^\s*\d+:\s/gm, '')).text.trim()
  if (pedido.length < 3) return null
  const trecho = doc.linhas.slice(de - 1, ate).join('\n')
  const t = normalized(trecho)
  let melhor: Achado | null = null
  for (let i = t.text.indexOf(pedido); i >= 0; i = t.text.indexOf(pedido, i + 1)) {
    const inicio = t.at[i]!
    const fim = t.at[i + pedido.length - 1]! + 1
    const exato = trecho.slice(inicio, fim)
    const l1 = de + trecho.slice(0, inicio).split('\n').length - 1
    const l2 = l1 + exato.split('\n').length - 1
    const achado = { texto: exato, linha: l1, linhaFim: l2, localizador: l1 === l2 ? `linha ${l1}` : `linhas ${l1}-${l2}` }
    if (!melhor || (linha !== null && Math.abs(l1 - linha) < Math.abs(melhor.linha - linha))) melhor = achado
    if (linha === null) break
  }
  return melhor
}

/** The part of the block closest to a quotation not found, to send back. */
export function parecido(doc: Documento, de: number, ate: number, texto: string): string {
  const perto = closestPart(doc.linhas.slice(de - 1, ate).join('\n'), texto)
  return perto ? tx` O trecho mais parecido, na linha ${de + perto.linha - 1}, é: “${perto.trecho}”` : ''
}

/** The window around an excerpt, as the record names it. */
export function janela(doc: Documento, a: Pick<Achado, 'linha' | 'linhaFim'>, volta = 4): string {
  return tx`linhas ${Math.max(1, a.linha - volta)}-${Math.min(doc.linhas.length, a.linhaFim + volta)}`
}

/** Groups the blocks in readings of whole documents of at most `max`
 *  characters; only a document longer than that is divided, between blocks. */
export function lotes(blocos: readonly CorpusBlock[], max: number): CorpusBlock[][] {
  const porDoc = new Map<string, CorpusBlock[]>()
  for (const b of blocos) porDoc.set(b.arquivo, [...(porDoc.get(b.arquivo) ?? []), b])
  const tamanho = (bs: readonly CorpusBlock[]): number => bs.reduce((n, b) => n + b.caracteres, 0)
  const out: CorpusBlock[][] = []
  let atual: CorpusBlock[] = []
  const fechar = (): void => {
    if (atual.length) out.push(atual)
    atual = []
  }
  for (const doc of porDoc.values()) {
    if (tamanho(doc) <= max) {
      if (tamanho(atual) + tamanho(doc) > max) fechar()
      atual.push(...doc)
      continue
    }
    fechar()
    for (const b of doc) {
      if (atual.length && tamanho(atual) + b.caracteres > max) fechar()
      atual.push(b)
    }
    fechar()
  }
  fechar()
  return out
}
