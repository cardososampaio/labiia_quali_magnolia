/**
 * The passages behind a cell of the Framework Matrix, beside it while its
 * text is written: all of them or only the cited ones, and what each cited
 * one does to the text. It never changes the text.
 */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import { queryArgsForScope, type DisplayRow } from '../../components/Analysis/framework-matrix-model'
import { DraftWarnings } from '../../components/AI/FillDetails'
import { Icon, QUOTE_ICON, faSparkles, faXmark } from '../../components/Icon'
import { formatDate } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { comparedPassages, type ComparedPassage } from '../compare-passages/model'
import { evidenceOf, placeOf } from '../records/evidence'
import { goToEvidence } from '../records/go-to-evidence'
import type { CellCitation, CitationRole } from '../state/model'
import { ExportTableButton, type ExportableTable } from '../tables/ExportTableButton'
import type { MaskChoice } from '../redaction/ask'
import { passagesOf, type CellDraft } from './drafts'
import { changeCitation, citePassage, removeCitation, type CitedCell } from './edit'
import type { CellChanges, CellMark } from './marks'
import { stateText, type CitationRow } from './rows'
import './cell-citations.css'

const ROLES: readonly CitationRole[] = ['supports', 'qualifies', 'contradicts']
/** Read before "Show more". */
const FIRST = 40

/** In a cell: how many passages it cites, that they changed since it was
 *  written, and what of the AI is in it or waiting for it. */
export function CiteButton({ count, changed, ai, name, onOpen }: { count: number; changed: boolean; ai?: 'text' | 'draft'; name: string; onOpen: () => void }): JSX.Element {
  const { t } = useTranslation()
  const label = [t('labiia.citations.openFor', { name }), count > 0 && t('labiia.citations.count', { count }), changed && t('labiia.citations.changedShort'),
    ai && t(ai === 'draft' ? 'labiia.ai.draft.waiting' : 'labiia.ai.draft.fromAi')].filter(Boolean).join('. ')
  return (
    <button type="button" className={`secondary labiia-cite-button${changed ? ' changed' : ''}`} title={label} aria-label={label} onClick={onOpen}>
      <Icon icon={QUOTE_ICON} style={{ fontSize: 8 }} />{count > 0 && count}{ai && <Icon icon={faSparkles} style={{ fontSize: 8 }} />}
    </button>
  )
}

/** A note is written whole: one operation when it is left, not one per letter. */
function Note({ citation, cell }: { citation: CellCitation; cell: CitedCell }): JSX.Element {
  const { t } = useTranslation()
  const [text, setText] = useState(citation.note ?? '')
  const [kept, setKept] = useState(citation.note)
  // Undo, or another copy joined, changed it.
  if (kept !== citation.note) { setKept(citation.note); setText(citation.note ?? '') }
  return (
    <textarea value={text} rows={1} placeholder={t('labiia.citations.notePlaceholder')} aria-label={t('labiia.citations.note')}
      onChange={(e) => setText(e.target.value)} onBlur={() => changeCitation(cell, citation.guid, { note: text })} />
  )
}

