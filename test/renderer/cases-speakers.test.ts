import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findSpeakers } from '../../src/renderer/labiia/cases/detect'
import { createCase, projectCases } from '../../src/renderer/labiia/cases/edit'
import {
  acceptOffer, applySpeakers, closeSpeakers, forgetMissing, nextDocument, offerImported, recogniseSpeakers, recogniseTranscriptSpeakers
} from '../../src/renderer/labiia/cases/speakers-actions'
import { planSpeakers, sampleOf, sampleTimes, startingRows, type SpeakerRow } from '../../src/renderer/labiia/cases/speakers-model'
import { useSpeakers } from '../../src/renderer/labiia/cases/speakers-store'
import { giveWholeDocuments, ownerOfAll } from '../../src/renderer/labiia/cases/speakers-whole-dialog'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { detectSpeakers } from '../../src/renderer/utils/transcript-speakers'
import { parseSubtitleTranscript } from '../../src/renderer/utils/timestamp-parser'

// From a transcript to cases: what the dialog suggests, what it applies, and
// when it opens at all.

const TALK = 'Moderadora: Como foi?\nAna: O posto 😀 fechou.\nBia: Longe.\nModeradora: E aí?\nAna: Nada.\nBia: Pois é.'
const SECOND = 'Moderadora: De novo.\nANA: Sim.\nModeradora: Certo?\nANA: Certo.'
const showMessage = vi.fn(async () => {})

const speech = (guid: string): [string, string[]][] => {
  const { sources, sourceContents } = useDocumentStore.getState()
  const points = [...sourceContents[guid]]
  return projectCases().map((c) => [c.name, sources.find((s) => s.guid === guid)!.selections
    .filter((s) => s.codings.some((k) => k.codeGuid === c.codeGuid))
    .map((s) => points.slice(s.startPosition, s.endPosition).join(''))])
}
const add = (name: string, content: string, type?: 'pdf' | 'survey'): string => useDocumentStore.getState().addSource(name, content, type)
const rowsOf = (content: string): SpeakerRow[] => startingRows(findSpeakers(content)!.speakers, projectCases())
const apply = (guid: string, rows: SpeakerRow[]): void => applySpeakers(guid, planSpeakers(rows, projectCases()).choices)

beforeEach(() => {
  vi.stubGlobal('window', { api: { showMessage } })
  showMessage.mockClear()
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({ sources: [], sourceContents: {}, folders: [], sourceFolder: {} })
  loadLabiiaState(undefined)
  useSpeakers.setState({ added: [], queue: [], total: 0, offer: null, marked: { turns: 0, cases: [] }, done: null, whole: null })
  startUndoAfresh()
})

describe('what the dialog suggests', () => {
  it('a new case named as the label, the role guessed; a known one by name or other name, with its role', () => {
    const known = createCase('Ana Souza', { aliases: ['Ana'], role: 'moderator' })!
    expect(rowsOf(TALK).map((r) => [r.speaker.label, r.target.kind === 'case' ? r.target.guid : r.target.kind, r.role, r.name])).toEqual([
      ['Moderadora', 'new', 'moderator', 'Moderadora'], ['Ana', known, 'moderator', 'Ana'], ['Bia', 'new', 'participant', 'Bia']
    ])
  })

  it('one case for two speakers of the same new name, and an existing case for its name typed', () => {
    const known = createCase('Carla')!
    const rows = rowsOf(TALK)
    rows[0].target = { kind: 'ignore' }
    rows[1].name = 'Dupla'
    rows[2].name = ' dupla '
    let plan = planSpeakers(rows, projectCases())
    expect([plan.newCases, plan.turns, plan.together]).toEqual([1, 4, [{ name: 'Dupla', labels: ['Ana', 'Bia'] }]])
    expect(plan.choices.map((c) => c.to)).toEqual([{ name: 'Dupla' }, { name: 'Dupla' }])
    rows[1].name = 'CARLA'
    rows[2].name = ''
    plan = planSpeakers(rows, projectCases())
    expect([plan.newCases, plan.turns, plan.unnamed]).toEqual([0, 2, true])
    expect(plan.choices[0].to).toEqual({ codeGuid: known })
  })

  it('samples the first speech, and finds its time in a timed transcript', () => {
    const speakers = findSpeakers(TALK)!.speakers
    expect(sampleOf(TALK, speakers[1], 9)).toBe('O posto 😀…')
    expect(sampleTimes(TALK, speakers, { 0: 0, 1: 5, 2: 9, 3: 12 })).toMatchObject({ Ana: { start: 5, end: 9 }, Bia: { start: 9, end: 12 } })
    expect(sampleTimes(TALK, speakers, undefined)).toEqual({})
  })
})

describe('applying', () => {
  it('codes each speech without its label, in one Undo, and the next document finds the same people', () => {
    const first = add('Grupo.txt', TALK)
    const second = add('Grupo 2.txt', SECOND)
    startUndoAfresh()
    recogniseSpeakers([first, second])
    expect([useSpeakers.getState().total, useSpeakers.getState().queue.map((r) => r.sourceGuid)]).toEqual([2, [first, second]])
    apply(first, rowsOf(TALK))
    expect(speech(first)).toEqual([['Moderadora', ['Como foi?', 'E aí?']], ['Ana', ['O posto 😀 fechou.', 'Nada.']], ['Bia', ['Longe.', 'Pois é.']]])
    expect(useSpeakers.getState().queue).toHaveLength(1)
    const rows = rowsOf(SECOND)
    expect(rows.map((r) => r.target.kind)).toEqual(['case', 'case'])
    apply(second, rows)
    expect(projectCases()).toHaveLength(3)
    // Ten turns of three people, said once at the end.
    expect(useSpeakers.getState().done).toEqual({ turns: 10, cases: 3 })
    useUndoStore.getState().undo()
    expect(projectCases()).toEqual([])
    expect(useLabiiaState.getState().events.length).toBeGreaterThan(0)
  })

  it('skipping marks nothing, and closing leaves the rest', () => {
    const a = add('a.txt', TALK)
    const b = add('b.txt', SECOND)
    recogniseSpeakers([a, b])
    nextDocument()
    expect(useSpeakers.getState().queue.map((r) => r.sourceGuid)).toEqual([b])
    closeSpeakers()
    expect([useSpeakers.getState().queue, useSpeakers.getState().done, projectCases()]).toEqual([[], null, []])
  })
})

