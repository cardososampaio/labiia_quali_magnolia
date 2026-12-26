/**
 * A table about to be exported, with what is marked hidden: passages are cut
 * at their places in the documents, and every other cell, heading and name
 * has the terms and the quoted copies replaced.
 */
import { useDocumentStore } from '../../stores/document-store'
import type { ExportableTable } from '../tables/ExportTableButton'
import type { EvidenceLine, RecordRow } from '../records/records-table-model'
import type { SegmentRow } from '../tables/segment-rows'
import { stripFormatting } from '../../utils/strip-formatting'
import { MASK } from './mask'
import type { OutputMask } from './output'

const isPassage = (row: unknown): row is SegmentRow =>
  !!row && typeof row === 'object' && 'sourceGuid' in row && 'contextBefore' in row && 'contextAfter' in row

function passageRow(mask: OutputMask, row: SegmentRow): SegmentRow {
  const raw = row.raw
  const masked = mask.result({
    sourceGuid: row.sourceGuid,
    sourceName: row.sourceName,
    selectionGuid: row.selectionGuid ?? '',
    startPosition: row.start,
    endPosition: row.end,
    matchedText: raw?.text ?? row.text,
    contextBefore: raw?.before ?? row.contextBefore,
    contextAfter: raw?.after ?? row.contextAfter,
    matchedCodes: [],
    ...(row.respondent && row.question ? { surveyCell: { respondentId: row.respondent.id, questionId: row.question.id } } : {}),
    ...(row.timeStart === undefined ? {} : { timeRange: { startTime: row.timeStart, endTime: row.timeEnd ?? row.timeStart } }),
    ...(row.matchedForm === undefined ? {} : { matchedForm: row.matchedForm })
  })
  const plain = (text: string): string => (raw && text ? stripFormatting(text, raw.type as never) : text)
  return {
    ...row,
    raw: undefined,
    text: plain(masked.matchedText),
    contextBefore: plain(masked.contextBefore),
    contextAfter: plain(masked.contextAfter),
    ...(row.matchedForm === undefined ? {} : { matchedForm: masked.matchedForm })
  }
}

export function maskTable<R>(mask: OutputMask, table: ExportableTable<R>): ExportableTable<R> {
  return {
    rows: table.rows.map((row) => (isPassage(row) ? (passageRow(mask, row) as unknown as R) : row)),
    columns: table.columns.map((column) => ({
      ...column,
      header: () => mask.free(column.header()),
      get: (row: R) => {
        const value = column.get(row)
        return typeof value === 'string' ? mask.free(value) : value
      }
    })),
    title: mask.free(table.title),
    fileName: table.fileName === undefined ? undefined : mask.fileName(table.fileName)
  }
}

/** Passages kept as evidence, each cut at its place in its document. */
export function evidenceMasker(mask: OutputMask): (line: EvidenceLine) => EvidenceLine {
  const sources = new Map(useDocumentStore.getState().sources.map((s) => [s.guid, s]))
  return (line) => {
    const { evidence } = line
    const selection = sources.get(evidence.sourceGuid)?.selections.find((s) => s.guid === evidence.selectionGuid)
    const marked = mask.marks(evidence.sourceGuid).some((m) => m.guid === evidence.selectionGuid)
    const place = { sourceGuid: evidence.sourceGuid, cell: selection?.surveyCell ?? evidence.surveyCell }
    const text = marked && line.text ? MASK : mask.text(place, line.text, selection?.startPosition ?? evidence.start ?? 0)
    return { ...line, documentName: mask.free(line.documentName), text }
  }
}

/** A records table's rows, whose evidence column shows passages of documents. */
export function maskRecordRows(mask: OutputMask, rows: RecordRow[]): RecordRow[] {
  const masked = evidenceMasker(mask)
  return rows.map((row) => ({ ...row, passages: () => row.passages().map(masked) }))
}
