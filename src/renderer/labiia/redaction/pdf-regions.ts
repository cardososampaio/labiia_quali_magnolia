/** The text of a PDF that lies under marked areas of its pages. */
import type { PdfRegionSelection, TextSource } from '../../models/types'
import { base64ToBytes } from '../../platform/pdf-text'
import { joinPageText, pageTextContent } from '../../utils/pdf-page-text'
import { drawnText } from '../../utils/pdf-text-map'
import { loadPdfjs, pdfParams } from '../../utils/pdfjs'
import { itemBox, regionBox } from './tarja'

export async function pdfRegionText(source: TextSource, regions: PdfRegionSelection[]): Promise<{ start: number; end: number }[]> {
  const data = source.formatData
  const bytes = data?.pdfFilePath ? await window.api.readPdfFile(data.pdfFilePath) : data?.pdfBase64 ? base64ToBytes(data.pdfBase64) : null
  if (!bytes) return []
  const pdfjs = await loadPdfjs()
  const doc = await pdfjs.getDocument(pdfParams(bytes)).promise
  const { map, pageOffsets } = drawnText(source.guid, data?.pdfPageOffsets ?? [])
  const out: { start: number; end: number }[] = []
  try {
    let offset = 0
    for (let p = 1; p <= doc.numPages; p++) {
      if (pageOffsets.length > 0) offset = pageOffsets[p - 1] ?? offset
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 1 })
      const { text, items } = joinPageText(await pageTextContent(doc, page))
      const here = regions.filter((r) => r.page === p).map((r) => regionBox(r, 1))
      for (const { item, start, length } of here.length ? items : []) {
        const box = itemBox({ tx: pdfjs.Util.transform(viewport.transform, item.transform), width: item.width })
        // The whole item, when any of it is under an area: hiding more is the safe side.
        const under = here.some((r) => box.x < r.x + r.w && box.x + box.w > r.x && box.y + box.h * 0.25 < r.y + r.h && box.y + box.h * 0.75 > r.y)
        if (under) out.push({ start: map.toDoc(offset + start, 'start'), end: map.toDoc(offset + start + length, 'end') })
      }
      offset += Array.from(text).length + 1
      page.cleanup()
    }
  } finally {
    void doc.destroy()
  }
  return out.filter((s) => s.end > s.start)
}
