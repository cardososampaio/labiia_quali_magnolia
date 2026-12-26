/** Codes in Documents → Compare passages: the columns side by side, code by code. It only reads. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData } from '../../models/types'
import type { CellScope } from '../../utils/narrow-query'
import type { ColumnDef } from '../tables/columns'
import { ExportTableButton } from '../tables/ExportTableButton'
import { attributeColumns, segmentColumns } from '../tables/segment-columns'
import { openPassage } from '../dictionary/DictionaryResults'
import { useDocumentStore } from '../../stores/document-store'
import { comparedPassages, firstToCompare, groupedPassages, type ComparedColumn, type ComparedPassage } from './model'
import './compare-passages.css'

/** Read before "Show more" in each column of a code. */
const FIRST = 40

type Column = ComparedColumn & { isSubtotal?: boolean }

export function ComparePassages({ columns, counts, codeGuids, codes, everything, scopeOf, onClose }: {
  columns: Column[]
  /** How many passages each column has, to start with those that have some. */
  counts: number[]
  codeGuids: string[]
  codes: Map<string, { name: string; color?: string }>
  /** The project without the tool's filter, which `scopeOf` carries. */
  everything: AnalysisInitData
  scopeOf: (column: Column) => CellScope | undefined
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [columnIds, setColumnIds] = useState<string[]>(() => firstToCompare(columns, counts))
  const [chosenCodes, setChosenCodes] = useState<string[]>(() => codeGuids.slice(0, 1))
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [shown, setShown] = useState<Record<string, number>>({})

  // In the table's order; one that is no longer in the table is not compared.
  const compared = useMemo(() => columns.filter((c) => columnIds.includes(c.id)), [columns, columnIds])
  const themes = useMemo(() => codeGuids.filter((g) => chosenCodes.includes(g)), [codeGuids, chosenCodes])
  const passages = useMemo(() => comparedPassages(compared, themes, scopeOf, everything), [compared, themes, scopeOf, everything])
  const cells = useMemo(() => {
    const by = new Map<string, ComparedPassage[]>()
    for (const p of passages) by.set(`${p.codeGuid} ${p.columnId}`, [...(by.get(`${p.codeGuid} ${p.columnId}`) ?? []), p])
    return by
  }, [passages])

  const nameOf = (guid: string): string => codes.get(guid)?.name ?? guid
  const labels = new Map(columns.map((c) => [c.id, c.label]))
  const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const tableColumns = (): ColumnDef<ComparedPassage>[] => [
    { id: 'theme', header: () => t('analysis.code'), get: (p) => nameOf(p.codeGuid), kind: 'text', defaultVisible: true, width: 160 },
    { id: 'column', header: () => t('labiia.compare.column'), get: (p) => labels.get(p.columnId) ?? '', kind: 'text', defaultVisible: true, width: 160 },
    { id: 'who', header: () => t('labiia.compare.who'), get: (p) => p.who.map((w) => w.name).join('; ') || null, kind: 'text', defaultVisible: true, width: 160 },
    ...segmentColumns({ rows: passages, attributes: attributeColumns(passages, everything.categories as never) }).filter((c) => !['codes', 'codePaths', 'cases'].includes(c.id)) as ColumnDef<ComparedPassage>[]
  ]

  const passage = (p: ComparedPassage): JSX.Element => {
    const key = `${p.codeGuid} ${p.columnId} ${p.id}`
    const expanded = open.has(key)
    const place = p.page !== undefined ? t('results.page', { page: p.page }) : p.line !== undefined ? t('labiia.compare.line', { line: p.line }) : ''
    return (
      <li key={key} className={expanded ? 'expanded' : undefined}>
        <p className="user-text">
          {expanded && p.contextBefore && <span className="context">…{p.contextBefore}</span>}
          <mark>
            {p.parts.some((x) => x.text) ? p.parts.map((x) => (
              <span key={x.start} className={x.said ? undefined : 'others'} title={x.said ? undefined : t('labiia.cases.matrix.othersSpeech')}>{x.text}</span>
            )) : t('labiia.compare.noText')}
          </mark>
          {expanded && p.contextAfter && <span className="context">{p.contextAfter}…</span>}
        </p>
        <span className="labiia-compare-actions">
          {place && <span>{place}</span>}
          {(p.contextBefore || p.contextAfter) && (
            <button type="button" className="secondary" aria-expanded={expanded} onClick={() => setOpen((s) => { const next = new Set(s); if (!next.delete(key)) next.add(key); return next })}>
              {t(expanded ? 'labiia.compare.hideContext' : 'labiia.compare.showContext')}
            </button>
          )}
          <button type="button" className="secondary" onClick={() => {
            const selection = useDocumentStore.getState().sources.find((s) => s.guid === p.sourceGuid)?.selections.find((s) => s.guid === p.selectionGuid)
            if (selection?.pdfRegion || selection?.timeRange) useDocumentStore.getState().viewDocumentAt(p.sourceGuid, p.start, p.end, selection.pdfRegion, selection.timeRange)
            else openPassage(p)
          }}>{t('labiia.compare.open')}</button>
        </span>
      </li>
    )
  }

  const cell = (codeGuid: string, column: Column): JSX.Element => {
    const key = `${codeGuid} ${column.id}`
    const own = cells.get(key) ?? []
    const limit = shown[key] ?? FIRST
    return (
      <section key={column.id} className="labiia-compare-cell" aria-label={`${nameOf(codeGuid)} · ${column.label}`}>
        <h5>{column.label} <span>{t('labiia.cases.count.passages', { count: own.length })}</span></h5>
        {own.length === 0 && <p className="labiia-compare-empty">{t('labiia.compare.nothing')}</p>}
        {groupedPassages(own.slice(0, limit)).map((g) => (
          <div key={g.key} className="labiia-compare-group">
            <h6>{g.who.length > 0 && <strong>{g.who.map((w) => w.name).join(', ')}</strong>}<span>{g.place}</span></h6>
            <ul>{g.passages.map(passage)}</ul>
          </div>
        ))}
        {own.length > limit && (
          <button type="button" className="secondary" onClick={() => setShown((s) => ({ ...s, [key]: limit + FIRST }))}>
            {t('labiia.compare.more', { count: own.length - limit })}
          </button>
        )}
      </section>
    )
  }

  return (
    <div className="labiia-compare">
      <div className="labiia-compare-bar">
        <h3>{t('labiia.compare.title')}</h3>
        <ExportTableButton disabled={passages.length === 0} getTable={() => ({ rows: passages, columns: tableColumns(), title: t('labiia.compare.title') })} />
        <button type="button" className="secondary" autoFocus onClick={onClose}>{t('labiia.compare.back')}</button>
      </div>
      <div className="labiia-compare-choices">
        <fieldset>
          <legend>{t('labiia.compare.columns')}</legend>
          <div>
            {columns.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={columnIds.includes(c.id)} onChange={() => setColumnIds((s) => toggle(s, c.id))} />
                <span>{c.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{t('analysis.codes')}</legend>
          <div>
            {codeGuids.map((g) => (
              <label key={g}>
                <input type="checkbox" checked={chosenCodes.includes(g)} onChange={() => setChosenCodes((s) => toggle(s, g))} />
                <span>{nameOf(g)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {compared.length < 2 || themes.length === 0 ? (
        <p className="labiia-compare-empty" role="status">{t('labiia.compare.chooseMore')}</p>
      ) : themes.map((g) => (
        <section key={g} className="labiia-compare-theme">
          <h4><span className="color-pip" style={{ background: codes.get(g)?.color ?? '#888' }} />{nameOf(g)}</h4>
          <div className="labiia-compare-row">{compared.map((c) => cell(g, c))}</div>
        </section>
      ))}
    </div>
  )
}
