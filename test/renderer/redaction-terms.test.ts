import { describe, it, expect } from 'vitest'
import { anonymisedNames, countTerms, givesAway, parseTermLines, termKey, withTerms } from '../../src/renderer/labiia/redaction/terms'

// The list of terms: pasting into it, counting and the names an analysis anonymised.

describe('pasted lines', () => {
  it('are a term and its substitute, split by ";" or a tab; empty lines are left out', () => {
    expect(parseTermLines('Ana Souza; [P1]\r\n\r\nLapa\nRio\to rio\n ; sem termo')).toEqual([
      { text: 'Ana Souza', replacement: '[P1]' }, { text: 'Lapa', replacement: '' }, { text: 'Rio', replacement: 'o rio' }
    ])
  })
  it('replace the substitute of a term already there, however it is written', () => {
    expect(withTerms([{ text: 'São João', replacement: '' }], [{ text: 'SAO  joao', replacement: '[L1]' }])).toEqual([{ text: 'SAO  joao', replacement: '[L1]' }])
  })
  it('with a substitute that carries the term are told apart', () => {
    expect(givesAway({ text: 'Ana', replacement: 'dona ANA' })).toBe(true)
    expect(givesAway({ text: 'Ana', replacement: '[P1]' })).toBe(false)
  })
})

describe('occurrences', () => {
  it('are counted as the mask finds them: whole words, any case and accents, across a line break', () => {
    const counts = countTerms(
      [{ text: 'Ana Souza', replacement: '' }, { text: 'Ana', replacement: '' }, { text: 'São João', replacement: '' }],
      ['ANA Souza e ana. Anabela não.', 'em Sao\n Joao']
    )
    expect(counts.get(termKey('Ana Souza'))).toBe(1)
    expect(counts.get(termKey('Ana'))).toBe(1)
    expect(counts.get(termKey('São João'))).toBe(1)
  })
})

describe('names from an anonymised analysis', () => {
  it('are the substitutes that come back as something else, past one batch and with other spellings', async () => {
    const table: Record<string, string> = { '[PESSOA_1]': 'Ana', '[PESSOA_1.2]': 'Aninha', '[LOCAL_1]': 'Lapa' }
    for (let n = 2; n <= 60; n++) table[`[PESSOA_${n}]`] = `Nome ${n}`
    let calls = 0
    const found = await anonymisedNames(async (texts) => { calls++; return texts.map((t) => table[t] ?? t) })
    expect(found).toHaveLength(62)
    expect(found.slice(0, 2)).toEqual([
      { name: 'Ana', substitute: '[PESSOA_1]', kind: 'person' }, { name: 'Aninha', substitute: '[PESSOA_1.2]', kind: 'person' }
    ])
    expect(found.at(-1)).toEqual({ name: 'Lapa', substitute: '[LOCAL_1]', kind: 'place' })
    expect(calls).toBeLessThan(10)
  })
})
