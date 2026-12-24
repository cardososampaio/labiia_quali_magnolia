/**
 * The steps of an analysis done by an AI app. The engines ask for an answer
 * exactly as they ask a model (`complete`); here the request becomes a step
 * that waits until a conversation of the app takes it (`next`), reads it and
 * hands in the answer (`submit`).
 *
 * - One queue, two ways in: the conversations the program starts in the
 *   background (`workers.ts`) and the app the researcher works in, through
 *   the connector (`ai.step`).
 * - A step has a role: a round of the content analysis, the main analyst, the
 *   rival or an evaluator. A conversation bound to a role gets only the steps
 *   of that role, so what must be independent never shares a conversation. A
 *   conversation without a role gets any step; the reply says which
 *   conversation answered, and the report says when rounds shared one.
 * - A step taken and not answered goes back to the conversation that took it,
 *   so an interrupted app goes on where it was. When that conversation is
 *   silent for `SILENT_MS` another one may take the step.
 * - Nothing here is saved: the engine saves each answer, and a resumed run
 *   asks again only for what had none.
 * - An app limits how much one tool answer may carry: a long step is read in
 *   parts, and its answer is refused until every part was read.
 */
import { createHash } from 'node:crypto'
import { tx } from '../idioma'
import { ProviderError } from '../providers/errors'
import type { CompleteOptions, ModelConfig, ModelReply, ServiceId, ToolSpec, Turn } from '../providers/types'

/** Characters of one part: Claude Code cuts a tool answer over 25,000 tokens
 *  and moves one over 50,000 characters to a file its conversation may not read. */
export const PART_CHARS = 40_000
/** A conversation silent for this long loses the step it took. */
export const SILENT_MS = 10 * 60_000
/** Instructions already given to a conversation are not repeated until it has
 *  received this much since. */
const REPEAT_AFTER_CHARS = 60_000
/** For how long a corrected step waits for the conversation that answered it. */
const PREFERENCE_MS = 20_000

/** How a run stopped, as the app is told. */
export type Ending = 'finished' | 'paused' | 'failed' | 'cancelled'
export type StepStatus = 'step' | 'wait' | 'none' | 'leave' | Ending

export interface StepReply {
  status: StepStatus
  /** What the app reads. */
  text: string
  isError?: boolean
}

export interface Caller {
  /** The connection the call came through. */
  session: string
  /** The app's name, as it says it. */
  client: string
  /** The conversation's name; one connection may serve several (subagents). */
  conversation?: string
  /** Only steps of this role (a conversation the program started). */
  role?: string
  /** The service whose steps it does. */
  service?: ServiceId
}

interface Step {
  ref: string
  /** The request without its try number: a correction continues it. */
  base: string
  role: string
  cfg: ModelConfig
  tools: ToolSpec[]
  system: string
  instructions: string
  /** The whole request, and only what is new since the previous try. */
  whole: string
  news: string | null
  /** What stands for instructions the conversation already has. */
  sameAs: (ref: string) => string
  answer: string
  createdAt: number
  parts: string[]
  read: Set<number>
  holder?: string
  touchedAt: number
  resolve: (r: ModelReply) => void
  reject: (e: Error) => void
}

interface Conversation {
  key: string
  role?: string
  service?: ServiceId
  seenAt: number
  /** Characters given to it so far. */
  chars: number
  /** The instructions it already has: which step gave them, and when. */
  given: Map<string, { ref: string; at: number }>
}

export interface QueueState {
  /** Steps no conversation has taken yet. */
  waiting: number
  taken: number
  /** The app that last asked for a step. */
  client?: string
}

const hash = (s: string): string => createHash('sha256').update(s).digest('hex')

function abortError(): Error {
  const e = new Error('aborted')
  e.name = 'AbortError'
  return e
}

/** Cuts at the last line break before the limit, so a part ends at a line. */
export function inParts(text: string, max = PART_CHARS): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > max) {
    const line = rest.lastIndexOf('\n', max)
    let at = line > max / 2 ? line + 1 : max
    // Never between the two halves of one character.
    if (/[\uD800-\uDBFF]/.test(rest[at - 1]!)) at--
    out.push(rest.slice(0, at))
    rest = rest.slice(at)
  }
  out.push(rest)
  return out
}

