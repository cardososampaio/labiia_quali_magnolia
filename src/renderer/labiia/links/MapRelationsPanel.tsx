/**
 * Bringing the project's relations to a map: all that join what is already
 * there, or one at a time from a list, by dragging or inserting.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MapConnection, MapElement } from '../../components/Analysis/RelationshipMap/types'
import { foldForSearch } from '../../utils/apply-coding'
import { Icon, faXmark } from '../../components/Icon'
import type { Link } from '../state/model'
import { useLabiiaState } from '../state/store'
import { linkSentence } from './describe'
import { linksToBring } from './map-links'
import './links.css'

/** A relation being dragged: `{ guid }`. */
export const LINK_DRAG_TYPE = 'application/x-labiia-link'

const MOST_LISTED = 100

interface Props {
  elements: MapElement[]
  connections: MapConnection[]
  onBring: (links: Link[]) => void
  onShowAll: () => void
  onClose: () => void
}

export function MapRelationsPanel({ elements, connections, onBring, onShowAll, onClose }: Props) {
  const { t } = useTranslation()
  const data = useLabiiaState((s) => s.data)
  const [search, setSearch] = useState('')
  const between = linksToBring(elements, connections, data)
  const onMap = new Set(connections.map((c) => c.linkGuid))
  const q = foldForSearch(search.trim())
  const found = data.links.filter((l) => !q || foldForSearch(linkSentence(l)).includes(q))
  const listed = found.slice(0, MOST_LISTED)

  return (
    <div
      className="labiia-links-panel"
      role="dialog"
      aria-label={t('labiia.links.bringTitle')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="labiia-links-panel-head">
        <span>{t('labiia.links.bringTitle')}</span>
        <button type="button" className="secondary" autoFocus onClick={onClose} aria-label={t('common.close')} title={t('common.close')}><Icon icon={faXmark} /></button>
      </div>
      {data.links.length === 0 ? (
        <p className="labiia-links-note">{t('labiia.links.noneInProject')}</p>
      ) : (
        <>
          <button type="button" disabled={between.length === 0} onClick={() => onBring(between)}>
            {between.length ? t('labiia.links.bringBetween', { count: between.length }) : t('labiia.links.bringBetweenNone')}
          </button>
          <input type="text" value={search} aria-label={t('labiia.links.searchRelations')} placeholder={t('labiia.links.searchRelations')} onChange={(e) => setSearch(e.target.value)} />
          <p className="labiia-links-note">{t('labiia.links.dragHint')}</p>
          <ul>
            {listed.map((l) => (
              <li
                key={l.guid}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(LINK_DRAG_TYPE, JSON.stringify({ guid: l.guid }))
                  e.dataTransfer.effectAllowed = 'copy'
                }}
              >
                <span className="labiia-links-grow">{linkSentence(l)}</span>
                {onMap.has(l.guid) ? (
                  <span className="labiia-links-note">{t('labiia.links.onMap')}</span>
                ) : (
                  <button type="button" className="secondary" aria-label={t('labiia.links.insertNamed', { relation: linkSentence(l) })} onClick={() => onBring([l])}>
                    {t('labiia.links.insert')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {listed.length === 0 && <p className="labiia-links-note">{t('labiia.links.noMatch')}</p>}
          {found.length > listed.length && <p className="labiia-links-note">{t('labiia.links.narrow', { count: found.length - listed.length })}</p>}
        </>
      )}
      <button type="button" className="secondary" onClick={onShowAll}>{t('labiia.links.allButton')}</button>
    </div>
  )
}
