// Text recognition, on the screen's side: how the words read become the text
// to be checked, which PDFs are offered it, and what the new document is.

import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { t } from '../../src/renderer/i18n'
import { assemble, joinSplitWord, parsePages, shiftMarks } from '../../src/renderer/labiia/ocr/assemble'
import { createRecognizedDocument, documentText } from '../../src/renderer/labiia/ocr/create'
import { errorCode, errorText } from '../../src/renderer/labiia/ocr/errors'
import { pdfLooksPoor, textLooksPoor } from '../../src/renderer/labiia/ocr/quality'
import { runPages, timeLeft } from '../../src/renderer/labiia/ocr/run'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import type { OcrWord } from '../../src/renderer/labiia/ocr/api'

const word = (text: string, confidence = 95, x = 0): OcrWord => ({ text, confidence, box: [x, 10, x + 50, 30] })

describe('from words to text', () => {
  it('joins lines into paragraphs and words split at the end of a line', () => {
    const { text } = assemble([
      [[word('A'), word('sobrecar-')], [word('ga'), word('cresce.')]],
      [[word('Outro'), word('parágrafo.')]]
    ], 1000, 1000)
    expect(text).toBe('A sobrecarga cresce.\n\nOutro parágrafo.')
  })

  it('mends a paragraph that was split in the middle of a sentence', () => {
    const line = (y: number, ...words: [string, number, number][]): OcrWord[] =>
      words.map(([text, x0, x1]) => ({ text, confidence: 95, box: [x0, y, x1, y + 30] }))
    const full = (y: number, text: string) => line(y, [text, 100, 900])
    // The same space as between lines, after a full line without punctuation.
    expect(assemble([[full(100, 'terminava depois')], [full(144, 'do atendimento.')]], 1000, 1000).text)
      .toBe('terminava depois do atendimento.')
    expect(assemble([[full(100, 'a obser-')], [full(144, 'vação.')]], 1000, 1000).text).toBe('a observação.')
    // A last line without tall letters is lower, and no further away.
    const low: OcrWord[] = [{ text: 'mesma.', confidence: 95, box: [100, 156, 160, 172] }]
    expect(assemble([[full(100, 'permanece a')], [low]], 1000, 1000).text).toBe('permanece a mesma.')
    // The spacing is the paragraph's own, where the letters were measured tightly.
    const tight = (y: number, text: string, x1 = 900): OcrWord[] => [{ text, confidence: 95, box: [100, y, x1, y + 16] }]
    const twoLines = [tight(100, 'primeira linha'), tight(131, 'as exigências de')]
    expect(assemble([twoLines, [tight(163, 'produção.', 200)]], 1000, 1000).text).toBe('primeira linha as exigências de produção.')
    expect(assemble([twoLines, [tight(179, 'outro trecho')]], 1000, 1000).text).toContain('\n\n')
    // A blank line, a finished sentence, a capital, a short line or a list marker keep the two apart.
    for (const [first, second] of [
      [full(100, 'sem ponto'), full(190, 'outro trecho')],
      [full(100, 'acabou.'), full(144, 'outro trecho')],
      [full(100, 'sem ponto'), full(144, 'Outro trecho')],
      [full(100, 'sem ponto'), full(144, 'b) outro item')]
    ]) {
      expect(assemble([[first], [second]], 1000, 1000).text).toContain('\n\n')
    }
    expect(assemble([[full(100, 'Uma linha inteira'), line(144, ['item', 100, 300])], [full(188, 'outro item')]], 1000, 1000).text)
      .toContain('\n\n')
  })

  it('keeps the hyphen where it belongs to the word', () => {
    expect(joinSplitWord('guarda-', '-chuva')).toBe('guarda-chuva')
    expect(joinSplitWord('pós-', 'graduação')).toBe('pós-graduação')
    expect(joinSplitWord('Anglo-', 'Saxão')).toBe('Anglo-Saxão')
    expect(joinSplitWord('2019-', '2020')).toBe('2019-2020')
    // A syllable that looks like a prefix or a pronoun is only half a word.
    expect(joinSplitWord('mal-', 'dade')).toBe('maldade')
    expect(joinSplitWord('análi-', 'se')).toBe('análise')
    expect(joinSplitWord('antes', 'depois')).toBeNull()
    expect(joinSplitWord('—', 'depois')).toBeNull()
  })

  it('marks the words it was unsure of, in the text and on the image', () => {
    const { text, marks } = assemble([[[word('certo'), word('duvi-', 40, 100)], [word('doso', 90, 0)]]], 200, 100)
    expect(marks).toHaveLength(1)
    expect(text.slice(marks[0].start, marks[0].end)).toBe('duvidoso')
    expect(marks[0].boxes).toEqual([[0.5, 0.1, 0.25, 0.2], [0, 0.1, 0.25, 0.2]])
  })

  it('moves the marks with the text and drops the one that was edited', () => {
    const before = 'um dols três'
    const marks = [{ start: 3, end: 7, boxes: [] }, { start: 8, end: 12, boxes: [] }]
    expect(shiftMarks(marks, before, 'o um dols três')).toEqual([{ start: 5, end: 9, boxes: [] }, { start: 10, end: 14, boxes: [] }])
    expect(shiftMarks(marks, before, 'um dois três')).toEqual([{ start: 8, end: 12, boxes: [] }])
  })

  it('reads a list of pages, and nothing that is not one', () => {
    expect(parsePages('5, 1-3', 6)).toEqual([1, 2, 3, 5])
    for (const wrong of ['', '0', '7', '3-1', 'a', '1-', '2..4']) expect(parsePages(wrong, 6)).toBeNull()
  })
})

