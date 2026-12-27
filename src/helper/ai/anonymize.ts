/**
 * The anonymisation both analyses run, driven by the program, before the
 * model reads any of the corpus:
 *
 * 1. The corpus goes in chunks (`anonymize-text.ts`), each in one call
 *    without tools that answers with the names to replace. An unreadable
 *    answer is asked again twice.
 * 2. Each answered chunk is saved in the run state with the names found so
 *    far, so a stopped run resumes at the next chunk.
 * 3. Once every chunk is answered, the anonymising route runs once, with all
 *    the names, and writes `corpus-anonimizado/`.
 *
 * It fails closed: a chunk whose answer stays unreadable, or a call that
 * fails, stops the run before anything is anonymised, so no run goes on with
 * a partly anonymised corpus. Every call is counted. Errors carry codes only.
 */
import { callRust } from '../protocol'
import { agentDeps, type AgentHooks, type AgentResult } from './agent'
import { anonymizeSystem, parseNames, type AnonName, type AnonymizedKind } from './anonymize-text'
import { AuthError, LimitError } from './providers/errors'
import type { ModelConfig } from './providers/types'
import { loadToolDescriptions } from './tools'

/** New tries of a call whose answer is unreadable. */
export const ANON_INVALID_RETRIES = 2
/** The anonymiser on a large corpus can take long. */
const LONG_CALL_MS = 600000

/** Ends a run from inside a step, with the result the run loop reads. */
export class RunStop extends Error {
  constructor(
    readonly status: AgentResult['status'],
    readonly code?: string,
    readonly failure?: Error
  ) {
    super(code ?? status)
    this.name = 'RunStop'
  }
}

/** Where the anonymisation is, kept in the run state (never readable by the model). */
export interface AnonProgress {
  /** The first chunk not yet answered. */
  anonChunk?: number
  /** The names found so far, without repeats. */
  anonNames?: AnonName[]
}

export interface AnonymizeInput {
  runId: string
  kind: AnonymizedKind
  model: ModelConfig
  chunks: string[]
  hooks: AgentHooks
  /** Mutated as chunks are answered; the caller's run state holds it. */
  progress: AnonProgress
  /** Counts one model call in the run. */
  counted: () => void
  /** Saves the run state; throws to stop the run. */
  save: () => Promise<void>
  /** Told after each chunk is answered and saved, with the chunks done. */
  chunkDone?: (done: number) => void
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (err instanceof Error && err.name === 'AbortError')
}

/** Finds the names chunk by chunk and anonymises the corpus once. Throws
 *  `RunStop` when the run must stop. */
export async function anonymizeCorpus(o: AnonymizeInput): Promise<void> {
  const { hooks, progress } = o
  const stopIfAsked = (): void => {
    const stop = hooks.shouldStop()
    if (stop === 'pause') throw new RunStop('paused')
    if (stop === 'cancel') throw new RunStop('cancelled')
  }
  const descriptions = await loadToolDescriptions()
  const system = anonymizeSystem(descriptions.anonimizar, o.kind)
  const names = progress.anonNames ?? []
  for (let c = progress.anonChunk ?? 0; c < o.chunks.length; c++) {
    let found: AnonName[] | null = null
    for (let attempt = 1; attempt <= 1 + ANON_INVALID_RETRIES && !found; attempt++) {
      stopIfAsked()
      let content: string
      try {
        const reply = await agentDeps.complete(o.model, system, [{ role: 'user', content: o.chunks[c]! }], [], {
          sessionId: `${o.runId}-anonimizar${c + 1}-t${attempt}`,
          role: 'preparo',
          ...(hooks.signal ? { signal: hooks.signal } : {})
        })
        content = reply.turn.content
      } catch (err) {
        if (isAbort(err, hooks.signal)) throw new RunStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
        if (err instanceof LimitError || err instanceof AuthError) throw new RunStop('error', err.message, err)
        throw new RunStop('error', 'anonymization-failed')
      }
      o.counted()
      found = parseNames(content)
    }
    if (!found) throw new RunStop('error', 'anonymization-unreadable-answer')
    for (const n of found) if (!names.some((m) => m.texto === n.texto)) names.push(n)
    progress.anonNames = names
    progress.anonChunk = c + 1
    await o.save()
    o.chunkDone?.(c + 1)
  }
  try {
    await callRust('ai.anonymize', { id: o.runId, nomes: names }, LONG_CALL_MS)
  } catch {
    throw new RunStop('error', 'anonymization-failed')
  }
  delete progress.anonNames
  delete progress.anonChunk
}
