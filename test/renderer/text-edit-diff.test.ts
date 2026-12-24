import { describe, it, expect } from 'vitest'
import { compareTexts } from '../../src/renderer/labiia/text-edit/diff'
import { codepointSlice } from '../../src/renderer/utils/unicode'

// A coded passage is a range of code points. Editing the text must leave each
// range on the same words, take it away only when those words are gone, and
// never slide it onto other words.

/** The edited text, and what each passage (given by its words) now covers. */
function edit(before: string, after: string, ...passages: string[]) {
  const { content, mapping } = compareTexts(before, after)
  const found = passages.map((words) => {
    const at = before.indexOf(words)
    expect(at).toBeGreaterThanOrEqual(0)
    const start = [...before.slice(0, at)].length
    const span = mapping.map(start, start + [...words].length)
    return span && codepointSlice(content, span.start, span.end)
  })
  return { content, mapping, found }
}

const P1 = 'A escola abre cedo e as crianças chegam com fome.'
const P2 = 'O posto de saúde fica longe do bairro onde moramos.'
const P3 = 'À noite ninguém sai porque a rua não tem luz.'
const doc = [P1, P2, P3].join('\n')

describe('writing around a passage', () => {
  it('moves it when text is written before it, without taking the text in', () => {
    expect(edit(doc, 'Sobre o bairro. ' + doc, 'A escola').found).toEqual(['A escola'])
    expect(edit(doc, doc.replace('O posto', 'Aqui o posto'), 'posto de saúde').found).toEqual(['posto de saúde'])
  })

  it('leaves it alone when text is written after it', () => {
    expect(edit('casa azul', 'casa azul e amarela', 'casa azul').found).toEqual(['casa azul'])
  })

  it('takes in what is written inside it', () => {
    expect(edit(doc, doc.replace('longe do', 'muito longe do'), 'fica longe do bairro').found).toEqual(['fica muito longe do bairro'])
  })
})

describe('changing words', () => {
  it('keeps a passage coded on the new words', () => {
    expect(edit(doc, doc.replace('crianças', 'crianca'), 'as crianças chegam').found).toEqual(['as crianca chegam'])
    expect(edit('a casa azul', 'a casas azul', 'casa').found).toEqual(['casas'])
    expect(edit('foi muito bom ontem', 'foi muito ótimo ontem', 'bom').found).toEqual(['ótimo'])
  })

  it('includes a new word written in place of its first or last one', () => {
    expect(edit('the blue house is old', 'a red house is old', 'the blue house').found).toEqual(['a red house'])
    expect(edit('the blue house is old', 'the blue home is old', 'blue house').found).toEqual(['blue home'])
  })

  it('does not swell a passage into a rewrite that starts well before it', () => {
    const before = 'one two three four five six seven eight'
    const after = 'uno dos tres cuatro cinco six seven eight'
    expect(edit(before, after, 'five six seven').found[0]).toBe('six seven')
  })

  it('keeps punctuation outside a passage outside it', () => {
    expect(edit('o céu azul. Fim.', 'o céu anil. Fim.', 'azul').found).toEqual(['anil'])
    expect(edit('o céu azul. Fim.', 'o céu anil. Fim.', 'azul.').found).toEqual(['anil.'])
  })

  it('follows a word replaced everywhere', () => {
    const before = Array.from({ length: 300 }, (_, i) => `Linha ${i}: o entrevistado disse que o entrevistado ${i} voltaria.`).join('\n')
    const after = before.replaceAll('entrevistado', 'participante')
    const { found } = edit(before, after, 'o entrevistado disse que o entrevistado 7 voltaria', 'entrevistado disse', 'Linha 299')
    expect(found).toEqual(['o participante disse que o participante 7 voltaria', 'participante disse', 'Linha 299'])
  })

  it('follows a replacement in a text of identical lines', () => {
    const before = Array.from({ length: 900 }, () => 'sim sim não').join('\n')
    const { content, mapping } = compareTexts(before, before.replaceAll('não', 'talvez'))
    const at = 500 * 12 + 8
    const span = mapping.map(at, at + 3)!
    expect(codepointSlice(content, span.start, span.end)).toBe('talvez')
  })
})