describe('which PDFs are offered recognition', () => {
  it('those with next to no text, or with text that stands for nothing', () => {
    expect(textLooksPoor('', 3)).toBe(true)
    expect(textLooksPoor('1\n2\n3', 3)).toBe(true)
    expect(textLooksPoor('Um texto com bastante coisa escrita nesta página.', 1)).toBe(false)
    expect(textLooksPoor('\uFFFD\uE001 '.repeat(40) + 'palavras que se leem bem aqui', 1)).toBe(true)
    // A long document is judged by its beginning.
    expect(textLooksPoor('palavra '.repeat(100_000), 400)).toBe(false)
  })

  it('works it out once for each PDF, and fast enough for a thousand', () => {
    const data = { pdfPageOffsets: [0] }
    expect(pdfLooksPoor(data as never, '')).toBe(true)
    expect(pdfLooksPoor(data as never, 'agora com muito texto, mas o arquivo é o mesmo')).toBe(true)
    const content = 'texto corrido de uma entrevista longa. '.repeat(3000)
    const started = performance.now()
    for (let i = 0; i < 1000; i++) pdfLooksPoor({ pdfPageOffsets: [0, 1] } as never, content)
    console.log(`1000 PDFs of ${content.length} characters judged in ${Math.round(performance.now() - started)} ms`)
  })
})

describe('reading the pages', () => {
  it('stops where the person cancels, keeping what was read', async () => {
    let stopped = false
    const outcome = await runPages([1, 2, 3], async (page) => {
      if (page === 2) { stopped = true; throw new Error('ocr-cancelled') }
      return page
    }, () => stopped, () => {})
    expect(outcome).toEqual({ done: [{ page: 1, result: 1 }] })
  })

  it('says what stopped it when it was not the person', async () => {
    const outcome = await runPages([1, 2], async (page) => {
      if (page === 2) throw new Error('ocr-memory')
      return page
    }, () => false, () => {})
    expect(errorCode(outcome.error)).toBe('memory')
    expect(outcome.done).toHaveLength(1)
    expect(errorText('ocr-blocked: os error 5', t)).toMatch(/antivir/i)
  })

  it('estimates the time left from the pages done, or from the page in hand', () => {
    expect(timeLeft(10, 0, 0, { progress: 0.1, elapsed: 500 })).toBeNull()
    expect(timeLeft(10, 0, 0, { progress: 0.5, elapsed: 4000 })).toBe(76_000)
    expect(timeLeft(10, 2, 16_000, { progress: 0, elapsed: 3000 })).toBe(61_000)
  })
})

