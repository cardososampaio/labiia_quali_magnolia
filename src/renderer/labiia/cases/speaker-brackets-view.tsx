/**
 * The names of who is speaking, beside the text, and the card a name opens.
 *
 * The names are decoration over the text: they are never part of a text
 * selection or of the offsets computed from the page (data-coding-overlay).
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import type { Code, PlainTextSelection, TextSource } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { tagValue } from '../attributes/subjects'
import { useLabiiaState } from '../state/store'
import { changeSpeech, setWholeDocuments } from './edit'
import { caseCodes, speakerTurns, useShowSpeakers, type SpeakerTurn } from './speaker-brackets'
import './speaker-brackets.css'

/** As wide as the longest name asks for, within bounds: a longer one is cut. */
export function speakerColumnWidth(turns: readonly SpeakerTurn[]): number {
  const longest = turns.reduce((n, t) => Math.max(n, t.name.length), 0)
  return Math.round(Math.min(132, Math.max(48, 12 + longest * 6.8)))
}

// ── The card of a case ────────────────────────────────────────────────

interface Target {
  codeGuid: string
  /** A speech (its passage), or the document that is the case's from
   *  beginning to end. */
  speech?: string
  sourceGuid?: string
  anchor: HTMLElement
}

export const useSpeakerCard = create<{ target: Target | null; open: (t: Target) => void; close: () => void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null })
}))

// ── A name ────────────────────────────────────────────────────────────

/** ↑ and ↓ go from one name to the next, so a long transcript is one stop
 *  of the Tab key and not two thousand. */
function walkNames(e: KeyboardEvent<HTMLButtonElement>): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  e.stopPropagation()
  const scope = e.currentTarget.closest('[data-speaker-scope]')
  const all = [...(scope?.querySelectorAll<HTMLButtonElement>('[data-speaker-chip]') ?? [])]
  all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
}

function Name({ name, color, tabbable = true, speech, codeGuid, sourceGuid, style }: {
  name: string
  color?: string
  tabbable?: boolean
  speech?: string
  codeGuid: string
  sourceGuid?: string
  style?: CSSProperties
}) {
  return (
    <button
      type="button"
      className="labiia-speaker-name"
      data-speaker-chip={speech ?? ''}
      tabIndex={tabbable ? 0 : -1}
      // A long name is cut; this says it whole. No translation here: a long
      // transcript has thousands of these.
      title={name}
      aria-haspopup="dialog"
      style={{ '--speaker': color || '#888', ...style } as CSSProperties}
      // The text under it keeps its selection and its caret.
      onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onMouseUp={(e) => e.stopPropagation()}
      onKeyDown={walkNames}
      onClick={(e) => {
        e.stopPropagation()
        useSpeakerCard.getState().open({ codeGuid, speech, sourceGuid, anchor: e.currentTarget })
      }}
    >
      {name}
    </button>
  )
}

/** The column beside one line of the text. */
export const SpeakerCell = memo(function SpeakerCell({ width, starts, along, first }: {
  width: number
  /** The speeches that begin on this line. */
  starts?: SpeakerTurn[]
  /** The speech this line is part of. */
  along?: SpeakerTurn
  /** The document's first speech: the one the Tab key reaches. */
  first?: string
}) {
  return (
    <div
      className="labiia-speaker-cell"
      data-coding-overlay="1"
      data-speaker-cell="1"
      contentEditable={false}
      style={{ width, borderInlineEndColor: along ? along.color || '#888' : 'transparent' }}
    >
      {starts?.map((turn) => (
        <Name key={turn.codingGuid} name={turn.name} color={turn.color} speech={turn.selectionGuid} codeGuid={turn.codeGuid} tabbable={turn.selectionGuid === first} />
      ))}
    </div>
  )
})

// ── Above the document ────────────────────────────────────────────────

/** The case this document is of from beginning to end, if any. */
function useOwners(sourceGuid: string): { guid: string; name: string; color?: string }[] {
  const codes = useCodeStore((s) => s.codes)
  const cases = useLabiiaState((s) => s.data.cases)
  return useMemo(() => {
    const byGuid = caseCodes(codes)
    return Object.values(cases).flatMap((c) => {
      const code = c.wholeSourceGuids.includes(sourceGuid) ? byGuid.get(c.codeGuid) : undefined
      return code ? [{ guid: code.guid, name: code.name, color: code.color }] : []
    })
  }, [sourceGuid, codes, cases])
}