export function CitationsPanel({ data, row, codeGuid, codeName, cell, citations, mark, changes, hasText, drafts, onAskDraft, onTakeDraft, onRefuseDraft, onReviewed, onCited, onClose, exportable }: {
  data: AnalysisInitData
  row: DisplayRow
  codeGuid: string
  codeName: string
  cell: CitedCell
  citations: CellCitation[]
  mark: CellMark | undefined
  changes: CellChanges | null
  hasText: boolean
  drafts: CellDraft[]
  /** Missing when the cell has nothing to draft from. */
  onAskDraft?: () => void
  onTakeDraft: (draft: CellDraft) => void
  onRefuseDraft: (draft: CellDraft) => void
  /** The text still stands with the passages as they are now. */
  onReviewed: () => void
  onCited: () => void
  onClose: () => void
  exportable: (mask: MaskChoice) => ExportableTable<CitationRow>
}): JSX.Element {
  const { t } = useTranslation()
  const [onlyCited, setOnlyCited] = useState(false)
  const [limit, setLimit] = useState(FIRST)
  const sources = useDocumentStore((s) => s.sources)
  const documentNames = useMemo(() => new Map(sources.map((s) => [s.guid, s.name])), [sources])

  // The passages a click on the cell lists, found by the same query.
  const args = queryArgsForScope(row.scope)
  const asked = JSON.stringify(args)
  const passages = useMemo((): ComparedPassage[] => args
    ? comparedPassages([{ id: row.path, label: row.label, sourceGuids: args.sourceGuids, caseScope: row.scope.caseScope }], [codeGuid], () => args.cellScope, data)
    : [], [asked, codeGuid, data]) // eslint-disable-line react-hooks/exhaustive-deps -- `asked` is what is being asked

  // Each citation under its passage; those whose passage is not in the cell, apart.
  const { under, apart } = useMemo(() => {
    const here = new Set(passages.map((p) => p.selectionGuid))
    const out = { under: new Map<string, CellCitation>(), apart: [] as { citation: CellCitation; text: string; state: 'outside' | 'lost' }[] }
    for (const citation of citations) {
      const place = placeOf(citation.evidence, sources)
      const guid = place?.selection?.guid
      if (guid && here.has(guid) && !out.under.has(guid)) out.under.set(guid, citation)
      else out.apart.push({ citation, text: place?.text ?? citation.evidence.text ?? '', state: guid ? 'outside' : 'lost' })
    }
    return out
  }, [citations, passages, sources])
  const shown = onlyCited ? passages.filter((p) => under.has(p.selectionGuid ?? '')) : passages

  const roleOf = (p: ComparedPassage | null, citation: CellCitation | undefined): JSX.Element => (
    <select value={citation?.role ?? ''} aria-label={t('labiia.citations.role')} onChange={(e) => {
      const role = e.target.value as CitationRole | ''
      if (citation) {
        if (role) changeCitation(cell, citation.guid, { role })
        else removeCitation(cell, citation.guid)
        return
      }
      const source = sources.find((s) => s.guid === p?.sourceGuid)
      const selection = source?.selections.find((s) => s.guid === p?.selectionGuid)
      if (!role || !source || !selection) return
      citePassage(cell, evidenceOf(source, selection), role)
      onCited()
    }}>
      <option value="">{t(citation ? 'labiia.citations.remove' : 'labiia.citations.notCited')}</option>
      {ROLES.map((r) => <option key={r} value={r}>{t(`labiia.citations.roles.${r}`)}</option>)}
    </select>
  )
  const open = (evidence: CellCitation['evidence']): JSX.Element => (
    <button type="button" className="secondary" onClick={() => { if (!goToEvidence(evidence)) void window.api.showMessage(t('labiia.citations.gone'), 'warning') }}>{t('labiia.compare.open')}</button>
  )

  return (
    <section className="labiia-cite-panel" aria-label={t('labiia.citations.title')}>
      <header>
        <h3>{row.label}<span>{codeName}</span></h3>
        <button type="button" className="secondary" aria-label={t('common.close')} title={t('common.close')} onClick={onClose}><Icon icon={faXmark} /></button>
      </header>
      <div className="labiia-cite-body">
        {drafts.map((d) => {
          const lost = d.change.quotes.length > 0 && passagesOf(d.change).length === 0
          return (
            <section key={d.id} className="labiia-cite-draft" aria-label={t('labiia.ai.draft.heading')}>
              <h4><Icon icon={faSparkles} style={{ fontSize: 10 }} /> {t('labiia.ai.draft.heading')} <span>{d.model}</span></h4>
              <p className="user-text">{d.change.text}</p>
              {d.change.quotes.length > 0 && (
                <>
                  <span className="labiia-cite-rests">{t('labiia.ai.draft.restsOn')}</span>
                  <ul>{d.change.quotes.map((q, i) => <li key={i} className="user-text">{q.text}</li>)}</ul>
                </>
              )}
              <DraftWarnings change={d.change} />
              {lost && <p role="note">{t('labiia.ai.draft.lost')}</p>}
              <div className="labiia-cite-actions">
                <button type="button" disabled={d.change.problem === 'hidden'} onClick={() => onTakeDraft(d)}>{t(hasText ? 'labiia.ai.draft.add' : 'labiia.ai.draft.use')}</button>
                <button type="button" className="secondary" onClick={() => onRefuseDraft(d)}>{t('labiia.ai.draft.refuse')}</button>
              </div>
            </section>
          )
        })}
        {hasText && (
          <div className="labiia-cite-since" role="status">
            {mark?.ai && <p><Icon icon={faSparkles} style={{ fontSize: 10 }} /> {t('labiia.ai.draft.fromModel', { model: mark.ai })}</p>}
            {!mark ? <p>{t('labiia.citations.noDate')}</p> : (
              <p>
                {t(changes ? 'labiia.citations.changed' : 'labiia.citations.same', { date: formatDate(new Date(mark.at)) })}
                {changes && ` ${(['entered', 'left', 'altered'] as const).filter((k) => changes[k] > 0).map((k) => t(`labiia.citations.${k}`, { count: changes[k] })).join('; ')}.`}
              </p>
            )}
            {(!mark || changes) && <button type="button" className="secondary" title={t('labiia.citations.reviewedHint')} onClick={onReviewed}>{t('labiia.citations.reviewed')}</button>}
          </div>
        )}
        <div className="labiia-cite-which" role="radiogroup" aria-label={t('labiia.citations.which')}>
          {([false, true] as const).map((only) => (
            <label key={String(only)}>
              <input type="radio" name="labiia-cite-which" checked={onlyCited === only} onChange={() => setOnlyCited(only)} />
              <span>{t(only ? 'labiia.citations.onlyCited' : 'labiia.citations.all', { count: only ? citations.length : passages.length })}</span>
            </label>
          ))}
          <ExportTableButton getTable={exportable} />
          {onAskDraft && <button type="button" className="secondary" onClick={onAskDraft}><Icon icon={faSparkles} style={{ fontSize: 10 }} /> {t('labiia.ai.draft.open')}</button>}
        </div>
        {apart.length + shown.length === 0 && <p className="labiia-cite-empty">{t(onlyCited ? 'labiia.citations.noneCited' : 'labiia.compare.nothing')}</p>}
        <ul>
          {apart.map(({ citation, text, state }) => (
            <li key={citation.guid} className="cited">
              <p className="user-text">{text || t('labiia.compare.noText')}</p>
              <p className="labiia-cite-place">{documentNames.get(citation.evidence.sourceGuid) ?? t('labiia.records.form.documentGone')} · {stateText(state)}</p>
              <div className="labiia-cite-actions">{roleOf(null, citation)}{documentNames.has(citation.evidence.sourceGuid) && open(citation.evidence)}</div>
              <Note citation={citation} cell={cell} />
            </li>
          ))}
          {shown.slice(0, limit).map((p) => {
            const citation = under.get(p.selectionGuid ?? '')
            const text = p.parts.some((x) => x.text)
            return (
              <li key={p.id} className={citation ? 'cited' : undefined}>
                <p className="user-text">
                  {text ? p.parts.map((x) => <span key={x.start} className={x.said ? undefined : 'others'} title={x.said ? undefined : t('labiia.cases.matrix.othersSpeech')}>{x.text}</span>) : t('labiia.compare.noText')}
                </p>
                <p className="labiia-cite-place">{[p.who.map((w) => w.name).join(', '), p.sourceName, p.respondent?.label, p.question?.label].filter(Boolean).join(' · ')}</p>
                <div className="labiia-cite-actions">
                  {roleOf(p, citation)}
                  {open(citation?.evidence ?? { sourceGuid: p.sourceGuid, selectionGuid: p.selectionGuid ?? '', start: p.start, end: p.end })}
                </div>
                {citation && <Note citation={citation} cell={cell} />}
              </li>
            )
          })}
        </ul>
        {shown.length > limit && <button type="button" className="secondary" onClick={() => setLimit(limit + FIRST)}>{t('labiia.compare.more', { count: shown.length - limit })}</button>}
      </div>
    </section>
  )
}
