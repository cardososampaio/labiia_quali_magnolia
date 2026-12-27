/**
 * A long analysis run: starts at once, reports by events, and keeps its
 * state in the analysis folder (`estado.json`) after every step, so a run
 * stopped at any moment (pause, a usage limit, a lost sign-in, the helper
 * killed with the program) resumes from disk.
 *
 * - Up to `MAX_RUNS` runs at once, each with its own state, folder, language
 *   and steps; one more is refused with `TOO_MANY_RUNS`. Only one of them may
 *   be done by the app the researcher works in (`ONE_CONNECTED_APP`), which
 *   asks for its steps without saying of which analysis.
 * - Pause and cancel take effect before the next model call; a call in
 *   flight is aborted. The files already written stay.
 * - A usage limit ends the run as `limit`, with the reset time and the
 *   usage page when the service gives them; a lost credential ends it as
 *   `paused`, with a key that asks to reconnect.
 * - A run makes at most `callCap` model calls (5 times the window's
 *   estimate, or `CALL_CAP_DEFAULT` without one), counted across segments,
 *   subagents and resumes. Reaching it pauses the run with
 *   `CALL_LIMIT_KEY`; Resume allows one more round of the same size, so a
 *   model that keeps calling tools never runs without end.
 * - With anonymisation on, the thematic analysis anonymises the whole
 *   corpus before its first agent call (`anonymize.ts`, shared with the
 *   content analysis) and the model works on `corpus-anonimizado/`; its
 *   tools refuse `corpus/`.
 *
 * Events carry the run's numbers, file names and short codes: never corpus
 * text, the first message, the anonymisation table, a key or a token. The
 * state file holds the conversation (which the resume needs) but never a key
 * or a token: the spec is rebuilt from its known fields before it is kept.
 */
import { callRust, emit } from '../protocol'
import { runAgent, type AgentHooks, type AgentResult, type AgentState, type SubagentSnapshot } from './agent'
import { anonymizeCorpus, RunStop, type AnonProgress } from './anonymize'
import { fileChunks } from './anonymize-text'
import { anonymizeBudget, MAX_RUNS } from './budget'
import { APP_ERROR_KEYS, AuthError, ERROR_MESSAGE_MAX, LimitError, providerErrorKey, scrub } from './providers/errors'
import { SERVICE_PRESETS } from './providers/presets'
import type { ModelConfig, ServiceId } from './providers/types'
import { blockTools, loadToolDescriptions, toolsForRun } from './tools'
import { classifyRun, parseAcSpec, type AcRunSpec } from './ac'
import { idiomaDe, type Idioma } from './idioma'
import { closeSteps, openSteps, withSteps } from './hosted'
import type { StepQueue } from './hosted/steps'
import { CONNECTED_APP, isHosted } from './providers/hosted'
import { noIdioma } from './idioma-motor'
import { conduzir, type AtrPedido } from './atr-conduzida/motor'
import { parseAd, parseTf, type AdPedido, type TfPedido } from './metodos/pedidos'
import { corpusDocument, type Activity, type Count, type RunDetail } from './progress-detail'

export type { AcRunSpec }

export interface RunSpec {
  id: string
  kind: 'atr' | 'ac' | 'tf' | 'ad'
  main: ModelConfig
  secondary?: ModelConfig
  anonymize: boolean
  system: string
  firstMessage: string
  doneFiles: string[]
  ac?: AcRunSpec
  /** The window's estimate of the run's model calls; it sizes `callCap`. */
  estimatedCalls?: number
  /** `2` for a thematic analysis created with the guided flow (corpus blocks,
   *  gates before each phase, the rival kept apart until F4). An analysis
   *  created before it has none and resumes with the rules it started under. */
  atrFlow?: 2 | 3
  /** What the researcher chose, for the analysis led by the program
   *  (`atrFlow: 3`, `atr-conduzida/`). */
  atr?: AtrPedido
  /** The same for a grounded theory (`tf`) and a discourse analysis (`ad`). */
  tf?: TfPedido
  ad?: AdPedido
  /** The language the analysis was created in: its instructions, method and
   *  files stay in it when it is resumed, whatever the interface's language
   *  is then. An analysis without it is in Portuguese. */
  language?: Idioma
}

