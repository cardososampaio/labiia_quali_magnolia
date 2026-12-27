/**
 * The transcript and the recording together: captions over the video, the
 * text following what is played, and captions as files.
 */
import { useEffect, useMemo, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { Icon, faCaptions } from '../../components/Icon'
import { captionAt, toCaptions, toSrt, toVtt, type Caption } from './captions'
import './transcription.css'

const KEY = 'labiia.captions'

function saved(): boolean {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}

/** Whether captions are shown: a choice of the person at this computer, kept between sessions. */
const useCaptionsShown = create<{ shown: boolean }>(() => ({ shown: saved() }))

function toggleCaptions(): void {
  const shown = !useCaptionsShown.getState().shown
  useCaptionsShown.setState({ shown })
  try { localStorage.setItem(KEY, shown ? 'on' : 'off') } catch { /* it stays for this session */ }
}

const hasTimes = (lineTimes: Record<string, number> | undefined): boolean => !!lineTimes && Object.keys(lineTimes).length > 0

/** The caption over a video. `time` is where the recording is. */
export function VideoCaption({ content, lineTimes, time, duration }: {
  content: string; lineTimes: Record<string, number> | undefined; time: number; duration: number
}) {
  const shown = useCaptionsShown((s) => s.shown)
  const captions = useMemo(() => (shown ? toCaptions(content, lineTimes, duration || undefined) : []), [shown, content, lineTimes, duration])
  const caption = captionAt(captions, time)
  return caption ? <div className="speech-caption"><span className="user-text">{caption.text}</span></div> : null
}

export function CaptionsButton({ lineTimes, style }: { lineTimes: Record<string, number> | undefined; style: (active: boolean) => React.CSSProperties }) {
  const { t } = useTranslation()
  const shown = useCaptionsShown((s) => s.shown)
  if (!hasTimes(lineTimes)) return null
  const label = t(shown ? 'labiia.transcription.captions.hide' : 'labiia.transcription.captions.show')
  return (
    <button type="button" style={style(shown)} onClick={toggleCaptions} aria-pressed={shown} aria-label={label} title={label}>
      <Icon icon={faCaptions} />
    </button>
  )
}

/** Seconds without following after the reader moves the text. */
const READING = 6000

/**
 * Brings the line being said into view as the recording plays. It leaves the
 * text alone while the person scrolls, selects or codes in it.
 */
export function useFollowPlayback(box: RefObject<HTMLElement | null>, line: number | null, enabled: boolean): void {
  useEffect(() => {
    const el = box.current
    if (!el || !enabled) return
    const touched = (): void => { el.dataset.readAt = String(Date.now()) }
    const events = ['wheel', 'pointerdown', 'keydown'] as const
    for (const e of events) el.addEventListener(e, touched, { passive: true })
    return () => { for (const e of events) el.removeEventListener(e, touched) }
  }, [box, enabled])
  useEffect(() => {
    const el = box.current
    if (!el || !enabled || line === null) return
    if (Date.now() - Number(el.dataset.readAt ?? 0) < READING) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && el.contains(selection.anchorNode)) return
    // The row being said is the one marked in the text.
    requestAnimationFrame(() => {
      const row = el.querySelector<HTMLElement>('[data-playing="true"]')
      if (!row) return
      const [view, at] = [el.getBoundingClientRect(), row.getBoundingClientRect()]
      if (at.top >= view.top + 8 && at.bottom <= view.bottom - view.height * 0.2) return
      el.scrollTop += at.top - view.top - view.height * 0.3
    })
  }, [box, line, enabled])
}

export function saveCaptions(name: string, captions: readonly Caption[], format: 'srt' | 'vtt'): void {
  // Some players only read accents in an SRT that says it is UTF-8.
  const text = format === 'srt' ? `\ufeff${toSrt(captions)}` : toVtt(captions)
  const url = URL.createObjectURL(new Blob([text], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name.replace(/\.[^.]+$/, '')}.${format}`
  a.click()
  URL.revokeObjectURL(url)
}
