/** The modal window of the record screens. */
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './records.css'

export function RecordsDialog({ title, onClose, width = 420, children }: {
  title: string
  onClose: () => void
  width?: number
  children: ReactNode
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  // The keyboard goes into the dialog and back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!box.current?.contains(document.activeElement)) box.current?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [])
  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed in a dialog never reach the panels behind it.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return createPortal(
    <div className="modal-overlay labiia-records-overlay" data-keeps-selection onClick={(e) => e.stopPropagation()}>
      <div ref={box} tabIndex={-1} className="modal labiia-records-dialog" role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown} style={{ width }}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}

export function DialogButtons({ cancel, onCancel, label, danger, disabled, onConfirm }: {
  cancel: string
  onCancel: () => void
  label: string
  danger?: boolean
  disabled?: boolean
  onConfirm: () => void
}) {
  return (
    <div className="modal-actions">
      <button type="button" className="secondary" onClick={onCancel}>{cancel}</button>
      <button type="button" className={danger ? 'danger' : undefined} disabled={disabled} onClick={onConfirm}>{label}</button>
    </div>
  )
}