export type RunStatus = 'running' | 'paused' | 'limit' | 'interrupted' | 'done' | 'error' | 'cancelled'

export interface RunProgress {
  id: string
  /** The analysis kind, so the program can name it in a notification. */
  kind?: RunSpec['kind']
  status: RunStatus
  phase?: string
  /** What the run is doing and its counts (`progress-detail.ts`). */
  detail?: RunDetail
  calls: number
  files: number
  lastFile?: string
  resetsAt?: string
  manageUrl?: string
  errorKey?: string
  errorDetail?: string
}

/** Why a run stopped, as the window shows it. */
export interface RunError {
  key: string
  detail?: string
  resetsAt?: string
  manageUrl?: string
}

export interface RunState {
  version: 1
  spec: RunSpec
  status: RunStatus
  main: AgentState
  /** The subagent the main analyst waits on, if one is in progress. */
  sub?: SubagentSnapshot
  /** The evaluators working in parallel, one snapshot each (guided flow). */
  subs?: SubagentSnapshot[]
  calls: number
  updatedAt: string
  error?: RunError
  /** The model call count at which the run pauses (see `callCap`). */
  callCeiling?: number
  /** What the window shows of the run; kept so a paused or finished run
   *  still shows where it stopped and how long it ran. */
  detail?: RunDetail
  /** The corpus documents opened so far, so the count holds across resumes. */
  readDocs?: string[]
}

export const PROGRESS_EVENT = 'ai:run-progress'
export const TOO_MANY_RUNS = 'labiia.ai.tooManyRuns'
export const ONE_CONNECTED_APP = 'labiia.ai.oneConnectedApp'
export const RUN_FAILED_KEY = 'labiia.ai.run.failed'
export const LIMIT_KEY = 'labiia.ai.connection.limitReached'
export const CALL_LIMIT_KEY = 'labiia.ai.run.callLimit'
/** Model calls a run may make without an estimate. */
export const CALL_CAP_DEFAULT = 600
/** How many times the estimate a run may make. */
export const CALL_CAP_FACTOR = 5

/** The model calls one round of a run may make. */
export function callCap(spec: Pick<RunSpec, 'estimatedCalls'>): number {
  return spec.estimatedCalls ? CALL_CAP_FACTOR * spec.estimatedCalls : CALL_CAP_DEFAULT
}
/** How long `pauseAll` waits for the run to save and stop. */
export const PAUSE_ALL_WAIT_MS = 4500

/** What runs a spec: the agent loop for the thematic analysis, the
 *  classification engine (`ac.ts`) for the content analysis. */
export type RunEngine = (spec: RunSpec, hooks: AgentHooks, resume?: AgentState) => Promise<AgentResult>

/** The thematic analysis's state: the agent's, and the anonymisation's
 *  progress before the agent starts. */
type AtrState = AgentState & { anon?: AnonProgress & { done?: true } }

const CORPUS_PREFIX = 'corpus/'

/** The corpus files of a thematic analysis, as the program reads them. */
async function corpusFilesOf(id: string): Promise<{ path: string; text: string }[]> {
  const entries = (await callRust<{ path: string }[]>('ai.workspace.list', { id })) ?? []
  const out: { path: string; text: string }[] = []
  for (const e of entries) {
    if (!e.path.startsWith(CORPUS_PREFIX)) continue
    out.push({ path: e.path, text: (await callRust<{ text: string }>('ai.workspace.readAll', { id, path: e.path })).text })
  }
  return out
}

/** Anonymises the corpus of a thematic analysis before its agent starts.
 *  Returns the state the agent starts from, or the result that ends the run. */
