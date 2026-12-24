/**
 * The page in small, to draw the area to be read on it: with the mouse, or
 * from the keyboard as on the viewers (Enter, arrows, Shift+arrows).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { areaKey, describeArea } from '../../utils/area-keys'
import type { Area, PageSource } from './pages'

interface Props {
  pageSource: PageSource
  page: number
  area: Area | null
  onChange: (area: Area | null) => void
}

interface Preview {
  page: number
  url: string
  /** Pixels on screen per unit of an area. */
  scale: number
  width: number
  height: number
}

const WIDTH = 520

export function AreaPicker({ pageSource, page, area, onChange }: Props) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [said, setSaid] = useState('')

  useEffect(() => {
    let dropped = false
    void Promise.all([pageSource.drawForShowing(page, WIDTH), pageSource.size(page)]).then(([drawn, size]) => {
      if (dropped) return
      const { canvas } = drawn
      setPreview({ page, url: canvas.toDataURL('image/png'), scale: canvas.width / size.width, width: canvas.width, height: canvas.height })
    }).catch(() => { if (!dropped) setPreview(null) })
    return () => { dropped = true }
  }, [pageSource, page])

  if (!preview || preview.page !== page) return <p className="ocr-note">{t('labiia.ocr.preparing')}</p>

  const at = (e: React.PointerEvent<HTMLElement>): { x: number; y: number } => {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(e.clientX - r.left, r.width)) / preview.scale,
      y: Math.max(0, Math.min(e.clientY - r.top, r.height)) / preview.scale
    }
  }
  const between = (a: { x: number; y: number }, b: { x: number; y: number }): Area => ({
    x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)),
    width: Math.round(Math.abs(a.x - b.x)), height: Math.round(Math.abs(a.y - b.y))
  })

  return (
    <div ref={box} className="ocr-picker">
      <p className="ocr-note" id="ocr-area-hint">{t('labiia.ocr.areaHint')}</p>
      <div
        className="ocr-picker-page"
        data-pdf-page={page}
        data-pdf-scale={preview.scale}
        style={{ width: preview.width, height: preview.height }}
        tabIndex={0}
        role="group"
        aria-label={t('labiia.ocr.areaLabel', { page })}
        aria-describedby="ocr-area-hint"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.focus()
          setDrag(at(e))
          onChange(null)
        }}
        onPointerMove={(e) => { if (drag) onChange(between(drag, at(e))) }}
        onPointerUp={(e) => {
          if (!drag) return
          const next = between(drag, at(e))
          setDrag(null)
          onChange(next.width >= 5 && next.height >= 5 ? next : null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && area) { e.stopPropagation(); onChange(null); return }
          const next = areaKey(e, box.current!, area ? { page, ...area } : null)
          if (!next) return
          e.preventDefault()
          onChange({ x: next.x, y: next.y, width: next.width, height: next.height })
          setSaid(describeArea(next, box.current!, t))
        }}
      >
        <img src={preview.url} width={preview.width} height={preview.height} alt="" draggable={false} />
        {area && (
          <span className="ocr-area" style={{ left: area.x * preview.scale, top: area.y * preview.scale, width: area.width * preview.scale, height: area.height * preview.scale }} />
        )}
      </div>
      <span aria-live="polite" className="ocr-hidden">{said}</span>
    </div>
  )
}
