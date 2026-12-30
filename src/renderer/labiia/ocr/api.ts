/** The text recognition commands (src-tauri/src/labiia/ocr.rs). */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import type { OcrLanguage, OcrParagraphs, PageTurn } from './protocol'

export type { OcrLanguage, OcrParagraphs, OcrWord, PageTurn } from './protocol'

export interface LanguageData {
  code: OcrLanguage
  /** Bytes to download. */
  size: number
  installed: boolean
}

/** The second reader, for difficult pages (src-tauri/src/labiia/ocr_extra.rs). */
export interface ExtraReader {
  /** Bytes to download. */
  size: number
  installed: boolean
}

export interface PageRequest {
  jobId: string
  /** PNG, base64. */
  image: string
  languages: OcrLanguage[]
  dpi: number
}

function listen<T>(event: string, callback: (payload: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let disposed = false
  void getCurrentWebviewWindow()
    .listen<T>(event, (e) => callback(e.payload))
    .then((u) => {
      if (disposed) u()
      else unlisten = u
    })
  return () => {
    disposed = true
    unlisten?.()
  }
}

export const ocrApi = {
  status: () => invoke<LanguageData[]>('labiia_ocr_status'),
  download: (language: OcrLanguage) => invoke<void>('labiia_ocr_download', { language }),
  cancelDownload: () => invoke<void>('labiia_ocr_cancel_download'),
  recognize: (page: PageRequest) => invoke<{ paragraphs: OcrParagraphs }>('labiia_ocr_recognize', { page }),
  cancel: (jobId: string) => invoke<void>('labiia_ocr_cancel', { jobId }),
  release: () => invoke<void>('labiia_ocr_release'),
  extra: {
    status: () => invoke<ExtraReader>('labiia_ocr_extra_status'),
    download: () => invoke<ExtraReader>('labiia_ocr_extra_download'),
    remove: () => invoke<ExtraReader>('labiia_ocr_extra_remove'),
    turn: (jobId: string, image: string) => invoke<PageTurn>('labiia_ocr_extra_turn', { jobId, image }),
    read: (jobId: string, image: string, paragraphs: OcrParagraphs) =>
      invoke<{ paragraphs: OcrParagraphs }>('labiia_ocr_extra_read', { jobId, image, paragraphs }),
    onDownloadProgress: (callback: (p: { received: number; total: number }) => void) =>
      listen('labiia-ocr-extra-download-progress', callback)
  },
  onDownloadProgress: (callback: (p: { language: OcrLanguage; received: number; total: number }) => void) =>
    listen('labiia-ocr-download-progress', callback),
  onPageProgress: (callback: (p: { jobId: string; progress: number }) => void) => listen('ocr-progress', callback)
}

export type OcrApi = typeof ocrApi
