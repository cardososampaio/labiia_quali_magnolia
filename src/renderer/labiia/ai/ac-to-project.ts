/**
 * A finished content analysis as proposals for the AI Assistance Viewer.
 *
 * - A unit classified by majority (`status: 'ok'`) becomes one coding per
 *   category it got, at the unit's own place in the document's original
 *   text (or survey cell), with the unit's text as it is there. The reason
 *   is the model's justification with the share of runs that agreed.
 * - Project mode: each category is a project code, coded by its guid. A
 *   paragraph that code already covers, even partly, is not proposed again.
 * - AI mode: a category is a new code, proposed (with its definition as the
 *   description) before the first coding that uses it; categories no unit
 *   got are not proposed.
 * - Left out and counted for the screen: paragraphs already coded, units
 *   that fit no category, units without a majority, and every other row (invalid answers, failed calls,
 *   unknown units or categories, a document, survey cell or code no longer
 *   in the project, a place that is not a non-empty range of its text, a
 *   place whose text changed since the analysis started: its fingerprint in
 *   `programa/unidades.jsonl` no longer matches; a unit saved without one is
 *   taken as it is). The fingerprint is of the text as it was sent: the
 *   stretches hidden then (`hidden`) are hidden again before comparing.
 * - With anonymisation on, the justifications (and, in AI mode, the
 *   categories the model wrote) carry the substitutes: the names go back
 *   before anything is shown.
 */
import { partName } from '../../../helper/ai/parts'
import type { AnalysisInitData } from '../../models/types'
import { t, i18n } from '../../i18n'
import { codepointLength, codepointSlice } from '../../utils/unicode'
import type { AcCategory } from './ac-codebook'
import { alreadyCoded, unitHash, type Paragraph } from './ac-units'
import { AC_CODEBOOK_FILE, AC_INDUCED_CODEBOOK_FILE, AC_UNITS_FILE } from './ac-run'
import { unanonymizeAll } from './ai-bridge'
import { blockStretches } from '../redaction/ai'
import { newCodeAllocator, parseJsonl, sourceTexts, textKey, type NewCodeRefs, type ProposalItem } from './atr-to-project'

/** One line of `classificacoes.jsonl` (src/helper/ai/ac.ts `UnitResult`). */
export interface UnitResult {
  unitId: string
  categories: string[]
  confidence: number
  reasoning: string
  status: string
  votes?: string[][]
}

export interface AcSkipped {
  alreadyCoded: number
  noMajority: number
  /** Units the model answered that fit no category; absent when none did. */
  noCategory?: number
  invalid: number
}

export interface AcProposals {
  items: ProposalItem[]
  skipped: AcSkipped
}

/** The results, written in parts (`classificacoes.jsonl`,
 *  `classificacoes-002.jsonl`, ...; src/helper/ai/parts.ts). */
export const AC_RESULTS_FILE = 'classificacoes.jsonl'

