// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Code, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { speakerLines, speakerTurns, useShowSpeakers } from '../../src/renderer/labiia/cases/speaker-brackets'
import { separateSystem } from '../../src/renderer/labiia/system-codes/separate'
import { SpeakerCard, SpeakerToggle, WholeDocumentLine, useSpeakerCard } from '../../src/renderer/labiia/cases/speaker-brackets-view'
import { changeSpeech } from '../../src/renderer/labiia/cases/edit'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { CodedTextView, type CodingRightClickContext } from '../../src/renderer/components/DocumentViewer/CodedTextView'
import { CodeTrack } from '../../src/renderer/components/DocumentViewer/CodeTrack'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string, children: Code[] = []): Code =>
  ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const sel = (guid: string, start: number, end: number, ...codeGuids: string[]): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) }) as PlainTextSelection

// ── A long focus group ────────────────────────────────────────────────

const PEOPLE = ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Moderadora']
const CODES = [
  code('A', 'Escola'), code('B', 'Saúde'), code('C', 'Fila'),
  code(SYSTEM_ROOT_GUID.cases, 'Casos', PEOPLE.map((n) => code(n.toUpperCase(), n)))
]

function focusGroup(turns: number, coded: number): { text: string; selections: PlainTextSelection[] } {
  const lines: string[] = []
  const selections: PlainTextSelection[] = []
  let at = 0
  for (let i = 0; i < turns; i++) {
    const who = PEOPLE[i % PEOPLE.length]
    const line = `${who}: fala número ${i} sobre a escola e a fila do posto.`
    selections.push(sel(`t${i}`, at + who.length + 2, at + line.length, who.toUpperCase()))
    if (i % Math.floor(turns / coded) === 0) selections.push(sel(`k${i}`, at + who.length + 2, at + who.length + 12, ['A', 'B', 'C'][i % 3]))
    lines.push(line)
    at += line.length + 1
  }
  return { text: lines.join('\n'), selections }
}

// ── A page that can be measured ───────────────────────────────────────
// jsdom lays nothing out: each span is given a place by where its text
// starts, so the margin is computed as it would be, without its layout.

let frames = new Map<number, FrameRequestCallback>()
let lastFrame = 0
let observers: { callback: IntersectionObserverCallback; seen: Element[] }[] = []
const saved = {
  raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame,
  rects: Element.prototype.getClientRects
}

beforeAll(() => {
  globalThis.requestAnimationFrame = (f) => { frames.set(++lastFrame, f); return lastFrame }
  globalThis.cancelAnimationFrame = (id) => { frames.delete(id) }
  globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver
  globalThis.IntersectionObserver = class {
    private readonly entry: (typeof observers)[number]
    constructor(callback: IntersectionObserverCallback) { observers.push((this.entry = { callback, seen: [] })) }
    observe(el: Element) { this.entry.seen.push(el) }
    disconnect() { observers = observers.filter((o) => o !== this.entry) }
  } as unknown as typeof IntersectionObserver
  Element.prototype.getClientRects = function () {
    const top = Number((this as HTMLElement).dataset?.cpoffset ?? 0) / 3
    return [{ top, bottom: top + 22, left: 40, right: 500, width: 460, height: 22 }] as unknown as DOMRectList
  }
})

afterAll(() => {
  globalThis.requestAnimationFrame = saved.raf
  globalThis.cancelAnimationFrame = saved.caf
  Element.prototype.getClientRects = saved.rects
})

function frame(): void {
  const due = [...frames.values()]
  frames = new Map()
  act(() => { for (const f of due) f(0) })
}

function view(text: string, selections: PlainTextSelection[]) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const props = { text, selections, codes: CODES, onTextSelected: () => {}, onCodingRightClick: () => {} }
  const render = (extra: Record<string, unknown> = {}) => {
    act(() => root.render(createElement(CodedTextView, { ...props, ...extra })))
    frame()
    frame()
  }
  return { host, render, close: () => { act(() => root.unmount()); host.remove() } }
}

function timed(f: () => void): number {
  const start = performance.now()
  f()
  return performance.now() - start
}

/** Scrolling to the end: every block the page holds a place for is reached. */
function scrollThrough(host: HTMLElement): void {
  while (host.querySelector('[data-text-placeholder]')) {
    act(() => {
      for (const o of [...observers]) {
        o.callback(o.seen.map((target) => ({ isIntersecting: true, target }) as IntersectionObserverEntry), {} as IntersectionObserver)
      }
    })
    frame()
    frame()
  }
}

describe('a focus group of 2,000 turns with 500 codings', () => {
  it('opens and scrolls without the margin growing with the turns', () => {
    const { text, selections } = focusGroup(2000, 500)
    const v = view(text, selections)
    const mount = timed(() => v.render())
    const scroll = timed(() => scrollThrough(v.host))
    const redraw = timed(() => v.render({ externalHighlightRange: { startCp: 5, endCp: 20 } }))
    const labels = v.host.querySelectorAll('[data-margin-label]').length
    console.info(`2,000 turns: open ${mount.toFixed(0)} ms, scroll to the end ${scroll.toFixed(0)} ms, redraw with all built ${redraw.toFixed(0)} ms, ${labels} code labels`)
    expect(labels).toBe(500)
    v.close()
  }, 120_000)
})

