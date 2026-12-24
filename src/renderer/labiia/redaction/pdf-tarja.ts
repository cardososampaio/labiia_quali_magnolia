/** Painting what is marked over the picture of a PDF's page. */
import type { TextSource } from '../../models/types'
import { joinPageText, pageTextContent } from '../../utils/pdf-page-text'
import { drawnText, type PdfTextMap } from '../../utils/pdf-text-map'
import { loadPdfjs } from '../../utils/pdfjs'
import type { OutputMask } from './output'
import { pageGlyphs, type Glyph } from './pdf-glyphs'
import { coverBoxes, paint, regionBox, type DrawnItem } from './tarja'

export interface DrawnPage {
  /** 1-based. */
  number: number
  /** Pixels per point. */
  scale: number
  /** Where the page's text starts in the drawn text, and that text. */
  start: number
  text: string
  items: DrawnItem[]
  /** Where each letter is drawn (see pageLetters). */
  glyphs: Glyph[]
  map: PdfTextMap
}

/** The letters of a page as drawn at `transform`. None when they can't be
 *  read: every piece with something hidden is then covered whole. */
export async function pageLetters(page: any, transform: number[]): Promise<Glyph[]> {
  try {
    const [pdfjs, list] = await Promise.all([loadPdfjs(), page.getOperatorList({ annotationMode: 0 })])
    return pageGlyphs(list, pdfjs.OPS as unknown as Record<string, number>, (name) => page.commonObjs.get(name), transform)
  } catch (err) {
    console.warn('Masking: the letters of a page could not be placed', err)
    return []
  }
}

export function paintMarks(ctx: CanvasRenderingContext2D, mask: OutputMask, sourceGuid: string, page: DrawnPage): void {
  const spans = [
    ...mask.ranges({ sourceGuid }).map((r) => ({ start: page.map.toView(r.start, 'start'), end: page.map.toView(r.end, 'end') })),
    // The terms, and copies of sensitive passages, as the page draws them.
    ...mask.spans({ sourceGuid: '' }, page.text).map((s) => ({ start: page.start + s.start, end: page.start + s.end }))
  ]
  ctx.save()
  paint(ctx, [
    ...coverBoxes(page.items, spans, page.glyphs),
    ...mask.marks(sourceGuid).flatMap((m) => (m.pdfRegion?.page === page.number ? [regionBox(m.pdfRegion, page.scale)] : []))
  ])
  ctx.restore()
}

/** Paints the pages of one PDF as they are drawn, taken in order. */
export async function pageMarker(mask: OutputMask, source: TextSource) {
  const pdfjs = await loadPdfjs()
  const { map, pageOffsets } = drawnText(source.guid, source.formatData?.pdfPageOffsets ?? [])
  let offset = 0
  // The documents' and pages' types are pdf.js's own.
  return async (doc: any, page: any, scale: number, ctx: CanvasRenderingContext2D): Promise<void> => {
    const viewport = page.getViewport({ scale })
    const { text, items } = joinPageText(await pageTextContent(doc, page))
    const number: number = page.pageNumber
    if (pageOffsets.length > 0) offset = pageOffsets[number - 1] ?? offset
    const start = offset
    offset = start + Array.from(text).length + 1
    paintMarks(ctx, mask, source.guid, {
      number, scale, start, text, map, glyphs: await pageLetters(page, viewport.transform),
      items: items.map(({ item, start: at, length }) => ({
        start: start + at, end: start + at + length, str: item.str,
        tx: pdfjs.Util.transform(viewport.transform, item.transform), width: item.width * scale, rtl: item.dir === 'rtl'
      }))
    })
  }
}
