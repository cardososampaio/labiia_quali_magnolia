/** What the dialogs of speakers share: focus that goes in, stays in and comes back. */
import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab inside `box`: past the last control it returns to the first. */
export function keepTabInside(e: KeyboardEvent, box: HTMLElement | null): void {
  if (e.key !== 'Tab') return
  const inside = [...(box?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
  const edge = e.shiftKey ? inside[0] : inside[inside.length - 1]
  if (inside.length && (document.activeElement === edge || !box?.contains(document.activeElement))) {
    e.preventDefault()
    inside[e.shiftKey ? inside.length - 1 : 0].focus()
  }
}

export function useModal(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const box = ref.current
    const first = box?.querySelector<HTMLElement>('[data-first]') ?? box?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [])
  const onKeyDown = (e: KeyboardEvent): void => {
    // The window's shortcuts are not for while a dialog is open.
    e.stopPropagation()
    if (e.key === 'Escape') return onClose()
    keepTabInside(e, ref.current)
  }
  return { ref, onKeyDown, tabIndex: -1 }
}

export const fieldStyle: CSSProperties = {
  fontSize: 12, padding: '3px 6px', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)',
  background: 'var(--bg-input)', color: 'var(--text-primary)', minWidth: 0
}
export const noteStyle: CSSProperties = { margin: '4px 0', color: 'var(--text-muted)' }
