/**
 * The card icons that mark evidence beside the text, the pages of a PDF or a
 * picture, and the button that shows or hides them.
 *
 * The icons are decoration over the text: they are never part of a text
 * selection or of the offsets computed from the page (data-coding-overlay).
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faClipboardList } from '../../components/Icon'
import type { Code, PlainTextSelection } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useLabiiaState } from '../state/store'
import { hasEvidence, recordLines, recordMarks, useRecordCard, useShowRecords, type RecordMark } from './reader-marks'
import './reader.css'

/** How wide the column beside the text is. */
export const RECORD_COLUMN = 18

type Hover = (range: { startCp: number; endCp: number } | null) => void

/** The evidence to mark in `selections`; none when the person hid it. */
export function useRecordMarks(sourceGuid: string | undefined, selections: readonly PlainTextSelection[], codes: Code[]): RecordMark[] {
  const show = useShowRecords((s) => s.show)
  const records = useLabiiaState((s) => s.data.records)
  return useMemo(
    () => (show && sourceGuid ? recordMarks(selections, codes, records, sourceGuid) : NONE),
    [show, sourceGuid, selections, codes, records]
  )
}
const NONE: RecordMark[] = []

/** The column beside the lines of a text, or nothing when it has no evidence. */
export function useRecordColumn(
  sourceGuid: string | undefined, selections: readonly PlainTextSelection[], codes: Code[], lineStarts: readonly number[]
) {
  const marks = useRecordMarks(sourceGuid, selections, codes)
  return useMemo(() => {
    const first = marks.find((m) => !m.region && m.end > m.start)
    return first ? { ...recordLines(marks, lineStarts), first: first.selectionGuid, sourceGuid: sourceGuid! } : null
  }, [marks, lineStarts, sourceGuid])
}

/** ↑ and ↓ go from one icon to the next, so that a long document is one stop
 *  of the Tab key and not two thousand. */
function walkMarks(e: KeyboardEvent<HTMLButtonElement>): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  e.stopPropagation()
  const scope = e.currentTarget.closest('.text-document, [data-record-scope]')
  const all = [...(scope?.querySelectorAll<HTMLButtonElement>('[data-record-chip]') ?? [])]
  all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
}

function Mark({ marks, sourceGuid, tabbable, onHover, style }: {
  marks: RecordMark[]
  sourceGuid: string
  tabbable: boolean
  onHover?: Hover
  style?: CSSProperties
}) {
  const names = marks.length === 1 ? marks[0].names : [...new Set(marks.map((m) => m.names))].join(', ')
  const over = () => onHover?.({ startCp: marks[0].start, endCp: marks[0].end })
  const out = () => onHover?.(null)
  return (
    <button
      type="button"
      className="labiia-record-mark"
      data-record-chip={marks[0].selectionGuid}
      tabIndex={tabbable ? 0 : -1}
      // The names of the types; the card says the rest. No translation here:
      // a long document has thousands of these.
      title={names}
      aria-label={names}
      aria-haspopup="dialog"
      style={{ '--record': marks[0].color, ...style } as CSSProperties}
      // The text under it keeps its selection and its caret.
      onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onMouseUp={(e) => e.stopPropagation()}
      onMouseEnter={over}
      onMouseLeave={out}
      onFocus={over}
      onBlur={out}
      onKeyDown={walkMarks}
      onClick={(e) => {
        e.stopPropagation()
        useRecordCard.getState().open({ sourceGuid, selectionGuids: marks.map((m) => m.selectionGuid), anchor: e.currentTarget })
      }}
    >
      <Icon icon={faClipboardList} size={12} />
      {marks.length > 1 && <span aria-hidden="true">{marks.length}</span>}
    </button>
  )
}

/** The column beside one line of the text. */
export const RecordCell = memo(function RecordCell({ starts, along, first, sourceGuid, onHover }: {
  /** The passages that begin on this line. */
  starts?: RecordMark[]
  /** A passage this line is part of. */
  along?: RecordMark
  /** The document's first: the one the Tab key reaches. */
  first: string
  sourceGuid: string
  onHover?: Hover
}) {
  return (
    <div
      className="labiia-record-cell"
      data-coding-overlay="1"
      contentEditable={false}
      style={{ width: RECORD_COLUMN, borderInlineEndColor: along ? along.color : 'transparent' }}
    >
      {starts && <Mark marks={starts} sourceGuid={sourceGuid} tabbable={starts[0].selectionGuid === first} onHover={onHover} />}
    </div>
  )
})