export class StepQueue {
  private run: { id: string; services: ServiceId[]; ended?: Ending } | null = null
  /** Counts the openings, so what belongs to an earlier one is told apart
   *  from the same analysis resumed. */
  turn = 0
  private readonly steps = new Map<string, Step>()
  /** Answered steps, so an answer sent twice is recognised. */
  private readonly answered = new Set<string>()
  /** The conversation that answered each request last. */
  private readonly answeredBy = new Map<string, string>()
  private readonly conversations = new Map<string, Conversation>()
  private readonly waiters = new Set<() => void>()
  private readonly watchers = new Set<() => void>()
  private count = 0
  private lastClient: string | undefined
  /** Told when a step arrives for a service the program starts. */
  onStep: ((cfg: ModelConfig) => void) | null = null

  // ── The run ────────────────────────────────────────────────────────

  open(id: string, services: ServiceId[] = []): void {
    this.dropAll()
    this.run = { id, services }
    this.turn++
    this.answered.clear()
    this.answeredBy.clear()
    this.conversations.clear()
    this.count = 0
    this.lastClient = undefined
    this.changed()
  }

  /** The run stopped: whoever waits for a step is told how it ended. */
  close(id: string, ended: Ending): void {
    if (this.run?.id !== id) return
    this.run.ended = ended
    this.dropAll()
    this.changed()
  }

  /** Whether the run in progress has steps for this service. */
  serves(service: ServiceId): boolean {
    return !!this.run?.services.includes(service)
  }

  get activeRun(): string | null {
    return this.run && !this.run.ended ? this.run.id : null
  }

  private dropAll(): void {
    for (const s of [...this.steps.values()]) {
      this.steps.delete(s.ref)
      s.reject(abortError())
    }
  }

  // ── The engines' side ──────────────────────────────────────────────

  ask(cfg: ModelConfig, system: string, turns: Turn[], tools: ToolSpec[], opts: CompleteOptions): Promise<ModelReply> {
    // One tool is a form to fill in; a choice of tools is a conversation the
    // program would have to lead, which is not what an app is asked to do.
    if (tools.length > 1) return Promise.reject(new ProviderError(`${cfg.service}: hosted_tools`, { code: 'hosted_tools' }))
    if (opts.signal?.aborted) return Promise.reject(abortError())
    const ref = `E${++this.count}`
    const last = turns[turns.length - 1]!
    const step = {
      ref,
      base: opts.sessionId.replace(/-t\d+$/, ''),
      role: opts.role ?? 'principal',
      cfg,
      tools,
      system,
      instructions: `${tx('INSTRUÇÕES')}\n${system}`,
      whole: `${tx('O QUE FAZER')}\n${turns.map(turnText).join('\n\n')}`,
      news: turns.length > 1 ? `${tx('CORREÇÃO DA ETAPA QUE VOCÊ ENTREGOU')}\n${turnText(last)}` : null,
      // Written now: the analysis's language is known only while it runs.
      sameAs: sameAs(tx('INSTRUÇÕES'), tx('As mesmas da etapa')),
      answer: howToAnswer(ref, tools),
      createdAt: Date.now(),
      parts: [],
      read: new Set<number>(),
      touchedAt: 0
    }
    return new Promise<ModelReply>((resolve, reject) => {
      const drop = (): void => {
        if (this.steps.delete(ref)) reject(abortError())
        this.changed()
      }
      const done = (): void => opts.signal?.removeEventListener('abort', drop)
      this.steps.set(ref, {
        ...step,
        resolve: (r) => (done(), resolve(r)),
        reject: (e) => (done(), reject(e))
      })
      opts.signal?.addEventListener('abort', drop, { once: true })
      this.changed()
      this.onStep?.(cfg)
    })
  }

  /** Fails the steps of a role, when the app the program starts cannot do them. */
  fail(role: string, error: Error): void {
    for (const s of [...this.steps.values()]) {
      if (s.role !== role) continue
      this.steps.delete(s.ref)
      s.reject(error)
    }
    this.changed()
  }

  // ── The app's side ─────────────────────────────────────────────────

  /** The next step for this conversation, waiting up to `waitMs` for one. */
  async next(caller: Caller, waitMs: number, leaves: () => boolean = () => false): Promise<StepReply> {
    const until = Date.now() + waitMs
    for (;;) {
      const over = this.ended()
      if (over) return over
      const c = this.conversationOf(caller)
      const step = this.pick(c)
      if (step) return this.give(step, c)
      const left = until - Date.now()
      if (left <= 0 || leaves()) return { status: 'wait', text: WAIT }
      await this.somethingNew(Math.min(left, 5000))
    }
  }

  read(caller: Caller, ref: string, part: number): StepReply {
    const over = this.ended()
    if (over) return over
    const c = this.conversationOf(caller)
    const step = this.steps.get(ref)
    if (!step || step.holder !== c.key) return problem(`${ref} is not a step this conversation has. Call next_step.`)
    if (!Number.isInteger(part) || part < 1 || part > step.parts.length) return problem(`${ref} has parts 1 to ${step.parts.length}.`)
    return this.part(step, c, part)
  }

