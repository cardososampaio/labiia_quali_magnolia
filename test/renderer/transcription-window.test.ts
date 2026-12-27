// @vitest-environment jsdom
// The "Transcribe…" window from end to end, with the program's commands and
// the decoding of the sound stood in for.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const calls: [string, unknown][] = []
let answer: (command: string, args?: unknown) => unknown

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn((command: string, args?: unknown) => {
    calls.push([command, args])
    try { return Promise.resolve(answer(command, args)) } catch (e) { return Promise.reject(e) }
  })
}))
let progress: (event: { payload: unknown }) => void
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({
    listen: (event: string, callback: typeof progress) => {
      if (event === 'labiia-transcription-progress') progress = callback
      return Promise.resolve(() => {})
    }
  })
}))
vi.mock('../../src/renderer/labiia/transcription/audio', () => ({
  sendSpeech: async (_: unknown, send: (s: Int16Array, first: boolean) => Promise<void>) => {
    await send(new Int16Array(4), true)
    return 600
  }
}))

import '../../src/renderer/i18n'
import { TranscriptionHost } from '../../src/renderer/labiia/transcription/entry-points'
import { SPEECH_MODELS, estimate, modelsFor, recommended, rememberPace } from '../../src/renderer/labiia/transcription/models'
import { openTranscription, useTranscription } from '../../src/renderer/labiia/transcription/store'
import { useSpeakers } from '../../src/renderer/labiia/cases/speakers-store'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useQuoteStore } from '../../src/renderer/stores/quote-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GB = 1e9
const status = (installed: string[] = [], computer = { memory: 16 * GB, cores: 12, free: 60 * GB }) => ({
  models: SPEECH_MODELS.map((m) => ({ id: m.id, size: 100e6, download: installed.includes(m.id) ? 0 : 130e6, installed: installed.includes(m.id) })),
  computer
})
const word = (text: string, start: number) => ({ text, start, end: start + 0.4 })
const result = {
  blocks: [{ start: 0, end: 4, words: [word('Where', 0), word('were', 0.5), word('you', 1), word('born?', 1.5), word('In', 2.5), word('Recife,', 3), word('ma’am.', 3.5)] }],
  turns: [{ speaker: 0, start: 0, end: 2 }, { speaker: 1, start: 2.4, end: 4 }],
  duration: 600, speech: 4, seconds: 90
}
const commands = () => calls.map(([c]) => c)
let installed: string[]
let root: Root
let host: HTMLDivElement

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
}
const button = (name: RegExp): HTMLButtonElement => [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''))!
const click = async (el: Element): Promise<void> => {
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
const open = async (guid?: string): Promise<void> => {
  await act(async () => { openTranscription(guid) })
  await settle()
}

beforeEach(async () => {
  localStorage.clear()
  calls.length = 0
  installed = []
  answer = (command, args) => {
    if (command === 'labiia_speech_status') return status(installed)
    if (command === 'labiia_speech_download') { installed.push((args as { model: string }).model); return null }
    return command === 'labiia_speech_run' ? result : null
  }
  ;(window as unknown as { api: unknown }).api = {
    askConfirm: () => Promise.resolve(true), openMedia: () => Promise.resolve({ size: 1, read: () => Promise.resolve(new Uint8Array(1)) }), mediaUrl: (h: string) => `media:${h}`
  }
  useProjectStore.setState({ filePath: null, checkoutMarker: null, newerFormat: false })
  useQuoteStore.setState({ quotes: [] })
  useSpeakers.setState({ queue: [], offer: null, done: null })
  useDocumentStore.setState({
    sources: [
      { guid: 'T', name: 'Notes', sourceType: 'text', selections: [] },
      { guid: 'A', name: 'Interview', sourceType: 'audio', selections: [], formatData: { audioFilePath: 'x', mimeType: 'audio/mpeg', duration: 600 } as never }
    ],
    sourceContents: { T: 'n', A: '' }, folders: [], sourceFolder: {}, openTabs: [], viewedDocumentGuid: null
  })
  act(() => { useTranscription.setState({ target: null, aside: false }) })
  document.body.innerHTML = ''
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => { root.render(createElement(TranscriptionHost)) })
})

