import { describe, it, expect } from 'vitest'
import type { Code, PlainTextSelection } from '../../src/renderer/models/types'
import { MASK, Masker } from '../../src/renderer/labiia/redaction/mask'

// What is marked as sensitive must not leave the program, whatever the place it leaves by.

const code = (guid: string, children: Code[] = []): Code => ({ guid, name: guid, isCodable: true, children }) as Code
const codes = [code('SIGILO', [code('SUB')]), code('LIVRE')]
let n = 0
const sel = (start: number, end: number, codeGuid: string, more: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid: `S${++n}`, startPosition: start, endPosition: end, codings: [{ guid: `C${n}`, codeGuid }], ...more })
const masker = (selections: PlainTextSelection[], terms: { text: string; replacement: string }[] = [], marked = ['SIGILO']): Masker =>
  new Masker({ codes, sources: [{ guid: 'D', selections }], redaction: { sensitiveCodeGuids: marked, terms } })
const D = { sourceGuid: 'D' }
const TEXT = '😀 Ana mora na Lapa.\nPerto da mãe.'

describe('sensitive passages', () => {
  it('become a mark that does not tell their size, also those of a subcode', () => {
    expect(masker([sel(2, 5, 'SIGILO'), sel(14, 18, 'SUB'), sel(6, 10, 'LIVRE')]).text(D, TEXT, 0, 'people')).toBe(`😀 ${MASK} mora na ${MASK}.\nPerto da mãe.`)
  })
  it('keep every position and line for an AI', () => {
    const out = masker([sel(14, 24, 'SIGILO')]).text(D, TEXT, 0, 'ai')
    expect(out).toBe('😀 Ana mora na █████\n████o da mãe.')
    expect([...out]).toHaveLength([...TEXT].length)
  })
  it('hide the part a cut of the text holds, and only it', () => {
    const m = masker([sel(2, 10, 'SIGILO')])
    expect(m.text(D, 'mora na', 6, 'people')).toBe(`${MASK} na`)
    expect(m.text(D, 'na Lapa', 11, 'people')).toBe('na Lapa')
    expect(m.hides(D, 9, 12)).toBe(true)
    expect(m.hides(D, 10, 12)).toBe(false)
  })
  it('in an answer hide only that answer', () => {
    const cell = { respondentId: 'r1', questionId: 'q1' }
    const m = masker([sel(0, 3, 'SIGILO', { surveyCell: cell })])
    expect(m.text({ ...D, cell }, 'Ana foi', 0, 'people')).toBe(`${MASK} foi`)
    expect(m.text({ ...D, cell: { ...cell, respondentId: 'r2' } }, 'Ana foi', 0, 'people')).toBe('Ana foi')
    expect(m.text(D, 'Ana foi', 0, 'people')).toBe('Ana foi')
  })
  it('that overlap become one mark', () => {
    expect(masker([sel(2, 10, 'SIGILO'), sel(6, 18, 'SUB')]).text(D, TEXT, 0, 'people')).toBe(`😀 ${MASK}.\nPerto da mãe.`)
  })
})

describe('a word broken at the end of a line', () => {
  const terms = [{ text: 'Benedita Quintanilha', replacement: '[P1]' }, { text: 'Ana-Maria', replacement: '[P2]' }]
  it('is still found, whether the line added the hyphen or the word has it', () => {
    const m = masker([], terms, [])
    expect(m.free('Vi Benedita Quinta-\nnilha ontem.', 'people')).toBe('Vi [P1] ontem.')
    expect(m.free('Vi Benedita Quinta\u00ad\nnilha e Ana-\nMaria.', 'people')).toBe('Vi [P1] e [P2].')
    expect(m.free('Uma pré-\nestreia.', 'people')).toBe('Uma pré-\nestreia.')
  })
})

describe('a text written in Markdown, shown as written', () => {
  it('has the names found through its marks', () => {
    const m = masker([], [{ text: 'Benedita Quintanilha', replacement: '[P1]' }], [])
    expect(m.free('Vi **Benedita** _Quintanilha_ ontem.', 'people')).toBe('Vi **[P1]_ ontem.')
    expect(m.free('> Vi Benedita\n> Quintanilha.', 'people')).toBe('> Vi [P1].')
  })
})

describe('terms', () => {
  const terms = [{ text: 'Ana', replacement: '[Pessoa 1]' }, { text: 'São João', replacement: '' }]
  it('are found whatever the case and the accents, as whole words', () => {
    const m = masker([], terms, [])
    expect(m.free('ANA e Aná, não Anabela', 'people')).toBe('[Pessoa 1] e [Pessoa 1], não Anabela')
    expect(m.free('em Sao\n joao', 'people')).toBe(`em ${MASK}`)
    expect(m.free('Ana,\nSão João', 'ai')).toBe('███,\n████████')
  })
  it('that share a word are both hidden', () => {
    const m = masker([], [{ text: 'Ana Silva', replacement: 'X' }, { text: 'Silva Costa', replacement: 'Y' }], [])
    expect(m.free('Ana Silva Costa saiu', 'people')).toBe(`${MASK} saiu`)
  })
  it('inside a sensitive passage say nothing of it', () => {
    expect(masker([sel(0, 18, 'SIGILO')], terms).text(D, TEXT, 0, 'people')).toBe(`${MASK}.\nPerto da mãe.`)
  })
  it('that start before a sensitive passage are hidden with it', () => {
    expect(masker([sel(4, 10, 'SIGILO')], terms).text(D, TEXT, 0, 'people')).toBe(`😀 ${MASK} na Lapa.\nPerto da mãe.`)
  })
  it('made of signs are taken as written', () => {
    expect(masker([], [{ text: 'a+b (x)', replacement: 'Z' }], []).free('diz a+b (x)!', 'people')).toBe('diz Z!')
  })
})

it('a project that hides nothing gets its texts back untouched', () => {
  const m = masker([sel(0, 5, 'LIVRE')], [], [])
  expect(m.active).toBe(false)
  expect(m.text(D, TEXT, 0, 'ai')).toBe(TEXT)
})
