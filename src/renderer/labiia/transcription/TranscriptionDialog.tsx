/**
 * "Transcribe…": the language, the model and whom to tell apart; the model's
 * download the first time; the reading, which can go on in the corner while
 * the program is used; and a look at the result before it enters the project.
 * Closing the window (or the project) stops whatever is under way.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { currentLanguage, formatNumber } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { listNames } from '../cases/describe'
import { keepTabInside } from '../cases/speakers-modal'
import { speechApi, type SpeechStatus } from './api'
import { applyTranscript, destinationOf } from './apply'
import { sendSpeech, type Stretch } from './audio'
import { errorCode, errorText } from './errors'
import { toLines, toTranscript, type SpokenLine } from './lines'
import { estimate, fitsMemory, modelsFor, recommended, rememberPace, type SpeechModel } from './models'
import { SPEECH_LANGUAGES, type SpeakerChoice, type SpeechLanguage, type TranscriptionStage } from './protocol'
import { closeTranscription, mediaOf, useTranscription, type TranscriptionTarget } from './store'
import { clockText, lengthText, rangeText } from './time'
import { TranscriptionReview } from './TranscriptionReview'
import '../ocr/ocr.css'
import './transcription.css'

/** As it is written in the middle of a sentence. */
const languageName = (l: SpeechLanguage): string => new Intl.DisplayNames(currentLanguage(), { type: 'language' }).of(l) ?? l

type Stage = 'setup' | 'downloading' | 'running' | 'review'

const LANGUAGE_LABELS: Record<SpeechLanguage, string> = {
  pt: 'labiia.lexical.portuguese', es: 'labiia.lexical.spanish', en: 'labiia.lexical.english'
}
const MOST_SPEAKERS = 12

/** The language the program is in, when there is a model for it. */
function startingLanguage(): SpeechLanguage {
  const own = currentLanguage().split('-')[0]
  return SPEECH_LANGUAGES.find((l) => l === own) ?? 'en'
}

