/**
 * "Cases ▾", beside a Group-by zone: a column per case, or per value of a
 * characteristic of cases. The same can be had by dragging cases or a
 * characteristic there; this is the way that needs no mouse.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon, faChevronDown } from '../../components/Icon'
import type { GroupByEntry } from '../../components/Analysis/group-by'
import type { AnalysisInitData } from '../../models/types'
import { caseCategories } from './group-choices'

export function CaseGroupByButton({ data, onPick, rows }: {
  data: Pick<AnalysisInitData, 'labiia' | 'tags' | 'categories'>
  onPick: (entry: GroupByEntry) => void
  /** In the Framework Matrix the choice adds rows. */
  rows?: boolean
}): JSX.Element | null {
  const { t } = useTranslation()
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

  if (!data.labiia?.cases.length) return null

  const toggle = (): void => {
    if (open) { close(); return }
    const r = buttonRef.current!.getBoundingClientRect()
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 268)), top: r.bottom + 4 })
  }
  const name = t(rows ? 'labiia.cases.matrix.button' : 'labiia.cases.groupBy.button')
  const choices: { key: string; label: string; hint: string; entry: GroupByEntry }[] = [
    { key: 'cases', label: t('labiia.cases.title'), hint: t(rows ? 'labiia.cases.matrix.eachHint' : 'labiia.cases.groupBy.eachHint'), entry: { kind: 'cases' } },
    ...caseCategories(data).map((c) => ({
      key: c.guid,
      label: c.name,
      hint: t(rows ? 'labiia.cases.matrix.valueHint' : 'labiia.cases.groupBy.valueHint'),
      entry: { kind: 'caseCategory' as const, categoryGuid: c.guid, name: c.name }
    }))
  ]

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="secondary"
        style={{ fontSize: 11, padding: '1px 8px' }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={name}
        title={name}
        onClick={toggle}
      >
        {t('labiia.cases.title')} <Icon icon={faChevronDown} style={{ fontSize: 9 }} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="ribbon-menu" role="menu" aria-label={name} style={{ ...pos, width: 260, maxHeight: `calc(100vh - ${pos.top + 8}px)`, overflowY: 'auto', zIndex: 10000 }}>
          {choices.map((c) => (
            <button key={c.key} type="button" role="menuitem" className="ribbon-menu-item" onClick={() => { close(true); onPick(c.entry) }}>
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
