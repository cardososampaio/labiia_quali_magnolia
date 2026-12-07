/**
 * The corpus of a thematic analysis in blocks, which the analyst reads and
 * closes one at a time in F1, F2 and F4. A whole corpus read at once is coded
 * from memory: in a long interview the middle is never coded. A block small
 * enough to be read again at each phase keeps every part of the corpus in
 * view, and its decision (coded, nothing relevant, covered, not represented)
 * shows where the analysis looked.
 *
 * - Blocks are whole lines of the written corpus files, about 9 000
 *   characters each: a block ends at the first blank line after 8 000
 *   characters, or at 11 000 characters when there is no blank line.
 * - In surveys and code passages (files with a header line before each part)
 *   a block ends only between parts, joining small ones; a part longer than
 *   11 000 characters is cut like a document.
 * - A file of up to 11 000 characters is one block.
 * - The line numbers are those of `corpus/` and also of `corpus-anonimizado/`,
 *   since the anonymisation keeps every line where it was.
 */
import type { AtrFile, AtrManifest } from './atr-corpus'
import { CORPUS_DIR, PROGRAM_DIR } from './atr-corpus'

export const BLOCK_SOFT = 8_000
export const BLOCK_HARD = 11_000
export const BLOCKS_FILE = `${PROGRAM_DIR}blocos.jsonl`

export interface CorpusBlock {
  /** `B01`, `B02`, … across the whole corpus. */
  bloco: string
  /** The file name inside the corpus folder (`D001.txt`). */
  arquivo: string
  linha_inicio: number
  linha_fim: number
  caracteres: number
}

interface Span {
  from: number
  to: number
}

/** Cuts lines `from`..`to` (1-based, inclusive) of `lines` by the document rule. */
function cutLines(lines: readonly string[], span: Span): Span[] {
  const out: Span[] = []
  let start = span.from
  let size = 0
  for (let n = span.from; n <= span.to; n++) {
    size += lines[n - 1]!.length + 1
    const blank = lines[n - 1]!.trim() === ''
    if (n < span.to && ((size >= BLOCK_SOFT && blank) || size >= BLOCK_HARD)) {
      out.push({ from: start, to: n })
      start = n + 1
      size = 0
    }
  }
  if (start <= span.to) out.push({ from: start, to: span.to })
  return out
}

const sizeOf = (lines: readonly string[], span: Span): number => {
  let size = 0
  for (let n = span.from; n <= span.to; n++) size += lines[n - 1]!.length + 1
  return size
}

/** The parts of a file with a header line before each manifest block: from
 *  its header to the line before the next header. */
function partsOf(blocks: AtrManifest['sources'][number]['blocks'], total: number): Span[] {
  const starts = blocks.map((b) => Math.max(1, b.line - 1))
  return starts.map((from, i) => ({ from, to: i + 1 < starts.length ? starts[i + 1]! - 1 : total }))
}

/** Groups parts into blocks, cutting only between parts. */
function groupParts(lines: readonly string[], parts: Span[]): Span[] {
  const out: Span[] = []
  let current: Span | null = null
  let size = 0
  for (const part of parts) {
    const partSize = sizeOf(lines, part)
    if (partSize > BLOCK_HARD) {
      if (current) out.push(current)
      current = null
      size = 0
      out.push(...cutLines(lines, part))
      continue
    }
    if (current && size + partSize > BLOCK_HARD) {
      out.push(current)
      current = null
      size = 0
    }
    current = current ? { from: current.from, to: part.to } : { ...part }
    size += partSize
    if (size >= BLOCK_SOFT) {
      out.push(current)
      current = null
      size = 0
    }
  }
  if (current) out.push(current)
  return out
}

/** The blocks of the corpus files, in the order of the files. */
export function atrBlocks(files: readonly AtrFile[], manifest: AtrManifest): CorpusBlock[] {
  const spans: { arquivo: string; lines: string[]; span: Span }[] = []
  for (const file of files) {
    if (!file.path.startsWith(CORPUS_DIR)) continue
    const lines = file.text.split('\n')
    const whole = { from: 1, to: lines.length }
    const blocks = manifest.sources.find((s) => s.file === file.path)?.blocks ?? []
    const withHeaders = blocks.length > 0 && blocks[0]!.line > 1
    const cut =
      file.text.length <= BLOCK_HARD ? [whole] : withHeaders ? groupParts(lines, partsOf(blocks, lines.length)) : cutLines(lines, whole)
    for (const span of cut) spans.push({ arquivo: file.path.slice(CORPUS_DIR.length), lines, span })
  }
  const width = Math.max(2, String(spans.length).length)
  return spans.map((s, i) => ({
    bloco: `B${String(i + 1).padStart(width, '0')}`,
    arquivo: s.arquivo,
    linha_inicio: s.span.from,
    linha_fim: s.span.to,
    caracteres: sizeOf(s.lines, s.span) - 1
  }))
}

/** `programa/blocos.jsonl`: one block per line. */
export function blocksFile(blocks: readonly CorpusBlock[]): AtrFile {
  return { path: BLOCKS_FILE, text: blocks.map((b) => JSON.stringify(b)).join('\n') + (blocks.length ? '\n' : '') }
}