async function anonymizeAtr(spec: RunSpec, hooks: AgentHooks, from?: AtrState): Promise<AtrState | AgentResult> {
  const state: AtrState = from ? structuredClone(from) : initialState(spec)
  const progress: AnonProgress = state.anon ?? {}
  state.anon = progress
  const save = async (): Promise<void> => {
    try {
      await hooks.save(structuredClone(state))
    } catch {
      throw new RunStop('error', 'state-save-failed')
    }
  }
  const finish = (status: AgentResult['status'], error?: string, cause?: Error): AgentResult => ({
    status,
    text: '',
    filesWritten: [...state.filesWritten],
    ...(error !== undefined ? { error } : {}),
    ...(cause ? { cause } : {}),
    calls: state.calls
  })
  try {
    const chunks = fileChunks(await corpusFilesOf(spec.id), anonymizeBudget(spec.main))
    let anon: Count = { done: progress.anonChunk ?? 0, total: chunks.length }
    const note = (): void => hooks.progress({ calls: state.calls, phase: 'anonymize', anon, activity: { kind: 'anonymize' } })
    note()
    await anonymizeCorpus({
      runId: spec.id,
      kind: spec.kind,
      model: spec.main,
      chunks,
      hooks,
      progress,
      counted: () => {
        state.calls += 1
        note()
      },
      chunkDone: (done) => {
        anon = { done, total: chunks.length }
        note()
      },
      save
    })
    state.anon = { done: true }
    await save()
    return state
  } catch (err) {
    if (!(err instanceof RunStop)) return finish('error', 'anonymization-failed')
    try {
      await hooks.save(structuredClone(state))
    } catch {
      // The stop's own cause is the one to report.
    }
    return finish(err.status, err.status === 'error' ? err.code : undefined, err.failure)
  }
}

/** What a new segment of the thematic analysis reads first: the notes, the
 *  skill and the references of the current phase, and from the phases
 *  already written only what the notes point to. A restart that rereads
 *  every reference and every phase file fills a third of the context. */
const ATR_RESTART =
  'Leia primeiro as notas. Depois leia skill/SKILL.md e, das referências, só as da fase atual. ' +
  'Das fases já gravadas, leia só o que as notas apontarem como necessário para a fase atual.'
/** In the guided flow, where a new segment finds which blocks are closed:
 *  the record the program keeps, not the model's memory of it. */
const ATR_RESTART_BLOCKS =
  'Os blocos já fechados, por fase, estão em programa/blocos-estado.jsonl: leia esse arquivo e continue do primeiro bloco aberto da fase atual.'
/** The first line of the thematic analysis's continuity notes, so a new
 *  segment knows the phase and does not redo a phase already written. */
const ATR_NOTES =
  'A primeira linha das notas é: "Fase atual: FX; fases gravadas: F0..FY; avaliadores abertos: …; próximo passo: …". ' +
  'Depois, a lista dos arquivos que a fase atual precisa.'

async function agentEngine(spec: RunSpec, hooks: AgentHooks, resume?: AgentState): Promise<AgentResult> {
  let from: AtrState | undefined = resume
  if (spec.anonymize && !from?.anon?.done) {
    const anonymized = await anonymizeAtr(spec, hooks, from)
    if ('status' in anonymized) return anonymized
    from = anonymized
  }
  if (spec.atrFlow === 3 || spec.kind === 'tf' || spec.kind === 'ad') return conduzir(spec, hooks, from ? structuredClone(from) : { ...initialState(spec), turns: [] })
  const descriptions = await loadToolDescriptions()
  const tools = [...toolsForRun(descriptions, { anonymize: spec.anonymize, guided: !!spec.atrFlow }), ...(spec.atrFlow ? blockTools : [])]
  return runAgent(
    {
      runId: spec.id,
      role: 'main',
      model: spec.main,
      system: spec.system,
      firstMessage: spec.firstMessage,
      tools,
      doneFiles: spec.doneFiles,
      sessionId: spec.id,
      callLog: { conversa: 'principal' },
      restartGuide: spec.atrFlow ? `${ATR_RESTART} ${ATR_RESTART_BLOCKS}` : ATR_RESTART,
      ...(spec.atrFlow ? { blocksAs: 'principal' as const } : {}),
      notesGuide: ATR_NOTES,
      ...(spec.secondary ? { secondaryModel: spec.secondary } : {}),
      ...(spec.anonymize ? { corpusHidden: true } : {}),
      ...(spec.atrFlow ? { flow: spec.atrFlow, autoRival: true as const } : {})
    },
    hooks,
    from
  )
}

