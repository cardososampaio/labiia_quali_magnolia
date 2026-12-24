/**
 * Adding a relation of one thing (a code or a case), or changing the type,
 * direction or comment of one it has.
 */
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { foldForSearch } from '../../utils/apply-coding'
import { useLabiiaState } from '../state/store'
import type { Link, LinkEnd } from '../state/model'
import { endChoices, endLabel, kindName, type EndChoice } from './describe'
import { createLink, existingLink, linkTypeName, linkTypeOf, linkTypes, updateLink } from './edit'
import { NewTypeForm } from './NewTypeForm'

const NEW_TYPE = 'new'
/** More than this and the list asks to be narrowed by searching. */
const MOST_CHOICES = 100

const same = (a: LinkEnd, b: LinkEnd): boolean => a.kind === b.kind && a.guid === b.guid

export function LinkForm({ own, link, onDone }: { own: LinkEnd; link?: Link; onDone: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const data = useLabiiaState((s) => s.data)
  const types = linkTypes(data)
  const [typeGuid, setTypeGuid] = useState(link?.typeGuid ?? types[0].guid)
  const [newType, setNewType] = useState(false)
  // Whether the other one comes first: "B is a cause of A".
  const [inverted, setInverted] = useState(link ? !same(link.from, own) : false)
  const [other, setOther] = useState<LinkEnd | null>(link ? (same(link.from, own) ? link.to : link.from) : null)
  const [comment, setComment] = useState(link?.comment ?? '')
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState(0)

  const choices = useMemo(() => (link ? [] : endChoices().filter((c) => !same(c.end, own))), [link, own])
  const found = useMemo(() => {
    const q = foldForSearch(search.trim())
    return q ? choices.filter((c) => foldForSearch(c.name).includes(q)) : choices
  }, [choices, search])
  const listed = found.slice(0, MOST_CHOICES)
  const at = Math.min(cursor, listed.length - 1)

  const directed = linkTypeOf(typeGuid, data)?.direction === 'directed'
  const from = other && (directed && inverted ? other : own)
  const to = other && (directed && inverted ? own : other)
  const known = from && to ? existingLink(typeGuid, from, to, data) : undefined
  const repeats = !!known && known.guid !== link?.guid

  const save = (): void => {
    if (!from || !to || repeats) return
    const done = link ? updateLink(link.guid, { typeGuid, from, to, comment }) : !!createLink({ typeGuid, from, to, comment })
    if (done) onDone()
  }

  const pick = (choice: EndChoice): void => setOther(choice.end)
  const onListKey = (e: KeyboardEvent): void => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      e.preventDefault()
      const next = Math.max(0, Math.min(listed.length - 1, at + step))
      setCursor(next)
      document.getElementById(`${id}-${next}`)?.scrollIntoView?.({ block: 'nearest' })
    } else if (e.key === 'Enter' && listed[at]) {
      e.preventDefault()
      pick(listed[at])
    }
  }

  return (
    <div
      className="labiia-links-form"
      role="group"
      aria-label={t(link ? 'labiia.links.editRelation' : 'labiia.links.addRelation')}
      onKeyDown={(e) => {
        // Escape gives up what is being written, not the whole window.
        if (e.key !== 'Escape' || (e.target as HTMLElement).closest('select')) return
        e.stopPropagation()
        onDone()
      }}
    >
      <label className="labiia-links-field">
        <span>{t('labiia.links.type')}</span>
        <select
          value={newType ? NEW_TYPE : typeGuid}
          onChange={(e) => {
            if (e.target.value === NEW_TYPE) return setNewType(true)
            setNewType(false)
            setTypeGuid(e.target.value)
          }}
        >
          {types.map((type) => <option key={type.guid} value={type.guid}>{linkTypeName(type)}</option>)}
          <option value={NEW_TYPE}>{t('labiia.links.newTypeItem')}</option>
        </select>
      </label>
      {newType && <NewTypeForm onDone={(guid) => { setNewType(false); if (guid) setTypeGuid(guid) }} />}

      {!link && (
        <div className="labiia-links-field">
          <label htmlFor={`${id}-search`}>{t('labiia.links.other')}</label>
          <input
            id={`${id}-search`}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={listed[at] ? `${id}-${at}` : undefined}
            placeholder={t('labiia.links.searchOther')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCursor(0) }}
            onKeyDown={onListKey}
          />
          <div id={`${id}-list`} role="listbox" aria-label={t('labiia.links.other')} className="labiia-links-choices">
            {listed.map((c, i) => (
              <div
                key={`${c.end.kind}-${c.end.guid}`}
                id={`${id}-${i}`}
                role="option"
                aria-selected={!!other && same(other, c.end)}
                className={`labiia-links-choice${other && same(other, c.end) ? ' selected' : ''}${i === at ? ' cursor' : ''}`}
                onClick={() => { setCursor(i); pick(c) }}
              >
                {c.color && <span className="color-pip" style={{ background: c.color }} />}
                <span className="labiia-links-grow">{c.name}{c.path && <span className="labiia-links-note"> — {c.path}</span>}</span>
                <span className="labiia-links-note">{kindName(c.end.kind)}</span>
              </div>
            ))}
            {listed.length === 0 && <p className="labiia-links-note">{t('labiia.links.noMatch')}</p>}
          </div>
          {found.length > listed.length && <p className="labiia-links-note">{t('labiia.links.narrow', { count: found.length - listed.length })}</p>}
        </div>
      )}

      {other && (
        <div className="labiia-links-preview">
          <span aria-live="polite">
            <strong>{endLabel(from!)}</strong> {linkTypeName(linkTypeOf(typeGuid, data))} <strong>{endLabel(to!)}</strong>
          </span>
          {directed && (
            <button type="button" className="secondary" onClick={() => setInverted(!inverted)}>{t('labiia.links.invert')}</button>
          )}
        </div>
      )}

      <label className="labiia-links-field">
        <span>{t('labiia.links.comment')}</span>
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>

      {repeats && <p role="alert" className="labiia-links-warning">{t('labiia.links.exists')}</p>}
      <div className="labiia-links-row">
        <button type="button" className="secondary" onClick={onDone}>{t('common.cancel')}</button>
        <button type="button" disabled={!other || repeats} onClick={save}>{t(link ? 'common.save' : 'common.add')}</button>
      </div>
    </div>
  )
}
