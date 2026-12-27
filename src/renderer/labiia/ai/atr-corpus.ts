/**
 * The corpus of an analysis led by the program (thematic analysis, grounded
 * theory, discourse analysis): the files the program writes into the
 * analysis's `corpus/` folder, and the manifest that ties every block of
 * those files back to its place in the project.
 *
 * - The text is always the document's original (`sourceContents`, or the
 *   survey's codable cells), never the cleaned text of the lexical
 *   analyses: the quotes the model takes from these files must be found
 *   again in the documents.
 * - Line breaks are written as `\n`. `start`/`end` are code points of the
 *   original text (of the cell, for a survey answer), untouched by that;
 *   `line`/`lines` are lines of the written file.
 * - Files are `corpus/D001.txt`, `D002.txt`, ... in the order of the chosen
 *   documents; a document with no text gets no file and no number.
 * - Documents: the whole document, one block. Surveys: one block per
 *   answer, after the line `[resposta <respondentId> · pergunta <questionId>]`.
 *   Codes: one file per document with only its coded passages (a subcode's
 *   passages count for the chosen code above it), each after
 *   `[código: <nome>]`. A span held by two chosen codes is written once,
 *   with one `[código: …]` per code on its header line.
 * - The researcher's context attachment goes to `contexto/`, outside the
 *   corpus the skill inventories.
 * - The data given is already what may be sent (labiia/redaction): a document,
 *   an answer or a passage hidden whole is left out, and counted in `hidden`.
 */
import type { AnalysisInitData } from '../../models/types'
import type { LexicalSource } from '../../components/Lexical/lexical-units'
import { expandCodes } from '../../components/Lexical/lexical-units'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { codepointLength, codepointSlice } from '../../utils/unicode'
import { onlyHidden } from '../redaction/ai'
import type { AnalysisLanguage } from './analysis-language'
import type { AdRequest, ModelConfig, RunFile, TfRequest } from './types'

/** What the settings of every analysis led by the program have. */
export interface GuidedSpec {
  question: string
  source: LexicalSource
  documents: string[]
  codes: string[]
  includeSubcodes: boolean
  context?: string
  contextFile?: { name: string; text: string }
  main: ModelConfig
  secondary?: ModelConfig
  anonymize: boolean
}

export interface AtrSpec extends GuidedSpec {
  /** `rapida` is the quick analysis, with a method of its own. */
  depth: 'rapida' | 'essencial' | 'aprofundada'
}

export type TfSpec = GuidedSpec & Pick<TfRequest, 'vertente' | 'depth' | 'vigilancia'>
export type AdSpec = GuidedSpec & Pick<AdRequest, 'leitura' | 'criterio'>

export interface AtrBlock {
  /** First line of the block's text in the written file (1-based); a
   *  header line, when there is one, is the line before. */
  line: number
  /** How many lines of the written file the block's text takes. */
  lines: number
  /** Code points of the original document text (or survey cell). */
  start: number
  end: number
  surveyCell?: { respondentId: string; questionId: string }
}

export type AtrSourceKind = 'text' | 'pdf' | 'survey' | 'memo'

export interface AtrManifest {
  sources: { file: string; sourceGuid: string; name: string; kind: AtrSourceKind; blocks: AtrBlock[] }[]
}

/** A file of the new analysis folder; `path` is relative to that folder
 *  (`corpus/D001.txt`, `contexto/roteiro.txt`). */
export interface AtrFile {
  path: string
  text: string
}

export const CORPUS_DIR = 'corpus/'
export const CONTEXT_DIR = 'contexto/'
/** The program's own working files (a content analysis's units and codebook). */
export const PROGRAM_DIR = 'programa/'

/** Line breaks as `\n`. */
export function normalizeLines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function lineCount(text: string): number {
  return text.split('\n').length
}

/** Builds one corpus file block by block, keeping track of its lines. */
class FileWriter {
  private parts: string[] = []
  private nextLine = 1
  readonly blocks: AtrBlock[] = []
  /** Blocks left out for showing nothing. */
  hidden = 0

