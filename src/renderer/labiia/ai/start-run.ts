/**
 * Starting an automatic AI analysis from its settings screen.
 *
 * `startRun` gives the project its id for AI analyses (the first time),
 * names the new analysis, builds its files and manifest, hands them to the
 * backend, adds the analysis to the project's index (which marks the
 * project changed, since the index is saved with it) and asks for AI
 * Results to open on it.
 *
 * - The manifest's `projectId` and `createdAt` are set here, for both
 *   kinds: an analysis delivers its results only to the project it started
 *   in, and the backend refuses a manifest without the project's id.
 * - A content analysis on the project's codebook needs a definition for
 *   every category: a code without a description is refused here, with a
 *   clear message, instead of stopping the run later.
 * - One analysis runs at a time: the screens disable Run while one is
 *   running, and the helper refuses a second start anyway.
 * - The files and the settings handed over are what may be sent (outgoing.ts):
 *   nothing sensitive is in the analysis folder, which the model reads.
 */
import { create } from 'zustand'
import { t } from '../../i18n'
import type { AnalysisInitData } from '../../models/types'
import { useProjectStore } from '../../stores/project-store'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { codebookFromProject, type AcCategory } from './ac-codebook'
import { packChunks } from '../../../helper/ai/anonymize-text'
import { anonymizeBudget } from '../../../helper/ai/budget'
import { analysisLanguage } from './analysis-language'
import { acRunFiles, acRunSpec, exampleUnits, examplesAreAnonymized, sentText, type AcSpec } from './ac-run'
import { AC_BATCH, estimateAc, type Paragraph } from './ac-units'
import { corpusFiles, runFiles } from './atr-corpus'
import { withParagraphs } from './document-paragraphs'
import { acOutgoing, atrOutgoing } from './outgoing'
import { projectMaskFingerprint, projectMasker } from '../redaction'
import { atrRunSpec, estimateAtr, type AtrSpec } from './atr-run'
import { ensureProjectId, updateAiAnalyses } from './ai-project'
import { aiFor, projectKey } from './ai-project-state'
import type { ModelConfig, ServiceId } from './types'

export type AnalysisSpec = AtrSpec | AcSpec

/** A start refused before anything was sent: `key` is an i18n key. */
export class StartRunError extends Error {
  constructor(
    readonly key: string,
    readonly params: Record<string, string | number> = {}
  ) {
    super(key)
    this.name = 'StartRunError'
  }
}

/** The text of a failed start, in the interface language. The helper's
 *  refusals arrive as i18n keys (`labiia.ai.oneRunAtATime`); anything else
 *  gets the general message, never the backend's own text. */
export function startErrorText(e: unknown): string {
  if (e instanceof StartRunError) return t(e.key, e.params)
  const text = typeof e === 'string' ? e : e instanceof Error ? e.message : ''
  if (/^labiia\.[\w.]+$/.test(text) && i18nHas(text)) return t(text)
  return t('labiia.ai.spec.startFailed')
}

function i18nHas(key: string): boolean {
  return t(key) !== key
}

/** A new analysis's id: its kind, the time and a random part (letters, digits and `-` only). */
export function newRunId(kind: 'atr' | 'ac', now = new Date()): string {
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14)
  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
  return `${kind}-${stamp}-${random}`
}

// ── Which analysis is running ─────────────────────────────────────────

/** The analysis this window knows to be running, kept from the run's progress events. */
export const useAiRunState = create<{ runningId: string | null }>(() => ({ runningId: null }))

let unwatch: (() => void) | null = null

/** Follows the runs' progress (once per window), so Run knows when one is running. */
export function watchRuns(): void {
  if (unwatch || typeof window === 'undefined' || !window.api?.ai?.onRunProgress) return
  unwatch = window.api.ai.onRunProgress((p) => {
    const { runningId } = useAiRunState.getState()
    if (p.status === 'running') {
      if (runningId !== p.id) useAiRunState.setState({ runningId: p.id })
    } else if (runningId === p.id) useAiRunState.setState({ runningId: null })
  })
}

/** Stops following the runs (a window closing, or a test starting over). */
export function stopWatchingRuns(): void {
  unwatch?.()
  unwatch = null
  useAiRunState.setState({ runningId: null })
}

/** Whether the backend lists a running analysis of the open project. Runs
 *  of other projects are caught by the helper, which refuses a second start. */
export async function projectHasRunningAnalysis(): Promise<boolean> {
  const ai = aiFor(useProjectStore.getState())
  if (!ai) return false
  try {
    return (await window.api.ai.runList(ai.projectId)).some((r) => r.status === 'running')
  } catch {
    return false
  }
}

// ── Opening AI Results ────────────────────────────────────────────────

