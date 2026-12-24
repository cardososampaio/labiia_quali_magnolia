/**
 * Under an item of the merge review, what its name alone doesn't say: in
 * which parts a record or a record type differs between the two copies, the
 * two answers side by side, and what an item needs that is not coming.
 */
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useMergeReviewStore } from '../../stores/merge-review-store'
import { showValue } from '../records/field-values'
import { subjectNames } from '../records/records-table-model'
import type { ExtractionRecord, Link, RecordType } from '../state/model'
import { inConflict } from './align'
import type { StateComparison, StateDiffItem } from './state-diff'

interface Line { part: string; label: string; mine: string; theirs: string; choice: boolean }

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function recordLines(item: StateDiffItem, comparison: StateComparison, language: string, words: (key: string, params?: Record<string, unknown>) => string): Line[] {
  const mine = item.mine as ExtractionRecord
  const theirs = item.theirs as ExtractionRecord
  const mineType = comparison.mine.data.recordTypes.find((t) => t.guid === mine.typeGuid)
  const theirType = comparison.theirs.data.recordTypes.find((t) => t.guid === theirs.typeGuid)
  const lines: Line[] = []
  const about = {
    mine: mine.about ? subjectNames(comparison.mine.sources, comparison.mine.codes)(mine.about) : '',
    theirs: theirs.about ? subjectNames(comparison.theirs.sources, comparison.theirs.codes)(theirs.about) : ''
  }
  if (!same(mine.about, theirs.about)) lines.push({ part: 'about', label: words('labiia.records.table.col.about'), ...about, choice: !!mine.about && !!theirs.about })
  const fields = new Map([...(theirType?.fields ?? []), ...(mineType?.fields ?? [])].map((f) => [f.guid, f]))
  for (const [guid, field] of fields) {
    const m = mine.values[guid]
    const t = theirs.values[guid]
    if (same(m, t)) continue
    lines.push({ part: guid, label: field.name, mine: showValue(field, m, language), theirs: showValue(field, t, language), choice: inConflict(field, m, t) })
  }
  if ((mine.note ?? '') !== (theirs.note ?? '')) {
    lines.push({ part: 'note', label: words('labiia.records.table.col.note'), mine: mine.note ?? '', theirs: theirs.note ?? '', choice: !!mine.note && !!theirs.note })
  }
  if (item.changedFields?.includes('evidence')) {
    const count = (r: ExtractionRecord): string => words('labiia.records.table.mergeRow', { count: r.evidence.length })
    lines.push({ part: 'evidence', label: words('labiia.records.table.col.evidence'), mine: count(mine), theirs: count(theirs), choice: false })
  }
  return lines
}

function typeNotes(item: StateDiffItem, words: (key: string, params?: Record<string, unknown>) => string): string[] {
  const mine = item.mine as RecordType
  const theirs = item.theirs as RecordType
  const myFields = new Map(mine.fields.map((f) => [f.guid, f]))
  const theirFields = new Map(theirs.fields.map((f) => [f.guid, f]))
  const list = (names: string[]): string => names.join(', ')
  const onlyHere = mine.fields.filter((f) => !theirFields.has(f.guid)).map((f) => f.name)
  const onlyThere = theirs.fields.filter((f) => !myFields.has(f.guid)).map((f) => f.name)
  const differ = theirs.fields.filter((f) => { const own = myFields.get(f.guid); return own && !same(own, f) }).map((f) => f.name)
  return [
    mine.name !== theirs.name ? words('labiia.merge.typeName', { mine: mine.name, theirs: theirs.name }) : '',
    onlyHere.length ? words('labiia.merge.fieldsHere', { names: list(onlyHere) }) : '',
    onlyThere.length ? words('labiia.merge.fieldsThere', { names: list(onlyThere) }) : '',
    differ.length ? words('labiia.merge.fieldsDiffer', { names: list(differ) }) : ''
  ].filter(Boolean)
}

