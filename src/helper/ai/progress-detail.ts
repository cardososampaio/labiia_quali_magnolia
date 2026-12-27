/**
 * What the window shows of a run in progress, besides its call count: the
 * phase, what the run is doing now, the counts whose total is known, and
 * the time it has spent running.
 *
 * Only tool names, file paths and numbers go here: never the text a tool
 * writes, a subagent's instructions, the names to anonymise or corpus text,
 * because events and the state summary reach the window and its logs.
 */
import {
  ANONYMIZE,
  APPEND_FILE,
  AUDIT,
  CHECK_QUOTES,
  CLOSE_BLOCK,
  EDIT_FILE,
  READ_BLOCK,
  LIST_FILES,
  OPEN_SUBAGENT,
  READ_FILE,
  WAIT_SUBAGENTS,
  WRITE_FILE,
  normalizePath
} from './tools'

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

/** The steps of the program-led analysis, as the window names them. */
export type GuidedStep =
  | 'aptitude'
  | 'constitution'
  | 'gate'
  | 'correct'
  | 'read'
  | 'synthesis'
  | 'code'
  | 'recode'
  | 'review'
  | 'themes'
  | 'defeat'
  | 'challenge'
  | 'guardian'
  | 'decide'
  | 'reread'
  | 'passports'
  | 'adequacy'
  | 'adjust'
  | 'report'
  | 'close'
  // Grounded theory and discourse analysis
  | 'frame'
  | 'memo'
  | 'focus'
  | 'axial'
  | 'categories'
  | 'integrate'
  | 'saturation'
  | 'blind'
  | 'answer'
  | 'map'
  | 'select'
  | 'episode'
  | 'movements'
  | 'theses'
  | 'proofread'
  | 'verify'
  | 'counter'

export interface Activity {
  kind: ActivityKind
  /** The file the tool reads or writes. */
  file?: string
  /** The audit's subcommand. */
  audit?: string
  /** The subagent this activity belongs to (its number in the run). */
  sub?: number
  /** The corpus block read or closed (`B04`). */
  block?: string
  /** The phase a block is closed in, or a gate belongs to. */
  phase?: string
  /** The step of the program-led analysis (`guided`). */
  step?: GuidedStep
  /** How many items of the step are done (blocks, readings), of all of them. */
  count?: Count
}

export interface Count {
  done: number
  total: number
}

export interface RunDetail {
  /** The phase the engine records: the steps of the content analysis and
   *  of the quick thematic one, or
   *  `anonymize` while either analysis anonymises its corpus. */
  phase?: string
  activity?: Activity
  /** With evaluators working in parallel, what each conversation is doing
   *  (the main analyst first, at most 3); absent with one conversation. */
  activities?: Activity[]
  /** Corpus documents the model (or a subagent) opened, of all of them. */
  read?: Count
  /** Quotes found in the corpus by the last check, of those checked. */
  quotes?: Count
  /** Units classified, of all of them (content analysis). */
  units?: Count
  /** Anonymisation chunks answered, of all of them. */
  anon?: Count
  /** When an app the researcher works in does the steps: how many wait for
   *  it, how many it took, and its name once it has asked for one. */
  app?: { waiting: number; taken: number; client?: string }
  /** Milliseconds the run has spent running, pauses excluded. */
  activeMs: number
}

/** What an engine tells the run loop as it goes. */
export interface ProgressNote {
  calls: number
  lastFile?: string
  activity?: Activity
  /** The evaluator working in parallel this note comes from, by its number. */
  lane?: number
  /** The evaluator working in parallel that finished, by its number. */
  laneDone?: number
  phase?: string
  units?: Count
  anon?: Count
  quotes?: Count
  /** Corpus documents read whole in one step. */
  readDocs?: string[]
}

const CORPUS_PREFIXES = ['corpus/', 'corpus-anonimizado/']
const AUDITS = new Set(['integridade', 'citacoes', 'tabelas', 'privacidade', 'sobrealegacao', 'homogeneizacao', 'aptidao'])

const pathArg = (args: Record<string, unknown>, key: string): string | undefined => {
  const value = args[key]
  return typeof value === 'string' && value && value.length <= 300 ? normalizePath(value) : undefined
}

/** The activity of one tool call, from its name and its path arguments only. */
export function activityOf(name: string, args: Record<string, unknown>): Activity {
  const a = args && typeof args === 'object' ? args : {}
  switch (name) {
    case READ_FILE: {
      const file = pathArg(a, 'caminho')
      return { kind: 'read', ...(file ? { file } : {}) }
    }
    case WRITE_FILE: {
      const file = pathArg(a, 'caminho')
      return { kind: 'write', ...(file ? { file } : {}) }
    }
    case APPEND_FILE: {
      const file = pathArg(a, 'caminho')
      return { kind: 'append', ...(file ? { file } : {}) }
    }
    case EDIT_FILE: {
      const file = pathArg(a, 'caminho')
      return { kind: 'edit', ...(file ? { file } : {}) }
    }
    case LIST_FILES:
      return { kind: 'list' }
    case CHECK_QUOTES:
      return { kind: 'quotes' }
    case AUDIT: {
      const sub = typeof a.subcomando === 'string' && AUDITS.has(a.subcomando) ? a.subcomando : undefined
      return { kind: 'audit', ...(sub ? { audit: sub } : {}) }
    }
    case ANONYMIZE:
      return { kind: 'anonymize' }
    case OPEN_SUBAGENT:
    case WAIT_SUBAGENTS:
      return { kind: 'subagent' }
    case READ_BLOCK:
    case CLOSE_BLOCK: {
      // Only an id of the expected form and a known phase: never the model's free text.
      const id = typeof a.bloco === 'string' ? a.bloco.trim().toUpperCase() : ''
      const block = /^B\d{1,4}$/.test(id) ? id : undefined
      const phase = name === CLOSE_BLOCK && typeof a.fase === 'string' && /^F[124]$/.test(a.fase) ? a.fase : undefined
      return { kind: name === READ_BLOCK ? 'block' : 'blockClose', ...(block ? { block } : {}), ...(phase ? { phase } : {}) }
    }
    default:
      return { kind: 'tool' }
  }
}

/** The corpus document a path names, the same for the original and the
 *  anonymised copy; null for any other file. */
export function corpusDocument(path: string | undefined): string | null {
  if (!path) return null
  const p = normalizePath(path)
  for (const prefix of CORPUS_PREFIXES) if (p.startsWith(prefix) && p.length > prefix.length) return p.slice(prefix.length)
  return null
}

/** Statuses of a quote check that found the quote in the corpus. */
const FOUND = ['verified_exact', 'exact_multiple_needs_locator', 'exact_locator_mismatch', 'relocalizado']

/** The quotes found of those checked, from a quote check's answer; null for
 *  an inventory or an answer that is not a check's. */
export function quotesOf(args: Record<string, unknown>, content: string): Count | null {
  if (args?.modo !== 'verificar') return null
  let reply: { linhas?: unknown; resumo?: Record<string, unknown> }
  try {
    reply = JSON.parse(content) as typeof reply
  } catch {
    return null
  }
  if (!reply || typeof reply.linhas !== 'number' || !reply.resumo || typeof reply.resumo !== 'object') return null
  if ('erro' in reply.resumo) return null
  const done = FOUND.reduce((n, key) => n + (typeof reply.resumo![key] === 'number' ? (reply.resumo![key] as number) : 0), 0)
  return { done, total: reply.linhas }
}
