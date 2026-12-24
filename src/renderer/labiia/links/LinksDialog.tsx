/** The box of the dialogs about relations. */
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './links.css'

export function LinksDialog({ title, onClose, wide, children }: { title: ReactNode; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    return () => before?.focus?.()
  }, [])
  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed here never reach the panels or the map behind.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape' && !(e.target as HTMLElement).closest('.labiia-grid-columns, .labiia-grid input, select')) {
      e.stopPropagation()
      onClose()
    }
  }
  return createPortal(
    <div className="modal-overlay" onClick={(e) => e.stopPropagation()}>
      <div ref={box} tabIndex={-1} className={`modal labiia-links-dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}
