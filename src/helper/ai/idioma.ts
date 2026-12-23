/**
 * The language of an AI analysis: what the program asks the model, what it
 * writes in the files and what the method's text says.
 *
 * - The language is the analysis's own, chosen when it is created. It does
 *   not change with the interface, so an analysis that is resumed goes on in
 *   the language it began in. One saved without a language is in Portuguese.
 * - The Portuguese text is the key of its translations. So Portuguese is
 *   always exactly what is written in the code, and a text without a
 *   translation comes out in Portuguese instead of disappearing.
 * - Quotations never pass through here: they are the corpus's own words.
 * - Values of closed lists (a grade, a decision, a state) are kept in
 *   Portuguese in the analysis's record, whatever its language, because the
 *   auditor and the program read them there. The model and the reader see
 *   them translated.
 */
import { VALORES } from './textos/valores'

export type Idioma = 'pt' | 'es' | 'en'

export const idiomaDe = (v: unknown): Idioma => (v === 'es' || v === 'en' ? v : 'pt')

type Catalogos = Partial<Record<Idioma, Readonly<Record<string, string>>>>
let atual: () => Idioma = () => 'pt'
let catalogos: Catalogos = {}
/** Set by `idioma-motor.ts`, in the helper. The window also reads a few of
 *  these texts, only to estimate sizes, and does it in Portuguese without
 *  loading the translations. */
export function definirIdioma(ler: () => Idioma, textos: Catalogos): void {
  atual = ler
  catalogos = textos
}
export const idioma = (): Idioma => atual()

/** The key of a template: its text with `{0}`, `{1}`… in place of the values. */
export const chaveDe = (partes: readonly string[]): string => partes.map((p, i) => (i ? `{${i - 1}}${p}` : p)).join('')

/** A text in the analysis's language: tx('…') or tx`… ${value} …`. */
export function tx(texto: string | TemplateStringsArray, ...valores: unknown[]): string {
  const i = idioma()
  const partes = typeof texto === 'string' ? [texto] : (texto as readonly string[])
  const chave = i === 'pt' ? undefined : catalogos[i]?.[chaveDe(partes)]
  if (chave === undefined) return partes.map((p, k) => (k ? String(valores[k - 1]) + p : p)).join('')
  return valores.length ? chave.replace(/\{(\d+)\}/g, (todo, k: string) => (Number(k) < valores.length ? String(valores[Number(k)]) : todo)) : chave
}

/** A value of a closed list, as the model and the reader see it. */
export function tv(valor: string): string {
  const i = idioma()
  return i === 'pt' ? valor : (VALORES[valor]?.[i] ?? valor)
}

/** The value of the list that was written, translated or in Portuguese. */
export function valorDe<T extends string>(escrito: string, valores: readonly T[]): T | undefined {
  const e = escrito.trim().toLowerCase()
  return valores.find((v) => tv(v).toLowerCase() === e) ?? valores.find((v) => v.toLowerCase() === e)
}

/** A place in the corpus (`linha 12`, `linhas 12-14`) as the reader sees it.
 *  The record keeps the auditor's form. */
export function lugar(localizador: string): string {
  const i = idioma()
  if (i === 'pt') return localizador
  return localizador.replace(/^linha(s?) /, (_t, s: string) => `${i === 'es' ? 'línea' : 'line'}${s} `)
}
