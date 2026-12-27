/**
 * What an automatic analysis sends: the settings and the files as
 * they leave the program, with everything sensitive taken out. Starting an
 * analysis and "what will be sent" both take it from here, so the preview
 * shows exactly what goes.
 */
import type { AnalysisInitData } from '../../models/types'
import { codepointSlice } from '../../utils/unicode'
import { aiMask, hiddenStretches, maskAnalysisData, onlyHidden, textsOf, type AiMask } from '../redaction/ai'
import type { Masker } from '../redaction/mask'
import { codebookFromProject, type AcCategory } from './ac-codebook'
import { paragraphUnits, type Paragraph } from './ac-units'
import type { AcSpec } from './ac-run'
import { atrBlocks, blocksFile } from './atr-blocks'
import { buildAtrCorpus, type AtrFile, type AtrManifest, type AtrSpec, type GuidedSpec } from './atr-corpus'
import type { AnalysisLanguage } from './analysis-language'

/** What was kept from going. */
export interface Withheld {
  /** Paragraphs, answers, passages or documents not sent for being hidden whole. */
  hidden: number
  /** The names (the person's own, unmasked) of the chosen documents not sent
   *  because of a mark on a page or a recording. */
  excluded: string[]
}

/** The project's data as it may be sent, the mask for free texts, and the
 *  chosen documents that stay out. */
function masked(data: AnalysisInitData, documents: string[], masker: Masker) {
  const out = maskAnalysisData(data, masker)
  const mask: AiMask = aiMask(masker, data.sources.map((s) => s.guid), textsOf(data))
  const stays = new Set(out.excluded)
  const excluded = documents.filter((g) => stays.has(g)).map((g) => data.sources.find((s) => s.guid === g)?.name ?? g)
  return { data: out.data, mask, stays, excluded }
}

export interface AtrOutgoing<S extends GuidedSpec = AtrSpec> extends Withheld {
  spec: S
  corpus: { files: AtrFile[]; manifest: AtrManifest }
}

/** What the researcher writes for one method only: free text, masked like the question. */
const OWN_TEXTS = ['vigilancia', 'criterio'] as const

/** What an analysis led by the program sends: thematic, grounded theory or discourse. */
export function atrOutgoing<S extends GuidedSpec>(data: AnalysisInitData, spec: S, language: AnalysisLanguage, masker: Masker): AtrOutgoing<S> {
  const m = masked(data, spec.documents, masker)
  const context = spec.context === undefined ? undefined : m.mask.free(spec.context)
  const written = spec as Partial<Record<(typeof OWN_TEXTS)[number], string>>
  const own = Object.fromEntries(OWN_TEXTS.flatMap((k) => (typeof written[k] === 'string' ? [[k, m.mask.free(written[k])]] : [])))
  const sent: S = {
    ...spec,
    ...own,
    question: m.mask.free(spec.question ?? ''),
    ...(context === undefined ? {} : { context }),
    ...(spec.contextFile ? { contextFile: { name: m.mask.free(spec.contextFile.name), text: m.mask.free(spec.contextFile.text) } } : {})
  }
  const built = buildAtrCorpus(m.data, sent, language)
  // The blocks the analyst reads and closes one at a time (`atr-blocks.ts`).
  const files = [...built.files, blocksFile(atrBlocks(built.files, built.manifest))]
  return { spec: sent, corpus: { files, manifest: built.manifest }, hidden: built.hidden ?? 0, excluded: m.excluded }
}

export interface AcOutgoing extends Withheld {
  spec: AcSpec
  units: Paragraph[]
  categories: AcCategory[]
  /** Document names by guid, as they may be sent. */
  names: Record<string, string>
}

/**
 * The units of a content analysis as they are sent. They are found in the
 * original texts, so hiding a speaker's name does not move a paragraph, and
 * then read from the masked text, at the same places.
 */
export function acOutgoing(data: AnalysisInitData, spec: AcSpec, masker: Masker): AcOutgoing {
  const m = masked(data, spec.documents, masker)
  const documents = spec.documents.filter((g) => !m.stays.has(g))
  let units = paragraphUnits(data, spec.source, documents, spec.codes, spec.includeSubcodes).units
  let hidden = 0
  if (masker.active) {
    const sent = textsOf(m.data)
    const chars = new Map<string, string[]>()
    const kept: Paragraph[] = []
    for (const u of units) {
      const key = `${u.sourceGuid}\n${u.surveyCell?.respondentId ?? ''}\n${u.surveyCell?.questionId ?? ''}`
      let all = chars.get(key)
      if (!all) chars.set(key, (all = Array.from(sent(u.sourceGuid, u.surveyCell))))
      const text = all.slice(u.start, u.end).join('')
      if (onlyHidden(text)) {
        hidden++
        continue
      }
      const stretches = hiddenStretches(codepointSlice(u.text, 0, u.end - u.start), text)
      kept.push({ ...u, unitId: `U${kept.length + 1}`, text, ...(stretches.length ? { hidden: stretches } : {}) })
    }
    units = kept
  }
  const categories = spec.mode === 'project' ? codebookFromProject(m.data, spec.categoryCodes).categories : []
  const names = Object.fromEntries(m.data.sources.map((s) => [s.guid, s.name]))
  return { spec: { ...spec, documents, question: m.mask.free(spec.question ?? '') }, units, categories, names, hidden, excluded: m.excluded }
}
