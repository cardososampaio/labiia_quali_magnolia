/**
 * "Who speaks in this text": one row for each speaker, saying whose speech it
 * is (a case of the project, a new one, or nobody's). It serves any text and
 * the transcriptions of recordings. `SpeakersHost` is what the main window
 * mounts: this dialog, the notices around it and the choice of whose whole
 * documents are.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faPause, faPlay } from '../../components/Icon'
import { useDocumentStore } from '../../stores/document-store'
import type { TextSource } from '../../models/types'
import type { CaseRole } from '../state/model'
import { findSpeakers, type FoundSpeaker } from './detect'
import { projectCases } from './edit'
import { acceptOffer, applySpeakers, closeSpeakers, forgetMissing, nextDocument, offerImported } from './speakers-actions'
import { fieldStyle, noteStyle, useModal } from './speakers-modal'
import { existingCase, planSpeakers, sampleOf, sampleTimes, startingRows, type SpeakerRow, type Target } from './speakers-model'
import { useSpeakers, type SpeakersRequest } from './speakers-store'
import { WholeDocumentsDialog } from './speakers-whole-dialog'

/** Seconds of the recording a sample plays. */
const CLIP_SECONDS = 5
/** A pause without new documents ends an import. */
const IMPORT_SETTLES_MS = 600

export function SpeakersHost() {
  const added = useSpeakers((s) => s.added)
  const head = useSpeakers((s) => s.queue[0])
  const whole = useSpeakers((s) => s.whole)
  const sources = useDocumentStore((s) => s.sources)

  useEffect(() => {
    if (added.length === 0) return
    const timer = setTimeout(() => {
      useSpeakers.setState({ added: [] })
      void offerImported(added)
    }, IMPORT_SETTLES_MS)
    return () => clearTimeout(timer)
  }, [added])
  useEffect(() => forgetMissing(), [sources])

  return (
    <>
      <SpeakersNotices />
      {head && <SpeakersStep key={head.id} request={head} />}
      {whole && <WholeDocumentsDialog sourceGuids={whole} />}
    </>
  )
}

/** One document of the sequence, read for its speakers as it is now. */
function SpeakersStep({ request }: { request: SpeakersRequest }) {
  const source = useDocumentStore((s) => s.sources.find((x) => x.guid === request.sourceGuid))
  const content = useDocumentStore((s) => s.sourceContents[request.sourceGuid] ?? '')
  const speakers = useMemo(
    () => (request.named?.content === content ? request.named.speakers : findSpeakers(content)?.speakers ?? []),
    [request, content]
  )
  const nothing = !source || speakers.length === 0
  useEffect(() => { if (nothing) nextDocument() }, [nothing])
  if (nothing) return null
  // Choices start over when the text changes under them.
  return <SpeakersDialog key={content.length} request={request} source={source} content={content} speakers={speakers} />
}

interface DialogProps {
  request: SpeakersRequest
  source: TextSource
  content: string
  speakers: FoundSpeaker[]
}

