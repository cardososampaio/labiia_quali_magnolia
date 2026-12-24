import { describe, expect, it } from 'vitest'
import type { AnalysisInitData } from '../../../src/renderer/models/types'
import { layerParagraphs, speakerNames, type TextLayer } from '../../../src/renderer/labiia/ai/document-paragraphs'
import { paragraphUnits } from '../../../src/renderer/labiia/ai/ac-units'

// Word documents are kept as a PDF the program typesets: the text has a
// break per line of the page, and where the lines sit says which of them
// are one paragraph.

type Item = TextLayer['pages'][number]['items'][number]
const LETTER = 5.5
/** A line at `y`, as wide as its text unless `w` says so. */
const line = (s: string, y: number, over: Partial<Item> = {}): Item => ({ s, x: 28.8, y, w: s.length * LETTER, h: 12, e: 1, ...over })
const full = (s: string, y: number, over: Partial<Item> = {}): Item => line(s, y, { w: 550, ...over })
/** The last line of a page has no break of its own: pages are joined by one. */
const layer = (...pages: Item[][]): TextLayer => ({
  version: 1,
  pages: pages.map((items) => ({ items: items.map((it, i) => (i === items.length - 1 ? { ...it, e: undefined } : it)) }))
})
const textOf = (l: TextLayer): string => l.pages.map((p) => p.items.map((i) => i.s + (i.e ? '\n' : '')).join('')).join('\n')
const paragraphs = (l: TextLayer): string[] => {
  const text = textOf(l)
  return layerParagraphs(l, text)!.map(([s, e]) => [...text].slice(s, e).join(''))
}

describe('paragraphs of a Word document', () => {
  it('lines one line apart are one paragraph, and a wider gap starts another', () => {
    const l = layer([full('Eu comecei a trabalhar cedo ', 700), line('na escola do bairro.', 682), line('E depois?', 658), line('Depois mudei.', 634)])
    expect(paragraphs(l)).toEqual(['Eu comecei a trabalhar cedo \nna escola do bairro.', 'E depois?', 'Depois mudei.'])
  })

  it('a title is not joined to the text below it', () => {
    expect(paragraphs(layer([line('Entrevista', 700, { h: 24 }), line('Primeira fala.', 676)]))).toEqual(['Entrevista', 'Primeira fala.'])
  })

  it('a line broken by the writer, with room for the next word, ends the paragraph', () => {
    expect(paragraphs(layer([line('Ana', 700), line('Bom dia a todos.', 682)]))).toEqual(['Ana', 'Bom dia a todos.'])
  })

  it('a paragraph goes on to the next page only when its last line is full', () => {
    expect(paragraphs(layer([full('Uma fala que não coube ', 40)], [line('na página.', 750)]))).toEqual(['Uma fala que não coube \nna página.'])
    expect(paragraphs(layer([full('Deu uma repercussão, a ', 40, { w: 515 })], [line('página ainda está no ar.', 750)]))).toHaveLength(1)
    expect(paragraphs(layer([line('Fim da fala.', 40)], [line('Outra fala.', 750)]))).toEqual(['Fim da fala.', 'Outra fala.'])
  })

  it('table cells stay apart and a cell of several lines is one paragraph', () => {
    const l = layer([line('Nome completo', 700, { x: 34.8 }), line('da pessoa', 682, { x: 34.8 }), line('Idade', 700, { x: 200 }), line('Ana', 665.6, { x: 34.8 })])
    expect(paragraphs(l)).toEqual(['Nome completo\nda pessoa', 'Idade', 'Ana'])
  })

  it('positions count code points', () => {
    const l = layer([line('😀 Oi', 700), line('Tudo 👩 bem', 676)])
    expect(layerParagraphs(l, textOf(l))).toEqual([[0, 4], [5, 15]])
  })

  it('a layer that is not of this text gives nothing', () => {
    expect(layerParagraphs(layer([line('Um texto', 700)]), 'Outro texto')).toBeNull()
  })
})

describe('names alone above each speech', () => {
  const talk = (a: string, b: string, n: number): string[] => Array.from({ length: n }, (_, i) => [a, `Pergunta ${i}?`, b, 'Sim']).flat()

  it('numbered and real names are found, with or without the time', () => {
    for (const [a, b] of [['Palestrante 1', 'Palestrante 2'], ['Ana Souza', 'João da Silva'], ['Palestrante 1 - Ana', 'Palestrante 2 – João']]) {
      expect([...speakerNames(talk(a, b, 4))].sort((x, y) => x - y)).toEqual([0, 2, 4, 6, 8, 10, 12, 14])
    }
    const timed = talk('X', 'Y', 3).map((s, i) => (s === 'X' ? `00:0${i % 10}:12 Speaker 1` : s === 'Y' ? `Speaker 2 [0${i % 10}:40]` : s))
    expect(speakerNames(timed).size).toBe(6)
    expect(speakerNames([...talk('Palestrante 1', 'Palestrante 2', 3), 'Palestrante 3', 'Oi.']).has(12)).toBe(true)
  })

  it('an answer that repeats is kept, and a text that is no conversation loses nothing', () => {
    expect(speakerNames(['Sim', 'Outra coisa.', 'Sim', 'Mais uma.', 'Sim', 'Fim.']).size).toBe(0)
    expect(speakerNames(['Ana', 'Fala.', 'Rui', 'Fala.']).size).toBe(0)
  })
})

describe('content analysis of a Word document', () => {
  const page = layer([
    ...[0, 1, 2].flatMap((i) => [
      line('Ana Souza', 740 - i * 114),
      full(`Fala longa ${i} que ocupa `, 716 - i * 114),
      line('duas linhas.', 698 - i * 114),
      line('Rui', 674 - i * 114),
      line(`Resposta ${i}.`, 650 - i * 114)
    ])
  ])
  const text = textOf(page)
  const data = {
    toolType: 'word-frequency', theme: 'light', folders: [], codes: [{ guid: 'k', name: 'K', isCodable: true }], tags: [], categories: [], tagMembers: {},
    sources: [{ guid: 'w', name: 'Entrevista.docx', sourceType: 'pdf' }],
    sourceContents: { w: text },
    sourceSelections: {},
    paragraphs: { w: layerParagraphs(page, text)! }
  } as unknown as AnalysisInitData

  it('each speech is a unit at its own place, without the names', () => {
    const { units, wholeSources } = paragraphUnits(data, 'documents', ['w'], [], true)
    expect(wholeSources).toEqual([])
    expect(units.map((u) => u.text.replace('\n', ''))).toEqual([0, 1, 2].flatMap((i) => [`Fala longa ${i} que ocupa duas linhas.`, `Resposta ${i}.`]))
    for (const u of units) expect([...text].slice(u.start, u.end).join('')).toBe(u.text)
  })

  it('by codes, only the coded part of each paragraph', () => {
    const start = text.indexOf('longa 0')
    const end = text.indexOf('Resposta 0.') + 'Resposta'.length
    const coded = { ...data, sourceSelections: { w: [{ guid: 's', startPosition: start, endPosition: end, codings: [{ guid: 'c', codeGuid: 'k' }] }] } } as unknown as AnalysisInitData
    expect(paragraphUnits(coded, 'codes', ['w'], ['k'], true).units.map((u) => u.text)).toEqual(['longa 0 que ocupa \nduas linhas.', 'Resposta'])
  })
})
