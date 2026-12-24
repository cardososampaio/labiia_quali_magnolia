/**
 * Each finished content analysis made with the project's codebook, as a coder
 * of the agreement tool: what the AI answered, unit by unit — not what was
 * left of it after the approvals.
 *
 * The analysis's files are read the first time the coders are asked for. What
 * is in them is checked against the project's text each time: a unit whose
 * text changed is left out and counted, as are units without a majority or
 * with a failed call. A unit answered with no category is one the AI judged.
 */
import { partName } from '../../../helper/ai/parts'
import { openProjectCoder } from '../../components/Analysis/intercoder/load-coders'
import type { PlainTextSelection, TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { i18n, t } from '../../i18n'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { registerVirtualCoders, virtualCodersChanged, type CoderUnit, type VirtualCoder } from '../agreement/virtual-coders'
import { blockStretches } from '../redaction/ai'
import { AC_CODEBOOK_FILE, AC_EXAMPLES_INDEX, AC_UNITS_FILE } from './ac-run'
import { AC_RESULTS_FILE } from './ac-to-project'
import { unitHash } from './ac-units'
import { aiFor, projectKey, useAiState, type AnalysisIndex } from './ai-project-state'
import { sourceTexts, textKey } from './atr-to-project'

const LABEL_LENGTH = 60

type StoredUnit = CoderUnit & { unitId: string; hash?: string; hidden: [number, number][] }

/** What an analysis's files say, whatever the project's text is now. */
interface Read {
  units: StoredUnit[]
  /** unitId → the codes of its answer; a unit without an entry has no valid one. */
  answers: Map<string, string[]>
  examples: boolean
  masked: boolean
}

/** By project and analysis; null while reading, or when it can't be a coder. */
const reads = new Map<string, Read | null>()

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const json = (text: string): unknown => JSON.parse(text.replace(/^\uFEFF/, ''))
const jsonLines = (text: string): Record<string, unknown>[] =>
  text.split('\n').flatMap((line) => {
    if (!line.trim()) return []
    try {
      return [obj(JSON.parse(line))]
    } catch {
      return [] // a line cut short by an interrupted write
    }
  })

async function readAnalysis(id: string): Promise<Read | null> {
  const file = (path: string): Promise<string> => window.api.ai.analysisReadAll(id, path)
  const optional = async (path: string): Promise<string | null> => file(path).catch(() => null)
  const manifest = obj(json(await file('labiia-manifesto.json')))
  // Categories the model made up are no codes of the project.
  if (manifest.mode !== 'project') return null

  const categories = new Map<string, string>()
  let examples = (await optional(AC_EXAMPLES_INDEX)) !== null
  for (const c of json(await file(AC_CODEBOOK_FILE)) as unknown[]) {
    const o = obj(c)
    if (typeof o.ref === 'string' && typeof o.codeGuid === 'string') categories.set(o.ref.trim().toUpperCase(), o.codeGuid)
    if ([o.examplesPos, o.examplesNeg].some((l) => Array.isArray(l) && l.length)) examples = true
  }

  const units: StoredUnit[] = jsonLines(await file(AC_UNITS_FILE)).flatMap((u) => {
    if (typeof u.unitId !== 'string' || typeof u.sourceGuid !== 'string' || typeof u.start !== 'number' || typeof u.end !== 'number') return []
    const cell = obj(u.surveyCell)
    return [{
      unitId: u.unitId, sourceGuid: u.sourceGuid, start: u.start, end: u.end,
      ...(typeof cell.respondentId === 'string' && typeof cell.questionId === 'string'
        ? { surveyCell: { respondentId: cell.respondentId, questionId: cell.questionId } }
        : {}),
      ...(typeof u.hash === 'string' ? { hash: u.hash } : {}),
      hidden: Array.isArray(u.hidden) ? (u.hidden as [number, number][]).filter((r) => Array.isArray(r) && Number.isInteger(r[0]) && Number.isInteger(r[1])) : []
    }]
  })

  let results = await file(AC_RESULTS_FILE)
  for (let i = 1; ; i++) {
    const more = await optional(partName(AC_RESULTS_FILE, i))
    if (more === null) break
    results += more
  }
  const answers = new Map<string, string[]>()
  for (const row of jsonLines(results)) {
    if (typeof row.unitId !== 'string') continue
    // A unit classified twice (a resumed run) counts once: its last line.
    // "No category fits" is a judgement too: the AI left the unit uncoded.
    if ((row.status !== 'ok' && row.status !== 'sem_categoria') || !Array.isArray(row.categories)) {
      answers.delete(row.unitId)
      continue
    }
    answers.set(row.unitId, row.categories.flatMap((r) => categories.get(String(r).trim().toUpperCase()) ?? []))
  }

  return { units, answers, examples, masked: manifest.anonymize === true || units.some((u) => u.hidden.length > 0) }
}

const keyOf = (id: string): string => `${projectKey(useProjectStore.getState())} ${id}`

function startReading(id: string): void {
  const key = keyOf(id)
  if (reads.has(key)) return
  reads.set(key, null)
  void readAnalysis(id)
    .then((read) => {
      if (!read) return
      reads.set(key, read)
      virtualCodersChanged()
    })
    // Not on this machine (yet), or damaged: not offered, and tried again
    // the next time the coders are asked for.
    .catch((err) => {
      reads.delete(key)
      console.warn('AI coder:', err)
    })
}

interface Judged {
  /** Units the AI answered about, whose text is as it was. */
  units: (StoredUnit & { codes: string[] })[]
  changed: number
  unanswered: number
}

function judge(read: Read, texts: Record<string, string>): Judged {
  const points = new Map<string, string[]>()
  const out: Judged = { units: [], changed: 0, unanswered: 0 }
  for (const unit of read.units) {
    const codes = read.answers.get(unit.unitId)
    if (!codes) {
      out.unanswered++
      continue
    }
    const key = textKey(unit.sourceGuid, unit.surveyCell)
    const text = texts[key]
    let chars = points.get(key)
    if (!chars && text !== undefined) points.set(key, (chars = Array.from(text)))
    const valid = !!chars && unit.start >= 0 && unit.start < unit.end && unit.end <= chars.length
    if (!valid || (unit.hash !== undefined && unit.hash !== unitHash(blockStretches(chars!.slice(unit.start, unit.end).join(''), unit.hidden)))) {
      out.changed++
      continue
    }
    out.units.push({ ...unit, codes })
  }
  return out
}

/** The project's sources with the AI's codings in place of everyone's. */
function codedSources(sources: TextSource[], units: Judged['units']): TextSource[] {
  const bySource = new Map<string, PlainTextSelection[]>()
  units.forEach((u, i) => {
    if (!u.codes.length) return
    let list = bySource.get(u.sourceGuid)
    if (!list) bySource.set(u.sourceGuid, (list = []))
    const guid = `ai-unit-${i}`
    list.push({
      guid, name: '', startPosition: u.start, endPosition: u.end,
      ...(u.surveyCell ? { surveyCell: u.surveyCell } : {}),
      codings: [...new Set(u.codes)].map((codeGuid) => ({ guid: `${guid}-${codeGuid}`, codeGuid }))
    } as PlainTextSelection)
  })
  return sources.map((s) => ({ ...s, selections: bySource.get(s.guid) ?? [] }))
}

function noticeOf(analysis: AnalysisIndex, read: Read, judged: Judged): string {
  const line = (key: string, params?: Record<string, unknown>): string => t(`labiia.ai.coder.${key}`, params ?? {})
  return [
    line('byUnit'),
    line('codes'),
    read.examples ? line('examples') : '',
    read.masked || analysis.mask ? line('masked') : '',
    judged.changed ? line('changed', { count: judged.changed }) : '',
    judged.unanswered ? line('unclassified', { count: judged.unanswered }) : ''
  ].filter(Boolean).join(' ')
}

function dateOf(iso: string): string {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'short', timeStyle: 'short' }).format(at)
}

