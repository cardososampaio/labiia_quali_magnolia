/** Who has a combination, and from each one the passages that show it. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ColumnDef, GridState } from '../tables/columns'
import { GridView } from '../tables/GridView'
import { passagesOf, type CodedUnit, type Pattern } from './model'

export function PatternMembers({ pattern, name, units, onOpen }: {
  pattern: Pattern
  name: string
  units: CodedUnit[]
  /** Lists the unit's passages with these codes, in the query results. */
  onOpen: (unit: CodedUnit) => void
}): JSX.Element {
  const { t, i18n } = useTranslation()
  const columns = useMemo((): ColumnDef<CodedUnit>[] => [
    { id: 'unit', header: () => t('labiia.patterns.member'), get: (u) => u.label, kind: 'text', defaultVisible: true, width: 420 },
    { id: 'passages', header: () => t('labiia.patterns.passages'), get: (u) => passagesOf(u, pattern), kind: 'number', defaultVisible: true, width: 200 }
  ], [pattern, i18n.language]) // eslint-disable-line react-hooks/exhaustive-deps
  const [grid, setGrid] = useState<GridState>(() => ({ columnIds: columns.map((c) => c.id), sort: [], filters: {} }))
  const opens = (u: CodedUnit): boolean => passagesOf(u, pattern) > 0
  return (
    <section className="analysis-section" aria-label={t('labiia.patterns.membersOf', { name })}>
      <h3>{t('labiia.patterns.membersOf', { name })}</h3>
      {pattern.codes.length > 0 && <p>{t('labiia.patterns.openHelp')}</p>}
      <div className="labiia-patterns-members">
        <GridView
          rows={units}
          columns={columns}
          rowKey={(u) => u.id}
          state={grid}
          onStateChange={setGrid}
          isLink={(u, c) => c.id === 'unit' && opens(u)}
          onOpenRow={(u) => { if (opens(u)) onOpen(u) }}
          label={t('labiia.patterns.membersOf', { name })}
          emptyText=""
        />
      </div>
    </section>
  )
}
