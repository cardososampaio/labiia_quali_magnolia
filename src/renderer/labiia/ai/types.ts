/**
 * The window's copy of the helper's run types. The window imports only the
 * helper's pure sizing modules (`budget.ts`, `anonymize-text.ts`), not its
 * run code, so these mirror, field for field:
 * - `ServiceId` and `ModelConfig`: src/helper/ai/providers/types.ts;
 * - `RunSpec` and `AcRunSpec`: src/helper/ai/run.ts;
 * - `TfRequest` and `AdRequest`: src/helper/ai/metodos/pedidos.ts.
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

/** Thematic analysis (`atr`), content analysis (`ac`), grounded theory (`tf`)
 *  and discourse analysis (`ad`). */
export type AnalysisKind = 'atr' | 'ac' | 'tf' | 'ad'

/** What every analysis led by the program asks of the researcher. */
interface GuidedRequest {
  question: string
  source: 'documents' | 'codes'
  context?: string
}

/** The strands of grounded theory, the first being the one a new analysis starts with. */
export const VERTENTES = ['construtivista', 'classica', 'straussiana'] as const
export type Vertente = (typeof VERTENTES)[number]

export interface TfRequest extends GuidedRequest {
  vertente: Vertente
  /** `aprofundada` reads in one more wave and has a blind reading. */
  depth: 'essencial' | 'aprofundada'
  /** Ready-made explanations the researcher wants kept out of the codes. */
  vigilancia?: string
}

export interface AdRequest extends GuidedRequest {
  /** `panoramica`: up to 8 episodes, more varied. `intensiva`: up to 14, read closer. */
  leitura: 'panoramica' | 'intensiva'
  /** From which value the researcher calls something a problem. */
  criterio?: string
}

export interface RunSpec {
  id: string
  kind: AnalysisKind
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
  atr?: GuidedRequest & { depth: 'rapida' | 'essencial' | 'aprofundada' }
  tf?: TfRequest
  ad?: AdRequest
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
