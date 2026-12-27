/**
 * Reading a step's answer: the program checks every field before using it,
 * and tells the model exactly what is missing. An empty or half-filled
 * answer is never taken as work done.
 *
 * A problem is `grave` (the answer cannot be used) or `leve` (the answer is
 * asked again, but the last try is used as it is, with the limitation kept).
 * A wrong reference in one item is never grave by itself: on the last try the
 * item is left out (`itens`), so one slip does not throw away the whole
 * answer and nothing wrong enters the record.
 */

import { tv, tx, valorDe } from '../idioma'

export type Obj = Record<string, unknown>

export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

export class Problemas {
  readonly graves: string[] = []
  readonly leves: string[] = []
  grave(msg: string): void {
    this.graves.push(msg)
  }
  leve(msg: string): void {
    this.leves.push(msg)
  }
}

/** The identifier in an answer. Models often write it with the name beside it
 *  (“TC1 — O controle invisível”); the identifier that opens the text, or the
 *  only one in it, is the one meant. Two or more leave the text as it is, so
 *  the program never guesses which. */
export function idEm(texto: string): string {
  const abre = /^[\s"“”'‘’*_#`([]*([A-Z]{1,3}\d{1,4})(?![\p{L}\d])/u.exec(texto)
  if (abre) return abre[1]!
  const todos = new Set([...texto.matchAll(/(?<![\p{L}\d])([A-Z]{1,3}\d{1,4})(?![\p{L}\d])/gu)].map((m) => m[1]!))
  return todos.size === 1 ? [...todos][0]! : texto
}

export const semForma = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()

/** The text without what some models leave of the format in it: line breaks
 *  written as \\n, and the end of the field closed twice (a last quotation mark
 *  with no pair, alone or with the brace that follows it), or closed and
 *  followed by the next field of the answer. */
export function semSobras(texto: string): string {
  const t = texto.replace(/(?:\\n)+(?=[\s\p{Lu}"“‘'«{*#-]|\d+[.)]|$)/gu, (m) => (m.length > 2 ? '\n\n' : '\n'))
    .replace(/"\s*(?:[}\]]\s*)*,\s*(?:\{\s*)?"\w+"\s*:[\s\S]*$/, '')
    .trim()
  const fim = /"\s*(?:\}\s*)?$/.exec(t)
  return fim && t.split('"').length % 2 === 0 ? t.slice(0, fim.index).trimEnd() : t
}

/** One object of the answer, read field by field. */
export class Leitor {
  constructor(
    readonly o: Obj,
    readonly p: Problemas,
    readonly onde = ''
  ) {}

  static de(v: unknown, p: Problemas): Leitor {
    if (!isObj(v)) p.grave(tx('a resposta precisa ser um objeto com os campos pedidos'))
    return new Leitor(isObj(v) ? v : {}, p)
  }

  private nome(k: string): string {
    return this.onde ? `${this.onde}.${k}` : k
  }

  /** A text field that must be there, with at least `min` characters. */
  texto(k: string, min = 1): string {
    const v = this.o[k]
    const lido = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
    const s = semSobras(lido)
    if (s.length < min) {
      // Short is a limitation; empty, or next to nothing, is a missing answer.
      if (s && s.length >= min / 3) this.p.leve(tx`${this.nome(k)}: curto demais; desenvolva`)
      else this.p.grave(s ? tx`${this.nome(k)}: curto demais; desenvolva` : tx`falta ${this.nome(k)}`)
    }
    return s
  }

  /** A text field that may be left empty. */
  opcional(k: string): string {
    const v = this.o[k]
    return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
  }

  id(k: string): string {
    return idEm(this.texto(k))
  }
  idOpcional(k: string): string {
    return idEm(this.opcional(k))
  }
  ids(k: string, min = 0): string[] {
    return this.textos(k, min).map(idEm)
  }

  /** A theme of `temas`, by its identifier or by its whole name. */
  tema(k: string, temas: readonly { id: string; nome: string }[]): string {
    const texto = this.texto(k)
    const id = idEm(texto)
    if (!texto || temas.some((t) => t.id === id)) return id
    const mesmoNome = temas.filter((t) => semForma(t.nome) === semForma(texto))
    if (mesmoNome.length === 1) return mesmoNome[0]!.id
    this.p.leve(tx`${this.nome(k)}: “${texto.slice(0, 80)}” não identifica um tema; use só um destes: ${temas.map((t) => t.id).join(', ')}`)
    return id
  }

  numero(k: string): number | null {
    const v = this.o[k]
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN
    return Number.isInteger(n) ? n : null
  }

  umDe<T extends string>(k: string, valores: readonly T[]): T {
    const achado = valorDe(this.opcional(k), valores)
    if (!achado) this.p.grave(tx`${this.nome(k)}: use ${valores.map(tv).join(', ')}`)
    return achado ?? valores[0]!
  }

  textos(k: string, min = 0): string[] {
    const v = this.o[k]
    const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()) : []
    if (list.length < min) this.p.grave(tx`falta ${this.nome(k)}${min > 1 ? tx` (ao menos ${min})` : ''}`)
    return list
  }

  lista(k: string, min = 0): Leitor[] {
    const v = this.o[k]
    const list = Array.isArray(v) ? v.filter(isObj) : []
    if (list.length < min) this.p.grave(tx`falta ${this.nome(k)}${min > 1 ? tx` (ao menos ${min})` : ''}`)
    return list.map((x, i) => new Leitor(x, this.p, `${this.nome(k)}[${i + 1}]`))
  }

  /** A list read item by item: an item with a serious problem is left out,
   *  and its problems are pointed out as light ones. */
  itens<T>(k: string, min: number, ler: (l: Leitor) => T): T[] {
    const out: T[] = []
    const lidos = this.lista(k, min)
    for (const x of lidos) {
      const p = new Problemas()
      const v = ler(new Leitor(x.o, p, x.onde))
      for (const m of [...p.graves, ...p.leves]) this.p.leve(m)
      if (!p.graves.length) out.push(v)
    }
    if (lidos.length >= min && out.length < min) this.p.grave(tx`${this.nome(k)}: nenhum item pode ser usado como está`)
    return out
  }

  grave(msg: string): void {
    this.p.grave(this.onde ? `${this.onde}: ${msg}` : msg)
  }
  leve(msg: string): void {
    this.p.leve(this.onde ? `${this.onde}: ${msg}` : msg)
  }
}

/**
 * The answer after a new try. The model sends again only what changes: a
 * field it leaves out stays as it was, and in the lists of `porItem` (list
 * name → fields that name an item) an item replaces the one of the same name.
 * Everything is checked again as a whole.
 */
export function juntar(antes: unknown, agora: unknown, porItem: Readonly<Record<string, readonly string[]>> = {}): unknown {
  if (!isObj(antes) || !isObj(agora)) return agora
  const out: Obj = { ...antes, ...agora }
  for (const [k, campos] of Object.entries(porItem)) {
    const [velhos, novos] = [antes[k], agora[k]]
    if (!Array.isArray(velhos) || !Array.isArray(novos)) continue
    const nome = (x: unknown): string => (isObj(x) ? campos.map((c) => idEm(String(x[c] ?? '')).trim().toLowerCase()).join('|') : '')
    const trocados = new Map(novos.map((x) => [nome(x), x]))
    const lista = velhos.map((x) => {
      const novo = trocados.get(nome(x))
      trocados.delete(nome(x))
      return novo ?? x
    })
    out[k] = [...lista, ...trocados.values()]
  }
  return out
}

// ---------------------------------------------------------------- schemas

export type Schema = Record<string, unknown>

export const s = (description?: string): Schema => ({ type: 'string', ...(description ? { description } : {}) })
export const n = (description?: string): Schema => ({ type: 'integer', ...(description ? { description } : {}) })
export const um = (valores: readonly string[], description?: string): Schema => ({
  type: 'string',
  enum: valores.map(tv),
  ...(description ? { description } : {})
})
export const arr = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) })
/** Said in every list of excerpt ids: codes and excerpts sit side by side in
 *  the record, and a code is not evidence. */
export const idExcerto = () => tx('ID de excerto do registro, que começa com Q; nunca de código (C) nem de tema (T).')
/** An object schema; names in `opcionais` may be left out. */
export const obj = (properties: Record<string, Schema>, opcionais: readonly string[] = []): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((k) => !opcionais.includes(k)),
  additionalProperties: false
})
