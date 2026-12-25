/**
 * A button with a menu of what can be done with the project's cases, for the
 * keyboard as for the mouse.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, faChevronDown } from '../../components/Icon'

export interface CasesChoice { key: string; label: string; hint: string; pick: () => void }

export function CasesMenuButton({ label, title, choices }: { label: string; title: string; choices: CasesChoice[] }): JSX.Element {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = pos !== null

  const close = (refocus = false): void => {
    setPos(null)
    if (refocus) buttonRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close()
    }
    // Captured, so Escape closes the menu and not what is around it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return }
      if (e.key === 'Tab') { close(true); return }
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      const at = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? at + 1
        : e.key === 'ArrowUp' ? at - 1
          : e.key === 'Home' ? 0
            : e.key === 'End' ? items.length - 1
              : null
      if (next === null || !items.length) return
      e.preventDefault()
      e.stopPropagation()
      items[(next + items.length) % items.length].focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus())
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const toggle = (): void => {
    if (open) { close(); return }
    const r = buttonRef.current!.getBoundingClientRect()
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 268)), top: r.bottom + 4 })
  }
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="secondary"
        style={{ fontSize: 11, padding: '1px 8px' }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={title}
        title={title}
        onClick={toggle}
      >
        {label} <Icon icon={faChevronDown} style={{ fontSize: 9 }} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="ribbon-menu" role="menu" aria-label={title} style={{ ...pos, width: 260, maxHeight: `calc(100vh - ${pos.top + 8}px)`, overflowY: 'auto', zIndex: 10000 }}>
          {choices.map((c) => (
            <button key={c.key} type="button" role="menuitem" className="ribbon-menu-item" onClick={() => { close(true); c.pick() }}>
              <span className="ribbon-menu-text">
                <span className="ribbon-menu-label">{c.label}</span>
                <span className="ribbon-menu-hint">{c.hint}</span>
              </span>
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  )
}