/**
 * A request to show AI Results on one analysis. The Results screen listens
 * to this store and opens when `seq` changes; with no screen listening the
 * request just stays here, so starting a run never depends on it.
 */
export const useAiResultsRequest = create<{ runId: string | null; seq: number }>(() => ({ runId: null, seq: 0 }))

export function requestAiResults(runId: string): void {
  useAiResultsRequest.setState((s) => ({ runId, seq: s.seq + 1 }))
}

// ── The first send to a service ───────────────────────────────────────

/** Whether the researcher has not yet been told that the corpus goes to `service`. */
export async function firstSendPending(service: ServiceId): Promise<boolean> {
  try {
    return !(await window.api.ai.settingsGet()).firstSendSeen.includes(service)
  } catch {
    return true
  }
}

export async function markFirstSendSeen(service: ServiceId): Promise<void> {
  const seen = (await window.api.ai.settingsGet().catch(() => null))?.firstSendSeen ?? []
  if (!seen.includes(service)) await window.api.ai.settingsSet({ firstSendSeen: [...seen, service] })
}

// ── Why Run is disabled ───────────────────────────────────────────────

export type RunBlocker = 'noService' | 'noModel' | 'noSecondary' | 'noQuestion' | 'emptyCorpus' | 'noCategories' | 'running' | 'unsaved' | 'reading' | 'appNotAllowed'

export const BLOCKER_KEYS: Record<RunBlocker, string> = {
  noService: 'labiia.ai.spec.blocked.noService',
  noModel: 'labiia.ai.spec.blocked.noModel',
  noSecondary: 'labiia.ai.spec.blocked.noSecondary',
  noQuestion: 'labiia.ai.spec.blocked.noQuestion',
  emptyCorpus: 'labiia.ai.spec.blocked.emptyCorpus',
  noCategories: 'labiia.ai.spec.blocked.noCategories',
  running: 'labiia.ai.oneRunAtATime',
  unsaved: 'labiia.ai.spec.blocked.unsaved',
  reading: 'labiia.ai.spec.blocked.reading',
  appNotAllowed: 'labiia.ai.spec.blocked.appNotAllowed'
}

/** Whether an app the researcher works in does part of the analysis. */
export const usesConnectedApp = (...models: (ModelConfig | null)[]): boolean => models.some((m) => m?.service === 'connected-app')

/** Every reason Run cannot start now, in the order the screen lists them. */
export function runBlockers(o: {
  anyConnected: boolean
  main: ModelConfig | null
  /** Another model was asked for but none is chosen: never replaced by the main one unasked. */
  secondaryMissing?: boolean
  question: string
  corpusEmpty: boolean
  noCategories?: boolean
  running: boolean
  saved: boolean
  /** The documents' paragraphs are still being read. */
  reading?: boolean
  /** The app the researcher works in was chosen, and AI apps may not use this project. */
  appNotAllowed?: boolean
}): RunBlocker[] {
  const out: RunBlocker[] = []
  if (!o.anyConnected) out.push('noService')
  else if (!o.main || !o.main.model.trim()) out.push('noModel')
  if (o.anyConnected && o.secondaryMissing) out.push('noSecondary')
  if (!o.question.trim()) out.push('noQuestion')
  if (o.corpusEmpty) out.push('emptyCorpus')
  if (o.noCategories) out.push('noCategories')
  if (o.running) out.push('running')
  if (!o.saved) out.push('unsaved')
  if (o.reading) out.push('reading')
  if (o.appNotAllowed) out.push('appNotAllowed')
  return out
}

// ── The content analysis's calls beyond classification ────────────────

/** Mirrors src/helper/ai/ac-induce.ts (`AC_PILOT`). */
const AC_PILOT = 30
/** About how many calls the AI builds its codebook in, for the run's call
 *  ceiling (src/helper/ai/ac-induce.ts: a draft, its fixes and the review). */
const AC_INDUCTION_CALLS = 10

/**
 * What a content analysis asks besides the classification `estimateAc`
 * counts, so the warning declares it:
 * - AI mode: the model builds the codebook (`induction`, a few calls) and
 *   the program classifies a pilot of up to 30 units once each (`pilot`);
 * - anonymisation on: the corpus goes in chunks of a quarter of the
 *   model's context to find the names (`anonymize`), cut as the helper
 *   cuts them (whole units, `packChunks`, `anonymizeBudget`).
 * The pilot and induction counts are approximate, like the rest of the estimate.
 */
