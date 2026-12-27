/**
 * `window.api.ai`: the automatic AI analyses' bridge to the backend.
 *
 * Each method wraps one Rust command under src-tauri/src/labiia/ai/ with the
 * same arguments; progress of a run comes back as `ai-run-progress` events.
 *
 * Keys only travel one way: `setKey` hands a key to the system vault and no
 * method ever returns one (`keyStatus` says only whether a key is saved).
 * Nothing here logs what it sends or receives.
 */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { t } from '../../i18n'
import { onLinux, onMac } from '../../utils/import-errors'
import type { ModelConfig, RunFile, RunSpec, ServiceId } from './types'

export interface KeyStatus {
  service: ServiceId
  saved: boolean
}

/** `<data>/ai/config.json`: never holds a key. */
export interface AiSettings {
  ollamaUrl: string
  hostId: string
  firstSendSeen: ServiceId[]
  chatgptWelcomeSeen: boolean
}

/** The settings the window may change; absent ones stay as they are. */
export interface AiSettingsPatch {
  ollamaUrl?: string
  firstSendSeen?: ServiceId[]
  chatgptWelcomeSeen?: boolean
}

/** The connected ChatGPT account. */
export interface ChatGptAccount {
  email: string
  name?: string | null
}

/** Why a ChatGPT sign-in or sign-out failed: `message` is already in the
 *  interface language and never carries a server's text. */
export interface ChatGptError {
  code: string
  messageKey: string
  message: string
}

export interface ModelInfo {
  id: string
  label: string
  contextTokens?: number
}

export interface ConnectionResult {
  ok: boolean
  /** A key under `labiia.ai.connection.*`. */
  messageKey?: string
  /** Service, HTTP status and provider code only. */
  detail?: string
}

export interface GoUsageWindow {
  status: 'ok' | 'rate-limited'
  percent: number
  resetsAt: string
}

/** The OpenCode Go plan windows: 5 hours, week and month. */
export interface GoUsage {
  rolling: GoUsageWindow
  weekly: GoUsageWindow
  monthly: GoUsageWindow
}

export type RunStatus = 'running' | 'paused' | 'limit' | 'interrupted' | 'done' | 'error' | 'cancelled'

export interface RunSummary {
  id: string
  kind: string | null
  /** As the run state file says (usually a `RunStatus`); null for an
   *  analysis brought back from the project file. */
  status: string | null
  createdAt: string | null
  service: string | null
  /** The evaluators' service, when they have a model of their own. */
  secondaryService?: string
  model: string | null
  question: string | null
  calls: number
  files: number
  resetsAt?: string
  /** Why the run stopped: an i18n key, never a provider's text. */
  errorKey?: string
  /** When the run state was last saved (ISO time). */
  updatedAt?: string
  /** The content analysis's mode (`ai` or `codebook`), the depth of the
   *  thematic analysis (`rapida`, `essencial` or `aprofundada`) and of the
   *  grounded theory, or the discourse analysis's reading (`panoramica` or
   *  `intensiva`). */
  mode?: string
  /** What the run was doing when last saved, and its counts and time. */
  detail?: RunDetail
}

export type ActivityKind =
  | 'model'
  | 'read'
  | 'write'
  | 'append'
  | 'edit'
  | 'list'
  | 'quotes'
  | 'audit'
  | 'anonymize'
  | 'subagent'
  | 'classify'
  | 'block'
  | 'blockClose'
  | 'guided'
  | 'tool'

/** What a run is doing now: a tool and its file, never text. */
export interface Activity {
  kind: ActivityKind
  file?: string
  audit?: string
  /** The independent reader (subagent) doing it, by its number. */
  sub?: number
  /** The corpus block read or closed (`B04`), and the phase it is closed in. */
  block?: string
  phase?: string
  /** The step of the analysis led by the program (`GuidedStep` in
   *  src/helper/ai/progress-detail.ts), and how much of it is done. */
  step?: string
  count?: Count
}

export interface Count {
  done: number
  total: number
}

/** The run's phase, activity, counts with a known total, and time spent running. */
export interface RunDetail {
  phase?: string
  activity?: Activity
  /** With evaluators working in parallel, what each conversation is doing (main analyst first, at most 3). */
  activities?: Activity[]
  read?: Count
  quotes?: Count
  units?: Count
  anon?: Count
  /** The app the researcher works in, when it does the steps: how many wait
   *  for it, how many it took, and its name once it asked for one. */
  app?: { waiting: number; taken: number; client?: string }
  activeMs: number
}

