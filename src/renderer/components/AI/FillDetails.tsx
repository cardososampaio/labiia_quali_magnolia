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
import { systemCodes } from '../../labiia/system-codes'
import { problemsOf, type FillProblem, type FillQuote, type FillRecordChange, type SetAttributeChange } from '../../utils/ai/fill'

type FillChange = SetAttributeChange | FillRecordChange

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
  const title = (c: FillChange): string => (c.type === 'setAttribute'
    ? categories.find((x) => x.guid === c.categoryGuid)?.name ?? t('labiia.ai.fill.gone')
    : types.find((x) => x.guid === c.typeGuid)?.name ?? t('labiia.ai.fill.gone'))
  const lines = (c: FillChange): Line[] => {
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
  const about = (c: FillChange): string => {
    const ref = c.type === 'setAttribute' ? c.subject : c.about
    return ref ? names(ref) || t('labiia.ai.fill.gone') : ''
  }
  const summary = (c: FillChange) => {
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