/** "Show speakers", on documents someone is identified in. */
export function SpeakerToggle({ source, style }: { source: TextSource; style?: CSSProperties }) {
  const { t } = useTranslation()
  const show = useShowSpeakers((s) => s.show)
  const codes = useCodeStore((s) => s.codes)
  const owners = useOwners(source.guid)
  const speech = useMemo(() => {
    const cases = caseCodes(codes)
    return cases.size > 0 && source.selections.some((s) => s.codings.some((c) => cases.has(c.codeGuid)))
  }, [source.selections, codes])
  if (!speech && owners.length === 0) return null
  return (
    <button
      type="button"
      data-speaker-toggle="1"
      aria-pressed={show}
      title={t('labiia.cases.reader.showHint')}
      style={{ ...style, ...(show ? { border: '1px solid var(--accent)', color: 'var(--accent)' } : {}) }}
      onClick={() => useShowSpeakers.getState().set(!show)}
    >
      {t('labiia.cases.reader.show')}
    </button>
  )
}

export function WholeDocumentLine({ sourceGuid }: { sourceGuid: string }) {
  const { t } = useTranslation()
  const show = useShowSpeakers((s) => s.show)
  const owners = useOwners(sourceGuid)
  if (!show || owners.length === 0) return null
  return (
    <div className="labiia-whole-document" data-speaker-scope="1">
      <span>{t('labiia.cases.reader.wholeDocument')}</span>
      {owners.map((c) => <Name key={c.guid} name={c.name} color={c.color} codeGuid={c.guid} sourceGuid={sourceGuid} />)}
    </div>
  )
}

// ── Beside the pages of a PDF ─────────────────────────────────────────

/** Where a position of the PDF's drawn text is, from the top of `top`. */
function measure(content: HTMLElement, turns: readonly SpeakerTurn[], top: number): { turn: SpeakerTurn; top: number }[] {
  const spans = [...content.querySelectorAll<HTMLElement>('[data-cpoffset]')]
    .map((el) => ({ el, start: Number(el.dataset.cpoffset) }))
    .sort((a, b) => a.start - b.start)
  const out: { turn: SpeakerTurn; top: number }[] = []
  let below = 0
  for (const turn of turns) {
    let lo = 0
    let hi = spans.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (spans[mid].start <= turn.start) lo = mid + 1
      else hi = mid
    }
    // The last run starting at or before the speech holds its first character.
    const run = spans[Math.max(0, lo - 1)]
    if (!run) break
    const y = Math.max(below, run.el.getBoundingClientRect().top - top)
    out.push({ turn, top: y })
    below = y + 15
  }
  return out
}

/** The speakers of a PDF, in a column before its pages. `turns` are in the
 *  positions of the text as drawn. */
export function PdfSpeakerColumn({ contentRef, turns, width, ready }: {
  contentRef: RefObject<HTMLDivElement | null>
  turns: SpeakerTurn[]
  width: number
  ready: boolean
}) {
  const column = useRef<HTMLDivElement>(null)
  const [placed, setPlaced] = useState<{ turn: SpeakerTurn; top: number }[]>([])
  useEffect(() => {
    const content = contentRef.current
    if (!ready || !content) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (column.current) setPlaced(measure(content, turns, column.current.getBoundingClientRect().top))
      }, 150)
    }
    later()
    // A change of zoom moves every line.
    const observer = new ResizeObserver(later)
    observer.observe(content)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [contentRef, turns, ready])
  return (
    <div ref={column} className="labiia-speaker-pages" data-speaker-scope="1" data-coding-overlay="1" style={{ width }}>
      {placed.map(({ turn, top }, i) => (
        <Name key={turn.codingGuid} name={turn.name} color={turn.color} speech={turn.selectionGuid} codeGuid={turn.codeGuid} tabbable={i === 0}
          style={{ position: 'absolute', top, insetInlineEnd: 0, maxWidth: width }} />
      ))}
    </div>
  )
}

/** The speeches of a PDF in drawn positions, and the room their column takes. */
export function usePdfSpeakers(viewSelections: PlainTextSelection[], codes: Code[]): { turns: SpeakerTurn[]; width: number } {
  const show = useShowSpeakers((s) => s.show)
  return useMemo(() => {
    const turns = show ? speakerTurns(viewSelections, codes) : []
    return { turns, width: turns.length ? speakerColumnWidth(turns) : 0 }
  }, [show, viewSelections, codes])
}

// ── The card ──────────────────────────────────────────────────────────

/** Mounted once, by the document viewer. */
export function SpeakerCard() {
  const target = useSpeakerCard((s) => s.target)
  return target ? <Card key={`${target.speech ?? target.sourceGuid}:${target.codeGuid}`} target={target} /> : null
}

