import { describe, expect, it } from 'vitest'
import type { AnalysisInitData } from '../../../src/renderer/models/types'
import { alreadyCoded, estimateAc, paragraphUnits, type Paragraph } from '../../../src/renderer/labiia/ai/ac-units'

// A content analysis classifies paragraphs of the original text and proposes
// each one back at its own place, in code points like every coding.

function data(over: Partial<AnalysisInitData> = {}): AnalysisInitData {
  return {
    toolType: 'word-frequency',
    theme: 'light',
    sources: [],
    folders: [],
    codes: [],
    tags: [],
    categories: [],
    sourceContents: {},
    sourceSelections: {},
    tagMembers: {},
    ...over
  } as AnalysisInitData
}

function sel(guid: string, start: number, end: number, codeGuid: string, surveyCell?: { respondentId: string; questionId: string }) {
  return { guid, startPosition: start, endPosition: end, codings: [{ guid: `c-${guid}`, codeGuid }], ...(surveyCell ? { surveyCell } : {}) }
}

/** The text at code points [start, end). */
const cp = (text: string, start: number, end: number): string => [...text].slice(start, end).join('')

describe('AC paragraphs', () => {
  it('paragraphs keep code point offsets with emoji and accents', () => {
    const raw = '😀 Olá, ação!\r\n  Segundo 👩‍👩‍👧 parágrafo  \rTerceiro é\n'
    const d = data({ sources: [{ guid: 'a', name: 'A.txt', sourceType: 'text' }], sourceContents: { a: raw } })
    const { units, wholeSources } = paragraphUnits(d, 'documents', ['a'], [], true)
    expect(wholeSources).toEqual([])
    expect(units.map((u) => u.text)).toEqual(['😀 Olá, ação!', 'Segundo 👩‍👩‍👧 parágrafo', 'Terceiro é'])
    expect(units.map((u) => u.unitId)).toEqual(['U1', 'U2', 'U3'])
    for (const u of units) expect(cp(raw, u.start, u.end)).toBe(u.text)
    // Code points, not UTF-16 units: the emoji counts once.
    expect(units[0]).toMatchObject({ start: 0, end: 12 })
    expect(units[1].start).toBe(16)
    expect(raw.indexOf('Segundo')).toBe(17)
  })

  it('offsets are on the original text even when the source has formatting', () => {
    const raw = '# Título\n\n**Negrito** e _itálico_ 🎉\n'
    const d = data({ sources: [{ guid: 'm', name: 'M.md' }], sourceContents: { m: raw } })
    const { units } = paragraphUnits(d, 'documents', ['m'], [], true)
    expect(units.map((u) => u.text)).toEqual(['# Título', '**Negrito** e _itálico_ 🎉'])
    for (const u of units) expect(cp(raw, u.start, u.end)).toBe(u.text)
  })

  it('speaker-only lines and empty paragraphs are skipped', () => {
    const raw = 'Entrevistador:\nComo foi?\n   \n\nMaria José:  \nFoi bom: gostei.\nP: sim\n'
    const d = data({ sources: [{ guid: 'a', name: 'A.txt', sourceType: 'text' }], sourceContents: { a: raw } })
    const { units } = paragraphUnits(d, 'documents', ['a'], [], true)
    expect(units.map((u) => u.text)).toEqual(['Como foi?', 'Foi bom: gostei.', 'P: sim'])
  })

  it('in a labelled conversation, lines of labels and times alone are skipped, however written', () => {
    const talk = '**P1:**\nComo foi?\n[00:00:05] Ana 2:\nBem 😀.\n**P1:**\nE depois?\n00:00:09\nAna 2 (00:00:10):\nNada.\nAna 2: fim\n'
    const d = data({ sources: [{ guid: 'a', name: 'A.txt', sourceType: 'text' }], sourceContents: { a: talk } })
    const { units } = paragraphUnits(d, 'documents', ['a'], [], true)
    expect(units.map((u) => u.text)).toEqual(['Como foi?', 'Bem 😀.', 'E depois?', 'Nada.', 'Ana 2: fim'])
    for (const u of units) expect(cp(talk, u.start, u.end)).toBe(u.text)
    // Coded passages of a conversation are read the same way.
    const coded = data({ ...d, codes: [{ guid: 'k', name: 'K', isCodable: true }], sourceSelections: { a: [sel('1', 0, [...talk].length, 'k')] } })
    expect(paragraphUnits(coded, 'codes', ['a'], ['k'], true).units.map((u) => u.text)).toEqual(units.map((u) => u.text))
    // A text that is no conversation keeps every line it kept before.
    const list = data({ sources: d.sources, sourceContents: { a: '**P1:**\n00:00:09\ntexto' } })
    expect(paragraphUnits(list, 'documents', ['a'], [], true).units).toHaveLength(3)
  })

  it('survey answers are one unit each', () => {
    const d = data({
      sources: [{ guid: 's', name: 'pesquisa.csv', sourceType: 'survey' }],
      sourceContents: { s: 'id,q1\nr1,cru' },
      surveyCodableCells: {
        s: [
          { respondentId: 'r1', questionId: 'q1', text: ' Primeira linha\nsegunda 😀 ' },
          { respondentId: 'r2', questionId: 'q1', text: '   ' },
          { respondentId: 'r3', questionId: 'q1', text: 'Outra' }
        ]
      }
    })
    const { units } = paragraphUnits(d, 'documents', ['s'], [], true)
    expect(units).toEqual([
      { unitId: 'U1', sourceGuid: 's', start: 1, end: 25, text: 'Primeira linha\nsegunda 😀', surveyCell: { respondentId: 'r1', questionId: 'q1' } },
      { unitId: 'U2', sourceGuid: 's', start: 0, end: 5, text: 'Outra', surveyCell: { respondentId: 'r3', questionId: 'q1' } }
    ])
  })

  it('pdf uses blank-line blocks and a pdf without blank lines is one unit covering the whole document', () => {
    const blocks = 'Linha um do\nprimeiro bloco\n\n  \nSegundo 😀 bloco\nainda\n'
    const solid = '\nLinha um\nLinha dois 😀\nLinha três\n'
    const d = data({
      sources: [
        { guid: 'p1', name: 'a.pdf', sourceType: 'pdf' },
        { guid: 'p2', name: 'b.pdf', sourceType: 'pdf' }
      ],
      sourceContents: { p1: blocks, p2: solid }
    })
    const { units, wholeSources } = paragraphUnits(d, 'documents', ['p1', 'p2'], [], true)
    expect(units.map((u) => u.text)).toEqual(['Linha um do\nprimeiro bloco', 'Segundo 😀 bloco\nainda', solid])
    for (const u of units) expect(cp(d.sourceContents[u.sourceGuid], u.start, u.end)).toBe(u.text)
    expect(units[2]).toMatchObject({ sourceGuid: 'p2', start: 0, end: [...solid].length, whole: true })
    expect(units[0].whole).toBeUndefined()
    expect(wholeSources).toEqual(['p2'])
  })

  it('a pdf with a blank line between its lines gives whole paragraphs, not cut sentences', () => {
    const lines = [
      '3.2 Expectativas de quem trabalhou durante as enchentes de maio',
      'Os depoimentos mostram que a responsabilidade muitas vezes recai',
      'sobre os empregadores 😀 e que faltou apoio do governo, com',
      '87% das pessoas dizendo que não receberam nenhuma orientação da',
      'Secretaria.',
      'Arranjos familiares',
      'As famílias chefiadas por mulheres foram maioria nos abrigos do',
      'estado, segundo o relatório:',
      '• acesso ao trabalho e à autonomia habitacional das acolhidas do',
      '• cuidado com crianças e idosos.'
    ]
    const raw = lines.join('\n\n')
    const d = data({ sources: [{ guid: 'p', name: 'a.pdf', sourceType: 'pdf' }], sourceContents: { p: raw } })
    const { units, wholeSources } = paragraphUnits(d, 'documents', ['p'], [], true)
    expect(units.map((u) => u.text)).toEqual([
      lines[0], lines.slice(1, 5).join('\n\n'), lines[5], lines.slice(6, 8).join('\n\n'), lines[8], lines[9]
    ])
    for (const u of units) expect(cp(raw, u.start, u.end)).toBe(u.text)
    expect(wholeSources).toEqual([])
  })

  it('a pdf without a full stop anywhere does not become one endless unit', () => {
    const line = 'município de origem das pessoas acolhidas nos abrigos provisórios'
    const raw = Array.from({ length: 200 }, () => line).join('\n\n')
    const d = data({ sources: [{ guid: 'p', name: 'a.pdf', sourceType: 'pdf' }], sourceContents: { p: raw } })
    const { units } = paragraphUnits(d, 'documents', ['p'], [], true)
    expect(units.length).toBeGreaterThan(1)
    expect(Math.max(...units.map((u) => u.end - u.start))).toBeLessThanOrEqual(3000)
  })

  it('codes mode yields paragraphs inside coded passages only', () => {
    const raw = 'Fora um\nDentro 😀 um\nDentro dois\nFora dois\nSub três\n'
    const at = (s: string): number => [...raw.slice(0, raw.indexOf(s))].length
    const len = (s: string): number => [...s].length
    const d = data({
      sources: [
        { guid: 'a', name: 'A.txt', sourceType: 'text' },
        { guid: 's', name: 'q.csv', sourceType: 'survey' },
        { guid: 'b', name: 'B.txt', sourceType: 'text' }
      ],
      sourceContents: { a: raw, b: 'Não escolhido' },
      codes: [
        { guid: 'k', name: 'K', isCodable: true },
        { guid: 'sub', name: 'Sub', isCodable: true, parentGuid: 'k' },
        { guid: 'outro', name: 'Outro', isCodable: true }
      ],
      surveyCodableCells: { s: [{ respondentId: 'r1', questionId: 'q1', text: 'Resposta 😀 longa\ncom linhas' }] },
      sourceSelections: {
        a: [
          // Two overlapping passages give each paragraph once.
          sel('x1', at('Dentro 😀'), at('Dentro dois') + 3, 'k'),
          sel('x2', at('Dentro dois'), at('Dentro dois') + len('Dentro dois'), 'k'),
          sel('x3', at('Sub três'), at('Sub três') + len('Sub três'), 'sub'),
          sel('x4', 0, len('Fora um'), 'outro')
        ],
        s: [sel('y1', 11, 27, 'k', { respondentId: 'r1', questionId: 'q1' })],
        b: [sel('z1', 0, 4, 'k')]
      }
    })
    const { units } = paragraphUnits(d, 'codes', ['a', 's'], ['k'], true)
    expect(units.map((u) => u.text)).toEqual(['Dentro 😀 um', 'Dentro dois', 'Sub três', 'longa\ncom linhas'])
    for (const u of units.slice(0, 3)) expect(cp(raw, u.start, u.end)).toBe(u.text)
    expect(units[3]).toMatchObject({ sourceGuid: 's', start: 11, end: 27, surveyCell: { respondentId: 'r1', questionId: 'q1' } })
    // Without subcodes the subcode's passage stays out.
    expect(paragraphUnits(d, 'codes', ['a'], ['k'], false).units.map((u) => u.text)).toEqual(['Dentro 😀 um', 'Dentro dois'])
  })

  it('already coded paragraph is detected on partial overlap', () => {
    const p: Paragraph = { unitId: 'U1', sourceGuid: 'a', start: 10, end: 20, text: 'x' }
    const d = (sels: ReturnType<typeof sel>[]) => data({ sourceSelections: { a: sels } })
    expect(alreadyCoded(d([sel('1', 18, 30, 'k')]), p, 'k')).toBe(true)
    expect(alreadyCoded(d([sel('1', 0, 11, 'k')]), p, 'k')).toBe(true)
    // Touching is not overlapping; another code does not count.
    expect(alreadyCoded(d([sel('1', 20, 30, 'k'), sel('2', 0, 10, 'k')]), p, 'k')).toBe(false)
    expect(alreadyCoded(d([sel('1', 12, 14, 'outro')]), p, 'k')).toBe(false)
    // A survey answer is matched only by codings of the same cell.
    const cell = { respondentId: 'r1', questionId: 'q1' }
    const q: Paragraph = { ...p, surveyCell: cell }
    expect(alreadyCoded(d([sel('1', 12, 14, 'k')]), q, 'k')).toBe(false)
    expect(alreadyCoded(d([sel('1', 12, 14, 'k', { respondentId: 'r2', questionId: 'q1' })]), q, 'k')).toBe(false)
    expect(alreadyCoded(d([sel('1', 12, 14, 'k', cell)]), q, 'k')).toBe(true)
  })

  it('estimate is ceil(units/20) times 3', () => {
    const units = Array.from({ length: 41 }, (_, i): Paragraph => ({ unitId: `U${i + 1}`, sourceGuid: 'a', start: 0, end: 1, text: 'duas palavras' }))
    expect(estimateAc(units)).toEqual({ words: 82, calls: 9, proposals: 41 })
    expect(estimateAc(units.slice(0, 20)).calls).toBe(3)
    expect(estimateAc([]).calls).toBe(0)
  })

  it('a whole-document unit counts as its own call', () => {
    const units = Array.from({ length: 20 }, (_, i): Paragraph => ({ unitId: `U${i + 1}`, sourceGuid: 'a', start: 0, end: 1, text: 'x' }))
    const whole: Paragraph = { unitId: 'U21', sourceGuid: 'p', start: 0, end: 1, text: 'y', whole: true }
    expect(estimateAc([...units, whole])).toEqual({ words: 21, calls: 6, proposals: 21 })
    expect(estimateAc([whole]).calls).toBe(3)
  })
})