export function StateItemDetail({ item, comparison }: { item: StateDiffItem; comparison: StateComparison }): JSX.Element | null {
  const { t, i18n } = useTranslation()
  const words = (key: string, params?: Record<string, unknown>): string => t(key, params ?? {})
  const approved = useMergeReviewStore((s) => s.approved)
  const apart = useMergeReviewStore((s) => s.casesApart)
  const toggleApart = useMergeReviewStore((s) => s.toggleApart)
  const taken = approved.labiia.has(item.guid)

  const lines = item.part === 'records' && item.bucket === 'bothDiffer' ? recordLines(item, comparison, i18n.language, words) : []
  const notes = item.part === 'recordTypes' && item.bucket === 'bothDiffer' ? typeNotes(item, words) : []

  // What an approved record or relation points at and would not be here.
  const warnings: string[] = []
  if (item.bucket === 'onlyTheirs' || item.bucket === 'bothDiffer') {
    const paired = new Set(comparison.samePairs.map(([, theirs]) => theirs))
    const documentMissing = (guid: string): boolean => !comparison.here.has(guid) && !paired.has(guid) && !approved.sources.has(guid)
    const documentName = (guid: string): string => comparison.theirs.sources.find((s) => s.guid === guid)?.name ?? ''
    if (item.part === 'records') {
      for (const guid of new Set((item.theirs as ExtractionRecord).evidence.map((e) => e.sourceGuid))) {
        if (documentMissing(guid)) warnings.push(words('labiia.merge.missingDocument', { name: documentName(guid) }))
      }
    }
    if (item.part === 'links') {
      const link = item.theirs as Link
      for (const end of [link.from, link.to]) {
        // A case comes with the relation; codes and attributes are chosen.
        if (end.kind === 'case' || comparison.here.has(end.guid)) continue
        if (end.kind === 'code' ? approved.codes.has(end.guid) : approved.tagCategories.has(end.guid)) continue
        warnings.push(words(end.kind === 'code' ? 'labiia.merge.missingCode' : 'labiia.merge.missingAttribute', { name: item.name }))
      }
    }
  }

  if (lines.length === 0 && notes.length === 0 && warnings.length === 0) return null

  return (
    <div style={boxStyle}>
      {notes.map((n) => <div key={n}>{n}</div>)}
      {lines.length > 0 && (
        <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed' }}>
          <thead>
            <tr>
              <th scope="col" style={{ ...cellStyle, width: '24%' }} />
              <th scope="col" style={cellStyle}>{t('labiia.merge.here')}</th>
              <th scope="col" style={cellStyle}>{t('labiia.merge.there')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const key = `${item.guid}\u0000${line.part}`
              const keep = apart.has(key)
              /** A value, chosen between when the two disagree and theirs is being taken. */
              const value = (text: string, side: 'mine' | 'theirs'): JSX.Element => {
                if (!line.choice || !taken) return <>{text || '—'}</>
                const checked = (side === 'mine') === keep
                return (
                  <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input type="radio" name={`labiia-merge-${key}`} checked={checked} onChange={() => { if (!checked) toggleApart(key) }} />
                    <span>{text}</span>
                  </label>
                )
              }
              return (
                <tr key={line.part}>
                  <th scope="row" style={cellStyle}>{line.label}</th>
                  <td style={cellStyle}>{value(line.mine, 'mine')}</td>
                  <td style={cellStyle}>{value(line.theirs, 'theirs')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {lines.length > 0 && <div style={{ color: 'var(--text-muted)' }}>{t(taken ? 'labiia.merge.recordTaken' : 'labiia.merge.recordLeft')}</div>}
      {warnings.map((w) => <div key={w} role="note" style={{ color: 'var(--text-secondary)' }}>⚠ {w}</div>)}
    </div>
  )
}

const boxStyle: CSSProperties = { margin: '0 0 8px 24px', fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 4 }
const cellStyle: CSSProperties = {
  border: '1px solid var(--border-color)', padding: '3px 6px', textAlign: 'start', verticalAlign: 'top',
  fontWeight: 'inherit', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'
}