export function acExtraCalls(spec: Pick<AcSpec, 'mode' | 'anonymize' | 'main'>, units: Paragraph[], categories: AcCategory[] = []): { pilot: number; induction: boolean; anonymize: number } {
  const pilotUnits = Math.min(AC_PILOT, units.length)
  const pilotWhole = Math.min(pilotUnits, units.filter((u) => u.whole).length)
  const pilot = spec.mode === 'ai' && pilotUnits > 0 ? Math.ceil((pilotUnits - pilotWhole) / AC_BATCH) + pilotWhole : 0
  const chunksOf = (texts: { unitId: string; text: string }[]): number =>
    packChunks(texts.map((u) => `[${u.unitId}]\n${u.text}`), anonymizeBudget(spec.main)).length
  const anonymize = spec.anonymize
    ? chunksOf(units.map((u) => ({ unitId: u.unitId, text: sentText(u).text }))) + (examplesAreAnonymized(spec) ? chunksOf(exampleUnits(categories)) : 0)
    : 0
  return { pilot, induction: spec.mode === 'ai' && units.length > 0, anonymize }
}

// ── Starting ──────────────────────────────────────────────────────────

/** The project as the analyses read it (the same data as the lexical analyses). */
export function analysisData(): AnalysisInitData {
  return buildAnalysisInitData('word-frequencies')
}

function prepare(kind: 'atr' | 'ac', spec: AnalysisSpec, data: AnalysisInitData, id: string) {
  const language = analysisLanguage()
  if (kind === 'atr') {
    const { spec: atr, corpus } = atrOutgoing(data, spec as AtrSpec, language, projectMasker())
    if (corpusFiles(corpus.files).length === 0) throw new StartRunError(BLOCKER_KEYS.emptyCorpus)
    const estimate = estimateAtr(atr, corpus)
    return {
      // The estimate sizes the helper's ceiling on the run's model calls.
      runSpec: { ...atrRunSpec(atr, id, corpus, language), estimatedCalls: estimate.callsMax + estimate.anonymize },
      manifest: {
        ...corpus.manifest,
        question: atr.question.trim(),
        service: atr.main.service,
        model: atr.main.model,
        ...(atr.secondary ? { secondaryService: atr.secondary.service, secondaryModel: atr.secondary.model } : {}),
        source: atr.source,
        depth: atr.depth
      } as Record<string, unknown>,
      files: runFiles(corpus.files)
    }
  }
  const chosen = spec as AcSpec
  if (chosen.mode === 'project') {
    // Checked on the project itself, to name the codes as the person wrote them.
    const codebook = codebookFromProject(data, chosen.categoryCodes)
    if (codebook.missingDefinition.length) {
      const names = codebook.missingDefinition.map((g) => data.codes.find((c) => c.guid === g)?.name ?? g)
      throw new StartRunError('labiia.ai.spec.missingDefinition', { names: names.join(', ') })
    }
    if (codebook.categories.length === 0) throw new StartRunError(BLOCKER_KEYS.noCategories)
  }
  const { spec: ac, units, categories, names } = acOutgoing(data, chosen, projectMasker())
  if (units.length === 0) throw new StartRunError(BLOCKER_KEYS.emptyCorpus)
  const built = acRunFiles(ac, units, categories, names)
  const extra = acExtraCalls(ac, units, categories)
  const estimatedCalls = estimateAc(units).calls + extra.pilot + extra.anonymize + (extra.induction ? AC_INDUCTION_CALLS : 0)
  return { runSpec: { ...acRunSpec(ac, id, categories, language), estimatedCalls }, manifest: built.manifest, files: runFiles(built.files) }
}

/**
 * Starts an analysis of the open project and returns its id. `data` is the
 * project as the analyses read it (built from the open project when not
 * given). Rejects with a `StartRunError` when the settings cannot run, or
 * with the backend's refusal; nothing is added to the project then.
 */
export async function startRun(kind: 'atr' | 'ac', spec: AnalysisSpec, data: AnalysisInitData = analysisData()): Promise<string> {
  const id = newRunId(kind)
  const mask = projectMaskFingerprint()
  const ready = kind === 'ac' ? await withParagraphs(data, spec.documents) : data
  const { runSpec, manifest, files } = prepare(kind, spec, ready, id)
  const projectId = ensureProjectId()
  const owner = projectKey(useProjectStore.getState())
  const createdAt = new Date().toISOString()
  watchRuns()
  await window.api.ai.runStart(runSpec, { ...manifest, projectId, createdAt }, files)
  useAiRunState.setState({ runningId: id })
  // The run belongs to the project it started in and keeps going; if
  // another project was opened meanwhile, that project's index never gets it.
  if (projectKey(useProjectStore.getState()) !== owner) return id
  updateAiAnalyses((analyses) => [
    ...analyses,
    {
      id,
      kind,
      createdAt,
      service: spec.main.service,
      model: spec.main.model,
      question: spec.question.trim(),
      status: 'running',
      anonymize: spec.anonymize,
      proposalsDelivered: false,
      mask,
      language: analysisLanguage()
    }
  ])
  requestAiResults(id)
  return id
}
