/** A new attribute, or the properties of one the project has. */
import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { formatLocale } from '../../i18n'
import { draftOf, saveAttribute, type AttributeDraft, type DraftType } from './attribute-grid-actions'
import type { GridKind } from './attribute-grid-model'

const TYPES: [DraftType, string][] = [
  ['text', 'typeText'], ['list', 'typeList'], ['numeric', 'typeNumber'], ['date', 'typeDate'], ['yesno', 'typeYesNo']
]
const KINDS: [GridKind, string][] = [['document', 'documents'], ['respondent', 'respondents'], ['case', 'cases']]
const PROBLEM_KEY = {
  name: 'errName', duplicate: 'errDuplicate', yesNo: 'errYesNo', readOnly: 'readOnly', values: 'errValues', several: 'errSeveral'
}

export function AttributeDialog({ categoryGuid, onClose }: { categoryGuid?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.attributes.${key}`, params ?? {})
  const [draft, setDraft] = useState<AttributeDraft>(() => draftOf(categoryGuid, tt('yes'), tt('no')))
  const [listText, setListText] = useState(() => (draft.type === 'list' ? draft.options.join('\n') : ''))
  const [problem, setProblem] = useState('')
  const change = (patch: Partial<AttributeDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }))
    setProblem('')
  }
  const applies = (kind: GridKind): boolean => draft.appliesTo.length === 0 || draft.appliesTo.includes(kind)

  const save = (): void => {
    const options = listText.split('\n').map((s) => s.trim()).filter(Boolean)
    const saved = saveAttribute(categoryGuid, { ...draft, options }, formatLocale())
    if ('guid' in saved) return onClose()
    setProblem(tt(PROBLEM_KEY[saved.error], 'count' in saved ? { count: saved.count } : {}))
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="labiia-attribute-title"
        onSubmit={(e) => { e.preventDefault(); save() }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
        }}
        style={{ width: 460, fontSize: 12 }}
      >
        <h2 id="labiia-attribute-title">{tt(categoryGuid ? 'editTitle' : 'newTitle')}</h2>
        <label style={fieldStyle}>
          <span>{tt('attrName')}</span>
          <input type="text" autoFocus value={draft.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label style={fieldStyle}>
          <span>{tt('attrType')}</span>
          <select value={draft.type} onChange={(e) => change({ type: e.target.value as DraftType })}>
            {TYPES.map(([value, key]) => <option key={value} value={value}>{tt(key)}</option>)}
          </select>
        </label>
        {draft.type === 'list' && (
          <label style={fieldStyle}>
            <span>{tt('options')}</span>
            <textarea rows={5} value={listText} onChange={(e) => { setListText(e.target.value); setProblem('') }} />
          </label>
        )}
        {draft.type === 'yesno' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ ...fieldStyle, flex: 1 }}>
              <span>{tt('yesWord')}</span>
              <input type="text" value={draft.yes} onChange={(e) => change({ yes: e.target.value })} />
            </label>
            <label style={{ ...fieldStyle, flex: 1 }}>
              <span>{tt('noWord')}</span>
              <input type="text" value={draft.no} onChange={(e) => change({ no: e.target.value })} />
            </label>
          </div>
        )}
        {draft.type !== 'yesno' && (
          <label style={fieldStyle}>
            <span>{tt('cardinality')}</span>
            <select value={draft.many ? 'many' : 'one'} onChange={(e) => change({ many: e.target.value === 'many' })}>
              <option value="one">{tt('one')}</option>
              <option value="many">{tt('many')}</option>
            </select>
          </label>
        )}
        <label style={fieldStyle}>
          <span>{tt('description')}</span>
          <textarea rows={3} value={draft.description} onChange={(e) => change({ description: e.target.value })} />
        </label>
        <fieldset style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '4px 10px' }}>
          <legend>{tt('appliesTo')}</legend>
          {KINDS.map(([kind, key]) => (
            <label key={kind} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginInlineEnd: 14 }}>
              <input
                type="checkbox"
                checked={applies(kind)}
                // At least one stays.
                disabled={applies(kind) && draft.appliesTo.length === 1}
                onChange={(e) => {
                  const now = KINDS.map(([k]) => k).filter((k) => (k === kind ? e.target.checked : applies(k)))
                  change({ appliesTo: now.length === KINDS.length ? [] : now })
                }}
              />
              {tt(key)}
            </label>
          ))}
        </fieldset>
        {problem && <p role="alert" style={{ color: 'var(--danger, #b00)' }}>{problem}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit">{t('common.save')}</button>
        </div>
      </form>
    </div>
  )
}

const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }
