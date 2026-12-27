/**
 * A finished thematic analysis as proposals for the AI Assistance Viewer. A
 * grounded theory and a discourse analysis keep the same record, so they come
 * the same way: the final themes are the categories of the first and the
 * theses of the second.
 *
 * - Only final themes become codes (`fase: "final"`), named by the theme and
 *   described by its organising concept. The skill's register has no
 *   subthemes, and the skill's own codes stay in the analysis.
 * - A theme's excerpts are those of its active codes (`estado` absent or
 *   `ativo`), its anchors and its decisive evidence. Only an excerpt the
 *   citation check found exactly (`verified_exact`) is proposed: anything
 *   else is listed, never placed by guesswork.
 * - Excerpts in `tensoes` are counter-evidence: they are counted, never coded
 *   under the theme they complicate. In a category or a thesis they never are,
 *   even when one of its codes holds them too: the method names them as what
 *   the category does not explain or what goes against the thesis.
 * - Each excerpt is found again in the document's original text (or survey
 *   cell): the corpus manifest gives the document of its corpus file and the
 *   block holding its declared line. First the exact text (with the spacing
 *   and case tolerance of `locateQuote`), then once more with curly quotes
 *   and dashes made plain on both sides; that normalisation keeps every
 *   character's place, so the offsets stay those of the original. A quote
 *   found more than once is placed by its declared line; without one, it is
 *   listed as ambiguous. A checked excerpt with a cut marked `[...]` that is
 *   not found as one piece is listed as such.
 * - With anonymisation on, the excerpts were written over the anonymised
 *   corpus: the names are put back before they are looked for.
 * - An excerpt may hold blocks where the corpus hid something: it is looked
 *   for in the text as it is hidden now and, if what is hidden has changed
 *   since, with each block standing for any one character. The proposal
 *   takes the original text.
 */
import type { AnalysisInitData } from '../../models/types'
import { locateQuote, type AiChange, type ChatRefs } from '../../utils/ai/tools'
import { t } from '../../i18n'
import { unanonymizeAll } from './ai-bridge'
import { projectMasker } from '../redaction'
import { maskAnalysisData, onlyHidden } from '../redaction/ai'
import type { AtrBlock, AtrManifest } from './atr-corpus'
import type { AnalysisKind } from './types'

/** One proposal, before it is handed to the Viewer. */
export interface ProposalItem {
  change: AiChange
  reason: string
}

export type NotFoundReason = 'not-verified' | 'not-located' | 'ambiguous' | 'omission'

export interface NotFoundExcerpt {
  quote: string
  file: string
  reason: NotFoundReason
}

/** The analyses that keep the record of codes, extracts and final themes. */
export type RecordKind = Exclude<AnalysisKind, 'ac'>

/** A text of `labiia.ai.proposals` in the words of each analysis: themes,
 *  categories or theses. */
export const proposalKey = (kind: RecordKind, name: string): string => (kind === 'atr' ? `labiia.ai.proposals.${name}` : `labiia.ai.proposals.${kind}.${name}`)

export interface AtrProposals {
  items: ProposalItem[]
  notFound: NotFoundExcerpt[]
  counterEvidence: number
}

/** The project's references to codes proposed but not created yet. */
export type NewCodeRefs = Pick<ChatRefs, 'newCodes'>

/** Hands out `N…` references after those the project already has. */
export function newCodeAllocator(refs: NewCodeRefs): () => string {
  const taken = new Set(Object.keys(refs.newCodes ?? {}))
  let n = taken.size
  return () => {
    do n++
    while (taken.has(`N${n}`))
    taken.add(`N${n}`)
    return `N${n}`
  }
}

/** The key of a text in `sourceTexts`: a document, or one survey cell. */
export function textKey(sourceGuid: string, cell?: { respondentId: string; questionId: string }): string {
  return cell ? `${sourceGuid}\u0000${cell.respondentId}\u0000${cell.questionId}` : sourceGuid
}