  /** Adds a block (after a blank line when not the first), with its header line if any. */
  add(header: string | null, original: string, start: number, end: number, surveyCell?: AtrBlock['surveyCell']): void {
    if (onlyHidden(original)) {
      this.hidden++
      return
    }
    if (this.parts.length) this.push('')
    if (header !== null) this.push(header)
    const text = normalizeLines(original)
    const line = this.nextLine
    this.push(text)
    this.blocks.push({ line, lines: lineCount(text), start, end, ...(surveyCell ? { surveyCell: { ...surveyCell } } : {}) })
  }

  private push(text: string): void {
    this.parts.push(text)
    this.nextLine += lineCount(text)
  }

  text(): string {
    return this.parts.join('\n')
  }
}

type Source = AnalysisInitData['sources'][number]

function sourceType(src: Source): string {
  return src.sourceType ?? sourceTypeFromFilename(src.name)
}

function kindOf(src: Source): AtrSourceKind | null {
  switch (sourceType(src)) {
    case 'image':
      return null
    case 'survey':
      return 'survey'
    case 'pdf':
      return 'pdf'
    case 'note':
      return 'memo'
    default:
      return 'text'
  }
}

/** The program's own words in the corpus files, in the analysis's language.
 *  The helper knows these lines by them (`linhaDoPrograma` in
 *  src/helper/ai/atr-conduzida/registro.ts). */
const HEADER: Record<AnalysisLanguage, { answer: string; question: string; code: string }> = {
  pt: { answer: 'resposta', question: 'pergunta', code: 'código' },
  es: { answer: 'respuesta', question: 'pregunta', code: 'código' },
  en: { answer: 'answer', question: 'question', code: 'code' }
}

function answerHeader(cell: { respondentId: string; questionId: string }, language: AnalysisLanguage): string {
  return `[${HEADER[language].answer} ${cell.respondentId} · ${HEADER[language].question} ${cell.questionId}]`
}

function documentFile(data: AnalysisInitData, src: Source, kind: AtrSourceKind, language: AnalysisLanguage): FileWriter {
  const file = new FileWriter()
  if (kind === 'survey') {
    for (const cell of data.surveyCodableCells?.[src.guid] ?? []) {
      if (!cell.text.trim()) continue
      const ref = { respondentId: cell.respondentId, questionId: cell.questionId }
      file.add(answerHeader(ref, language), cell.text, 0, codepointLength(cell.text), ref)
    }
  } else {
    const raw = data.sourceContents[src.guid] ?? ''
    if (raw.trim()) file.add(null, raw, 0, codepointLength(raw))
  }
  return file
}

interface Passage {
  start: number
  end: number
  cell?: { respondentId: string; questionId: string }
  cellIndex: number
  text: string
  codes: Set<number>
}

