import { describe, expect, it } from 'vitest'
import { anonymizeSystem, fileChunks, packChunks, parseNames, splitText } from '../../../src/helper/ai/anonymize-text'
import { anonymizeBudget, contextTokensOf, OLLAMA_DEFAULT_CONTEXT_TOKENS } from '../../../src/helper/ai/budget'

// Both analyses anonymise the corpus with the same chunks and the same
// reading of the answers; every name must be seen by some call, so a chunk
// is cut only at a boundary.

describe('anonymisation chunks', () => {
  it('files are packed whole and cut only between them when they fit', () => {
    const chunks = fileChunks(
      [
        { path: 'corpus/D002.txt', text: 'dois' },
        { path: 'corpus/D001.txt', text: 'um' }
      ],
      1000
    )
    expect(chunks).toEqual(['[arquivo D001.txt]\num\n\n[arquivo D002.txt]\ndois'])
  })

  it('a long file is cut at paragraphs, each part with its file header, never inside a word', () => {
    const paragraphs = Array.from({ length: 6 }, (_, i) => `Parágrafo ${i} com a Ana Souza e mais texto.`)
    const text = paragraphs.join('\n\n')
    const chunks = fileChunks([{ path: 'corpus/D001.txt', text }], 120)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(120)
      expect(chunk.startsWith('[arquivo D001.txt]\n')).toBe(true)
    }
    // Every paragraph, and so every name, is in some chunk whole.
    for (const p of paragraphs) expect(chunks.some((c) => c.includes(p))).toBe(true)
  })

  it('a paragraph with no blank lines is cut at lines, then at spaces', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `linha ${i} de um PDF`).join('\n')
    for (const part of splitText(lines, 60)) expect(part.length).toBeLessThanOrEqual(60)
    expect(splitText(lines, 60).join('')).toBe(lines)
    const oneLine = 'palavra '.repeat(40)
    const parts = splitText(oneLine, 50)
    expect(parts.join('')).toBe(oneLine)
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(50)
  })

  it('a piece longer than the budget is a chunk of its own', () => {
    expect(packChunks(['a'.repeat(30), 'b', 'c'], 10)).toEqual(['a'.repeat(30), 'b\n\nc'])
  })

  it('answers are read as lists of names, and anything else is unreadable', () => {
    expect(parseNames('```json\n[{"texto": "Ana", "classe": "pessoa"}]\n```')).toEqual([{ texto: 'Ana', classe: 'PESSOA' }])
    expect(parseNames('[]')).toEqual([])
    expect(parseNames('não sei')).toBeNull()
    expect(parseNames('[{"texto": "Ana", "classe": "AMIGA"}]')).toBeNull()
  })

  it('each analysis gets its own opening, with the same rules', () => {
    const ac = anonymizeSystem('troca nomes', 'ac')
    const atr = anonymizeSystem('troca nomes', 'atr')
    expect(ac).toContain('[U12]')
    expect(atr).toContain('[arquivo D001.txt]')
    for (const text of [ac, atr]) expect(text).toContain('O programa usa a lista assim: troca nomes')
  })
})

describe('context budget', () => {
  it('an Ollama model without a known context is sized at 32768 tokens', () => {
    expect(contextTokensOf({ service: 'ollama' })).toBe(OLLAMA_DEFAULT_CONTEXT_TOKENS)
    expect(OLLAMA_DEFAULT_CONTEXT_TOKENS).toBe(32768)
    expect(contextTokensOf({ service: 'ollama', contextTokens: 8192 })).toBe(8192)
    expect(contextTokensOf({ service: 'openai' })).toBe(200_000)
    expect(anonymizeBudget({ service: 'ollama' })).toBe(Math.floor(32768 * 0.25 * 3.5))
  })
})
