/** The grid's columns, and what of them goes into an exported sheet. */
import { formatLocale, t } from '../../i18n'
import type { CellValue, ColumnDef } from '../tables/columns'
import { visibleColumns } from '../tables/grid-model'
import { cellValue, shownLocale, type GridAttribute, type GridKind, type GridLabels, type GridSubject } from './attribute-grid-model'
import type { Decimal } from '../tabular-import/values'
import { ID_COLUMN } from './attribute-sheet'

export const ATTRIBUTE_COLUMN = 'attr:'
const INFO_COLUMNS = ['name', 'identifier', 'type', 'folder']

export function gridLabels(): GridLabels {
  return {
    yes: t('labiia.attributes.yes'),
    no: t('labiia.attributes.no'),
    missing: t('labiia.attributes.missing'),
    notApplicable: t('labiia.attributes.notApplicable')
  }
}

/** The values offered for a cell of a closed list. */
export function choicesOf(attribute: GridAttribute, labels: GridLabels): string[] {
  const own = attribute.boolean
    ? [labels.yes, labels.no]
    : [...new Set([...attribute.options, ...attribute.known.values()])]
  return [...own, labels.missing, labels.notApplicable]
}

/** Numbers with the decimal mark of the screen: what the cell shows is what
 *  its editor opens with, and typing over it is read with the same mark. */
function written(value: CellValue, decimal: Decimal): CellValue {
  if (decimal === '.' || value === null) return value
  return String(value).split('; ').map((v) => (/^-?\d+\.\d+%?$/.test(v) ? v.replace('.', ',') : v)).join('; ')
}

export function gridColumns(
  kind: GridKind, attributes: readonly GridAttribute[], labels: GridLabels, readOnly: boolean
): ColumnDef<GridSubject>[] {
  const info = (id: 'name' | 'identifier' | 'type' | 'folder', width: number): ColumnDef<GridSubject> => ({
    id, header: () => t(`labiia.attributes.${id}`), get: (r) => r[id] || null, kind: 'text', defaultVisible: true, width
  })
  const { decimal } = shownLocale(formatLocale())
  return [
    info('name', 220),
    ...(kind === 'respondent' ? [info('identifier', 130)] : []),
    info('type', 110),
    ...(kind === 'document' ? [info('folder', 150)] : []),
    ...attributes.map((a): ColumnDef<GridSubject> => {
      let choices: string[] | undefined
      return {
        id: `${ATTRIBUTE_COLUMN}${a.guid}`,
        header: () => a.name,
        ...(a.type === 'numeric'
          ? {
              get: (r: GridSubject) => written(cellValue(a, r.key, labels), decimal),
              sortValue: (r: GridSubject) => cellValue(a, r.key, labels)
            }
          : { get: (r: GridSubject) => cellValue(a, r.key, labels) }),
        kind: a.type === 'numeric' ? 'number' : a.type === 'date' ? 'date' : 'text',
        defaultVisible: true,
        width: a.type === 'text' ? 180 : 130,
        editable: !readOnly,
        ...(a.type === 'list' && !a.many ? { options: () => (choices ??= choicesOf(a, labels)) } : {})
      }
    })
  ]
}

/** What says whose row it is comes first, always, so the sheet can be read
 *  back; then the attributes that are on screen. */
export function exportColumns(columns: ColumnDef<GridSubject>[], shownIds: string[]): ColumnDef<GridSubject>[] {
  return [
    { id: ID_COLUMN, header: () => ID_COLUMN, get: (r) => r.id, kind: 'text', defaultVisible: true },
    ...columns.filter((c) => INFO_COLUMNS.includes(c.id)),
    // Numbers leave as numbers, not as the screen writes them.
    ...visibleColumns(columns, shownIds)
      .filter((c) => c.id.startsWith(ATTRIBUTE_COLUMN))
      .map((c) => (c.sortValue ? { ...c, get: c.sortValue } : c))
  ]
}
