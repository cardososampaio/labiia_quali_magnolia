/** What a failed download or recognition says to the person. */
import type { TFunction } from 'i18next'
import { errorMessage } from '../../utils/error-message'

const KNOWN = ['network', 'blocked', 'space', 'disk', 'hash', 'no-data', 'extra-missing', 'image', 'memory', 'engine', 'pdf-password', 'pdf-damaged'] as const

/** The `ocr-…` code an error carries, without its details. */
export function errorCode(error: unknown): string {
  return /ocr-([a-z-]+)/.exec(typeof error === 'string' ? error : errorMessage(error))?.[1] ?? ''
}

export function errorText(error: unknown, t: TFunction): string {
  const code = errorCode(error)
  const detail = typeof error === 'string' ? error : errorMessage(error)
  if ((KNOWN as readonly string[]).includes(code)) return t(`labiia.ocr.error.${code}`)
  return t('labiia.ocr.error.other', { detail: detail.slice(0, 300) })
}
