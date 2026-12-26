/**
 * The reader while a document's text is being edited: a plain text field with
 * the document's own characters (Markdown keeps its marks), "Done" and
 * "Cancel", and, before concluding, what would be lost or changed of what was
 * coded. Coding is off meanwhile: the reader, where codes are applied, is not
 * on screen.
 */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { SourceType, TextSource } from '../../models/types'
import { usePendingSelectionStore } from '../../stores/pending-selection-store'
import { checkoutLockedTitle, useCheckoutLockedBy } from '../../stores/project-store'
import { DocumentToolbarPortal, toolbarButtonStyle } from '../../components/DocumentViewer/DocumentToolbar'
import type { SplitPane } from '../../utils/split-view'
import { backToEditing, cancelEdit, concludeEdit, confirmConclude, currentDraft, isEditableText, setDraft, startEdit, useTextEdit } from './session'
import type { Impact } from './plan'
import './text-edit.css'
import { keepTabInside } from '../cases/speakers-modal'

/** "Edit text" on the document bar: it starts the edit, and pressed again concludes it. */
export function EditTextButton({ source, sourceType }: { source: TextSource; sourceType: SourceType | undefined }) {
  const { t } = useTranslation()
  const editing = useTextEdit((s) => s.editing?.sourceGuid === source.guid)
  const lockedBy = useCheckoutLockedBy()
  if (!isEditableText(source, sourceType)) return null
  const press = (): void => {
    if (editing) return concludeEdit()
    const selection = usePendingSelectionStore.getState().selection
    startEdit(source.guid, selection?.kind === 'text' && selection.sourceGuid === source.guid ? selection.startCp : undefined)
  }
  return (
    <DocumentToolbarPortal slot="end">
      <button
        type="button"
        className={editing ? 'labiia-text-edit-toggle on' : 'labiia-text-edit-toggle'}
        style={toolbarButtonStyle}
        aria-pressed={editing}
        title={lockedBy ? checkoutLockedTitle(lockedBy) : t(editing ? 'labiia.textEdit.done' : 'labiia.textEdit.buttonTitle')}
        // The selected passage says where to put the caret.
        onMouseDown={(e: MouseEvent) => e.preventDefault()}
        onClick={press}
      >
        {t('labiia.textEdit.button')}
      </button>
    </DocumentToolbarPortal>
  )
}

export function TextEditPane({ source, sourceType, pane }: { source: TextSource; sourceType: SourceType | undefined; pane: SplitPane }) {
  const { t } = useTranslation()
  const caret = useTextEdit((s) => s.editing?.caret)
  const changed = useTextEdit((s) => s.changed)
  const review = useTextEdit((s) => s.review)
  const concluding = useTextEdit((s) => s.concluding)
  const field = useRef<HTMLTextAreaElement>(null)

  // The field keeps its own text and undo; it is only read from.
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.value = currentDraft()
    el.setSelectionRange(caret ?? 0, caret ?? 0)
    // Focusing a field that lost the focus scrolls to its caret.
    el.blur()
    el.focus()
  }, [caret])
  // Back from the warning, typing goes on.
  const reviewing = !!review
  const wasReviewing = useRef(reviewing)
  useEffect(() => {
    if (wasReviewing.current && !reviewing) field.current?.focus()
    wasReviewing.current = reviewing
  }, [reviewing])

  if (pane === 'secondary') {
    return <p className="labiia-text-edit-other">{t('labiia.textEdit.otherHalf')}</p>
  }
  return (
    <div className="labiia-text-edit">
      <div className="labiia-text-edit-bar">
        <p id="labiia-text-edit-note">
          {t('labiia.textEdit.notice')}
          {sourceType === 'markdown' ? ' ' + t('labiia.textEdit.markdownNotice') : ''}
        </p>
        <button type="button" className="secondary" onClick={() => void cancelEdit()} disabled={concluding}>{t('common.cancel')}</button>
        <button type="button" onClick={() => concludeEdit()} disabled={concluding}>{t('labiia.textEdit.done')}</button>
      </div>
      <textarea
        ref={field}
        className="labiia-text-edit-field user-text"
        aria-label={t('labiia.textEdit.fieldLabel', { name: source.name })}
        aria-describedby="labiia-text-edit-note"
        spellCheck={false}
        readOnly={concluding}
        data-changed={changed || undefined}
        onInput={(e) => setDraft(e.currentTarget.value)}
      />
      {review && <ReviewDialog impact={review.plan.impact} concluding={concluding} />}
    </div>
  )
}

