/**
 * The tables of a dictionary analysis: how much of each category each text
 * has, every place found, and how each term did. The same columns serve the
 * screen, the exported file and the report.
 */
import type { SourceType, AnalysisInitData } from '../../models/types'
import { t } from '../../i18n'
import { stripFormatting } from '../../utils/strip-formatting'
import type { ColumnDef } from '../tables/columns'
import type { SegmentRow } from '../tables/segment-rows'
import { codePoints } from '../text-match/positions'
import { readCategory, type Dictionary } from './model'
import type { Decisions, DictionaryResult, MatrixRow, TermRow } from './run'

const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})

// ── Texts × categories ────────────────────────────────────────────────

export type Measure = 'count' | 'terms' | 'presence' | 'rate'
export const MEASURES: readonly Measure[] = ['count', 'terms', 'presence', 'rate']

/** For every thousand words; nothing to say of a text without words. */
const rate = (kept: number, words: number): number | null => (words ? Math.round((kept / words) * 100_000) / 100 : null)

/** `category:3` is the fourth category of the result. */
export const categoryOfColumn = (id: string): number | undefined => (id.startsWith('category:') ? Number(id.slice(9)) : undefined)

export function matrixColumns(result: DictionaryResult, measure: Measure, reviewed: boolean): ColumnDef<MatrixRow>[] {
  const number = (id: string, header: string, get: (r: MatrixRow) => number | null): ColumnDef<MatrixRow> =>
    ({ id, header: () => header, get, kind: 'number', defaultVisible: true, width: Math.min(220, Math.max(96, header.length * 8 + 28)) })
  return [
    { id: 'text', header: () => tt('col.text'), get: (r) => r.label, kind: 'text', defaultVisible: true, width: 260, pinned: true },
    number('words', tt('col.words'), (r) => r.words),
    ...result.categories.map((c, i) => number(`category:${i}`, c.name || tt('unnamed'), (r) => {
      const cell = r.cells[i]
      switch (measure) {
        case 'count': return cell.kept
        case 'terms': return cell.terms
        case 'presence': return cell.kept ? 1 : 0
        case 'rate': return rate(cell.kept, r.words)
      }
    })),
    measure === 'rate'
      ? number('total', tt('col.totalRate'), (r) => rate(r.total.kept, r.words))
      : number('total', tt('col.total'), (r) => r.total.kept),
    // What was found before the review took anything out.
    ...(reviewed ? [number('found', tt('col.found'), (r) => r.total.found)] : [])
  ]
}

// ── Passages ──────────────────────────────────────────────────────────

export interface PassageRow extends SegmentRow {
  /** What its decision is kept by. */
  key: string
  category: number
  categoryName: string
  term: string
  units: number[]
  unitName: string
  decision: 'accepted' | 'excluded' | undefined
}

const CONTEXT = 120
const oneLine = (text: string): string => text.replace(/\s+/g, ' ')

export function passageRows(result: DictionaryResult, decisions: Decisions, labels: AnalysisInitData['surveyEntityLabels']): PassageRow[] {
  return result.occurrences.map((o): PassageRow => {
    const read = result.reading.texts[o.text]
    const context = codePoints(read.text).context(o.start, o.end, CONTEXT)
    const plain = (text: string): string => oneLine(read.sourceType === 'text' ? text : stripFormatting(text, read.sourceType as SourceType))
    const names = labels?.[o.sourceGuid]
    const category = result.categories[o.category]
    return {
      id: `${o.key}|${o.term}`,
      key: o.key,
      origin: 'match',
      sourceGuid: o.sourceGuid,
      sourceName: read.sourceName,
      folderPath: '',
      start: o.start,
      end: o.end,
      text: plain(o.match),
      contextBefore: plain(context.before),
      contextAfter: plain(context.after),
      raw: { type: read.sourceType, text: o.match, before: context.before, after: context.after },
      ...(o.cell ? {
        respondent: { id: o.cell.respondentId, label: names?.respondents[o.cell.respondentId] ?? o.cell.respondentId },
        question: { id: o.cell.questionId, label: names?.questions[o.cell.questionId] ?? o.cell.questionId }
      } : {}),
      codes: [], cases: [], attributes: {},
      category: o.category,
      categoryName: category.name || tt('unnamed'),
      term: category.terms[o.term].label,
      units: o.units,
      unitName: o.units.map((u) => result.units[u].label).join('; '),
      decision: decisions[o.key]
    }
  })
}

export const decisionName = (decision: PassageRow['decision']): string => tt(`decision.${decision ?? 'pending'}`)

export function passageColumns(result: DictionaryResult, unit: string): ColumnDef<PassageRow>[] {
  const survey = result.occurrences.some((o) => o.cell)
  const text = (id: string, header: () => string, get: (r: PassageRow) => string | null, more: Partial<ColumnDef<PassageRow>> = {}): ColumnDef<PassageRow> =>
    ({ id, header, get, kind: 'text', defaultVisible: true, ...more })
  const names = [...new Set(result.categories.map((c) => c.name || tt('unnamed')))]
  return [
    text('decision', () => tt('col.decision'), (r) => decisionName(r.decision), {
      width: 100, options: () => ([undefined, 'accepted', 'excluded'] as const).map(decisionName)
    }),
    text('category', () => tt('col.category'), (r) => r.categoryName, { width: 140, options: () => names }),
    text('term', () => tt('col.term'), (r) => r.term, { width: 130 }),
    text('left', () => t('labiia.tables.col.left'), (r) => r.contextBefore, { width: 260, long: true, align: 'end' }),
    text('match', () => tt('col.match'), (r) => r.text, { width: 140, emphasis: true }),
    text('right', () => t('labiia.tables.col.right'), (r) => r.contextAfter, { width: 260, long: true }),
    ...(unit === 'case' ? [text('unit', () => tt('col.case'), (r) => r.unitName, { width: 150 })] : []),
    text('document', () => t('labiia.tables.col.document'), (r) => r.sourceName, { width: 170 }),
    ...(survey ? [
      text('respondent', () => t('labiia.tables.col.respondent'), (r) => r.respondent?.label ?? null, { width: 140 }),
      text('question', () => t('labiia.tables.col.question'), (r) => r.question?.label ?? null, { width: 180 })
    ] : [])
  ]
}

// ── Terms ─────────────────────────────────────────────────────────────

export function termColumns(reviewed: boolean): ColumnDef<TermRow>[] {
  return [
    { id: 'category', header: () => tt('col.category'), get: (r) => r.category || tt('unnamed'), kind: 'text', defaultVisible: true, width: 180 },
    { id: 'term', header: () => tt('col.term'), get: (r) => r.term, kind: 'text', defaultVisible: true, width: 200 },
    { id: 'kept', header: () => tt('col.occurrences'), get: (r) => r.kept, kind: 'number', defaultVisible: true, width: 110 },
    ...(reviewed ? [{ id: 'found', header: () => tt('col.found'), get: (r: TermRow) => r.found, kind: 'number' as const, defaultVisible: true, width: 140 }] : []),
    { id: 'units', header: () => tt('col.texts'), get: (r) => r.units, kind: 'number', defaultVisible: true, width: 90 },
    { id: 'forms', header: () => tt('col.forms'), get: (r) => r.forms.join('; '), kind: 'text', defaultVisible: true, width: 320, long: true }
  ]
}

// ── The dictionary itself ─────────────────────────────────────────────

export interface FormRow { category: string; term: string; variant: string }

/** One row per form, as the import reads it back. */
export function formRows(dictionary: Dictionary): FormRow[] {
  return dictionary.categories.flatMap((c) =>
    readCategory(c, false).terms.flatMap(({ label, forms }) =>
      (forms.length > 1 ? forms.slice(1) : ['']).map((variant) => ({ category: c.name.trim() || tt('unnamed'), term: label, variant }))))
}

export function formColumns(): ColumnDef<FormRow>[] {
  return (['category', 'term', 'variant'] as const).map((id) =>
    ({ id, header: () => tt(`file.${id}`), get: (r) => r[id], kind: 'text', defaultVisible: true, width: 180 }))
}
