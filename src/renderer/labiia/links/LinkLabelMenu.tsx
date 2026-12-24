/**
 * The menu at the label of a connection between two things that can be
 * related: a label typed freely, or a relation of the project.
 */
import { useEffect, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { MapConnection, MapElement } from '../../components/Analysis/RelationshipMap/types'
import { useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'
import { openCodeTool } from '../code-tools/store'
import { useLabiiaState } from '../state/store'
import { linkSentence } from './describe'
import { linkTypeName, linkTypeOf, linkTypes, updateLink } from './edit'
import {
  elementsById, endOfElement, linkShown, linksBetween, relabelConnection, relateConnection, showLink, unlinkConnection
} from './map-links'
import { NewTypeForm } from './NewTypeForm'
import './links.css'

interface Props {
  at: { x: number; y: number }
  connection: MapConnection
  elements: MapElement[]
  onChange: (connection: MapConnection) => void
  onClose: () => void
}

export function LinkLabelMenu({ at, connection, elements, onChange, onClose }: Props) {
  const { t } = useTranslation()
  const data = useLabiiaState((s) => s.data)
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const readOnly = !!lockedBy || newerFormat
  const position = useClampedMenuPosition(at)
  const [label, setLabel] = useState(connection.label)
  const [newType, setNewType] = useState(false)
  const [message, setMessage] = useState('')

  const byId = elementsById(elements)
  const shown = linkShown(connection, byId, data)
  const a = endOfElement(byId.get(connection.fromId))
  const b = endOfElement(byId.get(connection.toId))
  const between = !shown && a && b ? linksBetween(a, b, data) : []
  const directed = !!shown && linkTypeOf(shown.link.typeGuid, data)?.direction === 'directed'
  // The relations of a code or a case have their own panel; attributes don't.
  const panelOf = shown && [shown.link.from, shown.link.to].find((e) => e.kind !== 'category')

  useEffect(() => {
    const outside = (e: Event): void => {
      if (!(e.target as HTMLElement).closest('.labiia-links-menu')) onClose()
    }
    document.addEventListener('mousedown', outside, true)
    return () => document.removeEventListener('mousedown', outside, true)
  }, [onClose])

  useEffect(() => {
    position.ref.current?.querySelector<HTMLElement>('input, button:not(:disabled)')?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, [])

  const apply = (next: MapConnection | null): void => {
    if (!next) return setMessage(t('labiia.links.exists'))
    onChange(next)
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    // The map must not take Delete or the arrows while the menu is open;
    // Undo and the like still reach the program.
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation()
    if (e.key === 'Escape') return onClose()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('input, button:not(:disabled)')]
    const next = items.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
    e.preventDefault()
    items[(next + items.length) % items.length]?.focus()
  }

  const item = (key: string, text: string, run: () => void, opts: { current?: boolean; disabled?: boolean } = {}) => (
    <button
      key={key}
      type="button"
      role={opts.current === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={opts.current}
      className="context-menu-item"
      disabled={opts.disabled}
      onClick={run}
    >
      {opts.current ? '✓ ' : ''}{text}
    </button>
  )

  return createPortal(
    <div
      ref={position.ref}
      role="menu"
      aria-label={t('labiia.links.menuTitle')}
      className="context-menu labiia-links-menu"
      style={{ left: position.x, top: position.y }}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {shown ? (
        <div className="labiia-links-menu-head">{linkSentence(shown.link)}</div>
      ) : (
        <>
          <input
            type="text"
            value={label}
            aria-label={t('labiia.links.freeLabel')}
            placeholder={t('labiia.links.freeLabel')}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              apply(relabelConnection(connection, label))
            }}
          />
          {between.length > 0 && <div className="labiia-links-menu-head">{t('labiia.links.recorded')}</div>}
          {between.map((l) => item(l.guid, linkSentence(l), () => apply(showLink(connection, elements, l.guid))))}
        </>
      )}

      <div className="context-menu-separator" />
      <div className="labiia-links-menu-head">{t('labiia.links.projectRelation')}</div>
      {linkTypes(data).map((type) => item(
        type.guid, linkTypeName(type), () => apply(relateConnection(connection, elements, type.guid)),
        { current: shown ? shown.link.typeGuid === type.guid : undefined, disabled: readOnly }
      ))}
      {newType ? (
        <NewTypeForm
          onDone={(guid) => {
            setNewType(false)
            if (guid) apply(relateConnection(connection, elements, guid))
          }}
        />
      ) : (
        item('new', t('labiia.links.newTypeItem'), () => setNewType(true), { disabled: readOnly })
      )}

      {shown && (
        <>
          <div className="context-menu-separator" />
          {directed && item('invert', t('labiia.links.invert'), () => {
            const { link } = shown
            apply(updateLink(link.guid, { from: link.to, to: link.from }) ? showLink(connection, elements, link.guid) : null)
          }, { disabled: readOnly })}
          {panelOf && item('panel', t('labiia.links.openRelations'), () => { onClose(); openCodeTool('relations', panelOf.guid) })}
          {item('unlink', t('labiia.links.unlink'), () => apply(unlinkConnection(connection, elements)))}
        </>
      )}
      {message && <p role="alert" className="labiia-links-menu-head">{message}</p>}
    </div>,
    document.body
  )
}
