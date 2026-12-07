import { describe, expect, it } from 'vitest'
import { BLOCK_HARD, BLOCK_SOFT, BLOCKS_FILE, atrBlocks, blocksFile } from '../../../src/renderer/labiia/ai/atr-blocks'
import type { AtrManifest } from '../../../src/renderer/labiia/ai/atr-corpus'

const doc = (file: string, blocks: AtrManifest['sources'][number]['blocks'] = [{ line: 1, lines: 1, start: 0, end: 1 }]) => ({
  file,
  sourceGuid: file,
  name: file,
  kind: 'text' as const,
  blocks
})

/** `n` paragraphs of `size` characters, separated by blank lines. */
const paragraphs = (n: number, size: number): string => Array.from({ length: n }, (_, i) => String(i % 10).repeat(size)).join('\n\n')

describe('corpus blocks', () => {
  it('a document of up to 11 000 characters is one block, with all its lines', () => {
    const text = 'a\nb\n\nc'
    expect(atrBlocks([{ path: 'corpus/D001.txt', text }], { sources: [doc('corpus/D001.txt')] })).toEqual([
      { bloco: 'B01', arquivo: 'D001.txt', linha_inicio: 1, linha_fim: 4, caracteres: text.length }
    ])
  })

  it('a long document is cut at the first blank line after 8 000 characters, and every line is in exactly one block', () => {
    const text = paragraphs(30, 1_000)
    const lines = text.split('\n')
    const blocks = atrBlocks([{ path: 'corpus/D001.txt', text }], { sources: [doc('corpus/D001.txt')] })
    expect(blocks.length).toBeGreaterThan(2)
    expect(blocks[0]!.linha_inicio).toBe(1)
    expect(blocks[blocks.length - 1]!.linha_fim).toBe(lines.length)
    for (const [i, b] of blocks.entries()) {
      if (i > 0) expect(b.linha_inicio).toBe(blocks[i - 1]!.linha_fim + 1)
      const body = lines.slice(b.linha_inicio - 1, b.linha_fim).join('\n')
      expect(b.caracteres).toBe(body.length)
      if (i < blocks.length - 1) {
        // Cut on a blank line, past the soft limit.
        expect(lines[b.linha_fim - 1]).toBe('')
        expect(b.caracteres).toBeGreaterThanOrEqual(BLOCK_SOFT - 1)
      }
      expect(b.caracteres).toBeLessThanOrEqual(BLOCK_HARD + 1_000)
    }
    expect(blocks.map((b) => b.bloco).slice(0, 2)).toEqual(['B01', 'B02'])
  })

  it('text without blank lines is cut at 11 000 characters', () => {
    const text = Array.from({ length: 300 }, () => 'x'.repeat(99)).join('\n')
    const blocks = atrBlocks([{ path: 'corpus/D001.txt', text }], { sources: [doc('corpus/D001.txt')] })
    expect(blocks.length).toBe(3)
    expect(blocks[0]!.caracteres).toBeLessThanOrEqual(BLOCK_HARD)
  })

  it('a survey is cut only between answers, joining small ones', () => {
    // 20 answers of 1 000 characters, each after its header line, separated by a blank line.
    const parts: string[] = []
    const manifest: AtrManifest['sources'][number]['blocks'] = []
    let line = 1
    for (let i = 0; i < 20; i++) {
      if (i) {
        parts.push('')
        line += 1
      }
      parts.push(`[resposta r${i} · pergunta q1]`, 'y'.repeat(1_000))
      manifest.push({ line: line + 1, lines: 1, start: 0, end: 1_000, surveyCell: { respondentId: `r${i}`, questionId: 'q1' } })
      line += 2
    }
    const text = parts.join('\n')
    const lines = text.split('\n')
    const blocks = atrBlocks([{ path: 'corpus/D001.txt', text }], { sources: [{ ...doc('corpus/D001.txt', manifest), kind: 'survey' }] })
    expect(blocks.length).toBe(3)
    for (const b of blocks) expect(lines[b.linha_inicio - 1]).toMatch(/^\[resposta /)
  })

  it('numbers blocks across files, and leaves out files outside the corpus', () => {
    const blocks = atrBlocks(
      [
        { path: 'corpus/D001.txt', text: 'a' },
        { path: 'contexto/roteiro.txt', text: 'b' },
        { path: 'corpus/D002.txt', text: 'c' }
      ],
      { sources: [doc('corpus/D001.txt'), doc('corpus/D002.txt')] }
    )
    expect(blocks.map((b) => [b.bloco, b.arquivo])).toEqual([
      ['B01', 'D001.txt'],
      ['B02', 'D002.txt']
    ])
    const file = blocksFile(blocks)
    expect(file.path).toBe(BLOCKS_FILE)
    expect(file.text.trim().split('\n').map((l) => JSON.parse(l).bloco)).toEqual(['B01', 'B02'])
  })
})
