/** Every relation of the project in one table, which can be filtered, sorted and exported. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useTagStore } from '../../stores/tag-store'
import { openCodeTool } from '../code-tools/store'
import { analyticCodes } from '../system-codes'
import type { Link } from '../state/model'
import { useLabiiaState } from '../state/store'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import type { ColumnDef, GridState } from '../tables/columns'
import { applyGridState, visibleColumns } from '../tables/grid-model'
import { directionName, endLabel, kindName } from './describe'
import { linkTypeName, linkTypeOf } from './edit'
import { LinksDialog } from './LinksDialog'

export function relationColumns(t: (key: string) => string): ColumnDef<Link>[] {
  const column = (id: string, label: string, get: (l: Link) => string, more: Partial<ColumnDef<Link>> = {}): ColumnDef<Link> =>
    ({ id, header: () => t(`labiia.links.columns.${label}`), get, kind: 'text', defaultVisible: true, ...more })
  return [
    column('from', 'from', (l) => endLabel(l.from)),
    column('fromKind', 'fromKind', (l) => kindName(l.from.kind), { width: 90 }),
    column('type', 'type', (l) => linkTypeName(linkTypeOf(l.typeGuid))),
    column('to', 'to', (l) => endLabel(l.to)),
    column('toKind', 'toKind', (l) => kindName(l.to.kind), { width: 90 }),
    column('direction', 'direction', (l) => { const d = linkTypeOf(l.typeGuid)?.direction; return d ? directionName(d) : '' }, { width: 110 }),
    column('comment', 'comment', (l) => l.comment ?? '', { long: true }),
    column('author', 'author', (l) => l.createdBy ?? '', { width: 110 }),
    column('date', 'date', (l) => l.createdAt.slice(0, 10), { kind: 'date' })
  ]
}

export function ProjectRelations({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const { t, i18n } = useTranslation()
  const links = useLabiiaState((s) => s.data.links)
  // Names follow renamed codes and attributes.
  const codes = useCodeStore((s) => analyticCodes(s.codes))
  const categories = useTagStore((s) => s.categories)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the columns read from the stores
  const columns = useMemo(() => relationColumns(t), [t, codes, categories, i18n.language])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list when the names change
  const rows = useMemo(() => [...links], [links, columns])
  const [state, setState] = useState<GridState>(() => ({ columnIds: columns.map((c) => c.id), sort: [], filters: {} }))

  return (
    <LinksDialog wide title={t('labiia.links.allTitle')} onClose={onClose}>
      <div className="labiia-links-grid">
        <GridView
          rows={rows}
          columns={columns}
          rowKey={(l) => l.guid}
          state={state}
          onStateChange={setState}
          onOpenRow={(l) => {
            const end = l.from.kind !== 'category' ? l.from : l.to
            if (end.kind === 'category') return
            ;(onBack ?? onClose)()
            openCodeTool('relations', end.guid)
          }}
          label={t('labiia.links.allTitle')}
          emptyText={t('labiia.links.noneInProject')}
        />
      </div>
      <div className="modal-actions">
        <ExportTableButton
          disabled={links.length === 0}
          getTable={() => ({
            rows: applyGridState(rows, columns, state, i18n.language),
            columns: visibleColumns(columns, state.columnIds),
            title: t('labiia.links.allTitle')
          })}
        />
        {onBack && <button type="button" className="secondary" onClick={onBack}>{t('labiia.links.back')}</button>}
        <button type="button" onClick={onClose}>{t('common.close')}</button>
      </div>
    </LinksDialog>
  )
}
