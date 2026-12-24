/**
 * The AI Assistance tab says what the program can check: an app counts as
 * connected only when its settings start this program and AI apps are
 * allowed, and settings that can't be read or have an error are never
 * offered for change.
 */
import { describe, expect, it } from 'vitest'
import { AI_APPS, OUTCOMES, appRow, steps, type McpStatus, type Registration } from '../../src/renderer/labiia/mcp-status'
import en from '../../src/renderer/locales/en.json'

const text = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en.labiia.mcp)
const ALL: Registration[] = ['notInstalled', 'unreadable', 'badSettings', 'missing', 'current', 'otherProgram', 'programMissing', 'turnedOff']
const status: McpStatus = { enabled: true, listening: true, listenError: null, sameFolder: true, endpointFound: true, reachable: true, claude: 'current', claudeCode: 'missing', codex: 'missing', antigravity: 'missing', devBuild: false, lastAppCall: null }

describe("an app's line", () => {
  it('is connected only with AI apps allowed too', () => {
    expect(appRow('current', true)).toEqual({ mark: 'ok', state: 'state.current', add: null, remove: true })
    expect(appRow('current', false).mark).toBe('pending')
    for (const r of ALL.filter((r) => r !== 'current')) expect(appRow(r, true).mark, r).not.toBe('ok')
  })

  it('offers no change to settings that are not there, unreadable or wrong', () => {
    for (const r of ['notInstalled', 'unreadable', 'badSettings'] as const) {
      expect(appRow(r, true)).toMatchObject({ add: null, remove: false })
    }
  })

  it('has a text for every state, button, app and outcome', () => {
    for (const r of ALL) for (const on of [true, false]) {
      const row = appRow(r, on)
      expect(text(row.state), row.state).toBeTypeOf('string')
      if (row.add) expect(text(row.add)).toBeTypeOf('string')
    }
    for (const app of AI_APPS) expect(text(`app.${app}`)).toBeTypeOf('string')
    for (const code of [...OUTCOMES, 'failed']) expect(text(`outcome.${code}`), code).toBeTypeOf('string')
  })
})

describe('the steps of the connection', () => {
  const marks = (s: Partial<McpStatus>): string => steps({ ...status, ...s }, (iso) => iso).map((x) => x.mark).join(' ')
  it('waits for a real call before saying an app reaches the program', () => {
    expect(marks({})).toBe('ok ok ok pending')
    expect(marks({ lastAppCall: '2026-01-01T10:00:00Z' })).toBe('ok ok ok ok')
  })
  it('names the step that fails', () => {
    expect(marks({ listening: false, endpointFound: false, reachable: false })).toBe('problem problem problem pending')
    expect(marks({ sameFolder: false })).toBe('ok problem ok pending')
    for (const s of [{}, { listening: false }, { listening: false, listenError: 'endpointWriteFailed' as const }, { sameFolder: false }, { endpointFound: false, reachable: false }]) {
      for (const step of steps({ ...status, ...s }, (iso) => iso)) expect(text(step.text), step.text).toBeTypeOf('string')
    }
  })
})
