/**
 * A proposed value of an attribute, or a proposed record, in the AI
 * Assistance Viewer: whom it is about, what would be written over what, the
 * problems that keep it out of "Approve all", and the words it rests on.
 */
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { useLabiiaState } from '../../labiia/state/store'
import type { FieldValue } from '../../labiia/state/model'
import { createSubjectNames } from '../../labiia/records/subject-names'
import { analyticCodes, systemCodes } from '../../labiia/system-codes'
import { flattenCodes } from '../../utils/code-tree'
import { matrixName } from '../../utils/ai/apply-fill'
import { problemsOf, type DraftSummaryChange, type FillChange, type FillProblem, type FillQuote, type FillRecordChange, type SetAttributeChange } from '../../utils/ai/fill'

type ValueChange = SetAttributeChange | FillRecordChange

interface Line {
  name: string
  before: string
  after: string
  problem?: FillProblem
  quote?: FillQuote
  unfound?: string
}

export function useFill() {
  const { t } = useTranslation()
  const categories = useTagStore((s) => s.categories)
  const types = useLabiiaState((s) => s.data.recordTypes)
  const codes = useCodeStore((s) => s.codes)
  const sources = useDocumentStore((s) => s.sources)
  const names = useMemo(() => createSubjectNames(sources, systemCodes('cases', codes)), [sources, codes])
  const value = (v: FieldValue | undefined): string => {
    if (!v) return ''
    if (v.state === 'filled') return v.values.join('; ')
    return t(v.state === 'missing' ? 'labiia.ai.fill.notStated' : 'labiia.ai.fill.notApplicable')
  }
  const title = (c: ValueChange): string => (c.type === 'setAttribute'
    ? categories.find((x) => x.guid === c.categoryGuid)?.name ?? t('labiia.ai.fill.gone')
    : types.find((x) => x.guid === c.typeGuid)?.name ?? t('labiia.ai.fill.gone'))
  const lines = (c: ValueChange): Line[] => {
    if (c.type === 'setAttribute') {
      return [{
        name: title(c), before: c.before.join('; '), after: c.notStated ? t('labiia.ai.fill.notStated') : c.values.join('; '),
        problem: c.problem, quote: c.quote, unfound: c.unfound
      }]
    }
    const fields = types.find((x) => x.guid === c.typeGuid)?.fields ?? []
    return c.fields.map((f) => ({
      name: fields.find((x) => x.guid === f.fieldGuid)?.name ?? t('labiia.ai.fill.gone'),
      before: value(f.before), after: value(f.value), problem: f.problem, quote: f.quote, unfound: f.unfound
    }))
  }
  const about = (c: ValueChange): string => {
    const ref = c.type === 'setAttribute' ? c.subject : c.about
    return ref ? names(ref) || t('labiia.ai.fill.gone') : ''
  }
  const codeNames = useMemo(() => new Map(flattenCodes(analyticCodes(codes)).map((c) => [c.guid, c.name])), [codes])
  const summary = (c: FillChange) => {
    if (c.type === 'draftSummary') {
      return {
        kind: t('labiia.ai.fill.kind.draft'), parts: [codeNames.get(c.codeGuid) ?? t('framework.deletedCode')],
        text: (c.problem ? `${t('labiia.ai.fill.problemChip')} · ` : '') + c.text, doc: c.row
      }
    }
    const all = lines(c)
    const text = all.map((l) => {
      const change = l.before ? `${l.before} → ${l.after}` : l.after
      return c.type === 'setAttribute' ? change : `${l.name}: ${change}`
    }).join(' · ')
    const problem = problemsOf(c).length ? `${t('labiia.ai.fill.problemChip')} · ` : ''
    return {
      kind: t(c.type === 'setAttribute' ? 'labiia.ai.fill.kind.attribute' : 'labiia.ai.fill.kind.record'),
      parts: [title(c)], text: problem + text, doc: about(c)
    }
  }
  return { lines, about, summary }
}

export function FillDetails({ change, renderQuote }: { change: FillChange; renderQuote: (q: FillQuote) => ReactNode }) {
  const { t } = useTranslation()
  const { lines } = useFill()
  if (change.type === 'draftSummary') return <DraftDetails change={change} renderQuote={renderQuote} />
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.5 }}>
      {change.type === 'fillRecord' && (
        <span style={{ color: 'var(--text-secondary)' }}>
          {t(change.recordGuid ? 'labiia.ai.fill.existingRecord' : 'labiia.ai.fill.newRecord')}
        </span>
      )}
      {lines(change).map((line, i) => (
        <div key={i}>
          <div style={{ overflowWrap: 'anywhere' }}>
            <span style={{ color: 'var(--text-secondary)' }}>{line.name}: </span>
            <strong>{line.after}</strong>
          </div>
          {line.before && <div style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{t('labiia.ai.fill.before', { value: line.before })}</div>}
          {line.problem && <div role="note" style={{ color: 'var(--text-primary)', borderInlineStart: '3px solid var(--danger)', paddingInlineStart: 8 }}>{t(`labiia.ai.fill.problem.${line.problem}`)}</div>}
          {line.unfound && <div style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{t('labiia.ai.fill.unfound', { quote: line.unfound })}</div>}
          {line.quote && renderQuote(line.quote)}
        </div>
      ))}
    </div>
  )
}

const PROBLEM = { color: 'var(--text-primary)', borderInlineStart: '3px solid var(--danger)', paddingInlineStart: 8 } as const

/** A text proposed for a cell: whole, what it rests on, and where it is used. */
function DraftDetails({ change, renderQuote }: { change: DraftSummaryChange; renderQuote: (q: FillQuote) => ReactNode }) {
  const { t } = useTranslation()
  const matrix = matrixName(change.matrixGuid)
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, lineHeight: 1.5 }}>
      <span style={{ color: 'var(--text-secondary)' }}>
        {matrix === undefined ? t('labiia.ai.fill.fail.noMatrix') : t(change.used ? 'labiia.ai.draft.used' : 'labiia.ai.draft.whereToUse', { matrix, row: change.row })}
      </span>
      <div className="user-text" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{change.text}</div>
      <DraftWarnings change={change} />
      {change.quotes.map((q, i) => <div key={i}>{renderQuote(q)}</div>)}
    </div>
  )
}

/** What keeps a draft from being taken without a look. */
export function DraftWarnings({ change }: { change: DraftSummaryChange }) {
  const { t } = useTranslation()
  return (
    <>
      {change.insufficient && <div role="note" style={PROBLEM}>{t('labiia.ai.draft.insufficient')}</div>}
      {change.problem === 'quote' && <div role="note" style={PROBLEM}>{t(change.quotes.length > 0 ? 'labiia.ai.draft.someUnfound' : 'labiia.ai.draft.noQuote')}</div>}
      {change.problem === 'hidden' && <div role="note" style={PROBLEM}>{t('labiia.ai.fill.problem.hidden')}</div>}
      {change.unfound?.map((quote) => <div key={quote} style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{t('labiia.ai.fill.unfound', { quote })}</div>)}
    </>
  )
}