// ── One interview ─────────────────────────────────────────────────────
// The first speech runs over two paragraphs; the second is also what the
// researcher coded.

const interview = 'Ana: A escola fica longe.\nE o posto também.\nModeradora: E a fila?\n'
const SPEECHES = () => [
  sel('one', 5, 43, 'ANA'),
  sel('two', 56, 66, 'MODERADORA', 'C'),
  sel('code', 7, 13, 'A')
]
const source = (selections = SPEECHES()): TextSource =>
  ({ guid: 'DOC', name: 'e.txt', sourceType: 'text', selections }) as TextSource
const inStore = () => useDocumentStore.getState().sources[0].selections
const codingsOf = (guid: string) => inStore().find((x) => x.guid === guid)?.codings.map((c) => c.codeGuid)

beforeEach(() => {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useDocumentStore.setState({ sources: [source()], sourceContents: { DOC: interview }, folders: [], sourceFolder: {} })
  useCodeStore.getState().setCodes(CODES)
  useTagStore.setState({
    categories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }],
    tags: [{ guid: 'F', name: 'F', categoryGuid: 'SEXO', value: 'F', memberSourceGuids: [], memberCodeGuids: ['ANA'] }]
  })
  loadLabiiaState({ cases: { MODERADORA: { role: 'moderator' } } })
  useShowSpeakers.getState().set(true)
  useSpeakerCard.getState().close()
})

function mount(element: () => ReturnType<typeof createElement>) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const render = () => { act(() => root.render(element())); frame(); frame() }
  render()
  return { host, render, close: () => { act(() => root.unmount()); host.remove() } }
}

const names = (el: ParentNode) => [...el.querySelectorAll('[data-speaker-chip]')].map((x) => x.textContent)
const click = (el: Element | null | undefined) => act(() => { (el as HTMLElement).click() })
const button = (text: string) => [...document.querySelectorAll('.labiia-speaker-card button')].find((b) => b.textContent === text)

describe('speeches among the lines', () => {
  it('lists each speech once, by where it starts, and never the researcher\'s codes', () => {
    const turns = speakerTurns([...SPEECHES(), sel('part', 6, 12, 'ANA'), sel('root', 0, 4, SYSTEM_ROOT_GUID.cases)], CODES)
    expect(turns.map((t) => [t.name, t.start, t.end])).toEqual([['Ana', 5, 43], ['Moderadora', 56, 66]])
  })

  it('names a speech over several lines once, and knows which lines are its own', () => {
    const lines = speakerLines(speakerTurns(SPEECHES(), CODES), [0, 26, 44, 67])
    expect([...lines.starts].map(([line, turns]) => [line, turns.map((t) => t.name)])).toEqual([[0, ['Ana']], [2, ['Moderadora']]])
    expect(lines.along.map((t) => t?.name)).toEqual(['Ana', 'Ana', 'Moderadora', undefined])
  })
})