/** The original texts proposals are placed in: each document's, and each survey cell's. */
export function sourceTexts(data: AnalysisInitData): Record<string, string> {
  const out: Record<string, string> = { ...data.sourceContents }
  for (const [guid, cells] of Object.entries(data.surveyCodableCells ?? {})) {
    for (const cell of cells) out[textKey(guid, cell)] = cell.text
  }
  return out
}

type Rec = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const records = (list: unknown[]): Rec[] => list.filter((r): r is Rec => !!r && typeof r === 'object' && !Array.isArray(r))

/** Curly quotes and dashes, each replaced by one plain character, so offsets do not move. */
const PLAIN: Record<string, string> = {
  '“': '"', '”': '"', '„': '"', '‟': '"', '«': '"', '»': '"', '″': '"',
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'",
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '―': '-', '−': '-'
}
const CURLY = /[“-‟«»″‘-‛′‐-―−]/g

export function plainQuotes(text: string): string {
  return text.replace(CURLY, (c) => PLAIN[c] ?? c)
}

/** Where `quote` is in `text`: as it is, else with quotes and dashes made plain. */
function findQuote(text: string, quote: string): { start: number; end: number }[] {
  const hits = locateQuote(text, quote)
  return hits.length ? hits : locateQuote(plainQuotes(text), plainQuotes(quote))
}

