/**
 * Checking the recognised text: each page's image beside its text, which can
 * be corrected, with the words the reading was unsure of marked in both.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { shiftMarks, type Mark } from './assemble'
import type { RecognizedPage } from './create'
import type { Area, PageSource } from './pages'
import { turnCanvas } from './turn'

export interface ReviewPage extends RecognizedPage {
  marks: Mark[]
  /** The person changed the text. */
  edited?: boolean
}

interface Props {
  pageSource: PageSource
  pages: ReviewPage[]
  /** The area that was read, when only an area was. */
  area?: Area
  onChange: (pages: ReviewPage[]) => void
  language: string
}

/** The text again, behind the box it is typed in, to colour the marked words. */
function highlighted(text: string, marks: Mark[], current: number): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let at = 0
  marks.forEach((m, i) => {
    out.push(text.slice(at, m.start), <mark key={i} data-mark={i} className={i === current ? 'is-current' : undefined}>{text.slice(m.start, m.end)}</mark>)
    at = m.end
  })
  // A last line break takes room in a text box and none in a block.
  out.push(text.slice(at), '\n ')
  return out
}

export function OcrReview({ pageSource, pages, area, onChange, language }: Props) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [current, setCurrent] = useState(-1)
  const [image, setImage] = useState<{ page: number; url: string } | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLDivElement>(null)
  const page = pages[Math.min(index, pages.length - 1)]
  const number = page.page

  const { turn } = page
  // One image at a time: a long document never holds them all.
  useEffect(() => {
    let dropped = false
    void pageSource.drawForShowing(number, 1000, area).then(({ canvas }) => {
      if (!dropped) setImage({ page: number, url: turnCanvas(canvas, turn).toDataURL('image/png') })
    }).catch(() => { if (!dropped) setImage(null) })
    return () => { dropped = true }
  }, [pageSource, number, area, turn])

  const update = (patch: Partial<ReviewPage>): void =>
    onChange(pages.map((p) => (p.page === number ? { ...p, ...patch } : p)))
  const go = (next: number): void => {
    setIndex(Math.max(0, Math.min(pages.length - 1, next)))
    setCurrent(-1)
  }
  const scrollBehind = (): void => {
    if (backdrop.current && editor.current) backdrop.current.scrollTop = editor.current.scrollTop
  }
  const nextDoubtful = (): void => {
    const box = editor.current
    if (!box || page.marks.length === 0) return
    const after = page.marks.findIndex((m) => m.start >= box.selectionEnd)
    const found = after < 0 ? 0 : after
    const mark = page.marks[found]
    setCurrent(found)
    box.focus()
    box.setSelectionRange(mark.start, mark.end)
    const behind = backdrop.current?.querySelector<HTMLElement>(`[data-mark="${found}"]`)
    if (behind) box.scrollTop = Math.max(0, behind.offsetTop - box.clientHeight / 2)
    scrollBehind()
    const pictured = picture.current?.querySelector<HTMLElement>(`[data-mark="${found}"]`)
    pictured?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  const checked = pages.filter((p) => p.checked).length
  return (
    <>
      <p className="ocr-warning" role="note">{t('labiia.ocr.missingWarning')}</p>
      <div className="ocr-pagebar">
        <button type="button" className="secondary" disabled={index === 0} onClick={() => go(index - 1)}>{t('labiia.ocr.previousPage')}</button>
        <select value={index} aria-label={t('labiia.ocr.pageList')} onChange={(e) => go(Number(e.target.value))}>
          {pages.map((p, i) => (
            <option key={p.page} value={i}>
              {t(p.checked ? 'labiia.ocr.pageChecked' : 'labiia.ocr.pageUnchecked', { page: p.page })}
            </option>
          ))}
        </select>
        <button type="button" className="secondary" disabled={index >= pages.length - 1} onClick={() => go(index + 1)}>{t('labiia.ocr.nextPage')}</button>
        <span className="ocr-note">{t('labiia.ocr.checkedCount', { checked, total: pages.length })}</span>
        <button type="button" className="secondary" disabled={page.marks.length === 0} onClick={nextDoubtful}>
          {t('labiia.ocr.nextDoubtful', { count: page.marks.length })}
        </button>
      </div>
      <div className="ocr-columns">
        <div className="ocr-picture" ref={picture} tabIndex={0} role="group" aria-label={t('labiia.ocr.pageImage', { page: number })}>
          {image?.page === number ? (
            <div className="ocr-picture-page">
              <img src={image.url} alt={t('labiia.ocr.pageImage', { page: number })} />
              {page.marks.map((m, i) => m.boxes.map(([left, top, width, height], j) => (
                <span key={`${i}-${j}`} data-mark={i} aria-hidden="true" className={`ocr-box${i === current ? ' is-current' : ''}`}
                  style={{ left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }} />
              )))}
            </div>
          ) : <p className="ocr-note">{t('labiia.ocr.preparing')}</p>}
        </div>
        <div className="ocr-editor">
          <div className="ocr-backdrop" ref={backdrop} aria-hidden="true">{highlighted(page.text, page.marks, current)}</div>
          <textarea
            key={number}
            ref={editor}
            value={page.text}
            lang={language}
            spellCheck
            aria-label={t('labiia.ocr.pageText', { page: number })}
            placeholder={t('labiia.ocr.emptyPage')}
            onScroll={scrollBehind}
            onChange={(e) => {
              setCurrent(-1)
              update({ text: e.target.value, edited: true, marks: shiftMarks(page.marks, page.text, e.target.value) })
            }}
          />
        </div>
      </div>
      <label className="ocr-check">
        <input type="checkbox" checked={page.checked} onChange={(e) => update({ checked: e.target.checked })} />
        <span>{t('labiia.ocr.markChecked')}</span>
      </label>
    </>
  )
}
