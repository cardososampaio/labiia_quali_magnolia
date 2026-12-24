import { describe, it, expect } from 'vitest'
import type { PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { DEFAULT_OPTIONS, findRepeats, type RepeatOptions } from '../../src/renderer/labiia/repeat-coding/find'

// Repeating a code's coding proposes, without coding anything, the places
// where the words of its passages appear again as whole words, outside what
// already has the code.

const sel = (guid: string, start: number, end: number, codeGuid = 'A', more: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid, startPosition: start, endPosition: end, codings: [{ guid: `${guid}c`, codeGuid }], ...more })
const doc = (guid: string, selections: PlainTextSelection[] = [], sourceType = 'text'): TextSource =>
  ({ guid, name: guid, sourceType, selections }) as TextSource
/** A passage over the first occurrence of `words` in `text` (no characters outside the BMP). */
const over = (guid: string, text: string, words: string, codeGuid = 'A') => sel(guid, text.indexOf(words), text.indexOf(words) + words.length, codeGuid)

const search = (sources: TextSource[], contents: Record<string, string>, options: Partial<RepeatOptions> = {}) =>
  findRepeats('A', sources, contents, { ...DEFAULT_OPTIONS, ...options })
const found = async (sources: TextSource[], contents: Record<string, string>, options: Partial<RepeatOptions> = {}) =>
  (await search(sources, contents, options))!.repeats.map((r) => `${r.space.source.guid}:${r.space.text.slice(r.from, r.to)}`)

describe('looking for the words of a code again', () => {
  const origin = 'Falta médico.'

  it('finds whole words only, whatever the case, and leaves accents apart unless asked', async () => {
    const contents = { O: origin, D: 'FALTA MÉDICO aqui; falta medico ali; falta médicos; infalta médico.' }
    const sources = [doc('O', [over('s', origin, origin)]), doc('D')]
    expect(await found(sources, contents)).toEqual(['D:FALTA MÉDICO'])
    expect(await found(sources, contents, { ignoreAccents: true })).toEqual(['D:FALTA MÉDICO', 'D:falta medico'])
    expect(await found(sources, contents, { caseSensitive: true })).toEqual([])
  })

  it('reads any run of spaces or line breaks as one, and keeps positions in code points', async () => {
    const contents = { O: origin, D: '😀 falta \n  médico 😀' }
    const hits = (await search([doc('O', [over('s', origin, origin)]), doc('D')], contents))!.repeats
    expect(hits.map((r) => [r.start, r.end])).toEqual([[2, 17]])
  })

  it('leaves out places that already have the code, even in part, and not those of other codes', async () => {
    const text = 'fila de espera. A fila de espera cresce. Outra fila de espera.'
    const second = text.indexOf('fila', 3)
    const third = text.indexOf('fila', second + 3)
    const sources = [doc('D', [
      over('s', text, 'fila de espera'),
      sel('part', second + 8, second + 20),
      sel('other', third, third + 14, 'B')
    ])]
    const hits = (await search(sources, { D: text }))!.repeats
    expect(hits.map((r) => r.start)).toEqual([third])
  })

  it('does not look for passages too short, and says how many were left out', async () => {
    const text = 'não e sim não saúde pública saúde'
    const sources = [doc('D', [over('a', text, 'não'), over('b', text, 'saúde')])]
    const usual = (await search(sources, { D: text }))!
    expect(usual.tooShort).toBe(1)
    expect(usual.origins.map((o) => o.text)).toEqual(['saúde'])
    expect((await search(sources, { D: text }, { minChars: 1 }))!.repeats).toHaveLength(2)
    expect((await search(sources, { D: text }, { minWords: 2 }))!.origins).toEqual([])
  })

  it('prefers the longest words where several match, without overlaps, and counts the passages behind each', async () => {
    const contents = { O: 'saúde pública; Saúde; saúde', D: 'A saúde pública e a saúde.' }
    const sources = [doc('O', [sel('a', 0, 13), sel('b', 15, 20), sel('c', 22, 27)]), doc('D')]
    const result = (await search(sources, contents))!
    expect(result.origins).toEqual([{ text: 'saúde pública', passages: 1 }, { text: 'Saúde', passages: 2 }])
    expect(result.repeats.map((r) => [r.space.text.slice(r.from, r.to), r.origin])).toEqual([['saúde pública', 0], ['saúde', 1]])
  })

  it('reads PDF text and open answers of surveys, never closed ones or pictures', async () => {
    const survey = {
      guid: 'S', name: 'S', sourceType: 'survey', selections: [],
      formatData: { survey: {
        questions: [{ id: 'q1', text: 'Por quê?', type: 'open-ended' }, { id: 'q2', text: 'Sexo', type: 'single-choice' }],
        respondents: [{ id: 'r1', answers: { q1: 'Por falta médico.', q2: 'falta médico' } }]
      } }
    } as unknown as TextSource
    const contents = { O: origin, P: 'Há falta\nmédico.', I: 'falta médico' }
    const sources = [doc('O', [over('s', origin, origin)]), doc('P', [], 'pdf'), doc('I', [], 'image'), survey]
    const hits = (await search(sources, contents))!.repeats
    expect(hits.map((r) => [r.space.source.guid, r.space.surveyCell?.questionId, r.start])).toEqual([['P', undefined, 3], ['S', 'q1', 4]])
  })

  it('can be given up', async () => {
    let asked = 0
    const contents = { O: origin }
    const result = await findRepeats('A', [doc('O', [over('s', origin, origin)])], contents, DEFAULT_OPTIONS, { cancelled: () => ++asked > 0 })
    expect(result).toBeNull()
  })
})

it('measures a search of 5 thousand passages in 1,000 documents', async () => {
  const words = 'saúde escola fila médico bairro ônibus trabalho família renda espera consulta exame posto rua casa tempo dia mês ano gente'.split(' ')
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const sentence = () => Array.from({ length: 6 + random(10) }, () => words[random(words.length)] + (random(3) ? random(400) : '')).join(' ') + '. '
  const sources: TextSource[] = []
  const contents: Record<string, string> = {}
  for (let d = 0; d < 1000; d++) {
    const text = Array.from({ length: 60 }, sentence).join('')
    contents[`D${d}`] = text
    // Five passages of a few words each, taken from the text.
    const spots = [...text.matchAll(/ /g)].map((m) => m.index! + 1)
    sources.push(doc(`D${d}`, Array.from({ length: 5 }, (_, i) => {
      const from = 40 + i * 90 + random(20)
      return sel(`D${d}p${i}`, spots[from], spots[from + 2 + random(3)] - 1)
    })))
  }
  const size = Object.values(contents).reduce((n, t) => n + t.length, 0)
  let longest = 0
  let last = performance.now()
  const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now }, 1)
  const started = performance.now()
  const result = (await search(sources, contents))!
  const took = performance.now() - started
  clearInterval(beat)
  console.log(`repeat: ${(size / 1e6).toFixed(1)} M chars, 1000 documents, 5000 passages, ${result.origins.length} distinct, ${result.repeats.length} found: ${took.toFixed(0)} ms; longest pause ${longest.toFixed(0)} ms`)
  expect(result.origins.length).toBeGreaterThan(4000)
}, 120_000)
