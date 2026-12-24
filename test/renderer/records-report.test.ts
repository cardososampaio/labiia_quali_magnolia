// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

import { i18n, t } from '../../src/renderer/i18n'
import type { TextSource } from '../../src/renderer/models/types'
import { buildReportHtml, reportItemTypeLabel, resolveItemLabel, type ReportItem } from '../../src/renderer/components/Analysis/report-export'
import { recordTypeDrop } from '../../src/renderer/components/Analysis/report-records'
import { createRecord, createRecordType, deleteRecordType } from '../../src/renderer/labiia/records/edit'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'

// The table of records in a report: a row for each record, the two answers
// named, the passages only when asked for, and a notice for a type that is gone.

let typeGuid = ''

beforeEach(async () => {
  await i18n.changeLanguage('es')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes([])
  useDocumentStore.setState({
    sources: ['Zoe', 'Ana'].map((name, i) => ({ guid: `D${i}`, name, sourceType: 'text', selections: [] }) as unknown as TextSource),
    sourceContents: { D0: 'Pidió <una ley> ayer.', D1: 'No dijo nada.' }, folders: [], sourceFolder: {}
  })
  useLabiiaState.setState({ data: EMPTY_DATA, events: [], inEffect: [] })
  typeGuid = createRecordType({
    name: 'Propuesta',
    fields: [
      { guid: 'F1', name: 'Qué', type: 'text', cardinality: 'one' },
      { guid: 'F2', name: 'Costo', type: 'numeric', cardinality: 'one' }
    ]
  })!
  createRecord({ typeGuid, passages: [{ sourceGuid: 'D0', selectionGuid: '', start: 6, end: 15 }], values: { F1: { state: 'filled', values: ['una <ley>'] }, F2: { state: 'missing' } } })
  createRecord({ typeGuid, passages: [{ sourceGuid: 'D1', selectionGuid: '', start: 0, end: 7 }], values: { F2: { state: 'notApplicable' } } })
})

const item = (evidence?: boolean): ReportItem => ({ id: 'i1', kind: 'record-table', typeGuid, ...(evidence === undefined ? {} : { evidence }) })
const page = (items: ReportItem[]) => new DOMParser().parseFromString(buildReportHtml('R', items, 'hoy'), 'text/html')
const cells = (doc: Document) => [...doc.querySelectorAll('.report-records-table tbody tr')].map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent))

describe('a table of records in a report', () => {
  it('has a row for each record, by whom it is about, with the two answers named', () => {
    const doc = page([item()])
    expect([...doc.querySelectorAll('.report-records-table th')].map((h) => h.textContent)).toEqual([t('labiia.records.table.col.about'), 'Qué', 'Costo'])
    expect(cells(doc)).toEqual([
      ['Ana', '', t('labiia.records.state.notApplicable')],
      ['Zoe', 'una <ley>', t('labiia.records.state.missing')]
    ])
    expect(doc.querySelector('.rr-evidence')).toBeNull()
    expect(doc.querySelector('.report-records .report-item-head')!.textContent).toContain('Propuesta')
  })

  it('cites the passages of each row, numbered, when asked', () => {
    const doc = page([item(true)])
    expect(cells(doc).map((r) => r.slice(0, 2))).toEqual([['1', 'Ana'], ['2', 'Zoe']])
    const quotes = [...doc.querySelectorAll('.rr-record')].map((r) => r.textContent)
    expect(quotes).toEqual(['1. Ana“No dijo”Ana', '2. Zoe“<una ley>”Zoe'])
  })

  it('says that a deleted type is gone', () => {
    const before = item(true)
    deleteRecordType(typeGuid)
    expect(resolveItemLabel(before)).toBe(t('labiia.records.report.deletedType'))
    expect(page([before]).querySelector('.report-records .empty')!.textContent).toBe(t('labiia.records.report.deletedType'))
  })

  it('is named in the list and made from a dragged record type', () => {
    expect([reportItemTypeLabel(item()), resolveItemLabel(item())]).toEqual([t('labiia.records.report.kind'), 'Propuesta'])
    expect(recordTypeDrop(JSON.stringify({ typeGuid, name: 'Propuesta' }))).toMatchObject([{ kind: 'record-table', typeGuid }])
    expect(recordTypeDrop('nada')).toEqual([])
  })
})
