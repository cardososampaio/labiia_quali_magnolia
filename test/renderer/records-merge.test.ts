// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

import type { Code, Project, TextSource } from '../../src/renderer/models/types'
import { READY_LINK_TYPES } from '../../src/renderer/labiia/links/edit'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { labiiaData, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { MergeReviewWindow } from '../../src/renderer/components/Merge/MergeReviewWindow'
import { useMergeReviewStore } from '../../src/renderer/stores/merge-review-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { t } from '../../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Two copies of one project filled in records on their own: the same record
// with different fields, a field and a record type each made by themselves,
// relations of their own kinds, and a document whose text one of them edited.

const code = (guid: string, children: Code[] = [], name = guid): Code => ({ guid, name, isCodable: true, children }) as Code
const records = (...list: Code[]): Code => ({ ...code(SYSTEM_ROOT_GUID.records, list, 'Fichas'), isCodable: false })
const doc = (guid: string, selections: unknown[] = []): TextSource => ({ guid, name: `${guid}.txt`, sourceType: 'text', selections }) as unknown as TextSource
const at = (guid: string, start: number, end: number, ...codes: string[]) =>
  ({ guid, startPosition: start, endPosition: end, codings: codes.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c, creationDateTime: '2020-01-01T00:00:00Z' })) })
const field = (guid: string, name: string, more: object = {}) => ({ guid, name, type: 'text', cardinality: 'one', ...more })
const filled = (...values: string[]) => ({ state: 'filled', values })
const record = (guid: string, typeGuid: string, values: object, evidence: object[] = [], more: object = {}) =>
  ({ guid, typeGuid, values, evidence, createdAt: '2020-01-01T00:00:00Z', origin: 'manual', ...more })

const ONE = 'A escola fica longe. O ônibus demora.'
const TWO = 'Pedimos uma creche nova.'
/** The same text with a paragraph typed before it, in this copy only. */
const EDITED = 'Nota inicial. A rua é escura. Falta luz.'
const ORIGINAL = 'A rua é escura. Falta luz.'

const ev = (sourceGuid: string, selectionGuid: string, start: number, end: number, text: string) => ({ sourceGuid, selectionGuid, start, end, text })
const onBus = ev('ONE', 'S-BUS', 21, 36, 'O ônibus demora')
const onSchool = ev('ONE', 'S-SCHOOL', 0, 20, 'A escola fica longe.')
const onCreche = ev('TWO', 'S-CRECHE', 8, 23, 'uma creche nova')
const onStreet = ev('THREE', 'S-STREET', 0, 15, 'A rua é escura.')
const gone = ev('THREE', 'S-GONE', 16, 24, 'sumiu já')

const base = { origin: '', users: [], notes: [], tagCategories: [] }

const mine = {
  codes: [code('TEMA'), code('OUTRO'), records(code('POL', [], 'Demanda'), code('ACT-M', [], 'Atores'))],
  sources: [doc('ONE', [at('S-SCHOOL', 0, 20, 'POL')]), doc('TWO'), doc('THREE')],
  state: {
    format: 1,
    recordTypes: [
      { guid: 'TYPE', name: 'Demanda', codeGuid: 'POL', fields: [field('WHAT', 'O quê'), field('WHO', 'Quem'), field('MINE', 'Só aqui'), field('KIND', 'Área', { type: 'list', listOptions: ['Escola'] })] },
      { guid: 'ACT-MINE', name: 'Atores', codeGuid: 'ACT-M', fields: [field('NAME-M', 'Nome')] }
    ],
    records: [
      record('REC', 'TYPE', { WHAT: filled('ônibus'), MINE: filled('só eu'), WHO: filled('Ana'), KIND: filled('Escola') }, [onSchool], { note: 'minha' })
    ],
    linkTypes: [{ guid: 'LT-MINE', name: 'Apoia', direction: 'symmetric' }],
    links: [{ guid: 'L-MINE', typeGuid: 'LT-MINE', from: { kind: 'code', guid: 'TEMA' }, to: { kind: 'code', guid: 'OUTRO' }, createdAt: '' }]
  }
}