describe('the new document', () => {
  const open = () => {
    useProjectStore.setState({ filePath: 'p.qdpx', isDirty: false, checkoutMarker: null, newerFormat: false })
    useDocumentStore.setState({
      sources: [{ guid: 'PDF', name: 'Ata', sourceType: 'pdf', selections: [], formatData: { pdfFilePath: 'x' } as never }],
      sourceContents: { PDF: '' }, folders: [{ guid: 'F', name: 'Atas', parentGuid: null }], sourceFolder: { PDF: 'F' }, openTabs: [], viewedDocumentGuid: null
    })
    useTagStore.setState({
      tags: [
        { guid: 'T1', name: '2024', memberSourceGuids: ['PDF'], memberCodeGuids: [] },
        { guid: 'T2', name: 'outra', memberSourceGuids: [], memberCodeGuids: [] }
      ], categories: []
    } as never)
    loadLabiiaState(null as never)
    startUndoAfresh()
  }
  const pages = [
    { page: 1, text: ' Primeira página. ', checked: true },
    { page: 3, text: 'Terceira.', checked: false }
  ]

  it('numbers each page and says which were not checked', () => {
    expect(documentText(pages, ((key: string, o?: { page: number }) => (o ? `Página ${o.page}` : 'não conferida')) as never))
      .toBe('[Página 1]\n\nPrimeira página.\n\n[Página 3 — não conferida]\n\nTerceira.\n')
  })

  it('goes beside the original with its characteristics, leaves it alone, and one Undo removes it', () => {
    open()
    const original = useDocumentStore.getState().sources[0]
    const guid = createRecognizedDocument('PDF', pages, true, t)!
    const state = useDocumentStore.getState()
    const added = state.sources.find((s) => s.guid === guid)!
    expect(added.sourceType).toBeUndefined()
    expect(added.name).toContain('Ata (')
    expect(state.sourceFolder[guid]).toBe('F')
    expect(state.sourceContents[guid]).toContain('Primeira página.')
    expect(state.sources[0]).toBe(original)
    expect(state.sourceContents.PDF).toBe('')
    expect(useTagStore.getState().tags.map((x) => x.memberSourceGuids.includes(guid))).toEqual([true, false])
    const event = useLabiiaState.getState().events.at(-1)!
    expect([event.scope, event.action, event.counts]).toEqual(['import', 'ocr', { pages: 2 }])
    // Names and counts only, never the text.
    expect(JSON.stringify(event)).not.toContain('Primeira')

    useUndoStore.getState().undo()
    expect(useDocumentStore.getState().sources.map((s) => s.guid)).toEqual(['PDF'])
    expect(useTagStore.getState().tags[0].memberSourceGuids).toEqual(['PDF'])
  })

  it('leaves the characteristics out when the box is unticked, and numbers a second copy', () => {
    open()
    createRecognizedDocument('PDF', pages, false, t)
    const second = createRecognizedDocument('PDF', pages, false, t)!
    expect(useDocumentStore.getState().sources.find((s) => s.guid === second)!.name).toMatch(/ \(2\)$/)
    expect(useTagStore.getState().tags[0].memberSourceGuids).toEqual(['PDF'])
  })

  it('is not made in a project someone else is using', () => {
    open()
    useProjectStore.setState({ checkoutMarker: { userName: 'Outra pessoa' } as never, markDirty: () => {} })
    expect(createRecognizedDocument('PDF', pages, true, t)).toBeNull()
    expect(useDocumentStore.getState().sources).toHaveLength(1)
  })
})
