/** What a failed download or transcription says to the person. */
import type { TFunction } from 'i18next'
import { errorMessage } from '../../utils/error-message'

/** The download's failures come from the same code as the text recognition's, with its names. */
const KNOWN = ['network', 'blocked', 'space', 'disk', 'hash', 'no-model', 'no-sound', 'no-speech', 'memory', 'library', 'engine', 'busy'] as const

export function errorCode(error: unknown): string {
  return /(?:speech|ocr)-([a-z-]+)/.exec(typeof error === 'string' ? error : errorMessage(error))?.[1] ?? ''
}

export function errorText(error: unknown, t: TFunction): string {
  const code = errorCode(error)
  if ((KNOWN as readonly string[]).includes(code)) return t(`labiia.transcription.error.${code}`)
  const detail = typeof error === 'string' ? error : errorMessage(error)
  return t('labiia.transcription.error.other', { detail: detail.slice(0, 300) })
}
