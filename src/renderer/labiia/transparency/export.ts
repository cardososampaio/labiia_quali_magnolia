/** Writes a report to the file the person chooses, and records that it left. */
import { t } from '../../i18n'
import { recordExport } from '../history/record'
import { toAnnotations } from './annotations'
import { renderHtml } from './html'
import type { ReportModel } from './model'

const fileName = (model: ReportModel, kind: string): string =>
  `${(model.title || 'labiia_quali').replace(/[\\/:*?"<>|]+/g, '_').trim()} - ${t(`labiia.transparency.file.${kind}`)}`

/** The path written, or null when the person gave up. */
export async function saveReport(model: ReportModel, format: 'html' | 'jsonld'): Promise<string | null> {
  const page = format === 'html'
  const content = page ? await renderHtml(model) : toAnnotations(model)
  const path = await window.api.labiiaExportDocument(content, `${fileName(model, page ? 'report' : 'annotations')}.${format}`, format)
  if (!path) return null
  await recordExport({
    action: page ? 'transparency' : 'annotations',
    format: model.masked ? 'masked' : 'unmasked',
    counts: { documents: model.stats.documents, passages: model.stats.passages, codes: model.stats.codes }
  })
  return path
}
