/**
 * What a dictionary analysis reads: the texts of the chosen documents, each
 * whole, with the stretches of it that count (who speaks, what the filter
 * leaves) and the rows of the table it goes into.
 *
 * Texts are never cut here, so every place found is a place in the document:
 * it can be opened, coded and masked there.
 */
import type { AnalysisInitData } from '../../models/types'
import type { DocumentFilterState } from '../../components/DocumentSelector/DocumentSelector'
import { applySurveyCellScope, filteredSourcesOf } from '../../components/Analysis/analysis-helpers'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { casesHeard } from '../cases/scope'
import { Reach, common, outside, type CellRef, type Stretch } from '../cases/reach'
import { reachOf, speakerMarks } from '../units'

export type DictionaryUnit = 'document' | 'respondent' | 'case'

export interface ReadingOptions {
  unit: DictionaryUnit
  /** Only what the participants say. */
  participantsOnly?: boolean
  /** Without the speaker labels and timestamps of conversations. */
  ignoreLabels?: boolean
}

export interface TextRead {
  sourceGuid: string
  sourceName: string
  sourceType: string
  cell?: CellRef
  text: string
  /** Code points; null: all of it. */
  counts: Stretch[] | null
  /** The rows it is of, and, when only part of it is, where. */
  units: { unit: number; stretches: Stretch[] | null }[]
}

export interface UnitRead { id: string; label: string }

export interface Reading {
  texts: TextRead[]
  units: UnitRead[]
  /** Documents and cases with nothing to read. */
  skipped: number
}

const both = (a: Stretch[] | null, b: Stretch[] | null): Stretch[] | null => (a && b ? common(a, b) : a ?? b)
const stretchesOf = (reach: Reach, cell?: CellRef): Stretch[] | null => (reach.everywhere ? null : reach.stretches(cell))

/** The kind of a document, which says whether its text has formatting marks. */
const typeOf = (source: AnalysisInitData['sources'][number]): string => source.sourceType ?? sourceTypeFromFilename(source.name)

export function readDocuments(data: AnalysisInitData, filter: DocumentFilterState, opts: ReadingOptions): Reading {
  const chosen = new Set(filteredSourcesOf(data, filter))
  const scoped = applySurveyCellScope(data, filter)
  const cases = data.labiia?.cases ?? []
  const participants = new Set(cases.filter((c) => c.role === 'participant').map((c) => c.codeGuid))
  const partly = !!opts.participantsOnly

  const units: UnitRead[] = []
  const texts: TextRead[] = []
  const unitAt = new Map<string, number>()
  const unitOf = (id: string, label: string): number => {
    let at = unitAt.get(id)
    if (at === undefined) unitAt.set(id, (at = units.push({ id, label }) - 1))
    return at
  }
  if (opts.unit === 'case') for (const c of cases) if (!partly || participants.has(c.codeGuid)) unitOf(c.codeGuid, c.name)
  let skipped = 0
  const used = new Set<number>()

  for (const source of data.sources) {
    if (!chosen.has(source.guid) || source.sourceType === 'image') continue
    const limit = scoped.caseLimits?.[source.guid]
    const reach = limit ? Reach.of(data.labiia?.caseSelections[source.guid] ?? [], limit) : Reach.EVERYWHERE
    const said = partly ? reachOf(participants, source.guid, data) : Reach.EVERYWHERE
    const marks = opts.ignoreLabels || (partly && !said.everywhere) ? speakerMarks(data, source) : null
    const heard = opts.unit === 'case'
      ? casesHeard(data, source.guid).filter((g) => unitAt.has(g)).map((g) => ({ unit: unitAt.get(g)!, reach: reachOf(new Set([g]), source.guid, data) }))
      : []
    const base = { sourceGuid: source.guid, sourceName: source.name, sourceType: typeOf(source) }
    let any = false

    const add = (text: string, unit: number, cell?: CellRef): void => {
      const counts = both(both(stretchesOf(reach, cell), stretchesOf(said, cell)), !cell && marks ? outside(marks) : null)
      if (!text.trim() || counts?.length === 0) return
      const own = opts.unit === 'case'
        ? heard.map((h) => ({ unit: h.unit, stretches: stretchesOf(h.reach, cell) })).filter((u) => u.stretches?.length !== 0)
        : [{ unit, stretches: null }]
      if (own.length === 0) return
      any = true
      for (const u of own) used.add(u.unit)
      texts.push({ ...base, ...(cell ? { cell } : {}), text, counts, units: own })
    }

    if (source.sourceType === 'survey') {
      // The filter says which answers are read; each is read whole, for its places.
      const key = (c: CellRef): string => `${c.respondentId}\u0000${c.questionId}`
      const kept = new Set((scoped.surveyCodableCells?.[source.guid] ?? []).map(key))
      const labels = data.surveyEntityLabels?.[source.guid]?.respondents ?? {}
      for (const c of data.surveyCodableCells?.[source.guid] ?? []) {
        if (!kept.has(key(c))) continue
        const unit = opts.unit === 'respondent'
          ? unitOf(`${source.guid}\u0000${c.respondentId}`, `${source.name} · ${labels[c.respondentId] ?? c.respondentId}`)
          : opts.unit === 'document' ? unitOf(source.guid, source.name) : -1
        add(c.text, unit, { respondentId: c.respondentId, questionId: c.questionId })
      }
    } else {
      add(data.sourceContents[source.guid] ?? '', opts.unit === 'case' ? -1 : unitOf(source.guid, source.name))
    }
    if (!any && opts.unit !== 'case') skipped++
  }

  // A row with nothing to read is not a row with nothing found.
  const place = new Map<number, number>()
  const kept = units.filter((_, i) => used.has(i) && place.set(i, place.size))
  if (opts.unit === 'case') skipped = units.length - kept.length
  for (const t of texts) for (const u of t.units) u.unit = place.get(u.unit)!
  return { texts, units: kept, skipped }
}
