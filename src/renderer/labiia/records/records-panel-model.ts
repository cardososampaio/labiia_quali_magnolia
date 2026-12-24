/**
 * The rows of the Records panel: each type with its records under it, what
 * each record says about itself, and what a search or "this document" keeps.
 */
import { foldForSearch } from '../../utils/apply-coding'
import type { ExtractionRecord, FieldDef, RecordType, SubjectRef } from '../state/model'
import { showValue } from './field-values'

/** Records being dragged: a JSON list of guids. */
export const RECORDS_DRAG_TYPE = 'application/x-labiia-records'
/** A record type being dragged: `{ typeGuid, name }`. */
export const RECORD_TYPE_DRAG_TYPE = 'application/x-labiia-record-type'

export type PanelRow =
  | { kind: 'type'; key: string; type: RecordType; count: number; expanded: boolean }
  | { kind: 'record'; key: string; type: RecordType; record: ExtractionRecord; name: string }

export interface PanelFilter {
  search: string
  /** Only the records about this document, or with evidence in it. */
  documentGuid?: string | null
  /** Types whose records are folded away. */
  collapsed: ReadonlySet<string>
  /** Whom a record is about, in words; '' for nobody. */
  nameOf: (about: SubjectRef | undefined) => string
  language: string
}

export function inDocument(record: ExtractionRecord, sourceGuid: string): boolean {
  const about = record.about
  return (!!about && about.kind !== 'case' && about.sourceGuid === sourceGuid) || record.evidence.some((e) => e.sourceGuid === sourceGuid)
}

/** The first field somebody filled in, or else the first answered. */
export function firstAnswer(record: ExtractionRecord, type: RecordType): FieldDef | undefined {
  return type.fields.find((f) => record.values[f.guid]?.state === 'filled') ?? type.fields.find((f) => record.values[f.guid])
}

export function summaryOf(record: ExtractionRecord, type: RecordType, language: string): string {
  const field = firstAnswer(record, type)
  return field ? `${field.name}: ${showValue(field, record.values[field.guid], language)}` : ''
}

const searched = (record: ExtractionRecord, type: RecordType, name: string, language: string): string =>
  foldForSearch([name, record.note ?? '', ...type.fields.map((f) => showValue(f, record.values[f.guid], language))].join('\n'))

/** The types in the project's order; under each, its records by whom they are
 *  about. A search or a document leaves out the types with nothing to show. */
export function panelRows(types: readonly RecordType[], records: readonly ExtractionRecord[], filter: PanelFilter): PanelRow[] {
  const byType = new Map<string, ExtractionRecord[]>(types.map((t) => [t.guid, []]))
  for (const r of records) byType.get(r.typeGuid)?.push(r)
  const sought = foldForSearch(filter.search.trim())
  const narrowed = !!sought || !!filter.documentGuid
  const collator = new Intl.Collator(filter.language, { numeric: true, sensitivity: 'base' })
  const rows: PanelRow[] = []
  for (const type of types) {
    let own = byType.get(type.guid)!
    if (filter.documentGuid) own = own.filter((r) => inDocument(r, filter.documentGuid!))
    let named = own.map((record) => ({ record, name: filter.nameOf(record.about) }))
    if (sought && !foldForSearch(type.name).includes(sought)) {
      named = named.filter((n) => searched(n.record, type, n.name, filter.language).includes(sought))
    }
    if (narrowed && named.length === 0) continue
    const expanded = !!sought || !filter.collapsed.has(type.guid)
    rows.push({ kind: 'type', key: type.guid, type, count: named.length, expanded })
    if (!expanded) continue
    // Records about nobody go last.
    named.sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || collator.compare(a.name, b.name) || a.record.createdAt.localeCompare(b.record.createdAt))
    for (const n of named) rows.push({ kind: 'record', key: n.record.guid, type, record: n.record, name: n.name })
  }
  return rows
}

/** What goes with these records, to say before deleting them. */
export function lostWith(records: readonly ExtractionRecord[]): { records: number; passages: number; values: number } {
  return {
    records: records.length,
    passages: new Set(records.flatMap((r) => r.evidence.map((e) => `${r.typeGuid} ${e.sourceGuid} ${e.selectionGuid}`))).size,
    values: records.reduce((n, r) => n + Object.keys(r.values).length, 0)
  }
}
