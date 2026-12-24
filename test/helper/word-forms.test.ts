import { describe, it, expect } from 'vitest'
import { join } from 'path'
import { wordForms } from '../../src/helper/word-forms'

// "All inflections", read from the dictionaries shipped with the program.

const dir = join(__dirname, '../../resources/lexical/dictionaries')
const forms = (language: 'pt' | 'es' | 'en', word: string) => wordForms(language, word, dir).forms

describe('wordForms', () => {
  it('brings the family of a Portuguese verb, from the infinitive or from any form', () => {
    for (const word of ['fazer', 'fizeram', 'Fez']) {
      expect(forms('pt', word)).toEqual(expect.arrayContaining(['fazer', 'fez', 'fizeram', 'faço', 'feito']))
    }
  })

  it('gives "foi" to both ser and ir', () => {
    expect(forms('pt', 'ser')).toEqual(expect.arrayContaining(['sou', 'é', 'era', 'foi', 'foram', 'fosse', 'seja']))
    expect(forms('pt', 'ir')).toEqual(expect.arrayContaining(['vou', 'vai', 'foi', 'fosse']))
    expect(forms('pt', 'foi')).toEqual(expect.arrayContaining(['ser', 'sou', 'ir', 'vou']))
    expect(forms('es', 'ir')).toEqual(expect.arrayContaining(['voy', 'fue', 'fueron', 'yendo']))
    expect(forms('es', 'hizo')).toEqual(expect.arrayContaining(['hacer', 'hago', 'hecho', 'hicieron']))
  })

  it('fills in the English verbs and plurals the dictionary leaves alone', () => {
    for (const word of ['go', 'went', 'gone']) expect(forms('en', word)).toEqual(expect.arrayContaining(['go', 'goes', 'going', 'went', 'gone']))
    expect(forms('en', 'child')).toContain('children')
    expect(forms('en', 'use')).toEqual(expect.arrayContaining(['uses', 'used', 'using']))
    expect(forms('en', 'using')).toEqual(expect.arrayContaining(['use', 'used']))
    expect(forms('en', 'want')).toEqual(expect.arrayContaining(['wants', 'wanted', 'wanting']))
  })

  it('finds a Spanish word typed without its accent', () => {
    expect(forms('es', 'habia')).toEqual(expect.arrayContaining(['haber', 'había', 'hubo']))
  })

  it('says when a word is unknown, and then gives only the word', () => {
    expect(wordForms('pt', 'Labiia', dir)).toEqual({ language: 'pt', word: 'labiia', found: false, forms: ['labiia'] })
    expect(wordForms('pt', 'duas palavras', dir).found).toBe(false)
    expect(wordForms('pt', '  ', dir).forms).toEqual([])
  })
})
