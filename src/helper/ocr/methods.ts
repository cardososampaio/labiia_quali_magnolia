/** The text recognition requests (see engine.ts). The language data is in the user's data folder. */
import { join } from 'path'
import { paths } from '../paths'
import { emit, register } from '../protocol'
import { cancel, recognize, release } from './engine'
import type { OcrRequest } from '../../renderer/labiia/ocr/protocol'

const jobOf = (params: unknown): string => {
  const id = (params as { jobId?: unknown } | null)?.jobId
  return typeof id === 'string' ? id : ''
}

export function registerOcrMethods(): void {
  register('ocr.recognize', async (params) => {
    const request = params as OcrRequest
    // Tesseract reports many times a second; the screen needs every few per cent.
    let said = 0
    const paragraphs = await recognize(join(paths.dataDir, 'ocr', 'tessdata'), request, (progress) => {
      if (progress - said < 0.05 && progress < 1) return
      said = progress
      emit('ocr:progress', { jobId: request.jobId, progress })
    })
    return { paragraphs }
  })
  register('ocr.cancel', (params) => cancel(jobOf(params)))
  register('ocr.release', () => release())
}
