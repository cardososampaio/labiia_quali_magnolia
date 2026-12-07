import { describe, it, expect, vi, afterEach } from 'vitest'
import { callRust, handleLine, failPendingCalls } from '../../src/helper/protocol'

/** Lines the helper writes to stdout, parsed. */
function captureStdout(): { lines: any[]; restore: () => void } {
  const lines: any[] = []
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    for (const l of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(l))
    return true
  })
  return { lines, restore: () => spy.mockRestore() }
}

describe('helper calls to the app', () => {
  let out: ReturnType<typeof captureStdout> | null = null
  afterEach(() => {
    out?.restore()
    out = null
    vi.useRealTimers()
  })

  it('callRust resolves with the reply that has its number', async () => {
    out = captureStdout()
    const p = callRust<{ token: string }>('ai.token', { service: 'openai' })
    expect(out.lines).toHaveLength(1)
    const sent = out.lines[0]
    expect(sent).toMatchObject({ method: 'ai.token', params: { service: 'openai' } })
    expect(typeof sent.call).toBe('number')
    await handleLine(JSON.stringify({ reply: sent.call, ok: true, result: { token: 'x' } }))
    await expect(p).resolves.toEqual({ token: 'x' })
  })

  it('callRust rejects with the error of a failed reply', async () => {
    out = captureStdout()
    const p = callRust('ai.token', {})
    await handleLine(JSON.stringify({ reply: out.lines[0].call, ok: false, error: 'no key saved' }))
    await expect(p).rejects.toThrow('no key saved')
  })

  it('callRust rejects after the timeout', async () => {
    vi.useFakeTimers()
    out = captureStdout()
    const p = callRust('ai.settings', {}, 50)
    const assertion = expect(p).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(60)
    await assertion
  })

  it('replies for unknown numbers are ignored', async () => {
    out = captureStdout()
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    await handleLine(JSON.stringify({ reply: 987654, ok: true, result: 1 }))
    expect(out.lines).toEqual([])
    expect(err).not.toHaveBeenCalled()
    err.mockRestore()
  })

  it('two calls in flight get their own replies', async () => {
    out = captureStdout()
    const a = callRust('m.a', {})
    const b = callRust('m.b', {})
    const [ca, cb] = [out.lines[0].call, out.lines[1].call]
    expect(ca).not.toBe(cb)
    await handleLine(JSON.stringify({ reply: cb, ok: true, result: 'for b' }))
    await handleLine(JSON.stringify({ reply: ca, ok: true, result: 'for a' }))
    await expect(a).resolves.toBe('for a')
    await expect(b).resolves.toBe('for b')
  })

  it('every pending call is rejected when the app side goes away', async () => {
    out = captureStdout()
    const a = callRust('m.a', {})
    const b = callRust('m.b', {})
    failPendingCalls('app-exited')
    await expect(a).rejects.toThrow('app-exited')
    await expect(b).rejects.toThrow('app-exited')
  })
})