/** Engines by kind; tests may plug in their own. */
export const runEngines: Partial<Record<RunSpec['kind'], RunEngine>> = {}

const engineFor = (kind: RunSpec['kind']): RunEngine => runEngines[kind] ?? (kind === 'ac' ? classifyRun : agentEngine)

// ---------------------------------------------------------------- the spec

const EFFORTS = new Set(['max', 'xhigh', 'high', 'medium', 'low'])
const ID = /^[A-Za-z0-9_-]{1,64}$/

function invalid(field: string): never {
  throw new Error(`invalid-run-spec: ${field}`)
}

/** Only the known fields of a model: whatever else came along (a key, a
 *  token) is left behind. */
function modelOf(value: unknown, field: string): ModelConfig {
  const m = (value ?? {}) as Record<string, unknown>
  if (typeof m.service !== 'string' || !Object.hasOwn(SERVICE_PRESETS, m.service)) invalid(field)
  if (typeof m.model !== 'string' || !m.model.trim()) invalid(field)
  if (typeof m.effort !== 'string' || !EFFORTS.has(m.effort)) invalid(field)
  const out: ModelConfig = { service: m.service as ServiceId, model: m.model, effort: m.effort as ModelConfig['effort'] }
  if (typeof m.contextTokens === 'number' && Number.isFinite(m.contextTokens) && m.contextTokens > 0) {
    out.contextTokens = m.contextTokens
  }
  return out
}

/** The choices of an analysis led by the program, rebuilt from the known fields. */
function parseAtr(raw: unknown): AtrPedido {
  const a = (raw ?? {}) as Record<string, unknown>
  if (typeof a.question !== 'string' || !a.question.trim()) invalid('atr.question')
  if (a.depth !== 'rapida' && a.depth !== 'essencial' && a.depth !== 'aprofundada') invalid('atr.depth')
  if (a.source !== 'documents' && a.source !== 'codes') invalid('atr.source')
  return { question: a.question, depth: a.depth, source: a.source, ...(typeof a.context === 'string' && a.context.trim() ? { context: a.context } : {}) }
}

/** A run spec rebuilt from its known fields only. */
export function parseSpec(raw: unknown): RunSpec {
  const s = (raw ?? {}) as Record<string, unknown>
  if (typeof s.id !== 'string' || !ID.test(s.id)) invalid('id')
  if (s.kind !== 'atr' && s.kind !== 'ac' && s.kind !== 'tf' && s.kind !== 'ad') invalid('kind')
  if (typeof s.system !== 'string') invalid('system')
  if (typeof s.firstMessage !== 'string' || !s.firstMessage) invalid('firstMessage')
  if (!Array.isArray(s.doneFiles) || s.doneFiles.some((f) => typeof f !== 'string')) invalid('doneFiles')
  const spec: RunSpec = {
    id: s.id,
    kind: s.kind,
    main: modelOf(s.main, 'main'),
    anonymize: s.anonymize === true,
    system: s.system,
    firstMessage: s.firstMessage,
    doneFiles: [...(s.doneFiles as string[])]
  }
  if (s.secondary !== undefined && s.secondary !== null) spec.secondary = modelOf(s.secondary, 'secondary')
  if (typeof s.estimatedCalls === 'number' && Number.isInteger(s.estimatedCalls) && s.estimatedCalls > 0) {
    spec.estimatedCalls = s.estimatedCalls
  }
  if (spec.kind === 'atr' && (s.atrFlow === 2 || s.atrFlow === 3)) spec.atrFlow = s.atrFlow
  if (spec.atrFlow === 3) spec.atr = parseAtr(s.atr)
  if (spec.kind === 'tf') spec.tf = parseTf(s.tf, invalid)
  if (spec.kind === 'ad') spec.ad = parseAd(s.ad, invalid)
  if (idiomaDe(s.language) !== 'pt') spec.language = idiomaDe(s.language)
  // The content analysis needs its settings; another kind has none.
  if (spec.kind === 'ac') {
    if (!s.ac || typeof s.ac !== 'object' || Array.isArray(s.ac)) invalid('ac')
    spec.ac = parseAcSpec(s.ac)
  }
  return spec
}

