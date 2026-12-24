/**
 * What can be done with one column, from its heading: order by it, filter by
 * it, hide it, and what the grid's owner adds. It looks and is worked like
 * the ribbon's menus: arrows, Home, End and Escape.
 */
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon, faArrowDown, faArrowUp, faCheck, faEyeOff, faListFilter, type IconComponent } from '../../components/Icon'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'

export interface HeadingAction {
  label: string
  icon: IconComponent
  run: () => void
}

export interface HeadingMenuProps {
  /** The column's name, which names the menu too. */
  name: string
  anchor: { x: number; y: number }
  order: 'ascending' | 'descending' | null
  canHide: boolean
  /** What the owner offers for this column, first in the menu. */
  action?: HeadingAction
  onOrder: (order: 'ascending' | 'descending' | null) => void
  onFilter: () => void
  onHide: () => void
  /** `refocus`: the keyboard goes back to the heading. */
  onClose: (refocus: boolean) => void
}

export function HeadingMenu({ name, anchor, order, canHide, action, onOrder, onFilter, onHide, onClose }: HeadingMenuProps) {
  const { t } = useTranslation()
  const { ref, x, y } = useClampedMenuPosition(anchor)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const items = (): HTMLButtonElement[] => [...(ref.current?.querySelectorAll('button') ?? [])]
    const onDown = (e: MouseEvent): void => { if (!ref.current?.contains(e.target as Node)) close.current(false) }
    // Captured, so Escape closes the menu and not the window around it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault()
        e.stopPropagation()
        close.current(true)
        return
      }
      const all = items()
      const at = all.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? at + 1
        : e.key === 'ArrowUp' ? at - 1
          : e.key === 'Home' ? 0
            : e.key === 'End' ? all.length - 1
              : null
      if (next === null || !all.length) return
      e.preventDefault()
      e.stopPropagation()
      all[(next + all.length) % all.length].focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    items()[0]?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [ref])

  /** The menu goes first: what runs may open a window that takes the keyboard. */
  const run = (what: () => void, refocus = true) => (): void => { onClose(refocus); what() }
  const item = (label: string, icon: IconComponent, what: () => void, refocus?: boolean, checked?: boolean) => (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      className="ribbon-menu-item labiia-heading-item"
      onClick={run(what, refocus)}
    >
      <Icon icon={icon} />
      <span>{label}</span>
      {checked && <Icon icon={faCheck} className="labiia-heading-checked" />}
    </button>
  )

  return createPortal(
    <div
      ref={ref}
      className="ribbon-menu labiia-heading-menu"
      role="menu"
      aria-label={t('labiia.tables.columnOptions', { column: name })}
      style={{ left: x, top: y }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
    >
      {action && (
        <>
          {item(action.label, action.icon, action.run, false)}
          <div className="ribbon-menu-separated" role="separator" />
        </>
      )}
      {item(t('labiia.tables.ascending'), faArrowUp, () => onOrder(order === 'ascending' ? null : 'ascending'), true, order === 'ascending')}
      {item(t('labiia.tables.descending'), faArrowDown, () => onOrder(order === 'descending' ? null : 'descending'), true, order === 'descending')}
      <div className="ribbon-menu-separated" role="separator" />
      {item(t('labiia.tables.filterColumn'), faListFilter, onFilter, false)}
      {canHide && item(t('labiia.tables.hideColumn'), faEyeOff, onHide, false)}
    </div>,
    document.body
  )
}
