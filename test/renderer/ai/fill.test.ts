// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import type { TagCategory, TextSource } from '../../../src/renderer/models/types'
import { useAiStore, type ChatRefs } from '../../../src/renderer/stores/ai-store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { useTagStore } from '../../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../../src/renderer/stores/undo-store'
import { EMPTY_DATA, STATE_FORMAT, type RecordType } from '../../../src/renderer/labiia/state/model'
import { loadLabiiaState, useLabiiaState } from '../../../src/renderer/labiia/state/store'
import { createValueIndex } from '../../../src/renderer/labiia/attributes/attribute-grid-model'
import { subjectKey, setManyValues } from '../../../src/renderer/labiia/attributes/subjects'
import { PART_CHARS, parseReply, planFill, runFill, systemPrompt, userPrompt, type FillTargets } from '../../../src/renderer/labiia/ai/fill-run'
import { approve } from '../../../src/renderer/utils/ai/apply'
import { problemsOf } from '../../../src/renderer/utils/ai/fill'
import { runTool } from '../../../src/renderer/utils/ai/tools'

// "Fill with AI" proposes; nothing is written until approved, nothing filled
// is overwritten unseen, and what can't be checked is marked.

const TEXT = 'Moro em Curitiba há dez anos.\nTrabalho como professora desde 2015.'
const OTHER = 'Não quis dizer onde mora.'

const CATEGORIES: TagCategory[] = [
  { guid: 'CITY', name: 'Cidade', type: 'text' },
  { guid: 'JOB', name: 'Ocupação', type: 'list', listOptions: ['Professora', 'Médica'] },
  { guid: 'YEARS', name: 'Anos', type: 'numeric' }
]
const TYPE: RecordType = {
  guid: 'T1', name: 'Trajetória', codeGuid: 'CT', fields: [
    { guid: 'SINCE', name: 'Desde', type: 'date', cardinality: 'one' },
    { guid: 'PLACES', name: 'Lugares', type: 'text', cardinality: 'many' }
  ]
}
const model = { service: 'openai' as const, model: 'm', effort: 'high' as const }
const complete = vi.fn(async (..._: unknown[]) => '')
const quiet = { progress: () => undefined, cancelled: () => false }

const doc = (guid: string) => ({ kind: 'document' as const, sourceGuid: guid })
const valuesOf = (category: string, guid: string): string[] =>
  createValueIndex()(useTagStore.getState().tags).get(category)?.values.get(subjectKey(doc(guid))) ?? []
const proposals = () => useAiStore.getState().proposals
const approveAll = () => approve(proposals().map((p) => p.id))
const reply = (fields: unknown[]) => JSON.stringify({ fields })
const targets = (categoryGuids: string[], guids = ['D1']): FillTargets => ({ kind: 'attributes', subjects: guids.map(doc), categoryGuids })
const run = async (t: FillTargets, onlyEmpty = true) => runFill(planFill(t, { onlyEmpty, language: 'pt' }), model, quiet)