// ---------------------------------------------------------------- the run

interface Active {
  id: string
  stop: 'pause' | 'cancel' | null
  controller: AbortController
  done: Promise<void>
  /** Done by the app the researcher works in. */
  connected?: boolean
  /** Held only while it is marked cancelled on disk: not a run in progress. */
  held?: true
}

const active = new Map<string, Active>()
const inProgress = (): Active[] => [...active.values()].filter((r) => !r.held)

/** The status, key and fields of a run that ended. */
export function outcomeOf(result: AgentResult, service: ServiceId): { status: RunStatus; error?: RunError } {
  switch (result.status) {
    case 'done':
      return { status: 'done' }
    case 'paused':
      return { status: 'paused' }
    case 'cancelled':
      return { status: 'cancelled' }
  }
  const cause = result.cause
  if (cause instanceof LimitError) {
    return {
      status: 'limit',
      error: {
        key: LIMIT_KEY,
        ...(cause.resetsAt ? { resetsAt: cause.resetsAt } : {}),
        ...(cause.manageUrl ? { manageUrl: cause.manageUrl } : {})
      }
    }
  }
  if (cause instanceof AuthError) {
    // The message starts with the service that refused (a subagent may use
    // the secondary model's service).
    const named = cause.message.split(':')[0] ?? ''
    const refused = Object.hasOwn(SERVICE_PRESETS, named) ? (named as ServiceId) : service
    const key =
      cause.code === 'app_not_found' || cause.code === 'app_sign_in'
        ? APP_ERROR_KEYS[cause.code]
        : refused === 'chatgpt'
        ? 'labiia.ai.connection.signInAgain'
        : cause.code === 'missing_credential'
          ? 'labiia.ai.connection.noKey'
          : 'labiia.ai.connection.invalidKey'
    return { status: 'paused', error: { key } }
  }
  const detail = result.error ? scrub(result.error, []).slice(0, ERROR_MESSAGE_MAX) : undefined
  return { status: 'error', error: { key: providerErrorKey(cause) ?? RUN_FAILED_KEY, ...(detail ? { detail } : {}) } }
}

function progressOf(id: string, status: RunStatus, calls: number, files: number, extra: Partial<RunProgress> = {}): RunProgress {
  return { id, status, calls, files, ...extra }
}

function errorFields(error?: RunError): Partial<RunProgress> {
  if (!error) return {}
  return {
    errorKey: error.key,
    ...(error.detail ? { errorDetail: error.detail } : {}),
    ...(error.resetsAt ? { resetsAt: error.resetsAt } : {}),
    ...(error.manageUrl ? { manageUrl: error.manageUrl } : {})
  }
}

async function saveState(state: RunState): Promise<void> {
  await callRust('ai.state.save', { id: state.spec.id, state })
}

async function loadState(id: string): Promise<RunState | null> {
  const reply = await callRust<{ state: RunState | null }>('ai.state.load', { id })
  const state = reply?.state
  return state && typeof state === 'object' && state.version === 1 ? state : null
}

function initialState(spec: RunSpec): AgentState {
  return { turns: [{ role: 'user', content: spec.firstMessage }], segment: 1, idle: 0, calls: 0, filesWritten: [] }
}

async function execute(run: Active, spec: RunSpec, resume?: RunState): Promise<void> {
  let main: AgentState = resume?.main ?? initialState(spec)
  // A subagent in progress goes on from its saved conversation when the
  // resumed run reopens it; the snapshot is kept until then, so a second
  // pause before it saves again does not lose it.
  const resumeSub = resume?.sub && resume.main?.subOpen === resume.sub.index ? resume.sub : undefined
  let sub: SubagentSnapshot | undefined = resumeSub
  // Only the evaluators the main state still holds open; a state saved
  // before evaluators ran in parallel has none.
  const openParallel = new Set((resume?.main?.parallel ?? []).filter((e) => !e.done).map((e) => e.index))
  const subs = new Map<number, SubagentSnapshot>(
    (Array.isArray(resume?.subs) ? resume.subs : []).filter((s) => s && openParallel.has(s.index)).map((s) => [s.index, s])
  )
  const resumeSubs = [...subs.values()]
  let calls = Math.max(resume?.calls ?? 0, main.calls)
  const files = new Set(main.filesWritten)
  let lastFile: string | undefined
  // The ceiling holds across resumes; a run paused by it gets one more
  // round of the same size when resumed.
  const cap = callCap(spec)
  let ceiling = resume?.callCeiling ?? calls + cap
  if (calls >= ceiling) ceiling = calls + cap
  let ceilingReached = false

  // What the window shows. The time counts only while this process runs
  // the analysis: a pause, a limit or a closed program adds nothing.
  const detail: RunDetail = { ...(resume?.detail ?? {}), activeMs: resume?.detail?.activeMs ?? 0 }
  delete detail.activity
  delete detail.activities
  delete detail.app
  // What each conversation is doing now: 0 is the main analyst (and the
  // subagent it waits on), any other number an evaluator in parallel.
  const lanes = new Map<number, Activity>()
  const readDocs = new Set(resume?.readDocs ?? [])
  let since = Date.now()
  const activeNow = (): number => detail.activeMs + (Date.now() - since)
  const banked = (): RunDetail => {
    detail.activeMs = activeNow()
    since = Date.now()
    return { ...detail }
  }
  if (spec.kind !== 'ac') {
    try {
      const entries = (await callRust<{ path: string }[]>('ai.workspace.list', { id: spec.id })) ?? []
      const total = entries.filter((e) => e.path.startsWith(CORPUS_PREFIX)).length
      if (total > 0) detail.read = { done: readDocs.size, total }
    } catch {
      // Without the list the count is not shown; the run goes on.
    }
  }

  // Two conversations may save at once: the saves go one after the other,
  // in the order they were asked, so an older snapshot never overwrites a newer one.
  let queue: Promise<void> = Promise.resolve()
  const write = (status: RunStatus, error?: RunError): Promise<void> => {
    const state: RunState = {
      version: 1,
      spec,
      status,
      main,
      ...(sub ? { sub } : {}),
      ...(subs.size ? { subs: [...subs.values()] } : {}),
      calls,
      updatedAt: new Date().toISOString(),
      ...(error ? { error } : {}),
      callCeiling: ceiling,
      detail: banked(),
      ...(readDocs.size ? { readDocs: [...readDocs] } : {})
    }
    const next = queue.then(() => saveState(state))
    queue = next.catch(() => {})
    return next
  }
  const report = (status: RunStatus, extra: Partial<RunProgress> = {}): void => {
    emit(
      PROGRESS_EVENT,
      progressOf(spec.id, status, calls, files.size, {
        kind: spec.kind,
        ...(detail.phase ? { phase: detail.phase } : {}),
        detail: { ...detail, activeMs: activeNow() },
        ...(lastFile ? { lastFile } : {}),
        ...extra
      })
    )
  }

  const hooks: AgentHooks = {
    save: async (state) => {
      main = state
      calls = Math.max(calls, state.calls)
      await write('running')
    },
    saveSub: async (snapshot) => {
      if (snapshot.parallel) subs.set(snapshot.index, snapshot)
      else sub = snapshot
      await write('running')
    },
    endSub: async (index) => {
      if (index !== undefined) subs.delete(index)
      else sub = undefined
      await write('running')
    },
    // Asked before every model call, by every engine: the call ceiling
    // stops the run there like a pause.
    shouldStop: () => {
      if (run.stop) return run.stop
      if (calls >= ceiling) {
        ceilingReached = true
        return 'pause'
      }
      return null
    },
    ...(resumeSub ? { resumeSub } : {}),
    ...(resumeSubs.length ? { resumeSubs } : {}),
    progress: (p) => {
      calls = Math.max(calls, p.calls)
      if (p.lastFile) {
        files.add(p.lastFile)
        lastFile = p.lastFile
      }
      // The content analysis and the quick thematic one name their step in
      // every note; the full thematic analysis only while it anonymises, so
      // its phase ends with that.
      if (p.phase) detail.phase = p.phase
      else delete detail.phase
      if (p.activity) {
        detail.activity = p.activity
        lanes.set(p.lane ?? 0, p.activity)
      }
      if (p.laneDone !== undefined) lanes.delete(p.laneDone)
      if (lanes.size > 1) {
        detail.activities = [...lanes.entries()]
          .sort(([a], [b]) => a - b)
          .slice(0, 3)
          .map(([, a]) => a)
      } else delete detail.activities
      if (p.units) detail.units = p.units
      if (p.anon) detail.anon = p.anon
      if (p.quotes) detail.quotes = p.quotes
      const doc = p.activity?.kind === 'read' || p.activity?.kind === 'block' ? corpusDocument(p.activity.file) : null
      const docs = [...(doc ? [doc] : []), ...(p.readDocs ?? [])]
      if (docs.length && detail.read) {
        for (const d of docs) readDocs.add(d)
        detail.read = { done: Math.min(readDocs.size, detail.read.total), total: detail.read.total }
      }
      report('running')
    },
    signal: run.controller.signal
  }

  // Where an AI app does the steps, they wait in a queue open for this run.
  const services = [spec.main.service, ...(spec.secondary ? [spec.secondary.service] : [])]
  const hosted = services.some(isHosted)
  let unwatch: (() => void) | undefined
  let steps: StepQueue | undefined
  if (hosted) {
    const queue = openSteps(spec.id, services)
    steps = queue
    if (services.includes(CONNECTED_APP)) {
      let shown = ''
      unwatch = queue.watch(() => {
        const app = queue.state()
        const now = JSON.stringify(app)
        if (now === shown) return
        shown = now
        detail.app = app
        report('running')
      })
    }
  }

  let result: AgentResult
  try {
    await write('running')
    report('running')
    const engine = (): Promise<AgentResult> => engineFor(spec.kind)(spec, hooks, resume ? main : undefined)
    result = await (steps ? withSteps(steps, engine) : engine())
  } catch (err) {
    const code = err instanceof Error && /^[A-Za-z0-9_.:-]{1,80}$/.test(err.message) ? err.message : 'unexpected'
    result = { status: 'error', text: '', filesWritten: [...main.filesWritten], error: code, calls }
  }
  unwatch?.()
  delete detail.app
  calls = Math.max(calls, result.calls)
  for (const f of result.filesWritten) files.add(f)
  const outcome = outcomeOf(result, spec.main.service)
  const { status } = outcome
  const error = status === 'paused' && ceilingReached && !run.stop && !outcome.error ? { key: CALL_LIMIT_KEY } : outcome.error
  try {
    await write(status, error)
  } catch {
    // The event still goes out; the last saved step stays on disk.
  }
  report(status, errorFields(error))
  if (hosted) closeSteps(spec.id, status === 'done' ? 'finished' : status === 'cancelled' ? 'cancelled' : status === 'error' ? 'failed' : 'paused')
}

