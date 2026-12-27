/**
 * What "see what will be sent" shows, built from the same outgoing material
 * an analysis starts with: the material by document and a rough size of the
 * run in tokens. The sizes are estimates on stated assumptions, never a
 * price: money appears only with a price the person types.
 */
import { AC_BATCH, AC_RUNS } from './ac-units'
import { sentText } from './ac-run'
import { corpusFiles } from './atr-corpus'
import type { GuidedSpec } from './atr-corpus'
import type { AcOutgoing, AtrOutgoing } from './outgoing'

export interface SentDocument {
  key: string
  /** The name as it is sent. */
  name: string
  text: string
}

export function atrDocuments(out: AtrOutgoing<GuidedSpec>): SentDocument[] {
  const names = new Map(out.corpus.manifest.sources.map((s) => [s.file, s.name]))
  return corpusFiles(out.corpus.files).map((f) => ({ key: f.path, name: names.get(f.path) ?? f.path, text: f.text }))
}

export function acDocuments(out: AcOutgoing): SentDocument[] {
  const bySource = new Map<string, string[]>()
  for (const u of out.units) {
    let parts = bySource.get(u.sourceGuid)
    if (!parts) bySource.set(u.sourceGuid, (parts = []))
    parts.push(`[${u.unitId}]\n${sentText(u).text}`)
  }
  return [...bySource].map(([guid, parts]) => ({ key: guid, name: out.names[guid] ?? '', text: parts.join('\n\n') }))
}

/** About four characters a token; it varies with the language and the model. */
export const roughTokens = (text: string): number => Math.ceil(text.length / 4)

/** Assumed, per call of an analysis led by the program: the method's instructions with
 *  what earlier steps wrote, and the reply. */
export const ATR_STEP_TOKENS = 3000
export const ATR_REPLY_TOKENS = 2500
/** The same for a grounded theory or a discourse analysis at high effort, where
 *  the model's reasoning, billed as received, is several times the reply. */
export const METHOD_REPLY_TOKENS_MAX = 20_000
/** Assumed, per paragraph classified once, and per call of another kind. */
export const AC_REPLY_TOKENS = 40
export const AC_EXTRA_REPLY_TOKENS = 800

export interface Range {
  min: number
  max: number
}

export interface SendSize {
  calls: Range
  input: Range
  output: Range
}

/** The size of an analysis led by the program. */
export function guidedSize(o: {
  material: number
  /** The question, the context and the attachment, which go with every step. */
  researcher: number
  /** Times the material is read, the record of codes and extracts included. */
  reads: number
  /** Tokens that go again and again whatever the size of the material. */
  carried?: number
  calls: number
  callsMax: number
  /** The largest a reply gets with its reasoning, when it is known. */
  replyMax?: number
  /** Calls that find the names to anonymise, which read the material once. */
  anonymize: number
}): SendSize {
  const anonymize = o.anonymize ? o.material + o.anonymize * 200 : 0
  const input = (calls: number, reads: number): number => Math.round(reads * o.material + calls * (ATR_STEP_TOKENS + o.researcher) + (o.carried ?? 0) + anonymize)
  const spread = o.calls ? o.callsMax / o.calls : 1
  return {
    calls: { min: o.calls + o.anonymize, max: o.callsMax + o.anonymize },
    input: { min: input(o.calls, o.reads), max: input(o.callsMax, o.reads * spread) },
    output: { min: o.calls * ATR_REPLY_TOKENS, max: o.replyMax ? o.calls * o.replyMax : o.callsMax * ATR_REPLY_TOKENS }
  }
}

export function acSize(o: {
  material: number
  /** The system prompt, sent with every call. */
  instructions: number
  paragraphs: number
  extra: { pilot: number; induction: boolean; anonymize: number }
}): SendSize {
  const batches = Math.ceil(o.paragraphs / AC_BATCH)
  const perBatch = batches ? o.material / batches : 0
  const others = o.extra.pilot + (o.extra.induction ? 1 : 0) + o.extra.anonymize
  const calls = AC_RUNS * batches + others
  const input = Math.round(calls * (o.instructions + perBatch))
  const output = AC_RUNS * o.paragraphs * AC_REPLY_TOKENS + others * AC_EXTRA_REPLY_TOKENS
  return { calls: { min: calls, max: calls }, input: { min: input, max: input }, output: { min: output, max: output } }
}

/** Prices are per million tokens, in whatever currency the person typed them. */
export function cost(size: SendSize, price: { input: number; output: number }): Range {
  const at = (side: 'min' | 'max'): number => (size.input[side] * price.input + size.output[side] * price.output) / 1e6
  return { min: at('min'), max: at('max') }
}

/** A price as typed, with a comma or a point; null when it is not one. */
export function typedPrice(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null
  return Number(t)
}

const PRICE_KEY = 'labiia.ai.price'

export function savedPrice(): { input: string; output: string } {
  try {
    const v = JSON.parse(localStorage.getItem(PRICE_KEY) ?? '') as { input?: unknown; output?: unknown }
    return { input: typeof v.input === 'string' ? v.input : '', output: typeof v.output === 'string' ? v.output : '' }
  } catch {
    return { input: '', output: '' }
  }
}

export function savePrice(price: { input: string; output: string }): void {
  try {
    localStorage.setItem(PRICE_KEY, JSON.stringify(price))
  } catch {
    // Without storage the price is only kept while the window is open.
  }
}

export interface Match {
  /** Index in the documents. */
  document: number
  start: number
  end: number
}

/** Matches beyond this are not listed. */
export const MATCH_LIMIT = 5000
