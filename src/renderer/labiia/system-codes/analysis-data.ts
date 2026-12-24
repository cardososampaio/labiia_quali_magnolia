/**
 * What the analyses know about cases, and about attributes given to them:
 * the part of AnalysisInitData that comes from labiia_quali. The codes and
 * codings the analyses receive are the researcher's only, so the passages of
 * cases travel here, apart from them.
 */
import type { Code, PlainTextSelection, QDASet, TextSource } from '../../models/types'
import type { AttributeMeta, CaseInfo, LabiiaData } from '../state/model'
import { SYSTEM_ROOT_GUID, systemCodes, systemFamilies } from './index'

export interface AnalysisCase extends CaseInfo {
  name: string
  color?: string
}

export interface LabiiaAnalysisData {
  cases: AnalysisCase[]
  /** Each document's passages that belong to a case, with only the case codings. */
  caseSelections: Record<string, PlainTextSelection[]>
  /** Characteristics given to codes: tag guid → code guids. */
  codeTagMembers: Record<string, string[]>
  attributeMeta: Record<string, AttributeMeta>
}

export function labiiaAnalysisData(codes: Code[], sources: TextSource[], tags: QDASet[], data: LabiiaData): LabiiaAnalysisData {
  const caseSelections: Record<string, PlainTextSelection[]> = {}
  const cases = systemCodes('cases', codes)
  if (cases.length > 0) {
    const families = systemFamilies(codes)
    const isCase = (guid: string) => guid !== SYSTEM_ROOT_GUID.cases && families.get(guid) === 'cases'
    for (const s of sources) {
      const own = s.selections.flatMap((sel) => {
        const codings = sel.codings.filter((c) => isCase(c.codeGuid))
        return codings.length ? [{ ...sel, codings }] : []
      })
      if (own.length) caseSelections[s.guid] = own
    }
  }
  return {
    cases: cases.map((c): AnalysisCase => ({
      ...(data.cases[c.guid] ?? { codeGuid: c.guid, role: 'participant', aliases: [], wholeSourceGuids: [] }), name: c.name, color: c.color
    })),
    caseSelections,
    codeTagMembers: Object.fromEntries(tags.filter((t) => t.memberCodeGuids?.length).map((t) => [t.guid, t.memberCodeGuids])),
    attributeMeta: data.attributeMeta
  }
}
