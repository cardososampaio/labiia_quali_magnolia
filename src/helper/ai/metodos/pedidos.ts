/**
 * What the researcher chooses in a grounded theory (`tf`) and in a discourse
 * analysis (`ad`), and how the helper reads it back from the window.
 */
import type { PedidoBase } from '../atr-conduzida/contexto'

export const VERTENTES = ['construtivista', 'classica', 'straussiana'] as const
export type Vertente = (typeof VERTENTES)[number]
export interface TfPedido extends PedidoBase {
  vertente: Vertente
  /** `aprofundada` reads in one more wave and has a blind reading. */
  depth: 'essencial' | 'aprofundada'
  /** Ready-made explanations the researcher wants kept out of the codes. */
  vigilancia?: string
}

export interface AdPedido extends PedidoBase {
  /** `panoramica`: more documents, fewer cards. `intensiva`: longer sequences. */
  leitura: 'panoramica' | 'intensiva'
  /** From which value the researcher calls something a problem. */
  criterio?: string
}

type Invalido = (campo: string) => never

function base(a: Record<string, unknown>, onde: string, invalid: Invalido): PedidoBase {
  if (typeof a.question !== 'string' || !a.question.trim()) return invalid(`${onde}.question`)
  if (a.source !== 'documents' && a.source !== 'codes') return invalid(`${onde}.source`)
  return { question: a.question, source: a.source, ...opcional(a, 'context') }
}
const opcional = <K extends string>(a: Record<string, unknown>, k: K): Partial<Record<K, string>> => {
  const v = a[k]
  return (typeof v === 'string' && v.trim() ? { [k]: v } : {}) as Partial<Record<K, string>>
}

export function parseTf(raw: unknown, invalid: Invalido): TfPedido {
  const a = (raw ?? {}) as Record<string, unknown>
  const vertente = VERTENTES.find((v) => v === a.vertente) ?? invalid('tf.vertente')
  if (a.depth !== 'essencial' && a.depth !== 'aprofundada') return invalid('tf.depth')
  return { ...base(a, 'tf', invalid), vertente, depth: a.depth, ...opcional(a, 'vigilancia') }
}

export function parseAd(raw: unknown, invalid: Invalido): AdPedido {
  const a = (raw ?? {}) as Record<string, unknown>
  if (a.leitura !== 'panoramica' && a.leitura !== 'intensiva') return invalid('ad.leitura')
  return { ...base(a, 'ad', invalid), leitura: a.leitura, ...opcional(a, 'criterio') }
}
