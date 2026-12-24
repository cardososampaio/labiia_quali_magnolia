/**
 * The agreement tool's "Attributes" tab: the figures for each attribute of
 * one value, and the items the coders answered differently.
 */
import { useMemo, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useProjectStore } from '../../stores/project-store'
import {
  cellStyle, emptyPane, headStyle, noteStyle, strengthTint
} from '../../components/Analysis/intercoder/IntercoderResults'
import { formatMetric, pairLabel } from '../../components/Analysis/intercoder/intercoder-tables'
import type { CoderProject, MatchedDoc } from '../../components/Analysis/intercoder/intercoder-model'
import { ExportTableButton } from '../tables/ExportTableButton'
import { GridView } from '../tables/GridView'
import type { ColumnDef, GridState } from '../tables/columns'
import { alphaShown, compareAttributes, type Answer, type AttributeAgreement, type AttributeFigures } from './attribute-model'
import { coderNames } from './names'

interface Divergent {
  key: string
  attribute: string
  item: AttributeFigures['divergences'][number]['item']
  answers: Answer[]
}

const round = (v: number | null, digits: number): number | null => (v === null ? null : Number(v.toFixed(digits)))

export function AttributeAgreementTab({ coders, docs, chosenDocs }: {
  coders: CoderProject[]
  /** The documents compared: the chosen ones, or all. */
  docs: MatchedDoc[]
  chosenDocs: boolean
}) {
  const { t, i18n } = useTranslation()
  const projectName = useProjectStore((s) => s.name)
  const result = useMemo(() => compareAttributes(coders, docs), [coders, docs])
  const names = useMemo(() => coderNames(result.coders), [result])
  const snap = useMemo(
    () => ({ coders: names.map((label) => ({ label, fileName: '' })), results: { pairs: result.pairs } }) as unknown as Parameters<typeof pairLabel>[0],
    [names, result]
  )
  const withAlpha = alphaShown(result)

  const divergent = useMemo(() => result.attributes.flatMap((a) => a.divergences.map((d): Divergent => (
    { key: `${a.key}|${d.item.key}`, attribute: a.name, item: d.item, answers: d.answers }
  ))), [result])

  const answerText = (a: Answer): string =>
    a === undefined ? t('labiia.agreement.noItem') : a === null ? '—' : a.absent ? t(`labiia.attributes.${a.absent}`) : a.text

  const columns: ColumnDef<Divergent>[] = [
    { id: 'attribute', header: () => t('labiia.agreement.attribute'), get: (r) => r.attribute, kind: 'text', defaultVisible: true, width: 170 },
    { id: 'kind', header: () => t('labiia.agreement.kind'), get: (r) => t(`labiia.agreement.kinds.${r.item.kind}`), kind: 'text', defaultVisible: true, width: 120 },
    { id: 'item', header: () => t('labiia.agreement.item'), get: (r) => r.item.name, kind: 'text', defaultVisible: true, width: 240 },
    ...names.map((name, i): ColumnDef<Divergent> => (
      { id: `coder-${i}`, header: () => name, get: (r) => answerText(r.answers[i]), kind: 'text', defaultVisible: true, width: 160 }
    ))
  ]
  const [look, setLook] = useState<GridState | null>(null)
  const state: GridState = look?.columnIds.every((id) => columns.some((c) => c.id === id))
    ? look
    : { columnIds: columns.map((c) => c.id), sort: [], filters: {} }

  // The export button hides what is marked, when the person asks it to.
  const divergencesTable = () => ({
    rows: divergent,
    columns,
    title: t('labiia.agreement.differences'),
    fileName: `${projectName} - ${t('labiia.agreement.differences')}`
  })

  const figureColumns = (): ColumnDef<AttributeFigures>[] => {
    const column = (id: string, header: string, get: (a: AttributeFigures) => string | number | null, kind: 'text' | 'number' = 'number'): ColumnDef<AttributeFigures> =>
      ({ id, header: () => header, get, kind, defaultVisible: true })
    return [
      column('attribute', t('labiia.agreement.attribute'), (a) => a.name, 'text'),
      column('compared', t('labiia.agreement.compared'), (a) => a.compared),
      column('incomplete', t('labiia.agreement.incomplete'), (a) => a.incomplete),
      ...result.pairs.flatMap((_, p) => [
        column(`n${p}`, `${pairLabel(snap, p)}: ${t('labiia.agreement.compared')}`, (a) => a.pairs[p].n),
        column(`p${p}`, `${pairLabel(snap, p)}: ${t('intercoder.metricAgreement')} (%)`, (a) => round(a.pairs[p].percent === null ? null : a.pairs[p].percent! * 100, 1)),
        column(`k${p}`, `${pairLabel(snap, p)}: ${t('intercoder.metricKappa')}`, (a) => round(a.pairs[p].kappa, 2))
      ]),
      ...(withAlpha ? [column('alpha', t('intercoder.metricAlpha'), (a) => round(a.alpha, 2))] : [])
    ]
  }

  const figure = (v: number | null, metric: 'agreement' | 'kappa' | 'alpha', key: string) => (
    <td key={key} style={{
      ...cellStyle, textAlign: 'center', color: v === null ? 'var(--text-muted)' : undefined,
      background: v === null || metric === 'agreement' ? undefined : strengthTint(v, metric)
    }}>
      {formatMetric(v, metric)}
    </td>
  )

  const notes = (a: AttributeAgreement): string[] => [
    a.casesLeftOut ? t('labiia.agreement.casesLeftOut') : t(chosenDocs ? 'labiia.agreement.chosenDocuments' : 'labiia.agreement.allDocuments'),
    a.without.length ? t('labiia.agreement.withoutAttributes', { names: a.without.join(', ') }) : '',
    a.multiValued.length ? t('labiia.agreement.multiValued', { names: a.multiValued.join(', ') }) : ''
  ].filter(Boolean)

  if (result.coders.length < 2) return <div style={boxStyle}>{t('labiia.agreement.needAttributes')}</div>

  return (
    <div>
      <div style={{ ...noteStyle, marginTop: 14 }}>{t('labiia.agreement.attributesIntro')} {notes(result).join(' ')}</div>
      {result.attributes.length === 0 ? (
        <div style={boxStyle}>{t('labiia.agreement.noAttributes')}</div>
      ) : (
        <>
          <div style={{ ...barStyle, marginBottom: 6 }}>
            <span style={{ ...noteStyle, marginBottom: 0, flex: 1 }}>{t('labiia.agreement.undefinedNote')}</span>
            <ExportTableButton
              className="secondary"
              getTable={() => ({
                rows: result.attributes, columns: figureColumns(), title: t('labiia.agreement.attributeFigures'),
                fileName: `${projectName} - ${t('labiia.agreement.attributeFigures')}`
              })}
            />
          </div>
          <div style={{ overflow: 'auto', maxHeight: 360, background: 'var(--bg-panel)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
            <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 11, minWidth: '100%' }}>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} style={{ ...headStyle, textAlign: 'start', minWidth: 180 }}>{t('labiia.agreement.attribute')}</th>
                  <th scope="col" rowSpan={2} style={headStyle} title={t('labiia.agreement.comparedTitle')}>{t('labiia.agreement.compared')}</th>
                  <th scope="col" rowSpan={2} style={headStyle} title={t('labiia.agreement.incompleteTitle')}>{t('labiia.agreement.incomplete')}</th>
                  {result.pairs.map((_, p) => <th key={p} scope="colgroup" colSpan={2} style={headStyle}>{pairLabel(snap, p)}</th>)}
                  {withAlpha && <th scope="col" rowSpan={2} style={headStyle} title={t('labiia.agreement.alphaTitle')}>{t('intercoder.metricAlpha')}</th>}
                </tr>
                <tr>
                  {result.pairs.flatMap((_, p) => [
                    <th key={`a${p}`} scope="col" style={{ ...headStyle, fontWeight: 500 }}>{t('intercoder.metricAgreement')}</th>,
                    <th key={`k${p}`} scope="col" style={{ ...headStyle, fontWeight: 500 }}>{t('intercoder.metricKappa')}</th>
                  ])}
                </tr>
              </thead>
              <tbody>
                {result.attributes.map((a) => (
                  <tr key={a.key}>
                    <th scope="row" style={{ ...cellStyle, textAlign: 'start', fontWeight: 600 }}>{a.name}</th>
                    <td style={{ ...cellStyle, textAlign: 'center' }}>{a.compared}</td>
                    <td style={{ ...cellStyle, textAlign: 'center' }}>{a.incomplete}</td>
                    {a.pairs.flatMap((pair, p) => [figure(pair.percent, 'agreement', `a${p}`), figure(pair.kappa, 'kappa', `k${p}`)])}
                    {withAlpha && figure(a.alpha, 'alpha', 'alpha')}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ ...barStyle, margin: '14px 0 6px' }}>
            <strong style={{ fontSize: 12, flex: 1 }}>{t('labiia.agreement.differences')}</strong>
            <ExportTableButton className="secondary" disabled={divergent.length === 0} getTable={divergencesTable} />
          </div>
          <div style={{ height: 320 }}>
            <GridView
              key={i18n.language}
              rows={divergent}
              columns={columns}
              rowKey={(r) => r.key}
              state={state}
              onStateChange={setLook}
              label={t('labiia.agreement.differences')}
              emptyText={t('labiia.agreement.noAttributeDifferences')}
            />
          </div>
        </>
      )}
    </div>
  )
}

const barStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10 }
const boxStyle: CSSProperties = { ...emptyPane, padding: '30px 20px', marginTop: 8, background: 'var(--bg-panel)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }
