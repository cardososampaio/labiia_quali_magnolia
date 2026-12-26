/**
 * One row for each participant and code: what other programs need to compare
 * people. It says whether the person said something with the code and in how
 * many passages, with the person's attributes. No text goes in it, and the
 * name only when asked for: an identifier stands for the person.
 */
import type { AnalysisInitData } from '../../models/types'
import type { ColumnDef } from '../tables/columns'
import type { ExportableTable } from '../tables/ExportTableButton'
import { t } from '../../i18n'
import { subjectKey, tagValue } from '../attributes/subjects'
import { countCases } from './count-cases'
import { caseCategories } from './group-choices'

export interface PersonCode { caseGuid: string; codeGuid: string; passages: number }

export function peopleByCode(data: AnalysisInitData, sourceGuids: string[], codeGuids: string[]): PersonCode[] {
  const all = { id: 'all', sourceGuids }
  const { cells } = countCases(data, [all], new Map(), codeGuids)
  const eligible = cells[0]?.[0].eligible ?? []
  return eligible.flatMap((caseGuid) => codeGuids.map((codeGuid, i) => ({
    caseGuid, codeGuid, passages: cells[i][0].people.find((p) => p.caseGuid === caseGuid)?.passages ?? 0
  })))
}

export function peopleByCodeTable(data: AnalysisInitData, sourceGuids: string[], codeGuids: string[], withNames: boolean): ExportableTable<PersonCode> {
  const cases = data.labiia?.cases ?? []
  const digits = Math.max(2, String(cases.length).length)
  const identifiers = new Map(cases.map((c, i) => [c.codeGuid, `C${String(i + 1).padStart(digits, '0')}`]))
  const names = new Map(cases.map((c) => [c.codeGuid, c.name]))
  const codes = new Map(data.codes.map((c) => [c.guid, c.name]))
  const column = (id: string, header: () => string, kind: ColumnDef<PersonCode>['kind'], get: ColumnDef<PersonCode>['get']): ColumnDef<PersonCode> =>
    ({ id, header, kind, get, defaultVisible: true })

  const attributes = caseCategories(data).map((category) => {
    const values = data.tags.filter((x) => x.categoryGuid === category.guid)
    const absent = data.labiia?.attributeMeta[category.guid]?.absent ?? {}
    return column(`attribute:${category.guid}`, () => category.name, 'text', ({ caseGuid }) => {
      const own = values.filter((x) => data.labiia?.codeTagMembers[x.guid]?.includes(caseGuid)).map((x) => tagValue(x))
      if (own.length > 0) return own.join('; ')
      return t(absent[subjectKey({ kind: 'case', codeGuid: caseGuid })] === 'notApplicable' ? 'labiia.cases.count.stateNotApplicable' : 'labiia.cases.count.stateMissing')
    })
  })
  return {
    rows: peopleByCode(data, sourceGuids, codeGuids),
    title: t('labiia.cases.count.exportTitle'),
    columns: [
      column('identifier', () => t('labiia.cases.count.identifier'), 'text', (r) => identifiers.get(r.caseGuid) ?? null),
      ...(withNames ? [column('name', () => t('labiia.cases.count.name'), 'text', (r) => names.get(r.caseGuid) ?? null)] : []),
      ...attributes,
      column('code', () => t('analysis.code'), 'text', (r) => codes.get(r.codeGuid) ?? null),
      column('presence', () => t('labiia.cases.count.presence'), 'number', (r) => (r.passages > 0 ? 1 : 0)),
      column('passages', () => t('labiia.cases.count.passagesColumn'), 'number', (r) => r.passages)
    ]
  }
}