function forget(run: Active): void {
  if (active.get(run.id) === run) active.delete(run.id)
}

/** Whether the app the researcher works in does part of the analysis. */
const byConnectedApp = (spec: RunSpec): boolean => spec.main.service === CONNECTED_APP || spec.secondary?.service === CONNECTED_APP

function launch(run: Active, spec: RunSpec, resume?: RunState): void {
  if (byConnectedApp(spec)) {
    if (inProgress().some((r) => r !== run && r.connected)) {
      forget(run)
      throw new Error(ONE_CONNECTED_APP)
    }
    run.connected = true
  }
  run.done = noIdioma(spec.language ?? 'pt', () => execute(run, spec, resume))
    .catch(() => {})
    .finally(() => forget(run))
}

function claim(id: string, held = false): Active {
  if (active.has(id)) throw new Error('already-running')
  if (!held && inProgress().length >= MAX_RUNS) throw new Error(TOO_MANY_RUNS)
  const run: Active = { id, stop: null, controller: new AbortController(), done: Promise.resolve(), ...(held ? { held: true as const } : {}) }
  active.set(id, run)
  return run
}

/** `ai.run`: answers at once; the run goes on in the background. */
export function startRun(raw: unknown): { started: true } {
  if (inProgress().length >= MAX_RUNS) throw new Error(TOO_MANY_RUNS)
  const spec = parseSpec(raw)
  launch(claim(spec.id), spec)
  return { started: true }
}

