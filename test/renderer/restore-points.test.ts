import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args: unknown) => invoke(cmd, args) }))

import { unionById, unionCodeHistories } from '../../src/renderer/labiia/snapshots/histories'
import { restorePoint } from '../../src/renderer/labiia/snapshots/actions'
import { beforeBulkChange } from '../../src/renderer/labiia/snapshots/auto'
import { setSnapshotHost } from '../../src/renderer/labiia/snapshots/host'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'

const entry = (id: string, day: number, justification?: string) => ({ id, at: `2030-01-0${day}`, justification })

describe('histories after a restore', () => {
  it('keeps what happened after the point, once each, as it reads now', () => {
    const restored = [entry('a', 1), entry('b', 2)]
    const now = [entry('a', 1, 'why, written later'), entry('b', 2), entry('c', 3)]
    expect(unionById(now, restored)).toEqual(now)
    expect(unionById([entry('c', 3)], restored).map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps the recording of the codes as it is set now', () => {
    const history = (enabled: boolean, ...ids: string[]) =>
      ({ version: 1 as const, enabled, entries: ids.map((id, i) => ({ id, at: `${i}`, user: '', action: 'created' as const, origin: 'edit' as const })) })
    const merged = unionCodeHistories(history(false, 'a', 'b'), history(true, 'a'))
    expect(merged.enabled).toBe(false)
    expect(merged.entries.map((e) => e.id)).toEqual(['a', 'b'])
  })
})

describe('the automatic point before a bulk change', () => {
  const calls: string[] = []
  let newest: string | null = null
  let dirtyWhenCopied: boolean | null = null

  beforeEach(() => {
    calls.length = 0
    newest = null
    dirtyWhenCopied = null
    invoke.mockReset()
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'labiia_snapshot_list') return { points: newest ? [{ id: 'beside/x', at: newest, automatic: true }] : [], folder: '', dataFolder: '' }
      if (cmd !== 'labiia_snapshot_create') return undefined
      calls.push('copy')
      dirtyWhenCopied = useProjectStore.getState().isDirty
      return { id: 'beside/y', at: new Date().toISOString(), automatic: true, inDataFolder: false, label: 'merge' }
    })
    useLabiiaState.setState({ events: [], inEffect: [] })
    useProjectStore.setState({ filePath: 'C:/p/Estudo.qdpx', isDirty: true, checkoutMarker: null, newerFormat: null })
    setSnapshotHost({
      save: async () => { calls.push('save'); useProjectStore.getState().markClean(); return { ok: true } },
      reopen: async () => 'opened'
    })
  })

  it('saves what is on screen before copying, and records the point', async () => {
    await beforeBulkChange('merge')
    expect(calls).toEqual(['save', 'copy'])
    expect(dirtyWhenCopied).toBe(false)
    expect(useLabiiaState.getState().events.map((e) => [e.scope, e.action, e.origin])).toEqual([['snapshot', 'created', 'batch']])
  })

  it('does nothing, not even save, within ten minutes of the last one', async () => {
    newest = new Date(Date.now() - 9 * 60_000).toISOString()
    await beforeBulkChange('merge')
    expect(calls).toEqual([])
  })

  it('makes one copy when two bulk changes ask together', async () => {
    await Promise.all([beforeBulkChange('a'), beforeBulkChange('b')])
    expect(calls.filter((c) => c === 'copy')).toHaveLength(1)
  })

  it('never stops the change when the copy fails', async () => {
    const showMessage = vi.fn(async () => {})
    vi.stubGlobal('window', { api: { showMessage } })
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'labiia_snapshot_list') throw new Error('os error 5')
    })
    await expect(beforeBulkChange('merge')).resolves.toBeUndefined()
    expect(showMessage).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it('leaves alone a project that has no file or is in use by someone else', async () => {
    useProjectStore.setState({ checkoutMarker: { projectId: 'p', userName: 'Bia', checkedOutAt: '' } })
    await beforeBulkChange('merge')
    useProjectStore.setState({ checkoutMarker: null, filePath: null })
    await beforeBulkChange('merge')
    expect(invoke).not.toHaveBeenCalledWith('labiia_snapshot_list', expect.anything())
  })
})

describe('restoring a point', () => {
  const event = (id: string, day: number) =>
    ({ id, at: `2030-01-0${day}T00:00:00.000Z`, user: '', scope: 'case' as const, action: 'created', origin: 'edit' as const })

  it('keeps the later history, records the restore and saves after the project is open', async () => {
    const order: string[] = []
    vi.stubGlobal('window', { api: { closeMemoWindows: async () => true } })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => { order.push('frame'); queueMicrotask(run); return 0 })
    useProjectStore.setState({ filePath: 'C:/p/Estudo.qdpx', isDirty: false, checkoutMarker: null, newerFormat: null })
    useLabiiaState.setState({ events: [event('a', 1), event('b', 2)], inEffect: [] })
    invoke.mockReset()
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd !== 'labiia_snapshot_restore') return undefined
      order.push('restore')
      return { id: 'beside/before', at: '2030-01-03T00:00:00.000Z', automatic: true, label: 'before' }
    })
    setSnapshotHost({
      save: async (opts) => { order.push(opts?.byThePerson ? 'save by the person' : 'save'); return { ok: true } },
      // The file of the point knows only the first operation.
      reopen: async () => { order.push('reopen'); useLabiiaState.setState({ events: [event('a', 1)] }); return 'opened' }
    })

    await restorePoint({ id: 'beside/then', at: '2030-01-01T12:00:00.000Z', label: 'then', automatic: false, size: 1, inDataFolder: false })

    expect(order).toEqual(['restore', 'reopen', 'frame', 'frame', 'save by the person'])
    expect(useLabiiaState.getState().events.map((e) => [e.scope, e.action])).toEqual([
      ['case', 'created'], ['case', 'created'], ['snapshot', 'created'], ['snapshot', 'restored']
    ])
    vi.unstubAllGlobals()
  })
})
