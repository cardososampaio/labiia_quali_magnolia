/** The table of new codes, on screen, in files and in reports, and the words of the figure. */
import { formatDate, t } from '../../i18n'
import type { ColumnDef } from '../tables/columns'
import type { ChartWords } from './chart'
import type { NewCodesRow } from './model'

/** The day here, as "2030-03-10". */
function day(iso: string): string {
  const d = new Date(iso)
  const two = (v: number): string => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

export function newCodesColumns(): ColumnDef<NewCodesRow>[] {
  return [
    { id: 'position', header: () => t('labiia.newCodes.order'), get: (r) => r.position, kind: 'number', defaultVisible: true, width: 70 },
    { id: 'document', header: () => t('labiia.newCodes.document'), get: (r) => r.name, kind: 'text', defaultVisible: true, width: 220 },
    {
      id: 'date', header: () => t('labiia.newCodes.firstCoded'), kind: 'date', defaultVisible: true, width: 170,
      get: (r) => (r.firstCodedAt ? day(r.firstCodedAt) : t('labiia.newCodes.undated')),
      sortValue: (r) => r.firstCodedAt
    },
    { id: 'count', header: () => t('labiia.newCodes.newCodes'), get: (r) => r.newCodes.length, kind: 'number', defaultVisible: true, width: 210 },
    { id: 'total', header: () => t('labiia.newCodes.total'), get: (r) => r.total, kind: 'number', defaultVisible: true, width: 140 },
    { id: 'names', header: () => t('labiia.newCodes.names'), get: (r) => r.newCodes.map((c) => c.name).join('; '), kind: 'text', defaultVisible: true, width: 420, long: true }
  ]
}

export function chartWords(): ChartWords {
  return {
    newCodes: t('labiia.newCodes.newCodes'),
    total: t('labiia.newCodes.total'),
    codes: t('labiia.newCodes.axisCodes'),
    documents: t('labiia.newCodes.axisDocuments'),
    undated: t('labiia.newCodes.undated'),
    tooltip: (row) => t('labiia.newCodes.tooltip', {
      position: row.position,
      name: row.name,
      date: row.firstCodedAt ? formatDate(new Date(row.firstCodedAt)) : t('labiia.newCodes.undated'),
      added: row.newCodes.length,
      total: row.total
    })
  }
}