/** `ai.resume`: goes on from the last saved state. */
export async function resumeRun(id: string): Promise<{ started: true }> {
  const run = claim(id)
  let saved: RunState | null
  try {
    saved = await loadState(id)
    if (!saved) throw new Error('no-state')
    if (saved.status === 'done' || saved.status === 'cancelled') throw new Error('not-resumable')
    saved = { ...saved, spec: parseSpec(saved.spec) }
    if (saved.spec.id !== id) throw new Error('no-state')
  } catch (err) {
    forget(run)
    throw err
  }
  launch(run, saved.spec, saved)
  return { started: true }
}

function requestStop(run: Active | undefined, stop: 'pause' | 'cancel'): Active | null {
  if (!run) return null
  // A cancel is stronger than a pause asked before it.
  if (run.stop !== 'cancel') run.stop = stop
  run.controller.abort()
  return run
}

/** `ai.pause`: the run stops before its next model call. */
export function pauseRun(id: string): { pausing: boolean } {
  return { pausing: requestStop(active.get(id), 'pause') !== null }
}

/** `ai.cancel`: the run stops before its next model call; a run that is
 *  not in progress is marked cancelled on disk. Files stay either way. */
export async function cancelRun(id: string): Promise<{ cancelled: true }> {
  if (requestStop(active.get(id), 'cancel')) return { cancelled: true }
  // The run is held from reading the state to saving it, so a resume cannot
  // load the state from before the cancel in between.
  const hold = claim(id, true)
  try {
    const saved = await loadState(id)
    if (saved && saved.status !== 'done' && saved.status !== 'cancelled') {
      const files = saved.main?.filesWritten?.length ?? 0
      await saveState({ ...saved, status: 'cancelled', updatedAt: new Date().toISOString() })
      emit(PROGRESS_EVENT, progressOf(id, 'cancelled', saved.calls ?? 0, files))
    }
  } finally {
    forget(hold)
  }
  return { cancelled: true }
}

/** `ai.pauseAll`, when the program closes: pauses the runs in progress and
 *  waits a moment for them to save. */
export async function pauseAll(waitMs = PAUSE_ALL_WAIT_MS): Promise<{ paused: string[] }> {
  const runs = inProgress()
  if (!runs.length) return { paused: [] }
  for (const run of runs) requestStop(run, 'pause')
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([Promise.all(runs.map((r) => r.done)), new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))])
  if (timer) clearTimeout(timer)
  return { paused: runs.map((r) => r.id) }
}

/** Waits for the runs in progress to end; tests use it. */
export async function settled(): Promise<void> {
  await Promise.all([...active.values()].map((r) => r.done))
}