// ── Above the document ────────────────────────────────────────────────

/** "Show records", on documents that hold evidence. */
export function RecordToggle({ sourceGuid, style }: { sourceGuid: string; style?: CSSProperties }) {
  const { t } = useTranslation()
  const show = useShowRecords((s) => s.show)
  const codes = useCodeStore((s) => s.codes)
  const selections = useDocumentStore((s) => s.sources.find((x) => x.guid === sourceGuid)?.selections)
  const found = useMemo(() => !!selections && hasEvidence(selections, codes), [selections, codes])
  if (!found) return null
  return (
    <button
      type="button"
      data-record-toggle="1"
      aria-pressed={show}
      title={t('labiia.records.reader.showHint')}
      style={{ ...style, ...(show ? { border: '1px solid var(--accent)', color: 'var(--accent)' } : {}) }}
      onClick={() => useShowRecords.getState().set(!show)}
    >
      {t('labiia.records.reader.show')}
    </button>
  )
}

// ── Beside the pages of a PDF or a picture ────────────────────────────

/** How far down from `top` each passage or area is, on the drawn pages. */
function measure(content: HTMLElement, marks: readonly RecordMark[], top: number): { mark: RecordMark; top: number }[] {
  const spans = [...content.querySelectorAll<HTMLElement>('[data-cpoffset]')]
    .map((el) => ({ el, start: Number(el.dataset.cpoffset) }))
    .sort((a, b) => a.start - b.start)
  const out: { mark: RecordMark; top: number }[] = []
  for (const mark of marks) {
    let y: number
    if (mark.region) {
      const page = content.querySelector<HTMLElement>(`[data-pdf-page="${mark.region.page}"]`)
      if (!page) continue
      y = page.getBoundingClientRect().top - top + mark.region.y * (parseFloat(page.dataset.pdfScale || '1') || 1)
    } else {
      let lo = 0
      let hi = spans.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (spans[mid].start <= mark.start) lo = mid + 1
        else hi = mid
      }
      // The last run starting at or before the passage holds its first character.
      const run = spans[Math.max(0, lo - 1)]
      if (!run) continue
      y = run.el.getBoundingClientRect().top - top
    }
    out.push({ mark, top: y })
  }
  out.sort((a, b) => a.top - b.top)
  // Icons never cover one another.
  let below = 0
  for (const placed of out) {
    placed.top = Math.max(below, placed.top)
    below = placed.top + 16
  }
  return out
}

/** The evidence of a PDF or a picture, in a column before its pages. Text
 *  positions of `marks` are those of the text as drawn. */
export function PageRecordColumn({ sourceGuid, contentRef, marks, ready, onHover }: {
  sourceGuid: string
  contentRef: RefObject<HTMLDivElement | null>
  marks: RecordMark[]
  ready: boolean
  onHover?: (mark: RecordMark | null) => void
}) {
  const column = useRef<HTMLDivElement>(null)
  const [placed, setPlaced] = useState<{ mark: RecordMark; top: number }[]>([])
  useEffect(() => {
    const content = contentRef.current
    if (!ready || !content) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (column.current) setPlaced(measure(content, marks, column.current.getBoundingClientRect().top))
      }, 150)
    }
    later()
    // A change of zoom moves everything.
    const observer = new ResizeObserver(later)
    observer.observe(content)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [contentRef, marks, ready])
  if (marks.length === 0) return null
  return (
    <div ref={column} className="labiia-record-pages" data-record-scope="1" data-coding-overlay="1" style={{ width: RECORD_COLUMN }}>
      {placed.map(({ mark, top }, i) => (
        <Mark
          key={mark.selectionGuid}
          marks={[mark]}
          sourceGuid={sourceGuid}
          tabbable={i === 0}
          onHover={onHover && ((range) => onHover(range ? mark : null))}
          style={{ position: 'absolute', top, insetInlineEnd: 0 }}
        />
      ))}
    </div>
  )
}