function Card({ target }: { target: Target }) {
  const { t } = useTranslation()
  const { codeGuid, speech, anchor } = target
  const codes = useCodeStore((s) => s.codes)
  const info = useLabiiaState((s) => s.data.cases[codeGuid])
  const tags = useTagStore((s) => s.tags)
  const categories = useTagStore((s) => s.categories)
  // The document of the passage is looked for only now that one was chosen.
  const sourceGuid = useDocumentStore((s) =>
    target.sourceGuid ?? s.sources.find((x) => x.selections.some((y) => y.guid === speech))?.guid)
  // Gone once the passage is no longer this case's (changed here, or undone).
  const holds = useDocumentStore((s) => speech === undefined ||
    !!s.sources.find((x) => x.guid === sourceGuid)?.selections.find((y) => y.guid === speech)?.codings.some((c) => c.codeGuid === codeGuid))
  const owns = speech !== undefined || !!info?.wholeSourceGuids.includes(sourceGuid ?? '')
  const cases = caseCodes(codes)
  const code = cases.get(codeGuid)
  const gone = !code || !sourceGuid || !holds || !owns
  const close = useSpeakerCard((s) => s.close)
  const box = useRef<HTMLDivElement>(null)
  const [to, setTo] = useState('')
  const [at, setAt] = useState<{ left: number; top: number }>()

  useEffect(() => { if (gone) close() }, [gone, close])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const from = anchor.getBoundingClientRect()
    setAt({
      left: Math.max(8, Math.min(from.left, window.innerWidth - el.offsetWidth - 8)),
      top: from.bottom + el.offsetHeight + 8 > window.innerHeight ? Math.max(8, from.top - el.offsetHeight - 4) : from.bottom + 4
    })
    el.focus()
  }, [anchor])
  useEffect(() => {
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', outside, true)
    return () => document.removeEventListener('mousedown', outside, true)
  }, [close])

  if (gone) return null
  const own = tags.filter((tag) => tag.memberCodeGuids?.includes(codeGuid))
  const named = categories.flatMap((category) => {
    const values = own.filter((tag) => tag.categoryGuid === category.guid).map(tagValue)
    return values.length ? [{ key: category.guid, name: category.name, value: values.join('; ') }] : []
  })
  const loose = own.filter((tag) => !categories.some((c) => c.guid === tag.categoryGuid))
  const done = () => { close(); anchor.focus() }
  const apply = () => {
    if (!to) return
    if (speech !== undefined) changeSpeech(sourceGuid, speech, to)
    else setWholeDocuments([sourceGuid], to)
    done()
  }
  const remove = () => {
    if (speech !== undefined) changeSpeech(sourceGuid, speech, null)
    else setWholeDocuments([sourceGuid], null)
    done()
  }

  return createPortal(
    <div
      ref={box}
      className="context-menu labiia-speaker-card"
      role="dialog"
      aria-label={code.name}
      tabIndex={-1}
      style={{ position: 'fixed', ...(at ?? { left: 0, top: 0, visibility: 'hidden' }) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done() } }}
    >
      <div className="labiia-speaker-card-name">
        <span className="color-pip" style={{ background: code.color || '#888' }} />
        <strong className="user-text">{code.name}</strong>
      </div>
      <dl>
        <dt>{t('labiia.cases.reader.role')}</dt>
        <dd>{t(info?.role === 'moderator' ? 'labiia.cases.reader.moderator' : 'labiia.cases.reader.participant')}</dd>
        {named.map((a) => (
          <div key={a.key} style={{ display: 'contents' }}>
            <dt className="user-text">{a.name}</dt>
            <dd className="user-text">{a.value}</dd>
          </div>
        ))}
      </dl>
      {loose.length > 0 && <div className="labiia-speaker-card-loose user-text">{loose.map((tag) => tag.name).join('; ')}</div>}
      {cases.size > 1 && (
        <div className="labiia-speaker-card-change">
          <select aria-label={t('labiia.cases.reader.changeTo')} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">{t('labiia.cases.reader.changeTo')}</option>
            {[...cases.values()].filter((c) => c.guid !== codeGuid).map((c) => <option key={c.guid} value={c.guid}>{c.name}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!to} onClick={apply}>{t('labiia.cases.reader.change')}</button>
        </div>
      )}
      <button type="button" className="secondary" onClick={remove}>
        {t(speech !== undefined ? 'labiia.cases.reader.removeSpeech' : 'labiia.cases.reader.removeWhole')}
      </button>
    </div>,
    document.body
  )
}