const theirs = {
  ...base, name: 'Theirs',
  codes: [code('TEMA'), code('OUTRO'), code('NOVO'), records(code('POL', [], 'Demanda'), code('ACT-T', [], 'atores'))],
  sources: [
    doc('ONE', [at('S-SCHOOL', 0, 20, 'POL'), at('S-BUS', 21, 36, 'POL')]),
    doc('TWO', [at('S-CRECHE', 8, 23, 'POL')]),
    doc('THREE', [at('S-STREET', 0, 15, 'ACT-T'), at('S-GONE', 16, 24, 'ACT-T')])
  ],
  sets: [],
  labiiaState: {
    format: 1,
    recordTypes: [
      { guid: 'TYPE', name: 'Demanda', codeGuid: 'POL', fields: [field('WHAT', 'O quê'), field('WHO', 'Quem'), field('THEIRS', 'Só lá'), field('AREA-2', 'área', { type: 'list', listOptions: ['Rua'] })] },
      { guid: 'ACT-THEIRS', name: 'atores', codeGuid: 'ACT-T', fields: [field('NAME-T', 'nome'), field('ROLE', 'Papel')] }
    ],
    records: [
      record('REC', 'TYPE', { WHAT: filled('transporte'), THEIRS: filled('só eles'), WHO: filled('Bia') }, [onBus, onCreche], { note: 'deles' }),
      record('NEW', 'TYPE', { 'AREA-2': filled('Rua') }, []),
      record('ACT', 'ACT-THEIRS', { 'NAME-T': filled('Prefeitura'), ROLE: filled('decide') }, [onStreet, gone])
    ],
    linkTypes: [{ guid: 'LT-THEIRS', name: 'apoia', direction: 'symmetric' }],
    links: [
      { guid: 'L-SAME', typeGuid: 'LT-THEIRS', from: { kind: 'code', guid: 'OUTRO' }, to: { kind: 'code', guid: 'TEMA' }, createdAt: '' },
      { guid: 'L-NEW', typeGuid: READY_LINK_TYPES[2].guid, from: { kind: 'code', guid: 'NOVO' }, to: { kind: 'code', guid: 'TEMA' }, createdAt: '' }
    ]
  }
} as unknown as Project

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

async function openReview() {
  ;(window as unknown as { api: unknown }).api = {
    readQdpxForCompare: async () => ({ ...theirs, sourceContents: { ONE, TWO, THREE: ORIGINAL }, filePath: 'C:/t.qdpx' }), readCompareBinary: vi.fn()
  }
  await useMergeReviewStore.getState().openCompare('C:/t.qdpx')
  expect(useMergeReviewStore.getState().error).toBeNull()
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(createElement(MergeReviewWindow, { onClose: () => {} })))
  const section = (label: string) => [...host.querySelectorAll('[aria-pressed]')].find((e) => e.textContent!.startsWith(label)) as HTMLElement
  const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.startsWith(label))!
  const click = (e: HTMLElement) => act(() => e.click())
  const approve = (...guids: string[]) => act(() => { for (const g of guids) useMergeReviewStore.getState().toggle('labiia', g) })
  const apply = async () => { act(() => button('Apply').click()); await flush(); act(() => root.unmount()) }
  return { host, section, button, click, approve, apply, close: () => act(() => root.unmount()) }
}

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'Mine', origin: '', users: [], filePath: 'C:/m.qdpx', labiiaState: mine.state })
  useDocumentStore.setState({ sources: structuredClone(mine.sources), sourceContents: { ONE, TWO, THREE: EDITED }, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes(structuredClone(mine.codes))
  useTagStore.setState({ categories: [], tags: [] })
  useMergeReviewStore.getState().reset()
})

