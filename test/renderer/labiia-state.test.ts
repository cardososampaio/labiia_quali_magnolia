import { describe, it, expect, beforeEach } from 'vitest'
import type { Code } from '../../src/renderer/models/types'
import { EMPTY_DATA, normalizeState } from '../../src/renderer/labiia/state/model'
import { labiiaData, savedLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { editLabiia, justifyEvent, recordEvent } from '../../src/renderer/labiia/state/edit'
import { collectProject } from '../../src/renderer/app/project-file'
import { collectCurrentProject } from '../../src/renderer/stores/merge-review-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

// Cases, records and relations are the researcher's work: they are saved
// with the project they were made in, never with another, and Undo treats
// them like the codes and documents they refer to.

const ANA = 'A0000000-0000-0000-0000-000000000001'
const anaCase = { codeGuid: ANA, role: 'participant' as const, aliases: ['Ana'], wholeSourceGuids: [] }
const open = (labiiaState?: unknown) =>
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx', labiiaState })

beforeEach(() => {
  open()
  useCodeStore.setState({ codes: [] })
  startUndoAfresh()
})

describe('the state belongs to one project', () => {
  it('is saved with the project, and is absent from a project that has none', () => {
    expect(savedLabiiaState()).toBeUndefined()
    expect(collectProject().labiiaState).toBeUndefined()
    editLabiia(() => ({ cases: { [ANA]: anaCase } }))
    expect(collectProject().labiiaState?.cases[ANA].aliases).toEqual(['Ana'])
    expect(collectCurrentProject().labiiaState?.cases[ANA]).toEqual(anaCase)
    expect(useProjectStore.getState().isDirty).toBe(true)
  })

  it('does not follow into a new or another project, not even through Undo', () => {
    editLabiia(() => ({ cases: { [ANA]: anaCase } }))
    recordEvent({ scope: 'case', action: 'created', target: { name: 'Ana' } })
    for (const next of [() => open(), () => useProjectStore.getState().createNewProject()]) {
      open({ cases: { [ANA]: anaCase } })
      next()
      startUndoAfresh()
      expect(collectProject().labiiaState).toBeUndefined()
      useUndoStore.getState().undo()
      expect(labiiaData()).toBe(EMPTY_DATA)
    }
  })
})

describe('reading the state of a file', () => {
  it('comes back as it was saved', () => {
    editLabiia(() => ({
      cases: { [ANA]: anaCase },
      attributeMeta: { [ANA]: { cardinality: 'one', description: 'idade' } },
      tables: { [ANA]: { lexicalUnit: 'row' } },
      redaction: { sensitiveCodeGuids: [ANA], terms: [{ text: 'Recife', replacement: 'Cidade A' }] }
    }))
    recordEvent({ scope: 'case', action: 'created' })
    const saved = JSON.parse(JSON.stringify(savedLabiiaState()))
    open(saved)
    expect(JSON.parse(JSON.stringify(savedLabiiaState()))).toEqual(saved)
  })

  it('matches guids whatever their case, and never fails on a damaged file', () => {
    expect(Object.keys(normalizeState({ cases: { [ANA.toLowerCase()]: { role: 'x' } } }).data.cases)).toEqual([ANA])
    for (const bad of [null, 3, 'x', [], { cases: [], records: 'x', events: [null, {}], redaction: 4 }, { records: [{ guid: 'r' }], links: [{ guid: 'l' }] }]) {
      expect(() => normalizeState(bad)).not.toThrow()
    }
  })

  it('keeps operations recorded by a later version', () => {
    expect(normalizeState({ events: [{ id: '1', at: 'x', scope: 'case', action: 'somethingNew' }] }).events).toHaveLength(1)
  })
})

describe('Undo', () => {
  it('takes a case and its code back in one step, and says so in the history', () => {
    useCodeStore.setState({ codes: [{ guid: ANA, name: 'Ana', isCodable: true, children: [] } as unknown as Code] })
    editLabiia(() => ({ cases: { [ANA]: anaCase } }))
    recordEvent({ scope: 'case', action: 'created', target: { guid: ANA, name: 'Ana' } })

    useUndoStore.getState().undo()
    expect(useCodeStore.getState().codes).toEqual([])
    expect(labiiaData().cases).toEqual({})
    useUndoStore.getState().redo()
    expect(labiiaData().cases[ANA]).toEqual(anaCase)
    expect(useLabiiaState.getState().events.map((e) => `${e.action} ${e.origin}`)).toEqual(['created edit', 'created undo', 'created redo'])
  })

  it('does not take back an export or a justification', () => {
    recordEvent({ scope: 'export', action: 'created' }, { undoable: false })
    justifyEvent(useLabiiaState.getState().events[0].id, ' para o artigo ')
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
    useUndoStore.getState().undo()
    expect(useLabiiaState.getState().events).toEqual([expect.objectContaining({ scope: 'export', justification: 'para o artigo' })])
  })
})

it('an edit that changes nothing leaves the project saved', () => {
  editLabiia((d) => ({ cases: d.cases }))
  editLabiia(() => undefined)
  expect(useProjectStore.getState().isDirty).toBe(false)
})