export function aiCoders(): VirtualCoder[] {
  const analyses = (aiFor(useProjectStore.getState())?.analyses ?? []).filter((a) => a.kind === 'ac' && a.status === 'done')
  if (!analyses.length) return []
  analyses.forEach((a) => startReading(a.id))
  const ready = analyses.flatMap((a) => {
    const read = reads.get(keyOf(a.id))
    return read ? [{ a, read }] : []
  })
  if (!ready.length) return []
  const texts = sourceTexts(buildAnalysisInitData('word-frequencies'))
  const present = new Set(useDocumentStore.getState().sources.map((s) => s.guid))

  return ready.flatMap(({ a, read }): VirtualCoder[] => {
    const judged = judge(read, texts)
    const units = judged.units.filter((u) => present.has(u.sourceGuid))
    if (!units.length) return []
    const question = a.question.trim().replace(/\s+/g, ' ')
    const chars = Array.from(question)
    const name = chars.length > LABEL_LENGTH ? `${chars.slice(0, LABEL_LENGTH).join('').trimEnd()}…` : question || dateOf(a.createdAt)
    const label = t('labiia.ai.coder.label', { name })
    return [{
      id: a.id,
      label,
      description: t('labiia.ai.coder.description', { model: a.model, count: units.length, date: dateOf(a.createdAt) }),
      documents: [...new Set(units.map((u) => u.sourceGuid))],
      notice: noticeOf(a, read, judged),
      units,
      load: () => {
        const open = openProjectCoder()
        return { ...open, label, attributes: undefined, sources: codedSources(open.sources, units) }
      }
    }]
  })
}

let installed = false

/** Offer the AI's analyses as coders (once, in the main window). */
export function installAiCoders(): void {
  if (installed) return
  installed = true
  registerVirtualCoders(aiCoders)
  // A finished or deleted analysis, or another project, changes the offer.
  useAiState.subscribe(() => virtualCodersChanged())
}