/** An `ai-run-progress` event: numbers, file names and short codes only. */
export interface RunProgress {
  id: string
  kind?: string
  status: RunStatus
  phase?: string
  detail?: RunDetail
  /** When this window got the event (set here, not by the helper). */
  receivedAt?: number
  calls: number
  files: number
  lastFile?: string
  resetsAt?: string
  manageUrl?: string
  errorKey?: string
  errorDetail?: string
}

export interface AnalysisFile {
  path: string
  size: number
}

export interface ReadChunk {
  text: string
  totalChars: number
  nextOffset: number | null
}

export type ExportFormat = 'txt' | 'docx' | 'original'
export type ExportAllFormat = 'folder' | 'zip'

/** One call of `next_step`, `read_step` or `submit_step`. */
export interface StepCall {
  session: string
  client: string
  name: string
  input: Record<string, unknown>
}

export interface StepAnswer {
  status: string
  /** What the app reads. */
  text: string
  isError?: boolean
}

export interface AiApi {
  setKey: (service: ServiceId, key: string) => Promise<void>
  deleteKey: (service: ServiceId) => Promise<void>
  keyStatus: () => Promise<KeyStatus[]>
  settingsGet: () => Promise<AiSettings>
  settingsSet: (patch: AiSettingsPatch) => Promise<AiSettings>
  /** Rejects with a `ChatGptError`. */
  chatgptLogin: () => Promise<ChatGptAccount>
  chatgptStatus: () => Promise<ChatGptAccount | null>
  /** Rejects with a `ChatGptError`. */
  chatgptLogout: () => Promise<void>
  listModels: (service: ServiceId) => Promise<ModelInfo[]>
  testConnection: (service: ServiceId, model?: string) => Promise<ConnectionResult>
  goUsage: () => Promise<GoUsage>
  /** Which of the AI apps the program can start are installed. */
  appFound: () => Promise<Record<'claude-code' | 'antigravity', boolean>>
  /** A step tool called by an app connected to the program. */
  step: (call: StepCall) => Promise<StepAnswer>
  /** One answer to one message, with no tools; resolves to the answer's text. */
  complete: (model: ModelConfig, system: string, prompt: string) => Promise<string>
  /** Prepares the analysis folder and starts the run; progress comes as events. */
  runStart: (spec: RunSpec, manifest: unknown, files: RunFile[]) => Promise<void>
  runPause: (id: string) => Promise<void>
  runResume: (id: string) => Promise<void>
  runCancel: (id: string) => Promise<void>
  runList: (projectId: string) => Promise<RunSummary[]>
  analysisFiles: (id: string) => Promise<AnalysisFile[]>
  analysisRead: (id: string, path: string, offset: number) => Promise<ReadChunk>
  analysisReadAll: (id: string, path: string) => Promise<string>
  analysisDelete: (id: string) => Promise<void>
  /** Brings back from the project file the analyses missing on this machine; returns their ids. */
  analysisRestore: (filePath: string, ids: string[]) => Promise<string[]>
  unanonymize: (id: string, texts: string[]) => Promise<string[]>
  /** Whether a file of an analysis may be exported. The anonymisation table,
   *  run state, skill, corpus copies, program files and context attachment
   *  never are; the backend holds that list. */
  exportAllowed: (id: string, path: string) => Promise<boolean>
  /** Saves one file of an analysis where the researcher chooses in the
   *  system's Save as dialog; returns where it went, null when cancelled.
   *  Rejects with an `ExportError`. */
  exportFile: (id: string, path: string, format: ExportFormat) => Promise<string | null>
  /** Saves every exportable file of an analysis as the original, `.txt` and
   *  `.docx`: in a new folder named after the analysis inside the folder the
   *  researcher picks, or in one zip. Returns the folder or zip, null when
   *  cancelled. Rejects with an `ExportError`. */
  exportAll: (id: string, format: ExportAllFormat) => Promise<string | null>
  onRunProgress: (callback: (progress: RunProgress) => void) => () => void
}

function listen<T>(event: string, callback: (payload: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let disposed = false
  void getCurrentWebviewWindow()
    .listen<T>(event, (e) => callback(e.payload))
    .then((u) => {
      if (disposed) u()
      else unlisten = u
    })
  return () => {
    disposed = true
    unlisten?.()
  }
}

/** A failed export: `code` is the backend's short code, `message` the text
 *  to show, in the interface language. */
export class ExportError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ExportError'
  }
}