beforeEach(() => {
  complete.mockReset()
  ;(window as unknown as { api: unknown }).api = { ai: { complete } }
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({
    sources: ['D1', 'D2'].map((guid) => ({ guid, name: guid, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: { D1: TEXT, D2: OTHER }, folders: [], sourceFolder: {}
  } as never)
  useTagStore.setState({ categories: CATEGORIES, tags: [] })
  loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA, recordTypes: [TYPE] })
  useAiStore.getState().setProjectAi(undefined)
  startUndoAfresh()
})

describe('what is asked for', () => {
  it('asks only for what is empty, and says which attributes have no instruction', () => {
    setManyValues([{ ref: doc('D1'), categoryGuid: 'CITY', values: ['Recife'] }])
    const plan = planFill(targets(['CITY', 'YEARS'], ['D1', 'D2']), { onlyEmpty: true, language: 'pt' })
    expect(plan.jobs.map((j) => j.fields.map((f) => f.guid))).toEqual([['YEARS'], ['CITY', 'YEARS']])
    expect(plan.calls).toBe(2)
    expect(plan.noInstruction).toEqual(['Cidade', 'Anos'])
  })

  it('writes the instructions in the language asked for', () => {
    const plan = planFill(targets(['CITY']), { onlyEmpty: true, language: 'es' })
    expect(systemPrompt(plan, plan.jobs[0])).toContain('Reglas:')
    expect(userPrompt(plan, plan.jobs[0], 0)).toContain('Curitiba')
  })

  it('reads a reply in a code block, and nothing from what is not one', () => {
    expect(parseReply('```json\n' + reply([{ id: 'f1', values: [3] }]) + '\n```')?.get('F1')?.values).toEqual(['3'])
    expect(parseReply('não sei')).toBeNull()
    expect(parseReply('{"other":1}')).toBeNull()
  })
})

describe('what comes back', () => {
  it('proposes values with their quote, "not stated", and marks what can\'t be checked', async () => {
    complete.mockResolvedValueOnce(reply([
      { id: 'F1', values: ['Curitiba'], quote: 'Moro em Curitiba' },
      { id: 'F2', values: ['Engenheira'], quote: 'Trabalho como professora' },
      { id: 'F3', values: [], quote: '' }
    ]))
    const report = await run(targets(['CITY', 'JOB', 'YEARS']))
    expect(report).toMatchObject({ proposals: 3, flagged: 1, notStated: 1 })
    const [city, job, years] = proposals().map((p) => p.change as never as Record<string, unknown>)
    expect(city).toMatchObject({ type: 'setAttribute', values: ['Curitiba'], quote: { start: 0, end: 16, text: 'Moro em Curitiba' } })
    expect(job.problem).toBe('option')
    expect(years).toMatchObject({ notStated: true, values: [] })
    expect(valuesOf('CITY', 'D1')).toEqual([])
  })

  it('marks an invalid number and an invented quote; the number can never be approved', async () => {
    complete.mockResolvedValue(reply([
      { id: 'F1', values: ['Curitiba'], quote: 'Nasci em Curitiba' },
      { id: 'F2', values: ['dez'], quote: 'há dez anos' }
    ]))
    await run(targets(['CITY', 'YEARS']))
    expect(proposals().map((p) => problemsOf(p.change))).toEqual([['quote'], ['number']])
    expect(approveAll()).toEqual({ applied: 1, failed: 1 })
    expect(valuesOf('YEARS', 'D1')).toEqual([])
  })

  it('splits a long text into parts and joins their answers', async () => {
    const line = 'Uma linha qualquer da entrevista, repetida para alongar o texto.\n'
    useDocumentStore.setState({ sourceContents: { D1: 'Morei em Natal.\n' + line.repeat(Math.ceil(PART_CHARS / line.length)) + 'Depois, em Belém.', D2: OTHER } } as never)
    const t: FillTargets = { kind: 'records', typeGuid: 'T1', sourceGuids: ['D1'] }
    const plan = planFill(t, { onlyEmpty: true, language: 'pt' })
    expect(plan.jobs[0].parts).toHaveLength(2)
    complete
      .mockResolvedValueOnce(reply([{ id: 'F1', values: ['2015'], quote: 'Morei' }, { id: 'F2', values: ['Natal'], quote: 'Morei em Natal' }]))
      .mockResolvedValueOnce(reply([{ id: 'F1', values: ['2016'], quote: '' }, { id: 'F2', values: ['Belém'], quote: 'em Belém' }]))
    await runFill(plan, model, quiet)
    const fields = (proposals()[0].change as { fields: { value: unknown; problem?: string }[] }).fields
    expect(fields[0]).toMatchObject({ value: { state: 'filled', values: ['2015'] }, problem: 'conflict' })
    expect(fields[1].value).toEqual({ state: 'filled', values: ['Natal', 'Belém'] })
  })

  it('does not say "not stated" when a part got no answer, and stops when the service keeps failing', async () => {
    complete.mockResolvedValue('?')
    expect(await run(targets(['CITY']))).toMatchObject({ proposals: 0, unanswered: 1, notStated: 0 })
    complete.mockRejectedValue(new Error('sem rede'))
    expect(await run(targets(['CITY', 'YEARS'], ['D1', 'D2']))).toMatchObject({ proposals: 0, error: 'sem rede' })
    expect(complete).toHaveBeenCalledTimes(5)
  })
})

describe('approving', () => {
  it('writes a batch that one Undo takes back, and Redo brings again', async () => {
    complete.mockResolvedValue(reply([{ id: 'F1', values: ['Curitiba'], quote: 'Curitiba' }]))
    await run(targets(['CITY']))
    complete.mockResolvedValue(reply([{ id: 'F1', values: ['Olinda'], quote: 'onde mora' }]))
    await run(targets(['CITY'], ['D2']))
    expect(approveAll()).toEqual({ applied: 2, failed: 0 })
    expect([...valuesOf('CITY', 'D1'), ...valuesOf('CITY', 'D2')]).toEqual(['Curitiba', 'Olinda'])
    useUndoStore.getState().undo()
    expect([...valuesOf('CITY', 'D1'), ...valuesOf('CITY', 'D2')]).toEqual([])
    expect(proposals().map((p) => p.status)).toEqual(['pending', 'pending'])
    useUndoStore.getState().redo()
    expect(proposals().map((p) => p.status)).toEqual(['approved', 'approved'])
  })

  it('never writes over a value the proposal did not show', async () => {
    complete.mockResolvedValue(reply([{ id: 'F1', values: ['Curitiba'], quote: 'Curitiba' }]))
    await run(targets(['CITY']))
    setManyValues([{ ref: doc('D1'), categoryGuid: 'CITY', values: ['Recife'] }])
    expect(approveAll()).toEqual({ applied: 0, failed: 1 })
    expect(valuesOf('CITY', 'D1')).toEqual(['Recife'])
  })

  it('shows the value there when asked to fill what is filled', async () => {
    setManyValues([{ ref: doc('D1'), categoryGuid: 'CITY', values: ['Recife'] }])
    complete.mockResolvedValue(reply([{ id: 'F1', values: ['Curitiba'], quote: 'Curitiba' }]))
    await run(targets(['CITY']), false)
    expect(proposals()[0].change).toMatchObject({ before: ['Recife'], values: ['Curitiba'] })
    approveAll()
    expect(valuesOf('CITY', 'D1')).toEqual(['Curitiba'])
  })

  it('makes a record with its evidence, as made by AI', async () => {
    complete.mockResolvedValue(reply([{ id: 'F1', values: ['2015'], quote: 'desde 2015' }, { id: 'F2', values: ['Curitiba'], quote: 'em Curitiba' }]))
    await run({ kind: 'records', typeGuid: 'T1', sourceGuids: ['D1'] })
    expect(approveAll()).toEqual({ applied: 1, failed: 0 })
    const [record] = useLabiiaState.getState().data.records
    expect(record).toMatchObject({ typeGuid: 'T1', origin: 'ai', values: { SINCE: { values: ['2015'] } } })
    expect(record.evidence).toHaveLength(2)
  })

  it('refuses a kind of change it does not know, touching nothing', () => {
    useAiStore.setState({
      proposals: [{ id: 'x', chatId: 's', change: { type: 'somethingNew', sourceGuid: 'D1' } as never, reason: '', status: 'pending', createdAt: '', model: 'm' }]
    })
    const before = useDocumentStore.getState().sources
    expect(approveAll()).toEqual({ applied: 0, failed: 1 })
    expect(useDocumentStore.getState().sources).toEqual(before)
    expect(proposals()[0].failure).toBeTruthy()
  })
})

describe('the connector', () => {
  const refs = (): ChatRefs => ({ documents: {}, codes: {}, newCodes: {}, passages: {} }) as unknown as ChatRefs

  it('lists attributes and records, and proposes a value', () => {
    const r = refs()
    runTool('list_documents', {}, r)
    expect(runTool('list_attributes', { document: 'D1' }, r).content).toContain('A1 | Cidade | text')
    expect(runTool('list_records', {}, r).content).toContain('T1 | Trajetória')
    const o = runTool('propose_attribute_value', { attribute: 'A1', document: 'D1', values: ['Curitiba'], quote: 'Moro em Curitiba', reason: 'x' }, r)
    expect(o.proposals?.[0].change).toMatchObject({ type: 'setAttribute', categoryGuid: 'CITY', before: [] })
    const record = runTool('propose_record', { type: 'T1', document: 'D1', fields: [{ field: 'F1', values: ['2015'] }], reason: 'x' }, r)
    expect(record.proposals?.[0].change).toMatchObject({ type: 'fillRecord', typeGuid: 'T1' })
  })

  it('refuses what can\'t be written and never removes a value', () => {
    const r = refs()
    runTool('list_documents', {}, r)
    runTool('list_attributes', {}, r)
    const call = (input: Record<string, unknown>) => runTool('propose_attribute_value', { document: 'D1', reason: 'x', ...input }, r)
    expect(call({ attribute: 'A3', values: ['dez'] }).isError).toBe(true)
    expect(call({ attribute: 'A1', values: ['Curitiba'], quote: 'Nasci lá' }).isError).toBe(true)
    expect(call({ attribute: 'A2', values: ['Engenheira'] }).proposals?.[0].change).toMatchObject({ problem: 'option' })
    setManyValues([{ ref: doc('D1'), categoryGuid: 'CITY', values: ['Recife'] }])
    expect(call({ attribute: 'A1', not_stated: true }).isError).toBe(true)
    expect(call({ attribute: 'A1', values: ['Recife'] }).isError).toBe(true)
  })
})
