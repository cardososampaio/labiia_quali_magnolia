import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { SIMILAR_GROUPS, similarTerms } from '../../src/helper/similar-terms'
import type { SimilarTerms } from '../../src/renderer/models/lexical-api'

// The wordnet index shipped with the program, as the search reads it.

const dir = join(__dirname, '../../resources/lexical')
const all = (r: SimilarTerms): string[] => r.senses.flatMap((s) => SIMILAR_GROUPS.flatMap((g) => s[g]))

describe('similarTerms', () => {
  it('suggests synonyms and derived words in the three languages', () => {
    expect(all(similarTerms('pt', ['cansaço'], dir))).toEqual(expect.arrayContaining(['fadiga', 'exaustão', 'esgotamento', 'cansado']))
    expect(all(similarTerms('es', ['cansancio'], dir))).toEqual(expect.arrayContaining(['fatiga', 'agotamiento', 'cansado']))
    expect(all(similarTerms('en', ['tiredness'], dir))).toEqual(expect.arrayContaining(['fatigue', 'exhaustion', 'weary']))
  })

  it('brings the inflections of each term, and of an adjective only its own', () => {
    const r = similarTerms('pt', ['cansaço'], dir)
    expect(r.forms['cansado']).toEqual(expect.arrayContaining(['cansado', 'cansada', 'cansados', 'cansadas']))
    expect(r.forms['cansado']).not.toContain('cansar')
    expect(r.forms['cansaço']).toEqual(expect.arrayContaining(['cansaço', 'cansaços']))
    for (const term of all(r)) expect(r.forms[term]).toContain(term)
  })

  it('finds a word typed without accents or inflected, and never suggests the word itself', () => {
    const bare = similarTerms('pt', ['cansaco'], dir)
    expect(bare.words).toEqual([{ word: 'cansaço', known: true }])
    expect(all(bare)).toContain('fadiga')
    const plural = similarTerms('pt', ['medos'], dir)
    expect(plural.words[0].known).toBe(true)
    expect(all(plural)).toContain('pavor')
    expect(all(plural)).not.toContain('medo')
  })

  it('has no English definition outside English, and antonyms apart', () => {
    expect(similarTerms('pt', ['medo'], dir).senses.every((s) => !s.definition)).toBe(true)
    const en = similarTerms('en', ['fear'], dir)
    expect(en.senses.some((s) => s.definition)).toBe(true)
    const medo = similarTerms('pt', ['medo'], dir).senses
    expect(medo.some((s) => s.antonyms.includes('bravura'))).toBe(true)
    expect(medo.every((s) => !s.synonyms.includes('bravura'))).toBe(true)
  })

  it('says a word or an expression it does not know, offering its words', () => {
    const r = similarTerms('pt', ['xyzzyq', 'falta de reconhecimento'], dir)
    expect(r.words).toEqual([
      { word: 'xyzzyq', known: false },
      { word: 'falta de reconhecimento', known: false, parts: ['falta', 'reconhecimento'] }
    ])
    expect(r.senses).toEqual([])
    expect(r.forms['xyzzyq']).toEqual(['xyzzyq'])
  })
})
