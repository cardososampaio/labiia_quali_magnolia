/**
 * The card a passage's icon opens: the records it supports, whom each is
 * about and what it says, with the ways to open one or take the passage out.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Code, SurveyFormatData, SurveyRespondent, TextSource } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { codepointLength, codepointSlice } from '../../utils/unicode'
import type { ExtractionRecord, FieldDef, RecordType, SubjectRef } from '../state/model'
import { useLabiiaState } from '../state/store'
import { removeEvidence } from './edit'
import { evidenceIndex, supportedBy, type Supported } from './evidence-index'
import { passageText } from './evidence'
import { showValue } from './field-values'
import { useRecordCard, type RecordCardTarget } from './reader-marks'
import { openRecord } from './records-store'
import './reader.css'

/** Each list is gone through once, however many records name someone in it. */
function byKey<T extends object>(cache: WeakMap<readonly T[], Map<string, T>>, list: readonly T[], keyOf: (item: T) => string): Map<string, T> {
  let map = cache.get(list)
  if (!map) cache.set(list, (map = new Map(list.map((item) => [keyOf(item), item]))))
  return map
}

const sourceMaps = new WeakMap<readonly TextSource[], Map<string, TextSource>>()
const respondentMaps = new WeakMap<readonly SurveyRespondent[], Map<string, SurveyRespondent>>()
const codeMaps = new WeakMap<readonly Code[], Map<string, Code>>()

export function codeByGuid(codes: readonly Code[], guid: string): Code | undefined {
  let map = codeMaps.get(codes)
  if (!map) {
    map = new Map()
    const walk = (list: readonly Code[]) => { for (const c of list) { map!.set(c.guid, c); walk(c.children ?? []) } }
    walk(codes)
    codeMaps.set(codes, map)
  }
  return map.get(guid)
}

/** The name of whom or what a record is about; empty when it is gone. */
export function subjectName(about: SubjectRef | undefined, sources: readonly TextSource[], codes: Code[]): string {
  if (!about) return ''
  if (about.kind === 'case') return codeByGuid(codes, about.codeGuid)?.name ?? ''
  const source = byKey(sourceMaps, sources, (s) => s.guid).get(about.sourceGuid)
  if (!source) return ''
  if (about.kind === 'document') return source.name
  const survey = (source.formatData as SurveyFormatData | undefined)?.survey
  const name = about.kind === 'respondent'
    ? survey && byKey(respondentMaps, survey.respondents, (r) => r.id).get(about.id)?.displayName
    : survey?.questions.find((q) => q.id === about.id)?.text
  return name ? `${name} · ${source.name}` : source.name
}

/** The fields a record says something in, in the type's order. */
export function filledFields(record: ExtractionRecord, type: RecordType, language: string): { field: FieldDef; text: string }[] {
  return type.fields.flatMap((field) => {
    const text = showValue(field, record.values[field.guid], language)
    return text ? [{ field, text }] : []
  })
}

/** Mounted once, by the document viewer. */
export function RecordCard() {
  const target = useRecordCard((s) => s.target)
  return target ? <Card key={`${target.sourceGuid}:${target.selectionGuids.join()}`} target={target} /> : null
}

const EXCERPT = 90

function Card({ target }: { target: RecordCardTarget }) {
  const { t, i18n } = useTranslation()
  const { sourceGuid, selectionGuids, anchor } = target
  const close = useRecordCard((s) => s.close)
  const source = useDocumentStore((s) => s.sources.find((x) => x.guid === sourceGuid))
  const sources = useDocumentStore((s) => s.sources)
  const codes = useCodeStore((s) => s.codes)
  const records = useLabiiaState((s) => s.data.records)
  const types = useLabiiaState((s) => s.data.recordTypes)

  const passages = useMemo(() => {
    if (!source) return []
    const index = evidenceIndex(records)
    return selectionGuids.flatMap((guid) => {
      const selection = source.selections.find((s) => s.guid === guid)
      const found: Supported[] = selection ? supportedBy(index, source.guid, selection) : []
      return selection && found.length ? [{ selection, found }] : []
    })
  }, [source, records, selectionGuids])

  // Gone once nothing here is evidence any more (taken out here, or undone).
  useEffect(() => { if (passages.length === 0) close() }, [passages.length, close])

  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number }>()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const from = anchor.getBoundingClientRect()
    setAt({
      left: Math.max(8, Math.min(from.right + 6, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(from.top, window.innerHeight - el.offsetHeight - 8))
    })
  }, [anchor])
  // Only once it is placed and visible: a hidden element can't take the focus,
  // and without it Escape and the keyboard never reach the card.
  const placed = !!at
  useLayoutEffect(() => { if (placed) box.current?.focus() }, [placed])
  useEffect(() => {
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', outside, true)
    return () => document.removeEventListener('mousedown', outside, true)
  }, [close])

  if (passages.length === 0 || !source) return null
  const done = () => {
    close()
    if (anchor.isConnected) anchor.focus()
  }

  return createPortal(
    <div
      ref={box}
      className="labiia-record-card"
      role="dialog"
      aria-label={t('labiia.records.reader.cardTitle')}
      tabIndex={-1}
      style={{ position: 'fixed', ...(at ?? { left: 0, top: 0, visibility: 'hidden' }) }}
      onKeyDown={(e) => {
        // Keys typed here never reach the document behind.
        e.stopPropagation()
        if (e.key === 'Escape') done()
      }}
    >
      {passages.map(({ selection, found }) => {
        const words = passageText(source, selection)
        return (
          <section key={selection.guid}>
            {words && (
              <blockquote className="user-text">
                {codepointLength(words) > EXCERPT ? `${codepointSlice(words, 0, EXCERPT)}…` : words}
              </blockquote>
            )}
            {found.map(({ record, evidence }) => {
              const type = types.find((x) => x.guid === record.typeGuid)
              if (!type) return null
              const about = subjectName(record.about, sources, codes)
              const said = filledFields(record, type, i18n.language)
              return (
                <article key={record.guid}>
                  <header>
                    <span className="color-pip" style={{ background: codeByGuid(codes, type.codeGuid)?.color || '#888' }} />
                    <strong className="user-text">{type.name}</strong>
                  </header>
                  {about && <div className="labiia-record-card-about user-text">{t('labiia.records.reader.about', { name: about })}</div>}
                  {said.length === 0
                    ? <div className="labiia-record-card-about">{t('labiia.records.reader.noValues')}</div>
                    : (
                      <dl>
                        {said.map(({ field, text }) => (
                          <div key={field.guid} style={{ display: 'contents' }}>
                            <dt className="user-text">{field.name}</dt>
                            <dd className="user-text">{text}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  <div className="labiia-record-card-actions">
                    <button type="button" className="secondary" onClick={() => { close(); openRecord(record.guid) }}>
                      {t('labiia.records.reader.open')}
                    </button>
                    <button type="button" className="secondary" onClick={() => removeEvidence(record.guid, evidence.selectionGuid)}>
                      {t('labiia.records.reader.remove')}
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        )
      })}
    </div>,
    document.body
  )
}
