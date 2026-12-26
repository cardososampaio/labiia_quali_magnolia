/**
 * The window's copy of the helper's run types. The window imports only the
 * helper's pure sizing modules (`budget.ts`, `anonymize-text.ts`), not its
 * run code, so these mirror, field for field:
 * - `ServiceId` and `ModelConfig`: src/helper/ai/providers/types.ts;
 * - `RunSpec` and `AcRunSpec`: src/helper/ai/run.ts.
 * A change there must be made here too (the helper keeps only the spec's
 * known fields, so a field missing on one side is silently dropped).
 */

export type ServiceId = 'chatgpt' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'opencode-go' | 'ollama' | HostedService

/** Services in which an AI app does the analysis's steps (src/helper/ai/providers/hosted.ts):
 *  Claude Code and Antigravity, started by the program, and an app the
 *  researcher already works in. */
export type HostedService = 'claude-code' | 'antigravity' | 'connected-app'

export interface ModelConfig {
  service: ServiceId
  model: string
  effort: 'max' | 'xhigh' | 'high' | 'medium' | 'low'
  contextTokens?: number
}

/** The settings of a content analysis run (src/helper/ai/ac.ts). */
export interface AcRunSpec {
  mode: 'project' | 'ai'
  multilabel: boolean
  k: 3
  batch: 20
  system: string
  question: string
}

export interface RunSpec {
  id: string
  kind: 'atr' | 'ac'
  main: ModelConfig
  secondary?: ModelConfig
  anonymize: boolean
  system: string
  firstMessage: string
  doneFiles: string[]
  ac?: AcRunSpec
  /** The estimate of the run's model calls; it sizes the helper's call ceiling. */
  estimatedCalls?: number
  /** `3` for a thematic analysis led by the program, with the researcher's
   *  choices in `atr`; `2` in analyses created before it. Mirrors
   *  `RunSpec.atrFlow` in src/helper/ai/run.ts. */
  atrFlow?: 2 | 3
  /** The language the analysis was created in; none is Portuguese. Mirrors
   *  `RunSpec.language` in src/helper/ai/run.ts. */
  language?: 'es' | 'en'
  atr?: { question: string; depth: 'rapida' | 'essencial' | 'aprofundada'; source: 'documents' | 'codes'; context?: string }
}

/** A file the program writes into a new analysis folder (`ai_run_start`'s
 *  `files`): `path` is relative to the folder of its `area` (`corpus/` by
 *  default; `contexto/` and `programa/` are read-only for the model too). Mirrors
 *  `CorpusFile` in src-tauri/src/labiia/ai/runs.rs. */
export interface RunFile {
  path: string
  text: string
  area?: 'corpus' | 'contexto' | 'programa'
}