/** Where a quote with blocks is in `text`, each block standing for any one character of a line. */
export function locateHidden(text: string, quote: string): { start: number; end: number }[] {
  const words = plainQuotes(quote).trim().split(/\s+/)
  const pattern = words
    .map((word) => Array.from(word, (c) => (c === '█' ? '[^\\n\\r]' : c.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'))).join(''))
    .join('\\s+')
  const searched = plainQuotes(text)
  const out: { start: number; end: number }[] = []
  for (const m of searched.matchAll(new RegExp(pattern, 'giu'))) {
    const start = Array.from(searched.slice(0, m.index)).length
    out.push({ start, end: start + Array.from(m[0]).length })
  }
  return out
}

/** Where an excerpt is in a block: `text` as it is, `sent` as it may be sent now. */
function findExcerpt(text: string, sent: string | undefined, quote: string): { start: number; end: number }[] {
  if (!quote.includes('█')) return findQuote(text, quote)
  // Nothing but blocks says nothing about where it was.
  if (onlyHidden(quote)) return []
  const hits = sent === undefined ? [] : findQuote(sent, quote)
  return hits.length ? hits : locateHidden(text, quote)
}

/** The mark of a cut inside an excerpt (`[...]` or `[…]`). */
const OMISSION = /\[(\.\.\.|…)\]/

/** A corpus file's name as the manifest and the skill both write it, without the corpus folder. */
function corpusName(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^(corpus-anonimizado|corpus)\//, '')
    .normalize('NFC')
}

/** The first line of a locator such as `linha 42` or `linhas 38-46`. */
function declaredLine(locator: string): number | null {
  const m = /linhas?\s+(\d+)/i.exec(locator)
  return m ? Number(m[1]) : null
}

/** The code points of the declared line within a block's text, or null when the line is not in it. */
function lineSpan(cps: string[], block: AtrBlock, line: number): [number, number] | null {
  const k = line - block.line
  if (k < 0 || k >= block.lines) return null
  let i = block.start
  for (let n = 0; n < k; n++) {
    while (i < block.end && cps[i] !== '\n' && cps[i] !== '\r') i++
    if (i >= block.end) return null
    if (cps[i] === '\r' && cps[i + 1] === '\n') i++
    i++
  }
  let e = i
  while (e < block.end && cps[e] !== '\n' && cps[e] !== '\r') e++
  return [i, e]
}

type Source = AtrManifest['sources'][number]

interface Placed {
  sourceGuid: string
  start: number
  end: number
  surveyCell?: { respondentId: string; questionId: string }
  text: string
}

/** Places one excerpt in its document, or says why it cannot be placed. */
function placeExcerpt(
  source: Source,
  quote: string,
  locator: string,
  texts: Record<string, string>,
  points: (key: string) => string[],
  sent: (key: string) => string[] | undefined
): Placed | NotFoundReason {
  const line = declaredLine(locator)
  const declared = line === null ? undefined : source.blocks.find((b) => line >= b.line && line < b.line + b.lines)
  const search = (blocks: AtrBlock[]) =>
    blocks.flatMap((block) => {
      const key = textKey(source.sourceGuid, block.surveyCell)
      if (texts[key] === undefined) return []
      const slice = points(key).slice(block.start, block.end).join('')
      return findExcerpt(slice, sent(key)?.slice(block.start, block.end).join(''), quote).map((h) => ({ block, key, start: h.start + block.start, end: h.end + block.start }))
    })
  let hits = declared ? search([declared]) : []
  let inDeclared = hits.length > 0
  if (!hits.length) {
    hits = search(source.blocks)
    inDeclared = false
  }
  if (!hits.length) return 'not-located'
  let hit = hits.length === 1 ? hits[0] : undefined
  if (!hit && inDeclared && declared && line !== null) {
    const span = lineSpan(points(hits[0].key), declared, line)
    const onLine = span ? hits.filter((h) => h.start >= span[0] && h.start <= span[1]) : []
    if (onLine.length === 1) hit = onLine[0]
  }
  if (!hit) return 'ambiguous'
  return {
    sourceGuid: source.sourceGuid,
    start: hit.start,
    end: hit.end,
    ...(hit.block.surveyCell ? { surveyCell: { ...hit.block.surveyCell } } : {}),
    text: points(hit.key).slice(hit.start, hit.end).join('')
  }
}

export function themesToProposals(
  registro: unknown[],
  verificacao: unknown[],
  manifest: AtrManifest,
  texts: Record<string, string>,
  refs: NewCodeRefs,
  /** The same texts with what is hidden now taken out, when something is. */
  sentTexts?: Record<string, string>,
  kind: RecordKind = 'atr'
): AtrProposals {
  const recs = records(registro)
  const byType = (tipo: string) => recs.filter((r) => r.tipo === tipo)
  const fontes = new Map(byType('fonte').map((r) => [str(r.id), r]))
  const excerpts = new Map(byType('excerto').map((r) => [str(r.id), r]))
  const codes = new Map(byType('codigo').map((r) => [str(r.id), r]))
  // The last check of a citation is the one that counts.
  const status = new Map<string, string>()
  for (const row of records(verificacao)) if (str(row.citation_id)) status.set(str(row.citation_id), str(row.status))
  const sources = new Map((manifest?.sources ?? []).map((s) => [corpusName(s.file), s]))

  const cache = new Map<string, string[]>()
  const points = (key: string): string[] => {
    let p = cache.get(key)
    if (!p) cache.set(key, (p = [...(texts[key] ?? '')]))
    return p
  }

  const sentCache = new Map<string, string[]>()
  const sent = (key: string): string[] | undefined => {
    if (sentTexts?.[key] === undefined) return undefined
    let p = sentCache.get(key)
    if (!p) sentCache.set(key, (p = [...sentTexts[key]]))
    return p
  }

  const next = newCodeAllocator(refs)
  const items: ProposalItem[] = []
  const notFound = new Map<string, NotFoundExcerpt>()
  let counterEvidence = 0

  for (const theme of byType('tema')) {
    if (theme.fase !== 'final') continue
    const name = str(theme.nome).trim()
    if (!name) continue
    const ref = next()
    const description = str(theme.conceito).trim()
    items.push({
      change: { type: 'newCode', ref, name, ...(description ? { description } : {}) },
      reason: t(proposalKey(kind, 'themeReason'), { id: str(theme.id) })
    })
    const support: string[] = []
    for (const codeId of ids(theme.codigos)) {
      const code = codes.get(codeId)
      if (!code || (code.estado !== undefined && code.estado !== 'ativo')) continue
      support.push(...ids(code.excertos))
    }
    support.push(...ids(theme.ancoras), ...ids(theme.evidencia_decisiva))
    const against = new Set(ids(theme.tensoes))
    const supportSet = new Set(kind === 'atr' ? support : support.filter((id) => !against.has(id)))
    counterEvidence += [...against].filter((id) => !supportSet.has(id)).length
    const placed = new Set<string>()
    for (const id of supportSet) {
      const excerpt = excerpts.get(id)
      if (!excerpt) continue
      const quote = str(excerpt.texto)
      const arquivo = str(fontes.get(str(excerpt.fonte))?.arquivo)
      const source = sources.get(corpusName(arquivo))
      const file = source?.name || arquivo
      const miss = (found: NotFoundReason) => {
        // A checked excerpt with a cut marked `[...]` is not one piece of the
        // document: say so rather than "not found". Unchecked stays unchecked.
        const reason = found === 'not-located' && OMISSION.test(quote) ? 'omission' : found
        notFound.set(`${reason}|${file}|${quote}`, { quote, file, reason })
      }
      if (status.get(id) !== 'verified_exact') {
        miss('not-verified')
        continue
      }
      if (!source) {
        miss('not-located')
        continue
      }
      const where = placeExcerpt(source, quote, str(excerpt.localizador), texts, points, sent)
      if (typeof where === 'string') {
        miss(where)
        continue
      }
      const key = `${textKey(where.sourceGuid, where.surveyCell)}|${where.start}|${where.end}`
      if (placed.has(key)) continue
      placed.add(key)
      items.push({
        change: { type: 'addCoding', ...where, codeRef: ref },
        reason: t(proposalKey(kind, 'excerptReason'), { id, theme: name })
      })
    }
  }
  return { items, notFound: [...notFound.values()], counterEvidence }
}

/** The lines of a JSON Lines file that parse; blank and broken lines are left out. */
export function parseJsonl(text: string): unknown[] {
  const out: unknown[] = []
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line))
    } catch {
      // A broken line says nothing the program can place.
    }
  }
  return out
}

