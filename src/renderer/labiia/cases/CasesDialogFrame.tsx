/** The window every dialog about cases is in. */
import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './cases-panel.css'

export function CasesDialogFrame({ title, onClose, width = 420, children }: { title: string; onClose: () => void; width?: number; children: ReactNode }) {
  const id = useId()
  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed in a dialog never reach the panels behind it.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return createPortal(
    <div className="modal-overlay" onClick={(e) => e.stopPropagation()}>
      <div className="modal labiia-cases-dialog" role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown} style={{ width }}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}