describe('the transcription window', () => {
  it('downloads the model once, transcribes in the program’s language and fills the recording', async () => {
    await open()
    expect(host.textContent).toContain('130 MB')
    expect(host.querySelectorAll('input[name="speech-model"]')).toHaveLength(modelsFor('en').length)
    await click(button(/download and transcribe/i))
    expect(commands()).toContain('labiia_speech_download')
    const { job } = calls.find(([c]) => c === 'labiia_speech_run')![1] as { job: Record<string, unknown> }
    expect(job).toMatchObject({ language: 'en', speakers: 2, model: recommended('en', status() as never).id })

    const names = host.querySelectorAll<HTMLInputElement>('.speech-person input')
    expect([...names].map((n) => n.value)).toEqual(['Person 1', 'Person 2'])
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(names[1], 'João: ')
      names[1].dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(button(/use this transcript/i))
    const { sources, sourceContents, viewedDocumentGuid } = useDocumentStore.getState()
    expect(sourceContents.A).toBe('Person 1: Where were you born?\nJoão: In Recife, ma’am.')
    expect((sources[1].formatData as { lineTimes?: unknown }).lineTimes).toEqual({ 0: 0, 1: 2.5 })
    expect(viewedDocumentGuid).toBe('A')
    // The window that makes cases of the speakers comes next, and the history says which model wrote it.
    expect(useSpeakers.getState().queue[0].named?.speakers.map((s) => s.label)).toEqual(['Person 1', 'João'])
    expect(useLabiiaState.getState().events.at(-1)).toMatchObject({ scope: 'import', action: 'transcription', after: expect.stringContaining(job.model as string) })
    expect(useTranscription.getState().target).toBeNull()
  })

  it('leaves a transcript with quotes alone and makes another document', async () => {
    useDocumentStore.setState((s) => ({ sourceContents: { ...s.sourceContents, A: 'Typed by hand.' } }))
    useQuoteStore.setState({ quotes: [{ guid: 'Q', sourceGuid: 'A', startPosition: 0, endPosition: 5 } as never] })
    await open('A')
    expect(host.textContent).toMatch(/won't be changed/)
    await click(button(/download and transcribe/i))
    await click(button(/create text document/i))
    const { sources, sourceContents } = useDocumentStore.getState()
    expect(sourceContents.A).toBe('Typed by hand.')
    expect(sources).toHaveLength(3)
    expect(sources[2].sourceType ?? 'text').toBe('text')
    expect(sourceContents[sources[2].guid]).toContain('In Recife')
  })

  it('goes on in the corner while the program is used, and calls when it is ready', async () => {
    let finish!: (value: unknown) => void
    const before = answer
    answer = (c, a) => (c === 'labiia_speech_run' ? new Promise((r) => { finish = r }) : before(c, a))
    await open('A')
    await click(button(/download and transcribe/i))
    await click(button(/go on working/i))
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    // Asking again brings the same one back instead of starting over.
    await open('A')
    expect(host.querySelector('[role="dialog"] progress')).not.toBeNull()
    await click(button(/go on working/i))
    await act(async () => { finish(result) })
    await settle()
    expect(host.querySelector('.speech-aside')!.textContent).toMatch(/ready/)
    await click(button(/check/i))
    expect(host.querySelectorAll('.speech-lines [role="listitem"]')).toHaveLength(2)
  })

  it('opens again, with the text heard so far, from a click anywhere on the notice', async () => {
    const before = answer
    answer = (c, a) => (c === 'labiia_speech_run' ? new Promise(() => {}) : before(c, a))
    await open('A')
    await click(button(/download and transcribe/i))
    const id = (calls.find(([c]) => c === 'labiia_speech_run')![1] as { job: { jobId: string } }).job.jobId
    await act(async () => { progress({ payload: { jobId: id, stage: 'listening', progress: 0.5, text: 'Where were you born?' } }) })
    for (const place of ['.speech-aside', '.speech-aside strong', '.speech-aside progress', '.speech-aside button']) {
      await click(button(/go on working/i))
      expect(host.querySelector('[role="dialog"]')).toBeNull()
      await click(host.querySelector(place)!)
      expect(host.querySelector('.speech-aside')).toBeNull()
      expect(host.querySelector('[role="dialog"] .speech-heard')!.textContent).toContain('Where were you born?')
    }
    // The same transcription all along: neither started over nor stopped.
    expect(commands().filter((c) => c === 'labiia_speech_run')).toHaveLength(1)
    expect(commands()).not.toContain('labiia_speech_cancel')
  })

  it('stops when cancelled or when the project is closed, and puts nothing in it', async () => {
    for (const stop of ['button', 'project']) {
      let finish!: (value: unknown) => void
      const before = answer
      answer = (c, a) => (c === 'labiia_speech_run' ? new Promise((r) => { finish = r }) : before(c, a))
      await open('A')
      await click(button(/transcribe$/i))
      if (stop === 'button') await click(button(/^cancel$/i))
      else await act(async () => { useDocumentStore.getState().clearAll() })
      await act(async () => { finish(result) })
      await settle()
      expect(commands()).toContain('labiia_speech_cancel')
      expect(host.querySelector('.speech-review')).toBeNull()
      if (stop === 'button') {
        expect(button(/^transcribe$/i).disabled).toBe(false)
        expect(useDocumentStore.getState().sourceContents.A).toBe('')
        await act(async () => { useTranscription.setState({ target: null }) })
      } else expect(host.querySelector('[role="dialog"]')).toBeNull()
      calls.length = 0
      answer = before
    }
  })

  it('takes 10 people as they are typed', async () => {
    await open('A')
    const field = host.querySelector<HTMLInputElement>('input[type="number"]')!
    for (const typed of ['1', '10']) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, typed)
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(field.value).toBe(typed)
    }
    await click(button(/download and transcribe/i))
    expect(calls.find(([c]) => c === 'labiia_speech_run')![1]).toMatchObject({ job: { speakers: 10 } })
  })

  it("leaves a transcript alone when a record's evidence is in it", async () => {
    useDocumentStore.setState((s) => ({ sourceContents: { ...s.sourceContents, A: 'Typed by hand.' } }))
    const { data } = useLabiiaState.getState()
    useLabiiaState.setState({ data: { ...data, records: [{ guid: 'R', typeGuid: 'T', values: {}, evidence: [{ sourceGuid: 'A', selectionGuid: 'gone', start: 0, end: 5 }] } as never] } })
    await open('A')
    expect(host.textContent).toMatch(/won't be changed/)
    useLabiiaState.setState({ data })
  })

  it('stays with the recording chosen in it, not the one it was opened for', async () => {
    useDocumentStore.setState((s) => ({ sources: [...s.sources, { ...s.sources[1], guid: 'B', name: 'B' }], sourceContents: { ...s.sourceContents, B: '' } }))
    await open('A')
    const select = host.querySelector('select')!
    await act(async () => { select.value = 'B'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => { useDocumentStore.setState((s) => ({ sources: s.sources.filter((x) => x.guid !== 'A') })) })
    expect(host.querySelector('select')!.value).toBe('B')
    await act(async () => { useDocumentStore.setState((s) => ({ sources: s.sources.filter((x) => x.guid !== 'B') })) })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('explains a failure and stays open to try again', async () => {
    const before = answer
    answer = (c, a) => { if (c === 'labiia_speech_run') throw 'speech-memory'; return before(c, a) }
    await open('A')
    await click(button(/download and transcribe/i))
    expect(host.querySelector('[role="alert"]')!.textContent).toMatch(/memory/)
    expect(button(/^transcribe$/i)).toBeTruthy()
  })

  it('says what to do in a project without recordings', async () => {
    useDocumentStore.setState((s) => ({ sources: s.sources.slice(0, 1) }))
    await open()
    expect(host.textContent).toMatch(/no recordings/)
    expect(button(/transcribe/i)).toBeUndefined()
  })
})

describe('choosing a model', () => {
  it('offers small, medium and large in every language', () => {
    for (const language of ['pt', 'es', 'en'] as const) {
      expect(modelsFor(language).map((m) => m.languages[language]!.size)).toEqual(['small', 'medium', 'large'])
    }
  })

  it('recommends the most accurate one that fits the memory, the disk and the processor', () => {
    const best = (language: 'pt' | 'es' | 'en') => modelsFor(language).reduce((a, b) => (b.languages[language]!.errors < a.languages[language]!.errors ? b : a)).id
    expect(recommended('pt', status() as never).id).toBe(best('pt'))
    expect(recommended('pt', status([], { memory: 8 * GB, cores: 4, free: 20 * GB }) as never).id).toBe(best('pt'))
    const small = modelsFor('pt')[0].id
    expect(recommended('pt', status([], { memory: 4 * GB, cores: 4, free: 20 * GB }) as never).id).toBe(small)
    expect(recommended('pt', status([], { memory: 16 * GB, cores: 2, free: 20 * GB }) as never).id).toBe(small)
    expect(recommended('pt', status([], { memory: 16 * GB, cores: 8, free: 0.1 * GB }) as never).id).toBe(small)
  })

  it('estimates from how long the last ones took on this computer', () => {
    const model = modelsFor('pt')[0]
    const before = estimate(model, 3600, 'auto', null)
    rememberPace(model, 3600, 'auto', before[1] * 3)
    const after = estimate(model, 3600, 'auto', null)
    expect(after[0]).toBeGreaterThan(before[1])
    expect(after[1] / after[0]).toBeLessThan(before[1] / before[0])
    // A recording of seconds says nothing about the pace.
    rememberPace(model, 10, 'auto', 500)
    expect(estimate(model, 3600, 'auto', null)).toEqual(after)
  })
})