describe('when it opens', () => {
  it('notes text and PDF documents added, not spreadsheets or notes', () => {
    const text = add('a.txt', TALK)
    const pdf = add('b.pdf', TALK, 'pdf')
    add('c.csv', 'x', 'survey')
    expect(useSpeakers.getState().added).toEqual([text, pdf])
  })

  it('opens for one conversation imported alone, and only offers among several', async () => {
    await offerImported([add('a.txt', TALK)])
    expect(useSpeakers.getState().queue).toHaveLength(1)
    useSpeakers.setState({ queue: [] })
    const several = [add('b.txt', TALK), add('c.txt', 'Um relatório.'), add('d.txt', SECOND)]
    await offerImported(several)
    expect(useSpeakers.getState().queue).toEqual([])
    expect(useSpeakers.getState().offer).toEqual({ sourceGuids: [several[0], several[2]], imported: 3 })
    acceptOffer()
    expect([useSpeakers.getState().queue.map((r) => r.sourceGuid), useSpeakers.getState().offer]).toEqual([[several[0], several[2]], null])
  })

  it('says nothing for a text that is no conversation, or in a project that cannot change', async () => {
    await offerImported([add('a.txt', 'Um relatório.')])
    const talk = add('b.txt', TALK)
    useProjectStore.setState({ newerFormat: '9.9' })
    await offerImported([talk])
    expect([useSpeakers.getState().queue, useSpeakers.getState().offer]).toEqual([[], null])
    recogniseSpeakers([talk])
    expect(useSpeakers.getState().queue).toEqual([])
  })

  it('from the menu, says which forms are read when there is no conversation', () => {
    recogniseSpeakers([add('a.txt', 'Um relatório.')])
    expect(showMessage).toHaveBeenCalledOnce()
    expect(useSpeakers.getState().queue).toEqual([])
  })

  it('drops what waits on documents of a project that was closed', () => {
    recogniseSpeakers([add('a.txt', TALK)])
    useSpeakers.setState({ offer: { sourceGuids: ['x'], imported: 2 }, whole: ['x'] })
    useDocumentStore.setState({ sources: [], sourceContents: {} })
    forgetMissing()
    expect(useSpeakers.getState()).toMatchObject({ queue: [], offer: null, whole: null })
  })

  it('takes the speakers a transcription file names, or else the labels of its text', () => {
    const parsed = parseSubtitleTranscript('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ana>Oi.\n\n00:00:04.000 --> 00:00:05.000\n<v Bia>Olá.\n')!
    const guid = add('gravação.m4a', parsed.content)
    recogniseTranscriptSpeakers(guid, detectSpeakers(parsed))
    expect(useSpeakers.getState().queue[0].named).toMatchObject({ samples: { Ana: { start: 1, end: 4 } }, speakers: [{ label: 'Ana' }, { label: 'Bia' }] })
    useSpeakers.setState({ queue: [] })
    recogniseTranscriptSpeakers(add('b.m4a', TALK), [])
    expect(useSpeakers.getState().queue[0].named).toBeUndefined()
    useSpeakers.setState({ queue: [] })
    recogniseTranscriptSpeakers(add('c.m4a', 'sem rótulos'), [])
    expect(useSpeakers.getState().queue).toEqual([])
  })
})

describe('whole documents', () => {
  it('go to one case, a new one or an existing one of that name, or to none', () => {
    const docs = [add('a.txt', 'x'), add('b.txt', 'y')]
    expect(giveWholeDocuments(docs, 'new', 'Rui')).toBe(true)
    const rui = projectCases()[0].codeGuid
    expect(ownerOfAll(docs, projectCases())).toBe(rui)
    giveWholeDocuments(docs.slice(0, 1), 'new', 'RUI')
    expect(projectCases()).toHaveLength(1)
    giveWholeDocuments(docs, '', '')
    expect(projectCases()[0].wholeSourceGuids).toEqual([])
    expect(giveWholeDocuments(docs, 'new', '  ')).toBe(false)
  })
})

describe('size', () => {
  it('finds and assigns 2 thousand turns at once', () => {
    const text = Array.from({ length: 2000 }, (_, i) => `[00:${String((i / 60) | 0).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}] P${i % 8}: fala número ${i} 😀`).join('\n')
    const guid = add('grupo.txt', text)
    startUndoAfresh()
    let started = performance.now()
    const rows = rowsOf(text)
    const found = performance.now() - started
    started = performance.now()
    const plan = planSpeakers(rows, projectCases())
    applySpeakers(guid, plan.choices)
    const assigned = performance.now() - started
    console.log(`2000 turns: found in ${found.toFixed(0)} ms, assigned in ${assigned.toFixed(0)} ms`)
    expect(useDocumentStore.getState().sources[0].selections).toHaveLength(2000)
    expect(projectCases()).toHaveLength(8)
    // Loose: a busy machine is not slow code.
    expect(assigned).toBeLessThan(3000)
  })
})
