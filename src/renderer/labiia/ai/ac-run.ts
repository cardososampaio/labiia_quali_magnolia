/**
 * Starting a content analysis: the files the program writes into the new
 * analysis folder, its manifest and the helper's run spec.
 *
 * - `programa/unidades.jsonl`: one line per unit with its place in the
 *   project (`Paragraph` without its text) and `hash`, the fingerprint of
 *   its text there (`unitHash`); `cut: true` marks a unit sent shorter than
 *   it is. `programa/` is read-only for the model.
 * - `programa/livro-de-categorias.json`: the codebook (`AcCategory[]`), in
 *   the project mode only; in the AI mode the model writes
 *   `livro-de-categorias.json` at the folder's root later.
 * - `corpus/U.txt`: every unit's text as it is sent, the only copy of it,
 *   so the anonymising tool covers all of it; the sample of the AI mode
 *   reads this file too. Format (see `unitCorpus`):
 *   - each unit starts with a marker line that is exactly `[U<n>]`;
 *   - its text follows, with `\n` line breaks, and may hold blank lines;
 *   - units are separated by one blank line, and the file ends with `\n`;
 *   - a text line that would read as a marker (`[U<n>]` after any number
 *     of spaces) gets one more leading space.
 *   A reader splits only on marker lines, drops the separating blank line
 *   before each marker (and the final `\n`), and removes one leading space
 *   from text lines matching `^ +\[U\d+\]$`.
 * - A unit longer than `AC_UNIT_CUT` is cut for sending; a whole PDF
 *   (`whole`) goes alone in its call and is cut at `AC_WHOLE_CUT`. The
 *   proposal keeps the place of the whole unit either way.
 * - The manifest says what was asked; the program adds the project id and
 *   the start time when it starts the run, as for the thematic analysis.
 */
import type { LexicalSource } from '../../components/Lexical/lexical-units'
import { codepointLength, codepointSlice } from '../../utils/unicode'
import type { AnalysisLanguage } from './analysis-language'
import { acSystem, type AcCategory } from './ac-codebook'
import { AC_BATCH, AC_RUNS, unitHash, type Paragraph } from './ac-units'
import { CORPUS_DIR, PROGRAM_DIR, normalizeLines } from './atr-corpus'
import type { ModelConfig, RunSpec } from './types'

export interface AcSpec {
  question: string
  mode: 'project' | 'ai'
  source: LexicalSource
  documents: string[]
  codes: string[]
  includeSubcodes: boolean
  categoryCodes: string[]
  multilabel: boolean
  main: ModelConfig
  anonymize: boolean
}

/** Longest unit sent as it is (code points). */
export const AC_UNIT_CUT = 6000
/** Longest whole document sent as it is (code points). */
export const AC_WHOLE_CUT = 60000

export const AC_UNITS_FILE = `${PROGRAM_DIR}unidades.jsonl`
/** The project mode's codebook, written by the program. */
export const AC_CODEBOOK_FILE = `${PROGRAM_DIR}livro-de-categorias.json`
/** The AI mode's codebook, written by the model. */
export const AC_INDUCED_CODEBOOK_FILE = 'livro-de-categorias.json'
export const AC_CORPUS_FILE = `${CORPUS_DIR}U.txt`

/** The run is done when the program has written its table and report. */
export const AC_DONE_FILES = ['classificacoes.csv', 'relatorio.md']

/** The text of a unit as it is sent, and whether it was cut. */
export function sentText(p: Paragraph): { text: string; cut: boolean } {
  const limit = p.whole ? AC_WHOLE_CUT : AC_UNIT_CUT
  const text = normalizeLines(p.text)
  return codepointLength(text) > limit ? { text: codepointSlice(text, 0, limit), cut: true } : { text, cut: false }
}

const MARKER_LIKE = /^ *\[U\d+\]$/gm

/** The text of `corpus/U.txt` (format in the header). */
export function unitCorpus(units: { unitId: string; text: string }[]): string {
  return units.map((u) => `[${u.unitId}]\n${normalizeLines(u.text).replace(MARKER_LIKE, (line) => ` ${line}`)}`).join('\n\n') + '\n'
}

export function acRunFiles(
  spec: AcSpec,
  units: Paragraph[],
  categories: AcCategory[],
  /** Document names by guid, for the table and report the program writes at the end. */
  sourceNames: Record<string, string> = {}
): { files: { path: string; text: string }[]; manifest: Record<string, unknown> } {
  const sent = units.map((u) => ({ unit: u, ...sentText(u) }))
  // No text here: it lives only in corpus/U.txt, which the anonymising tool covers.
  const unitLines = sent
    .map(({ unit, cut }) => {
      const { text, ...place } = unit
      return JSON.stringify({ ...place, hash: unitHash(text), ...(cut ? { cut: true } : {}) }) + '\n'
    })
    .join('')
  const corpus = unitCorpus(sent.map(({ unit, text }) => ({ unitId: unit.unitId, text })))
  const files = [
    { path: AC_UNITS_FILE, text: unitLines },
    ...(spec.mode === 'project' ? [{ path: AC_CODEBOOK_FILE, text: JSON.stringify(categories, null, 2) + '\n' }] : []),
    { path: AC_CORPUS_FILE, text: corpus }
  ]
  const guids = [...new Set(units.map((u) => u.sourceGuid))]
  const manifest = {
    question: spec.question.trim(),
    service: spec.main.service,
    model: spec.main.model,
    mode: spec.mode,
    source: spec.source,
    multilabel: spec.multilabel,
    units: units.length,
    categories: spec.mode === 'project' ? categories.length : 0,
    wholeSources: [...new Set(units.filter((u) => u.whole).map((u) => u.sourceGuid))],
    cutUnits: sent.filter((s) => s.cut).map((s) => s.unit.unitId),
    sources: guids.map((g) => ({ sourceGuid: g, name: sourceNames[g] ?? '' }))
  }
  return { files, manifest }
}

/** The helper's run spec. In the AI mode the system prompt keeps the
 *  categories slot, which the helper fills once the codebook is written. */
export function acRunSpec(spec: AcSpec, id: string, categories: AcCategory[], language: AnalysisLanguage = 'pt'): RunSpec {
  const system = acSystem(spec.mode === 'project' ? categories : [], spec.multilabel, spec.question, language)
  return {
    id,
    kind: 'ac',
    main: { ...spec.main },
    anonymize: spec.anonymize,
    system,
    firstMessage: spec.question.trim(),
    doneFiles: [...AC_DONE_FILES],
    ...(language === 'pt' ? {} : { language }),
    ac: { mode: spec.mode, multilabel: spec.multilabel, k: AC_RUNS, batch: AC_BATCH, system, question: spec.question.trim() }
  }
}
