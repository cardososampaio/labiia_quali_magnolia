/**
 * The transcript before it enters the project: listen to any stretch and give
 * the voices names. The words themselves are corrected afterwards, in the
 * recording's own transcription mode.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faPause, faPlay } from '../../components/Icon'
import { formatNumber } from '../../i18n'
import type { SpokenLine } from './lines'
import { clockText } from './time'

interface Props {
  lines: SpokenLine[]
  names: string[]
  /** How many people were announced; null when nobody said. */
  announced: number | null
  onNames: (names: string[]) => void
  media: { handle: string; mimeType: string }
}

export function TranscriptionReview({ lines, names, announced, onNames, media }: Props) {
  const { t } = useTranslation()
  const audio = useRef<HTMLAudioElement>(null)
  const stopAt = useRef(Infinity)
  const list = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(-1)
  const url = useMemo(() => window.api.mediaUrl(media.handle, media.mimeType), [media.handle, media.mimeType])

  const people = useMemo(() => {
    const all = names.map(() => ({ seconds: 0, sample: null as SpokenLine | null }))
    for (const line of lines) {
      if (line.speaker === null || !all[line.speaker]) continue
      const p = all[line.speaker]
      p.seconds += line.end - line.start
      if (!p.sample || line.end - line.start > p.sample.end - p.sample.start) p.sample = line
    }
    return all
    // The voices don't change with what they are called.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, names.length])
  const spoken = people.reduce((n, p) => n + p.seconds, 0)

  const current = useMemo(() => {
    let at = -1
    while (at + 1 < lines.length && lines[at + 1].start <= time + 0.05) at++
    return at
  }, [lines, time])
  useEffect(() => {
    if (playing && current >= 0) list.current?.children[current]?.scrollIntoView({ block: 'nearest' })
  }, [playing, current])

  const play = (start: number, end = Infinity): void => {
    const a = audio.current
    if (!a) return
    stopAt.current = end
    const go = (): void => {
      a.currentTime = start
      setTime(start)
      a.play().catch(() => setPlaying(false))
    }
    if (a.readyState < 1) a.addEventListener('loadedmetadata', go, { once: true })
    else go()
  }

  return (
    <div className="speech-review">
      <audio
        ref={audio}
        src={url}
        style={{ display: 'none' }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime)
          if (e.currentTarget.currentTime >= stopAt.current) e.currentTarget.pause()
        }}
      />
      {names.length > 0 && (
        <fieldset>
          <legend>{t('labiia.transcription.people', { count: names.length })}</legend>
          {announced !== null && names.length < announced && (
            <p className="ocr-note">{t('labiia.transcription.peopleFewer', { count: announced })}</p>
          )}
          <p className="ocr-note">{t('labiia.transcription.peopleHint')}</p>
          <div className="speech-people">
            {names.map((name, i) => (
              <div key={i} className="speech-person">
                <button
                  type="button"
                  className="secondary"
                  disabled={!people[i].sample}
                  onClick={() => { const s = people[i].sample!; play(s.start, Math.min(s.end + 0.2, s.start + 10)) }}
                  aria-label={t('labiia.transcription.listenTo', { name })}
                  title={t('labiia.transcription.listenTo', { name })}
                >
                  <Icon icon={faPlay} />
                </button>
                <input
                  type="text"
                  className={`speech-voice-${i % 6}`}
                  value={name}
                  maxLength={60}
                  aria-label={t('labiia.transcription.nameOf', { number: i + 1 })}
                  onChange={(e) => onNames(names.map((n, k) => (k === i ? e.target.value.replace(/[:\n]/g, '') : n)))}
                />
                <span className="ocr-note">{formatNumber(spoken > 0 ? people[i].seconds / spoken : 0, { style: 'percent' })}</span>
              </div>
            ))}
          </div>
        </fieldset>
      )}
      <div className="speech-player">
        <button
          type="button"
          className="secondary"
          onClick={() => (playing ? audio.current?.pause() : play(Math.max(0, time)))}
          aria-label={playing ? t('media.pause') : t('media.play')}
        >
          <Icon icon={playing ? faPause : faPlay} />
        </button>
        <span className="ocr-note">{t('labiia.transcription.reviewHint')}</span>
      </div>
      <div className="speech-lines" ref={list} role="list" aria-label={t('labiia.transcription.text')}>
        {lines.map((line, i) => (
          <div key={i} role="listitem" className={i === current ? 'is-current' : undefined} aria-current={i === current || undefined}>
            <button type="button" onClick={() => play(line.start)} title={t('viewer.jumpTo', { time: clockText(line.start) })}>{clockText(line.start)}</button>
            <span>
              {line.speaker !== null && line.speaker !== lines[i - 1]?.speaker && (
                <strong className={`speech-voice-${line.speaker % 6}`}>{names[line.speaker]}: </strong>
              )}
              {line.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
