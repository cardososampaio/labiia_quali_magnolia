import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { Lexicon } from '../../src/helper/lexical/corpus/lexicon'
import { prepareCorpus, wordFrequencies } from '../../src/helper/lexical/corpus/prepare'
import { loadElhPolar, sentiment, spanishPolarity } from '../../src/helper/lexical/analyses/sentiment'
import { labelsFor } from '../../src/helper/lexical/labels'
import { dateLabel, sentimentTimeline } from '../../src/helper/lexical/plot/timeline'

// Spanish texts are read as Spanish, never as Portuguese: the same rules
// labiia_lex guards for its Spanish corpora, plus the ways of writing of
// Latin American interviews (voseo, "ustedes").

const RES = join(__dirname, '..', '..', 'resources', 'lexical')
const es = new Lexicon('es', RES)
const pt = new Lexicon('pt', RES)

const corpus = (text: string) => prepareCorpus([{ id: '1', name: 'A', text }], es, { language: 'es', uceSize: 40 })
const shown = (text: string, useLemmas = false): Map<string, number> =>
  new Map(wordFrequencies(corpus(text), { useLemmas, activeOnly: true, isDisplayTerm: (w) => es.isDisplayTerm(w) }))

const NEWS = 'el gobierno anuncio hoy una nueva politica economica para la region los ministros explicaron que la politica busca mejorar la economia local y reducir el desempleo en las principales ciudades del pais'

describe('Spanish words', () => {
  it('leave function words out and keep content words, accents or not', () => {
    const words = shown(NEWS)
    for (const w of ['el', 'la', 'los', 'las', 'una', 'que', 'para', 'y', 'en', 'del']) expect(words.has(w), w).toBe(false)
    for (const w of ['gobierno', 'politica', 'economia', 'desempleo', 'ministros']) expect(words.has(w), w).toBe(true)
  })

  it('treat "sus" as a function word, although it is a health system in Portuguese', () => {
    expect(es.isDisplayTerm('sus')).toBe(false)
    expect(pt.isDisplayTerm('sus')).toBe(true)
  })

  it('keep words that only look like Portuguese transcription artefacts', () => {
    for (const w of ['naciones', 'gobierno', 'economia']) expect(es.isDisplayTerm(w), w).toBe(true)
  })

  it('leave out conversational fillers', () => {
    expect(es.isDisplayTerm('pues')).toBe(false)
  })

  it('join plurals and accents under one dictionary form', () => {
    const words = shown('La ciudad creció. Las ciudades crecieron. Los maestros y la maestra hablan de las ciudades.', true)
    expect(words.get('ciudad')).toBe(3)
  })

  it('know Latin American verb forms and words', () => {
    for (const w of ['tenés', 'querés', 'ustedes', 'computadora']) expect(es.lookup(w), w).not.toBeNull()
  })
})

describe('Spanish sentiment', () => {
  const lexicon = loadElhPolar(RES)
  const run = (text: string) => {
    const c = corpus(text)
    return sentiment(c, lexicon, 25, spanishPolarity(c, lexicon))
  }

  it('reads the words ElhPolar lists as positive and negative', () => {
    expect(lexicon.size).toBeGreaterThan(4500)
    const r = run('Tenemos miedo de la violencia y de la pobreza. La maestra es feliz y la escuela es excelente.')
    const polarity = Object.fromEntries(r.words.map((w) => [w.word, w.polarity]))
    expect(polarity).toMatchObject({ miedo: 'Negativa', violencia: 'Negativa', pobreza: 'Negativa', feliz: 'Positivo', excelente: 'Positivo' })
    expect(r.counts.Neutro).toBe(0)
    expect(r.matched).toBe(r.counts.Positivo + r.counts.Negativa)
  })

  it('finds an inflected word by its dictionary form', () => {
    expect(lexicon.has('miedos')).toBe(false)
    expect(run('Los miedos crecieron.').words.map((w) => w.word)).toContain('miedos')
  })

  it('does not count function words, even those the lexicon marks', () => {
    expect(lexicon.get('pero')).toBe('Negativa')
    expect(run('Pero fuimos al mercado, pero volvimos.').words.map((w) => w.word)).not.toContain('pero')
  })

  it('has no line for neutral words over time', () => {
    const units = [{ Positivo: 1, Negativa: 1, Neutro: 0 }, { Positivo: 0, Negativa: 2, Neutro: 0 }]
    const tl = sentimentTimeline(units, ['2024-01-05', '2024-02-05'], 'es', ['Positivo', 'Negativa'])!
    expect(tl.figure.series.map((s) => s.label)).toEqual(['Positivo', 'Negativo'])
    expect(tl.figure.dates.map((d) => d.label)).toEqual(['05/01/2024', '05/02/2024'])
  })
})

describe('texts of figures and tables', () => {
  // Every text, with functions called, so a phrase left in another language shows up.
  const texts = (value: unknown): string[] =>
    typeof value === 'string' ? [value]
      : typeof value === 'function' ? [String((value as (...a: number[]) => string)(1, 2))]
        : Object.values(value as object).flatMap(texts)

  it('have no Portuguese in Spanish or English', () => {
    const portuguese = /[ãõç]|(?<!\p{L})(não|em|com|ao|dos|das|por data|palavra|classe|os|as)(?!\p{L})/iu
    for (const s of texts(labelsFor('es'))) expect(s).not.toMatch(portuguese)
    for (const s of texts(labelsFor('en'))) expect(s).not.toMatch(/[áéíóúãõç]|\b(de|do|da|para|classe|temas)\b/i)
  })

  it('keep the same table columns in every language', () => {
    for (const language of ['es', 'en'] as const) {
      const a = labelsFor(language); const b = labelsFor('pt')
      expect(a.associations.columns).toHaveLength(b.associations.columns.length)
      expect(a.sentiment.timelineColumns).toHaveLength(b.sentiment.timelineColumns.length)
    }
  })

  it('write dates year first in English, where day and month could be confused', () => {
    expect(dateLabel('2024-03-05', 'en')).toBe('2024-03-05')
    expect(dateLabel('2024-03', 'es')).toBe('03/2024')
  })
})
