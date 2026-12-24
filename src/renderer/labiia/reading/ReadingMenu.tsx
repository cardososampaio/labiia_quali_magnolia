/** Reading in the Documents panel: the button in its header, and the items
 *  of a document's menu. */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faBookOpenText } from '../../components/Icon'
import { useDocumentStore } from '../../stores/document-store'
import { checkoutLockedTitle, useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import { keyActivate } from '../../utils/key-activate'
import { useClampedMenuPosition } from '../../utils/use-clamped-menu-position'
import { useLabiiaState } from '../state/store'
import { markAsRead, markAsUnread, openRandomUnread, readDocuments, readableAmong, readingProgress } from './reading'

export function ReadingMenuButton() {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const menuPos = useClampedMenuPosition(anchor)

  useEffect(() => {
    if (!anchor) return
    const handleDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.labiia-reading-menu') && !target.closest('.labiia-reading-button')) setAnchor(null)
    }
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAnchor(null) }
    document.addEventListener('mousedown', handleDown)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleDown)
      document.removeEventListener('keydown', handleKey)
    }
  }, [anchor])

  // Counted only while the menu is open.
  const progress = anchor ? readingProgress() : null

  return (
    <>
      <button
        className="panel-header-search labiia-reading-button"
        onClick={(e) => {
          if (anchor) { setAnchor(null); return }
          const r = e.currentTarget.getBoundingClientRect()
          setAnchor({ x: r.left, y: r.bottom + 2 })
        }}
        title={t('labiia.reading.button')}
        aria-label={t('labiia.reading.button')}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
      >
        <Icon icon={faBookOpenText} />
      </button>
      {progress && (
        <div ref={menuPos.ref} className="context-menu labiia-reading-menu" style={{ left: menuPos.x, top: menuPos.y }} role="menu">
          <div style={{ padding: '4px 14px', fontSize: 11, color: 'var(--text-muted)' }}>
            {t('labiia.reading.progress', { read: progress.read, total: progress.total })}
          </div>
          <div
            className="context-menu-item"
            onClick={() => { setAnchor(null); openRandomUnread() }}
            {...keyActivate({ role: 'menuitem' })}
          >
            {t('labiia.reading.openRandom')}
          </div>
        </div>
      )}
    </>
  )
}

/** For the document under the pointer, or all the selected ones with it.
 *  Offers what would change something: both when only some are read. */
export function ReadingMenuItems({ sourceGuid, onDone }: { sourceGuid: string; onDone: () => void }) {
  const { t } = useTranslation()
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => s.newerFormat)
  const sources = useDocumentStore((s) => s.sources)
  const selected = useDocumentStore((s) => s.selectedDocumentGuids)
  const tags = useTagStore((s) => s.tags)
  const attributeMeta = useLabiiaState((s) => s.data.attributeMeta)

  const { targets, unread, read } = useMemo(() => {
    const targets = readableAmong(selected.has(sourceGuid) && selected.size > 1 ? selected : [sourceGuid])
    const done = readDocuments()
    const read = targets.filter((guid) => done.has(guid)).length
    return { targets, unread: targets.length - read, read }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read from the stores, which these say changed
  }, [sourceGuid, selected, sources, tags, attributeMeta])

  if (targets.length === 0) return null
  const disabled = !!lockedBy || !!newerFormat

  const item = (label: string, run: () => void) => (
    <div
      className="context-menu-item"
      aria-disabled={disabled}
      style={disabled ? { opacity: 0.5 } : undefined}
      title={lockedBy ? checkoutLockedTitle(lockedBy) : undefined}
      // A disabled item still says why when tried (markAsRead asks).
      onClick={() => { onDone(); run() }}
      {...keyActivate({ role: 'menuitem' })}
    >
      {label}
    </div>
  )

  return (
    <>
      {unread > 0 && item(
        targets.length > 1 ? t('labiia.reading.markSeveral', { count: unread }) : t('labiia.reading.mark'),
        () => markAsRead(targets)
      )}
      {read > 0 && item(
        targets.length > 1 ? t('labiia.reading.unmarkSeveral', { count: read }) : t('labiia.reading.unmark'),
        () => markAsUnread(targets)
      )}
    </>
  )
}