export function TranscriptionDialog({ target }: { target: TranscriptionTarget }) {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const recordings = useMemo(() => sources.filter(mediaOf), [sources])
  const aside = useTranscription((s) => s.aside)

  // Kept with the window's target: it closes when the recording it is about is deleted.
  const { sourceGuid } = target
  const setSourceGuid = (guid: string): void => useTranscription.setState({ target: { ...target, sourceGuid: guid } })
  const source = recordings.find((s) => s.guid === sourceGuid)
  const media = mediaOf(source)
  const [lengths, setLengths] = useState<Record<string, number>>({})
  const duration = media ? media.duration || lengths[sourceGuid] || 0 : 0

  const [stage, setStage] = useState<Stage>('setup')
  const [error, setError] = useState('')
  const [status, setStatus] = useState<SpeechStatus | null>(null)
  const [language, setLanguage] = useState<SpeechLanguage>(startingLanguage)
  /** Null until the person chooses one: the recommended one follows the language and the computer. */
  const [chosen, setChosen] = useState<string | null>(null)
  const [telling, setTelling] = useState<'none' | 'auto' | 'number'>('number')
  /** As typed: held to the limits only when it is used, or the 1 of 10 would become a 2. */
  const [typedPeople, setTypedPeople] = useState('2')
  const people = Math.max(2, Math.min(MOST_SPEAKERS, Math.round(Number(typedPeople)) || 2))
  const [download, setDownload] = useState({ received: 0, total: 0 })
  const [progress, setProgress] = useState<{ stage: 'sound' | TranscriptionStage; share: number; remaining: number | null }>({ stage: 'sound', share: 0, remaining: null })
  const [heard, setHeard] = useState('')
  const [lines, setLines] = useState<SpokenLine[]>([])
  const [names, setNames] = useState<string[]>([])
  const [lost, setLost] = useState<Stretch[]>([])

  const alive = useRef(true)
  const job = useRef<{ id: string; stopped: boolean } | null>(null)
  const downloading = useRef(false)
  const dialog = useRef<HTMLDivElement>(null)

  const refresh = (): Promise<void> => speechApi.status().then((s) => { if (alive.current) setStatus(s) }, (e) => { if (alive.current) setError(errorText(e, t)) })

  useEffect(() => {
    alive.current = true
    void refresh()
    return () => {
      alive.current = false
      if (downloading.current) void speechApi.cancelDownload().catch(() => {})
      if (job.current) {
        job.current.stopped = true
        void speechApi.cancel(job.current.id).catch(() => {})
      }
    }
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (aside) return
    const before = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [aside])
  useEffect(() => speechApi.onDownloadProgress(({ received, total }) => setDownload({ received, total })), [])
  useEffect(() => speechApi.onProgress((p) => {
    if (p.jobId !== job.current?.id) return
    setProgress({ stage: p.stage, share: p.progress, remaining: p.remaining ?? null })
    if (p.text) setHeard((h) => `${h} ${p.text}`.slice(-600))
  }), [])

  const models = modelsFor(language)
  const suggestion = recommended(language, status)
  const model = models.find((m) => m.id === chosen) ?? suggestion
  const stateOf = (m: SpeechModel) => status?.models.find((x) => x.id === m.id)
  const missing = stateOf(model)?.installed ? 0 : stateOf(model)?.download ?? 0
  const megabytes = (bytes: number): string => formatNumber(Math.ceil(bytes / 1_000_000))
  const speakers: SpeakerChoice = telling === 'number' ? people : telling
  const destination = source ? destinationOf(source.guid) : 'fill'
  const noSpace = missing > 0 && status?.computer?.free != null && status.computer.free < missing * 2.5

  const start = async (): Promise<void> => {
    if (!source || !media || !status) return
    setError('')
    if (missing > 0) {
      setDownload({ received: 0, total: missing })
      setStage('downloading')
      downloading.current = true
      try {
        await speechApi.download(model.id)
      } catch (e) {
        if (!alive.current) return
        setStage('setup')
        if (errorCode(e) !== 'cancelled') setError(errorText(e, t))
        return void refresh()
      } finally {
        downloading.current = false
      }
      if (!alive.current) return
      await refresh()
      if (!alive.current) return
    }

    const current = { id: crypto.randomUUID(), stopped: false }
    job.current = current
    setHeard('')
    setLost([])
    setProgress({ stage: 'sound', share: 0, remaining: null })
    setStage('running')
    try {
      const recording = await sendSpeech(
        await window.api.openMedia(media.handle),
        (samples, first) => speechApi.sendAudio(current.id, samples, first),
        { stopped: () => current.stopped, onLost: setLost, onProgress: (share) => { if (!current.stopped) setProgress({ stage: 'sound', share, remaining: null }) } }
      )
      if (current.stopped) throw new Error('speech-cancelled')
      setProgress({ stage: 'listening', share: 0, remaining: null })
      const result = await speechApi.run({ jobId: current.id, model: model.id, language, speakers })
      if (current.stopped) throw new Error('speech-cancelled')
      const read = toLines(result.blocks, result.turns)
      if (read.length === 0) throw new Error('speech-no-speech')
      rememberPace(model, recording, speakers, result.seconds)
      const voices = Math.max(-1, ...read.map((l) => l.speaker ?? -1)) + 1
      setLines(read)
      setNames(Array.from({ length: voices }, (_, i) => t('labiia.transcription.person', { number: i + 1 })))
      setStage('review')
    } catch (e) {
      void speechApi.cancel(current.id).catch(() => {})
      if (!alive.current) return
      if (!current.stopped && errorCode(e) !== 'cancelled') {
        setError(errorText(e, t))
        useTranscription.setState({ aside: false })
      }
      setStage('setup')
    } finally {
      if (job.current === current) job.current = null
    }
  }

  const cancel = (): void => {
    if (stage === 'downloading') void speechApi.cancelDownload().catch(() => {})
    else if (job.current) {
      job.current.stopped = true
      void speechApi.cancel(job.current.id).catch(() => {})
    }
    useTranscription.setState({ aside: false })
  }

  const remove = async (m: SpeechModel): Promise<void> => {
    const name = t(`labiia.transcription.size.${m.languages[language]!.size}`)
    if (!(await window.api.askConfirm(t('labiia.transcription.removeConfirm', { name, size: megabytes(stateOf(m)?.size ?? 0) }), t('labiia.transcription.remove')))) return
    try { await speechApi.remove(m.id) } catch (e) { setError(errorText(e, t)) }
    await refresh()
  }

  const discard = async (): Promise<void> => {
    if (await window.api.askConfirm(t('labiia.transcription.discardConfirm'), t('labiia.ocr.discard'))) closeTranscription()
  }

  const apply = (): void => {
    if (!source) return
    const called = names.map((n, i) => n.trim() || t('labiia.transcription.person', { number: i + 1 }))
    const label = `${t(LANGUAGE_LABELS[language])}, ${t(`labiia.transcription.size.${model.languages[language]!.size}`)} (${model.id})`
    if (applyTranscript(source.guid, toTranscript(lines, called), label, t)) closeTranscription()
  }

  const escape = (): void => {
    if (stage === 'setup') closeTranscription()
    else if (stage === 'review') void discard()
    else useTranscription.setState({ aside: true })
  }

  const share = stage === 'downloading' ? (download.total > 0 ? download.received / download.total : 0) : progress.share
  const doing = stage === 'downloading'
    ? t('labiia.transcription.downloading', { received: megabytes(download.received), total: megabytes(download.total) })
    : t(`labiia.transcription.stage.${progress.stage}`)
  const left = progress.remaining === null || stage !== 'running' ? null
    : progress.remaining < 60 ? t('labiia.ocr.timeUnderMinute') : t('labiia.transcription.timeLeft', { time: lengthText(progress.remaining, t) })

  if (aside && stage !== 'setup') {
    return (
      // All of it opens the window again; the button, whose click also gets here, is for the keyboard.
      <div className="speech-aside" role="status" onClick={() => useTranscription.setState({ aside: false })}>
        <strong>{source?.name}</strong>
        <span>{stage === 'review' ? t('labiia.transcription.ready') : left ?? doing}</span>
        {stage !== 'review' && <progress max={1} value={share} aria-label={doing} />}
        <button type="button" className={stage === 'review' ? 'primary' : 'secondary'}>
          {stage === 'review' ? t('labiia.transcription.check') : t('labiia.transcription.show')}
        </button>
      </div>
    )
  }

  return (
    <div className="modal-overlay">
      {media && duration === 0 && (
        // Only its length is wanted, for the estimate.
        <audio
          key={sourceGuid}
          src={window.api.mediaUrl(media.handle, media.mimeType)}
          preload="metadata"
          style={{ display: 'none' }}
          onLoadedMetadata={(e) => {
            const seconds = e.currentTarget.duration
            if (Number.isFinite(seconds)) setLengths((all) => ({ ...all, [sourceGuid]: seconds }))
          }}
        />
      )}
      <div
        ref={dialog}
        className={`modal labiia-ocr labiia-speech${stage === 'review' ? ' is-review' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="labiia-speech-title"
        tabIndex={-1}
        // The viewers' shortcuts must not act behind the window.
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') escape()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2 id="labiia-speech-title">{source && stage !== 'setup' ? t('labiia.transcription.titleOf', { name: source.name }) : t('labiia.transcription.title')}</h2>
        {error && <p className="ocr-error" role="alert">{error}</p>}

        {stage === 'setup' && recordings.length === 0 && <p>{t('labiia.transcription.noRecordings')}</p>}
        {stage === 'setup' && recordings.length > 0 && (
          <div className="ocr-setup">
            <div className="speech-fields">
              <label>
                <span>{t('labiia.transcription.recording')}</span>
                <select value={sourceGuid} onChange={(e) => setSourceGuid(e.target.value)}>
                  {recordings.map((s) => <option key={s.guid} value={s.guid}>{s.name}</option>)}
                </select>
              </label>
              <label>
                <span>{t('labiia.transcription.language')}</span>
                <select value={language} onChange={(e) => { setLanguage(e.target.value as SpeechLanguage); setChosen(null) }}>
                  {SPEECH_LANGUAGES.map((l) => <option key={l} value={l}>{t(LANGUAGE_LABELS[l])}</option>)}
                </select>
              </label>
            </div>

            <fieldset>
              <legend>{t('labiia.transcription.model')}</legend>
              {models.map((m) => {
                const { size, errors } = m.languages[language]!
                const state = stateOf(m)
                return (
                  <div key={m.id} className={`speech-model${m.id === model.id ? ' is-chosen' : ''}`}>
                    <label>
                      <input type="radio" name="speech-model" checked={m.id === model.id} onChange={() => setChosen(m.id)} />
                      <span>
                        <strong>{t(`labiia.transcription.size.${size}`)}</strong>
                        {status && m.id === suggestion.id && <span className="speech-badge">{t('labiia.transcription.recommended')}</span>}
                        <span className="speech-facts">
                          {[
                            t('labiia.transcription.errors', { count: errors }),
                            duration > 0 ? t('labiia.transcription.takes', { time: rangeText(estimate(m, duration, speakers, status?.computer ?? null), t) }) : '',
                            state?.installed ? t('labiia.transcription.installed') : state ? t('labiia.transcription.toDownload', { size: megabytes(state.download) }) : ''
                          ].filter(Boolean).join(' · ')}
                        </span>
                        {Object.keys(m.languages).length > 1 && <span className="speech-facts">{t('labiia.transcription.manyLanguages', { languages: listNames(SPEECH_LANGUAGES.filter((l) => m.languages[l]).map(languageName)) })}</span>}
                        {!m.punctuation && <span className="speech-facts">{t('labiia.transcription.noPunctuation')}</span>}
                        {m.nonCommercial && <span className="speech-facts">{t('labiia.transcription.nonCommercial')}</span>}
                        {!fitsMemory(m, status?.computer ?? null) && <span className="speech-facts is-warning">{t('labiia.transcription.littleMemory')}</span>}
                      </span>
                    </label>
                    {state?.installed && (
                      <button type="button" className="secondary" onClick={() => void remove(m)}>{t('labiia.transcription.remove')}</button>
                    )}
                  </div>
                )
              })}
              <p className="ocr-note">{t('labiia.transcription.errorsNote')}</p>
            </fieldset>

            <fieldset>
              <legend>{t('labiia.transcription.whoSpeaks')}</legend>
              <label className="ocr-check">
                <input type="radio" name="speech-people" checked={telling === 'number'} onChange={() => setTelling('number')} />
                <span>{t('labiia.transcription.tellNumber')}</span>
                <input
                  type="number"
                  min={2}
                  max={MOST_SPEAKERS}
                  value={typedPeople}
                  aria-label={t('labiia.transcription.howMany')}
                  onFocus={() => setTelling('number')}
                  onChange={(e) => setTypedPeople(e.target.value)}
                  onBlur={() => setTypedPeople(String(people))}
                />
              </label>
              <label className="ocr-check">
                <input type="radio" name="speech-people" checked={telling === 'auto'} onChange={() => setTelling('auto')} />
                <span>{t('labiia.transcription.tellApart')}</span>
              </label>
              <label className="ocr-check">
                <input type="radio" name="speech-people" checked={telling === 'none'} onChange={() => setTelling('none')} />
                <span>{t('labiia.transcription.tellNobody')}</span>
              </label>
            </fieldset>

            <p className="ocr-note">{t('labiia.transcription.local')}</p>
            {missing > 0 && <p className="ocr-consent">{t('labiia.transcription.downloadNeeded', { size: megabytes(missing) })}</p>}
            {noSpace && <p className="ocr-consent">{t('labiia.transcription.error.space')}</p>}
            {destination !== 'fill' && <p className="ocr-consent">{t(`labiia.transcription.destination.${destination}`)}</p>}
          </div>
        )}

        {(stage === 'downloading' || stage === 'running') && (
          <div>
            <p role="status">{doing}</p>
            <progress className="ocr-progress" max={1} value={share} aria-label={t('labiia.transcription.progress')} />
            {stage === 'running' && <p className="ocr-note">{left ?? t('labiia.ocr.timeUnknown')}</p>}
            {heard && <p className="speech-heard" aria-hidden="true">{heard}</p>}
            <p className="ocr-note">{t('labiia.transcription.goOnWorking')}</p>
          </div>
        )}

        {stage === 'review' && media && (
          <>
            <p className="ocr-warning">{t('labiia.transcription.reviewWarning')}</p>
            {lost.length > 0 && (
              <p className="ocr-warning">
                {t('labiia.transcription.unread', { places: lost.map((s) => (s.end > s.start ? `${clockText(s.start)}–${clockText(s.end)}` : clockText(s.start))).join(', ') })}
              </p>
            )}
            <TranscriptionReview lines={lines} names={names} announced={typeof speakers === 'number' ? speakers : null} onNames={setNames} media={media} />
          </>
        )}

        <div className="modal-actions">
          {stage === 'setup' && (
            <>
              <button type="button" className="secondary" onClick={closeTranscription}>{t('common.cancel')}</button>
              {recordings.length > 0 && (
                <button type="button" className="primary" disabled={!source || !status || noSpace} onClick={() => void start()}>
                  {missing > 0 ? t('labiia.transcription.downloadAndTranscribe') : t('labiia.transcription.transcribe')}
                </button>
              )}
            </>
          )}
          {(stage === 'downloading' || stage === 'running') && (
            <>
              <button type="button" className="secondary" onClick={cancel}>{t('common.cancel')}</button>
              <button type="button" className="primary" onClick={() => useTranscription.setState({ aside: true })}>{t('labiia.transcription.keepWorking')}</button>
            </>
          )}
          {stage === 'review' && (
            <>
              <button type="button" className="secondary" onClick={() => void discard()}>{t('labiia.ocr.discard')}</button>
              <button type="button" className="primary" onClick={apply}>
                {destination === 'beside' ? t('labiia.ocr.create') : t('labiia.transcription.use')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