function SpeakersDialog({ request, source, content, speakers }: DialogProps) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.cases.speakers.${key}`, params ?? {})
  const total = useSpeakers((s) => s.total)
  const left = useSpeakers((s) => s.queue.length)
  // As the project is when the dialog opens: cases made earlier in a sequence are suggested.
  const [cases] = useState(projectCases)
  const [rows, setRows] = useState(() => startingRows(speakers, cases))
  const modal = useModal(closeSpeakers)
  const inSequence = total > 1

  const media = source.sourceType === 'audio' || source.sourceType === 'video'
  const format = source.formatData as { audioFilePath?: string; videoFilePath?: string; mimeType?: string; lineTimes?: Record<string, number> } | undefined
  const handle = media ? (source.sourceType === 'video' ? format?.videoFilePath : format?.audioFilePath) : undefined
  const samples = useMemo(
    () => request.named?.samples ?? (media ? sampleTimes(content, speakers, format?.lineTimes) : {}),
    [request, media, content, speakers, format?.lineTimes]
  )
  const sample = useSample(handle, format?.mimeType || (source.sourceType === 'video' ? 'video/mp4' : 'audio/mpeg'))
  const firsts = useMemo(() => new Map(speakers.map((s) => [s.label, sampleOf(content, s)])), [content, speakers])

  const plan = planSpeakers(rows, cases)
  const change = (i: number, patch: Partial<SpeakerRow>): void => setRows((all) => all.map((r, at) => (at === i ? { ...r, ...patch } : r)))
  const choose = (i: number, value: string): void => {
    const target: Target = value === 'new' || value === 'ignore' ? { kind: value } : { kind: 'case', guid: value }
    const role = target.kind === 'case' ? cases.find((c) => c.codeGuid === target.guid)?.role : undefined
    change(i, { target, role: role ?? rows[i].speaker.role })
  }
  const turns = tt('turns', { count: plan.turns })
  const applyText = plan.newCases > 0
    ? tt('applyNew', { cases: tt('cases', { count: plan.newCases }), turns })
    : tt('apply', { turns })
  const ready = plan.turns > 0 && !plan.unnamed

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="labiia-speakers-title" {...modal} style={dialogStyle}>
        <h2 id="labiia-speakers-title" style={{ margin: 0 }}>{tt('title')}</h2>
        <p style={noteStyle}>
          {inSequence && <strong style={{ marginInlineEnd: 8 }}>{tt('position', { position: total - left + 1, total })}</strong>}
          <span>{source.name}</span>
        </p>
        <p style={noteStyle}>{tt('intro', { count: speakers.length })}</p>

        <div style={listStyle}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th scope="col" style={headStyle}>{tt('speaker')}</th>
                <th scope="col" style={headStyle}>{tt('role')}</th>
                <th scope="col" style={headStyle}>{tt('belongsTo')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const { label } = row.speaker
                const ignored = row.target.kind === 'ignore'
                const known = row.target.kind === 'new' ? existingCase(row, cases) : undefined
                return (
                  <tr key={label} style={ignored ? { opacity: 0.55 } : undefined}>
                    <th scope="row" style={{ ...cellStyle, textAlign: 'start', fontWeight: 400, width: '45%' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                        {handle && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={!samples[label]}
                            onClick={() => sample.toggle(label, samples[label])}
                            aria-label={sample.playing === label ? t('media.pause') : tt('play', { label })}
                            title={sample.playing === label ? t('media.pause') : tt('play', { label })}
                            style={{ padding: '2px 8px', flexShrink: 0 }}
                          >
                            <Icon icon={sample.playing === label ? faPause : faPlay} />
                          </button>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <strong>{label}</strong>
                          <span style={{ color: 'var(--text-muted)', marginInlineStart: 8 }}>{tt('turns', { count: row.speaker.turns.length })}</span>
                          <div style={sampleStyle}>{firsts.get(label)}</div>
                        </div>
                      </div>
                    </th>
                    <td style={cellStyle}>
                      <select
                        style={fieldStyle}
                        value={row.role}
                        disabled={ignored}
                        aria-label={tt('roleOf', { label })}
                        onChange={(e) => change(i, { role: e.target.value as CaseRole })}
                        {...(i === 0 ? { 'data-first': true } : {})}
                      >
                        <option value="participant">{tt('participant')}</option>
                        <option value="moderator">{tt('moderator')}</option>
                      </select>
                    </td>
                    <td style={cellStyle}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <select
                          style={fieldStyle}
                          value={row.target.kind === 'case' ? row.target.guid : row.target.kind}
                          aria-label={tt('caseOf', { label })}
                          onChange={(e) => choose(i, e.target.value)}
                        >
                          <option value="new">{tt('newCase')}</option>
                          <option value="ignore">{tt('ignore')}</option>
                          {cases.length > 0 && (
                            <optgroup label={t('labiia.cases.title')}>
                              {cases.map((c) => <option key={c.codeGuid} value={c.codeGuid}>{c.name}</option>)}
                            </optgroup>
                          )}
                        </select>
                        {row.target.kind === 'new' && (
                          <input
                            style={fieldStyle}
                            value={row.name}
                            aria-label={tt('nameOf', { label })}
                            aria-invalid={!row.name.trim()}
                            onChange={(e) => change(i, { name: e.target.value })}
                          />
                        )}
                        {known && <span style={{ color: 'var(--text-muted)' }}>{tt('alreadyExists', { name: known.name })}</span>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div role="status" style={{ maxHeight: '12vh', overflowY: 'auto' }}>
          {plan.together.map((c) => (
            <p key={c.name} style={noteStyle}>{tt('together', { labels: c.labels.join(', '), name: c.name })}</p>
          ))}
          {plan.unnamed && <p className="labiia-table-notice">{tt('unnamed')}</p>}
        </div>

        <div className="modal-actions">
          <button type="button" className="secondary" onClick={closeSpeakers}>{t('common.cancel')}</button>
          {inSequence && <button type="button" className="secondary" onClick={nextDocument}>{t('common.skip')}</button>}
          <button type="button" disabled={!ready} onClick={() => applySpeakers(source.guid, plan.choices)}>{applyText}</button>
        </div>
        {sample.element}
      </div>
    </div>
  )
}

/** A few seconds of a recording, one sample at a time. */
function useSample(handle: string | undefined, mimeType: string) {
  const audio = useRef<HTMLAudioElement>(null)
  const stopAt = useRef(Infinity)
  const [playing, setPlaying] = useState<string | null>(null)
  // Streamed, so a long recording isn't loaded whole for a few clips.
  const url = useMemo(() => (handle ? window.api.mediaUrl(handle, mimeType) : ''), [handle, mimeType])
  const toggle = (id: string, at: { start: number; end: number }): void => {
    const a = audio.current
    if (!a) return
    if (playing === id && !a.paused) return a.pause()
    stopAt.current = at.end > at.start ? Math.min(at.start + CLIP_SECONDS, at.end) : at.start + CLIP_SECONDS
    const start = (): void => {
      a.currentTime = Math.max(0, at.start)
      a.play().then(() => setPlaying(id), () => setPlaying(null))
    }
    if (a.readyState < 1) a.addEventListener('loadedmetadata', start, { once: true })
    else start()
  }
  const element = url ? (
    <audio
      ref={audio}
      src={url}
      onTimeUpdate={(e) => {
        if (e.currentTarget.currentTime < stopAt.current) return
        stopAt.current = Infinity
        e.currentTarget.pause()
      }}
      onPause={() => setPlaying(null)}
      onEnded={() => setPlaying(null)}
      style={{ display: 'none' }}
    />
  ) : null
  return { playing, toggle, element }
}

/** Notices in the corner, which don't stop the work: conversations among the
 *  documents just imported, and what was marked. */
function SpeakersNotices() {
  const { t } = useTranslation()
  const offer = useSpeakers((s) => s.offer)
  const done = useSpeakers((s) => s.done)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => useSpeakers.setState({ done: null }), 7000)
    return () => clearTimeout(timer)
  }, [done])
  return (
    <div style={noticesStyle} role="status">
      {offer && (
        <div style={noticeStyle}>
          <span>{t('labiia.cases.speakers.offer', { found: offer.sourceGuids.length, count: offer.imported })}</span>
          <span style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="secondary" onClick={() => useSpeakers.setState({ offer: null })}>{t('labiia.cases.speakers.dismiss')}</button>
            <button type="button" onClick={acceptOffer}>{t('labiia.cases.speakers.see')}</button>
          </span>
        </div>
      )}
      {done && (
        <div style={noticeStyle}>
          {t('labiia.cases.speakers.done', { count: done.turns, cases: t('labiia.cases.speakers.cases', { count: done.cases }) })}
        </div>
      )}
    </div>
  )
}

const dialogStyle: CSSProperties = {
  width: 820, maxWidth: '94vw', maxHeight: '86vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', fontSize: 12
}
const listStyle: CSSProperties = {
  flex: 1, minHeight: 80, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', margin: '6px 0'
}
const headStyle: CSSProperties = {
  position: 'sticky', top: 0, background: 'var(--bg-secondary)', textAlign: 'start', padding: '6px 8px',
  borderBottom: '1px solid var(--border-color)', fontWeight: 600, zIndex: 1
}
const cellStyle: CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--border-color)', verticalAlign: 'top' }
const sampleStyle: CSSProperties = {
  color: 'var(--text-muted)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere'
}
const noticesStyle: CSSProperties = {
  position: 'fixed', insetInlineEnd: 16, bottom: 36, zIndex: 940, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 360, fontSize: 12
}
const noticeStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', background: 'var(--bg-secondary)', color: 'var(--text-primary)',
  border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
}