const recordNamed = (guid: string) => labiiaData().records.find((r) => r.guid === guid)!
const typeNamed = (guid: string) => labiiaData().recordTypes.find((x) => x.guid === guid)!
/** The codings of a document here: where each passage is and what it is coded with. */
const marks = (guid: string) => useDocumentStore.getState().sources.find((s) => s.guid === guid)!.selections
  .map((s) => [s.startPosition, s.endPosition, ...s.codings.map((c) => c.codeGuid).sort()])

describe('reviewing the records of another copy', () => {
  it('shows in which fields a record differs, with both values', async () => {
    const r = await openReview()
    r.click(r.section('Records'))
    const cells = [...r.host.querySelectorAll('tbody tr')].map((row) => [...row.children].map((c) => c.textContent))
    expect(cells).toContainEqual(['O quê', 'ônibus', 'transporte'])
    expect(cells).toContainEqual(['Quem', 'Ana', 'Bia'])
    expect(cells).toContainEqual(['Só aqui', 'só eu', '—'])
    expect(cells).toContainEqual(['Só lá', '—', 'só eles'])
    expect(cells).toContainEqual([t('labiia.records.table.col.note'), 'minha', 'deles'])
    expect(r.host.textContent).toContain(t('labiia.merge.fieldsThere', { names: 'Só lá' }))
    expect(r.host.textContent).toContain(t('labiia.merge.joinedType', { name: 'Atores' }))
    r.close()
  })

  it('lists a relation both made, each with a kind of its own, only once', async () => {
    const r = await openReview()
    const links = useMergeReviewStore.getState().diff!.labiia!.items.filter((i) => i.part === 'links')
    expect(links.map((i) => [i.guid, i.bucket])).toEqual([['L-NEW', 'onlyTheirs']])
    r.approve('L-NEW')
    r.click(r.section('Relations'))
    // The code it starts at has not been chosen.
    expect(r.host.textContent).toContain(t('labiia.merge.missingCode', { name: links[0].name }))
    r.close()
  })

  // The evidence travels with its record: listed again under Codings it would
  // read as a coding of the research, and ticked alone it would point at a
  // record type this copy may not have.
  it('does not offer the evidence of records as codings', async () => {
    const r = await openReview()
    const offered = useMergeReviewStore.getState().diff!.codings
      .flatMap((c) => (c.coarse ? [] : [...c.onlyMine, ...c.onlyTheirs]))
      .map((x) => x.coding.codeGuid)
    expect(offered).toEqual([])
    r.close()
  })
})