/** The text of a failed export. "Access denied" has the same cause as a
 *  blocked import (an antivirus shield on Windows, the files and folders
 *  privacy setting on a Mac) and ends with what to do when saving; a
 *  destination inside the analyses is explained; anything else gets the
 *  general message, never the backend's own text. */
export function exportError(e: unknown, mac: boolean = onMac(), linux: boolean = onLinux()): ExportError {
  const code = typeof e === 'string' ? e : e instanceof Error ? e.message : ''
  if (code === 'access-denied') return new ExportError(code, t(mac ? 'labiia.ai.export.accessDeniedMac' : linux ? 'labiia.ai.export.accessDeniedLinux' : 'labiia.ai.export.accessDenied'))
  if (code === 'inside-analysis') return new ExportError(code, t('labiia.ai.export.insideAnalysis'))
  return new ExportError(code, t('labiia.ai.export.failed'))
}

const exporting = <T>(call: Promise<T>): Promise<T> =>
  call.catch((e: unknown) => {
    throw exportError(e)
  })

/** Most texts, and most bytes, sent in one `unanonymize` call: under the backend's 1000 texts and 5 MB. */
const UNANONYMIZE_TEXTS = 1000
const UNANONYMIZE_BYTES = 4 * 1024 * 1024

/**
 * The original names put back into any number of texts, in calls the
 * backend accepts. A text too large for one call comes back as it is (its
 * anonymised words are then simply not found in the documents).
 */
export async function unanonymizeAll(id: string, texts: string[]): Promise<string[]> {
  const out = [...texts]
  const encoder = new TextEncoder()
  let batch: number[] = []
  let bytes = 0
  const flush = async () => {
    if (!batch.length) return
    const back = await window.api.ai.unanonymize(id, batch.map((i) => texts[i]))
    batch.forEach((i, j) => {
      if (typeof back[j] === 'string') out[i] = back[j]
    })
    batch = []
    bytes = 0
  }
  for (let i = 0; i < texts.length; i++) {
    const size = encoder.encode(texts[i]).length
    if (size > UNANONYMIZE_BYTES) continue
    if (batch.length >= UNANONYMIZE_TEXTS || bytes + size > UNANONYMIZE_BYTES) await flush()
    batch.push(i)
    bytes += size
  }
  await flush()
  return out
}

export const aiApi: AiApi = {
  setKey: (service, key) => invoke('ai_set_key', { service, key }),
  deleteKey: (service) => invoke('ai_delete_key', { service }),
  keyStatus: () => invoke('ai_key_status'),
  settingsGet: () => invoke('ai_settings_get'),
  settingsSet: (patch) => invoke('ai_settings_set', { patch }),
  chatgptLogin: () => invoke('ai_chatgpt_login'),
  chatgptStatus: () => invoke('ai_chatgpt_status'),
  chatgptLogout: () => invoke('ai_chatgpt_logout'),
  listModels: (service) => invoke('ai_list_models', { service }),
  testConnection: (service, model) => invoke('ai_test_connection', { service, model: model ?? null }),
  goUsage: () => invoke('ai_go_usage'),
  appFound: () => invoke('ai_app_found'),
  step: (call) => invoke('ai_step', { params: call }),
  complete: (model, system, prompt) => invoke<{ text: string }>('ai_complete', { model, system, prompt }).then((r) => r.text),
  runStart: (spec, manifest, files) => invoke('ai_run_start', { spec, manifest, files }),
  runPause: (id) => invoke('ai_run_pause', { id }),
  runResume: (id) => invoke('ai_run_resume', { id }),
  runCancel: (id) => invoke('ai_run_cancel', { id }),
  runList: (projectId) => invoke('ai_run_list', { projectId }),
  analysisFiles: (id) => invoke('ai_analysis_files', { id }),
  analysisRead: (id, path, offset) => invoke('ai_analysis_read', { id, path, offset }),
  analysisReadAll: (id, path) => invoke('ai_analysis_read_all', { id, path }),
  analysisDelete: (id) => invoke('ai_analysis_delete', { id }),
  analysisRestore: (filePath, ids) => invoke('ai_analysis_restore', { filePath, ids }),
  unanonymize: (id, texts) => invoke('ai_unanonymize', { id, texts }),
  exportAllowed: (id, path) => invoke('ai_export_allowed', { id, path }),
  exportFile: (id, path, format) => exporting(invoke('ai_export_file', { id, path, format })),
  exportAll: (id, format) => exporting(invoke('ai_export_all', { id, format })),
  onRunProgress: (callback) => listen('ai-run-progress', callback)
}