function codesFile(data: AnalysisInitData, src: Source, chosen: { name: string; members: Set<string> }[], language: AnalysisLanguage): FileWriter {
  const raw = data.sourceContents[src.guid] ?? ''
  const cells = data.surveyCodableCells?.[src.guid] ?? []
  // Code points of the document, split once however many passages it has.
  let points: string[] | null = null
  const slice = (start: number, end: number): string => (points ??= [...raw]).slice(start, end).join('')
  const passages = new Map<string, Passage>()
  for (const sel of data.sourceSelections?.[src.guid] ?? []) {
    const hits = chosen.flatMap((c, i) => (sel.codings.some((k) => c.members.has(k.codeGuid)) ? [i] : []))
    if (hits.length === 0) continue
    const cell = sel.surveyCell ? { respondentId: sel.surveyCell.respondentId, questionId: sel.surveyCell.questionId } : undefined
    const key = `${cell?.respondentId ?? ''}|${cell?.questionId ?? ''}|${sel.startPosition}|${sel.endPosition}`
    let passage = passages.get(key)
    if (!passage) {
      let text = ''
      let cellIndex = -1
      if (cell) {
        cellIndex = cells.findIndex((c) => c.respondentId === cell.respondentId && c.questionId === cell.questionId)
        if (cellIndex >= 0) text = codepointSlice(cells[cellIndex].text, sel.startPosition, sel.endPosition)
      } else {
        text = slice(sel.startPosition, sel.endPosition)
      }
      passage = { start: sel.startPosition, end: sel.endPosition, cell, cellIndex, text, codes: new Set() }
      passages.set(key, passage)
    }
    for (const i of hits) passage.codes.add(i)
  }
  const file = new FileWriter()
  const ordered = [...passages.values()]
    .filter((p) => p.text.trim())
    .sort((a, b) => a.cellIndex - b.cellIndex || a.start - b.start || a.end - b.end)
  for (const p of ordered) {
    const names = [...p.codes].sort((a, b) => a - b).map((i) => `[${HEADER[language].code}: ${chosen[i].name}]`)
    const header = [...names, ...(p.cell ? [answerHeader(p.cell, language)] : [])].join(' ')
    file.add(header, p.text, p.start, p.end, p.cell)
  }
  return file
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

/** A safe file name for the context attachment, kept recognisable. */
export function contextFileName(name: string): string {
  const base = name
    .normalize('NFC')
    .replace(/\.[^./\\]{1,8}$/, '')
    .replace(/[^\p{L}\p{N} ._-]+/gu, '_')
    .replace(/^[ .]+|[ .]+$/g, '')
    .slice(0, 80)
    .replace(/[ .]+$/g, '')
  // Windows reserves the name before the first dot too (`nul.v2` is `nul`).
  const safe = !base || RESERVED.test(base.split('.')[0].trim()) ? `contexto-${base || 'anexo'}` : base
  return `${safe}.txt`
}

export function buildAtrCorpus(
  data: AnalysisInitData,
  spec: GuidedSpec,
  language: AnalysisLanguage = 'pt'
): { files: AtrFile[]; manifest: AtrManifest; hidden?: number } {
  const byGuid = new Map(data.sources.map((s) => [s.guid, s]))
  const codeByGuid = new Map((data.codes ?? []).map((c) => [c.guid, c]))
  const chosen = [...new Set(spec.codes)].flatMap((guid) => {
    const code = codeByGuid.get(guid)
    return code ? [{ name: code.name, members: expandCodes(data, [guid], spec.includeSubcodes) }] : []
  })
  const files: AtrFile[] = []
  const manifest: AtrManifest = { sources: [] }
  let hidden = 0
  for (const guid of [...new Set(spec.documents)]) {
    const src = byGuid.get(guid)
    if (!src) continue
    const kind = kindOf(src)
    if (!kind) continue
    const file = spec.source === 'codes' ? codesFile(data, src, chosen, language) : documentFile(data, src, kind, language)
    hidden += file.hidden
    if (file.blocks.length === 0) continue
    const path = `${CORPUS_DIR}D${String(files.length + 1).padStart(3, '0')}.txt`
    files.push({ path, text: file.text() })
    manifest.sources.push({ file: path, sourceGuid: src.guid, name: src.name, kind, blocks: file.blocks })
  }
  if (spec.contextFile && spec.contextFile.text.trim()) {
    files.push({ path: CONTEXT_DIR + contextFileName(spec.contextFile.name), text: normalizeLines(spec.contextFile.text) })
  }
  return { files, manifest, ...(hidden ? { hidden } : {}) }
}

/** The corpus files only (what the skill analyses). */
export function corpusFiles<T extends { path: string }>(files: T[]): T[] {
  return files.filter((f) => f.path.startsWith(CORPUS_DIR))
}

/** The files as `ai_run_start` takes them: relative to their own folder, with the folder as `area`. */
export function runFiles(files: AtrFile[]): RunFile[] {
  return files.map((f) =>
    f.path.startsWith(CONTEXT_DIR)
      ? { path: f.path.slice(CONTEXT_DIR.length), text: f.text, area: 'contexto' as const }
      : f.path.startsWith(PROGRAM_DIR)
        ? { path: f.path.slice(PROGRAM_DIR.length), text: f.text, area: 'programa' as const }
        : { path: f.path.slice(CORPUS_DIR.length), text: f.text }
  )
}
