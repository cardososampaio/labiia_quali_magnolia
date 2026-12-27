/** Lengths of time in words, for the transcription's estimates. */
import type { TFunction } from 'i18next'

/** "12 min", "1 h 5 min". Never less than a minute. */
export function lengthText(seconds: number, t: TFunction): string {
  const total = Math.max(1, Math.round(seconds / 60))
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  if (hours === 0) return t('labiia.transcription.time.minutes', { minutes })
  return minutes === 0 ? t('labiia.transcription.time.hours', { hours }) : t('labiia.transcription.time.hoursMinutes', { hours, minutes })
}

/** Long estimates are rounded: "between 41 and 97 minutes" would promise a precision there isn't. */
const rounded = (seconds: number): number => {
  const step = seconds >= 3600 ? 600 : seconds >= 1200 ? 300 : 60
  return Math.max(60, Math.round(seconds / step) * step)
}

export function rangeText([low, high]: [number, number], t: TFunction): string {
  if (high < 60) return t('labiia.transcription.time.underMinute')
  const [from, to] = [rounded(low), rounded(high)]
  return from === to ? t('labiia.transcription.time.about', { time: lengthText(to, t) })
    : t('labiia.transcription.time.between', { from: lengthText(from, t), to: lengthText(to, t) })
}

/** "0:42", "1:02:09": where in the recording. */
export function clockText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const two = (n: number): string => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  return `${hours > 0 ? `${hours}:${two(Math.floor(total / 60) % 60)}` : Math.floor(total / 60)}:${two(total % 60)}`
}
