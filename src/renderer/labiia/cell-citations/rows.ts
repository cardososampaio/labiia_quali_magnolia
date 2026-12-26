/**
 * The passages cited in the cells of a Framework Matrix, one per row: for
 * the table that is exported and for the report. Each says what the document
 * says now, or, when the passage is gone, what it said.
 */
import { buildDisplayRows, fullLabel, passagesInScope, type DisplayRow, type FrameworkMatrixConfig, type SummaryData } from '../../components/Analysis/framework-matrix-model'
import type { AnalysisInitData } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { t } from '../../i18n'
import type { ColumnDef } from '../tables/columns'
import { placeOf } from '../records/evidence'
import { evidenceReader, type EvidenceLine } from '../records/records-table-model'
import { evidenceMasker } from '../redaction/table'
import type { OutputMask } from '../redaction/output'
import type { CellCitation } from '../state/model'
import { labiiaData } from '../state/store'

/** `lost`: the passage, or its document, is no longer there. `outside`: it
 *  is, but is not among the cell's any more. */
export type CitationState = 'here' | 'outside' | 'lost'

export interface CitationRow {
  citation: CellCitation
  /** The groups the row is under. */
  group: string
  row: string
  codeGuid: string
  code: string
  line: EvidenceLine
  state: CitationState
}

/** The cells of a row in a code: its own, and those of cases merged into it. */
export const cellKeys = (row: Pick<DisplayRow, 'key' | 'absorbed'>, codeGuid: string): string[] => [row.key, ...row.absorbed ?? []].map((k) => `${k}|${codeGuid}`)

export function citationsByCell(citations: readonly CellCitation[], matrixGuid: string): Map<string, CellCitation[]> {
  const out = new Map<string, CellCitation[]>()
  for (const c of citations) {
    if (c.matrixGuid !== matrixGuid) continue
    const list = out.get(c.cell)
    if (list) list.push(c)
    else out.set(c.cell, [c])
  }
  return out
}

/** Where the cited passage is now; `passages`: the guids of the cell's. */
export function citationState(citation: CellCitation, passages: ReadonlySet<string>): CitationState {
  const selection = placeOf(citation.evidence)?.selection
  return !selection ? 'lost' : passages.has(selection.guid) ? 'here' : 'outside'
}

type Matrix = Pick<FrameworkMatrixConfig, 'rows' | 'codeGuids' | 'summaries'>

/** In the order of the matrix, each citation once, even when its row is in several groups. */
export function citationRows(data: SummaryData & Pick<AnalysisInitData, 'codes'>, matrix: Matrix, matrixGuid: string, mask: OutputMask | null = null): CitationRow[] {
  const cells = citationsByCell(labiiaData().citations, matrixGuid)
  if (cells.size === 0) return []
  const documents = useDocumentStore.getState()
  const read = evidenceReader(documents.sources, documents.sourceContents)
  const masked = mask ? evidenceMasker(mask) : (line: EvidenceLine): EvidenceLine => line
  const codeNames = new Map(data.codes.map((c) => [c.guid, c.name]))
  const out: CitationRow[] = []
  const told = new Set<string>()
  const chain: string[] = []
  for (const row of buildDisplayRows(data, { ...matrix, collapsed: [], cited: new Set(cells.keys()) }, { expandAll: true })) {
    chain.length = row.depth
    const group = chain.filter(Boolean).join(' > ')
    if (row.isGroup) chain[row.depth] = fullLabel(row)
    for (const codeGuid of matrix.codeGuids) {
      const own = cellKeys(row, codeGuid).flatMap((k) => cells.get(k) ?? []).filter((c) => !told.has(c.guid))
      if (own.length === 0) continue
      const passages = new Set(passagesInScope(data, row.scope, codeGuid).map((p) => p.selection.guid))
      for (const citation of own) {
        told.add(citation.guid)
        out.push({
          citation, group, row: fullLabel(row), codeGuid, code: codeNames.get(codeGuid) ?? t('framework.deletedCode'),
          line: masked(read(citation.evidence)), state: citationState(citation, passages)
        })
      }
    }
  }
  return out
}

export const stateText = (state: CitationState): string => (state === 'here' ? '' : t(`labiia.citations.state.${state}`))

export function citationColumns(rows: readonly CitationRow[]): ColumnDef<CitationRow>[] {
  const text = (id: string, header: string, get: ColumnDef<CitationRow>['get'], more: Partial<ColumnDef<CitationRow>> = {}): ColumnDef<CitationRow> =>
    ({ id, header: () => t(header), get, kind: 'text', defaultVisible: true, width: 160, ...more })
  return [
    ...(rows.some((r) => r.group) ? [text('group', 'framework.group', (r) => r.group || null)] : []),
    text('row', 'framework.row', (r) => r.row),
    text('code', 'analysis.code', (r) => r.code),
    text('role', 'labiia.citations.role', (r) => t(`labiia.citations.roles.${r.citation.role}`), { width: 110 }),
    text('passage', 'labiia.tables.col.text', (r) => r.line.text || null, { long: true, width: 420 }),
    text('document', 'labiia.tables.col.document', (r) => r.line.documentName, { width: 180 }),
    text('note', 'labiia.citations.note', (r) => r.citation.note ?? null, { long: true, width: 260 }),
    ...(rows.some((r) => r.state !== 'here') ? [text('state', 'labiia.citations.stateHeading', (r) => stateText(r.state) || null, { width: 220 })] : [])
  ]
}