const SHOWN = 12

function ReviewDialog({ impact, concluding }: { impact: Impact; concluding: boolean }) {
  const { t } = useTranslation()
  const [justification, setJustification] = useState('')
  const lines = [
    impact.lost > 0 && t('labiia.textEdit.review.lost', { count: impact.lost }),
    impact.altered > 0 && t('labiia.textEdit.review.altered', { count: impact.altered }),
    impact.records > 0 && t('labiia.textEdit.review.records', { count: impact.records }),
    impact.links > 0 && t('labiia.textEdit.review.links', { count: impact.links }),
    impact.citations > 0 && t('labiia.textEdit.review.citations', { count: impact.citations }),
    impact.quotesLost > 0 && t('labiia.textEdit.review.quotesLost', { count: impact.quotesLost }),
    impact.quotesAltered > 0 && t('labiia.textEdit.review.quotesAltered', { count: impact.quotesAltered }),
    impact.memosLost > 0 && t('labiia.textEdit.review.memosLost', { count: impact.memosLost })
  ].filter((line): line is string => !!line)
  return (
    <div className="modal-overlay">
      <div
        className="modal labiia-text-edit-review"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="labiia-text-edit-title"
        aria-describedby="labiia-text-edit-impact"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' && !concluding) backToEditing()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2 id="labiia-text-edit-title">{t('labiia.textEdit.review.title')}</h2>
        <div id="labiia-text-edit-impact">
          <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
          {impact.codes.length > 0 && (
            <>
              <h3>{t('labiia.textEdit.review.codes')}</h3>
              <ul className="labiia-text-edit-names">
                {impact.codes.slice(0, SHOWN).map((code, i) => (
                  <li key={i}>
                    <span className="user-text">{code.name}</span>
                    {': '}
                    {[
                      code.lost > 0 && t('labiia.textEdit.review.codeLost', { count: code.lost }),
                      code.altered > 0 && t('labiia.textEdit.review.codeAltered', { count: code.altered })
                    ].filter(Boolean).join(', ')}
                  </li>
                ))}
                {impact.codes.length > SHOWN && <li>{t('labiia.textEdit.review.more', { count: impact.codes.length - SHOWN })}</li>}
              </ul>
            </>
          )}
          {impact.cases.length > 0 && (
            <p>
              {t('labiia.textEdit.review.cases')} <span className="user-text">{impact.cases.slice(0, SHOWN).join(', ')}</span>
              {impact.cases.length > SHOWN ? ` ${t('labiia.textEdit.review.more', { count: impact.cases.length - SHOWN })}` : ''}
            </p>
          )}
          <p>{t('labiia.textEdit.review.undo')}</p>
        </div>
        <label className="labiia-text-edit-why">
          <span>{t('labiia.textEdit.review.justification')}</span>
          <textarea rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} />
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary labiia-text-edit-discard" disabled={concluding} onClick={() => void cancelEdit()}>
            {t('labiia.textEdit.review.cancelEdit')}
          </button>
          <button type="button" className="secondary" disabled={concluding} autoFocus onClick={backToEditing}>
            {t('labiia.textEdit.review.back')}
          </button>
          <button type="button" disabled={concluding} onClick={() => void confirmConclude(justification)}>
            {t('labiia.textEdit.review.continue')}
          </button>
        </div>
      </div>
    </div>
  )
}
