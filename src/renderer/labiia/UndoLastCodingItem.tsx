/** The code menu's item that takes back the last coding made with the code. */
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../stores/document-store'
import { lastCodingOf, undoLastCoding } from './undo-last-coding'

interface Props {
  codeGuid: string
  lockedTitle?: string
  /** Asks for control of the project when someone else has it. */
  onLocked: (() => void) | null
  onDone: () => void
}

export function UndoLastCodingItem({ codeGuid, lockedTitle, onLocked, onDone }: Props) {
  const { t, i18n } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const last = useMemo(() => lastCodingOf(sources, codeGuid), [sources, codeGuid])
  const count = last?.codings.size ?? 0
  const when = last && new Date(last.at).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })
  return (
    <div
      className="context-menu-item"
      aria-disabled={!last}
      style={last ? undefined : { opacity: 0.5, cursor: 'default' }}
      title={lockedTitle ?? (when ? t('labiia.undoLastCoding.title', { when }) : t('labiia.undoLastCoding.none'))}
      onClick={() => {
        if (!last) return
        onDone()
        if (onLocked) onLocked()
        else undoLastCoding(codeGuid)
      }}
    >
      {count > 1 ? t('labiia.undoLastCoding.several', { count }) : t('labiia.undoLastCoding.one')}
    </div>
  )
}