  /** Hands in an answer. Null: it was accepted; otherwise, why it was not. */
  submit(caller: Caller, ref: string, answer: unknown): StepReply | null {
    // An answer sent twice (the app did not see the first reply) is one answer.
    if (this.answered.has(ref)) return null
    const over = this.ended()
    if (over) return over
    const c = this.conversationOf(caller)
    const step = this.steps.get(ref)
    if (!step) return problem(`${ref} is no longer open. Call next_step.`)
    if (step.holder !== c.key) return problem(`${ref} belongs to another conversation. Call next_step.`)
    const missing = step.parts.map((_, i) => i + 1).filter((n) => !step.read.has(n))
    if (missing.length) return problem(`Read the rest of ${ref} first: read_step with part ${missing.join(', then ')}.`)
    const value = plain(answer)
    if (value === null || value === undefined || value === '') return problem(`The answer to ${ref} came empty. Send it again with submit_step.`)
    this.steps.delete(ref)
    this.answered.add(ref)
    this.answeredBy.set(step.base, c.key)
    step.resolve({ ...replyOf(step, value), by: { client: caller.client, conversation: c.key } })
    this.changed()
    return null
  }

  /** The conversation ended: the step it took and did not answer is free. */
  release(caller: Caller): boolean {
    const key = keyOf(caller)
    let freed = false
    for (const s of this.steps.values()) {
      if (s.holder !== key) continue
      delete s.holder
      freed = true
    }
    this.conversations.delete(key)
    if (freed) this.changed()
    return freed
  }

  /** Characters given to a conversation so far. */
  charsOf(caller: Caller): number {
    return this.conversations.get(keyOf(caller))?.chars ?? 0
  }

  /** The steps nobody took, by role, oldest first. */
  untaken(): { role: string; cfg: ModelConfig }[] {
    return [...this.steps.values()].filter((s) => !s.holder).map((s) => ({ role: s.role, cfg: s.cfg }))
  }

  state(): QueueState {
    const all = [...this.steps.values()]
    const taken = all.filter((s) => s.holder).length
    return { waiting: all.length - taken, taken, ...(this.lastClient ? { client: this.lastClient } : {}) }
  }

  watch(fn: () => void): () => void {
    this.watchers.add(fn)
    return () => this.watchers.delete(fn)
  }

  /** Wakes the conversations waiting for a step, so they look again. */
  wake(): void {
    for (const w of [...this.waiters]) w()
  }

  // ── Inside ─────────────────────────────────────────────────────────

  private changed(): void {
    this.wake()
    for (const w of this.watchers) w()
  }

  private somethingNew(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const go = (): void => {
        clearTimeout(timer)
        this.waiters.delete(go)
        resolve()
      }
      const timer = setTimeout(go, ms)
      this.waiters.add(go)
    })
  }

  private ended(): StepReply | null {
    if (!this.run) return { status: 'none', text: NONE }
    if (this.run.ended) return { status: this.run.ended, text: ENDED[this.run.ended] }
    return null
  }

  private conversationOf(caller: Caller): Conversation {
    const key = keyOf(caller)
    let c = this.conversations.get(key)
    if (!c) {
      c = { key, seenAt: 0, chars: 0, given: new Map(), ...(caller.role ? { role: caller.role } : {}), ...(caller.service ? { service: caller.service } : {}) }
      this.conversations.set(key, c)
    }
    c.seenAt = Date.now()
    this.lastClient = caller.client
    return c
  }

  private pick(c: Conversation): Step | undefined {
    const now = Date.now()
    const all = [...this.steps.values()]
    const mine = all.find((s) => s.holder === c.key)
    if (mine) return mine
    const free = all.filter((s) => {
      if (c.role && !serves(c.role, s.role)) return false
      if (c.service && s.cfg.service !== c.service) return false
      if (s.holder && now - s.touchedAt < SILENT_MS) return false
      const before = this.answeredBy.get(s.base)
      // A correction goes to whoever gave the answer, while it is around.
      return !before || before === c.key || !this.conversations.has(before) || now - s.createdAt > PREFERENCE_MS
    })
    return free.find((s) => this.answeredBy.get(s.base) === c.key) ?? free[0]
  }

  private give(step: Step, c: Conversation): StepReply {
    if (step.holder !== c.key || !step.parts.length) {
      step.holder = c.key
      step.parts = inParts(this.textFor(step, c))
      step.read.clear()
      for (const w of this.watchers) w()
    }
    return this.part(step, c, 1)
  }

  /** The step's text, without what this conversation already has. */
  private textFor(step: Step, c: Conversation): string {
    if (step.news !== null && this.answeredBy.get(step.base) === c.key) return `${step.news}\n\n${step.answer}`
    const print = hash(step.system)
    const before = c.given.get(print)
    if (before && c.chars - before.at < REPEAT_AFTER_CHARS) return `${step.sameAs(before.ref)}\n\n${step.whole}\n\n${step.answer}`
    c.given.set(print, { ref: step.ref, at: c.chars })
    return `${step.instructions}\n\n${step.whole}\n\n${step.answer}`
  }

  private part(step: Step, c: Conversation, n: number): StepReply {
    step.touchedAt = Date.now()
    step.read.add(n)
    const text = step.parts[n - 1]!
    c.chars += text.length
    const total = step.parts.length
    const head = total > 1 ? `[${step.ref}, part ${n} of ${total}]` : `[${step.ref}]`
    const tail = n < total ? `\n\n[${step.ref} goes on: call read_step with step "${step.ref}" and part ${n + 1} before answering.]` : ''
    return { status: 'step', text: `${head}\n\n${text}${tail}` }
  }
}

const keyOf = (c: Caller): string => `${c.session}/${c.conversation ?? ''}`

/** `avaliador` serves every evaluator's step; the others serve their own. */
const serves = (mine: string, wanted: string): boolean => mine === wanted || wanted.startsWith(`${mine}:`)

const sameAs =
  (title: string, words: string) =>
  (ref: string): string =>
    `${title}\n${words} ${ref}.`

const problem = (text: string): StepReply => ({ status: 'step', text, isError: true })

function turnText(t: Turn): string {
  if (t.role === 'user') return t.content
  if (t.role === 'tool') return t.results.map((r) => r.content).join('\n')
  const given = t.toolCalls.length ? JSON.stringify(t.toolCalls[0]!.arguments) : t.content
  return tx`Resposta entregue antes:\n${given}`
}

function howToAnswer(ref: string, tools: ToolSpec[]): string {
  const tool = tools[0]
  if (!tool) return tx`COMO ENTREGAR\nChame submit_step com step "${ref}" e, em answer, a resposta no formato pedido acima, sem nenhum texto a mais.`
  return tx`COMO ENTREGAR\nChame submit_step com step "${ref}" e, em fields, um objeto com os campos deste JSON Schema. Onde o texto acima falar na ferramenta ${tool.name}, use submit_step.\n${JSON.stringify(tool.parameters)}`
}

/** An answer sent as JSON text is that JSON; any other text stays text. */
function plain(answer: unknown): unknown {
  if (typeof answer !== 'string') return answer
  const text = answer.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(text)
  try {
    return JSON.parse(fenced?.[1] ?? text) as unknown
  } catch {
    return text
  }
}

function replyOf(step: Step, value: unknown): ModelReply {
  const tool = step.tools[0]
  if (tool && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return {
      turn: { role: 'assistant', content: '', toolCalls: [{ id: step.ref, name: tool.name, arguments: value as Record<string, unknown> }] },
      stop: 'tool'
    }
  }
  // A list wrapped in an object with one field is the list.
  const inner = !tool && value && typeof value === 'object' && !Array.isArray(value) ? Object.values(value) : []
  const list = inner.length === 1 && Array.isArray(inner[0]) ? inner[0] : value
  return { turn: { role: 'assistant', content: typeof list === 'string' ? list : JSON.stringify(list), toolCalls: [] }, stop: 'end' }
}

const WAIT = 'No step is ready yet: the program is working, or another conversation is still on its part. Call next_step again.'
export const NONE =
  'No analysis is in progress in labiia_quali. Start one with start_analysis, or ask the researcher to resume it in AI Results (Resultados da IA).'
const ENDED: Record<Ending, string> = {
  cancelled: 'The researcher cancelled the analysis in labiia_quali. There is nothing else to do for it.',
  finished:
    'The analysis is finished. Tell the researcher that the report, the tables and the files are in labiia_quali, in AI Results (Resultados da IA), and that codes and codings were only proposed: they wait for approval in the AI Assistance Viewer. Do not claim the project was changed.',
  paused: 'The analysis is paused in labiia_quali. What was handed in is saved. Tell the researcher: it goes on from here when they resume it in AI Results (Resultados da IA) and ask you to continue.',
  failed: 'The analysis stopped with an error; labiia_quali shows the reason in AI Results (Resultados da IA). What was handed in is saved. Tell the researcher.'
}

/** The program runs one analysis at a time, so there is one queue. */
export const stepQueue = new StepQueue()
