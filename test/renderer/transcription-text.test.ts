// From the words a speech model read to the transcript and its captions.
import { describe, expect, it } from 'vitest'
import { captionAt, pieces, toCaptions, toSrt, toVtt } from '../../src/renderer/labiia/transcription/captions'
import { speakersOfWords, toLines, toTranscript } from '../../src/renderer/labiia/transcription/lines'
import type { SpokenBlock, SpokenWord } from '../../src/renderer/labiia/transcription/protocol'
import { speakersFromSegments } from '../../src/renderer/labiia/cases/detect'

/** Words of half a second each; "|2" is a silence of two seconds. */
function said(text: string, start = 0): SpokenWord[] {
  const out: SpokenWord[] = []
  let at = start
  for (const piece of text.split(' ')) {
    if (piece.startsWith('|')) { at += Number(piece.slice(1)); continue }
    out.push({ text: piece, start: at, end: at + 0.4 })
    at += 0.5
  }
  return out
}
const block = (words: SpokenWord[]): SpokenBlock => ({ start: words[0].start, end: words[words.length - 1].end, words })

describe('the transcript', () => {
  it('has one sentence on each line, with the time it starts at', () => {
    const lines = toLines([block(said('Eu nasci em Recife. Depois fui para Olinda. |3 Voltei tarde.'))], [])
    expect(lines.map((l) => l.text)).toEqual(['Eu nasci em Recife.', 'Depois fui para Olinda.', 'Voltei tarde.'])
    const { content, lineTimes, speakers } = toTranscript(lines, [])
    expect(content.split('\n')).toHaveLength(3)
    expect(lineTimes).toEqual({ 0: 0, 1: 2, 2: 7 })
    expect(speakers).toEqual([])
  })

  it('goes on from a very short answer instead of leaving it alone on a line', () => {
    expect(toLines([block(said('É. Foi assim mesmo que aconteceu.'))], [])).toHaveLength(1)
  })

  it('cuts speech without punctuation in its pauses, and never lets a line run on', () => {
    const words = said('a gente morava longe |0.6 ' + Array(60).fill('palavra').join(' '))
    const lines = toLines([block(words)], [])
    expect(lines[0].text).toBe('a gente morava longe')
    expect(Math.max(...lines.map((l) => l.end - l.start))).toBeLessThanOrEqual(12)
    expect(lines.map((l) => l.text).join(' ')).toBe(words.map((w) => w.text).join(' '))
  })

  it('writes who speaks only where the speaker changes', () => {
    const words = said('Onde você nasceu? Em Recife mesmo. Foi lá na Boa Vista. E depois?')
    const turns = [{ speaker: 0, start: 0, end: 1.5 }, { speaker: 1, start: 1.5, end: 5 }, { speaker: 0, start: 5, end: 7 }]
    const { content, speakers } = toTranscript(toLines([block(words)], turns), ['Ana', 'João'])
    expect(content).toBe('Ana: Onde você nasceu?\nJoão: Em Recife mesmo.\nFoi lá na Boa Vista.\nAna: E depois?')
    expect(speakers.map((s) => [s.id, s.segmentCount])).toEqual([['Ana', 2], ['João', 2]])
    // The window of cases finds each speech, without the name written before it.
    const found = speakersFromSegments(content, speakers).speakers
    const cps = [...content]
    expect(found.map((s) => s.turns.map((x) => cps.slice(x.start, x.end).join('')))).toEqual([
      ['Onde você nasceu?', 'E depois?'],
      ['Em Recife mesmo.\nFoi lá na Boa Vista.']
    ])
  })

  it('joins two voices given the same name', () => {
    const words = said('Onde você nasceu? Em Recife mesmo.')
    const turns = [{ speaker: 0, start: 0, end: 1.5 }, { speaker: 1, start: 1.5, end: 5 }]
    const { content, speakers } = toTranscript(toLines([block(words)], turns), ['Ana', 'Ana'])
    expect(content).toBe('Ana: Onde você nasceu?\nEm Recife mesmo.')
    expect(speakers).toHaveLength(1)
  })

  it('moves a change of voice to the end of the sentence beside it', () => {
    const words = said('Onde você nasceu? Em Recife mesmo.')
    // Heard one word too late, and one too early.
    for (const change of [2, 1.1]) {
      const turns = [{ speaker: 0, start: 0, end: change }, { speaker: 1, start: change, end: 5 }]
      expect(speakersOfWords(words, turns)).toEqual([0, 0, 0, 1, 1, 1])
    }
  })

  it('reads nothing from silence', () => {
    expect(toLines([], [])).toEqual([])
    expect(toLines([{ start: 0, end: 3, words: [] }], [])).toEqual([])
    expect(toTranscript([], []).content).toBe('')
  })
})

describe('captions', () => {
  it('are shown while their line is said, and not through the silence after it', () => {
    const captions = toCaptions('Bom dia.\nTudo bem?\nTudo.', { 0: 1, 1: 2, 2: 60 }, 70)
    expect(captions.map((c) => [c.start, Math.round(c.end * 10) / 10])).toEqual([[1, 2], [2, 3.2], [60, 61.2]])
    expect(captionAt(captions, 0.5)).toBeNull()
    expect(captionAt(captions, 2)?.text).toBe('Tudo bem?')
    expect(captionAt(captions, 30)).toBeNull()
  })

  it('cut a long line in pieces that fit, losing no word', () => {
    const line = 'Quando a gente chegou aqui não tinha nada, era só mato, e a minha mãe dizia que um dia isso tudo ia virar uma cidade grande, com escola e com posto de saúde.'
    const parts = pieces(line)
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(84)
    expect(parts.join(' ')).toBe(line)
    const captions = toCaptions(line, { 0: 10 }, 25)
    expect(captions).toHaveLength(parts.length)
    expect(captions[1].start).toBeCloseTo(captions[0].end)
    expect(pieces('a'.repeat(100)).join('')).toBe('a'.repeat(100))
  })

  it('leave out lines without time, empty ones and those past the end', () => {
    expect(toCaptions('um\n\ntrês\nquatro', { 0: 0, 1: 1, 3: 99 }, 10).map((c) => c.text)).toEqual(['um'])
    expect(toCaptions('um', undefined)).toEqual([])
  })

  it('are written as SRT and WebVTT', () => {
    const captions = [{ start: 3661.5, end: 3663.25, text: 'A < B & C', line: 0 }]
    expect(toSrt(captions)).toBe('1\n01:01:01,500 --> 01:01:03,250\nA < B & C\n')
    expect(toVtt(captions)).toBe('WEBVTT\n\n01:01:01.500 --> 01:01:03.250\nA &lt; B &amp; C\n')
  })
})