/** The register with the original names back in the texts the program shows or looks for. */
async function unanonymizeRegister(id: string, registro: unknown[]): Promise<unknown[]> {
  const slots: { rec: Rec; field: string }[] = []
  for (const rec of records(registro)) {
    const fields = rec.tipo === 'excerto' ? ['texto'] : rec.tipo === 'tema' ? ['nome', 'conceito'] : []
    for (const field of fields) if (typeof rec[field] === 'string') slots.push({ rec, field })
  }
  const back = await unanonymizeAll(id, slots.map((s) => s.rec[s.field] as string))
  const changed = new Map<Rec, Rec>()
  slots.forEach((s, i) => {
    const copy = changed.get(s.rec) ?? { ...s.rec }
    copy[s.field] = back[i]
    changed.set(s.rec, copy)
  })
  return registro.map((r) => changed.get(r as Rec) ?? r)
}

/**
 * Reads a finished thematic analysis, grounded theory or discourse analysis and turns it into proposals for the
 * project as it is now (`data`). Rejects when the register or the manifest
 * cannot be read; a missing citation check leaves every excerpt unverified.
 */
export async function loadAtrProposals(id: string, data: AnalysisInitData, refs: NewCodeRefs, kind: RecordKind = 'atr'): Promise<AtrProposals> {
  const api = window.api.ai
  const [registerText, checkText, manifestText] = await Promise.all([
    api.analysisReadAll(id, 'evidencias.jsonl'),
    api.analysisReadAll(id, 'verificacao-citacoes.jsonl').catch(() => ''),
    api.analysisReadAll(id, 'labiia-manifesto.json')
  ])
  const manifest = JSON.parse(manifestText) as AtrManifest & { anonymize?: boolean }
  let registro = parseJsonl(registerText)
  if (manifest.anonymize === true) registro = await unanonymizeRegister(id, registro)
  // The manifest the model could read may hold masked names: the person's own are shown.
  const names = new Map(data.sources.map((s) => [s.guid, s.name]))
  const named: AtrManifest = { sources: (manifest.sources ?? []).map((s) => ({ ...s, name: names.get(s.sourceGuid) ?? s.name })) }
  const masker = projectMasker()
  const hidden = masker.active ? sourceTexts(maskAnalysisData(data, masker).data) : undefined
  return themesToProposals(registro, parseJsonl(checkText), named, sourceTexts(data), refs, hidden, kind)
}