describe('reading a document with speakers', () => {
  const reader = (onRightClick: (c: CodingRightClickContext) => void = () => {}) =>
    mount(() => createElement(CodedTextView, {
      text: interview, selections: inStore(), codes: CODES, onTextSelected: () => {},
      onCodingRightClick: (_e: unknown, c: CodingRightClickContext) => onRightClick(c)
    }))

  it('names each speaker beside the text, and draws no code for them', () => {
    const v = reader()
    expect(names(v.host)).toEqual(['Ana', 'Moderadora'])
    expect([...v.host.querySelectorAll('[data-margin-label]')].map((x) => x.textContent).sort()).toEqual(['Escola', 'Fila'])
    // The names are not text of the document.
    for (const cell of v.host.querySelectorAll('[data-speaker-cell]')) expect(cell.getAttribute('data-coding-overlay')).toBe('1')
    v.close()
  })

  it('offers to remove only the researcher\'s codes from a passage that is also a speech', () => {
    let asked: CodingRightClickContext | undefined
    const v = reader((c) => { asked = c })
    const span = v.host.querySelector('[data-cpoffset="56"]')!
    act(() => { span.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    expect(asked!.existingCodings.map((c) => c.codeGuid)).toEqual(['C'])
    v.close()
  })

  it('shows nothing of them when turned off, and remembers that', () => {
    const v = reader()
    act(() => useShowSpeakers.getState().set(false))
    expect(names(v.host)).toEqual([])
    expect(v.host.querySelector('[data-speaker-cell]')).toBeNull()
    expect(localStorage.getItem('labiia.showSpeakers')).toBe('0')
    v.close()
  })

  it('has the button only where someone is identified', () => {
    const v = mount(() => createElement(SpeakerToggle, { source: useDocumentStore.getState().sources[0] }))
    const toggle = v.host.querySelector('[data-speaker-toggle]')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    click(toggle)
    expect(useShowSpeakers.getState().show).toBe(false)
    useDocumentStore.setState({ sources: [source([sel('code', 7, 13, 'A')])] })
    v.render()
    expect(v.host.querySelector('[data-speaker-toggle]')).toBeNull()
    v.close()
  })
})

describe('the card of a speaker', () => {
  const page = () => mount(() => createElement('div', null,
    createElement(CodedTextView, { text: interview, selections: inStore(), codes: CODES, onTextSelected: () => {}, onCodingRightClick: () => {} }),
    createElement(WholeDocumentLine, { sourceGuid: 'DOC' }),
    createElement(SpeakerCard)))

  it('says who the case is, and takes the speech off in one Undo', () => {
    startUndoAfresh()
    const v = page()
    click(v.host.querySelector('[data-speaker-chip="one"]'))
    const card = document.querySelector('.labiia-speaker-card')!
    expect(card.getAttribute('aria-label')).toBe('Ana')
    expect(card.textContent).toContain('Sexo')
    expect(card.textContent).toContain('F')
    click(button('Remove from this speech'))
    // A passage that was only the speech goes; the researcher's stays.
    expect(inStore().map((x) => x.guid)).toEqual(['two', 'code'])
    expect(document.querySelector('.labiia-speaker-card')).toBeNull()
    act(() => useUndoStore.getState().undo())
    expect(codingsOf('one')).toEqual(['ANA'])
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
    v.close()
  })

  it('says who moderates', () => {
    const v = page()
    click(v.host.querySelector('[data-speaker-chip="two"]'))
    expect(document.querySelector('.labiia-speaker-card dd')!.textContent).toBe('Moderator')
    v.close()
  })

  it('gives a speech to another case, leaving what was coded there', () => {
    changeSpeech('DOC', 'two', 'BIA')
    expect(codingsOf('two')).toEqual(['C', 'BIA'])
    changeSpeech('DOC', 'two', null)
    expect(codingsOf('two')).toEqual(['C'])
    expect(useLabiiaState.getState().events.map((e) => e.action)).toEqual(['speech', 'speech-off'])
    // A code of the researcher's is not a case to give a speech to.
    expect(changeSpeech('DOC', 'one', 'A')).toBe(false)
    expect(codingsOf('one')).toEqual(['ANA'])
  })

  it('says whose a whole document is, and can take that off', () => {
    loadLabiiaState({ cases: { ANA: { wholeSourceGuids: ['DOC'] } } })
    const v = page()
    expect(v.host.querySelector('.labiia-whole-document')!.textContent).toBe('Whole document:Ana')
    click(v.host.querySelector('.labiia-whole-document button'))
    click(button('Remove from the document'))
    expect(useLabiiaState.getState().data.cases.ANA.wholeSourceGuids).toEqual([])
    expect(v.host.querySelector('.labiia-whole-document')).toBeNull()
    v.close()
  })
})

describe('a video\'s time line', () => {
  const timed = (): PlainTextSelection[] => [
    { ...sel('both', 5, 25, 'ANA', 'A'), timeRange: { startTime: 0, endTime: 4 } },
    { ...sel('speech', 56, 66, 'MODERADORA'), timeRange: { startTime: 8, endTime: 9 } }
  ]
  beforeEach(() => useDocumentStore.setState({ sources: [source(timed())] }))

  it('moving a code leaves the speech at the same place where it was', () => {
    useDocumentStore.getState().updateSelectionTimeRange('DOC', 'both', { startTime: 2, endTime: 6 })
    expect(codingsOf('both')).toEqual(['A'])
    const speech = inStore().find((x) => x.codings.some((c) => c.codeGuid === 'ANA'))!
    expect([speech.guid === 'both', speech.startPosition, speech.endPosition, speech.timeRange]).toEqual([false, 5, 25, { startTime: 0, endTime: 4 }])
    // Already apart: nothing more to separate.
    expect(separateSystem(inStore(), 'both', CODES)).toBe(inStore())
  })

  it('draws no bracket for a speech, and removing the coded passage keeps it', () => {
    const v = mount(() => createElement(CodeTrack, {
      sourceGuid: 'DOC', selections: inStore(), duration: 10, currentTime: 0, getCurrentTime: () => 0,
      pxPerSecond: 40, onSeek: () => {}, onZoomChange: () => {}
    }))
    const brackets = v.host.querySelectorAll('div[data-bracket="1"]')
    expect(brackets).toHaveLength(1)
    act(() => { brackets[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    const items = [...v.host.querySelectorAll('.context-menu-item')]
    expect(items.map((x) => x.textContent)).toEqual(['Escola', 'Remove Selection', 'New record…'])
    click(items[1])
    expect(codingsOf('both')).toEqual(['ANA'])
    v.close()
  })
})
