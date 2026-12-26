/**
 * Asking the AI service about one thing after another (a subject's fields, a
 * cell's summary), each in as many calls as its text has parts. The person can
 * stop it, a reply that can't be read is asked for once more, a service that
 * keeps failing ends it, and nothing is kept when another project was opened
 * meanwhile.
 */
import { useProjectStore } from '../../stores/project-store'
import { projectKey } from './ai-project-state'
import type { ModelConfig } from './types'

/** Stops a run whose service keeps failing. */
const MAX_FAILED_CALLS = 3

export interface Asking<J extends { parts: readonly unknown[] }, A> {
  jobs: readonly J[]
  calls: number
  system: (job: J) => string
  user: (job: J, part: number) => string
  /** Null for a reply that can't be read. */
  parse: (reply: string) => A | null
  /** Every part of a job has been asked about. */
  answered: (job: J, replies: (A | null)[]) => void
}

export interface RunControls { progress: (done: number, total: number) => void; cancelled: () => boolean }

export interface AskOutcome {
  cancelled: boolean
  /** The service's own words, when it kept failing. */
  error?: string
  /** Another project was opened meanwhile: nothing may be delivered. */
  discarded: boolean
}

export async function askJobs<J extends { parts: readonly unknown[] }, A>(ask: Asking<J, A>, model: ModelConfig, on: RunControls): Promise<AskOutcome> {
  const owner = projectKey(useProjectStore.getState())
  const out: AskOutcome = { cancelled: false, discarded: false }
  let done = 0
  let failures = 0
  on.progress(0, ask.calls)

  jobs: for (const job of ask.jobs) {
    const system = ask.system(job)
    const replies: (A | null)[] = []
    for (let part = 0; part < job.parts.length; part++) {
      let reply: A | null = null
      for (let attempt = 0; attempt < 2 && !reply; attempt++) {
        if (on.cancelled()) break
        try {
          reply = ask.parse(await window.api.ai.complete(model, system, ask.user(job, part)))
          failures = 0
        } catch (err) {
          if (++failures >= MAX_FAILED_CALLS) {
            out.error = err instanceof Error ? err.message : String(err)
            break jobs
          }
        }
      }
      if (on.cancelled()) {
        out.cancelled = true
        break jobs
      }
      replies.push(reply)
      on.progress(++done, ask.calls)
    }
    ask.answered(job, replies)
  }
  out.discarded = projectKey(useProjectStore.getState()) !== owner
  return out
}
