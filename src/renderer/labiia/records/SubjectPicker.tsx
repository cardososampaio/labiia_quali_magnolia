/** Choosing whom a record is about, among what may be thousands. */
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { foldForSearch } from '../../utils/apply-coding'
import { subjectKey } from '../attributes/subjects'
import type { SubjectRef } from '../state/model'
import { systemCodes } from '../system-codes'
import { subjectOptions, type SubjectKind } from './subject-names'

/** Only so many are drawn; typing narrows them. */
const SHOWN = 50

export function SubjectPicker({ current, onPick, onClose }: {
  current?: SubjectRef
  /** Null: the record is about nobody. */
  onPick: (ref: SubjectRef | null) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const sources = useDocumentStore((s) => s.sources)
  const codes = useCodeStore((s) => s.codes)
  const cases = useMemo(() => systemCodes('cases', codes), [codes])
  const has: Record<SubjectKind, boolean> = {
    document: true,
    case: cases.length > 0,
    respondent: sources.some((s) => s.sourceType === 'survey')
  }
  const [kind, setKind] = useState<SubjectKind>(current?.kind === 'case' || current?.kind === 'respondent' ? current.kind : 'document')
  const [search, setSearch] = useState('')
  const [at, setAt] = useState(0)
  const all = useMemo(
    () => subjectOptions(sources, cases, kind).map((o) => ({ ...o, key: subjectKey(o.ref), sought: foldForSearch(o.detail ? `${o.name} ${o.detail}` : o.name) })),
    [sources, cases, kind]
  )
  const found = useMemo(() => {
    const sought = foldForSearch(search.trim())
    return sought ? all.filter((o) => o.sought.includes(sought)) : all
  }, [all, search])
  const shown = found.slice(0, SHOWN)
  const cursor = Math.min(at, Math.max(0, shown.length - 1))

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.min(Math.max(cursor + (e.key === 'ArrowDown' ? 1 : -1), 0), shown.length - 1)
      setAt(next)
      document.getElementById(`${id}-${next}`)?.scrollIntoView?.({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (shown[cursor]) onPick(shown[cursor].ref)
    }
  }

  return (
    <div className="labiia-records-picker" onKeyDown={onKeyDown}>
      <div className="labiia-records-line">
        <select aria-label={t('labiia.records.about.kind')} value={kind} onChange={(e) => { setKind(e.target.value as SubjectKind); setAt(0) }}>
          {(['document', 'case', 'respondent'] as const).filter((k) => has[k]).map((k) => (
            <option key={k} value={k}>{t(`labiia.records.about.${k}`)}</option>
          ))}
        </select>
        <input
          type="text"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={shown.length ? `${id}-${cursor}` : undefined}
          aria-label={t('labiia.records.about.search')}
          placeholder={t('labiia.records.about.search')}
          className="labiia-records-grow"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setAt(0) }}
        />
      </div>
      <ul id={id} role="listbox" aria-label={t('labiia.records.about.label')} className="labiia-records-options">
        {shown.map((o, i) => (
          <li
            key={o.key}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === cursor}
            className={i === cursor ? 'cursor' : undefined}
            onClick={() => onPick(o.ref)}
          >
            {o.name}{o.detail && <span className="labiia-records-note"> · {o.detail}</span>}
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="labiia-records-note">{t('labiia.records.about.none')}</p>}
      {found.length > SHOWN && <p className="labiia-records-note">{t('labiia.records.about.more', { count: found.length - SHOWN })}</p>}
      <div className="labiia-records-line">
        {current && <button type="button" className="secondary" onClick={() => onPick(null)}>{t('labiia.records.about.clear')}</button>}
        <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </div>
  )
}
