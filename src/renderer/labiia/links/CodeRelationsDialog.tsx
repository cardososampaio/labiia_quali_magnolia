/**
 * The relations of a code or a case, read from it and grouped by type. Each
 * is shown as a sentence, so which way a directed one goes is never a guess.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { useCheckoutLockedBy, useProjectStore } from '../../stores/project-store'
import { useTagStore } from '../../stores/tag-store'
import type { CodeToolProps } from '../code-tools/CodeToolDialogs'
import type { Link, LinkEnd } from '../state/model'
import { useLabiiaState } from '../state/store'
import { familyOf } from '../system-codes'
import { endColor, endLabel } from './describe'
import { deleteLinks, linkTypeName, linkTypes, linksOf } from './edit'
import { LinkForm } from './LinkForm'
import { LinksDialog } from './LinksDialog'
import { ProjectRelations } from './ProjectRelations'

export function CodeRelationsDialog({ codeGuid, onClose }: CodeToolProps) {
  const { t } = useTranslation()
  const code = useCodeStore((s) => s.findCode(codeGuid))
  const isCase = useCodeStore((s) => familyOf(codeGuid, s.codes) === 'cases')
  const data = useLabiiaState((s) => s.data)
  useTagStore((s) => s.categories) // attribute names follow their changes
  const lockedBy = useCheckoutLockedBy()
  const newerFormat = useProjectStore((s) => !!s.newerFormat)
  const readOnly = !!lockedBy || newerFormat
  /** The relation being changed, 'new', or nothing being written. */
  const [form, setForm] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [message, setMessage] = useState('')

  const own: LinkEnd = { kind: isCase ? 'case' : 'code', guid: codeGuid }
  const links = linksOf(own, data)
  const groups = linkTypes(data).flatMap((type) => {
    const of = links.filter((l) => l.typeGuid === type.guid)
    return of.length ? [{ type, links: of }] : []
  })

  const otherSide = (l: Link): LinkEnd => (l.from.guid === codeGuid ? l.to : l.from)

  const item = (l: Link) => {
    if (form === l.guid) return <li key={l.guid}><LinkForm own={own} link={l} onDone={() => setForm(null)} /></li>
    const name = (end: LinkEnd) => (
      <span className="labiia-links-end">
        {endColor(end) && <span className="color-pip" style={{ background: endColor(end) }} />}
        <strong>{endLabel(end)}</strong>
      </span>
    )
    // Read from this one when it can be: always so without a direction.
    const type = groups.find((g) => g.type.guid === l.typeGuid)!.type
    const [first, second] = type.direction === 'directed' ? [l.from, l.to] : [own, otherSide(l)]
    const by = [l.createdBy, l.createdAt ? formatDate(l.createdAt) : ''].filter(Boolean).join(' · ')
    return (
      <li key={l.guid} className="labiia-links-item">
        <div className="labiia-links-grow">
          <div>{name(first)} {linkTypeName(type)} {name(second)}</div>
          {l.comment && <div className="labiia-links-comment">{l.comment}</div>}
          {by && <div className="labiia-links-note">{by}</div>}
        </div>
        <button type="button" className="secondary" disabled={readOnly} aria-label={t('labiia.links.editNamed', { name: endLabel(otherSide(l)) })} onClick={() => { setMessage(''); setForm(l.guid) }}>
          {t('common.edit')}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={readOnly}
          aria-label={t('labiia.links.deleteNamed', { name: endLabel(otherSide(l)) })}
          onClick={() => { deleteLinks([l.guid]); setMessage(t('labiia.links.deleted')) }}
        >
          {t('common.delete')}
        </button>
      </li>
    )
  }

  if (all) return <ProjectRelations onClose={onClose} onBack={() => setAll(false)} />

  return (
    <LinksDialog
      onClose={onClose}
      title={
        <span className="labiia-links-end">
          {code?.color && <span className="color-pip" style={{ background: code.color }} />}
          {t('labiia.links.titleOf', { name: code?.name ?? '' })}
        </span>
      }
    >
      {groups.length === 0 && <p className="labiia-links-note">{t('labiia.links.none')}</p>}
      {groups.map(({ type, links: of }) => (
        <section key={type.guid} aria-label={linkTypeName(type)}>
          <h3>{linkTypeName(type)}</h3>
          <ul className="labiia-links-list">{of.map(item)}</ul>
        </section>
      ))}
      {message && <p role="status" className="labiia-links-note">{message}</p>}
      {readOnly && <p className="labiia-links-note">{t('labiia.links.readOnly')}</p>}

      {form === 'new' ? (
        <LinkForm own={own} onDone={() => setForm(null)} />
      ) : (
        <div>
          <button type="button" disabled={readOnly} onClick={() => { setMessage(''); setForm('new') }}>{t('labiia.links.addRelation')}</button>
        </div>
      )}

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={() => setAll(true)}>{t('labiia.links.allButton')}</button>
        <button type="button" onClick={onClose}>{t('common.close')}</button>
      </div>
    </LinksDialog>
  )
}
