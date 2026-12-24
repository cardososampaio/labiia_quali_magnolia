/**
 * The pages of a PDF or of a picture, drawn for recognition and for review.
 * One canvas at a time: a long document never holds all its pages in memory.
 *
 * Areas are in the units the viewers use: points from the top left of a PDF
 * page, pixels of a picture.
 */
import type { PdfRegionSelection, TextSource } from '../../models/types'
import { base64ToBytes } from '../../platform/pdf-text'
import { joinPageText, pageTextContent } from '../../utils/pdf-page-text'
import { loadPdfjs, pdfParams } from '../../utils/pdfjs'
import { LETTERS_PER_PAGE, letterCount } from './quality'

/** A larger page is drawn at a lower resolution, so memory stays in hand. */
const MAX_PIXELS = 24_000_000

export type Area = Pick<PdfRegionSelection, 'x' | 'y' | 'width' | 'height'>

export interface Drawn {
  canvas: HTMLCanvasElement
  /** The resolution it was drawn at. */
  dpi: number
}

export interface PageSource {
  kind: 'pdf' | 'image'
  count: number
  /** The page's size in the units of an area. */
  size(page: number): Promise<{ width: number; height: number }>
  /** To be read: a PDF page at `dpi`, a picture at its own pixels. */
  drawForReading(page: number, dpi: number, area?: Area): Promise<Drawn>
  /** To be looked at, no wider than `maxWidth` pixels. */
  drawForShowing(page: number, maxWidth: number, area?: Area): Promise<Drawn>
  /** The PDF pages with next to no text. */
  textless(): Promise<number[]>
  close(): void
}

/** How much to shrink a drawing so it has at most MAX_PIXELS. */
export const fitScale = (width: number, height: number, scale: number): number =>
  Math.min(scale, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)))

function blank(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('ocr-memory')
  // A transparent page or picture would be read as black on black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

export const pngBase64 = (canvas: HTMLCanvasElement): string => canvas.toDataURL('image/png').split(',')[1] ?? ''

async function openPdf(source: TextSource): Promise<PageSource> {
  const data = source.formatData ?? {}
  const bytes = data.pdfBase64 ? base64ToBytes(data.pdfBase64) : data.pdfFilePath ? await window.api.readPdfFile(data.pdfFilePath) : null
  if (!bytes) throw new Error('ocr-pdf-damaged')
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument(pdfParams(bytes.slice()))
  const doc = await task.promise.catch((error: unknown) => {
    const password = error instanceof Error && error.name === 'PasswordException'
    throw new Error(password ? 'ocr-pdf-password' : 'ocr-pdf-damaged')
  })

  const draw = async (number: number, wanted: (width: number) => number, area?: Area): Promise<Drawn> => {
    const page = await doc.getPage(number)
    const full = page.getViewport({ scale: 1 })
    const part = area ?? { x: 0, y: 0, width: full.width, height: full.height }
    const scale = fitScale(part.width, part.height, wanted(part.width))
    const viewport = page.getViewport({ scale, offsetX: -part.x * scale, offsetY: -part.y * scale })
    const { canvas, context } = blank(part.width * scale, part.height * scale)
    await page.render({ canvasContext: context, viewport }).promise
    page.cleanup()
    return { canvas, dpi: scale * 72 }
  }

  return {
    kind: 'pdf',
    count: doc.numPages,
    size: async (number) => {
      const { width, height } = (await doc.getPage(number)).getViewport({ scale: 1 })
      return { width, height }
    },
    drawForReading: (page, dpi, area) => draw(page, () => dpi / 72, area),
    drawForShowing: (page, maxWidth, area) => draw(page, (width) => Math.min(2, maxWidth / width), area),
    textless: async () => {
      const pages: number[] = []
      for (let number = 1; number <= doc.numPages; number++) {
        const page = await doc.getPage(number)
        const { text } = joinPageText(await pageTextContent(doc, page))
        if (letterCount(text) < LETTERS_PER_PAGE) pages.push(number)
        page.cleanup()
      }
      return pages
    },
    close: () => { void task.destroy() }
  }
}

async function openImage(source: TextSource): Promise<PageSource> {
  const path = source.formatData?.imageFilePath as string | undefined
  if (!path) throw new Error('ocr-image')
  const bytes = await window.api.readImageFile(path)
  const picture = await createImageBitmap(new Blob([bytes], { type: source.formatData?.mimeType || 'image/png' }))
    .catch(() => { throw new Error('ocr-image') })
  const whole = { x: 0, y: 0, width: picture.width, height: picture.height }
  // A picture doesn't say its resolution: it is taken to be an A4 page.
  const pageDpi = picture.width / 8.27

  const draw = (wanted: number, area: Area = whole): Drawn => {
    const scale = fitScale(area.width, area.height, wanted)
    const { canvas, context } = blank(area.width * scale, area.height * scale)
    context.drawImage(picture, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height)
    return { canvas, dpi: Math.min(600, Math.max(70, pageDpi * scale)) }
  }

  return {
    kind: 'image',
    count: 1,
    size: async () => ({ width: picture.width, height: picture.height }),
    // Small pictures are read better enlarged.
    drawForReading: async (_page, _dpi, area) => draw(picture.width < 1200 ? 2 : 1, area),
    drawForShowing: async (_page, maxWidth, area) => draw(Math.min(1, maxWidth / (area ?? whole).width), area),
    textless: async () => [1],
    close: () => picture.close()
  }
}

export function openPageSource(source: TextSource): Promise<PageSource> {
  return source.sourceType === 'image' ? openImage(source) : openPdf(source)
}
