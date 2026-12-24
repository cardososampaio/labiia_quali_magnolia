/** "These whole documents are of…": one case, a new one, or none. */
import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import { caseForLabel, createCase, projectCases, setWholeDocuments } from './edit'
import { fieldStyle, noteStyle, useModal } from './speakers-modal'
import { useSpeakers } from './speakers-store'

const NONE = ''
const NEW = 'new'

const close = (): void => useSpeakers.setState({ whole: null })

/** The case that all of the documents are already of, if there is one. */
export function ownerOfAll(sourceGuids: readonly string[], cases: readonly { codeGuid: string; wholeSourceGuids: string[] }[]): string {
  return cases.find((c) => sourceGuids.every((g) => c.wholeSourceGuids.includes(g)))?.codeGuid ?? NONE
}

/** `choice` is a case's guid, 'new', or nothing for no case. A name already in
 *  use means that case. */
export function giveWholeDocuments(sourceGuids: readonly string[], choice: string, name: string): boolean {
  if (choice !== NEW) {
    setWholeDocuments(sourceGuids, choice || null)
    return true
  }
  const guid = caseForLabel(name, projectCases())?.codeGuid ?? createCase(name)
  if (!guid) return false
  setWholeDocuments(sourceGuids, guid)
  return true
}

export function WholeDocumentsDialog({ sourceGuids }: { sourceGuids: string[] }) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.cases.whole.${key}`, params ?? {})
  const sources = useDocumentStore((s) => s.sources)
  const [cases] = useState(projectCases)
  const [choice, setChoice] = useState(() => ownerOfAll(sourceGuids, cases))
  const [name, setName] = useState(() => (sourceGuids.length === 1 ? sources.find((s) => s.guid === sourceGuids[0])?.name.replace(/\.[^.]+$/, '') ?? '' : ''))
  const modal = useModal(close)
  const ready = choice !== NEW || !!name.trim()

  const option = (value: string, label: string) => (
    <label key={value || 'none'} style={optionStyle}>
      <input
        type="radio"
        name="labiia-whole"
        checked={choice === value}
        onChange={() => setChoice(value)}
        {...(choice === value ? { 'data-first': true } : {})}
      />
      {label}
    </label>
  )

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="labiia-whole-title" {...modal} style={dialogStyle}>
        <form
          style={{ display: 'contents' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (ready && giveWholeDocuments(sourceGuids, choice, name)) close()
          }}
        >
          <h2 id="labiia-whole-title" style={{ margin: 0 }}>{tt('menu', { count: sourceGuids.length })}</h2>
          <p style={noteStyle}>{tt('note')}</p>
          <div role="radiogroup" aria-labelledby="labiia-whole-title" style={listStyle}>
            {option(NONE, tt('none'))}
            {option(NEW, tt('newCase'))}
            {choice === NEW && (
              <input
                style={{ ...fieldStyle, margin: '2px 0 6px 26px' }}
                value={name}
                aria-label={tt('newName')}
                placeholder={tt('newName')}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            )}
            {cases.map((c) => option(c.codeGuid, c.name))}
          </div>
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={close}>{t('common.cancel')}</button>
            <button type="submit" disabled={!ready}>{tt('apply')}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

const dialogStyle: CSSProperties = { width: 420, maxWidth: '94vw', maxHeight: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', fontSize: 12 }
const listStyle: CSSProperties = { flex: 1, minHeight: 80, overflowY: 'auto', display: 'flex', flexDirection: 'column', margin: '6px 0' }
const optionStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '3px 4px', flexShrink: 0 }
