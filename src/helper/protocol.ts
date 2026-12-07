/**
 * The helper's conversation with the Rust side: one JSON message per line.
 *
 *   request   {"id": 7, "method": "lexical.run", "params": {...}}
 *   response  {"id": 7, "ok": true, "result": ...}
 *             {"id": 7, "ok": false, "error": "message"}
 *   event     {"event": "lexical:run-progress", "payload": {...}}
 *
 * The helper may also ask the app (a call, answered by a reply):
 *
 *   call      {"call": 3, "method": "ai.token", "params": {...}}
 *   reply     {"reply": 3, "ok": true, "result": ...}
 *             {"reply": 3, "ok": false, "error": "message"}
 *
 * stdout carries only these messages, so anything printed with console.log
 * goes to stderr, which the Rust side writes to the helper's log.
 */
import { createInterface } from 'readline'

export type Method = (params: unknown) => unknown | Promise<unknown>

const methods = new Map<string, Method>()

export function register(name: string, fn: Method): void {
  methods.set(name, fn)
}

function write(message: unknown): void {
  process.stdout.write(JSON.stringify(message) + '\n')
}

export function emit(event: string, payload: unknown): void {
  write({ event, payload })
}

interface PendingCall {
  resolve: (value: any) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const pendingCalls = new Map<number, PendingCall>()
let nextCall = 1

/** Asks the app a question and waits for its reply. Never log `params` or
 *  the result: they may carry a credential. */
export function callRust<T = unknown>(method: string, params: unknown, timeoutMs = 120000): Promise<T> {
  const call = nextCall++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(call)
      reject(new Error(`timeout: ${method}`))
    }, timeoutMs)
    pendingCalls.set(call, { resolve, reject, timer })
    write({ call, method, params })
  })
}

/** Rejects every call still waiting, e.g. when the app side has gone. */
export function failPendingCalls(reason: string): void {
  for (const [call, pending] of [...pendingCalls]) {
    pendingCalls.delete(call)
    clearTimeout(pending.timer)
    pending.reject(new Error(reason))
  }
}

function handleReply(msg: { reply?: unknown; ok?: unknown; result?: unknown; error?: unknown }): void {
  const pending = typeof msg.reply === 'number' ? pendingCalls.get(msg.reply) : undefined
  if (!pending || typeof msg.reply !== 'number') return
  pendingCalls.delete(msg.reply)
  clearTimeout(pending.timer)
  if (msg.ok === true) pending.resolve(msg.result ?? null)
  else pending.reject(new Error(typeof msg.error === 'string' ? msg.error : 'call-failed'))
}

export async function handleLine(line: string): Promise<void> {
  const text = line.trim()
  if (!text) return
  let msg: { id?: unknown; method?: unknown; params?: unknown; reply?: unknown; ok?: unknown; result?: unknown; error?: unknown }
  try {
    msg = JSON.parse(text)
  } catch {
    // Only its length: a line from the program may carry a key (`ai.token`) or corpus text.
    process.stderr.write(`[helper] malformed request ignored (${text.length} characters)\n`)
    return
  }
  if (msg.reply !== undefined) {
    handleReply(msg)
    return
  }
  const id = msg.id
  if (typeof id !== 'number') {
    process.stderr.write(`[helper] request without numeric id ignored\n`)
    return
  }
  const fn = typeof msg.method === 'string' ? methods.get(msg.method) : undefined
  if (!fn) {
    write({ id, ok: false, error: `unknown-method: ${String(msg.method)}` })
    return
  }
  try {
    const result = await fn(msg.params)
    write({ id, ok: true, result: result ?? null })
  } catch (err) {
    write({ id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

/** Reads requests until stdin closes (the app quit), then exits. Requests
 *  run concurrently: a long analysis must not block a Cancel. */
export function serve(): void {
  const log = (...args: unknown[]): void => {
    process.stderr.write(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n')
  }
  console.log = log
  console.info = log
  console.warn = log
  console.debug = log
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const inFlight = new Set<Promise<void>>()
  rl.on('line', (line) => {
    const p = handleLine(line).finally(() => inFlight.delete(p))
    inFlight.add(p)
  })
  // Answer what was already asked before leaving.
  rl.on('close', () => {
    failPendingCalls('app-exited')
    void Promise.allSettled([...inFlight]).then(() => process.exit(0))
  })
}