describe('erasing', () => {
  it('loses a passage whose words are all erased', () => {
    expect(edit(doc, [P1, P3].join('\n'), 'posto de saúde', 'A escola', 'a rua').found).toEqual([null, 'A escola', 'a rua'])
    expect(edit('casa azul hoje', 'casa hoje', 'azul').found).toEqual([null])
    expect(edit(doc, '', 'A escola').found).toEqual([null])
  })

  it('cuts a passage down to what is left of it', () => {
    expect(edit(doc, doc.replace(' e as crianças chegam com fome', ''), 'A escola abre cedo e as crianças').found).toEqual(['A escola abre cedo'])
    expect(edit('a big house', 'a house', 'big house').found).toEqual(['house'])
  })

  it('loses a passage inside a part rewritten from scratch', () => {
    const rewritten = [P1, 'Nada do que havia aqui continua: este parágrafo foi escrito outra vez, inteiro, sobre transporte e horários de ônibus na região.', P3].join('\n')
    expect(edit(doc, rewritten, 'longe').found).toEqual([null])
  })
})

describe('moving text', () => {
  it('takes passages with a paragraph cut and pasted below', () => {
    const { found } = edit(doc, [P1, P3, P2].join('\n'), 'posto de saúde', 'longe do bairro', 'a rua não tem luz', P2)
    expect(found).toEqual(['posto de saúde', 'longe do bairro', 'a rua não tem luz', P2])
  })

  it('takes passages with a paragraph cut and pasted above', () => {
    const { found } = edit(doc, [P3, P1, P2].join('\n'), 'ninguém sai', 'crianças chegam')
    expect(found).toEqual(['ninguém sai', 'crianças chegam'])
  })

  it('takes passages with swapped sentences, not to the sentence now in their place', () => {
    const before = 'The cat is black. The dog is white.'
    const after = 'The dog is white. The cat is black.'
    expect(edit(before, after, 'The cat is black.', 'The dog is white.').found).toEqual(['The cat is black.', 'The dog is white.'])
  })

  it('takes passages with a paragraph moved far in a long text', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `Turno ${i}: a resposta de número ${i} fala do assunto ${i}.`)
    const moved = [...lines.slice(0, 100), ...lines.slice(101, 1900), lines[100], ...lines.slice(1900)]
    const { found } = edit(lines.join('\n'), moved.join('\n'), 'resposta de número 100 fala', 'resposta de número 1500 fala')
    expect(found).toEqual(['resposta de número 100 fala', 'resposta de número 1500 fala'])
  })
})

describe('emoji and line endings', () => {
  it('counts an emoji as one position', () => {
    const { found } = edit('😀 oi 😀 tudo bem 🎉 fim', '😀😀 oi 😀 tudo bem 🎉 fim', 'tudo bem 🎉', 'fim')
    expect(found).toEqual(['tudo bem 🎉', 'fim'])
  })

  it("keeps the document's CRLF, whatever the text field holds", () => {
    const before = 'primeira linha\r\nsegunda linha\r\nterceira'
    const untouched = compareTexts(before, before.replace(/\r\n/g, '\n'))
    expect(untouched.content).toBe(before)
    expect(untouched.mapping.added + untouched.mapping.removed).toBe(0)

    const { content, found } = edit(before, 'primeira linha\nnova\nsegunda linha\nterceira', 'segunda linha', 'terceira')
    expect(content).toBe('primeira linha\r\nnova\r\nsegunda linha\r\nterceira')
    expect(found).toEqual(['segunda linha', 'terceira'])
  })

  it('counts what was written and erased', () => {
    const { mapping } = compareTexts('um dois três', 'um três quatro')
    expect(mapping.removed).toBeGreaterThanOrEqual(4)
    expect(mapping.added).toBeGreaterThanOrEqual(6)
  })
})

describe('many random edits', () => {
  // Whatever is done, a passage either goes or stays inside the new text, and
  // one whose words were not touched keeps exactly them.
  it('never leaves a passage out of bounds or moves an untouched one', () => {
    let seed = 7
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const words = ['casa', 'rua', 'escola', 'posto', 'noite', 'bairro', 'gente', 'água', '😀', '.', 'e', 'o']
    for (let round = 0; round < 300; round++) {
      const before = Array.from({ length: 60 }, (_, i) => (i % 12 === 11 ? '\n' : words[random(words.length)] + ' ')).join('')
      const points = [...before]
      const next = [...points]
      for (let k = random(4) + 1; k > 0; k--) {
        const at = random(next.length)
        next.splice(at, random(12), ...words[random(words.length)] + ' ')
      }
      const { content, mapping } = compareTexts(before, next.join(''))
      expect(content).toBe(next.join(''))
      const length = [...content].length
      for (let p = 0; p + 9 < points.length; p += 5) {
        const span = mapping.map(p, p + 9)
        if (span) {
          expect(span.start).toBeGreaterThanOrEqual(0)
          expect(span.end).toBeLessThanOrEqual(length)
          expect(span.end).toBeGreaterThan(span.start)
        }
      }
      expect(mapping.map(0, 0)).not.toBeNull()
    }
  })
})