/** A confidence as the interface writes numbers, with two decimals (0,67 in Portuguese). */
export function formatConfidence(value: number): string {
  const n = Number.isFinite(value) ? value : 0
  return new Intl.NumberFormat(i18n.language || 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
}

/**
 * Whether a unit's place is a real, non-empty range of its text: whole code
 * points, start before end, inside the text. Anything else (a damaged units
 * file, a document edited since) would make an empty or misplaced coding.
 */
function validRange(unit: Pick<Paragraph, 'start' | 'end'>, text: string): boolean {
  const { start, end } = unit
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= codepointLength(text)
}

/** A file of the analysis that is not on this machine (`not-found` from the backend). */
export class AnalysisFileMissing extends Error {
  constructor() {
    super('not-found')
    this.name = 'AnalysisFileMissing'
  }
}

async function readFile(id: string, path: string): Promise<string> {
  try {
    return await window.api.ai.analysisReadAll(id, path)
  } catch (e) {
    const code = typeof e === 'string' ? e : e instanceof Error ? e.message : ''
    if (code === 'not-found') throw new AnalysisFileMissing()
    throw e
  }
}

/** Every part of `file`, in order, as one text; the first missing part ends the list. */
async function readParts(id: string, file: string): Promise<string> {
  let text = await readFile(id, file)
  for (let i = 1; ; i++) {
    try {
      text += await readFile(id, partName(file, i))
    } catch (e) {
      if (e instanceof AnalysisFileMissing) return text
      throw e
    }
  }
}

/** A unit as delivered: its place and, when it was saved, its text's fingerprint. */
export type DeliveredUnit = Paragraph & { hash?: string }

export function acToProposals(rows: UnitResult[], units: DeliveredUnit[], categories: AcCategory[], data: AnalysisInitData, refs: NewCodeRefs): AcProposals {
  const unitById = new Map(units.map((u) => [u.unitId, u]))
  const catByRef = new Map(categories.map((c) => [c.ref, c]))
  const codes = new Set((data.codes ?? []).map((c) => c.guid))
  const texts = sourceTexts(data)
  // A unit classified twice (a resumed run) counts once: its last line.
  const last = new Map<string, UnitResult>()
  for (const row of rows) if (row && typeof row.unitId === 'string') last.set(row.unitId, row)

  const next = newCodeAllocator(refs)
  const newRefs = new Map<string, string>()
  const items: ProposalItem[] = []
  const skipped: AcSkipped = { alreadyCoded: 0, noMajority: 0, invalid: 0 }

  for (const row of last.values()) {
    if (row.status === 'sem_categoria') {
      skipped.noCategory = (skipped.noCategory ?? 0) + 1
      continue
    }
    if (row.status === 'sem_maioria') {
      skipped.noMajority++
      continue
    }
    const unit = unitById.get(row.unitId)
    const cats = Array.isArray(row.categories) ? [...new Set(row.categories)].map((r) => catByRef.get(r)) : []
    const text = unit ? texts[textKey(unit.sourceGuid, unit.surveyCell)] : undefined
    if (row.status !== 'ok' || !unit || text === undefined || !validRange(unit, text) || !cats.length || cats.some((c) => !c || (c.codeGuid && !codes.has(c.codeGuid)))) {
      skipped.invalid++
      continue
    }
    const exact = codepointSlice(text, unit.start, unit.end)
    if (unit.hash !== undefined && unit.hash !== unitHash(blockStretches(exact, unit.hidden ?? []))) {
      skipped.invalid++
      continue
    }
    const reasoning = String(row.reasoning ?? '').trim()
    const confidence = formatConfidence(row.confidence)
    const reason = reasoning ? t('labiia.ai.proposals.acReason', { reasoning, confidence }) : t('labiia.ai.proposals.acReasonBare', { confidence })
    for (const cat of cats as AcCategory[]) {
      if (cat.codeGuid && alreadyCoded(data, unit, cat.codeGuid)) {
        skipped.alreadyCoded++
        continue
      }
      let target: { codeGuid: string } | { codeRef: string }
      if (cat.codeGuid) target = { codeGuid: cat.codeGuid }
      else {
        let ref = newRefs.get(cat.ref)
        if (!ref) {
          ref = next()
          newRefs.set(cat.ref, ref)
          const description = cat.definition?.trim()
          items.push({
            change: { type: 'newCode', ref, name: cat.name, ...(description ? { description } : {}) },
            reason: t('labiia.ai.proposals.categoryReason', { ref: cat.ref })
          })
        }
        target = { codeRef: ref }
      }
      items.push({
        change: {
          type: 'addCoding',
          sourceGuid: unit.sourceGuid,
          start: unit.start,
          end: unit.end,
          ...(unit.surveyCell ? { surveyCell: { ...unit.surveyCell } } : {}),
          ...target,
          text: exact
        },
        reason
      })
    }
  }
  return { items, skipped }
}

/** The units of `programa/unidades.jsonl` (places only), with their text from the project. */
function unitsFrom(lines: unknown[], data: AnalysisInitData): DeliveredUnit[] {
  const texts = sourceTexts(data)
  const out: DeliveredUnit[] = []
  for (const line of lines) {
    if (!line || typeof line !== 'object') continue
    const u = line as Record<string, unknown>
    if (typeof u.unitId !== 'string' || typeof u.sourceGuid !== 'string' || typeof u.start !== 'number' || typeof u.end !== 'number') continue
    const cell = u.surveyCell as { respondentId?: unknown; questionId?: unknown } | undefined
    const surveyCell =
      cell && typeof cell.respondentId === 'string' && typeof cell.questionId === 'string' ? { respondentId: cell.respondentId, questionId: cell.questionId } : undefined
    const text = texts[textKey(u.sourceGuid, surveyCell)] ?? ''
    out.push({
      unitId: u.unitId,
      sourceGuid: u.sourceGuid,
      start: u.start,
      end: u.end,
      text: codepointSlice(text, u.start, u.end),
      ...(surveyCell ? { surveyCell } : {}),
      ...(typeof u.hash === 'string' ? { hash: u.hash } : {}),
      ...(Array.isArray(u.hidden)
        ? { hidden: u.hidden.filter((r): r is [number, number] => Array.isArray(r) && Number.isInteger(r[0]) && Number.isInteger(r[1])) }
        : {})
    })
  }
  return out
}

function categoriesFrom(text: string): AcCategory[] {
  const raw = JSON.parse(text.replace(/^﻿/, '')) as unknown
  if (!Array.isArray(raw)) return []
  return raw.flatMap((c) => {
    if (!c || typeof c !== 'object') return []
    const o = c as Record<string, unknown>
    if (typeof o.ref !== 'string' || typeof o.name !== 'string') return []
    return [{
      ref: o.ref.trim().toUpperCase(),
      ...(typeof o.codeGuid === 'string' && o.codeGuid ? { codeGuid: o.codeGuid } : {}),
      name: o.name.trim(),
      definition: typeof o.definition === 'string' ? o.definition : '',
      examplesPos: [],
      examplesNeg: []
    }]
  })
}

/**
 * Reads a finished content analysis and turns it into proposals for the
 * project as it is now (`data`). Rejects when its files cannot be read.
 */
export async function loadAcProposals(id: string, data: AnalysisInitData, refs: NewCodeRefs): Promise<AcProposals> {
  const manifest = JSON.parse(await readFile(id, 'labiia-manifesto.json')) as { mode?: string; anonymize?: boolean }
  const ai = manifest.mode === 'ai'
  const [unitsText, rowsText, codebookText] = await Promise.all([
    readFile(id, AC_UNITS_FILE),
    readParts(id, AC_RESULTS_FILE),
    readFile(id, ai ? AC_INDUCED_CODEBOOK_FILE : AC_CODEBOOK_FILE)
  ])
  const units = unitsFrom(parseJsonl(unitsText), data)
  const rows = parseJsonl(rowsText).filter((r): r is UnitResult => !!r && typeof r === 'object' && typeof (r as UnitResult).unitId === 'string')
  let categories = categoriesFrom(codebookText)
  if (manifest.anonymize === true) {
    const reasons = rows.map((r) => String(r.reasoning ?? ''))
    const catTexts = ai ? categories.flatMap((c) => [c.name, c.definition]) : []
    const back = await unanonymizeAll(id, [...reasons, ...catTexts])
    rows.forEach((r, i) => (r.reasoning = back[i]))
    if (ai) categories = categories.map((c, i) => ({ ...c, name: back[reasons.length + 2 * i], definition: back[reasons.length + 2 * i + 1] }))
  }
  return acToProposals(rows, units, categories, data, refs)
}