describe('merging records', () => {
  it('adds up what each filled in, takes theirs where they disagree and keeps what was chosen', async () => {
    const r = await openReview()
    r.approve('REC')
    r.click(r.section('Records'))
    const keep = [...r.host.querySelectorAll('tbody tr')].find((row) => row.firstChild!.textContent === 'Quem')!.querySelector<HTMLInputElement>('input[type="radio"]')!
    r.click(keep)
    await r.apply()

    expect(recordNamed('REC').values).toEqual({
      WHAT: filled('transporte'), WHO: filled('Ana'), MINE: filled('só eu'), THEIRS: filled('só eles'), KIND: filled('Escola')
    })
    expect(recordNamed('REC').note).toBe('deles')
    // The evidence of both, in two documents, marked with the type's code.
    expect(recordNamed('REC').evidence.map((e) => e.selectionGuid)).toEqual(['S-SCHOOL', 'S-BUS', 'S-CRECHE'])
    expect(marks('ONE')).toEqual([[0, 20, 'POL'], [21, 36, 'POL']])
    expect(marks('TWO')).toEqual([[8, 23, 'POL']])
    // Their field comes with the value, though the type was not ticked.
    expect(typeNamed('TYPE').fields.map((f) => f.guid)).toEqual(['WHAT', 'WHO', 'MINE', 'KIND', 'THEIRS'])
  })

  it('takes their definition of a type without losing the fields only this copy has', async () => {
    const r = await openReview()
    r.approve('TYPE', 'NEW')
    await r.apply()
    expect(typeNamed('TYPE').fields.map((f) => f.guid)).toEqual(['WHAT', 'WHO', 'THEIRS', 'KIND', 'MINE'])
    // The same list made in each copy is one, with the options of both.
    expect(typeNamed('TYPE').fields[3].listOptions).toEqual(['Rua', 'Escola'])
    expect(recordNamed('NEW').values).toEqual({ KIND: filled('Rua') })
    expect(recordNamed('REC').values.MINE).toEqual(filled('só eu'))
  })

  it('joins record types of the same name, and finds the words in the edited text', async () => {
    const r = await openReview()
    r.approve('ACT')
    await r.apply()
    expect(labiiaData().recordTypes.map((x) => x.guid)).toEqual(['TYPE', 'ACT-MINE'])
    expect(typeNamed('ACT-MINE').fields.map((f) => [f.guid, f.name])).toEqual([['NAME-M', 'Nome'], ['ROLE', 'Papel']])
    const act_ = recordNamed('ACT')
    expect([act_.typeGuid, act_.values]).toEqual(['ACT-MINE', { 'NAME-M': filled('Prefeitura'), ROLE: filled('decide') }])
    // The words moved with the paragraph typed before them.
    expect(act_.evidence[0]).toMatchObject({ start: 14, end: 29, text: 'A rua é escura.' })
    // The words that are nowhere keep no place that would say something else.
    expect(act_.evidence[1]).toMatchObject({ text: 'sumiu já' })
    expect(act_.evidence[1].start).toBeUndefined()
    expect(marks('THREE')).toEqual([[14, 29, 'ACT-M']])
    expect(useDocumentStore.getState().sources[2].selections[0].guid).toBe(act_.evidence[0].selectionGuid)
    // Nothing of theirs stays apart as a code of its own.
    expect(useCodeStore.getState().findCode('ACT-T')).toBeFalsy()
  })

  it('keeps the two types when the researcher says they are not the same', async () => {
    const r = await openReview()
    r.click(r.section('Records'))
    r.click(r.button(t('labiia.merge.keepApart')))
    r.approve('ACT')
    await r.apply()
    expect(labiiaData().recordTypes.map((x) => x.guid)).toEqual(['TYPE', 'ACT-MINE', 'ACT-THEIRS'])
    expect(recordNamed('ACT').typeGuid).toBe('ACT-THEIRS')
    expect(useCodeStore.getState().findCode('ACT-T')).toBeTruthy()
  })

  it('a record removed here takes the mark of its evidence with it', async () => {
    const r = await openReview()
    useDocumentStore.setState((s) => ({ sources: s.sources }))
    useLabiiaState.setState((s) => ({ data: { ...s.data, records: [...s.data.records, record('LOCAL', 'TYPE', {}, [onBus]) as never] } }))
    useDocumentStore.setState((s) => ({ sources: s.sources.map((x) => (x.guid === 'ONE' ? doc('ONE', [at('S-SCHOOL', 0, 20, 'POL'), at('S-BUS', 21, 36, 'POL', 'TEMA')]) : x)) }))
    r.close()
    const again = await openReview()
    expect(useMergeReviewStore.getState().diff!.labiia!.items.find((i) => i.guid === 'LOCAL')!.bucket).toBe('onlyMine')
    again.approve('LOCAL')
    await again.apply()
    expect(labiiaData().records.map((x) => x.guid)).toEqual(['REC'])
    expect(marks('ONE')).toEqual([[0, 20, 'POL'], [21, 36, 'TEMA']])
  })

  it('does not add a relation twice, and brings the ready-made kinds as they are', async () => {
    const r = await openReview()
    r.approve('L-NEW')
    act(() => useMergeReviewStore.getState().toggle('codes', 'NOVO'))
    await r.apply()
    expect(labiiaData().links.map((l) => l.guid)).toEqual(['L-MINE', 'L-NEW'])
    expect(labiiaData().linkTypes.map((x) => x.guid)).toEqual(['LT-MINE'])
  })
})
