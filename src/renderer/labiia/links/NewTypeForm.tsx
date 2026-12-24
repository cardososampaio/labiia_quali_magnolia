/** A relation type of the researcher's own: its name and whether it has a direction. */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createLinkType } from './edit'

export function NewTypeForm({ onDone }: { onDone: (typeGuid: string | null) => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [directed, setDirected] = useState(true)
  const create = (): void => {
    if (name.trim()) onDone(createLinkType(name, directed ? 'directed' : 'symmetric'))
  }
  return (
    <div
      className="labiia-links-new-type"
      role="group"
      aria-label={t('labiia.links.newType')}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); create() }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone(null) }
      }}
    >
      <input type="text" autoFocus value={name} aria-label={t('labiia.links.typeName')} placeholder={t('labiia.links.typeName')} onChange={(e) => setName(e.target.value)} />
      <label>
        <input type="checkbox" checked={directed} onChange={(e) => setDirected(e.target.checked)} />
        {t('labiia.links.hasDirection')}
      </label>
      <div className="labiia-links-row">
        <button type="button" className="secondary" onClick={() => onDone(null)}>{t('common.cancel')}</button>
        <button type="button" disabled={!name.trim()} onClick={create}>{t('common.create')}</button>
      </div>
    </div>
  )
}
