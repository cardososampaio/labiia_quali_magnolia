/**
 * Reading one page, with Tesseract alone or as a difficult page: brought
 * upright first, then read by both readers, whose words are joined.
 */
import { ocrApi, type OcrLanguage } from './api'
import { assemble, type Assembled } from './assemble'
import { pngBase64, type Drawn } from './pages'
import type { PageTurn } from './protocol'
import { isTurned, turnCanvas } from './turn'

/** `common`: Tesseract. `difficult`: Tesseract and the second reader. */
export type OcrReader = 'common' | 'difficult'

export interface PageRead extends Assembled {
  /** How the page was turned to be read. */
  turn?: PageTurn
}

export async function readPage(
  drawn: Drawn,
  jobId: string,
  languages: OcrLanguage[],
  reader: OcrReader,
  stopped: () => boolean
): Promise<PageRead> {
  const check = (): void => { if (stopped()) throw new Error('ocr-cancelled') }
  let { canvas } = drawn
  let image = pngBase64(canvas)
  let turn: PageTurn | undefined
  if (reader === 'difficult') {
    check()
    const found = await ocrApi.extra.turn(jobId, image)
    if (isTurned(found)) {
      turn = found
      canvas = turnCanvas(canvas, found)
      image = pngBase64(canvas)
    }
  }
  const { width, height } = canvas
  canvas.width = 0
  check()
  let { paragraphs } = await ocrApi.recognize({ jobId, image, languages, dpi: drawn.dpi })
  if (reader === 'difficult') {
    check()
    paragraphs = (await ocrApi.extra.read(jobId, image, paragraphs)).paragraphs
  }
  return { ...assemble(paragraphs, width, height), ...(turn ? { turn } : {}) }
}

/** A page of which nothing was read, or at least a quarter of its words with doubt. */
export function cameOutPoorly({ text, marks }: Assembled): boolean {
  const words = text.split(/\s+/).filter(Boolean).length
  return words === 0 || marks.length >= Math.max(3, words / 4)
}
